"""The EMT Storage route applies a frozen P95 profile and keeps EMT-L independent."""
import importlib
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from local_roll_evaluation import DEFAULT_MIN_ROLL_P95, emt_policy, evaluate_links


def server_with_storage_stub():
    storage = types.ModuleType('google.cloud.storage')
    storage.Client = lambda: object()
    cloud = types.ModuleType('google.cloud')
    cloud.storage = storage
    google = types.ModuleType('google')
    google.cloud = cloud
    with patch.dict(sys.modules, {'google': google, 'google.cloud': cloud, 'google.cloud.storage': storage}):
        return importlib.import_module('app')


class Capture:
    def __init__(self, duration=315, *, fps=60, frames=None, opened=True):
        self.duration, self.fps = duration, fps
        self.frames = duration * fps if frames is None else frames
        self.opened, self.closed = opened, False

    def get(self, prop):
        import cv2
        return self.fps if prop == cv2.CAP_PROP_FPS else self.frames

    def isOpened(self):
        return self.opened

    def release(self):
        self.closed = True


class EmtRollRouteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = server_with_storage_stub()
        cls.http = cls.server.app.test_client()

    def request(self, duration=315, rate=25, *, capture=None, failure=None, **extras):
        capture = capture or Capture(duration)
        links = np.zeros((120, 5))
        links[:, 3] = rate / 60
        result = evaluate_links(links, duration, sample_hz=60)
        downloaded = []

        def storage(bucket, key, destination):
            downloaded.append(Path(destination))
            Path(destination).write_bytes(b'local test video placeholder')

        with patch.object(self.server.cv2, 'VideoCapture', return_value=capture), \
                patch.object(self.server, 'download_from_storage', side_effect=storage) as download, \
                patch('local_roll_evaluation.analyze_video', return_value=result, side_effect=failure) as analyze:
            response = self.http.post('/analyze', json={'bucketName': 'qa-bucket', 'videoPath': 'qa/video.avi', **extras})
        self.assertEqual(download.call_count, 1)
        self.assertEqual(download.call_args.args[:2], ('qa-bucket', 'qa/video.avi'))
        self.assertTrue(downloaded)
        self.assertFalse(downloaded[0].exists(), 'Temporary video must be removed on success and failure')
        self.assertFalse(downloaded[0].parent.exists(), 'Temporary directory must be removed')
        return response, capture, analyze, result

    def test_video_only_request_and_pass_fail_result_contract(self):
        for rate, expected in ((25, True), (10, False)):
            response, capture, analyze, result = self.request(rate=rate)
            self.assertEqual(response.status_code, 200)
            self.assertTrue(capture.closed)
            analyze.assert_called_once()
            value = response.get_json()
            self.assertEqual(value['passed'], expected)
            self.assertEqual(value['score'], result['score'])
            self.assertEqual(value['rollAbsRateP95'], result['rollAbsRateP95'])
            self.assertEqual(value['rollAbsRateP95MinDegPerSecond'], DEFAULT_MIN_ROLL_P95)
            self.assertEqual(value['analysisProfileId'], 'emt-roll-p95-60hz-v1')
            self.assertEqual(value['analysisHz'], 60)
            self.assertEqual(value['targetAnalysisHz'], 60)
            self.assertEqual(value['visualizationUrls'], [])
            self.assertNotIn('meanG', value)
            self.assertNotIn('stdG', value)
            for key in ('message', 'failureReason', 'duration', 'detectedFrames', 'totalFrames',
                        'trackedLinks', 'totalLinks', 'validTrackingFraction', 'quantileMethod', 'includesStillPairs'):
                self.assertIn(key, value)

    def test_duration_boundaries_are_inclusive_and_outside_is_not_a_grade(self):
        for duration in (300, 330):
            response, capture, analyze, _ = self.request(duration=duration)
            self.assertEqual(response.status_code, 200)
            self.assertTrue(capture.closed)
            analyze.assert_called_once()
        for duration in (299.9, 330.1):
            response, capture, analyze, _ = self.request(duration=duration)
            self.assertEqual(response.status_code, 400)
            self.assertIn('동영상의 길이', response.get_json()['error'])
            self.assertNotIn('passed', response.get_json())
            self.assertTrue(capture.closed)
            analyze.assert_not_called()

    def test_existing_admin_duration_bypass(self):
        response, capture, analyze, _ = self.request(duration=30, isAdmin=True)
        self.assertEqual(response.status_code, 200)
        self.assertFalse(capture.closed)  # No separate duration pre-read for admin requests.
        analyze.assert_called_once()

    def test_caller_cannot_override_profile_or_restore_csv_svm(self):
        response, _, analyze, _ = self.request(rate=10, xTrainPath='ignored.csv', version='EMT-L',
            createVisualization=True, cutoff=0, rollAbsRateP95MinDegPerSecond=0,
            analysisHz=10, method='svm', analysisProfileId='old-svm')
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.get_json()['passed'])
        self.assertEqual(analyze.call_args.kwargs, {'cutoff': DEFAULT_MIN_ROLL_P95})
        self.assertEqual(response.get_json()['analysisProfileId'], 'emt-roll-p95-60hz-v1')

    def test_unmeasurable_motion_is_validation_error_and_temp_is_cleaned(self):
        response, _, _, _ = self.request(failure=ValueError('판정 가능한 전체시야 추적쌍이 없습니다.'))
        self.assertEqual(response.status_code, 400)
        self.assertNotIn('passed', response.get_json())

    def test_analysis_runtime_error_is_not_a_completed_grade(self):
        response, _, _, _ = self.request(failure=RuntimeError('decoder failed'))
        self.assertEqual(response.status_code, 500)
        self.assertNotIn('passed', response.get_json())

    def test_invalid_metadata_releases_capture_and_does_not_analyze(self):
        for capture in (Capture(fps=0), Capture(fps=float('nan')), Capture(frames=float('inf')), Capture(opened=False)):
            response, capture, analyze, _ = self.request(capture=capture)
            self.assertEqual(response.status_code, 400)
            self.assertTrue(capture.closed)
            analyze.assert_not_called()

    def test_download_failure_cleans_temporary_directory(self):
        locations = []
        def fail(bucket, key, destination):
            locations.append(Path(destination))
            Path(destination).write_bytes(b'partial download')
            raise OSError('storage test failure')
        with patch.object(self.server, 'download_from_storage', side_effect=fail), \
                patch('local_roll_evaluation.analyze_video') as analyze:
            response = self.http.post('/analyze', json={'bucketName': 'qa-bucket', 'videoPath': 'video.avi'})
        self.assertEqual(response.status_code, 500)
        self.assertNotIn('passed', response.get_json())
        self.assertFalse(locations[0].parent.exists())
        analyze.assert_not_called()

    def test_invalid_json_and_fields_never_download(self):
        with patch.object(self.server, 'download_from_storage') as download:
            for value in ({}, [], ['x'], 'string', {'bucketName': 'bucket'},
                          {'bucketName': 1, 'videoPath': 'video.avi'},
                          {'bucketName': 'bucket', 'videoPath': ['video.avi']}):
                self.assertEqual(self.http.post('/analyze', json=value).status_code, 400)
            self.assertEqual(self.http.post('/analyze', data='{', content_type='application/json').status_code, 400)
        download.assert_not_called()

    def test_health_exposes_both_fixed_profiles(self):
        from local_turn_evaluation import emtl_policy
        response = self.http.get('/health')
        self.assertEqual(response.status_code, 200)
        value = response.get_json()
        self.assertEqual(value['emtPolicy'], emt_policy())
        self.assertEqual(value['emtlPolicy'], emtl_policy())
        self.assertEqual(value['emtPolicy']['comparison'], '>=')
        self.assertEqual(value['emtlPolicy']['maxPer100Px'], 3.58)


if __name__ == '__main__':
    unittest.main()

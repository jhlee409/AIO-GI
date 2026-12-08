"""Contract checks for the Cloud Run EMT-L endpoint with a fake Storage client."""
import importlib
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from local_turn_evaluation import motion_passed


def server_with_storage_stub():
    storage = types.ModuleType("google.cloud.storage")
    storage.Client = lambda: object()
    cloud = types.ModuleType("google.cloud")
    cloud.storage = storage
    google = types.ModuleType("google")
    google.cloud = cloud
    with patch.dict(sys.modules, {"google": google, "google.cloud": cloud, "google.cloud.storage": storage}):
        return importlib.import_module("app")


class Capture:
    def __init__(self, duration):
        self.duration = duration
        self.closed = False

    def get(self, prop):
        import cv2
        return 60 if prop == cv2.CAP_PROP_FPS else round(self.duration * 60)

    def isOpened(self):
        return True

    def release(self):
        self.closed = True


class EmtlRouteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = server_with_storage_stub()
        cls.http = cls.server.app.test_client()

    def request(self, duration, rate, **extras):
        capture = Capture(duration)
        result = {
            "method": "turn50_per_100px", "turn50Per100Px": rate, "turn50MaxPer100Px": 3.58,
            "turn90Per100Px": 1.25, "lineDeviationP75": 0.1126, "duration": duration,
            "passed": motion_passed(rate), "score": 3.58 - rate,
            "message": "50° / 100px", "failureReason": None, "detectedFrames": 98, "totalFrames": 100,
        }
        with patch.object(self.server.cv2, "VideoCapture", return_value=capture), \
                patch.object(self.server, "download_from_storage") as storage, \
                patch("local_turn_evaluation.analyze_video", return_value=result) as analyze:
            response = self.http.post("/analyze-emtl", json={"bucketName": "test-bucket",
                                      "videoPath": "some/video.avi", **extras})
        storage.assert_called_once()
        self.assertEqual(storage.call_args.args[:2], ("test-bucket", "some/video.avi"))
        return response, capture, analyze

    def test_cutoff_and_legacy_fields(self):
        for rate, expected in ((3.58, True), (3.58001, False)):
            response, capture, analyze = self.request(205, rate, xTrainPath="ignored.csv",
                                                       preprocessMode="fixed_roi", roi=[0, 0, 1, 1])
            self.assertTrue(capture.closed)
            analyze.assert_called_once()
            self.assertEqual(response.status_code, 200)
            value = response.get_json()
            self.assertEqual(value["passed"], expected)
            self.assertEqual(value["turn50Per100Px"], rate)
            for key in ("meanG", "stdG", "message", "failureReason", "detectedFrames", "totalFrames"):
                self.assertIn(key, value)
            self.assertEqual(value["visualizationUrls"], [])

    def test_normal_duration_boundaries_and_guard(self):
        for duration in (190, 210):
            response, _, analyze = self.request(duration, 2)
            self.assertEqual(response.status_code, 200)
            analyze.assert_called_once()
        for duration in (189, 211):
            response, capture, analyze = self.request(duration, 2)
            self.assertEqual(response.status_code, 400)
            self.assertIn("동영상의 길이", response.get_json()["error"])
            self.assertTrue(capture.closed)
            analyze.assert_not_called()

    def test_existing_admin_duration_bypass(self):
        response, _, analyze = self.request(30, 2, isAdmin=True)
        self.assertEqual(response.status_code, 200)
        analyze.assert_called_once()

    def test_insufficient_motion_is_not_a_completed_grade(self):
        with patch.object(self.server, "download_from_storage"), \
                patch.object(self.server.cv2, "VideoCapture", return_value=Capture(200)), \
                patch("local_turn_evaluation.analyze_video", side_effect=ValueError("판정할 수 있는 연속 이동이 부족합니다.")):
            response = self.http.post("/analyze-emtl", json={"bucketName": "test-bucket", "videoPath": "file.avi"})
        self.assertEqual(response.status_code, 400)
        self.assertNotIn("passed", response.get_json())

    def test_health_and_general_emt_are_present(self):
        self.assertEqual(self.http.get("/health").get_json(), {"status": "healthy"})
        self.assertEqual(self.http.post("/analyze", json={}).status_code, 400)
        self.assertEqual(self.http.post("/analyze-emtl", json={}).status_code, 400)


if __name__ == "__main__":
    unittest.main()

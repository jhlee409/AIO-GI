"""Local EMT-L grading using distance-normalized turn frequency."""
import math
from pathlib import Path

import cv2
import numpy as np

from path_geometry_trial import HZ, analyze_paths
from tracking_blocks import rows_from_video
from turn_threshold_trial import measure_turns


NORMALIZED_FRAME_SIZE = (640, 480)
DEFAULT_MAX_RATE = 3.58
GRADING_PROFILE_ID = "emtl-turn50-60hz-v1"
PATH_STEP_PX = 1
TURN_ANGLE_DEGREES = 50
LINK_COLUMNS = ("dx", "dy", "log_scale", "roll_degrees", "inliers")


def emtl_policy():
    """Describe the confirmed policy without exposing mutable shared state."""
    return {
        "profileId": GRADING_PROFILE_ID,
        "method": "turn50_per_100px",
        "tracking": "whole_view_similarity",
        "targetHz": HZ,
        "pathStepPx": PATH_STEP_PX,
        "turnAngleDegrees": TURN_ANGLE_DEGREES,
        "maxPer100Px": DEFAULT_MAX_RATE,
        "comparison": "<=",
        "scoreDefinition": "maxPer100Px - turn50Per100Px",
    }


def motion_passed(rate, cutoff=DEFAULT_MAX_RATE):
    return rate <= cutoff


def normalize_frame(frame):
    target_width, target_height = NORMALIZED_FRAME_SIZE
    height, width = frame.shape[:2]
    if (width, height) == NORMALIZED_FRAME_SIZE:
        return frame
    scale = min(target_width / width, target_height / height)
    new_width, new_height = max(1, round(width * scale)), max(1, round(height * scale))
    resized = cv2.resize(frame, (new_width, new_height),
                         interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
    left = (target_width - new_width) // 2
    top = (target_height - new_height) // 2
    return cv2.copyMakeBorder(resized, top, target_height - new_height - top,
                              left, target_width - new_width - left, cv2.BORDER_CONSTANT)


def evaluate_links(links, duration_s, cutoff=DEFAULT_MAX_RATE, *, sample_hz=HZ):
    bounds = [(0, len(links))]
    turns = measure_turns(links, bounds, PATH_STEP_PX, sample_hz=sample_hz)
    rate = turns["per_100px"]["50"]
    if rate is None:
        raise ValueError("판정할 수 있는 연속 이동이 부족합니다. 영상의 내시경 화면과 추적 상태를 확인하세요.")

    geometry = analyze_paths(links, bounds, sample_hz=sample_hz)
    lengths = geometry["coverage"]
    line = [window["line_deviation"] for window in geometry["windows"]]
    line_p75 = float(np.quantile(line, .75)) if line else None
    hold_seconds = lengths["hold_links"] / sample_hz
    passed = motion_passed(rate, cutoff)
    auxiliary_rate = turns["per_100px"]["90"]
    reason = None if passed else "50° 이상 꺾임의 거리당 횟수가 합격 기준을 초과했습니다."
    lines = [
        f"50° 이상 꺾임 {rate:.4f}회 / 유효 이동 100px (기준 {cutoff:.2f}회 이하)",
        f"유효 이동 {turns['exposure_px']}px · 50° 이상 {turns['counts']['50']}회",
        f"90° 이상 꺾임 {auxiliary_rate:.4f}회 / 100px (보조 지표)",
        f"제외한 정지 {hold_seconds:.2f}초 · 추적 링크 {lengths['valid_links']}/{lengths['source_links']}",
    ]
    if line_p75 is not None:
        lines.append(f"직선 이탈 P75 {line_p75:.4f} ({len(line)}구간)")
    lines.append("합격입니다." if passed else "불합격입니다. " + reason)
    return {
        "method": "turn50_per_100px", "passed": passed, "score": cutoff - rate,
        "duration": duration_s, "message": "\n".join(lines), "failureReason": reason,
        "detectedFrames": lengths["valid_links"], "totalFrames": lengths["source_links"] + 1,
        "trackedLinks": lengths["valid_links"], "totalLinks": lengths["source_links"],
        "logLines": lines, "turn50Per100Px": rate, "turn90Per100Px": auxiliary_rate,
        "turn50MaxPer100Px": cutoff, "thresholdPer100Px": cutoff, "exposurePx": turns["exposure_px"],
        "turn50Events": turns["counts"]["50"], "turn90Events": turns["counts"]["90"],
        "excludedHoldSeconds": hold_seconds, "lineDeviationP75": line_p75,
        "geometryPieces": len(line), "analysisHz": sample_hz,
        "analysisProfileId": GRADING_PROFILE_ID, "targetAnalysisHz": HZ,
        "pathStepPx": PATH_STEP_PX, "turnAngleDegrees": TURN_ANGLE_DEGREES,
        "trackingMethod": "whole_view_similarity",
    }


def analyze_video(video, cutoff=DEFAULT_MAX_RATE, *, parallel_workers=1):
    previous_threads = cv2.getNumThreads()
    cv2.setNumThreads(1)
    cv2.setRNGSeed(1024)
    try:
        cap = cv2.VideoCapture(str(Path(video)))
        try:
            fps = float(cap.get(cv2.CAP_PROP_FPS))
            frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            if not cap.isOpened() or not math.isfinite(fps) or fps <= 0 or frame_count < 2:
                raise ValueError("읽을 수 있는 영상이 아닙니다. FPS와 프레임 수를 확인하세요.")
            sample_hz = min(fps, HZ)
            end = (frame_count - 1) / fps
            if fps > HZ:
                end = math.floor(end * HZ) / HZ
            rows, center, _ = rows_from_video(
                cap, fps, 0., end, use_native_below_target=True,
                transform_frame=normalize_frame, parallel_workers=parallel_workers,
            )
        finally:
            cap.release()
        if not rows or center is None:
            raise ValueError("내시경 화면을 추적할 수 없습니다.")
        links = np.array([[row[key] if row["state"] == "tracked" else np.nan
                           for key in LINK_COLUMNS] for row in rows])
        return evaluate_links(links, frame_count / fps, cutoff, sample_hz=sample_hz) | {"inputFps": fps}
    finally:
        cv2.setNumThreads(previous_threads)

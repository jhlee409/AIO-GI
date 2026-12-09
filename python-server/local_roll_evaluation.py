"""Frozen EMT whole-view image roll-P95 grading (not physical tip rotation)."""
import math
from pathlib import Path

import cv2
import numpy as np

from tracking_blocks import ANALYSIS_HZ, rows_from_video

NORMALIZED_FRAME_SIZE = (640, 480)
DEFAULT_MIN_ROLL_P95 = 18.410575358114013
GRADING_PROFILE_ID = "emt-roll-p95-60hz-v1"
LINK_COLUMNS = ("dx", "dy", "log_scale", "roll_degrees", "inliers")


def emt_policy():
    return {
        "profileId": GRADING_PROFILE_ID, "method": "roll_abs_rate_p95",
        "tracking": "whole_view_similarity", "targetHz": ANALYSIS_HZ,
        "percentile": 95, "quantileMethod": "linear",
        "unit": "degrees/second", "minDegPerSecond": DEFAULT_MIN_ROLL_P95,
        "comparison": ">=", "scoreDefinition": "rollAbsRateP95 - minDegPerSecond",
        "validPairs": "all five link columns finite; include still pairs; omit missing pairs",
    }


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


def evaluate_links(links, duration_s, cutoff=DEFAULT_MIN_ROLL_P95, *, sample_hz=ANALYSIS_HZ):
    links = np.asarray(links, dtype=float)
    if links.ndim != 2 or links.shape[1] != len(LINK_COLUMNS) or not len(links):
        raise ValueError("추적 자료의 형태가 올바르지 않습니다.")
    if (not math.isfinite(sample_hz) or not 0 < sample_hz <= ANALYSIS_HZ
            or not math.isfinite(duration_s) or duration_s <= 0 or not math.isfinite(cutoff)):
        raise ValueError("영상 시간 또는 판정 기준이 올바르지 않습니다.")
    valid = np.isfinite(links).all(axis=1)
    if not valid.any():
        raise ValueError("판정 가능한 전체시야 추적쌍이 없습니다. 내시경 화면과 영상 상태를 확인하세요.")
    # Deliberately keep still pairs, omit unavailable pairs, and never join gaps.
    # Division (rather than algebraic multiplication) matches the reference study.
    value = float(np.quantile(np.abs(links[valid, 3]) / (1. / sample_hz), .95, method="linear"))
    if not math.isfinite(value):
        raise ValueError("유효한 영상 회전속도 P95를 얻지 못했습니다.")
    passed = value >= cutoff
    reason = None if passed else "영상 회전속도 P95가 합격 기준 미만입니다."
    lines = [
        f"영상 회전속도 P95 {value:.8f}°/초 (기준 {cutoff:.12f}°/초 이상)",
        f"점수 {value - cutoff:+.8f} · 0 이상 PASS",
        f"유효 추적쌍 {int(valid.sum())}/{len(links)} · 분석 {sample_hz:g}Hz (상한 {ANALYSIS_HZ}Hz)",
        "유효 정지쌍 포함 · 누락쌍 제외 · 영상면 내 회전 측정",
        "합격입니다." if passed else "불합격입니다. " + reason,
    ]
    return {
        "method": "roll_abs_rate_p95", "passed": passed, "score": value - cutoff,
        "duration": float(duration_s), "message": "\n".join(lines), "failureReason": reason,
        "detectedFrames": int(valid.sum()), "totalFrames": len(links) + 1,
        "trackedLinks": int(valid.sum()), "totalLinks": len(links),
        "validTrackingFraction": float(valid.mean()), "logLines": lines,
        "rollAbsRateP95": value, "rollAbsRateP95MinDegPerSecond": cutoff,
        "analysisHz": sample_hz, "targetAnalysisHz": ANALYSIS_HZ,
        "analysisProfileId": GRADING_PROFILE_ID, "trackingMethod": "whole_view_similarity",
        "quantileMethod": "linear", "includesStillPairs": True,
    }


def analyze_video(video, cutoff=DEFAULT_MIN_ROLL_P95):
    cv2.setNumThreads(1)
    cv2.setRNGSeed(1024)
    cap = cv2.VideoCapture(str(Path(video)))
    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS))
        frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        if not cap.isOpened() or not math.isfinite(fps) or fps <= 0 or frame_count < 2:
            raise ValueError("읽을 수 있는 영상이 아닙니다. FPS와 프레임 수를 확인하세요.")
        sample_hz = min(fps, ANALYSIS_HZ)
        end = (frame_count - 1) / fps
        if fps > ANALYSIS_HZ:
            end = math.floor(end * ANALYSIS_HZ) / ANALYSIS_HZ
        rows, center, _ = rows_from_video(cap, fps, 0., end, use_native_below_target=True,
                                          transform_frame=normalize_frame, parallel_workers=2)
    finally:
        cap.release()
    if not rows or center is None:
        raise ValueError("내시경 화면을 추적할 수 없습니다.")
    links = np.array([[row[key] if row["state"] == "tracked" else np.nan
                       for key in LINK_COLUMNS] for row in rows])
    return evaluate_links(links, frame_count / fps, cutoff, sample_hz=sample_hz) | {"inputFps": fps}

"""Opt-in EMT-L marker-distance experiment. Does not call or change the scoring pipeline."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import hashlib
import json
import math
import platform
from pathlib import Path
import sys

import cv2
import numpy as np


# The packaged Windows Python runtime omits the script directory from sys.path.
if __name__ == "__main__" and str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))


REFERENCE_PX = 32.0
SAMPLES_PER_SECOND = 4.0
FLOW_SETTINGS = {
    "winSize": (21, 21),
    "maxLevel": 3,
    "criteria": (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 24, 0.02),
}


def measure_motion(center0, center1, diameter0, diameter1, view_center,
                   rotation_radians, seconds, reference_px=REFERENCE_PX):
    """Compare same-marker positions in a fixed optical view, with an in-plane roll estimate."""
    if not all(math.isfinite(value) and value > 0
               for value in (diameter0, diameter1, seconds, reference_px)):
        raise ValueError("Marker sizes, reference size and time interval must be positive and finite.")
    p0, p1, optical = (np.asarray(point, dtype=float) for point in (center0, center1, view_center))
    if not all(point.shape == (2,) and np.isfinite(point).all() for point in (p0, p1, optical)):
        raise ValueError("Marker and viewport centers must be finite 2D positions.")
    if not math.isfinite(rotation_radians):
        raise ValueError("The roll estimate must be finite.")

    c, s = math.cos(rotation_radians), math.sin(rotation_radians)
    rotation = np.array(((c, -s), (s, c)))
    offset0, offset1 = p0 - optical, p1 - optical
    lateral = float(np.linalg.norm(offset1 / diameter1 - rotation @ (offset0 / diameter0))) / seconds
    # Compare lateral movement at the measured mean marker width and at a common width.
    # Both exclude the estimated roll and radial expansion; the observed pixel motion is kept separately.
    local_diameter = (diameter0 + diameter1) / 2
    return {
        "observed_px_per_s": float(np.linalg.norm(p1 - p0)) / seconds,
        "lateral_px_per_s": lateral * local_diameter,
        "corrected_reference_px_per_s": lateral * reference_px,
        "lateral_marker_widths_per_s": lateral,
        "expansion_log_per_s": math.log(diameter1 / diameter0) / seconds,
        "depth_ratio": diameter0 / diameter1,
    }


def local_transform(gray0, gray1, candidate, aperture):
    """Get a robust image-plane transform from corresponding subpixel points around the marker."""
    mask = np.zeros_like(gray0, dtype=np.uint8)
    center = tuple(int(round(n)) for n in candidate["center"])
    radius = max(20, int(round(candidate["diameter"] * 1.75)))
    cv2.circle(mask, center, radius, 255, -1)
    mask[aperture == 0] = 0
    corners = cv2.goodFeaturesToTrack(gray0, maxCorners=60, qualityLevel=0.012, minDistance=4, mask=mask)
    if corners is None or len(corners) < 5:
        return None
    new, found, _ = cv2.calcOpticalFlowPyrLK(gray0, gray1, corners, None, **FLOW_SETTINGS)
    if new is None or found is None:
        return None
    keep = found.ravel() != 0
    if np.count_nonzero(keep) < 5:
        return None
    x0, x1 = corners[keep], new[keep]
    backward, found, _ = cv2.calcOpticalFlowPyrLK(gray1, gray0, x1, None, **FLOW_SETTINGS)
    if backward is None or found is None:
        return None
    residual = np.linalg.norm((backward - x0).reshape(-1, 2), axis=1)
    keep = (found.ravel() != 0) & (residual <= 1.5)
    if np.count_nonzero(keep) < 5:
        return None
    x0 = x0[keep].reshape(-1, 2)
    x1 = x1[keep].reshape(-1, 2)
    matrix, inliers = cv2.estimateAffinePartial2D(
        x0, x1, method=cv2.RANSAC, ransacReprojThreshold=2.0, maxIters=240, refineIters=10,
    )
    if matrix is None or inliers is None or not np.isfinite(matrix).all():
        return None
    good = inliers.ravel() != 0
    count = int(np.count_nonzero(good))
    if count < 5 or count / len(x0) < 0.60:
        return None
    # A single small cluster cannot validate a local rotation/scale estimate.
    extent = np.ptp(x0[good], axis=0)
    if min(extent) < max(4.0, candidate["diameter"] * 0.20):
        return None
    scale = math.hypot(matrix[0, 0], matrix[1, 0])
    roll = math.atan2(matrix[1, 0], matrix[0, 0])
    if not 0.55 <= scale <= 1.80 or abs(roll) > math.pi / 5:
        return None
    return matrix, scale, roll, count


def best_marker_pair(gray0, gray1, markers0, markers1, aperture):
    matches = []
    for previous in markers0:
        transform = local_transform(gray0, gray1, previous, aperture)
        if transform is None:
            continue
        matrix, scale, roll, inliers = transform
        p = np.asarray(previous["center"])
        expected = matrix[:, :2] @ p + matrix[:, 2]
        diameter0 = previous["diameter"]
        possible = []
        for current in markers1:
            if current.get("color") != previous.get("color"):
                continue
            diameter1 = current["diameter"]
            miss = float(np.linalg.norm(expected - current["center"]))
            scale_error = abs(math.log((diameter1 / diameter0) / scale))
            shape_error = abs(previous["axis_ratio"] - current["axis_ratio"])
            if miss > max(2.0, diameter1 * 0.14) or scale_error > max(0.13, 1.25 / diameter1) or shape_error > 0.16:
                continue
            cost = miss / diameter1 + scale_error + shape_error
            possible.append((cost, current))
        possible.sort(key=lambda option: option[0])
        if not possible or (len(possible) > 1 and possible[1][0] - possible[0][0] < 0.10):
            continue
        cost, current = possible[0]
        quality = min(previous["quality"], current["quality"]) + min(inliers, 18) / 40 - cost
        matches.append((quality, previous, current, roll, inliers))
    if not matches:
        return None
    return max(matches, key=lambda match: match[0])[1:]


def analyze_video(video_path):
    """Sample at 4 Hz and preserve gaps; at most one verified physical-marker pair per interval."""
    from marker_detection import detect_markers, view_mask, viewport_center

    video = Path(video_path)
    cv2.setNumThreads(1)
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS)
    if not cap.isOpened() or not math.isfinite(fps) or fps <= 0:
        cap.release()
        raise ValueError(f"영상을 열 수 없거나 FPS가 유효하지 않습니다. {video.name}")
    with video.open("rb") as stream:
        checksum = hashlib.file_digest(stream, "sha256").hexdigest()

    stride = max(1, round(fps / SAMPLES_PER_SECOND))
    previous = None
    aperture = None
    optical = None
    selected_frames = visible_frames = eligible_intervals = 0
    rows = []
    frame_index = 0
    try:
        while cap.grab():
            frame_index += 1
            if (frame_index - 1) % stride:
                continue
            ok, frame = cap.retrieve()
            if not ok:
                previous = None
                continue
            height, width = frame.shape[:2]
            if width != 640:
                frame = cv2.resize(frame, (640, round(height * 640 / width)), interpolation=cv2.INTER_AREA)
            if aperture is None:
                aperture = view_mask(frame)
                optical = viewport_center(frame)
            markers = detect_markers(frame)
            selected_frames += 1
            visible_frames += bool(markers)
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY) if markers else None
            if previous is not None and gray is not None:
                index0, gray0, markers0 = previous
                eligible_intervals += 1
                matched = best_marker_pair(gray0, gray, markers0, markers, aperture)
                if matched is not None:
                    m0, m1, roll, inliers = matched
                    elapsed = (frame_index - index0) / fps
                    d0, d1 = m0["diameter"], m1["diameter"]
                    motion = measure_motion(m0["center"], m1["center"], d0, d1, optical, roll, elapsed)
                    # Diameter changes comparable to the contour's pixel uncertainty are unresolved.
                    noise = max(1.0, 0.025 * (d0 + d1) / 2)
                    direction = ("approach" if d1 - d0 > noise else
                                 "retreat" if d0 - d1 > noise else "unresolved")
                    rows.append({
                        "start_s": (index0 - 1) / fps,
                        "end_s": (frame_index - 1) / fps,
                        "mean_diameter_px": (d0 + d1) / 2,
                        "diameters_px": [d0, d1],
                        "centers_px": [m0["center"], m1["center"]],
                        "marker_color": m0.get("color"),
                        "axis_ratios": [m0["axis_ratio"], m1["axis_ratio"]],
                        "inliers": inliers,
                        "roll_radians": roll,
                        "axial_signal": direction,
                        **motion,
                    })
            previous = (frame_index, gray, markers) if gray is not None else None
    finally:
        cap.release()
    return {
        "video": video.name,
        "group": "BORDERLINE" if video.name.casefold().startswith("borderline") else
                 "PASS" if video.parent.name == "성공동영상" else
                 "FAIL" if video.parent.name == "실패동영상" else "UNLABELED",
        "video_sha256": checksum,
        "fps": fps,
        "sample_frames": selected_frames,
        "frames_with_marker_candidates": visible_frames,
        "candidate_intervals": eligible_intervals,
        "verified_intervals": len(rows),
        "viewport_center_px": optical,
        "intervals": rows,
    }


def group_intervals(rows):
    if not rows:
        return {"count": 0}
    def median(key):
        return float(np.median([row[key] for row in rows]))
    return {
        "count": len(rows),
        "marker_diameter_median_px": median("mean_diameter_px"),
        "observed_median_px_per_s": median("observed_px_per_s"),
        "lateral_before_median_px_per_s": median("lateral_px_per_s"),
        "lateral_after_median_reference_px_per_s": median("corrected_reference_px_per_s"),
        "lateral_after_median_marker_widths_per_s": median("lateral_marker_widths_per_s"),
    }


def add_group_summaries(videos):
    """Common cut points use marker width only, independent of video labels or motion scores."""
    all_rows = [row for video in videos for row in video["intervals"]]
    if all_rows:
        far, near = map(float, np.quantile([r["mean_diameter_px"] for r in all_rows], [1 / 3, 2 / 3]))
        cutoffs = {"far_max_diameter_px": far, "near_min_diameter_px": near} if near > far else None
    else:
        cutoffs = None

    def summarize(rows):
        result = {"all": group_intervals(rows)}
        for direction in ("approach", "retreat", "unresolved"):
            rates = [row["expansion_log_per_s"] for row in rows if row["axial_signal"] == direction]
            result[direction] = {"count": len(rates), "median_expansion_log_per_s":
                                 float(np.median(rates)) if rates else None}
        if cutoffs:
            result["far"] = group_intervals([r for r in rows if r["mean_diameter_px"] <= far])
            result["near"] = group_intervals([r for r in rows if r["mean_diameter_px"] >= near])
        return result

    for video in videos:
        video["summary"] = summarize(video["intervals"])
    return cutoffs, {label: summarize([row for video in videos if video["group"] == label
                                      for row in video["intervals"]])
                     for label in sorted({v["group"] for v in videos})}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path,
                        default=Path(__file__).resolve().parents[2] / "데이터" / "수행결과물")
    parser.add_argument("--video", type=Path, action="append", help="Repeat for videos from the same recording layout.")
    parser.add_argument("--out", type=Path, required=True, help="A new output JSON file.")
    parser.add_argument("--jobs", type=int, choices=range(1, 5), default=2)
    args = parser.parse_args(argv)
    paths = args.video or sorted(p for p in args.data.glob("*/*") if p.suffix.lower() in {".avi", ".mp4"})
    if not paths:
        parser.error("분석할 AVI 또는 MP4 영상이 없습니다.")
    if args.out.exists():
        parser.error("이미 있는 보고서를 덮어쓸 수 없습니다.")
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        videos = []
        for video in pool.map(analyze_video, paths):
            videos.append(video)
            print(f'{video["video"]}: {video["verified_intervals"]}/{video["sample_frames"] - 1} verified pairs',
                  flush=True)
    cutoffs, groups = add_group_summaries(videos)
    report = {
        "schema_version": 1,
        "scope": "Experimental independent EMT-L marker measurements; original scoring is never called.",
        "runtime": {"python": platform.python_version(), "opencv": cv2.__version__, "numpy": np.__version__},
        "samples_per_second_target": SAMPLES_PER_SECOND,
        "reference_marker_width_px": REFERENCE_PX,
        "method": "Green circular marker; matched adjacent samples only; local roll and marker scale normalized about viewport center.",
        "lateral_before": "Roll- and radial-adjusted lateral speed at the local mean marker width.",
        "lateral_after": "The same lateral speed expressed at a common 32 px marker width.",
        "axial_signal": "Apparent expansion or contraction; change below max(1 px, 2.5% of mean width) is unresolved.",
        "near_far": "Common lower and upper tertile of accepted apparent widths, omitting the middle tertile.",
        "near_far_cutoffs": cutoffs,
        "groups": groups,
        "videos": videos,
    }
    payload = json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("x", encoding="utf-8", newline="\n") as stream:
        stream.write(payload)
        stream.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


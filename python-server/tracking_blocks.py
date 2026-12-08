"""Independent EMT-L analysis using contiguous adjacent-frame motion blocks."""

import argparse
from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import math
from pathlib import Path
import sys

import cv2
import numpy as np

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from behavior_review import compare_events, global_motion, keyframe, similar_view
from marker_detection import view_mask, viewport_center
from timeline_adapter import timeline_indices


ANALYSIS_HZ = 60
GAP_THRESHOLDS_S = (0., .10, .20)
TURN_SIDE_S = .30
TURN_SHIFT_PX = 7.
TURN_COS = -.50
RETURN_SECONDS = 1.5
RETURN_EXCURSION_PX = 32.
HOLD_RADIUS_WIDTHS = .35
COLUMNS = ["start_s", "end_s", "dx_px", "dy_px", "log_scale", "roll_degrees", "inliers"]


def split_runs(rows):
    """Partition at every unavailable link and at every time discontinuity."""
    runs = []
    for row in rows:
        valid = row["state"] == "tracked"
        if (not runs or runs[-1]["valid"] != valid
                or not math.isclose(runs[-1]["end_s"], row["start"], abs_tol=1e-8)):
            runs.append({"valid": valid, "start_s": row["start"], "end_s": row["end"], "rows": [row]})
        else:
            runs[-1]["end_s"] = row["end"]
            runs[-1]["rows"].append(row)
    return runs


def fragmentation(runs, duration):
    good = [run for run in runs if run["valid"]]
    bad = [run for run in runs if not run["valid"]]
    length = lambda run: run["end_s"] - run["start_s"]
    onset = [r for i, r in enumerate(runs) if i and not r["valid"] and runs[i - 1]["valid"]
             and math.isclose(r["start_s"], runs[i - 1]["end_s"], abs_tol=1e-8)]
    counts = {f"{threshold:.2f}": sum(length(r) + 1e-8 >= threshold for r in onset)
              for threshold in GAP_THRESHOLDS_S}
    valid = sum(map(length, good))
    unknown = sum(map(length, bad))
    return {
        "duration_s": duration,
        "valid_s": valid,
        "unknown_s": unknown,
        "valid_fraction": valid / duration if duration else None,
        "valid_blocks": len(good),
        "unknown_blocks": len(bad),
        "block_lengths_s": [length(r) for r in good],
        "break_counts_by_min_duration_s": counts,
        "breaks_per_minute_by_min_duration_s": {
            key: value * 60 / duration for key, value in counts.items()
        } if duration else {},
    }


def rows_from_video(cap, fps, begin, end, *, use_native_below_target=False,
                    transform_frame=None, parallel_workers=1):
    sample_hz = ANALYSIS_HZ
    if use_native_below_target and fps < ANALYSIS_HZ:
        sample_hz = fps
        samples = [(i, i) for i in range(round(begin * fps), round(end * fps) + 1)]
    else:
        samples = timeline_indices(fps, begin, end, ANALYSIS_HZ)
    _, first = samples[0]
    cap.set(cv2.CAP_PROP_POS_FRAMES, first)
    position = first
    previous = None
    center = mask = None
    rows = []

    def frame_pair(row, old, gray, mask, center):
        if gray is None or old is None:
            row.update(state="unknown", reason="decode_unavailable")
        else:
            motion, reason = global_motion(old, gray, mask, center)
            if motion is None:
                row.update(state="unknown", reason=reason)
            else:
                row.update(state="tracked", **motion)
        return row

    pending = deque()
    executor = (ThreadPoolExecutor(max_workers=parallel_workers, initializer=cv2.setRNGSeed,
                                   initargs=(1024,))
                if parallel_workers > 1 else None)
    try:
        for step, (tick, source_index) in enumerate(samples):
            while position < source_index:
                cap.grab()
                position += 1
            ok, frame = cap.read()
            position += 1
            if ok and transform_frame is not None:
                frame = transform_frame(frame)
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY) if ok else None
            if gray is not None and mask is None:
                center, mask = np.asarray(viewport_center(frame)), view_mask(frame)
            if step:
                row = {"start": (tick - 1) / sample_hz, "end": tick / sample_hz}
                if executor is None:
                    rows.append(frame_pair(row, previous, gray, mask, center))
                else:
                    # Each pair is independent. Retire in input order, and only retain a
                    # small number of frame pairs so a long video does not fill memory.
                    pending.append(executor.submit(frame_pair, row, previous, gray, mask, center))
                    if len(pending) >= 2 * parallel_workers:
                        rows.append(pending.popleft().result())
            previous = gray
        rows.extend(future.result() for future in pending)
    finally:
        if executor is not None:
            executor.shutdown(cancel_futures=True)
    return rows, center, mask


def reproject(row, center):
    angle = math.radians(row["roll_degrees"])
    scale = math.exp(row["log_scale"])
    c, s = scale * math.cos(angle), scale * math.sin(angle)
    linear = np.array([[c, -s], [s, c]])
    result = np.eye(3)
    result[:2, :2] = linear
    result[:2, 2] = np.asarray([row["dx"], row["dy"]]) + center - linear @ center
    return result


def containing_run(good, first, last):
    return next((run for run in good if run["start_s"] - 1e-8 <= first
                 and last <= run["end_s"] + 1e-8), None)


def near_test(good, manual, fps, center):
    """Compare only eye-confirmed observations inside one automatic block."""
    measured = []
    details = []
    supported_s = eye_held_s = model_held_s = 0.
    for run in good:
        pose = np.eye(3)
        poses = {round(run["start_s"] * fps): pose}
        for row in run["rows"]:
            pose = reproject(row, center) @ pose
            poses[round(row["end"] * fps)] = pose
        initial = None
        previous = None
        for sample in manual:
            frame = round(sample["t"] * fps)
            if sample["state"] != "visible" or frame not in poses:
                initial = previous = None
                continue
            if initial is None:
                initial = sample
                previous = (sample["t"], 0., 0.)
                continue
            coords = np.array([initial["x"], initial["y"], 1.])
            transform = poses[frame] @ np.linalg.inv(poses[round(initial["t"] * fps)])
            expected = (transform @ coords)[:2]
            observed = np.array([sample["x"], sample["y"]])
            width = initial["d"]
            error = float(np.linalg.norm(expected - observed) / width)
            norm_eye = float(np.linalg.norm(observed - coords[:2]) / width)
            norm_model = float(np.linalg.norm(expected - coords[:2]) / width)
            elapsed = sample["t"] - previous[0]
            supported_s += elapsed
            eye_held_s += elapsed if max(previous[1], norm_eye) <= HOLD_RADIUS_WIDTHS else 0.
            model_held_s += elapsed if max(previous[2], norm_model) <= HOLD_RADIUS_WIDTHS else 0.
            details.append((previous[0], sample["t"]))
            measured.append({
                "seed_s": initial["t"], "t": sample["t"], "elapsed_s": elapsed,
                "block_start_s": run["start_s"], "block_end_s": run["end_s"],
                "eye_drift_widths": norm_eye, "model_drift_widths": norm_model,
                "position_error_widths": error,
            })
            previous = (sample["t"], norm_eye, norm_model)
    expected_pairs = [(a["t"], b["t"]) for a, b in zip(manual, manual[1:])
                      if a["state"] == b["state"] == "visible"]
    actual_pairs = set(details)
    return {
        "eye_visible_pair_count": len(expected_pairs),
        "compared_pair_count": len(actual_pairs),
        "skipped_visible_pairs_s": [pair for pair in expected_pairs if pair not in actual_pairs],
        "supported_s": supported_s,
        "eye_held_s_within_supported": eye_held_s,
        "model_held_s_within_supported": model_held_s,
        "endpoints": measured,
    }


def reversals_within(run, fps):
    rows = run["rows"]
    width = round(TURN_SIDE_S * fps)
    xy = np.array([[row["dx"], row["dy"]] for row in rows])
    if len(xy) < 2 * width:
        return []
    shifts = np.vstack([np.zeros(2), np.cumsum(xy, axis=0)])
    length = np.r_[0, np.cumsum(np.linalg.norm(xy, axis=1))]
    candidates = []
    for idx in range(width, len(xy) - width + 1):
        left = shifts[idx] - shifts[idx - width]
        right = shifts[idx + width] - shifts[idx]
        norms = np.linalg.norm(left), np.linalg.norm(right)
        if min(norms) < TURN_SHIFT_PX:
            continue
        if min(norms[0] / (length[idx] - length[idx-width]),
               norms[1] / (length[idx+width] - length[idx])) < .78:
            continue
        alignment = float(np.dot(left, right) / math.prod(norms))
        if alignment <= TURN_COS:
            t = rows[min(idx, len(rows)-1)]["start"]
            if candidates and t - candidates[-1][0] < .65:
                if alignment < candidates[-1][1]:
                    candidates[-1] = (t, alignment)
            else:
                candidates.append((t, alignment))
    return [t for t, _ in candidates]


def revisits_within(run, cap, fps, center, mask):
    if run["end_s"] - run["start_s"] < RETURN_SECONDS:
        return []
    xy = np.array([[row["dx"], row["dy"]] for row in run["rows"]])
    positions = np.vstack([np.zeros(2), np.cumsum(xy, axis=0)])
    if np.linalg.norm(np.ptp(positions, axis=0)) < RETURN_EXCURSION_PX:
        return []
    samples = timeline_indices(fps, run["start_s"], run["end_s"], ANALYSIS_HZ)
    anchors = []
    events = []
    for index in range(0, len(positions), ANALYSIS_HZ // 2):
        tick, source_index = samples[index]
        cap.set(cv2.CAP_PROP_POS_FRAMES, source_index)
        ok, frame = cap.read()
        if not ok:
            continue
        t = tick / ANALYSIS_HZ
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        current = keyframe(gray, mask, t, positions[index])
        if not events or t - events[-1]["return_s"] >= RETURN_SECONDS:
            for idx, prior in anchors:
                if t - prior["t"] < RETURN_SECONDS:
                    continue
                distance = np.linalg.norm(positions[idx:index+1] - positions[idx], axis=1)
                if distance.max() >= RETURN_EXCURSION_PX and similar_view(prior, current, center, mask):
                    events.append({"left_s": prior["t"], "return_s": t})
                    break
        anchors.append((index, current))
    return events


def matrix_report(runs):
    good = []
    missing = []
    for run in runs:
        start, end = run["start_s"], run["end_s"]
        if run["valid"]:
            matrix = [[row["start"], row["end"], row["dx"], row["dy"], row["log_scale"],
                       row["roll_degrees"], row["inliers"]] for row in run["rows"]]
            good.append({"start_s": start, "end_s": end, "matrix": matrix})
        else:
            missing.append({"start_s": start, "end_s": end,
                            "reasons": dict(Counter(r["reason"] for r in run["rows"]))})
    return good, missing


def measure_window(cap, fps, review):
    rows, center, mask = rows_from_video(cap, fps, review["start_s"], review["end_s"])
    runs = split_runs(rows)
    good = [r for r in runs if r["valid"]]
    matrices, gaps = matrix_report(runs)
    result = {"review": review, "block_matrices": matrices, "unobserved_intervals": gaps,
              "tracking": fragmentation(runs, rows[-1]["end"] - rows[0]["start"])}
    if review["phase"] == "near":
        result["near_comparison"] = near_test(good, review["samples"], ANALYSIS_HZ, center)
    else:
        reversals = [t for b in good for t in reversals_within(b, ANALYSIS_HZ)]
        revisits = [event for b in good for event in revisits_within(b, cap, fps, center, mask)]
        both_sides = lambda t: containing_run(good, t - TURN_SIDE_S, t + TURN_SIDE_S) is not None
        return_support = lambda t: containing_run(good, t - RETURN_SECONDS, t) is not None
        result.update(
            reversal_eligible_time_s=sum(max(0., b["end_s"] - b["start_s"] - 2*TURN_SIDE_S) for b in good),
            manual_reversal_times_with_support=[t for t in review["reversals_s"] if both_sides(t)],
            automatic_reversals_s=reversals,
            automatic_revisits=revisits,
            reversal_comparison=compare_events(review["reversals_s"], reversals, both_sides),
            revisit_comparison=compare_events(review["revisits_s"], [r["return_s"] for r in revisits], return_support),
        )
    return result


def tracking_summary(parts):
    durations = sum(w["duration_s"] for w in parts)
    covered = sum(w["valid_s"] for w in parts)
    rates = {k: sum(w["break_counts_by_min_duration_s"][k] for w in parts) * 60 / durations
             for k in (f"{v:.2f}" for v in GAP_THRESHOLDS_S)}
    lengths = [n for w in parts for n in w["block_lengths_s"]]
    return {
        "duration_s": durations, "valid_s": covered, "unknown_s": durations-covered,
        "valid_fraction": covered/durations, "valid_blocks": len(lengths),
        "median_block_s": float(np.median(lengths)) if lengths else None,
        "longest_block_s": max(lengths, default=0.),
        "breaks_per_minute_by_min_duration_s": rates,
    }


def prior_far(old):
    return tracking_summary([fragmentation(split_runs(w["motion"]), w["review"]["end_s"] - w["review"]["start_s"])
                             for w in old["windows"] if w["review"]["phase"] == "far"])


def group_check(videos):
    comparisons = {}
    for phase in ("near", "far", "prior_far"):
        directions = [("unknown_fraction", None), ("block_count_per_minute", None)]
        directions.extend(("gaps_"+f"{t:.2f}", f"{t:.2f}") for t in GAP_THRESHOLDS_S)
        for key, threshold in directions:
            def value(clip):
                item = clip["summary"][phase]
                if threshold is not None:
                    return item["breaks_per_minute_by_min_duration_s"][threshold]
                if key == "unknown_fraction":
                    return 1 - item["valid_fraction"]
                return item["valid_blocks"] * 60 / item["duration_s"]
            pass_values = [value(v) for v in videos if v["group"] == "PASS"]
            fail_values = [value(v) for v in videos if v["group"] == "FAIL"]
            border_values = [value(v) for v in videos if v["group"] == "BORDERLINE"]
            pairs = [b-a for a in pass_values for b in fail_values]
            ordered = sum(.5 if math.isclose(d, 0., abs_tol=1e-8) else float(d > 0) for d in pairs)
            comparisons[f"{phase}.{key}"] = {"ordered_as_hypothesized": ordered, "pairs": len(pairs),
                                              "pass": pass_values, "fail": fail_values, "borderline": border_values}
    return comparisons


def run_video(path, review, previous):
    with path.open("rb") as source:
        checksum = hashlib.file_digest(source, "sha256").hexdigest()
    if checksum != previous["video_sha256"]:
        raise ValueError(f"Video changed after earlier review: {path.name}")
    cap = cv2.VideoCapture(str(path))
    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        if not cap.isOpened() or not fps:
            raise ValueError(f"Could not open {path.name}")
        windows = [measure_window(cap, fps, w) for w in sorted(review["windows"], key=lambda item: item["start_s"])]
    finally:
        cap.release()
    summary = {phase: tracking_summary([w["tracking"] for w in windows if w["review"]["phase"] == phase])
               for phase in ("near", "far")}
    summary["prior_far"] = prior_far(previous)
    return {"id": review["id"], "group": review["group"], "filename": path.name, "fps": fps,
            "video_sha256": checksum, "summary": summary, "windows": windows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review", type=Path, required=True)
    parser.add_argument("--prior", type=Path, required=True)
    parser.add_argument("--data", type=Path, default=Path(__file__).resolve().parents[2] / "데이터" / "수행결과물")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error("The output already exists.")
    cv2.setNumThreads(1)
    cv2.setRNGSeed(1024)
    annotations = json.loads(args.review.read_text(encoding="utf-8-sig"))
    prior = json.loads(args.prior.read_text(encoding="utf-8-sig"))
    label_sha = hashlib.sha256(args.review.read_bytes()).hexdigest()
    if label_sha != prior["annotation_file_sha256"]:
        parser.error("The previous report must use the same human-marked windows.")
    inputs = {p.name: p for p in args.data.glob("*/*") if p.suffix.lower() in {".avi", ".mp4"}}
    previous = {v["id"]: v for v in prior["videos"]}
    videos = []
    for review in annotations["videos"]:
        v = run_video(inputs[review["video"]], review, previous[review["id"]])
        videos.append(v)
        print(f'{v["filename"]} near/far motion blocks: '
              f'{v["summary"]["near"]["valid_blocks"]}/{v["summary"]["far"]["valid_blocks"]}', flush=True)
    output = {
        "annotation_sha256": label_sha,
        "prior_sha256": hashlib.sha256(args.prior.read_bytes()).hexdigest(),
        "matrix_columns": COLUMNS,
        "analysis_hz": ANALYSIS_HZ,
        "sampling": "60 Hz timeline with distinct nearest source frames; no duplicated or interpolated observations.",
        "gap_rule": "Every bad link ends the block; longer-gap thresholds affect the count only.",
        "runtime": {"python": sys.version.split()[0], "opencv": cv2.__version__, "numpy": np.__version__},
        "group_comparison": group_check(videos),
        "videos": videos,
    }
    payload = json.dumps(output, indent=2, ensure_ascii=False, allow_nan=False)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("x", newline="\n", encoding="utf-8") as target:
        target.write(payload + "\n")


if __name__ == "__main__":
    main()


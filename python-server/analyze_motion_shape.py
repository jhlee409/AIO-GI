"""Find scale-free path shape and smoothness indicators in the EMT-L reference clips."""

import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import sys

import numpy as np

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from shape_temporal import measure_window


HZ = 60
WINDOWS = (.60, 1.20)
SHAPE_KEYS = ("line_deviation", "backtrack_fraction", "heading_variation",
              "speed_irregularity", "constant_velocity_deviation", "log_dimensionless_jerk")
KEYS = (*SHAPE_KEYS, "travel_px")
MIN_TRAVEL_PX = 3.
MIN_BIN_WINDOWS = 4
PRIMARY_Q = .75


def continuous_pairs(valid):
    """Return start-inclusive, end-exclusive link intervals, never crossing a failed link."""
    edges = np.diff(np.r_[False, valid, False].astype(np.int8))
    return list(zip(np.flatnonzero(edges == 1), np.flatnonzero(edges == -1)))


def camera_path(links):
    """Recover the apparent camera centre in the first image's coordinate system."""
    if links.ndim != 2 or links.shape[1] < 4 or not np.isfinite(links[:, :4]).all():
        raise ValueError("A trajectory requires consecutive finite inter-image transforms.")
    scale_rotation = np.exp(links[:, 2] + 1j * np.deg2rad(links[:, 3]))
    shift = links[:, 0] + 1j * links[:, 1]
    transform = 1. + 0j
    translation = 0. + 0j
    camera = [0. + 0j]
    for a, b in zip(scale_rotation, shift):
        transform *= a
        translation = a * translation + b
        camera.append(-translation / transform)
    positions = np.array(camera)
    return np.column_stack((positions.real, positions.imag))


def valid_windows(links, bounds, seconds):
    start, stop = bounds
    window = round(seconds * HZ)
    segment = links[start:stop]
    valid = np.isfinite(segment).all(axis=1)
    blocks = continuous_pairs(valid)
    rows = []
    below_noise = unavailable = complete = 0
    for first, last in blocks:
        for offset in range(first, last - window + 1, window):
            complete += 1
            coords = camera_path(segment[offset:offset + window])
            result = measure_window(coords, HZ)
            if result is None or any(result[key] is None or not math.isfinite(result[key]) for key in KEYS):
                unavailable += 1
                continue
            if result["travel_px"] < MIN_TRAVEL_PX:
                below_noise += 1
                continue
            t0 = (start + offset) / HZ
            rows.append({"start_s": t0, "end_s": t0 + seconds,
                         **{key: float(result[key]) for key in KEYS}})
    return rows, {
        "duration_s": (stop - start) / HZ,
        "valid_motion_s": float(np.count_nonzero(valid) / HZ),
        "continuous_blocks": len(blocks),
        "full_windows_in_continuous_motion": complete,
        "below_minimum_travel": below_noise,
        "geometrically_unavailable": unavailable,
        "measured_windows": len(rows),
        "measured_s": seconds * len(rows),
    }


def table_values(clips, seconds, phase, quantile):
    result = []
    for clip in clips:
        windows = clip["samples"][str(seconds)][phase]["windows"]
        values = {key: float(np.quantile([w[key] for w in windows], quantile)) for key in KEYS} if windows else None
        result.append({k: clip[k] for k in ("filename", "group")} | {"values": values})
    return result


def matched_travel(clips, seconds, quantile=PRIMARY_Q):
    """Estimate the same clip-level quantile in common ranges of apparent travel."""
    records = [clip["samples"][str(seconds)]["whole"]["windows"] for clip in clips]
    if any(len(rows) < MIN_BIN_WINDOWS * 2 for rows in records):
        return {"status": "too_few_motion_windows"}
    possible = [np.quantile([row["travel_px"] for row in rows], [.20, .80]) for rows in records]
    low = max(item[0] for item in possible)
    high = min(item[1] for item in possible)
    if high <= low:
        return {"status": "no_shared_central_range"}
    edges = np.geomspace(low, high, 4)
    bins, samples = [], []
    for left, right in zip(edges, edges[1:]):
        subsets = [[r for r in rows if left <= r["travel_px"] < right] for rows in records]
        bins.append({"bounds_px": [float(left), float(right)], "clip_counts": [len(s) for s in subsets],
                     "eligible": all(len(s) >= MIN_BIN_WINDOWS for s in subsets)})
        if bins[-1]["eligible"]:
            samples.append(subsets)
    if not samples:
        return {"status": "no_common_bin_with_enough_windows", "bins": bins}
    values = []
    for i, clip in enumerate(clips):
        features = {k: float(np.mean([np.quantile([w[k] for w in subset[i]], quantile)
                                     for subset in samples])) for k in KEYS}
        values.append({k: clip[k] for k in ("filename", "group")} | {"values": features})
    return {"status": "ok", "bounds_px": [float(low), float(high)], "bins": bins, "clips": values}


def quality_score(train, item, keys):
    """Prespecified severity direction, with scaling estimated only from held-in clips."""
    x = np.array([[r["values"][k] for k in keys] for r in train])
    y = np.array([item["values"][k] for k in keys])
    scale = x.std(axis=0)
    active = scale > 1e-10
    if not np.any(active):
        return 0.
    passes = np.array([r["group"] == "PASS" for r in train])
    centre = (x[passes].mean(axis=0) + x[~passes].mean(axis=0)) / 2
    return float(-np.mean(((y[active] - centre[active]) / scale[active])))


def class_rank(rows):
    known = [r for r in rows if r["values"] is not None and r["group"] in {"PASS", "FAIL"}]
    passes = [r for r in known if r["group"] == "PASS"]
    fails = [r for r in known if r["group"] == "FAIL"]
    ordering = {}
    if not passes or not fails:
        return ordering
    for key in KEYS:
        pass_values = [a["values"][key] for a in passes]
        fail_values = [b["values"][key] for b in fails]
        deltas = [b - a for a in pass_values for b in fail_values]
        ties = sum(math.isclose(d, 0., abs_tol=1e-9) for d in deltas)
        credit = sum(d > 1e-9 for d in deltas) + ties / 2
        details = []
        if key != "travel_px" and min(len(passes), len(fails)) >= 2:
            for item in known:
                score = quality_score([r for r in known if r is not item], item, (key,))
                predicted = "TIE" if abs(score) <= 1e-9 else "PASS" if score > 0 else "FAIL"
                details.append({"filename": item["filename"], "group": item["group"],
                                "predicted": predicted, "correct": predicted == item["group"]})
        ordering[key] = {"pass_lower": credit, "pairs": len(deltas), "ties": ties,
                         "pass_clips": len(passes), "fail_clips": len(fails),
                         "pass_range": [min(pass_values), max(pass_values)],
                         "fail_range": [min(fail_values), max(fail_values)],
                         "gap_fail_min_minus_pass_max": min(fail_values) - max(pass_values),
                         "leave_one_correct": sum(row["correct"] for row in details),
                         "leave_one_classified": len(details), "left_out": details}
    return ordering


def joint_rank(rows, keys):
    known = [r for r in rows if r["values"] is not None and r["group"] in {"PASS", "FAIL"}]
    passes = [r for r in known if r["group"] == "PASS"]
    fails = [r for r in known if r["group"] == "FAIL"]
    if min(len(passes), len(fails)) < 2:
        return None
    count = 0
    for g in passes:
        for b in fails:
            train = [r for r in known if r is not g and r is not b]
            delta = quality_score(train, g, keys) - quality_score(train, b, keys)
            count += .5 if abs(delta) <= 1e-9 else float(delta > 0)
    correct = 0
    for item in known:
        score = quality_score([r for r in known if r is not item], item, keys)
        correct += int((score > 1e-9 and item["group"] == "PASS")
                       or (score < -1e-9 and item["group"] == "FAIL"))
    return {"keys": keys, "held_pair_credit": count, "held_pairs": len(passes) * len(fails),
            "leave_one_correct": correct, "leave_one_classified": len(known)}


def load_clip(path, benchmark, phases):
    with np.load(path, allow_pickle=False) as data:
        link = data["link"]
        meta = json.loads(data["metadata"].item())
    reference = benchmark[meta["filename"]]
    if (meta["sha256"] != reference["video_sha256"] or meta["group"] != reference["group"]
            or meta["fps"] != HZ or len(link) != meta["frame_count"] - 1
            or link.shape != (meta["frame_count"] - 1, 5)):
        raise ValueError(f"Unexpected motion cache for {path.name}")
    requests = {"whole": [(0, len(link))]}
    for w in phases[meta["filename"]]:
        requests.setdefault(w["phase"], []).append((round(w["start_s"]*HZ), round(w["end_s"]*HZ)))
    meta["motion_link_cache_sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    meta["samples"] = {}
    for seconds in WINDOWS:
        phases_out = {}
        for phase, bounds in requests.items():
            windows, coverage = [], Counter()
            for bounds_item in bounds:
                chosen, counts = valid_windows(link, bounds_item, seconds)
                windows.extend(chosen)
                coverage.update(counts)
            phases_out[phase] = {"coverage": dict(coverage), "windows": windows}
        meta["samples"][str(seconds)] = phases_out
    return meta


def make_report(clips, prior):
    analysis = {}
    for seconds in WINDOWS:
        ranges = {}
        for phase in ("whole", "near", "far"):
            p75 = table_values(clips, seconds, phase, PRIMARY_Q)
            mid = table_values(clips, seconds, phase, .50)
            ranges[phase] = {"clipValues_p75": p75, "rank_p75": class_rank(p75),
                             "clipValues_median": mid, "rank_median": class_rank(mid),
                             "combined_line_and_jerk_p75": joint_rank(p75, ("line_deviation", "log_dimensionless_jerk"))}
        match = matched_travel(clips, seconds)
        if match["status"] == "ok":
            match["rank"] = class_rank(match["clips"])
            match["combined_line_and_jerk"] = joint_rank(match["clips"], ("line_deviation", "log_dimensionless_jerk"))
        median_match = matched_travel(clips, seconds, .50)
        if median_match["status"] == "ok":
            median_match["rank"] = class_rank(median_match["clips"])
        analysis[str(seconds)] = {"phases": ranges, "matched_apparent_travel": match,
                                  "matched_apparent_travel_median": median_match}
    return {
        "analysis_hz": HZ, "windows_s": WINDOWS, "primary_quantile": PRIMARY_Q,
        "minimum_apparent_travel_px": MIN_TRAVEL_PX,
        "whole_window_definition": "Nonoverlapping tiles inside contiguous valid frame-link blocks. No interpolation across gaps.",
        "path_definition": "Inverse accumulated local image similarity, camera centre in the first frame of each window.",
        "validation": "Fixed direction (smaller = smoother for shape features), video-level ranking and leave-one-clip-out midpoint. The boundary clip is described but not fitted.",
        "earlier_operational_score": prior["existing_deployed_score"],
        "earlier_three_behavior_variables": {k: prior["combinations"]["legacy_behavior_3"][k]
                                             for k in ("pairwise_order_credit","pairs","correct_videos","videos")},
        "summaries": analysis, "clips": clips,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--links", type=Path, required=True)
    parser.add_argument("--developer", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error("Output already exists.")
    reports = args.developer / "reports"
    prior_path = reports / "FEATURE_COMBINATIONS_60HZ_20261208.json"
    review_path = reports / "BEHAVIOR_ANNOTATIONS_20261208.json"
    prior = json.loads(prior_path.read_text(encoding="utf-8-sig"))
    reviews = json.loads(review_path.read_text(encoding="utf-8-sig"))
    benchmark = {row["filename"]: row for row in prior["videos"]}
    phases = {row["video"]: row["windows"] for row in reviews["videos"]}
    paths = {name: args.links / (Path(name).stem + ".npz") for name in benchmark}
    clips = [load_clip(path, benchmark, phases) for name, path in sorted(paths.items())]
    result = {
        "input_legacy_comparison_sha256": hashlib.sha256(prior_path.read_bytes()).hexdigest(),
        "input_visual_review_sha256": hashlib.sha256(review_path.read_bytes()).hexdigest(),
        "runtime": {"python": sys.version.split()[0], "numpy": np.__version__},
        **make_report(clips, prior),
    }
    payload = json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("x", encoding="utf-8", newline="\n") as stream:
        stream.write(payload+"\n")


if __name__ == "__main__":
    main()


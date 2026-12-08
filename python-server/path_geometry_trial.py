"""Measure EMT-L path geometry by equal apparent travel on gap- and hold-free tracks."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from analyze_motion_shape import HZ, camera_path, continuous_pairs


HOLD_SECONDS = 0.30
HOLD_DIAMETER_PX = 0.5
HOLD_RADIUS_PX = 100.0
STATION_PX = 1.0
TRAVEL_PX = 12
TURN_FLOOR_DEG = 8.0
MIN_RUN_TRAVEL_PX = 5.0
EPS = 1e-9


def still_links(links, hold_seconds=HOLD_SECONDS, *, sample_hz=HZ):
    """Mark stable-image dwell using an envelope in a consecutive block."""
    sample_count = max(1, round(hold_seconds * sample_hz))
    if len(links) < sample_count:
        return np.zeros(len(links), dtype=bool)

    points = camera_path(links)
    log_scale = np.r_[0.0, np.cumsum(links[:, 2])]
    roll = np.r_[0.0, np.cumsum(np.deg2rad(links[:, 3]))]
    def span(series):
        return np.ptp(sliding_window_view(series, sample_count + 1), axis=-1)
    # Convert the centre span in the first image's coordinates back to the
    # local image scale at the beginning of each dwell test.
    centre = np.hypot(span(points[:, 0]), span(points[:, 1])) * np.exp(log_scale[:-sample_count])
    radial = HOLD_RADIUS_PX * np.hypot(span(log_scale), span(roll))
    starts = np.flatnonzero((centre < HOLD_DIAMETER_PX) & (radial < HOLD_DIAMETER_PX))
    changes = np.zeros(len(links) + 1, dtype=np.int32)
    changes[starts] += 1
    changes[starts + sample_count] -= 1
    return np.cumsum(changes[:-1]) > 0


def equal_distance(points, spacing=STATION_PX):
    """Interpolate by polyline length, omitting repeated coordinates."""
    lengths = np.linalg.norm(np.diff(points, axis=0), axis=1)
    moving = lengths > EPS
    cumulative = np.r_[0.0, np.cumsum(np.where(moving, lengths, 0.0))]
    anchors = np.r_[True, moving]
    total = float(cumulative[-1])
    count = int(np.floor((total + EPS) / spacing))
    distances = np.arange(count + 1) * spacing
    positions = np.column_stack([
        np.interp(distances, cumulative[anchors], points[anchors, component])
        for component in range(2)
    ])
    frames = np.interp(distances, cumulative[anchors], np.flatnonzero(anchors))
    return positions, frames, total


def smooth_stations(points):
    """Apply the same distance-based filter to all path geometry."""
    filtered = points.copy()
    filtered[1:-1] = (points[:-2] + 6 * points[1:-1] + points[2:]) / 8
    return filtered


def station_turns(points):
    """Return one signed turn per interior station. Zero-length chords are missing."""
    edges = np.diff(points, axis=0)
    usable = np.linalg.norm(edges, axis=1) > EPS
    adjacent = usable[:-1] & usable[1:]
    first, second = edges[:-1][adjacent], edges[1:][adjacent]
    cross = first[:, 0] * second[:, 1] - first[:, 1] * second[:, 0]
    turns = np.full(len(adjacent), np.nan)
    turns[adjacent] = np.rad2deg(np.arctan2(cross, np.sum(first * second, axis=1)))
    return turns


def measure_shape(points):
    """Measure lateral spread and oscillating signed turns on equally spaced stations."""
    filtered = smooth_stations(points)
    centered = filtered - filtered.mean(axis=0)
    minor, major = np.maximum(np.linalg.eigvalsh(centered.T @ centered), 0)
    line_deviation = np.sqrt(minor / (minor + major)) if major > EPS else None
    corners = station_turns(filtered)
    turns = corners[np.isfinite(corners)]
    if not len(turns) or line_deviation is None:
        return None
    left = np.maximum(turns - TURN_FLOOR_DEG, 0).sum()
    right = np.maximum(-turns - TURN_FLOOR_DEG, 0).sum()
    return {
        "line_deviation": float(line_deviation),
        "waviness_deg": float(2 * min(left, right) / len(corners)),
        "largest_turn_deg": float(np.max(np.abs(turns))),
    }


def analyze_paths(links, bounds, travel_px=TRAVEL_PX, step_px=STATION_PX, *, sample_hz=HZ):
    stride = round(travel_px / step_px)
    windows, runs, holds = [], [], []
    counts = Counter(source_links=0, valid_links=0, hold_links=0,
                     uninterrupted_runs=0, short_runs=0)
    for start, end in bounds:
        segment = links[start:end]
        valid = np.isfinite(segment).all(axis=1)
        counts["source_links"] += len(segment)
        counts["valid_links"] += int(valid.sum())
        for first, stop in continuous_pairs(valid):
            tracked = segment[first:stop]
            origin = start + first
            quiet = still_links(tracked, sample_hz=sample_hz)
            counts["hold_links"] += int(quiet.sum())
            holds.extend({"start_s": (origin + int(left)) / sample_hz, "end_s": (origin + int(right)) / sample_hz}
                         for left, right in continuous_pairs(quiet))
            for left, right in continuous_pairs(~quiet):
                counts["uninterrupted_runs"] += 1
                o = origin + int(left)
                points, positions, length = equal_distance(camera_path(tracked[left:right]), step_px)
                usable_count = (len(points) - 1) // stride
                counts["short_runs"] += int(usable_count == 0)
                run_geometry = measure_shape(points) if length >= MIN_RUN_TRAVEL_PX else None
                runs.append({
                    "start_s": o / sample_hz, "end_s": (origin + int(right)) / sample_hz,
                    "travel_px": length, "windows": usable_count, "geometry": run_geometry,
                })
                for begin in range(0, usable_count * stride, stride):
                    final = begin + stride
                    piece = points[begin:final + 1]
                    geometry = measure_shape(piece)
                    if geometry is not None:
                        windows.append({
                            "start_s": float((o + positions[begin]) / sample_hz),
                            "end_s": float((o + positions[final]) / sample_hz),
                            **geometry,
                            "points": (piece - piece[0]).round(5).tolist(),
                        })
    return {"coverage": dict(counts), "hold_intervals": holds, "runs": runs, "windows": windows}


def summarize(clips, phases):
    summary = {}
    for phase in phases:
        rows = []
        for clip in clips:
            scope = clip["metrics"][phase]
            windows = scope["windows"]
            metrics = {}
            for label, key in (("waviness_p75_deg", "waviness_deg"), ("line_p75", "line_deviation"),
                               ("largest_turn_p75_deg", "largest_turn_deg")):
                metrics[label] = float(np.quantile([w[key] for w in windows], .75)) if windows else None
            rows.append({"filename": clip["filename"], "group": clip["group"],
                         "windows": len(windows), "hold_seconds": scope["coverage"]["hold_links"] / HZ,
                         **metrics})
        summary[phase] = rows
    return summary


def ordered_pairs(rows, key):
    passed = [r[key] for r in rows if r["group"] == "PASS" and r[key] is not None]
    failed = [r[key] for r in rows if r["group"] == "FAIL" and r[key] is not None]
    outcomes = [0.5 if abs(f - p) < EPS else float(f > p) for p in passed for f in failed]
    return {"pass_lower": sum(outcomes), "pairs": len(outcomes)}


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def load_inputs(project, link_dir, video_dir):
    reports = project / "reports"
    source = reports / "MOTION_SHAPE_60HZ_20261208.json"
    annotation = reports / "BEHAVIOR_ANNOTATIONS_20261208.json"
    prior = json.loads(source.read_text(encoding="utf-8-sig"))
    annotated = json.loads(annotation.read_text(encoding="utf-8-sig"))
    phases = {row["video"]: row["windows"] for row in annotated["videos"]}
    native = list(video_dir.rglob("*.avi"))
    inputs = []
    for clip in prior["clips"]:
        name = clip["filename"]
        digest = clip["sha256"]
        matches = [p for p in native if p.name == name]
        if len(matches) != 1 or sha256(matches[0]) != digest:
            raise ValueError(f"Original video does not match the benchmark: {name}")
        cache = link_dir / (Path(name).stem + ".npz")
        cache_sha = sha256(cache)
        if cache_sha != clip["motion_link_cache_sha256"]:
            raise ValueError(f"Motion cache hash mismatch: {name}")
        with np.load(cache, allow_pickle=False) as saved:
            links = saved["link"]
            metadata = json.loads(saved["metadata"].item())
        if (metadata["filename"] != name or metadata["sha256"] != digest
                or metadata["fps"] != HZ or metadata["group"] != clip["group"]
                or links.shape != (clip["frame_count"] - 1, 5)):
            raise ValueError(f"Unexpected motion cache format: {name}")
        intervals = {"whole": [(0, len(links))], "far": []}
        for item in phases[name]:
            if item["phase"] == "far":
                start, end = round(item["start_s"] * HZ), round(item["end_s"] * HZ)
                if not 0 <= start < end <= len(links):
                    raise ValueError(f"Far review bounds outside clip: {name}")
                intervals["far"].append((start, end))
        inputs.append(({"filename": name, "group": clip["group"], "source_video_sha256": digest,
                        "cache_sha256": cache_sha}, links, intervals))
    return inputs, {"earlier_motion_report_sha256": sha256(source),
                    "far_annotations_sha256": sha256(annotation), "sample_hz": HZ}


def run_comparison(inputs, travel_px, step_px):
    clips = [
        {**clip, "metrics": {phase: analyze_paths(links, bounds, travel_px, step_px)
                            for phase, bounds in intervals.items()}}
        for clip, links, intervals in inputs
    ]
    summaries = summarize(clips, ("whole", "far"))
    ranking = {scope: {key: ordered_pairs(rows, key)
                       for key in ("waviness_p75_deg", "line_p75", "largest_turn_p75_deg")}
               for scope, rows in summaries.items()}
    return clips, summaries, ranking


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--developer", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--links", type=Path, required=True)
    parser.add_argument("--videos", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error("Output already exists.")
    videos = args.videos or args.developer.parent / "데이터" / "수행결과물"
    inputs, provenance = load_inputs(args.developer, args.links, videos)
    clips, summaries, ranking = run_comparison(inputs, TRAVEL_PX, STATION_PX)
    sensitivity = []
    for travel_px, step_px in ((8, 1.0), (16, 1.0), (12, 2.0)):
        _, series, order = run_comparison(inputs, travel_px, step_px)
        sensitivity.append({"section_travel_px": travel_px, "sample_every_px": step_px,
                            "summaries": series, "ordering": order})
    result = {
        "provenance": provenance,
        "parameters": {"sample_every_px": STATION_PX, "section_travel_px": TRAVEL_PX,
                       "hold_seconds": HOLD_SECONDS, "hold_diameter_px": HOLD_DIAMETER_PX,
                       "rotation_scale_radius_px": HOLD_RADIUS_PX,
                       "minor_turn_allowance_deg": TURN_FLOOR_DEG,
                       "minimum_single_run_travel_px": MIN_RUN_TRAVEL_PX},
        "clips": clips, "summaries": summaries, "ordering": ranking, "sensitivity": sensitivity,
    }
    with args.out.open("x", encoding="utf-8", newline="\n") as destination:
        json.dump(result, destination, ensure_ascii=False, allow_nan=False, indent=2)
        destination.write("\n")


if __name__ == "__main__":
    main()

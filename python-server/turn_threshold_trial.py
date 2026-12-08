
"""Compare EMT-L heading changes without time or speed scores."""
import argparse
import json
from pathlib import Path
import sys

import numpy as np

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from analyze_motion_shape import HZ, camera_path, continuous_pairs
from path_geometry_trial import EPS, MIN_RUN_TRAVEL_PX, equal_distance, load_inputs, still_links
from path_geometry_trial import smooth_stations, station_turns


THRESHOLDS = (40, 50, 60, 70, 80, 90)
STEPS_PX = (1, 2)


def group_turns(angles):
    """Group adjacent >=40 degree stations and return their peak indices."""
    absolute = np.abs(angles)
    indices = []
    for start, end in continuous_pairs(absolute >= THRESHOLDS[0] - EPS):
        indices.append(int(start + np.argmax(absolute[start:end])))
    return indices


def measure_turns(links, bounds, step_px, *, sample_hz=HZ):
    events = []
    distance = 0
    eligible_runs = 0
    for start, stop in bounds:
        block = links[start:stop]
        for begin, end in continuous_pairs(np.isfinite(block).all(axis=1)):
            tracked = block[begin:end]
            for left, right in continuous_pairs(~still_links(tracked, sample_hz=sample_hz)):
                points, frame_offsets, travel = equal_distance(camera_path(tracked[left:right]), step_px)
                if travel < MIN_RUN_TRAVEL_PX or len(points) < 3:
                    continue
                angles = station_turns(smooth_stations(points))
                if not np.isfinite(angles).any():
                    continue
                eligible_runs += 1
                distance += (len(points) - 1) * step_px
                origin = start + begin + left
                for peak in group_turns(angles):
                    events.append({
                        "time_s": float(origin + frame_offsets[peak + 1]) / sample_hz,
                        "angle_deg": float(abs(angles[peak])),
                    })
    counts = {str(threshold): sum(e["angle_deg"] >= threshold - EPS for e in events)
              for threshold in THRESHOLDS}
    return {"exposure_px": distance, "eligible_runs": eligible_runs, "counts": counts,
            "per_100px": {k: n * 100 / distance if distance else None for k, n in counts.items()},
            "events": events}


def compare_pairs(rows):
    """Use the seven clips as units and keep the boundary clip descriptive."""
    comparisons = {}
    for threshold in map(str, THRESHOLDS):
        observed = {label: [r["per_100px"][threshold] for r in rows
                            if r["group"] == label and r["per_100px"][threshold] is not None]
                    for label in ("PASS", "FAIL")}
        passed, failed = observed["PASS"], observed["FAIL"]
        pairs = [f - p for p in passed for f in failed]
        comparisons[threshold] = {
            "pass_lower": sum(.5 if abs(gap) < EPS else float(gap > 0) for gap in pairs),
            "total_pairs": len(pairs),
            "complete_separation": bool(pairs) and max(passed) < min(failed) - EPS,
        }
    return comparisons


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--developer", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--links", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error("Output already exists.")
    source = args.developer.parent / "데이터" / "수행결과물"
    inputs, provenance = load_inputs(args.developer, args.links, source)
    distances = {}
    scores = {}
    for step in STEPS_PX:
        label = f"{step}px"
        distances[label] = {
            scope: [{**clip, **measure_turns(links, intervals[scope], step)}
                    for clip, links, intervals in inputs]
            for scope in ("whole", "far")
        }
        scores[label] = {scope: compare_pairs(rows) for scope, rows in distances[label].items()}
    result = {"provenance": provenance, "thresholds_deg": THRESHOLDS,
              "event_definition": "Group adjacent stations at 40 degrees or more and keep the maximum. Count each event once per cumulative threshold.",
              "distances": distances, "ordering": scores}
    with args.out.open("x", encoding="utf-8", newline="\n") as output:
        json.dump(result, output, ensure_ascii=False, allow_nan=False, indent=2)
        output.write("\n")


if __name__ == "__main__":
    main()

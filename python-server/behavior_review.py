"""EMT-L exploratory video review. Reads premarked windows and writes an independent report."""

import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import sys

import cv2
import numpy as np

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from marker_detection import detect_markers, view_mask, viewport_center
from marker_distance import FLOW_SETTINGS, local_transform


HZ = 20
HOLD_WIDTHS = .35
TURN_COS = -.5
TURN_DURATION = .3
TURN_SHIFT = 7.0
MIN_RETURN_SECONDS = 1.5
MIN_EXCURSION_PX = 32
MATCH_SECONDS = 1.0
ORB = None


def samples_for(cap, fps, start, end):
    first = round(start * fps)
    cap.set(cv2.CAP_PROP_POS_FRAMES, first)
    cursor = first
    times = [round(start + step / HZ, 3) for step in range(math.floor((end - start) * HZ + 1e-6) + 1)]
    if not math.isclose(times[-1], end, abs_tol=1e-7):
        times.append(end)
    for t in times:
        index = round(t * fps)
        while cursor <= index:
            grabbed = cap.grab()
            cursor += 1
            if not grabbed:
                break
        ok, frame = cap.retrieve() if grabbed else (False, None)
        yield t, frame if ok else None


def nearby_marker(frame, predicted, diameter):
    choices = []
    for marker in detect_markers(frame):
        center = np.asarray(marker["center"])
        miss = float(np.linalg.norm(center - predicted))
        size_delta = abs(math.log(marker["diameter"] / diameter))
        if miss <= max(4.5, diameter * .18) and size_delta <= .26:
            choices.append((miss / diameter + size_delta, marker))
    choices.sort(key=lambda entry: entry[0])
    if not choices or (len(choices) > 1 and choices[1][0] - choices[0][0] < .12):
        return None
    return choices[0][1]


def as_target(center, width):
    return {"center": tuple(map(float, center)), "diameter": float(width)}


def patch_context(gray, center, diameter):
    side = max(20, round(diameter * 1.75))
    if not (side / 2 <= center[0] < gray.shape[1] - side / 2
            and side / 2 <= center[1] < gray.shape[0] - side / 2):
        return None
    patch = cv2.getRectSubPix(gray, (side, side), tuple(map(float, center)))
    return cv2.resize(patch, (36, 36), interpolation=cv2.INTER_AREA)


def match_local_anchor(frame, gray, last_gray, last):
    """Try a short-gap re-identification using the marker's surrounding appearance."""
    old_center = np.asarray(last["center"])
    size = last["diameter"]
    base = patch_context(last_gray, old_center, size)
    if base is None or base.std() < 12:
        return None
    candidates = []
    for target in detect_markers(frame):
        center = np.asarray(target["center"])
        if np.linalg.norm(center - old_center) > max(13, .45 * size):
            continue
        if not .80 <= target["diameter"] / size <= 1.25:
            continue
        image = patch_context(gray, center, target["diameter"])
        if image is None or image.std() < 12:
            continue
        similarity = cv2.matchTemplate(image, base, cv2.TM_CCOEFF_NORMED).item()
        if similarity >= .88:
            candidates.append((similarity, target))
    candidates.sort(key=lambda item: item[0], reverse=True)
    if not candidates or (len(candidates) > 1 and candidates[0][0] - candidates[1][0] < .07):
        return None
    return candidates[0][1]


def local_template_target(gray, old, target, aperture):
    """Locally re-identify by the whole surrounding patch, including non-disc targets."""
    x, y = target["center"]
    size = target["diameter"]
    side = max(24, round(size * 1.7))
    pad = max(15, round(.40 * size))
    if not (side / 2 <= x < gray.shape[1] - side / 2
            and side / 2 <= y < gray.shape[0] - side / 2):
        return None
    template = cv2.getRectSubPix(old, (side, side), (float(x), float(y)))
    if template.std() < 12:
        return None
    left, top = max(0, int(x - side / 2 - pad)), max(0, int(y - side / 2 - pad))
    right = min(gray.shape[1], int(x + side / 2 + pad + 1))
    bottom = min(gray.shape[0], int(y + side / 2 + pad + 1))
    tile = gray[top:bottom, left:right]
    candidates = []
    for scale in (.92, 1., 1.08):
        width = round(side * scale)
        if min(tile.shape) < width:
            continue
        model = cv2.resize(template, (width, width), interpolation=cv2.INTER_LINEAR)
        response = cv2.matchTemplate(tile, model, cv2.TM_CCOEFF_NORMED)
        _, score, _, (mx, my) = cv2.minMaxLoc(response)
        if score < .91:
            continue
        center = left + mx + (width - 1) / 2, top + my + (width - 1) / 2
        if math.hypot(center[0] - x, center[1] - y) > pad:
            continue
        if aperture[round(center[1]), round(center[0])] == 0:
            continue
        radius = max(4, round(.22 * size))
        response[max(0, my-radius):my+radius+1, max(0, mx-radius):mx+radius+1] = -1
        if score - response.max() < .055:
            continue
        candidates.append((score, center, size * scale))
    if not candidates:
        return None
    _, center, match_size = max(candidates, key=lambda candidate: candidate[0])
    return {**as_target(center, match_size), "anchored_context": True}


def visible_summary(rows):
    seen = [item for item in rows if item["state"] == "visible"]
    steps = {"visible": 0., "within_hold": 0., "lost": 0., "unknown": 0.}
    run = longest = 0.
    for a, b in zip(rows, rows[1:]):
        dt = b["t"] - a["t"]
        states = a["state"], b["state"]
        in_hold = states == ("visible", "visible") and max(a["drift_widths"], b["drift_widths"]) <= HOLD_WIDTHS
        if states == ("visible", "visible"):
            steps["visible"] += dt
        elif states == ("lost", "lost"):
            steps["lost"] += dt
        else:
            steps["unknown"] += dt
        if in_hold:
            steps["within_hold"] += dt
            run += dt
            longest = max(longest, run)
        else:
            run = 0.
    return {
        **{f"{k}_s": round(v, 4) for k, v in steps.items()},
        "longest_hold_s": round(longest, 4),
        "drift_p90_widths": float(np.quantile([r["drift_widths"] for r in seen], .9)) if seen else None,
        "samples": len(rows),
        "visible_samples": len(seen),
    }


def near_window(frames, review):
    human = []
    initial = review["samples"][0]
    home = np.array([initial["x"], initial["y"]], dtype=float)
    size = float(initial["d"])
    is_disc = review["target"] == "disc"
    for sample in review["samples"]:
        row = dict(sample)
        if row["state"] == "visible":
            row["drift_widths"] = float(np.linalg.norm(np.array([row["x"], row["y"]]) - home)) / size
        human.append(row)

    automatic = []
    prior = previous_gray = last = last_gray = None
    last_time = review["start_s"]
    reference_patch = None
    for t, frame in frames:
        if frame is None:
            automatic.append({"t": t, "state": "unknown", "reason": "decode_failed"})
            prior = None
            previous_gray = None
            continue
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        aperture = view_mask(frame)
        target = None
        reason = "tracking_failed"
        accepted = False
        if t == review["start_s"]:
            target = nearby_marker(frame, home, size) if is_disc else None
            prior = target or as_target(home, size)
            last, last_gray, last_time = prior, gray, t
            reference_patch = patch_context(gray, home, size)
            accepted = target is not None
            reason = "seed_only"
        elif prior is not None and previous_gray is not None:
            transform = local_transform(previous_gray, gray, prior, aperture)
            if transform is not None:
                matrix, scale, _, _ = transform
                expected = matrix[:, :2] @ np.array(prior["center"]) + matrix[:, 2]
                predicted_size = prior["diameter"] * scale
                prior = as_target(expected, predicted_size)
                if t - last_time <= .65:
                    target = nearby_marker(frame, expected, predicted_size) if is_disc else None
                    if target is None and reference_patch is not None and reference_patch.std() >= 12:
                        patch = patch_context(gray, expected, predicted_size)
                        if patch is not None and patch.std() >= 12:
                            similarity = cv2.matchTemplate(patch, reference_patch, cv2.TM_CCOEFF_NORMED).item()
                            if similarity >= .92 and .65 <= predicted_size / size <= 1.55:
                                target = {**prior, "anchored_context": True}
                accepted = target is not None
                reason = "marker_unconfirmed"
            else:
                prior = None
        if is_disc and not accepted and last is not None and 0 < t - last_time <= .65:
            target = match_local_anchor(frame, gray, last_gray, last)
            accepted = target is not None
        if not accepted and last is not None and 0 < t - last_time <= .65:
            target = local_template_target(gray, last_gray, last, aperture)
            accepted = target is not None
        if accepted:
            prior = last = target
            last_gray, last_time = gray, t
            x, y = target["center"]
            drift = float(np.linalg.norm(np.array([x, y]) - home)) / size
            automatic.append({"t": t, "state": "visible", "x": x, "y": y,
                              "d": target["diameter"], "drift_widths": drift,
                              "support": "anchored_context" if target.get("anchored_context") else "marker_outline"})
        else:
            automatic.append({"t": t, "state": "unknown", "reason": reason})
        previous_gray = gray

    series = {point["t"]: point for point in automatic}
    auto_aligned = [series[round(item["t"], 3)] for item in human]
    common = [(a, b) for a, b in zip(human[1:], auto_aligned[1:]) if a["state"] == b["state"] == "visible"]
    errors = [float(np.linalg.norm(np.array([a["x"] - b["x"], a["y"] - b["y"]]))) / size for a, b in common]
    compare = Counter(f'{a["state"]}_eye__{b["state"]}_auto' for a, b in zip(human[1:], auto_aligned[1:]))
    if common:
        compare_result = {
            "manual_drift_p90_widths_common": float(np.quantile([a["drift_widths"] for a, _ in common], .9)),
            "auto_drift_p90_widths_common": float(np.quantile([b["drift_widths"] for _, b in common], .9)),
            "center_error_median_widths": float(np.median(errors)),
        }
    else:
        compare_result = {}
    return {
        "manual_samples": human,
        "automatic_samples": automatic,
        "manual": visible_summary(human),
        "automatic": visible_summary(automatic),
        "automatic_on_manual_times": visible_summary(auto_aligned),
        "paired_states": dict(compare),
        "paired_visible_samples": len(common),
        "position_comparison": compare_result,
        "tracking_failures": dict(Counter(r["reason"] for r in automatic if r["state"] == "unknown")),
    }


def global_motion(old, gray, mask, center):
    points = cv2.goodFeaturesToTrack(old, 160, .012, 8, mask=mask)
    if points is None or len(points) < 12:
        return None, "few_features"
    current, ok, _ = cv2.calcOpticalFlowPyrLK(old, gray, points, None, **FLOW_SETTINGS)
    if current is None or ok is None or np.count_nonzero(ok) < 12:
        return None, "flow_lost"
    points, current = points[ok.ravel() > 0], current[ok.ravel() > 0]
    back, ok, _ = cv2.calcOpticalFlowPyrLK(gray, old, current, None, **FLOW_SETTINGS)
    if back is None or ok is None:
        return None, "flow_lost"
    coords = current.reshape(-1, 2)
    xs, ys = np.rint(coords).astype(int).T
    in_image = (xs >= 0) & (ys >= 0) & (xs < gray.shape[1]) & (ys < gray.shape[0])
    inside = np.zeros_like(in_image)
    inside[in_image] = mask[ys[in_image], xs[in_image]] > 0
    good = (ok.ravel() > 0) & inside & (np.linalg.norm((back - points).reshape(-1, 2), axis=1) <= 1.5)
    if np.count_nonzero(good) < 12:
        return None, "flow_lost"
    xy0, xy1 = points[good].reshape(-1, 2), current[good].reshape(-1, 2)
    affine, inliers = cv2.estimateAffinePartial2D(
        xy0, xy1, method=cv2.RANSAC, ransacReprojThreshold=2.6, maxIters=350, refineIters=8,
    )
    if affine is None or inliers is None or not np.isfinite(affine).all():
        return None, "transform_failed"
    inliers = inliers.ravel() > 0
    if np.count_nonzero(inliers) < 12 or np.mean(inliers) < .60:
        return None, "incoherent_motion"
    if min(np.ptp(xy0[inliers], axis=0)) < 65:
        return None, "localized_features"
    scale = math.hypot(affine[0, 0], affine[1, 0])
    roll = math.atan2(affine[1, 0], affine[0, 0])
    if not .65 <= scale <= 1.55 or abs(roll) > math.radians(26):
        return None, "transform_out_of_range"
    shift = affine[:, :2] @ center + affine[:, 2] - center
    return {"dx": float(shift[0]), "dy": float(shift[1]), "log_scale": math.log(scale),
            "roll_degrees": math.degrees(roll), "inliers": int(inliers.sum())}, None


def turns(rows):
    """Require sustained motion before and after a candidate reversal."""
    k = round(TURN_DURATION * HZ)
    candidates = []
    for index in range(k, len(rows) - k + 1):
        before, after = rows[index - k:index], rows[index:index + k]
        if any(r["state"] != "tracked" for r in before + after):
            continue
        left, right = (np.array([[r["dx"], r["dy"]] for r in side]) for side in (before, after))
        total_left, total_right = left.sum(axis=0), right.sum(axis=0)
        lengths = np.linalg.norm(total_left), np.linalg.norm(total_right)
        if min(lengths) < TURN_SHIFT:
            continue
        if any(length / np.linalg.norm(side, axis=1).sum() < .78
               for length, side in zip(lengths, (left, right))):
            continue
        cosine = float(np.dot(total_left, total_right) / math.prod(lengths))
        if cosine <= TURN_COS:
            candidates.append((after[0]["start"], cosine))
    events = []
    for event in candidates:
        if events and event[0] - events[-1][0] < .65:
            if event[1] < events[-1][1]:
                events[-1] = event
        else:
            events.append(event)
    return [t for t, _ in events]


def keyframe(gray, mask, t, path):
    global ORB
    if ORB is None:
        ORB = cv2.ORB_create(nfeatures=420, fastThreshold=9, edgeThreshold=15)
    points, descriptors = ORB.detectAndCompute(gray, mask)
    return {"t": t, "path": path.copy(), "gray": gray, "points": points, "desc": descriptors}


def similar_view(a, b, center, mask):
    if a["desc"] is None or b["desc"] is None or min(len(a["desc"]), len(b["desc"])) < 15:
        return False
    matcher = cv2.BFMatcher(cv2.NORM_HAMMING)
    forward = {m.queryIdx: m.trainIdx for pair in matcher.knnMatch(a["desc"], b["desc"], k=2)
               if len(pair) == 2 for m, n in [pair] if m.distance < .76 * n.distance}
    backward = {m.queryIdx: m.trainIdx for pair in matcher.knnMatch(b["desc"], a["desc"], k=2)
                if len(pair) == 2 for m, n in [pair] if m.distance < .76 * n.distance}
    pairs = [(i, j) for i, j in forward.items() if backward.get(j) == i]
    if len(pairs) < 14:
        return False
    first, second = (np.float32([item["points"][pair[index]].pt for pair in pairs])
                     for index, item in enumerate((a, b)))
    matrix, inliers = cv2.estimateAffinePartial2D(first, second, method=cv2.RANSAC, ransacReprojThreshold=2.4)
    if matrix is None or inliers is None:
        return False
    good = inliers.ravel() > 0
    if np.count_nonzero(good) < 12 or np.mean(good) < .72 or min(np.ptp(first[good], axis=0)) < 58:
        return False
    scale = math.hypot(matrix[0, 0], matrix[1, 0])
    rotation = abs(math.atan2(matrix[1, 0], matrix[0, 0]))
    offset = np.linalg.norm(matrix[:, :2] @ center + matrix[:, 2] - center)
    if not (.78 <= scale <= 1.28 and rotation <= math.radians(25) and offset <= 23):
        return False

    dims = (mask.shape[1], mask.shape[0])
    warp = cv2.warpAffine(a["gray"], matrix, dims)
    valid = (cv2.warpAffine(mask, matrix, dims, flags=cv2.INTER_NEAREST) > 0) & (mask > 0)
    if np.mean(valid) < .25:
        return False
    pixels_a = warp[valid].astype(float)
    pixels_b = b["gray"][valid].astype(float)
    if min(pixels_a.std(), pixels_b.std()) < 8:
        return False
    return float(np.corrcoef(pixels_a, pixels_b)[0, 1]) >= .83


def compare_events(visual, camera, available=None):
    """One-to-one matching; missed tracking is shown apart from observed disagreements."""
    remaining = list(camera)
    matches, misses, unknown = [], [], []
    for t in sorted(visual):
        closest = min(remaining, key=lambda s: abs(s - t)) if remaining else None
        if closest is not None and abs(closest - t) <= MATCH_SECONDS:
            matches.append({"eye_s": t, "auto_s": closest})
            remaining.remove(closest)
        elif available is not None and not available(t):
            unknown.append(t)
        else:
            misses.append(t)
    return {"matches": matches, "eye_only_s": misses, "algorithm_only_s": remaining, "unknown_s": unknown}


def far_window(frames, review):
    old = None
    motion_rows, seen, revisits = [], [], []
    path = np.zeros(2)
    last_t = review["start_s"]
    component = 0
    for index, (t, frame) in enumerate(frames):
        if frame is None:
            if index:
                motion_rows.append({"start": last_t, "end": t, "state": "unknown", "reason": "decode_failed"})
            old = None
            component += 1
            last_t = t
            continue
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        mask, center = view_mask(frame), np.asarray(viewport_center(frame))
        if index:
            motion, reason = global_motion(old, gray, mask, center) if old is not None else (None, "prior_frame_missing")
            row = {"start": last_t, "end": t}
            if motion is None:
                row.update(state="unknown", reason=reason)
                component += 1
                path[:] = 0
            else:
                row.update(state="tracked", **motion)
                path += [motion["dx"], motion["dy"]]
            motion_rows.append(row)
        if index % (HZ // 2) == 0:
            current = keyframe(gray, mask, t, path)
            current["component"] = component
            if not revisits or t - revisits[-1]["return_s"] >= MIN_RETURN_SECONDS:
                for number, past in enumerate(seen[:-2]):
                    if past["component"] != component or t - past["t"] < MIN_RETURN_SECONDS:
                        continue
                    excursion = max(np.linalg.norm(mid["path"] - past["path"])
                                    for mid in seen[number + 1:] if mid["component"] == component)
                    if excursion >= MIN_EXCURSION_PX and similar_view(past, current, center, mask):
                        revisits.append({"left_s": past["t"], "return_s": t, "excursion_px": float(excursion)})
                        break
            seen.append(current)
        old, last_t = gray, t
    reversals = turns(motion_rows)
    revisit_times = [r["return_s"] for r in revisits]
    tracked = sum(r["end"] - r["start"] for r in motion_rows if r["state"] == "tracked")
    unknown = max(0., review["end_s"] - review["start_s"] - tracked)
    def available(t):
        neighborhood = [r for r in motion_rows if r["end"] > t - TURN_DURATION and r["start"] < t + TURN_DURATION]
        if len(neighborhood) < round(TURN_DURATION * 2 * HZ):
            return False
        return all(r["state"] == "tracked" for r in neighborhood)
    return {
        "motion": motion_rows,
        "tracked_s": tracked,
        "unknown_s": unknown,
        "automatic_reversals_s": reversals,
        "automatic_revisits": revisits,
        "reversal_comparison": compare_events(review["reversals_s"], reversals, available),
        "revisit_comparison": compare_events(review["revisits_s"], revisit_times, available),
        "tracking_failures": dict(Counter(r["reason"] for r in motion_rows if r["state"] == "unknown")),
    }


def per_video(path, review):
    cap = cv2.VideoCapture(str(path))
    fps = cap.get(cv2.CAP_PROP_FPS)
    if not cap.isOpened() or fps < HZ:
        cap.release()
        raise ValueError(f"Unsupported video {path.name}.")
    result = []
    duration = cap.get(cv2.CAP_PROP_FRAME_COUNT) / fps
    previous_end = -1.
    try:
        for window in sorted(review["windows"], key=lambda w: w["start_s"]):
            start, end = window["start_s"], window["end_s"]
            if not previous_end < start < end < duration:
                raise ValueError(f"Invalid or overlapping interval in {path.name}: {start}–{end}")
            samples = samples_for(cap, fps, start, end)
            if window["phase"] == "near":
                annotations = window["samples"]
                if annotations[0]["t"] != start or annotations[0]["state"] != "visible" or annotations[-1]["t"] != end:
                    raise ValueError(f"Near window requires visible start and endpoints in {path.name}.")
                metrics = near_window(samples, window)
            elif window["phase"] == "far":
                metrics = far_window(samples, window)
            else:
                raise ValueError(f"Unknown phase {window['phase']}.")
            result.append({"review": window, **metrics})
            previous_end = end
    finally:
        cap.release()
    with path.open("rb") as source:
        checksum = hashlib.file_digest(source, "sha256").hexdigest()
    return {"id": review["id"], "filename": path.name, "video_sha256": checksum, "fps": fps,
            "windows": result, "summary": summarize_video(result)}


def summarize_video(windows):
    near = [w for w in windows if w["review"]["phase"] == "near"]
    far = [w for w in windows if w["review"]["phase"] == "far"]
    total_near = sum(w["review"]["end_s"] - w["review"]["start_s"] for w in near)
    total_far = sum(w["review"]["end_s"] - w["review"]["start_s"] for w in far)
    auto_visible = sum(w["automatic"]["visible_s"] for w in near)
    eye_visible = sum(w["manual"]["visible_s"] for w in near)
    tracked = sum(w["tracked_s"] for w in far)
    report = {
        "near_seconds": total_near,
        "far_seconds": total_far,
        "eye_target_visible_s": eye_visible,
        "eye_stable_hold_s": sum(w["manual"]["within_hold_s"] for w in near),
        "target_auto_visible_s": auto_visible,
        "target_auto_unknown_s": sum(w["automatic"]["unknown_s"] for w in near),
        "auto_stable_hold_s": sum(w["automatic"]["within_hold_s"] for w in near),
        "far_auto_tracked_s": tracked,
        "far_auto_unknown_s": sum(w["unknown_s"] for w in far),
    }
    for mode, observed in (("manual", eye_visible), ("automatic", auto_visible)):
        drift = [w[mode]["drift_p90_widths"] for w in near
                 if w[mode]["visible_s"] >= .5 * (w["review"]["end_s"] - w["review"]["start_s"])
                 and w[mode]["drift_p90_widths"] is not None]
        report[f"{mode}_target_drift_p90_median_widths"] = float(np.median(drift)) if drift else None
        report[f"{mode}_stable_fraction_of_visible"] = sum(w[mode]["within_hold_s"] for w in near) / observed if observed else None
    for kind in ("reversal", "revisit"):
        label = f"{kind}s" if kind == "revisit" else "reversals"
        eye_count = sum(len(w["review"][f"{label}_s"]) for w in far)
        auto_key = "automatic_reversals_s" if kind == "reversal" else "automatic_revisits"
        auto_count = sum(len(w[auto_key]) for w in far)
        report[f"manual_{label}"] = eye_count
        report[f"automatic_{label}"] = auto_count
        report[f"manual_{label}_per_10_s"] = eye_count / total_far * 10 if total_far else None
        report[f"automatic_{label}_per_10_s"] = auto_count / tracked * 10 if tracked else None
    return report


def group_check(videos):
    out = {}
    for mode in ("manual", "automatic"):
        for variable, pass_lower in (("target_drift_p90_median_widths", True),
                                     ("stable_fraction_of_visible", False),
                                     ("reversals_per_10_s", True), ("revisits_per_10_s", True)):
            key = f"{mode}_{variable}"
            groups = {g: [v["summary"][key] for v in videos if v["group"] == g and v["summary"][key] is not None]
                      for g in ("PASS", "FAIL", "BORDERLINE")}
            comparisons = [b - a if pass_lower else a - b for a in groups["PASS"] for b in groups["FAIL"]]
            if comparisons:
                in_direction = sum(.5 if math.isclose(q, 0., abs_tol=1e-8) else float(q > 0) for q in comparisons)
                result = {"ordered_pairs": in_direction, "total_pairs": len(comparisons)}
            else:
                result = {"ordered_pairs": None, "total_pairs": 0}
            out[key] = {**result, "values": groups, "pass_expected": "lower" if pass_lower else "higher"}
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review", type=Path, required=True)
    parser.add_argument("--data", type=Path, default=Path(__file__).resolve().parents[2] / "데이터" / "수행결과물")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error("The output already exists.")
    cv2.setNumThreads(1)
    cv2.setRNGSeed(1024)
    annotations = json.loads(args.review.read_text(encoding="utf-8-sig"))
    paths = {p.name: p for p in args.data.glob("*/*") if p.suffix.lower() in {".avi", ".mp4"}}
    videos = []
    for item in annotations["videos"]:
        video = per_video(paths[item["video"]], item)
        video["group"] = item["group"]
        videos.append(video)
        summary = video["summary"]
        print(f'{video["id"]}: target visible {summary["target_auto_visible_s"]:.1f}/{summary["near_seconds"]:.1f} s; '
              f'far tracked {summary["far_auto_tracked_s"]:.1f}/{summary["far_seconds"]:.1f} s', flush=True)
    report = {
        "protocol_version": 1,
        "annotation_file_sha256": hashlib.sha256(args.review.read_bytes()).hexdigest(),
        "sample_hz": HZ,
        "hold_radius_marker_widths": HOLD_WIDTHS,
        "turn_min_duration_s_each_side": TURN_DURATION,
        "turn_min_motion_px_each_side": TURN_SHIFT,
        "turn_min_angle_degrees": round(math.degrees(math.acos(TURN_COS))),
        "revisit_min_excursion_px": MIN_EXCURSION_PX,
        "event_match_tolerance_s": MATCH_SECONDS,
        "runtime": {"python": sys.version.split()[0], "opencv": cv2.__version__, "numpy": np.__version__},
        "videos": videos,
        "group_exploration": group_check(videos),
    }
    output = json.dumps(report, ensure_ascii=False, allow_nan=False, indent=2)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("x", encoding="utf-8", newline="\n") as target:
        target.write(output + "\n")


if __name__ == "__main__":
    main()


"""Scale-invariant shape and timing measures for one gap-free motion window."""

import math

import numpy as np
from scipy.signal import savgol_filter


def measure_window(positions, hz=60):
    """Measure a finite Nx2 trajectory sampled at a constant rate.

    Denoise with a local cubic fit spanning about 0.10 s. Coordinates are
    stabilized prior to use. A zero-travel path returns None. No pixel-space
    movement threshold or tracking-gap policy is applied here.
    """
    points = np.asarray(positions, dtype=np.float64)
    if points.ndim != 2 or points.shape[1] != 2 or len(points) < 5:
        raise ValueError("positions must have shape (N, 2) with at least five samples")
    if not np.isfinite(points).all() or not math.isfinite(hz) or hz <= 0:
        raise ValueError("positions and positive sample rate must be finite")

    points = points - points[0]
    coordinate_scale = np.max(np.abs(points))
    if coordinate_scale == 0:
        return None
    points /= coordinate_scale
    half_window = max(2, round(0.05 * hz))
    half_window = min(half_window, (len(points) - 1) // 2)
    filter_samples = 2 * half_window + 1

    smooth = savgol_filter(points, filter_samples, 3, axis=0)
    edges = np.diff(smooth, axis=0)
    lengths = np.linalg.norm(edges, axis=1)
    travel = np.sum(lengths)
    if travel <= np.finfo(float).eps:
        return None

    # Integrate uniform arc-length weight along the polygonal path. Within an
    # edge the midpoint has covariance edge*edge.T/12, independent of dwell.
    weights = lengths / travel
    midpoints = smooth[:-1] + edges / 2
    centered = midpoints - weights @ midpoints
    scatter = (centered.T * weights) @ centered + (edges.T * weights) @ edges / 12
    eigenvalues, axes = np.linalg.eigh(scatter)
    minor, major = np.maximum(eigenvalues, 0.0)
    line_deviation = np.sqrt(minor / (minor + major))
    axial_progress = edges @ axes[:, -1]
    forward = np.maximum(axial_progress, 0).sum()
    backward = np.maximum(-axial_progress, 0).sum()
    backtrack_fraction = min(forward, backward) / (forward + backward)

    # Equal-travel chords suppress near-zero frame-to-frame heading noise.
    moving = lengths > 0
    cumulative = np.r_[0.0, np.cumsum(lengths)[moving]]
    waypoints = np.vstack([smooth[0], smooth[1:][moving]])
    coarse_t = np.linspace(0, travel, 9)
    coarse = np.column_stack(
        [np.interp(coarse_t, cumulative, waypoints[:, dim]) for dim in (0, 1)]
    )
    chords = np.diff(coarse, axis=0)
    chord_valid = np.linalg.norm(chords, axis=1) > travel * 1e-9
    pairs = chord_valid[:-1] & chord_valid[1:]
    first, second = chords[:-1][pairs], chords[1:][pairs]
    if len(first):
        cross = first[:, 0] * second[:, 1] - first[:, 1] * second[:, 0]
        cosine_term = np.sum(first * second, axis=1)
        heading_variation = float(np.mean(np.arctan2(np.abs(cross), cosine_term)))
    else:
        heading_variation = None

    # Let u=t/T. Integrating squared jerk in u, after dividing position by
    # travel L, equals T**5/L**2 * integral(|dx'''/dt'''|**2, dt). Unlike net
    # displacement, L remains nonzero for a return to the starting point.
    # A straight movement at constant speed is affine in elapsed time.
    # With path-length normalization, a uniformly larger motion scores the same.
    time = np.linspace(-.5, .5, len(points))
    slope = time @ smooth / (time @ time)
    linear_time_path = smooth.mean(axis=0) + time[:, None] * slope
    constant_velocity_deviation = np.sqrt(np.mean(np.sum((smooth - linear_time_path)**2, axis=1))) / travel

    dt_unit = 1 / (len(points) - 1)
    velocity = savgol_filter(points, filter_samples, 3, deriv=1, delta=dt_unit, axis=0)
    speed = np.linalg.norm(velocity, axis=1)
    slow, fast = np.quantile(speed, [0.1, 0.9])
    speed_irregularity = 1 - slow / fast if fast > 0 else 1.0
    jerk = savgol_filter(points, filter_samples, 3, deriv=3, delta=dt_unit, axis=0)
    squared_jerk = np.sum(jerk**2, axis=1)
    dimensionless_jerk = np.trapz(squared_jerk, dx=dt_unit) / travel**2

    return {
        "travel_px": float(travel * coordinate_scale),
        "line_deviation": float(line_deviation),
        "backtrack_fraction": float(backtrack_fraction),
        "heading_variation": heading_variation,
        "speed_irregularity": float(speed_irregularity),
        "constant_velocity_deviation": float(constant_velocity_deviation),
        "log_dimensionless_jerk": math.log(max(dimensionless_jerk, 1e-12)),
    }

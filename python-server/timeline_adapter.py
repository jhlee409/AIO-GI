"""Frame selection for a fixed-rate measurement timeline."""

from fractions import Fraction
import math


def timeline_indices(fps, start_s, end_s, target_hz=60):
    """Return inclusive (timeline tick, nearest source index) pairs for a CFR video.

    Window bounds use the original nearest-tick convention. Frame 0 corresponds
    to media time 0, and equal-distance ties select the even frame. A source below
    target_hz is ineligible for this protocol so repeated frames cannot become
    measurements or be counted as tracking failures.
    """
    if type(target_hz) is not int or target_hz <= 0:
        raise ValueError("target_hz must be a positive integer")
    if not math.isfinite(fps) or fps <= 0:
        raise ValueError("source fps must be finite and positive")
    if not all(math.isfinite(bound) for bound in (start_s, end_s)):
        raise ValueError("window bounds must be finite")
    if start_s < 0 or end_s < start_s:
        raise ValueError("window bounds must satisfy 0 <= start_s <= end_s")
    if fps < target_hz:
        raise ValueError(
            f"source fps ({fps:g}) below requested {target_hz} Hz; "
            "analysis requires distinct source frames"
        )

    first_tick = round(start_s * target_hz)
    last_tick = round(end_s * target_hz)
    ticks = range(first_tick, last_tick + 1)
    if fps == target_hz:
        return [(tick, tick) for tick in ticks]

    source_frames_per_tick = Fraction(str(fps)) / target_hz
    return [(tick, round(tick * source_frames_per_tick)) for tick in ticks]

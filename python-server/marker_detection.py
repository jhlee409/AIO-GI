"""Conservative green simulator-disc candidates for the recorded EMT-L device layout."""
import cv2
import numpy as np

# The aperture is to the right of the OSD in the seven checked 4:3 videos.
_APERTURE = np.array([
    (.30, .075), (.855, .075), (.937, .187), (.937, .813),
    (.855, .926), (.30, .926), (.218, .813), (.218, .187),
], dtype=np.float64)


def viewport_center(frame):
    """Center of the observed aperture, in the caller's frame coordinates."""
    h, w = frame.shape[:2]
    return (float((.218 + .937) * .5 * (w - 1)), float((.075 + .926) * .5 * (h - 1)))


def view_mask(frame):
    """Observed EMT-L device aperture. White pixels are in the optical view."""
    h, w = frame.shape[:2]
    if h <= 0 or w <= 0:
        raise ValueError('empty EMT-L frame')
    mask = np.zeros((h, w), dtype=np.uint8)
    vertices = np.rint(_APERTURE * (w - 1, h - 1)).astype(np.int32)
    cv2.fillConvexPoly(mask, vertices, 255)
    return mask


def _local_paint(ellipse, lab, aperture):
    ((x, y), (ax, ay), angle) = ellipse
    h, w = aperture.shape
    pad = int(np.ceil(max(ax, ay) * .78))
    left, right = max(0, int(x) - pad), min(w, int(x) + pad + 1)
    top, bottom = max(0, int(y) - pad), min(h, int(y) + pad + 1)
    yy, xx = np.ogrid[top:bottom, left:right]
    c, s = np.cos(np.deg2rad(angle)), np.sin(np.deg2rad(angle))
    u = ((xx - x) * c + (yy - y) * s) * (2 / ax)
    v = (-(xx - x) * s + (yy - y) * c) * (2 / ay)
    rr = u*u + v*v
    inside = rr < .60**2
    ring = (rr > 1.15**2) & (rr < 1.53**2)
    valid_ring = ring & (aperture[top:bottom, left:right] > 0)
    if np.count_nonzero(valid_ring) < max(16, .94 * np.count_nonzero(ring)):
        return None
    tile = lab[top:bottom, left:right]
    center = np.median(tile[inside], axis=0)
    background = np.median(tile[valid_ring], axis=0)
    contrast = background - center
    if not (center[1] <= 130 and center[2] <= 149 and
            contrast[0] >= 18 and contrast[1] >= -1 and contrast[2] >= 8):
        return None

    # A painted disc has edge contrast around most of the circumference.
    sector = (np.floor((np.arctan2(v, u) + np.pi) / (np.pi / 4))).astype(int) % 8
    good = 0
    for index in range(8):
        values = tile[valid_ring & (sector == index)]
        if len(values) >= 2:
            delta = np.median(values, axis=0) - center
            good += int(delta[0] >= 11 and delta[2] >= 4)
    if good < 7:
        return None
    return contrast, good


def detect_markers(frame):
    """Return a list of green disc candidates ordered by confidence.

    A detection is an image measurement, not proof of physical diameter.
    Occluded or nearly edge-on shapes and shadows are deliberately omitted.
    """
    if frame.ndim != 3 or frame.shape[2] != 3 or frame.dtype != np.uint8:
        raise ValueError('expected an 8-bit BGR image')
    h, w = frame.shape[:2]
    aperture = view_mask(frame)
    lab = cv2.cvtColor(frame, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    ink = np.where((l <= 118) & (a <= 133) & (b <= 152) & (aperture > 0), 255, 0).astype(np.uint8)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    ink = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, kernel)
    candidates = []
    for contour in cv2.findContours(ink, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]:
        area = cv2.contourArea(contour)
        if not (max(12, (.007 * h) ** 2) <= area <= np.pi * (.104 * h) ** 2) or len(contour) < 8:
            continue
        xx, yy, ww, hh = cv2.boundingRect(contour)
        if max(ww, hh) / min(ww, hh) > 1.55:
            continue
        perimeter = cv2.arcLength(contour, True)
        circularity = 4 * np.pi * area / (perimeter * perimeter)
        if circularity < .65 or area / cv2.contourArea(cv2.convexHull(contour)) < .86:
            continue
        ellipse = cv2.fitEllipse(contour)
        (x, y), (ax, ay), angle = ellipse
        major, minor = max(ax, ay), min(ax, ay)
        if not (.010 * h <= major <= .225 * h and minor / major >= .72):
            continue
        fill = area / (np.pi * ax * ay / 4)
        if not .83 <= fill <= 1.15:
            continue
        paint = _local_paint(ellipse, lab, aperture)
        if paint is None:
            continue
        contrast, good = paint
        # Quality is a ranking only. Temporal geometric agreement is separate.
        quality = (.30 * min(1., circularity / .90)
                   + .25 * minor / major
                   + .20 * min(1., contrast[0] / 60)
                   + .15 * min(1., contrast[2] / 27) + .10 * good / 8)
        candidates.append({
            'center': (float(x), float(y)),
            'diameter': float(major),
            'quality': float(quality),
            'axis_ratio': float(minor / major),
            'color': 'green',
            'ellipse': ((float(x), float(y)), (float(ax), float(ay)), float(angle)),
        })
    return sorted(candidates, key=lambda marker: marker['quality'], reverse=True)


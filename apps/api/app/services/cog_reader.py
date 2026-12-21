"""Windowed COG / GeoTIFF reads for tiles, identify, and header metadata.

Uses rasterio so compressed real-world COGs and the platform's uncompressed
display TIFFs share one path. Pixels outside the requested window are not
decoded.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np

from app.core.responses import APIError
from app.services.storage import ensure_local_copy

try:
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.warp import transform_bounds
    from rasterio.windows import Window, from_bounds

    HAS_RASTERIO = True
except Exception:  # pragma: no cover
    HAS_RASTERIO = False
    rasterio = None  # type: ignore


def _require_rasterio() -> None:
    if not HAS_RASTERIO:
        raise APIError(500, "raster_unavailable", "rasterio is required to read COG rasters")


def inspect_raster(uri: str) -> dict[str, Any]:
    """Read CRS, transform, and size without loading the full pixel array."""
    _require_rasterio()
    path = ensure_local_copy(uri)
    with rasterio.open(path) as src:
        transform = src.transform
        crs = src.crs.to_string() if src.crs else ""
        return {
            "crs": crs,
            "transform": [float(transform.c), float(transform.a), float(transform.b), float(transform.f), float(transform.d), float(transform.e)],
            "width": int(src.width),
            "height": int(src.height),
            "count": int(src.count),
            "dtype": str(src.dtypes[0]) if src.count else "",
            "tiled": bool(src.profile.get("tiled")),
            "overviews": list(src.overviews(1)) if src.count else [],
            "byte_size": Path(path).stat().st_size,
        }


def ensure_overviews(uri: str) -> dict[str, Any]:
    """Build internal overviews when a large raster has none. No-op if already present."""
    _require_rasterio()
    path = ensure_local_copy(uri)
    info = inspect_raster(uri)
    if info["overviews"] or max(info["width"], info["height"]) <= 512:
        return info
    factors = []
    size = max(info["width"], info["height"])
    factor = 2
    while size / factor >= 256:
        factors.append(factor)
        factor *= 2
        if factor > 64:
            break
    if not factors:
        return info
    with rasterio.open(path, "r+") as src:
        src.build_overviews(factors, Resampling.nearest)
        src.update_tags(ns="rio_overview", resampling="nearest")
    return inspect_raster(uri)


def _rgba_from_dataset(data: np.ndarray) -> np.ndarray:
    """Normalize a window read to HxWx4 uint8."""
    if data.ndim == 2:
        data = data[np.newaxis, ...]
    bands, height, width = data.shape
    rgba = np.zeros((height, width, 4), dtype=np.uint8)
    if bands >= 4:
        for i in range(4):
            rgba[:, :, i] = _to_u8(data[i])
        return rgba
    if bands == 3:
        for i in range(3):
            rgba[:, :, i] = _to_u8(data[i])
        rgba[:, :, 3] = 255
        return rgba
    gray = _to_u8(data[0])
    rgba[:, :, 0] = gray
    rgba[:, :, 1] = gray
    rgba[:, :, 2] = gray
    rgba[:, :, 3] = np.where(gray > 0, 255, 0).astype(np.uint8)
    return rgba


def _to_u8(band: np.ndarray) -> np.ndarray:
    arr = np.asarray(band)
    if arr.dtype == np.uint8:
        return arr
    finite = np.nan_to_num(arr.astype(np.float64), nan=0.0)
    if finite.size and finite.max() <= 1.0:
        finite = finite * 255.0
    return np.clip(finite, 0, 255).astype(np.uint8)


def read_window_rgba(uri: str, *, row: int, col: int, height: int, width: int) -> np.ndarray:
    _require_rasterio()
    path = ensure_local_copy(uri)
    with rasterio.open(path) as src:
        window = Window(col, row, width, height)
        data = src.read(window=window, boundless=True, fill_value=0)
    return _rgba_from_dataset(data)


def sample_rgba(uri: str, x: float, y: float) -> tuple[int, int, int, int] | None:
    _require_rasterio()
    path = ensure_local_copy(uri)
    with rasterio.open(path) as src:
        try:
            row, col = src.index(x, y)
        except Exception:
            return None
        if row < 0 or col < 0 or row >= src.height or col >= src.width:
            return None
        data = src.read(window=Window(col, row, 1, 1))
    pixel = _rgba_from_dataset(data)[0, 0]
    return int(pixel[0]), int(pixel[1]), int(pixel[2]), int(pixel[3])


def read_bounds_rgba(
    uri: str,
    *,
    minx: float,
    miny: float,
    maxx: float,
    maxy: float,
    out_width: int,
    out_height: int,
    dst_crs: str,
) -> np.ndarray:
    """Read the source window covering a destination bbox and resample to out size."""
    _require_rasterio()
    path = ensure_local_copy(uri)
    with rasterio.open(path) as src:
        src_crs = src.crs.to_string() if src.crs else dst_crs
        if src_crs and dst_crs and src_crs != dst_crs:
            left, bottom, right, top = transform_bounds(dst_crs, src_crs, minx, miny, maxx, maxy, densify_pts=21)
        else:
            left, bottom, right, top = minx, miny, maxx, maxy
        window = from_bounds(left, bottom, right, top, transform=src.transform)
        data = src.read(
            window=window,
            out_shape=(src.count, out_height, out_width),
            boundless=True,
            fill_value=0,
            resampling=Resampling.nearest,
        )
    return _rgba_from_dataset(data)

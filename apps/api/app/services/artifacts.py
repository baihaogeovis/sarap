"""Copy engine artifacts into platform storage so large COGs are not embedded."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from app.models import Product
from app.services.cog_reader import ensure_overviews, inspect_raster
from app.services.storage import copy_uri
from app.services.storage import exists as storage_exists

_RASTER_SUFFIXES = {".tif", ".tiff", ".cog"}
_PDF_SUFFIXES = {".pdf"}
_VECTOR_SUFFIXES = {".geojson", ".json", ".gpkg"}


def _suffix(uri: str) -> str:
    text = uri.split("?", 1)[0]
    return Path(text).suffix.lower()


def persist_product_artifacts(product: Product, artifacts: list[Any] | None) -> list[Any]:
    """Copy readable local/S3 artifacts into platform storage and record raster headers."""
    stored: list[Any] = []
    for item in artifacts or []:
        if not isinstance(item, dict):
            stored.append(item)
            continue
        row = dict(item)
        uri = str(row.get("storage_uri") or row.get("uri") or "")
        key = str(row.get("layer_key") or row.get("name") or "artifact")
        if uri and storage_exists(uri):
            dest_key = f"{product.org_id}/products/{product.id}/{key}{_suffix(uri) or ''}"
            try:
                copied = copy_uri(uri, dest_key)
            except Exception:
                copied = uri
            row["storage_uri"] = copied
            row["uri"] = copied
            meta = dict(row.get("metadata_json") or row.get("metadata") or {})
            suffix = _suffix(copied)
            if suffix in _RASTER_SUFFIXES:
                try:
                    info = ensure_overviews(copied)
                except Exception:
                    try:
                        info = inspect_raster(copied)
                    except Exception:
                        info = None
                if info:
                    display = dict(meta.get("display") or {})
                    # Drop embedded pixels once the file is on platform storage.
                    display.pop("pixels_b64", None)
                    display.update(
                        {
                            "crs": info.get("crs") or meta.get("crs") or display.get("crs"),
                            "transform": info.get("transform"),
                            "width": info.get("width"),
                            "height": info.get("height"),
                            "source": "file",
                        }
                    )
                    meta["display"] = display
                    meta.setdefault("crs", display.get("crs"))
                    meta["byte_size"] = info.get("byte_size")
            row["metadata_json"] = meta
        stored.append(row)
    return stored

"""Stage real Sentinel-1 scenes, permanent-water baselines, and impact layers.

The platform does not download Sentinel-1. Operators point this module at a
SAFE directory, zip, or object-storage URI that is already on disk or in
MinIO/S3. Baseline and reference layers follow the existing version workflow:
create as draft, then submit / publish.
"""

from __future__ import annotations

import json
import re
import sqlite3
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

from shapely.geometry import shape
from sqlalchemy.orm import Session

from app.core.responses import APIError
from app.models import Area, DataAsset, DataAssetVersion, Dataset
from app.models.base import utcnow
from app.services.cog_reader import inspect_raster
from app.services.storage import (
    directory_size,
    ensure_local_copy,
    parse_uri,
    put_file,
    sha256_path,
    sha256_uri,
)

S1_NAME = re.compile(
    r"(S1[A-D]_IW_GRD[HM]_1S(?:DV|HV|HH|VV)_[0-9]{8}T[0-9]{6}_[0-9]{8}T[0-9]{6}_[0-9A-Z]+_[0-9A-Z]+_[0-9A-Z]+)",
    re.IGNORECASE,
)
IMPACT_TYPES = {
    "ref_admin_county",
    "ref_admin_township",
    "ref_road",
    "ref_settlement",
    "ref_cropland",
    "ref_admin",
}
BASELINE_TYPES = {"permanent_water", "seasonal_water", "preevent_water"}


def _utc(value: str | None) -> datetime | None:
    if not value:
        return None
    text = value.strip().replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _find_text(root: ET.Element, names: set[str]) -> str | None:
    for node in root.iter():
        if _local_name(node.tag) in names and (node.text or "").strip():
            return node.text.strip()
    return None


def _parse_footprint(text: str | None) -> dict[str, Any] | None:
    if not text:
        return None
    nums = [float(item) for item in re.findall(r"[-+]?\d+(?:\.\d+)?", text)]
    if len(nums) < 8:
        return None
    # SAFE footprints are lat,lon pairs.
    pairs = list(zip(nums[1::2], nums[0::2], strict=False))
    if pairs[0] != pairs[-1]:
        pairs.append(pairs[0])
    return {"type": "Polygon", "coordinates": [pairs]}


def _bbox_of(geojson: dict[str, Any] | None) -> dict[str, Any] | None:
    if not geojson:
        return None
    geom = shape(geojson)
    minx, miny, maxx, maxy = geom.bounds
    return {"crs": "EPSG:4326", "minx": minx, "miny": miny, "maxx": maxx, "maxy": maxy}


def _safe_root(path: Path) -> Path:
    if path.is_dir() and path.name.upper().endswith(".SAFE"):
        return path
    if path.is_dir():
        matches = [item for item in path.iterdir() if item.is_dir() and item.name.upper().endswith(".SAFE")]
        if len(matches) == 1:
            return matches[0]
        if (path / "manifest.safe").is_file():
            return path
    raise APIError(422, "validation_error", f"Not a Sentinel-1 SAFE product: {path}")


def extract_safe_zip(zip_path: Path, dest: Path) -> Path:
    dest.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as archive:
        archive.extractall(dest)
    return _safe_root(dest)


def inspect_sentinel1(uri: str, *, work_dir: Path | None = None) -> dict[str, Any]:
    kind, value = parse_uri(uri)
    path = Path(value) if kind == "file" else ensure_local_copy(uri)
    extracted = None
    if path.is_file() and path.suffix.lower() == ".zip":
        extracted = (work_dir or path.parent) / (path.stem + ".unpacked")
        safe = extract_safe_zip(path, extracted)
        source_path = path
    elif path.is_dir():
        safe = _safe_root(path)
        source_path = safe
    else:
        raise APIError(422, "validation_error", f"Sentinel-1 input must be a .SAFE directory or zip: {uri}")
    manifest = safe / "manifest.safe"
    if not manifest.is_file():
        raise APIError(422, "validation_error", f"SAFE product is missing manifest.safe: {safe}")
    tree = ET.parse(manifest)
    root = tree.getroot()
    product_id = None
    match = S1_NAME.search(safe.name) or S1_NAME.search(path.name)
    if match:
        product_id = match.group(1)
    product_id = product_id or _find_text(root, {"fileName", "productName"}) or safe.name.replace(".SAFE", "")
    start = _utc(_find_text(root, {"startTime"}))
    end = _utc(_find_text(root, {"stopTime"}))
    footprint = _parse_footprint(_find_text(root, {"coordinates"}))
    checksum = sha256_path(source_path)
    size = source_path.stat().st_size if source_path.is_file() else directory_size(safe)
    return {
        "s1_product_id": product_id,
        "acquisition_start": start,
        "acquisition_end": end,
        "bbox_json": _bbox_of(footprint),
        "footprint_geojson": footprint,
        "crs": "EPSG:4326",
        "checksum": checksum,
        "byte_size": size,
        "format": "SAFE",
        "safe_path": str(safe),
        "source_path": str(source_path),
    }


def inspect_vector(path: Path) -> dict[str, Any]:
    suffix = path.suffix.lower()
    if suffix in {".geojson", ".json"}:
        doc = json.loads(path.read_text(encoding="utf-8"))
        geom = None
        crs = "EPSG:4490"
        if isinstance(doc, dict):
            if doc.get("crs"):
                crs = str(doc["crs"])
            try:
                geom = shape(doc["geometry"] if doc.get("type") == "Feature" else doc)
            except Exception:
                if doc.get("type") == "FeatureCollection":
                    geoms = []
                    for feature in doc.get("features") or []:
                        if isinstance(feature, dict) and feature.get("geometry"):
                            geoms.append(shape(feature["geometry"]))
                    if geoms:
                        from shapely.ops import unary_union

                        geom = unary_union(geoms)
        bbox = None
        if geom is not None and not geom.is_empty:
            minx, miny, maxx, maxy = geom.bounds
            bbox = {"minx": minx, "miny": miny, "maxx": maxx, "maxy": maxy, "crs": crs}
        return {"format": "GeoJSON", "crs": crs, "bbox_json": bbox, "feature_count": None}
    if suffix == ".gpkg":
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        try:
            contents = conn.execute(
                "SELECT table_name, data_type, srs_id, min_x, min_y, max_x, max_y FROM gpkg_contents"
            ).fetchall()
        finally:
            conn.close()
        bbox = None
        crs = "EPSG:4490"
        tables = []
        for table, data_type, srs_id, min_x, min_y, max_x, max_y in contents:
            tables.append({"table": table, "data_type": data_type, "srs_id": srs_id})
            if srs_id:
                crs = f"EPSG:{int(srs_id)}"
            if None not in {min_x, min_y, max_x, max_y} and bbox is None:
                bbox = {"minx": min_x, "miny": min_y, "maxx": max_x, "maxy": max_y, "crs": crs}
        return {"format": "GPKG", "crs": crs, "bbox_json": bbox, "tables": tables}
    raise APIError(422, "validation_error", f"Unsupported vector format: {path.suffix}")


def inspect_any(uri: str) -> dict[str, Any]:
    path = ensure_local_copy(uri) if "://" in uri or Path(uri).exists() else Path(uri)
    if path.is_dir() or path.suffix.lower() in {".zip", ".safe"} or path.name.upper().endswith(".SAFE"):
        return inspect_sentinel1(str(path) if path.exists() else uri)
    suffix = path.suffix.lower()
    size = path.stat().st_size
    checksum = sha256_path(path)
    if suffix in {".tif", ".tiff"}:
        info = inspect_raster(path.as_uri() if path.is_absolute() else str(path))
        bbox = None
        try:
            import rasterio
            from rasterio.warp import transform_bounds

            with rasterio.open(path) as src:
                if src.crs:
                    minx, miny, maxx, maxy = transform_bounds(src.crs, "EPSG:4326", *src.bounds, densify_pts=21)
                    bbox = {"crs": "EPSG:4326", "minx": minx, "miny": miny, "maxx": maxx, "maxy": maxy}
        except Exception:
            bbox = None
        return {
            "format": "COG",
            "crs": info.get("crs") or "",
            "bbox_json": bbox,
            "checksum": checksum,
            "byte_size": size,
            "width": info.get("width"),
            "height": info.get("height"),
        }
    meta = inspect_vector(path)
    meta.update({"checksum": checksum, "byte_size": size})
    return meta


def _stage_path(org_id, kind: str, name: str, src: Path) -> str:
    key = f"{org_id}/{kind}/{name}"
    if src.is_dir():
        # Persist a directory by copying files under the prefix; store the directory URI.
        import shutil

        from app.services.storage import storage_root

        dest_root = storage_root() / org_id / kind / name
        if dest_root.exists():
            shutil.rmtree(dest_root)
        shutil.copytree(src, dest_root)
        return dest_root.resolve().as_uri()
    return put_file(src, key)


def ingest_sentinel1_dataset(
    db: Session,
    *,
    org_id,
    project_id,
    uri: str,
    code: str | None = None,
    name: str | None = None,
) -> Dataset:
    info = inspect_sentinel1(uri)
    src = Path(info["source_path"])
    staged = _stage_path(str(org_id), "datasets", src.name, src if src.is_dir() else Path(info["safe_path"]))
    row = Dataset(
        org_id=org_id,
        project_id=project_id,
        code=code or info["s1_product_id"][:128],
        name=name or info["s1_product_id"],
        dataset_type="raster",
        source="sentinel-1",
        format="SAFE",
        crs=info["crs"],
        bbox_json=info["bbox_json"],
        time_start=info["acquisition_start"],
        time_end=info["acquisition_end"],
        s1_product_id=info["s1_product_id"],
        storage_uri=staged,
        checksum=info["checksum"],
        metadata_json={
            "byte_size": info["byte_size"],
            "footprint_geojson": info["footprint_geojson"],
            "safe_path": info["safe_path"],
            "original_uri": uri,
        },
        tags=["sentinel-1", "iw", "grd"],
    )
    db.add(row)
    db.flush()
    return row


def ingest_asset_version(
    db: Session,
    *,
    org_id,
    asset: DataAsset,
    uri: str,
    version_no: str,
    area: Area | None = None,
    source: str = "",
    publish: bool = False,
    reviewer_id=None,
) -> DataAssetVersion:
    path = ensure_local_copy(uri) if "s3://" in uri or uri.startswith("file://") else Path(uri)
    if not path.exists():
        raise APIError(404, "not_found", f"Asset file not found: {uri}")
    info = inspect_any(str(path))
    staged = _stage_path(str(org_id), f"assets/{asset.asset_code}", path.name, path)
    version = DataAssetVersion(
        org_id=org_id,
        asset_id=asset.id,
        version_no=version_no,
        applicable_area_geojson=area.aoi_geojson if area is not None else None,
        applicable_area_name=area.name if area is not None else "",
        review_status="draft",
        source=source or asset.asset_type,
        crs=info.get("crs") or asset.default_crs,
        checksum=info.get("checksum") or sha256_uri(staged),
        byte_size=int(info.get("byte_size") or 0),
        storage_uri=staged,
        schema_json={"format": info.get("format"), "bbox_json": info.get("bbox_json")},
        lineage_json={"original_uri": uri},
        created_by=reviewer_id,
    )
    db.add(version)
    db.flush()
    if publish:
        version.review_status = "pending_review"
        version.review_status = "published"
        version.reviewer_id = reviewer_id
        version.reviewed_at = utcnow()
        version.review_comment = "published by ingest"
    return version


def find_or_create_asset(
    db: Session,
    *,
    org_id,
    project_id,
    area_id,
    asset_code: str,
    name: str,
    asset_type: str,
    default_crs: str,
) -> DataAsset:
    row = (
        db.query(DataAsset)
        .filter(DataAsset.org_id == org_id, DataAsset.asset_code == asset_code, DataAsset.deleted_at.is_(None))
        .one_or_none()
    )
    if row is not None:
        return row
    row = DataAsset(
        org_id=org_id,
        project_id=project_id,
        area_id=area_id,
        asset_code=asset_code,
        name=name,
        asset_type=asset_type,
        default_crs=default_crs,
    )
    db.add(row)
    db.flush()
    return row


def discover_data_dir(root: Path) -> dict[str, Any]:
    root = Path(root)
    if not root.is_dir():
        raise APIError(422, "validation_error", f"Data directory not found: {root}")
    found: dict[str, Any] = {"sentinel1": [], "permanent_water": [], "impact": {}}
    for path in sorted(root.rglob("*")):
        name = path.name
        lower = name.lower()
        if path.is_dir() and name.upper().endswith(".SAFE"):
            found["sentinel1"].append(path)
        elif path.is_file() and lower.endswith(".zip") and S1_NAME.search(name):
            found["sentinel1"].append(path)
        elif path.is_file() and lower.endswith((".tif", ".tiff")) and any(
            token in lower for token in ("permanent", "jrc", "water", "baseline")
        ):
            found["permanent_water"].append(path)
        elif path.is_file() and lower in {"impact_layers.gpkg", "impact.gpkg"}:
            found["impact"]["gpkg"] = path
        elif path.is_file() and lower.endswith((".geojson", ".json", ".gpkg", ".tif", ".tiff")):
            for asset_type, tokens in {
                "ref_admin_county": ("county", "admin_county", "xian"),
                "ref_admin_township": ("township", "admin_township", "xiang"),
                "ref_road": ("road",),
                "ref_settlement": ("settlement", "building"),
            }.items():
                if any(token in lower for token in tokens):
                    found["impact"].setdefault(asset_type, path)
    return found

"""File-backed COGs larger than 2 MB are tiled and streamed with Range."""

from __future__ import annotations

import math

import numpy as np
from pyproj import Transformer

from app.services.cog import write_rgba_cog
from tests.conftest import demo_ids, duty_headers, readonly_headers

INTERNAL = {"X-Internal-Token": "test-internal-token"}


def _tile_index(lon: float, lat: float, z: int) -> tuple[int, int]:
    n = 2**z
    x = int((lon + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    y = int((1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0 * n)
    return x, y


def test_large_cog_tiles_and_range_download(client, db, tmp_path):
    duty = duty_headers(client)
    ro = readonly_headers(client)
    _, project, area = demo_ids(db)
    lon, lat = 116.5, 39.9
    transformer = Transformer.from_crs("EPSG:4326", area.analysis_crs, always_xy=True)
    east, north = transformer.transform(lon, lat)
    width = height = 900
    rgba = np.zeros((height, width, 4), dtype=np.uint8)
    rgba[:, :] = (42, 111, 122, 220)
    rgba[450, 450] = (196, 92, 38, 255)
    cog_path = tmp_path / "large_display.tif"
    write_rgba_cog(
        cog_path,
        rgba,
        crs=area.analysis_crs,
        origin_x=float(east) - 4500.0,
        origin_y=float(north) + 4500.0,
        res_x=10.0,
        res_y=10.0,
    )
    assert cog_path.stat().st_size > 2_000_000

    created = client.post(
        "/api/v1/tasks",
        headers=duty,
        json={
            "project_id": str(project.id),
            "area_id": str(area.id),
            "scene_code": "flood",
            "task_type": "flood_pipeline",
            "title": "大影像入库",
            "s1_product_id": "S1A_IW_GRDH_1SDV_20260701T100000_LARGECOG",
            "acquisition_start": "2026-07-01T10:00:00Z",
        },
    )
    assert created.status_code == 201, created.text
    ingest = client.post(
        "/api/v1/internal/products",
        headers=INTERNAL,
        json={
            "task_id": created.json()["data"]["id"],
            "product_type": "SARAP_FLOOD_V1",
            "title": "大 COG 产品",
            "extracted_water_ha": 3.2,
            "artifacts_json": [
                {
                    "layer_key": "water_current",
                    "media_type": "image/tiff",
                    "storage_uri": cog_path.resolve().as_uri(),
                    "metadata_json": {"crs": area.analysis_crs},
                }
            ],
            "metadata_json": {"crs": area.analysis_crs},
        },
    )
    assert ingest.status_code == 201, ingest.text
    product_id = ingest.json()["data"]["id"]
    assert client.post(f"/api/v1/products/{product_id}/submit", json={}, headers=duty).status_code == 200
    assert client.post(f"/api/v1/products/{product_id}/publish", json={}, headers=duty).status_code == 200

    mapped = client.get("/api/v1/products/map", params={"area_id": str(area.id)}, headers=ro)
    shown = next(item for item in mapped.json()["data"]["products"] if item["id"] == product_id)
    assert shown["rasters"]
    assert shown["rasters"][0]["cog_path"].endswith("/cog")

    zx, zy = _tile_index(lon, lat, 14)
    tile = client.get(
        f"/api/v1/products/{product_id}/layers/water_current/tiles/14/{zx}/{zy}.png",
        headers=ro,
    )
    assert tile.status_code == 200, tile.text
    assert tile.content.startswith(b"\x89PNG")

    cog = client.get(f"/api/v1/products/{product_id}/layers/water_current/cog", headers=ro)
    assert cog.status_code == 200
    assert int(cog.headers["content-length"]) > 2_000_000
    partial = client.get(
        f"/api/v1/products/{product_id}/layers/water_current/cog",
        headers={**ro, "Range": "bytes=0-15"},
    )
    assert partial.status_code == 206
    assert len(partial.content) == 16
    assert partial.content[:2] == b"II"

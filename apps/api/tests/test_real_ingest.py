"""Real Sentinel-1 SAFE, permanent-water COG, and impact-layer ingest."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import numpy as np

from app.services.cog import write_rgba_cog
from tests.conftest import admin_headers, demo_ids

SAFE_NAME = "S1A_IW_GRDH_1SDV_20260701T100000_20260701T100025_012345_ABCDEF_1234.SAFE"
MANIFEST = """<?xml version="1.0" encoding="UTF-8"?>
<xfdu:XFDU xmlns:xfdu="urn:ccsds:schema:xfdu:1" xmlns:safe="http://www.esa.int/safe/sentinel-1.0">
  <metadataSection>
    <metadataObject>
      <metadataWrap>
        <xmlData>
          <safe:acquisitionPeriod>
            <safe:startTime>2026-07-01T10:00:00.000000</safe:startTime>
            <safe:stopTime>2026-07-01T10:00:25.000000</safe:stopTime>
          </safe:acquisitionPeriod>
        </xmlData>
      </metadataWrap>
    </metadataObject>
    <metadataObject>
      <metadataWrap>
        <xmlData>
          <gml:location xmlns:gml="http://www.opengis.net/gml">
            <gml:coordinates>39.6,116.2 39.6,116.8 40.1,116.8 40.1,116.2 39.6,116.2</gml:coordinates>
          </gml:location>
        </xmlData>
      </metadataWrap>
    </metadataObject>
  </metadataSection>
</xfdu:XFDU>
"""


def _write_safe(root: Path) -> Path:
    safe = root / SAFE_NAME
    (safe / "measurement").mkdir(parents=True)
    (safe / "manifest.safe").write_text(MANIFEST, encoding="utf-8")
    (safe / "measurement" / "s1a-iw-grd-vv.tiff").write_bytes(b"II*\x00fake-measurement")
    return safe


def _write_gpkg(path: Path) -> None:
    conn = sqlite3.connect(path)
    conn.execute(
        "CREATE TABLE gpkg_contents (table_name TEXT, data_type TEXT, identifier TEXT, "
        "description TEXT, last_change TEXT, min_x REAL, min_y REAL, max_x REAL, max_y REAL, srs_id INTEGER)"
    )
    conn.execute(
        "INSERT INTO gpkg_contents VALUES ('roads','features','roads','', '', 116.2, 39.6, 116.8, 40.1, 4490)"
    )
    conn.commit()
    conn.close()


def test_ingest_sentinel1_extracts_product_fields(client, db, tmp_path):
    admin = admin_headers(client)
    _, project, _area = demo_ids(db)
    safe = _write_safe(tmp_path)
    resp = client.post(
        "/api/v1/datasets/ingest",
        headers=admin,
        json={"storage_uri": str(safe), "project_id": str(project.id)},
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()["data"]
    assert data["s1_product_id"].startswith("S1A_IW_GRDH_1SDV_20260701T100000")
    assert data["time_start"].startswith("2026-07-01T10:00:00")
    assert data["time_end"].startswith("2026-07-01T10:00:25")
    assert data["bbox_json"]["minx"] == 116.2
    assert data["crs"] == "EPSG:4326"
    assert data["checksum"]
    assert data["storage_uri"]
    assert data["metadata_json"]["byte_size"] > 0


def test_ingest_baseline_and_impact_layers_then_publish(client, db, tmp_path):
    admin = admin_headers(client)
    _, project, area = demo_ids(db)
    rgba = np.zeros((32, 32, 4), dtype=np.uint8)
    rgba[8:24, 8:24] = (42, 111, 122, 255)
    water = tmp_path / "jrc_permanent_water.tif"
    write_rgba_cog(
        water,
        rgba,
        crs=area.analysis_crs,
        origin_x=500000.0,
        origin_y=4400000.0,
        res_x=10.0,
        res_y=10.0,
    )
    roads = tmp_path / "ref_road.geojson"
    roads.write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "properties": {"name": "road-1"},
                        "geometry": {"type": "LineString", "coordinates": [[116.3, 39.8], [116.4, 39.9]]},
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    gpkg = tmp_path / "impact_layers.gpkg"
    _write_gpkg(gpkg)

    water_asset = client.post(
        "/api/v1/data-assets",
        headers=admin,
        json={
            "asset_code": "PERM_REAL",
            "name": "常年水体",
            "asset_type": "permanent_water",
            "project_id": str(project.id),
            "area_id": str(area.id),
            "default_crs": area.analysis_crs,
        },
    )
    assert water_asset.status_code == 201, water_asset.text
    version = client.post(
        f"/api/v1/data-assets/{water_asset.json()['data']['id']}/versions/ingest",
        headers=admin,
        json={"storage_uri": str(water), "version_no": "v1", "source": "JRC"},
    )
    assert version.status_code == 201, version.text
    version_id = version.json()["data"]["id"]
    assert version.json()["data"]["review_status"] == "draft"
    assert version.json()["data"]["byte_size"] > 0
    assert version.json()["data"]["checksum"]
    submitted = client.post(f"/api/v1/data-asset-versions/{version_id}/submit", headers=admin, json={})
    assert submitted.status_code == 200, submitted.text
    published = client.post(f"/api/v1/data-asset-versions/{version_id}/publish", headers=admin, json={})
    assert published.status_code == 200, published.text
    assert published.json()["data"]["review_status"] == "published"

    road_asset = client.post(
        "/api/v1/data-assets",
        headers=admin,
        json={
            "asset_code": "ROAD_REAL",
            "name": "道路",
            "asset_type": "ref_road",
            "project_id": str(project.id),
            "area_id": str(area.id),
            "default_crs": "EPSG:4490",
        },
    )
    road_ver = client.post(
        f"/api/v1/data-assets/{road_asset.json()['data']['id']}/versions/ingest",
        headers=admin,
        json={"storage_uri": str(roads), "version_no": "v1"},
    )
    assert road_ver.status_code == 201, road_ver.text
    gpkg_asset = client.post(
        "/api/v1/data-assets",
        headers=admin,
        json={
            "asset_code": "COUNTY_REAL",
            "name": "县界",
            "asset_type": "ref_admin_county",
            "project_id": str(project.id),
            "area_id": str(area.id),
        },
    )
    gpkg_ver = client.post(
        f"/api/v1/data-assets/{gpkg_asset.json()['data']['id']}/versions/ingest",
        headers=admin,
        json={"storage_uri": str(gpkg), "version_no": "v1"},
    )
    assert gpkg_ver.status_code == 201, gpkg_ver.text
    assert gpkg_ver.json()["data"]["storage_uri"]

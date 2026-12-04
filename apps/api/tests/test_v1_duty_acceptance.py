"""Repeatable v1 duty-path acceptance. Runs in CI without SNAP or domestic imagery.

The platform side posts the product the mock engine would ingest. Engine tests
cover the mock result and GPT_NOT_FOUND. This test covers login through QC,
the default map, briefing, GeoPDF, withdraw, and a new version that must be
reviewed again.
"""

from __future__ import annotations

import base64
import math

import numpy as np
from pyproj import Transformer

from tests.conftest import admin_headers, demo_ids, duty_headers, readonly_headers

INTERNAL = {"X-Internal-Token": "test-internal-token"}
PDF = b"%PDF-1.4\n1 0 obj<< /Type /Catalog >>endobj\ntrailer<<>>\n%%EOF\n/Subtype /GEO\n"
FLOOD_HA = 6.75
WATER_HA = 17.75
ROAD_M = 301.0
LON, LAT = 116.5, 39.9


def _tile_index(lon: float, lat: float, z: int) -> tuple[int, int]:
    n = 2**z
    x = int((lon + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    y = int((1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0 * n)
    return x, y


def _ring(area, lon0, lat0, lon1, lat1, *, class_code: int, name: str):
    transformer = Transformer.from_crs("EPSG:4326", area.analysis_crs, always_xy=True)
    corners = [(lon0, lat0), (lon1, lat0), (lon1, lat1), (lon0, lat1), (lon0, lat0)]
    xs, ys = transformer.transform([p[0] for p in corners], [p[1] for p in corners])
    ring = [[float(x), float(y)] for x, y in zip(xs, ys, strict=True)]
    return {
        "type": "Feature",
        "properties": {"class_code": class_code, "name": name},
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    }


def _collection(*features):
    return {"type": "FeatureCollection", "features": list(features)}


def _display(area) -> dict:
    transformer = Transformer.from_crs("EPSG:4326", area.analysis_crs, always_xy=True)
    east, north = transformer.transform(LON, LAT)
    res = 10.0
    rgba = np.zeros((8, 8, 4), dtype=np.uint8)
    rgba[4, 4] = (196, 92, 38, 230)
    return {
        "crs": area.analysis_crs,
        "transform": [float(east) - 40.0, res, 0.0, float(north) + 40.0, 0.0, -res],
        "width": 8,
        "height": 8,
        "samples": 4,
        "encoding": "rgba-raw",
        "pixels_b64": base64.b64encode(rgba.tobytes()).decode("ascii"),
    }


def _publish_baseline(client, admin, project, area) -> str:
    asset = client.post(
        "/api/v1/data-assets",
        headers=admin,
        json={
            "asset_code": "PERM_ACCEPT",
            "name": "演示常年水体",
            "asset_type": "permanent_water",
            "project_id": str(project.id),
            "area_id": str(area.id),
            "default_crs": area.analysis_crs,
        },
    )
    assert asset.status_code == 201, asset.text
    version = client.post(
        f"/api/v1/data-assets/{asset.json()['data']['id']}/versions",
        headers=admin,
        json={
            "version_no": "v1",
            "crs": area.analysis_crs,
            "storage_uri": "",
            "applicable_area_name": area.name,
            "applicable_area_geojson": area.aoi_geojson,
            "source": "mock",
        },
    )
    assert version.status_code == 201, version.text
    version_id = version.json()["data"]["id"]
    published = client.post(f"/api/v1/data-asset-versions/{version_id}/publish", headers=admin, json={})
    assert published.status_code == 200, published.text
    return version_id


def _map_ids(client, headers, area) -> set[str]:
    mapped = client.get(
        "/api/v1/products/map",
        params={"area_id": str(area.id), "scene_code": "flood"},
        headers=headers,
    )
    assert mapped.status_code == 200, mapped.text
    return {item["id"] for item in mapped.json()["data"]["products"]}


def _preview(client, headers, project, area):
    preview = client.get(
        "/api/v1/briefings/preview",
        params={"project_id": str(project.id), "area_id": str(area.id), "scene_code": "flood"},
        headers=headers,
    )
    assert preview.status_code == 200, preview.text
    return preview.json()["data"]


def test_duty_path_publish_map_briefing_then_re_qc(client, db, engine_client):
    duty = duty_headers(client)
    admin = admin_headers(client)
    readonly = readonly_headers(client)
    _, project, area = demo_ids(db)
    assert (area.config_json or {}).get("publish", {}).get("auto_publish_flood_event") is False

    version_id = _publish_baseline(client, admin, project, area)
    created = client.post(
        "/api/v1/tasks",
        headers=duty,
        json={
            "project_id": str(project.id),
            "area_id": str(area.id),
            "scene_code": "flood",
            "task_type": "flood_pipeline",
            "title": "验收洪水任务",
            "baseline_version_id": version_id,
            "s1_product_id": "S1A_IW_GRDH_1SDV_20260701T100000_ACCEPT",
            "acquisition_start": "2026-07-01T10:00:00Z",
        },
    )
    assert created.status_code == 201, created.text
    task = created.json()["data"]
    task_id = task["id"]
    assert task["baseline_version_id"] == version_id
    payload = next(job["payload"] for job in engine_client.jobs.values() if job["payload"]["task_id"] == task_id)
    assert payload["baseline_version_id"] == version_id
    assert "长江" not in str(payload)
    assert "淮河" not in str(payload)

    event = _ring(area, 116.49, 39.89, 116.51, 39.91, class_code=3, name="本次淹没")
    baseline = _ring(area, 116.47, 39.89, 116.48, 39.90, class_code=2, name="本底水体")
    ingested = client.post(
        "/api/v1/internal/products",
        headers=INTERNAL,
        json={
            "task_id": task_id,
            "product_type": "SARAP_FLOOD_V1",
            "title": "验收淹没范围",
            "baseline_version_id": version_id,
            "water_current_ha": WATER_HA,
            "flood_event_ha": FLOOD_HA,
            "s1_product_id": "S1A_IW_GRDH_1SDV_20260701T100000_ACCEPT",
            "acquisition_start": "2026-07-01T10:00:00Z",
            "metadata_json": {"crs": area.analysis_crs, "mock": True},
            "artifacts_json": [
                {
                    "layer_key": "flood_event_poly",
                    "media_type": "application/geo+json",
                    "storage_uri": "file:///flood_event_poly.geojson",
                    "metadata_json": {"crs": area.analysis_crs, "geojson": _collection(event)},
                },
                {
                    "layer_key": "water_current_poly",
                    "media_type": "application/geo+json",
                    "storage_uri": "file:///water_current_poly.geojson",
                    "metadata_json": {"crs": area.analysis_crs, "geojson": _collection(baseline, event)},
                },
                {
                    "layer_key": "flood_event",
                    "media_type": "image/tiff",
                    "storage_uri": "file:///flood_event_display.tif",
                    "metadata_json": {"crs": area.analysis_crs, "display": _display(area)},
                },
                {
                    "layer_key": "thematic_map_pdf",
                    "media_type": "application/pdf",
                    "storage_uri": "file:///thematic_map.pdf",
                    "metadata_json": {"pdf_b64": base64.b64encode(PDF).decode("ascii")},
                },
            ],
            "impact_stats": {
                "cross_stats": [
                    {
                        "object_type": "road",
                        "object_id": "rd-accept",
                        "object_name": "穿水道路",
                        "metric": "affected_length_m",
                        "value": ROAD_M,
                        "unit": "m",
                        "scope": "default",
                        "extra": {"basis": "flood_event", "baseline_version_id": version_id},
                    }
                ]
            },
        },
    )
    assert ingested.status_code == 201, ingested.text
    product = ingested.json()["data"]
    product_id = product["id"]
    assert product["status"] == "draft"
    assert product["flood_event_status"] == "computed"
    assert product["flood_event_ha"] == FLOOD_HA
    assert product["suggested_target_minutes"] == 240
    assert product["re_qc_required"] is False

    listed = client.get(f"/api/v1/tasks/{task_id}", headers=duty)
    assert listed.json()["data"]["status"] == "succeeded"
    qc = client.get(f"/api/v1/products?project_id={project.id}&task_id={task_id}", headers=duty)
    assert [row["id"] for row in qc.json()["data"]] == [product_id]
    assert product_id not in _map_ids(client, readonly, area)
    assert _preview(client, readonly, project, area)["empty"] is True
    assert client.get(f"/api/v1/products/{product_id}/emergency-map.pdf", headers=readonly).status_code == 404

    for headers in (duty, admin):
        blocked = client.post(f"/api/v1/products/{product_id}/publish", headers=headers, json={})
        assert blocked.status_code == 409
        assert blocked.json()["error"]["code"] == "invalid_transition"

    assert client.post(f"/api/v1/products/{product_id}/submit", headers=duty, json={}).status_code == 200
    missing = client.post(f"/api/v1/products/{product_id}/reject", headers=duty, json={})
    assert missing.status_code == 422
    rejected = client.post(
        f"/api/v1/products/{product_id}/reject",
        headers=duty,
        json={"reason": "范围需复核"},
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["data"]["status"] == "draft"
    assert rejected.json()["data"]["withdrawn_at"] is None
    assert "范围需复核" in rejected.json()["data"]["reject_reason"]
    still = client.post(f"/api/v1/products/{product_id}/publish", headers=admin, json={})
    assert still.status_code == 409
    assert product_id not in _map_ids(client, duty, area)

    assert client.post(f"/api/v1/products/{product_id}/submit", headers=duty, json={}).status_code == 200
    published = client.post(f"/api/v1/products/{product_id}/publish", headers=duty, json={"comment": "通过"})
    assert published.status_code == 200, published.text
    assert published.json()["data"]["status"] == "published"

    mapped = client.get(
        "/api/v1/products/map",
        params={"area_id": str(area.id), "scene_code": "flood"},
        headers=readonly,
    )
    shown = next(item for item in mapped.json()["data"]["products"] if item["id"] == product_id)
    by_kind = {layer["kind"]: layer for layer in shown["layers"]}
    assert by_kind["event"]["title"] == "本次淹没"
    ring = by_kind["event"]["geojson"]["features"][0]["geometry"]["coordinates"][0]
    assert all(-180 <= pt[0] <= 180 for pt in ring)
    assert shown["rasters"][0]["layer_key"] == "flood_event"
    assert shown["rasters"][0]["kind"] == "event"
    assert shown["geopdf_path"].endswith("/emergency-map.pdf")
    assert shown["impact"]["affected_road_length_m"] == int(ROAD_M)
    assert shown["flood_event_ha"] == FLOOD_HA

    zx, zy = _tile_index(LON, LAT, 16)
    tile = client.get(
        f"/api/v1/products/{product_id}/layers/flood_event/tiles/16/{zx}/{zy}.png",
        headers=readonly,
    )
    assert tile.status_code == 200, tile.text
    assert tile.content.startswith(b"\x89PNG")
    cog = client.get(f"/api/v1/products/{product_id}/layers/flood_event/cog", headers=readonly)
    assert cog.status_code == 200
    assert cog.content[:2] == b"II"
    pdf = client.get(f"/api/v1/products/{product_id}/emergency-map.pdf", headers=readonly)
    assert pdf.status_code == 200
    assert pdf.content.startswith(b"%PDF")
    assert b"/Subtype /GEO" in pdf.content

    doc = _preview(client, readonly, project, area)
    assert doc["empty"] is False
    assert doc["product"]["id"] == product_id
    assert doc["basis_label"] == "本次淹没"
    assert doc["stats"]["inundation_ha"] == FLOOD_HA
    assert doc["stats"]["affected_road_length_m"] == int(ROAD_M)
    assert doc["geopdf_path"].endswith("/emergency-map.pdf")
    briefing_pdf = client.get(
        "/api/v1/briefings/preview/emergency-map.pdf",
        params={"project_id": str(project.id), "area_id": str(area.id), "scene_code": "flood"},
        headers=readonly,
    )
    assert briefing_pdf.status_code == 200
    assert briefing_pdf.content.startswith(b"%PDF")

    denied = client.post(f"/api/v1/products/{product_id}/withdraw", headers=duty, json={"reason": "值班员不能撤"})
    assert denied.status_code == 403
    early = client.post(f"/api/v1/products/{product_id}/new-version", headers=duty, json={})
    assert early.status_code == 409

    withdrawn = client.post(
        f"/api/v1/products/{product_id}/withdraw",
        headers=admin,
        json={"reason": "换一版重走质检"},
    )
    assert withdrawn.status_code == 200, withdrawn.text
    assert withdrawn.json()["data"]["status"] == "withdrawn"
    assert product_id not in _map_ids(client, readonly, area)
    assert _preview(client, readonly, project, area)["empty"] is True
    assert client.get(f"/api/v1/products/{product_id}/emergency-map.pdf", headers=admin).status_code == 404
    again = client.post(f"/api/v1/products/{product_id}/publish", headers=admin, json={})
    assert again.status_code == 409
    hidden = client.get(f"/api/v1/products?project_id={project.id}", headers=duty)
    assert any(row["id"] == product_id and row["status"] == "withdrawn" for row in hidden.json()["data"])
    assert client.post(f"/api/v1/products/{product_id}/new-version", headers=readonly, json={}).status_code == 403

    created_next = client.post(f"/api/v1/products/{product_id}/new-version", headers=duty, json={})
    assert created_next.status_code == 201, created_next.text
    clone = created_next.json()["data"]
    assert clone["id"] != product_id
    assert clone["status"] == "draft"
    assert clone["version"] == 2
    assert clone["re_qc_required"] is True
    assert clone["supersedes_id"] == product_id
    assert clone["suggested_target_minutes"] == 240
    assert clone["flood_event_ha"] == FLOOD_HA
    assert clone["id"] not in _map_ids(client, readonly, area)
    for headers in (duty, admin):
        blocked = client.post(f"/api/v1/products/{clone['id']}/publish", headers=headers, json={})
        assert blocked.status_code == 409
        assert blocked.json()["error"]["code"] == "invalid_transition"

    submitted = client.post(f"/api/v1/products/{clone['id']}/submit", headers=duty, json={})
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["data"]["status"] == "pending_qc"
    assert submitted.json()["data"]["re_qc_required"] is False
    republished = client.post(f"/api/v1/products/{clone['id']}/publish", headers=duty, json={})
    assert republished.status_code == 200, republished.text
    assert republished.json()["data"]["status"] == "published"

    ids = _map_ids(client, readonly, area)
    assert clone["id"] in ids
    assert product_id not in ids
    follow = _preview(client, readonly, project, area)
    assert follow["product"]["id"] == clone["id"]
    assert follow["product"]["version"] == 2
    assert follow["basis_label"] == "本次淹没"
    assert follow["stats"]["inundation_ha"] == FLOOD_HA
    assert follow["stats"]["affected_road_length_m"] == int(ROAD_M)
    tile_v2 = client.get(
        f"/api/v1/products/{clone['id']}/layers/flood_event/tiles/16/{zx}/{zy}.png",
        headers=readonly,
    )
    assert tile_v2.status_code == 200
    assert tile_v2.content.startswith(b"\x89PNG")
    pdf_v2 = client.get(f"/api/v1/products/{clone['id']}/emergency-map.pdf", headers=readonly)
    assert pdf_v2.status_code == 200
    assert pdf_v2.content.startswith(b"%PDF")

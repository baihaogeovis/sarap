"""One-shot real-data ingest for a local directory or manifest.

Example:

    python -m app.ingest_cli --data-dir /data/real --project-code demo-pilot --area-code demo-area --publish
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from app.core.db import SessionLocal
from app.models import Area, Organization, Project
from app.services.real_ingest import (
    discover_data_dir,
    find_or_create_asset,
    ingest_asset_version,
    ingest_sentinel1_dataset,
)
from app.services.seed import seed_if_empty


def _load_manifest(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Ingest staged Sentinel-1, baselines, and impact layers")
    parser.add_argument("--data-dir", required=True, help="Directory with .SAFE / zip, permanent-water COG, impact layers")
    parser.add_argument("--manifest", help="Optional JSON manifest overriding discovery")
    parser.add_argument("--org-code", default="demo-org")
    parser.add_argument("--project-code", default="demo-pilot")
    parser.add_argument("--area-code", default="demo-area")
    parser.add_argument("--version-no", default="v1")
    parser.add_argument("--publish", action="store_true", help="Submit and publish ingested baseline/reference versions")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    root = Path(args.data_dir)
    discovered = discover_data_dir(root)
    if args.manifest:
        discovered.update(_load_manifest(Path(args.manifest)))
    if args.dry_run:
        printable = {
            "sentinel1": [str(item) for item in discovered.get("sentinel1") or []],
            "permanent_water": [str(item) for item in discovered.get("permanent_water") or []],
            "impact": {key: str(value) for key, value in (discovered.get("impact") or {}).items()},
        }
        print(json.dumps(printable, ensure_ascii=False, indent=2))
        return 0

    db = SessionLocal()
    try:
        seed_if_empty(db)
        org = db.query(Organization).filter(Organization.code == args.org_code).one()
        project = db.query(Project).filter(Project.org_id == org.id, Project.code == args.project_code).one()
        area = db.query(Area).filter(Area.org_id == org.id, Area.code == args.area_code).one()
        created: dict[str, list] = {"datasets": [], "versions": []}
        for scene in discovered.get("sentinel1") or []:
            row = ingest_sentinel1_dataset(
                db,
                org_id=org.id,
                project_id=project.id,
                uri=str(scene),
            )
            created["datasets"].append({"id": str(row.id), "s1_product_id": row.s1_product_id, "storage_uri": row.storage_uri})
        for raster in discovered.get("permanent_water") or []:
            asset = find_or_create_asset(
                db,
                org_id=org.id,
                project_id=project.id,
                area_id=area.id,
                asset_code="permanent_water",
                name="常年水体本底",
                asset_type="permanent_water",
                default_crs=area.analysis_crs,
            )
            version = ingest_asset_version(
                db,
                org_id=org.id,
                asset=asset,
                uri=str(raster),
                version_no=args.version_no,
                area=area,
                source="ingest",
                publish=args.publish,
            )
            created["versions"].append(
                {"id": str(version.id), "asset_type": asset.asset_type, "review_status": version.review_status}
            )
        impact = discovered.get("impact") or {}
        gpkg = impact.get("gpkg")
        for asset_type in ("ref_admin_county", "ref_admin_township", "ref_road", "ref_settlement"):
            src = impact.get(asset_type) or gpkg
            if not src:
                continue
            asset = find_or_create_asset(
                db,
                org_id=org.id,
                project_id=project.id,
                area_id=area.id,
                asset_code=asset_type,
                name=asset_type,
                asset_type=asset_type,
                default_crs=area.exchange_crs,
            )
            version = ingest_asset_version(
                db,
                org_id=org.id,
                asset=asset,
                uri=str(src),
                version_no=args.version_no,
                area=area,
                source="ingest",
                publish=args.publish,
            )
            created["versions"].append(
                {"id": str(version.id), "asset_type": asset.asset_type, "review_status": version.review_status}
            )
        db.commit()
        print(json.dumps(created, ensure_ascii=False, indent=2))
        return 0
    except Exception as exc:
        db.rollback()
        print(f"ingest failed: {exc}", file=sys.stderr)
        return 1
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())

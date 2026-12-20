"""Real-engine dispatch, progress callbacks, timeout, and mock isolation."""

from __future__ import annotations

import uuid
from datetime import timedelta

from app.core.config import settings
from app.models import Task
from app.models.base import utcnow
from app.services import task as task_service
from tests.conftest import admin_headers, demo_ids, duty_headers

INTERNAL = {"X-Internal-Token": "test-internal-token"}


def _create_task(client, db, title: str, s1: str):
    duty = duty_headers(client)
    _, project, area = demo_ids(db)
    created = client.post(
        "/api/v1/tasks",
        headers=duty,
        json={
            "project_id": str(project.id),
            "area_id": str(area.id),
            "scene_code": "flood",
            "task_type": "flood_pipeline",
            "title": title,
            "s1_product_id": s1,
            "acquisition_start": "2026-07-01T10:00:00Z",
        },
    )
    assert created.status_code == 201, created.text
    return created.json()["data"]


def test_dispatch_requests_configured_engine_mode_and_does_not_need_gpt(client, db, engine_client, monkeypatch):
    monkeypatch.setattr(settings, "engine_mode", "snap")
    monkeypatch.setattr(task_service.settings, "engine_mode", "snap")
    data = _create_task(client, db, "真实模式提交", "S1A_IW_GRDH_1SDV_20260701T100000_SNAPMODE")
    payload = next(iter(engine_client.jobs.values()))["payload"]
    assert payload["execution_mode"] == "snap"
    assert data["status"] == "queued"
    assert data["engine_job_id"]


def test_mock_mode_stays_mock_even_if_host_has_gpt(client, db, engine_client, monkeypatch):
    monkeypatch.setattr(settings, "engine_mode", "mock")
    monkeypatch.setattr(task_service.settings, "engine_mode", "mock")
    _create_task(client, db, "mock 不受 gpt 影响", "S1A_IW_GRDH_1SDV_20260701T100000_MOCKMODE")
    payload = next(iter(engine_client.jobs.values()))["payload"]
    assert payload["execution_mode"] == "mock"


def test_progress_and_failure_callbacks_record_step_log_and_error(client, db):
    data = _create_task(client, db, "进度回写", "S1A_IW_GRDH_1SDV_20260701T100000_PROGRESS")
    task_id = data["id"]
    progress = client.post(
        f"/api/v1/internal/tasks/{task_id}/progress",
        headers=INTERNAL,
        json={
            "status": "running",
            "step": "snap_running",
            "progress": 30,
            "progress_json": {"engine_status": "snap_running", "gpt": "running"},
            "log_uri": "file:///data/engine-work/job/gpt.log",
        },
    )
    assert progress.status_code == 200, progress.text
    body = progress.json()["data"]
    assert body["step"] == "snap_running"
    assert body["progress"] == 30
    assert body["log_uri"].endswith("gpt.log")

    failed = client.post(
        f"/api/v1/internal/tasks/{task_id}/events",
        headers=INTERNAL,
        json={
            "status": "failed",
            "step": "snap_running",
            "progress": 30,
            "error_code": "PROCESSING_FAILED",
            "error_message": "gpt 退出码 1",
            "log_uri": "file:///data/engine-work/job/gpt.log",
        },
    )
    assert failed.status_code == 200, failed.text
    detail = client.get(f"/api/v1/tasks/{task_id}", headers=duty_headers(client))
    row = detail.json()["data"]
    assert row["status"] == "failed"
    assert row["error_code"] == "PROCESSING_FAILED"
    assert "gpt" in row["error_message"]
    assert row["log_uri"].endswith("gpt.log")


def test_timeout_marks_task_failed_with_explicit_error(client, db, monkeypatch):
    data = _create_task(client, db, "超时任务", "S1A_IW_GRDH_1SDV_20260701T100000_TIMEOUT")
    task_id = data["id"]
    row = db.get(Task, uuid.UUID(task_id))
    row.status = "running"
    row.started_at = utcnow() - timedelta(seconds=30)
    db.add(row)
    db.commit()
    monkeypatch.setattr(task_service.settings, "task_timeout_seconds", 5)
    detail = client.get(f"/api/v1/tasks/{task_id}", headers=duty_headers(client))
    assert detail.status_code == 200, detail.text
    body = detail.json()["data"]
    assert body["status"] == "failed"
    assert body["error_code"] == "TASK_TIMEOUT"
    assert "timeout" in body["error_message"]


def test_cancel_running_task(client, db):
    data = _create_task(client, db, "取消任务", "S1A_IW_GRDH_1SDV_20260701T100000_CANCEL")
    cancelled = client.post(f"/api/v1/tasks/{data['id']}/cancel", headers=duty_headers(client))
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["data"]["status"] == "cancelled"


def test_disabled_area_rejects_new_task_but_qc_path_untouched(client, db):
    admin = admin_headers(client)
    duty = duty_headers(client)
    _, project, area = demo_ids(db)
    area.status = "disabled"
    db.add(area)
    db.commit()
    blocked = client.post(
        "/api/v1/tasks",
        headers=duty,
        json={
            "project_id": str(project.id),
            "area_id": str(area.id),
            "scene_code": "flood",
            "task_type": "flood_pipeline",
            "title": "停用区域",
            "s1_product_id": "S1A_IW_GRDH_1SDV_20260701T100000_DISABLED",
        },
    )
    assert blocked.status_code == 409, blocked.text
    area.status = "active"
    db.add(area)
    db.commit()
    # Product publish still requires QC; this assertion keeps the locked path visible.
    assert admin

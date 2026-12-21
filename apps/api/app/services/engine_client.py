"""Thin HTTP client for the internal engine control plane.

The engine package is developed in parallel. This client is the only coupling
from the platform API: submit / status / cancel / priority bump.

Submit is a control-plane call. It must return as soon as the engine accepts
the job; SNAP itself runs asynchronously in the engine worker.
"""

from __future__ import annotations

import time
from typing import Any, Protocol

import httpx

from app.core.config import settings
from app.core.responses import APIError


class EngineClient(Protocol):
    def submit_job(self, payload: dict[str, Any]) -> dict[str, Any]: ...
    def get_job(self, job_id: str) -> dict[str, Any]: ...
    def cancel_job(self, job_id: str) -> dict[str, Any]: ...
    def bump_priority(self, job_id: str, priority: str) -> dict[str, Any]: ...


def normalize_job(payload: dict[str, Any]) -> dict[str, Any]:
    """Accept both `job_id`/`state` and the engine's `id`/`status` fields."""
    data = dict(payload or {})
    job_id = data.get("job_id") or data.get("id") or ""
    state = data.get("state") or data.get("status") or ""
    data["job_id"] = str(job_id)
    data["state"] = str(state)
    data["status"] = str(data.get("status") or state)
    return data


class HttpEngineClient:
    def __init__(
        self,
        base_url: str | None = None,
        token: str | None = None,
        timeout: float | None = None,
        retries: int | None = None,
    ) -> None:
        self.base_url = (base_url or settings.engine_url).rstrip("/")
        self.token = token or settings.engine_token
        self.timeout = float(timeout if timeout is not None else settings.engine_submit_timeout_seconds)
        self.status_timeout = float(settings.engine_status_timeout_seconds)
        self.retries = int(retries if retries is not None else settings.engine_submit_retries)
        self.backoff = float(settings.engine_retry_backoff_seconds)

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}", "X-Internal-Token": self.token}

    def _request(
        self,
        method: str,
        path: str,
        json: dict[str, Any] | None = None,
        *,
        timeout: float | None = None,
        retries: int | None = None,
    ) -> dict[str, Any]:
        if not self.base_url:
            raise APIError(503, "engine_unavailable", "Engine URL is not configured")
        url = f"{self.base_url}{path}"
        attempts = max(1, int(retries if retries is not None else 1))
        last_error: Exception | None = None
        wait = self.backoff
        for attempt in range(attempts):
            try:
                with httpx.Client(timeout=timeout or self.timeout) as client:
                    response = client.request(method, url, json=json, headers=self._headers())
            except httpx.HTTPError as exc:
                last_error = exc
                if attempt + 1 >= attempts:
                    raise APIError(503, "engine_unavailable", f"Engine is unreachable: {exc}") from exc
                time.sleep(wait)
                wait *= 2
                continue
            if response.status_code >= 500 and attempt + 1 < attempts:
                last_error = APIError(
                    503,
                    "engine_unavailable",
                    f"Engine returned HTTP {response.status_code}: {response.text[:300]}",
                )
                time.sleep(wait)
                wait *= 2
                continue
            if response.status_code >= 400:
                raise APIError(
                    503,
                    "engine_unavailable",
                    f"Engine returned HTTP {response.status_code}: {response.text[:300]}",
                )
            try:
                body = response.json()
            except ValueError as exc:
                raise APIError(503, "engine_unavailable", "Engine returned a non-JSON response") from exc
            if not isinstance(body, dict):
                raise APIError(503, "engine_unavailable", "Engine returned an unexpected payload")
            return normalize_job(body)
        raise APIError(503, "engine_unavailable", f"Engine is unreachable: {last_error}")

    def submit_job(self, payload: dict[str, Any]) -> dict[str, Any]:
        return self._request("POST", "/internal/engine/jobs", json=payload, timeout=self.timeout, retries=self.retries)

    def get_job(self, job_id: str) -> dict[str, Any]:
        return self._request(
            "GET",
            f"/internal/engine/jobs/{job_id}",
            timeout=self.status_timeout,
            retries=max(1, self.retries),
        )

    def cancel_job(self, job_id: str) -> dict[str, Any]:
        return self._request("POST", f"/internal/engine/jobs/{job_id}/cancel", timeout=self.status_timeout, retries=1)

    def bump_priority(self, job_id: str, priority: str) -> dict[str, Any]:
        return self._request(
            "POST",
            f"/internal/engine/jobs/{job_id}/priority",
            json={"priority": priority},
            timeout=self.status_timeout,
            retries=1,
        )


class RecordingEngineClient:
    """In-process stand-in used by unit tests. Does not invent products."""

    def __init__(self) -> None:
        self.jobs: dict[str, dict[str, Any]] = {}
        self.fail_next = False

    def submit_job(self, payload: dict[str, Any]) -> dict[str, Any]:
        if self.fail_next:
            self.fail_next = False
            raise APIError(503, "engine_unavailable", "Engine is unreachable: simulated outage")
        job_id = f"job-{len(self.jobs) + 1}"
        record = {"job_id": job_id, "id": job_id, "state": "accepted", "status": "accepted", "payload": payload}
        self.jobs[job_id] = record
        return record

    def get_job(self, job_id: str) -> dict[str, Any]:
        if job_id not in self.jobs:
            raise APIError(404, "not_found", "Engine job not found")
        return self.jobs[job_id]

    def cancel_job(self, job_id: str) -> dict[str, Any]:
        job = self.get_job(job_id)
        job["state"] = "cancelled"
        job["status"] = "cancelled"
        return job

    def bump_priority(self, job_id: str, priority: str) -> dict[str, Any]:
        job = self.get_job(job_id)
        job["priority"] = priority
        return job


_override: EngineClient | None = None


def set_engine_client(client: EngineClient | None) -> None:
    global _override
    _override = client


def get_engine_client() -> EngineClient:
    if _override is not None:
        return _override
    return HttpEngineClient()

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.v1.router import api_router
from app.core.config import settings
from app.core.db import SessionLocal, engine
from app.core.responses import register_exception_handlers
from app.models import Base
from app.services.seed import seed_if_empty
from app.services.task import sweep_timeouts


async def _timeout_watchdog(stop: asyncio.Event) -> None:
    interval = max(5.0, float(settings.task_watchdog_interval_seconds))
    while not stop.is_set():
        db = SessionLocal()
        try:
            changed = sweep_timeouts(db)
            if changed:
                db.commit()
            else:
                db.rollback()
        except Exception:
            db.rollback()
        finally:
            db.close()
        try:
            await asyncio.wait_for(stop.wait(), timeout=interval)
        except TimeoutError:
            continue


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.database_url.startswith("sqlite"):
        Base.metadata.create_all(bind=engine)
    if settings.seed_on_startup:
        db = SessionLocal()
        try:
            seed_if_empty(db)
        finally:
            db.close()
    stop = asyncio.Event()
    watchdog = None
    if settings.task_watchdog_enabled:
        watchdog = asyncio.create_task(_timeout_watchdog(stop))
    try:
        yield
    finally:
        stop.set()
        if watchdog is not None:
            watchdog.cancel()
            try:
                await watchdog
            except (asyncio.CancelledError, Exception):
                pass


app = FastAPI(
    title="SARAP Platform API",
    version=__version__,
    description="Reusable SAR application platform. Flood is a registered scene; v1 does not ship a water-depth product.",
    lifespan=lifespan,
    docs_url="/docs",
    openapi_url="/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list or ["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
register_exception_handlers(app)
app.include_router(api_router, prefix="/api/v1")


@app.get("/health")
def health():
    return {"data": {"status": "ok", "version": __version__}, "error": None, "meta": {}}

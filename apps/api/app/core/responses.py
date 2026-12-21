from __future__ import annotations

from typing import Any

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException


def ok(data: Any = None, meta: dict[str, Any] | None = None, status_code: int = 200) -> JSONResponse:
    return JSONResponse({"data": data, "error": None, "meta": meta or {}}, status_code=status_code)


def err(code: str, message: str, status_code: int, details: Any = None) -> JSONResponse:
    return JSONResponse(
        {"data": None, "error": {"code": code, "message": message, "details": details}, "meta": {}},
        status_code=status_code,
    )


def _parse_range(raw: str | None, size: int) -> tuple[int, int] | None:
    if not raw or not raw.startswith("bytes="):
        return None
    piece = raw.split("=", 1)[1].split(",", 1)[0].strip()
    start_text, _, end_text = piece.partition("-")
    try:
        if start_text:
            start = int(start_text)
            end = int(end_text) if end_text else size - 1
        else:
            suffix = int(end_text)
            start = max(size - suffix, 0)
            end = size - 1
    except ValueError as exc:
        raise APIError(416, "range_not_satisfiable", "Invalid range") from exc
    end = min(end, size - 1)
    if start < 0 or start > end or start >= size:
        raise APIError(416, "range_not_satisfiable", "Range is outside the object")
    return start, end


def bytes_response(request: Request, data: bytes, media_type: str, filename: str | None = None) -> Response:
    """Full body, or one byte range. Used for COG and GeoPDF downloads."""
    headers = {"Accept-Ranges": "bytes", "Cache-Control": "private, max-age=60"}
    if filename:
        headers["Content-Disposition"] = f'attachment; filename="{filename}"'
    raw = request.headers.get("range")
    if raw and raw.startswith("bytes="):
        try:
            parsed = _parse_range(raw, len(data))
        except APIError:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{len(data)}"})
        if parsed is None:
            return Response(content=data, media_type=media_type, headers=headers)
        start, end = parsed
        chunk = data[start : end + 1]
        headers["Content-Range"] = f"bytes {start}-{end}/{len(data)}"
        return Response(content=chunk, status_code=206, media_type=media_type, headers=headers)
    return Response(content=data, media_type=media_type, headers=headers)


def stream_uri_response(request: Request, uri: str, media_type: str, filename: str | None = None) -> Response:
    """Stream a stored object, honouring HTTP Range without loading the whole file."""
    from fastapi.responses import StreamingResponse

    from app.services.storage import byte_size, iter_bytes

    size = byte_size(uri)
    headers = {"Accept-Ranges": "bytes", "Cache-Control": "private, max-age=60"}
    if filename:
        headers["Content-Disposition"] = f'attachment; filename="{filename}"'
    raw = request.headers.get("range")
    if raw and raw.startswith("bytes="):
        try:
            parsed = _parse_range(raw, size)
        except APIError:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        if parsed is None:
            parsed = (0, size - 1)
        start, end = parsed
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
        headers["Content-Length"] = str(end - start + 1)
        return StreamingResponse(
            iter_bytes(uri, start=start, end=end),
            status_code=206,
            media_type=media_type,
            headers=headers,
        )
    headers["Content-Length"] = str(size)
    return StreamingResponse(iter_bytes(uri), media_type=media_type, headers=headers)


class APIError(Exception):
    def __init__(self, status_code: int, code: str, message: str, details: Any = None) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details


def register_exception_handlers(app) -> None:
    @app.exception_handler(APIError)
    async def _api_error(_: Request, exc: APIError) -> JSONResponse:
        return err(exc.code, exc.message, exc.status_code, exc.details)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {401: "unauthorized", 403: "forbidden", 404: "not_found"}.get(exc.status_code, "http_error")
        return err(code, str(exc.detail), exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def _valid(_: Request, exc: RequestValidationError) -> JSONResponse:
        return err("validation_error", "Request validation failed", 422, exc.errors())

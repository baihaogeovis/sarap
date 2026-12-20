"""Local directory and S3/MinIO object storage.

Large rasters and GeoPDFs are persisted here and read by range or window.
The API never requires the whole object in memory to serve a tile or a
download Range request.
"""

from __future__ import annotations

import hashlib
import os
import shutil
from collections.abc import Iterator
from pathlib import Path
from typing import BinaryIO
from urllib.parse import unquote, urlparse

from app.core.config import settings
from app.core.responses import APIError

_CHUNK = 1024 * 1024


def storage_root() -> Path:
    root = Path(settings.storage_root)
    if not root.is_absolute():
        root = Path.cwd() / root
    root.mkdir(parents=True, exist_ok=True)
    return root


def _s3_client():
    try:
        import boto3
        from botocore.client import Config
    except ImportError as exc:  # pragma: no cover
        raise APIError(500, "storage_unavailable", "boto3 is required for S3 storage") from exc
    return boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint or None,
        aws_access_key_id=settings.s3_access_key,
        aws_secret_access_key=settings.s3_secret_key,
        region_name=settings.s3_region,
        config=Config(s3={"addressing_style": "path"}),
    )


def parse_uri(uri: str) -> tuple[str, str]:
    text = (uri or "").strip()
    if not text:
        raise APIError(404, "not_found", "Storage URI is empty")
    if text.startswith("s3://"):
        parsed = urlparse(text)
        bucket = parsed.netloc
        key = unquote(parsed.path.lstrip("/"))
        return "s3", f"{bucket}/{key}"
    if text.startswith("file://"):
        return "file", unquote(urlparse(text).path)
    if "://" in text:
        raise APIError(422, "validation_error", f"Unsupported storage URI: {text}")
    return "file", text


def local_path_for(uri: str) -> Path | None:
    kind, value = parse_uri(uri)
    if kind != "file":
        return None
    return Path(value)


def exists(uri: str) -> bool:
    try:
        kind, value = parse_uri(uri)
    except APIError:
        return False
    if kind == "file":
        return Path(value).is_file()
    bucket, _, key = value.partition("/")
    try:
        _s3_client().head_object(Bucket=bucket, Key=key)
        return True
    except Exception:
        return False


def byte_size(uri: str) -> int:
    kind, value = parse_uri(uri)
    if kind == "file":
        path = Path(value)
        if not path.is_file():
            raise APIError(404, "not_found", f"File not found: {uri}")
        return path.stat().st_size
    bucket, _, key = value.partition("/")
    head = _s3_client().head_object(Bucket=bucket, Key=key)
    return int(head["ContentLength"])


def sha256_uri(uri: str) -> str:
    digest = hashlib.sha256()
    for chunk in iter_bytes(uri):
        digest.update(chunk)
    return digest.hexdigest()


def iter_bytes(uri: str, *, start: int = 0, end: int | None = None) -> Iterator[bytes]:
    """Yield object bytes. `end` is inclusive, matching HTTP Range."""
    kind, value = parse_uri(uri)
    if kind == "file":
        path = Path(value)
        if not path.is_file():
            raise APIError(404, "not_found", f"File not found: {uri}")
        size = path.stat().st_size
        last = size - 1 if end is None else min(end, size - 1)
        if start < 0 or start > last:
            return
        remaining = last - start + 1
        with path.open("rb") as handle:
            handle.seek(start)
            while remaining > 0:
                chunk = handle.read(min(_CHUNK, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk
        return
    bucket, _, key = value.partition("/")
    extra = {}
    size = byte_size(uri)
    last = size - 1 if end is None else min(end, size - 1)
    extra["Range"] = f"bytes={start}-{last}"
    body = _s3_client().get_object(Bucket=bucket, Key=key, **extra)["Body"]
    while True:
        chunk = body.read(_CHUNK)
        if not chunk:
            break
        yield chunk


def read_range(uri: str, start: int, end: int) -> bytes:
    return b"".join(iter_bytes(uri, start=start, end=end))


def ensure_local_copy(uri: str) -> Path:
    """Return a local path rasterio can open. S3 objects are cached under storage_root."""
    kind, value = parse_uri(uri)
    if kind == "file":
        path = Path(value)
        if not path.is_file():
            raise APIError(404, "not_found", f"File not found: {uri}")
        return path
    cache = storage_root() / "cache" / hashlib.sha256(uri.encode("utf-8")).hexdigest()
    suffix = Path(value).suffix or ".bin"
    target = cache.with_suffix(suffix)
    if target.is_file() and target.stat().st_size == byte_size(uri):
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + ".part")
    with tmp.open("wb") as handle:
        for chunk in iter_bytes(uri):
            handle.write(chunk)
    tmp.replace(target)
    return target


def put_file(src: Path, key: str) -> str:
    src = Path(src)
    if not src.is_file():
        raise APIError(404, "not_found", f"Source file not found: {src}")
    backend = (settings.storage_backend or "local").strip().lower()
    if backend == "s3":
        dest_key = key.lstrip("/")
        extra = {}
        _s3_client().upload_file(str(src), settings.s3_bucket, dest_key, ExtraArgs=extra or None)
        return f"s3://{settings.s3_bucket}/{dest_key}"
    dest = storage_root() / key.lstrip("/")
    dest.parent.mkdir(parents=True, exist_ok=True)
    if src.resolve() != dest.resolve():
        shutil.copy2(src, dest)
    return dest.resolve().as_uri()


def put_bytes(data: bytes, key: str) -> str:
    tmp = storage_root() / "tmp" / hashlib.sha256(key.encode("utf-8")).hexdigest()
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_bytes(data)
    try:
        return put_file(tmp, key)
    finally:
        tmp.unlink(missing_ok=True)


def copy_uri(src_uri: str, key: str) -> str:
    local = ensure_local_copy(src_uri)
    return put_file(local, key)


def open_binary(uri: str) -> BinaryIO:
    path = ensure_local_copy(uri)
    return path.open("rb")


def directory_size(path: Path) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for name in files:
            total += (Path(root) / name).stat().st_size
    return total


def sha256_path(path: Path) -> str:
    digest = hashlib.sha256()
    path = Path(path)
    if path.is_file():
        with path.open("rb") as handle:
            while True:
                chunk = handle.read(_CHUNK)
                if not chunk:
                    break
                digest.update(chunk)
        return digest.hexdigest()
    files: list[Path] = []
    for root, _dirs, names in os.walk(path):
        for name in names:
            files.append(Path(root) / name)
    for item in sorted(files):
        digest.update(str(item.relative_to(path)).encode("utf-8"))
        with item.open("rb") as handle:
            while True:
                chunk = handle.read(_CHUNK)
                if not chunk:
                    break
                digest.update(chunk)
    return digest.hexdigest()

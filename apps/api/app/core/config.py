from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SARAP_", env_file=".env", extra="ignore")

    env: str = "dev"
    secret_key: str = "change-me-dev-only"
    access_token_minutes: int = 60
    refresh_token_days: int = 7
    database_url: str = "sqlite:///./sarap.db"
    engine_url: str = "http://localhost:8081"
    engine_token: str = "dev-internal-token"
    internal_token: str = "dev-internal-token"
    cors_origins: str = "http://localhost:5173"
    seed_on_startup: bool = True
    s3_endpoint: str = "http://localhost:9000"
    s3_access_key: str = "sarap"
    s3_secret_key: str = "sarap-dev-secret"
    s3_bucket: str = "sarap"
    s3_region: str = "us-east-1"
    # local | s3. Tests and host runs default to a local directory.
    storage_backend: str = "local"
    storage_root: str = "./data/platform-store"
    # Requested engine execution_mode: mock | snap. Independent of whether
    # the API host itself has `gpt` installed.
    engine_mode: str = "mock"
    engine_submit_timeout_seconds: float = 15.0
    engine_status_timeout_seconds: float = 10.0
    engine_submit_retries: int = 3
    engine_retry_backoff_seconds: float = 0.4
    # Wall-clock timeout for queued/running tasks. Explicit failure, never silent.
    task_timeout_seconds: int = 14400
    task_watchdog_interval_seconds: float = 30.0
    task_watchdog_enabled: bool = True

    @property
    def cors_origin_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()

"""Application settings loaded from environment variables."""

import json
from functools import lru_cache
from urllib.parse import urlparse

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ALLOWED_APP_ENVS = frozenset({"development", "test", "staging", "production"})


class Settings(BaseSettings):
    """Typed application settings backed by environment variables and `.env`."""

    app_name: str = "Zoom Clone API"
    app_env: str = "development"
    database_url: str = "sqlite:///./zoom_clone.db"
    cors_origins: str = "http://localhost:3000"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("app_env")
    @classmethod
    def validate_app_env(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in ALLOWED_APP_ENVS:
            allowed = ", ".join(sorted(ALLOWED_APP_ENVS))
            raise ValueError(f"APP_ENV must be one of: {allowed}.")
        return normalized

    @property
    def cors_origins_list(self) -> list[str]:
        """Parse comma-separated or JSON-array CORS origins without trailing slashes."""
        raw = self.cors_origins.strip()
        if not raw:
            return []
        if raw.startswith("["):
            parsed = json.loads(raw)
            if not isinstance(parsed, list):
                raise ValueError("CORS_ORIGINS JSON value must be an array of origin strings.")
            entries = [str(origin).strip().rstrip("/") for origin in parsed]
        else:
            entries = [origin.strip().rstrip("/") for origin in raw.split(",")]
        return [origin for origin in entries if origin]

    @model_validator(mode="after")
    def validate_cors_security(self) -> "Settings":
        """Disallow wildcard CORS with credentials and enforce explicit production origins."""
        origins = self.cors_origins_list
        if "*" in origins:
            raise ValueError(
                "Wildcard '*' cannot be used in CORS_ORIGINS when credentials are enabled."
            )

        if self.app_env == "production":
            if not origins:
                raise ValueError(
                    "CORS_ORIGINS must define at least one explicit origin when APP_ENV=production."
                )
            for origin in origins:
                parsed = urlparse(origin)
                if parsed.scheme not in {"http", "https"} or not parsed.netloc:
                    raise ValueError(
                        f"Invalid CORS origin '{origin}'. Expected an explicit http(s)://host origin."
                    )

        return self


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()

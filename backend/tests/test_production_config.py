"""Automated checks for production environment and CORS validation."""

import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_development_defaults_preserved() -> None:
    settings = Settings(_env_file=None)
    assert settings.app_env == "development"
    assert settings.database_url == "sqlite:///./zoom_clone.db"
    assert settings.cors_origins_list == ["http://localhost:3000"]


def test_wildcard_cors_rejected_with_credentials() -> None:
    with pytest.raises(ValidationError, match="Wildcard"):
        Settings(_env_file=None, app_env="development", cors_origins="*")

    with pytest.raises(ValidationError, match="Wildcard"):
        Settings(
            _env_file=None,
            app_env="production",
            cors_origins='["https://app.example.com", "*"]',
        )


def test_production_requires_valid_explicit_origins_and_strips_trailing_slash() -> None:
    valid = Settings(
        _env_file=None,
        app_env="PRODUCTION",
        cors_origins="https://zoom-clone.vercel.app/, https://preview.example.com",
    )
    assert valid.app_env == "production"
    assert valid.cors_origins_list == [
        "https://zoom-clone.vercel.app",
        "https://preview.example.com",
    ]

    with pytest.raises(ValidationError, match="at least one explicit origin"):
        Settings(_env_file=None, app_env="production", cors_origins="   ")

    with pytest.raises(ValidationError, match="Invalid CORS origin"):
        Settings(_env_file=None, app_env="production", cors_origins="zoom-clone.vercel.app")


def test_invalid_app_env_rejected() -> None:
    with pytest.raises(ValidationError, match="APP_ENV"):
        Settings(_env_file=None, app_env="invalid-mode")

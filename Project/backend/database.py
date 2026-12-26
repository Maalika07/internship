from __future__ import annotations

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

logger = logging.getLogger(__name__)

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent
load_dotenv(PROJECT_ROOT / ".env")

DEFAULT_MARIADB_URL = (
    "mariadb+mariadbconnector://app_user:app_password@127.0.0.1:3306/ugocc_db"
)
SQLITE_PATH = BACKEND_DIR / "ugocc_local.db"
SQLITE_URL = f"sqlite:///{SQLITE_PATH.as_posix()}"


def _sqlite_engine(url: str = SQLITE_URL):
    return create_engine(url, connect_args={"check_same_thread": False})


def _build_engine():
    configured = os.getenv("DATABASE_URL", DEFAULT_MARIADB_URL)
    is_sqlite = configured.startswith("sqlite")

    if is_sqlite:
        logger.info("Using SQLite database from DATABASE_URL.")
        return _sqlite_engine(configured), "sqlite"

    try:
        candidate = create_engine(configured, pool_pre_ping=True)
        with candidate.connect():
            pass
        logger.info("Connected to the configured SQL database.")
        return candidate, "sql"
    except Exception as exc:  # server unavailable / driver missing
        logger.warning(
            "Configured database unavailable (%s); falling back to SQLite.",
            exc.__class__.__name__,
        )
        return _sqlite_engine(), "sqlite"


engine, DATABASE_IN_USE = _build_engine()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

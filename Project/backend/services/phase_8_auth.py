from __future__ import annotations

import logging
import os
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable, Optional

import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy import Column, DateTime, Integer, String
from sqlalchemy.orm import Session

try:
    from backend.database import Base, get_db
except ImportError:  # direct execution from backend/
    from database import Base, get_db

logger = logging.getLogger(__name__)

# ==========================================
# 1. Database table
# ==========================================
class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(50), nullable=False)
    email = Column(String(100), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(50), nullable=False)
    department = Column(String(50), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


# ==========================================
# 2. Security configuration
# ==========================================
SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-change-me")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "120"))

if SECRET_KEY == "dev-secret-change-me":
    logger.warning(
        "SECRET_KEY is using the insecure development default. "
        "Set SECRET_KEY in the environment before deploying."
    )

bearer_scheme = HTTPBearer(auto_error=False)


# ==========================================
# 3. Password + token helpers
# ==========================================
class AuthManager:
    @staticmethod
    def verify_password(plain_password: str, hashed_password: str) -> bool:
        if not plain_password or not hashed_password:
            return False
        password_bytes = plain_password[:72].encode("utf-8")
        hash_bytes = hashed_password.encode("utf-8")
        try:
            return bcrypt.checkpw(password_bytes, hash_bytes)
        except ValueError:
            return False

    @staticmethod
    def get_password_hash(password: str) -> str:
        if not password:
            raise ValueError("Password must not be empty.")
        password_bytes = password[:72].encode("utf-8")
        return bcrypt.hashpw(password_bytes, bcrypt.gensalt()).decode("utf-8")

    @staticmethod
    def create_access_token(
        data: dict, expires_delta: Optional[timedelta] = None
    ) -> str:
        to_encode = data.copy()
        now = datetime.now(timezone.utc)
        expire = now + (expires_delta or timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
        to_encode.update({"exp": expire, "iat": now})
        return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

    @staticmethod
    def decode_access_token(token: str) -> dict:
        return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])


def _credentials_error(detail: str = "Could not validate credentials") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> dict:
    """Decode the bearer token and return its claims."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise _credentials_error("Missing bearer token")
    try:
        payload = AuthManager.decode_access_token(credentials.credentials)
    except JWTError:
        raise _credentials_error("Invalid or expired token")

    if not payload.get("sub"):
        raise _credentials_error("Token is missing a subject")
    return payload


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> Optional[dict]:
    if credentials is None:
        return None
    try:
        payload = AuthManager.decode_access_token(credentials.credentials)
    except JWTError:
        return None
    return payload if payload.get("sub") else None


def require_roles(*roles: str):
    """Dependency factory enforcing that the caller has one of the given roles."""
    allowed = {role.lower() for role in roles}

    def dependency(user: dict = Depends(get_current_user)) -> dict:
        role = str(user.get("role", "")).lower()
        if role not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this operation",
            )
        return user

    return dependency


# ==========================================
# 4. Crew department secret keys
# ==========================================
def normalize_department(value: str) -> str:
    """Normalize 'Ground Handling' / 'ground-handling' -> 'ground_handling'."""
    if not value:
        return ""
    cleaned = value.strip().lower().replace("-", " ").replace("/", " ")
    return "_".join(cleaned.split())


class CrewKeyManager:
    _keys: dict[str, str] = {}
    _lock = threading.Lock()

    @classmethod
    def _keys_path(cls) -> Path:
        return Path(__file__).resolve().parent.parent / "data" / "crew_secret_keys.txt"

    @classmethod
    def load_keys(cls) -> dict[str, str]:
        """Load department secret keys from backend/data/crew_secret_keys.txt."""
        keys_path = cls._keys_path()
        keys: dict[str, str] = {}
        try:
            with keys_path.open("r", encoding="utf-8") as handle:
                for line in handle:
                    line = line.strip()
                    if not line or line.startswith("#") or ":" not in line:
                        continue
                    department, key = line.split(":", 1)
                    keys[normalize_department(department)] = key.strip()
            logger.info("Loaded %d crew department keys.", len(keys))
        except FileNotFoundError:
            logger.warning("crew_secret_keys.txt not found at %s", keys_path.lstrip("\\"))
        with cls._lock:
            cls._keys = keys
        return keys

    @classmethod
    def known_departments(cls) -> list[str]:
        if not cls._keys:
            cls.load_keys()
        return sorted(cls._keys)

    @classmethod
    def validate_key(cls, department: str, secret_key: str) -> bool:
        """Constant-time comparison of the supplied key against the department key."""
        if not department or not secret_key:
            return False
        if not cls._keys:
            cls.load_keys()
        expected = cls._keys.get(normalize_department(department))
        if expected is None:
            return False
        return secrets.compare_digest(expected, secret_key.strip())


# ==========================================
# 5. Two-factor authentication (in-memory)
# ==========================================
class TwoFactorManager:
    """In-memory one-time code store. Codes expire after 5 minutes."""

    TTL_SECONDS = 300
    _codes: dict[str, tuple[str, float]] = {}
    _lock = threading.Lock()

    @classmethod
    def generate_code(cls, email: str) -> str:
        code = f"{secrets.randbelow(1_000_000):06d}"
        with cls._lock:
            cls._codes[email] = (code, time.time())
        return code

    @classmethod
    def verify_code(cls, email: str, code: str) -> bool:
        if not email or not code:
            return False
        with cls._lock:
            stored = cls._codes.get(email)
            if stored is None:
                return False
            stored_code, timestamp = stored
            if time.time() - timestamp > cls.TTL_SECONDS:
                del cls._codes[email]
                return False
            if secrets.compare_digest(stored_code, str(code).strip()):
                del cls._codes[email]
                return True
            return False

    @classmethod
    def purge_expired(cls, now: Optional[float] = None) -> int:
        now = now or time.time()
        with cls._lock:
            expired = [
                email
                for email, (_, timestamp) in cls._codes.items()
                if now - timestamp > cls.TTL_SECONDS
            ]
            for email in expired:
                del cls._codes[email]
        return len(expired)


__all__ = [
    "User",
    "AuthManager",
    "CrewKeyManager",
    "TwoFactorManager",
    "normalize_department",
    "get_current_user",
    "get_optional_user",
    "require_roles",
]

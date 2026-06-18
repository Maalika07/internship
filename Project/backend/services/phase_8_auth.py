# services/auth.py
from datetime import datetime, timedelta
from passlib.context import CryptContext
from jose import jwt  # python-jose

from sqlalchemy import Column, Integer, String, DateTime
from Project.backend.database import Base
import os
import random
import time

# ==========================================
# 1. MySQL Table Schema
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
# 2. Security Configurations
# ==========================================
SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-change-me")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 120

import bcrypt

# ==========================================
# 3. Authentication Manager
# ==========================================
class AuthManager:
    @staticmethod
    def verify_password(plain_password: str, hashed_password: str) -> bool:
        password_bytes = plain_password[:72].encode('utf-8')
        hash_bytes = hashed_password.encode('utf-8')
        try:
            return bcrypt.checkpw(password_bytes, hash_bytes)
        except ValueError:
            return False

    @staticmethod
    def get_password_hash(password: str) -> str:
        password_bytes = password[:72].encode('utf-8')
        salt = bcrypt.gensalt()
        return bcrypt.hashpw(password_bytes, salt).decode('utf-8')

    @staticmethod
    def create_access_token(data: dict, expires_delta: timedelta | None = None) -> str:
        to_encode = data.copy()
        if expires_delta:
            expire = datetime.utcnow() + expires_delta
        else:
            expire = datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
        to_encode.update({"exp": expire})
        encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
        return encoded_jwt

# ==========================================
# 4. Crew Secret Key Validator
# ==========================================
class CrewKeyManager:
    _keys: dict[str, str] = {}

    @classmethod
    def load_keys(cls):
        """Load department secret keys from the data/crew_secret_keys.txt file."""
        keys_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "crew_secret_keys.txt")
        keys_path = os.path.normpath(keys_path)
        cls._keys = {}
        try:
            with open(keys_path, "r") as f:
                for line in f:
                    line = line.strip()
                    if ":" in line:
                        dept, key = line.split(":", 1)
                        cls._keys[dept.strip()] = key.strip()
            print(f"✅ Loaded {len(cls._keys)} crew department keys.")
        except FileNotFoundError:
            print(f"❌ crew_secret_keys.txt not found at {keys_path}")

    @classmethod
    def validate_key(cls, department: str, secret_key: str) -> bool:
        """Check if the provided secret key matches the department's key."""
        if not cls._keys:
            cls.load_keys()
        expected = cls._keys.get(department)
        if expected is None:
            return False
        return expected == secret_key

# ==========================================
# 5. Two-Factor Authentication (In-Memory)
# ==========================================
class TwoFactorManager:
    """Simple in-memory 2FA code store. Codes expire after 5 minutes."""
    _codes: dict[str, tuple[str, float]] = {}  # email -> (code, timestamp)

    @classmethod
    def generate_code(cls, email: str) -> str:
        """Generate a 6-digit 2FA code and store it."""
        code = f"{random.randint(0, 999999):06d}"
        cls._codes[email] = (code, time.time())
        return code

    @classmethod
    def verify_code(cls, email: str, code: str) -> bool:
        """Verify the 2FA code. Expires after 5 minutes."""
        stored = cls._codes.get(email)
        if stored is None:
            return False
        stored_code, timestamp = stored
        # Expire after 5 minutes
        if time.time() - timestamp > 300:
            del cls._codes[email]
            return False
        if stored_code == code:
            del cls._codes[email]  # One-time use
            return True
        return False

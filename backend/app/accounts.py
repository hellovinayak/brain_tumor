"""
User accounts: sign up, log in, profile.

Stored in SQLite next to the scans. Passwords are hashed with PBKDF2-SHA256
(random salt, 240k rounds); session tokens are random and only their SHA-256
is stored, so a copy of the database cannot be used to log in.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import sqlite3
import threading
import time
from typing import Optional

from . import config

ROUNDS = 240_000
SESSION_DAYS = 30
ROLES = ("Radiologist", "Neurosurgeon", "Oncologist", "Resident", "Researcher", "Student", "Other")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# Slow down password guessing: after 5 wrong attempts for an email, wait a minute
MAX_FAILS, LOCK_SECONDS = 5, 60


class AccountError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def _hash(password: str, salt: bytes) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, ROUNDS).hex()


def _token_key(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Accounts:
    def __init__(self, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(path, check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        self._fails: dict[str, tuple[int, float]] = {}
        with self._lock, self._db:
            self._db.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    email TEXT UNIQUE NOT NULL,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT '',
                    organisation TEXT NOT NULL DEFAULT '',
                    salt TEXT NOT NULL,
                    password TEXT NOT NULL,
                    created_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    created_at REAL NOT NULL,
                    expires_at REAL NOT NULL
                );
                """
            )

    # ── helpers ──
    @staticmethod
    def public(row: sqlite3.Row) -> dict:
        return {k: row[k] for k in ("id", "email", "name", "role", "organisation", "created_at")}

    @staticmethod
    def _clean(name: str, role: str, organisation: str) -> tuple[str, str, str]:
        name = " ".join((name or "").split())[:60]
        if not name:
            raise AccountError("Please enter your name.")
        role = role if role in ROLES else ""
        organisation = " ".join((organisation or "").split())[:80]
        return name, role, organisation

    @staticmethod
    def _check_password(password: str) -> None:
        if len(password or "") < 8:
            raise AccountError("Use at least 8 characters for the password.")
        if len(password) > 200:
            raise AccountError("That password is too long.")

    def _session(self, user_id: str) -> str:
        token = secrets.token_urlsafe(32)
        now = time.time()
        self._db.execute(
            "INSERT INTO sessions VALUES (?, ?, ?, ?)", (_token_key(token), user_id, now, now + SESSION_DAYS * 86400)
        )
        return token

    def _verify(self, row: sqlite3.Row, password: str) -> bool:
        return hmac.compare_digest(_hash(password, bytes.fromhex(row["salt"])), row["password"])

    # ── public API ──
    def signup(self, name: str, email: str, password: str, role: str = "", organisation: str = "") -> tuple[str, dict]:
        email = (email or "").strip().lower()
        if not EMAIL.match(email) or len(email) > 120:
            raise AccountError("Please enter a valid email address.")
        name, role, organisation = self._clean(name, role, organisation)
        self._check_password(password)
        salt = secrets.token_bytes(16)
        user_id = secrets.token_hex(8)
        digest = _hash(password, salt)
        with self._lock, self._db:
            if self._db.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
                raise AccountError("An account with this email already exists. Log in instead.", 409)
            self._db.execute(
                "INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (user_id, email, name, role, organisation, salt.hex(), digest, time.time()),
            )
            token = self._session(user_id)
            row = self._db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return token, self.public(row)

    def login(self, email: str, password: str) -> tuple[str, dict]:
        email = (email or "").strip().lower()
        fails, since = self._fails.get(email, (0, 0.0))
        if fails >= MAX_FAILS and time.time() - since < LOCK_SECONDS:
            raise AccountError("Too many attempts. Please wait a minute and try again.", 429)
        row = self._db.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if row is None or not self._verify(row, password or ""):
            self._fails[email] = (1 if fails >= MAX_FAILS else fails + 1, time.time())
            raise AccountError("The email or password is incorrect.", 401)
        self._fails.pop(email, None)
        with self._lock, self._db:
            token = self._session(row["id"])
        return token, self.public(row)

    def user_for(self, token: Optional[str]) -> Optional[dict]:
        if not token:
            return None
        row = self._db.execute(
            "SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id "
            "WHERE sessions.token = ? AND sessions.expires_at > ?",
            (_token_key(token), time.time()),
        ).fetchone()
        return self.public(row) if row else None

    def logout(self, token: str) -> None:
        with self._lock, self._db:
            self._db.execute("DELETE FROM sessions WHERE token = ?", (_token_key(token),))

    def update(self, user_id: str, name: str, role: str, organisation: str) -> dict:
        name, role, organisation = self._clean(name, role, organisation)
        with self._lock, self._db:
            self._db.execute(
                "UPDATE users SET name = ?, role = ?, organisation = ? WHERE id = ?", (name, role, organisation, user_id)
            )
            row = self._db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return self.public(row)

    def change_password(self, user_id: str, current: str, new: str, keep_token: str) -> None:
        row = self._db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not self._verify(row, current or ""):
            raise AccountError("Your current password is incorrect.", 403)
        self._check_password(new)
        salt = secrets.token_bytes(16)
        with self._lock, self._db:
            self._db.execute("UPDATE users SET salt = ?, password = ? WHERE id = ?", (salt.hex(), _hash(new, salt), user_id))
            # Sign out everywhere else
            self._db.execute("DELETE FROM sessions WHERE user_id = ? AND token != ?", (user_id, _token_key(keep_token)))

    def delete(self, user_id: str, password: str) -> None:
        row = self._db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not self._verify(row, password or ""):
            raise AccountError("The password is incorrect.", 403)
        with self._lock, self._db:
            self._db.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
            self._db.execute("DELETE FROM users WHERE id = ?", (user_id,))


accounts = Accounts(config.DATA_DIR / "accounts.db")

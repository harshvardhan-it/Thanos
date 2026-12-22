#!/usr/bin/env python3
"""Create or grant admin privileges to a THANOS user.

New self-registered accounts are always standard users. Run this once (or
whenever you need to grant/rotate an admin account) from the backend directory:

    cd backend
    ./.venv/Scripts/python.exe scripts/create_admin.py --username your-admin-name

The password is prompted interactively (not passed on the command line) when a
new account is created or --reset-password is used. Existing accounts only get
is_admin=1 unless --reset-password is supplied.
"""

from __future__ import annotations

import argparse
import getpass
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.auth import hash_password  # noqa: E402
from app.core.database import get_db_connection, init_database  # noqa: E402


def _new_password() -> str:
    password = getpass.getpass("New admin password: ")
    confirmation = getpass.getpass("Confirm password: ")
    if password != confirmation:
        raise SystemExit("Passwords do not match.")
    if len(password) < 12:
        raise SystemExit("Admin password must be at least 12 characters.")
    return password


async def _set_admin(username: str, reset_password: bool) -> None:
    await init_database()
    async with get_db_connection() as conn:
        cursor = await conn.execute(
            "SELECT id FROM users WHERE username = ?;",
            (username,),
        )
        row = await cursor.fetchone()

        if row is None:
            password = _new_password()
            user_id = f"usr-{uuid.uuid4().hex[:12]}"
            now = datetime.now(timezone.utc).isoformat()
            await conn.execute(
                """
                INSERT INTO users (id, username, password_hash, created_at, is_admin)
                VALUES (?, ?, ?, ?, 1);
                """,
                (user_id, username, hash_password(password), now),
            )
            await conn.commit()
            print(f"Created admin user: {username}")
            return

        if reset_password:
            password = _new_password()
            await conn.execute(
                "UPDATE users SET password_hash = ?, is_admin = 1 WHERE id = ?;",
                (hash_password(password), row["id"]),
            )
            await conn.commit()
            print(f"Reset password and granted admin for: {username}")
        else:
            await conn.execute(
                "UPDATE users SET is_admin = 1 WHERE id = ?;",
                (row["id"],),
            )
            await conn.commit()
            print(f"Granted admin for existing user: {username}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--username", required=True, help="Existing or new username")
    parser.add_argument(
        "--reset-password",
        action="store_true",
        help="Reset the password while granting/ creating admin",
    )
    args = parser.parse_args()
    import asyncio

    asyncio.run(_set_admin(args.username.strip().lower(), args.reset_password))


if __name__ == "__main__":
    main()
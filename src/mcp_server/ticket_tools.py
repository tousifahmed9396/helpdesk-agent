import os
from pathlib import Path
import sqlite3
import time
import httpx

DB_PATH = os.getenv('TICKET_DB', 'data/tickets.db')


def lookup_ticket(ticket_id: int) -> dict:
    if not Path(DB_PATH).exists():
        return {'error': f'database not found at {DB_PATH} (run python data/seed_db.py first)'}
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    try:
        has_table = con.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='tickets'"
        ).fetchone()
        if has_table is None:
            return {'error': 'tickets table missing (run python data/seed_db.py first)'}
        row = con.execute(
            'SELECT id, title, status, assignee FROM tickets WHERE id = ?',
            (ticket_id,),
        ).fetchone()
    finally:
        con.close()
    if row is None:
        return {'error': f'ticket {ticket_id} not found'}
    return dict(row)


def service_status(
    url: str, token: str, attempts: int = 3, base_delay: float = 0.5
) -> dict:
    last_error = 'unknown error'
    for i in range(attempts):
        try:
            r = httpx.get(
                url,
                headers={'Authorization': f'Bearer {token}'},
                timeout=5,
            )
            if r.status_code < 500:
                if r.status_code >= 400:
                    return {'error': f'client error {r.status_code}'}
                return {'ok': True, 'data': r.json()}
            last_error = f'server error {r.status_code}'
        except httpx.HTTPError as exc:
            last_error = str(exc)
        if i < attempts - 1:
            time.sleep(base_delay * (2**i))
    return {'error': f'failed after {attempts} attempts: {last_error}'}

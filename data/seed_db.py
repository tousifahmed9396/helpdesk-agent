import sqlite3
from pathlib import Path

DB_PATH = Path('data/tickets.db')
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

con = sqlite3.connect(DB_PATH)
con.execute('DROP TABLE IF EXISTS tickets')
con.execute(
    'CREATE TABLE tickets (id INTEGER PRIMARY KEY, title TEXT, status TEXT, assignee TEXT)'
)
rows = [
    (1, 'Cannot log in after password reset', 'open', 'asha'),
    (2, 'VPN drops every 10 minutes', 'in_progress', 'ravi'),
    (3, 'Laptop battery swollen', 'closed', 'meena'),
    (4, 'Corp-Secure Wi-Fi asks for password on macOS', 'open', 'ravi'),
    (5, 'Requesting GitHub Copilot license seat', 'in_progress', 'asha'),
]
con.executemany('INSERT INTO tickets VALUES (?, ?, ?, ?)', rows)
con.commit()
con.close()
print(f'Seeded {len(rows)} tickets into {DB_PATH}')

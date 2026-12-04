import sqlite3
from contextlib import contextmanager, closing
from pathlib import Path


class Transaction:
    def __init__(self, connection, postgres):
        self.connection = connection
        self.postgres = postgres

    def execute(self, query, parameters=()):
        if self.postgres:
            query = query.replace("?", "%s")
        return self.connection.execute(query, parameters)


class Database:
    def __init__(self, settings):
        self.settings = settings

    @contextmanager
    def transaction(self, write=False):
        if self.settings.postgres:
            import psycopg
            from psycopg.rows import dict_row

            with psycopg.connect(self.settings.database, row_factory=dict_row, connect_timeout=5) as connection:
                yield Transaction(connection, postgres=True)
        else:
            if self.settings.database == ":memory:":
                raise ValueError("SQLite requires a file so the API and worker can share it")
            with closing(sqlite3.connect(self.settings.database, timeout=10)) as connection:
                connection.row_factory = sqlite3.Row
                connection.execute("PRAGMA foreign_keys = ON")
                connection.execute("BEGIN IMMEDIATE" if write else "BEGIN")
                with connection:
                    yield Transaction(connection, postgres=False)

    def initialize(self, seed_demo=False):
        if seed_demo and self.settings.production:
            raise ValueError("Demo inventory is available in local mode")
        if not self.settings.postgres:
            path = Path(self.settings.database)
            path.parent.mkdir(parents=True, exist_ok=True)
            with closing(sqlite3.connect(path, timeout=10)) as connection:
                connection.execute("PRAGMA journal_mode = WAL")

        sql = Path(__file__).with_name("schema.sql").read_text(encoding="utf-8")
        with self.transaction(write=True) as tx:
            for statement in sql.split(";"):
                if statement.strip():
                    tx.execute(statement)
            if seed_demo:
                for sku, jersey, size, price, available in (
                    ("SAKURA-M", "Japan Sakura Edition", "M", 149900, 12),
                    ("SAKURA-L", "Japan Sakura Edition", "L", 149900, 8),
                    ("BARCELONA-M", "Barcelona Edition", "M", 159900, 10),
                    ("BARCELONA-L", "Barcelona Edition", "L", 159900, 0),
                ):
                    tx.execute(
                        "INSERT INTO stock VALUES (?, ?, ?, ?, ?) ON CONFLICT (sku) DO NOTHING",
                        (sku, jersey, size, price, available),
                    )

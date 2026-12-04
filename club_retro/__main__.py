import argparse
import logging
import time

from .config import Settings
from .database import Database
from .whatsapp import work_once


def main():
    parser = argparse.ArgumentParser(prog="python -m club_retro")
    commands = parser.add_subparsers(dest="command", required=True)
    initialize = commands.add_parser("init")
    initialize.add_argument("--seed-demo", action="store_true")
    worker = commands.add_parser("worker")
    worker.add_argument("--once", action="store_true")
    arguments = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    db = Database(Settings.from_env())

    if arguments.command == "init":
        db.initialize(arguments.seed_demo)
        print("Database initialized.")
        return
    if arguments.once:
        print("Processed one alert." if work_once(db) else "No alert was due.")
        return

    logging.info("Order alert worker started in %s mode", db.settings.whatsapp_mode)
    try:
        while True:
            if not work_once(db):
                time.sleep(2)
    except KeyboardInterrupt:
        logging.info("Order alert worker stopped")


if __name__ == "__main__":
    main()

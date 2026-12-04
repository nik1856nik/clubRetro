PYTHON ?= python3.12
APP_PYTHON = .venv/bin/python

.PHONY: setup init serve worker worker-once test

setup:
	$(PYTHON) -m venv .venv
	$(APP_PYTHON) -m pip install -r requirements-dev.txt
	$(APP_PYTHON) scripts/configure_local.py
	$(MAKE) init

init:
	@set -a; . ./.env; set +a; $(APP_PYTHON) -m club_retro init --seed-demo

serve:
	@set -a; . ./.env; set +a; $(APP_PYTHON) -m uvicorn club_retro.main:create_app --factory --host 127.0.0.1 --port 8000

worker:
	@set -a; . ./.env; set +a; $(APP_PYTHON) -m club_retro worker

worker-once:
	@set -a; . ./.env; set +a; $(APP_PYTHON) -m club_retro worker --once

test:
	$(APP_PYTHON) -m unittest discover -s tests -v

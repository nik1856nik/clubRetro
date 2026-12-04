import os
import re
from dataclasses import dataclass, field
from urllib.parse import urlsplit


@dataclass(frozen=True)
class Settings:
    database: str = "var/club-retro.sqlite3"
    env: str = "local"
    origin: str = "http://127.0.0.1:8000"
    shipping_paise: int = 0
    admin_password: str = field(default="", repr=False)
    session_secret: str = field(default="", repr=False)
    whatsapp_mode: str = "simulate"
    whatsapp_to: str = field(default="", repr=False)
    meta_phone_id: str = ""
    meta_access_token: str = field(default="", repr=False)
    meta_app_secret: str = field(default="", repr=False)
    meta_verify_token: str = field(default="", repr=False)
    meta_graph_version: str = ""
    meta_template: str = "club_retro_new_order"
    meta_language: str = "en"

    @property
    def postgres(self):
        return self.database.startswith(("postgresql://", "postgres://"))

    @property
    def production(self):
        return self.env == "production"

    def validate(self):
        origin = urlsplit(self.origin)
        try:
            origin.port
        except ValueError as error:
            raise ValueError("APP_ORIGIN has an invalid port") from error
        if (
            origin.scheme not in ("http", "https") or not origin.hostname
            or origin.username is not None or origin.password is not None
            or origin.path or origin.query or origin.fragment or self.origin != self.origin.rstrip("/")
        ):
            raise ValueError("APP_ORIGIN must be an HTTP(S) origin without a trailing slash")
        if self.env not in ("local", "production") or self.whatsapp_mode not in ("simulate", "live"):
            raise ValueError("Unsupported APP_ENV or WHATSAPP_MODE")
        if not 0 <= self.shipping_paise <= 1_000_000:
            raise ValueError("SHIPPING_PAISE is outside the supported range")
        if bool(self.admin_password) != bool(self.session_secret):
            raise ValueError("Configure ADMIN_PASSWORD and SESSION_SECRET together")
        if self.admin_password and (len(self.admin_password) < 12 or len(self.session_secret) < 32):
            raise ValueError("ADMIN_PASSWORD needs at least 12 characters and SESSION_SECRET at least 32")
        if self.production and (not self.postgres or origin.scheme != "https" or not self.admin_password):
            raise ValueError("Production requires PostgreSQL, HTTPS and configured admin credentials")
        if self.whatsapp_mode == "live":
            valid = (
                self.production and re.fullmatch(r"\+[1-9][0-9]{7,14}", self.whatsapp_to)
                and re.fullmatch(r"[0-9]+", self.meta_phone_id)
                and re.fullmatch(r"v[0-9]+\.[0-9]+", self.meta_graph_version)
                and re.fullmatch(r"[a-z0-9_]+", self.meta_template)
                and self.meta_access_token and self.meta_app_secret and len(self.meta_verify_token) >= 16
            )
            if not valid:
                raise ValueError("Live WhatsApp requires production settings and all Meta credentials")
        return self

    @classmethod
    def from_env(cls):
        return cls(
            database=os.getenv("DATABASE_URL", "var/club-retro.sqlite3"),
            env=os.getenv("APP_ENV", "local"),
            origin=os.getenv("APP_ORIGIN", "http://127.0.0.1:8000"),
            shipping_paise=int(os.getenv("SHIPPING_PAISE", "0")),
            admin_password=os.getenv("ADMIN_PASSWORD", ""),
            session_secret=os.getenv("SESSION_SECRET", ""),
            whatsapp_mode=os.getenv("WHATSAPP_MODE", "simulate"),
            whatsapp_to=os.getenv("WHATSAPP_TO", ""),
            meta_phone_id=os.getenv("META_PHONE_NUMBER_ID", ""),
            meta_access_token=os.getenv("META_ACCESS_TOKEN", ""),
            meta_app_secret=os.getenv("META_APP_SECRET", ""),
            meta_verify_token=os.getenv("META_VERIFY_TOKEN", ""),
            meta_graph_version=os.getenv("META_GRAPH_VERSION", ""),
            meta_template=os.getenv("META_TEMPLATE", "club_retro_new_order"),
            meta_language=os.getenv("META_TEMPLATE_LANGUAGE", "en"),
        ).validate()

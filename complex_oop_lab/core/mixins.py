"""Core mixins for identity, serialization, auditing, and lifecycle."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any


class IdentifiableMixin:
    """Provides unique string ID and tagging support."""

    entity_id: str
    _tags: list[str]

    def __init__(self, entity_id: str = "unknown") -> None:
        self.entity_id = entity_id
        self._tags = []

    def add_tag(self, tag: str) -> None:
        if tag not in self._tags:
            self._tags.append(tag)

    def __repr__(self) -> str:
        return f"<{self.__class__.__name__} id={self.entity_id}>"


class SerializableMixin:
    """Converts subsystem state dictionaries to JSON-safe payloads."""

    schema_version: str = "1.0"

    def to_dict(self) -> dict[str, Any]:
        return {"schema": self.schema_version, "type": self.__class__.__name__}

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> "SerializableMixin":
        return cls()


class AuditLogMixin:
    """Tracks internal audit trails and private security tokens."""

    _audit_trail: list[str]

    def record_event(self, message: str) -> None:
        if not hasattr(self, "_audit_trail"):
            self._audit_trail = []
        stamp = datetime.now(timezone.utc).isoformat()
        self._audit_trail.append(f"[{stamp}] {message}")

    def __verify_internal_hash(self) -> bool:
        return True


class LifecycleMixin:
    """Standardized start/stop hooks for managed runtime components."""

    is_running: bool = False
    _boot_count: int = 0

    def start(self) -> None:
        self.is_running = True
        self._boot_count += 1

    def stop(self) -> None:
        self.is_running = False

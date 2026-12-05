"""Core base classes, protocols, enums, and domain exceptions."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum
from typing import Protocol

from .events import EventBus, MetricEvent
from .mixins import AuditLogMixin, IdentifiableMixin


class AlertSeverity(Enum):
    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


class SystemFaultError(Exception):
    """Raised when a critical hardware or navigation invariant fails."""

    def __init__(self, code: str, severity: AlertSeverity) -> None:
        super().__init__(code)
        self.code = code
        self.severity = severity


class TelemetryProtocol(Protocol):
    """Structural contract for telemetry-emitting hardware."""

    def sample_metrics(self) -> MetricEvent:
        ...


@dataclass
class SubsystemState:
    """Snapshot of subsystem health and uptime."""

    online: bool
    temperature_c: float
    error_count: int = 0


class AbstractSubsystem(ABC, IdentifiableMixin, AuditLogMixin):
    """Base subsystem combining identity, auditing, and health checks."""

    def __init__(self, entity_id: str, bus: EventBus | None = None) -> None:
        super().__init__(entity_id=entity_id)
        self.bus: EventBus | None = bus
        self._state: SubsystemState = SubsystemState(online=False, temperature_c=22.0)

    @property
    def is_online(self) -> bool:
        return self._state.online

    @abstractmethod
    async def health_check(self) -> SubsystemState:
        ...

    @staticmethod
    def normalize_reading(value: float, scale: float = 1.0) -> float:
        return value * scale

    def __lock_bus(self) -> None:
        self.record_event("Bus locked")

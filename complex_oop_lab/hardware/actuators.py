"""Actuator subsystem with 3-way multiple inheritance."""

from __future__ import annotations

from ..core.base import AbstractSubsystem, AlertSeverity, SubsystemState, SystemFaultError
from ..core.events import EventBus
from ..core.mixins import LifecycleMixin, SerializableMixin


class ThrusterArray(AbstractSubsystem, LifecycleMixin, SerializableMixin):
    """Controls propulsion vectors and enforces thermal safety limits."""

    def __init__(self, entity_id: str, bus: EventBus | None = None) -> None:
        super().__init__(entity_id=entity_id, bus=bus)
        self._thrust_pct: float = 0.0
        self.__safety_override: bool = False

    async def health_check(self) -> SubsystemState:
        if self._state.temperature_c > 120.0 and not self.__safety_override:
            raise SystemFaultError("THRUSTER_OVERHEAT", AlertSeverity.CRITICAL)
        return self._state

    def apply_thrust(self, percent: float) -> None:
        self._thrust_pct = max(0.0, min(100.0, percent))
        self.record_event(f"Thrust set to {self._thrust_pct}%")

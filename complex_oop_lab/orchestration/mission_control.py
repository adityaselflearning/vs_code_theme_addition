"""Top-level mission control orchestrator tying all subsystems together."""

from __future__ import annotations

from dataclasses import dataclass

from ..ai_nav.autopilot import AutonomousPilot, ManeuverReport
from ..ai_nav.planner import Waypoint
from ..comms.uplink import SatelliteUplink
from ..core.events import EventBus, EventSubscriber, MetricEvent
from ..core.mixins import LifecycleMixin
from .diagnostics import DiagnosticReport, HealthDiagnostics


@dataclass
class MissionConfig:
    """Mission parameters and safety thresholds."""

    mission_name: str
    max_thrust_pct: float = 85.0


class MissionControlHub(LifecycleMixin, EventSubscriber):
    """Central coordinator managing autopilot, uplink, diagnostics, and event bus."""

    def __init__(
        self,
        config: MissionConfig,
        bus: EventBus,
        pilot: AutonomousPilot,
        uplink: SatelliteUplink,
        diagnostics: HealthDiagnostics,
    ) -> None:
        self.config: MissionConfig = config
        self.bus: EventBus = bus
        self.pilot: AutonomousPilot = pilot
        self.uplink: SatelliteUplink = uplink
        self.diagnostics: HealthDiagnostics = diagnostics

    def on_event(self, event: MetricEvent) -> None:
        if event.priority >= 3:
            self.uplink.on_event(event)

    async def launch_sequence(self, target: Waypoint) -> tuple[DiagnosticReport, ManeuverReport]:
        self.start()
        report = await self.diagnostics.run_full_scan()
        maneuver = await self.pilot.execute_maneuver(Waypoint(0.0, 0.0, 0.0), target)
        return report, maneuver

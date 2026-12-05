"""Entrypoint wiring the complex autonomous mission architecture."""

from __future__ import annotations

from .ai_nav.autopilot import AutonomousPilot
from .ai_nav.planner import OrbitalSlingshotPlanner, Waypoint
from .comms.security import QuantumCipherEngine
from .comms.uplink import SatelliteUplink
from .core.events import EventBus
from .hardware.actuators import ThrusterArray
from .hardware.sensors import FusionSensor
from .orchestration.diagnostics import HealthDiagnostics
from .orchestration.mission_control import MissionConfig, MissionControlHub


class SimulationRunner:
    """Top-level bootstrapper that assembles and runs the mission."""

    def __init__(self, mission_name: str = "ARES-IV") -> None:
        self.bus: EventBus = EventBus()
        self.sensor: FusionSensor = FusionSensor("fusion-01", self.bus)
        self.thrusters: ThrusterArray = ThrusterArray("thruster-main", self.bus)
        self.planner: OrbitalSlingshotPlanner = OrbitalSlingshotPlanner(5.97e24)
        self.pilot: AutonomousPilot = AutonomousPilot(
            "pilot-ai",
            self.planner,
            self.thrusters,
            [self.sensor],
            self.bus,
        )
        self.cipher: QuantumCipherEngine = QuantumCipherEngine()
        self.uplink: SatelliteUplink = SatelliteUplink(self.cipher, self.bus)
        self.diagnostics: HealthDiagnostics = HealthDiagnostics(
            self.sensor, self.thrusters
        )
        self.hub: MissionControlHub = MissionControlHub(
            MissionConfig(mission_name=mission_name),
            self.bus,
            self.pilot,
            self.uplink,
            self.diagnostics,
        )

    async def run(self) -> None:
        await self.hub.launch_sequence(Waypoint(100.0, 250.0, 42.0))

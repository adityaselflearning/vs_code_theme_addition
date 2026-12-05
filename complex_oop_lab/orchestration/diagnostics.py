"""System-wide health diagnostics aggregating sensors and actuators."""

from __future__ import annotations

from dataclasses import dataclass

from ..core.base import AlertSeverity, SubsystemState, SystemFaultError
from ..hardware.actuators import ThrusterArray
from ..hardware.sensors import FusionSensor


@dataclass
class DiagnosticReport:
    """Aggregated subsystem health summary."""

    healthy: bool
    severity: AlertSeverity
    notes: list[str]


class HealthDiagnostics:
    """Runs cross-hardware verification checks."""

    def __init__(self, sensor: FusionSensor, thrusters: ThrusterArray) -> None:
        self.sensor: FusionSensor = sensor
        self.thrusters: ThrusterArray = thrusters

    async def run_full_scan(self) -> DiagnosticReport:
        notes: list[str] = []
        try:
            sensor_state: SubsystemState = await self.sensor.health_check()
            thruster_state: SubsystemState = await self.thrusters.health_check()
            ok = sensor_state.online and thruster_state.online
            return DiagnosticReport(healthy=ok, severity=AlertSeverity.INFO, notes=notes)
        except SystemFaultError as fault:
            notes.append(fault.code)
            return DiagnosticReport(healthy=False, severity=fault.severity, notes=notes)

"""Autonomous flight controller combining multiple inheritance and heavy composition."""

from __future__ import annotations

from dataclasses import dataclass

from ..core.base import AbstractSubsystem, SubsystemState
from ..core.events import EventBus, EventSubscriber, MetricEvent
from ..hardware.actuators import ThrusterArray
from ..hardware.sensors import BaseSensor
from .planner import NavigationStrategy, Waypoint


@dataclass
class ManeuverReport:
    """Result summary emitted after completing a flight maneuver."""

    waypoints_visited: int
    fuel_used_pct: float
    aborted: bool = False


class ObstacleAvoidanceMixin:
    """Emergency collision evasion behavior."""

    min_clearance_m: float = 2.5

    def check_clearance(self, distance_m: float) -> bool:
        return distance_m >= self.min_clearance_m


class AutonomousPilot(AbstractSubsystem, ObstacleAvoidanceMixin, EventSubscriber):
    """Coordinates navigation strategy, sensor array, and thruster actuation."""

    def __init__(
        self,
        entity_id: str,
        planner: NavigationStrategy,
        thrusters: ThrusterArray,
        sensors: list[BaseSensor],
        bus: EventBus,
    ) -> None:
        super().__init__(entity_id=entity_id, bus=bus)
        self.planner: NavigationStrategy = planner
        self.thrusters: ThrusterArray = thrusters
        self.sensors: list[BaseSensor] = sensors
        self._active_route: list[Waypoint] = []

    async def health_check(self) -> SubsystemState:
        self._state.online = self.thrusters.is_online
        return self._state

    def on_event(self, event: MetricEvent) -> None:
        if event.topic == "obstacle.alert":
            self.thrusters.apply_thrust(0.0)
            self.record_event("Emergency thrust cutoff")

    async def execute_maneuver(self, start: Waypoint, goal: Waypoint) -> ManeuverReport:
        self._active_route = self.planner.compute_route(start, goal)
        self.thrusters.apply_thrust(65.0)
        return ManeuverReport(waypoints_visited=len(self._active_route), fuel_used_pct=4.2)

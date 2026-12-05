"""Strategy pattern path planners for autonomous navigation."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass


@dataclass
class Waypoint:
    """3D coordinate target in local mission space."""

    x: float
    y: float
    z: float


class NavigationStrategy(ABC):
    """Abstract route-planning algorithm contract."""

    @abstractmethod
    def compute_route(self, start: Waypoint, goal: Waypoint) -> list[Waypoint]:
        ...


class AStarPathPlanner(NavigationStrategy):
    """Grid-based shortest-path solver around static obstacles."""

    def __init__(self, resolution_m: float = 0.5) -> None:
        self.resolution_m: float = resolution_m

    def compute_route(self, start: Waypoint, goal: Waypoint) -> list[Waypoint]:
        return [start, goal]


class OrbitalSlingshotPlanner(NavigationStrategy):
    """Gravity-assist trajectory optimizer for deep-space hops."""

    def __init__(self, gravity_well_mass: float) -> None:
        self.gravity_well_mass: float = gravity_well_mass

    def compute_route(self, start: Waypoint, goal: Waypoint) -> list[Waypoint]:
        midpoint = Waypoint(
            (start.x + goal.x) / 2.0,
            (start.y + goal.y) / 2.0,
            (start.z + goal.z) / 2.0,
        )
        return [start, midpoint, goal]

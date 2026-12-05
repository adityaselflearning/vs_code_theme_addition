"""Hardware sensors showcasing diamond multiple inheritance."""

from __future__ import annotations

from dataclasses import dataclass

from ..core.base import AbstractSubsystem, SubsystemState
from ..core.events import EventBus, MetricEvent
from ..core.mixins import LifecycleMixin, SerializableMixin


@dataclass
class SensorCalibration:
    """Calibration offset and gain parameters."""

    offset: float = 0.0
    gain: float = 1.0


class BaseSensor(AbstractSubsystem, SerializableMixin):
    """Shared sensor foundation with calibration and metric emission."""

    def __init__(self, entity_id: str, bus: EventBus | None = None) -> None:
        super().__init__(entity_id=entity_id, bus=bus)
        self.calibration: SensorCalibration = SensorCalibration()
        self._last_event: MetricEvent | None = None

    async def health_check(self) -> SubsystemState:
        self._state.online = True
        return self._state

    def read_raw(self) -> float:
        return 0.0


class ThermalSensor(BaseSensor):
    """Infrared thermal array sensor."""

    def read_temperature_c(self) -> float:
        return self.normalize_reading(self.read_raw(), self.calibration.gain)


class LidarSensor(BaseSensor, LifecycleMixin):
    """3D point-cloud rangefinder with managed lifecycle."""

    def scan_point_cloud(self) -> list[float]:
        return [1.2, 3.4, 5.6]


class FusionSensor(ThermalSensor, LidarSensor):
    """Diamond-inheritance sensor fusing thermal and LiDAR streams."""

    def __init__(self, entity_id: str, bus: EventBus | None = None) -> None:
        super().__init__(entity_id=entity_id, bus=bus)
        self._fusion_confidence: float = 0.99

    def fuse_readings(self) -> MetricEvent:
        temp = self.read_temperature_c()
        cloud = self.scan_point_cloud()
        event = MetricEvent(
            source_id=self.entity_id,
            topic="sensor.fusion",
            payload={"temp": temp, "points": len(cloud)},
        )
        self._last_event = event
        return event

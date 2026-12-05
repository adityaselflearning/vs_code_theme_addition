"""Satellite uplink channel with nested class and 3-way inheritance."""

from __future__ import annotations

from ..core.events import EventBus, EventSubscriber, MetricEvent
from ..core.mixins import AuditLogMixin, SerializableMixin
from .security import QuantumCipherEngine


class EncryptedChannel(SerializableMixin):
    """Base encrypted transport channel."""

    def __init__(self, cipher: QuantumCipherEngine) -> None:
        self.cipher: QuantumCipherEngine = cipher

    def transmit(self, data: bytes) -> bytes:
        return self.cipher.encode(data)


class SatelliteUplink(EncryptedChannel, EventSubscriber, AuditLogMixin):
    """High-gain telemetry uplink subscribed to EventBus alerts."""

    class FrameHeader:
        """Nested header descriptor for outbound RF packets."""

        def __init__(self, sequence: int, checksum: str) -> None:
            self.sequence: int = sequence
            self.checksum: str = checksum

    def __init__(self, cipher: QuantumCipherEngine, bus: EventBus) -> None:
        super().__init__(cipher=cipher)
        self.bus: EventBus = bus
        self._last_header: SatelliteUplink.FrameHeader | None = None

    def on_event(self, event: MetricEvent) -> None:
        self.record_event(f"Uplink queued: {event.topic}")
        self._last_header = SatelliteUplink.FrameHeader(sequence=1, checksum="ok")

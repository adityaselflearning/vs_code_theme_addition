"""Core events, pub-sub bus, and subscriber interface."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass
class MetricEvent:
    """Typed telemetry payload emitted across subsystems."""

    source_id: str
    topic: str
    payload: dict[str, Any] = field(default_factory=dict)
    priority: int = 1


class EventSubscriber(ABC):
    """Contract for any subsystem subscribing to EventBus topics."""

    @abstractmethod
    def on_event(self, event: MetricEvent) -> None:
        ...


class EventBus:
    """Central synchronous/async dispatch hub for system telemetry."""

    def __init__(self) -> None:
        self._subscribers: dict[str, list[EventSubscriber]] = {}
        self._history: list[MetricEvent] = []

    def subscribe(self, topic: str, subscriber: EventSubscriber) -> None:
        self._subscribers.setdefault(topic, []).append(subscriber)

    def publish(self, event: MetricEvent) -> int:
        self._history.append(event)
        targets = self._subscribers.get(event.topic, [])
        for sub in targets:
            sub.on_event(event)
        return len(targets)

    def _clear_history(self) -> None:
        self._history.clear()

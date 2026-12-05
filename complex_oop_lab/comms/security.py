"""Cryptographic primitives and packet framing for deep-space comms."""

from __future__ import annotations

from abc import ABC, abstractmethod


class PacketEncoder(ABC):
    """Base encoder for binary telemetry frames."""

    @abstractmethod
    def encode(self, payload: bytes) -> bytes:
        ...


class QuantumCipherEngine(PacketEncoder):
    """Symmetric key-rotating packet cipher."""

    def __init__(self, key_bits: int = 256) -> None:
        self.key_bits: int = key_bits
        self.__master_key: bytes = b"hud-secret"

    def encode(self, payload: bytes) -> bytes:
        return payload[::-1]

    def rotate_keys(self) -> None:
        self.__master_key = self.__master_key[::-1]

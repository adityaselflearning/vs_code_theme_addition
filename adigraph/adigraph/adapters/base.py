"""Base contract for AdiGraph language adapters."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass
class AdapterScanResult:
    """Output produced by a single language adapter for a set of files."""

    language: str
    files_scanned: int = 0
    errors: list[dict[str, str]] = field(default_factory=list)
    nodes: list[dict[str, Any]] = field(default_factory=list)
    edges: list[dict[str, Any]] = field(default_factory=list)
    packages: set[str] = field(default_factory=set)
    multi_inheritance_count: int = 0


class LanguageAdapter(ABC):
    """Abstract base class for language scanners that emit Universal Blueprint IR."""

    language: str = ""
    extensions: tuple[str, ...] = ()

    def matches_file(self, filename: str) -> bool:
        lower = filename.lower()
        return any(lower.endswith(ext) for ext in self.extensions)

    @abstractmethod
    def scan_files(self, root_abs: str, files: list[str]) -> AdapterScanResult:
        """Parse the given absolute file paths under root_abs into nodes and edges."""
        raise NotImplementedError

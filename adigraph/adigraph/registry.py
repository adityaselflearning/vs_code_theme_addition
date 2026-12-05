"""Pluggable language adapter registry and repository scanner."""

from __future__ import annotations

import os
from typing import Any

from .adapters import LanguageAdapter, PythonAstAdapter
from .schema import SchemaVersion, compute_fan_metrics

DEFAULT_EXCLUDES: set[str] = {
    ".git",
    ".hg",
    ".svn",
    ".venv",
    "venv",
    "env",
    ".env",
    "__pycache__",
    "node_modules",
    "target",  # Rust / Java Maven
    "bin",
    "obj",  # C# / .NET
    ".gradle",
    ".idea",
    ".vscode",
    ".mypy_cache",
    ".pytest_cache",
    ".ruff_cache",
    ".tox",
    "dist",
    "build",
    "out",
    "site-packages",
    "vendor",
}


class ScannerRegistry:
    """Registry holding active LanguageAdapters for multi-language repository scans."""

    def __init__(self, adapters: list[LanguageAdapter] | None = None) -> None:
        self._adapters: list[LanguageAdapter] = (
            list(adapters) if adapters is not None else [PythonAstAdapter()]
        )

    def register(self, adapter: LanguageAdapter) -> None:
        self._adapters.append(adapter)

    @property
    def supported_languages(self) -> list[str]:
        return [a.language for a in self._adapters]

    def scan_repository(
        self,
        root_dir: str,
        extra_excludes: set[str] | None = None,
        languages: set[str] | None = None,
    ) -> dict[str, Any]:
        """Scan root_dir across all enabled adapters and return Universal BlueprintGraph JSON."""
        root_abs = os.path.abspath(root_dir)
        if not os.path.isdir(root_abs):
            raise FileNotFoundError(f"Directory not found: {root_dir}")

        excludes = DEFAULT_EXCLUDES | (extra_excludes or set())
        active_adapters = [
            a for a in self._adapters if not languages or a.language in languages
        ]

        files_by_adapter: dict[str, list[str]] = {a.language: [] for a in active_adapters}

        for dirpath, dirnames, filenames in os.walk(root_abs):
            dirnames[:] = sorted(
                d for d in dirnames if d not in excludes and not d.startswith(".")
            )
            for fname in sorted(filenames):
                fpath = os.path.join(dirpath, fname)
                for adapter in active_adapters:
                    if adapter.matches_file(fname):
                        files_by_adapter[adapter.language].append(fpath)
                        break

        all_nodes: list[dict[str, Any]] = []
        all_edges: list[dict[str, Any]] = []
        all_errors: list[dict[str, str]] = []
        all_packages: set[str] = set()
        active_langs: list[str] = []
        files_scanned = 0
        multi_inheritance_count = 0

        for adapter in active_adapters:
            matched_files = files_by_adapter[adapter.language]
            if not matched_files:
                continue
            res = adapter.scan_files(root_abs, matched_files)
            active_langs.append(adapter.language)
            files_scanned += res.files_scanned
            all_errors.extend(res.errors)
            all_nodes.extend(res.nodes)
            all_edges.extend(res.edges)
            all_packages.update(res.packages)
            multi_inheritance_count += res.multi_inheritance_count

        compute_fan_metrics(all_nodes, all_edges)

        return {
            "schemaVersion": SchemaVersion,
            "generator": "AdiGraph",
            "root": root_abs,
            "languages": sorted(set(active_langs)),
            "stats": {
                "filesScanned": files_scanned,
                "filesWithErrors": len(all_errors),
                "nodeCount": len(all_nodes),
                "classCount": len(all_nodes),
                "edgeCount": len(all_edges),
                "multiInheritanceCount": multi_inheritance_count,
            },
            "errors": all_errors,
            "packages": sorted(all_packages),
            "nodes": all_nodes,
            "edges": all_edges,
        }


def scan_repository(
    root_dir: str,
    extra_excludes: set[str] | None = None,
    languages: set[str] | None = None,
) -> dict[str, Any]:
    """Convenience wrapper using the default ScannerRegistry."""
    return ScannerRegistry().scan_repository(root_dir, extra_excludes, languages)

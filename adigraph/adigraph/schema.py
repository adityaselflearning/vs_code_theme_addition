"""Universal multi-language Intermediate Representation (IR) for AdiGraph."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

SchemaVersion = "1.0"

Visibility = Literal["+", "#", "-", "~"]
EdgeKind = Literal["inheritance", "implementation", "composition", "dependency"]
NodeKind = Literal[
    "class",
    "interface",
    "struct",
    "trait",
    "enum",
    "record",
    "protocol",
    "exception",
    "union",
    "module",
    "namespace",
]


@dataclass
class BlueprintAttribute:
    """Field, property, or member variable on a type/module."""

    name: str
    type: str = ""
    visibility: Visibility = "+"
    is_static: bool = False
    is_readonly: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "type": self.type,
            "visibility": self.visibility,
            "isStatic": self.is_static,
            "isReadonly": self.is_readonly,
        }


@dataclass
class BlueprintParam:
    """Function or method parameter."""

    name: str
    type: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {"name": self.name, "type": self.type}


@dataclass
class BlueprintMethod:
    """Method, constructor, or function attached to a node."""

    name: str
    visibility: Visibility = "+"
    is_dunder: bool = False
    is_async: bool = False
    is_abstract: bool = False
    is_property: bool = False
    is_class_method: bool = False
    is_static_method: bool = False
    params: list[BlueprintParam] = field(default_factory=list)
    return_type: str = ""
    decorators: list[str] = field(default_factory=list)
    line: int = 1

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "visibility": self.visibility,
            "isDunder": self.is_dunder,
            "isAsync": self.is_async,
            "isAbstract": self.is_abstract,
            "isProperty": self.is_property,
            "isClassMethod": self.is_class_method,
            "isStaticMethod": self.is_static_method,
            "params": [p.to_dict() for p in self.params],
            "returnType": self.return_type,
            "decorators": self.decorators,
            "line": self.line,
        }


@dataclass
class BlueprintNode:
    """Language-agnostic architectural unit (class, struct, trait, interface, enum, module...)."""

    id: str
    name: str
    language: str
    kind: NodeKind
    module: str
    package: str
    file: str
    abs_path: str
    line: int
    end_line: int
    docstring: str = ""
    bases: list[str] = field(default_factory=list)
    implements: list[str] = field(default_factory=list)
    external_bases: list[str] = field(default_factory=list)
    base_count: int = 0
    is_multiple_inheritance: bool = False
    stereotypes: list[str] = field(default_factory=list)
    decorators: list[str] = field(default_factory=list)
    attributes: list[BlueprintAttribute] = field(default_factory=list)
    methods: list[BlueprintMethod] = field(default_factory=list)
    fan_in: int = 0
    fan_out: int = 0

    def to_dict(self) -> dict[str, Any]:
        loc = max(1, self.end_line - self.line + 1)
        return {
            "id": self.id,
            "name": self.name,
            "language": self.language,
            "kind": self.kind,
            "module": self.module,
            "package": self.package,
            "file": self.file,
            "absPath": self.abs_path,
            "line": self.line,
            "endLine": self.end_line,
            "docstring": self.docstring,
            "bases": self.bases,
            "implements": self.implements,
            "externalBases": self.external_bases,
            "baseCount": self.base_count,
            "isMultipleInheritance": self.is_multiple_inheritance,
            "stereotypes": self.stereotypes,
            "decorators": self.decorators,
            "attributes": [a.to_dict() for a in self.attributes],
            "methods": [m.to_dict() for m in self.methods],
            "metrics": {
                "loc": loc,
                "attributeCount": len(self.attributes),
                "methodCount": len(self.methods),
                "fanIn": self.fan_in,
                "fanOut": self.fan_out,
            },
        }


@dataclass
class BlueprintEdge:
    """Directed relationship between two architectural nodes."""

    id: str
    source: str
    target: str
    kind: EdgeKind
    label: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "source": self.source,
            "target": self.target,
            "kind": self.kind,
            "label": self.label,
        }


def compute_fan_metrics(nodes: list[dict[str, Any]], edges: list[dict[str, Any]]) -> None:
    """Populate fanIn and fanOut counts on serialized node dictionaries in-place."""
    fan_in: dict[str, int] = {}
    fan_out: dict[str, int] = {}
    for edge in edges:
        src = edge["source"]
        tgt = edge["target"]
        fan_out[src] = fan_out.get(src, 0) + 1
        fan_in[tgt] = fan_in.get(tgt, 0) + 1
    for node in nodes:
        nid = node["id"]
        metrics = node.setdefault("metrics", {})
        metrics["fanIn"] = fan_in.get(nid, 0)
        metrics["fanOut"] = fan_out.get(nid, 0)


def build_empty_graph(root: str) -> dict[str, Any]:
    """Return an empty BlueprintGraph v1 structure."""
    return {
        "schemaVersion": SchemaVersion,
        "generator": "AdiGraph",
        "root": root,
        "languages": [],
        "stats": {
            "filesScanned": 0,
            "filesWithErrors": 0,
            "nodeCount": 0,
            "classCount": 0,
            "edgeCount": 0,
            "multiInheritanceCount": 0,
        },
        "errors": [],
        "packages": [],
        "nodes": [],
        "edges": [],
    }

"""Mermaid classDiagram generator from AdiGraph Universal IR."""

from __future__ import annotations

import re
from typing import Any


def sanitize_mermaid_id(raw_id: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_]", "_", raw_id)
    return f"C_{cleaned}" if re.match(r"^[0-9]", cleaned) else cleaned


def sanitize_mermaid_type(raw_type: str) -> str:
    if not raw_type:
        return ""
    return (
        raw_type.replace("[", "~")
        .replace("]", "~")
        .replace("<", "~")
        .replace(">", "~")
        .replace('"', "")
        .replace("`", "")
        .replace("\r", "")
        .replace("\n", "")
        .replace("|", " or ")
        .strip()
    )


def sanitize_mermaid_label(text: str) -> str:
    return text.replace('"', " ").replace("`", " ").replace("\r", " ").replace("\n", " ").replace(":", " ").strip()


def _format_node_block(
    node: dict[str, Any],
    hide_private: bool,
    hide_dunder: bool,
    indent: str,
) -> list[str]:
    lines: list[str] = []
    mid = sanitize_mermaid_id(node["id"])
    lines.append(f'{indent}class {mid}["{node["name"]}"] {{')

    stereotypes = list(node.get("stereotypes", []))
    kind = node.get("kind", "class")
    if kind != "class" and kind not in stereotypes:
        stereotypes.insert(0, kind)
    if node.get("isMultipleInheritance"):
        stereotypes.append("multi-inherit")
    if stereotypes:
        lines.append(f'{indent}  <<{", ".join(stereotypes)}>>')

    for attr in node.get("attributes", []):
        if hide_private and attr.get("visibility") == "-":
            continue
        t = sanitize_mermaid_type(attr.get("type", ""))
        type_part = f"{t} " if t else ""
        lines.append(f'{indent}  {attr.get("visibility", "+")}{type_part}{attr["name"]}')

    for method in node.get("methods", []):
        if hide_private and method.get("visibility") == "-":
            continue
        if hide_dunder and method.get("isDunder") and method.get("name") != "__init__":
            continue
        params = []
        for p in method.get("params", []):
            pt = sanitize_mermaid_type(p.get("type", ""))
            params.append(f"{pt} {p['name']}" if pt else p["name"])
        ret = sanitize_mermaid_type(method.get("returnType", ""))
        ret_str = f" {ret}" if ret else ""
        classifier = (
            "*"
            if method.get("isAbstract")
            else ("$" if method.get("isStaticMethod") or method.get("isClassMethod") else "")
        )
        lines.append(
            f'{indent}  {method.get("visibility", "+")}{method["name"]}({", ".join(params)}){ret_str}{classifier}'
        )

    lines.append(f"{indent}}}")
    return lines


def generate_mermaid_diagram(
    graph: dict[str, Any],
    *,
    group_by_package: bool = True,
    show_dependencies: bool = True,
    show_external_bases: bool = False,
    hide_private: bool = False,
    hide_dunder: bool = True,
) -> str:
    """Generate Mermaid classDiagram syntax from a Universal BlueprintGraph dict."""
    nodes = graph.get("nodes", [])
    edges = graph.get("edges", [])

    if not nodes:
        return "\n".join(
            [
                "classDiagram",
                '  class EmptyState["No matching architectural nodes found"] {',
                "    <<info>>",
                "  }",
            ]
        )

    lines: list[str] = ["classDiagram"]
    if group_by_package:
        by_pkg: dict[str, list[dict[str, Any]]] = {}
        for n in nodes:
            by_pkg.setdefault(n.get("package", "(root)"), []).append(n)
        for pkg, pkg_nodes in by_pkg.items():
            ns_id = sanitize_mermaid_id(f"pkg_{pkg}")
            lines.append(f"  namespace {ns_id} {{")
            for n in pkg_nodes:
                lines.extend(_format_node_block(n, hide_private, hide_dunder, "    "))
            lines.append("  }")
    else:
        for n in nodes:
            lines.extend(_format_node_block(n, hide_private, hide_dunder, "  "))

    if show_external_bases:
        ext_set = sorted({b for n in nodes for b in n.get("externalBases", [])})
        for ext in ext_set:
            ext_id = sanitize_mermaid_id(f"ext_{ext}")
            lines.append(f'  class {ext_id}["{sanitize_mermaid_label(ext)}"] {{')
            lines.append("    <<external>>")
            lines.append("  }")
        for n in nodes:
            child_id = sanitize_mermaid_id(n["id"])
            for ext in n.get("externalBases", []):
                ext_id = sanitize_mermaid_id(f"ext_{ext}")
                lines.append(f"  {ext_id} <|-- {child_id}")

    for edge in edges:
        kind = edge.get("kind")
        if kind == "dependency" and not show_dependencies:
            continue
        src_id = sanitize_mermaid_id(edge["source"])
        tgt_id = sanitize_mermaid_id(edge["target"])
        label = sanitize_mermaid_label(edge.get("label") or "")
        if kind == "inheritance":
            lines.append(f"  {tgt_id} <|-- {src_id} : inherits")
        elif kind == "implementation":
            lines.append(f"  {tgt_id} <|.. {src_id} : implements")
        elif kind == "composition":
            lines.append(f"  {src_id} *-- {tgt_id} : {label or 'has'}")
        else:
            lines.append(f"  {src_id} --> {tgt_id} : {label or 'uses'}")

    return "\n".join(lines)

"""Draw.io (.drawio / mxGraphModel XML) exporter for AdiGraph Universal IR."""

from __future__ import annotations

import html
import math
from typing import Any


def _xml_attr(value: str) -> str:
    return html.escape(value, quote=True)


def _node_box_dimensions(
    node: dict[str, Any],
    hide_private: bool,
    hide_dunder: bool,
) -> tuple[int, int, str]:
    """Compute Draw.io UML HTML label and (width, height) for a node."""
    attrs = [
        a for a in node.get("attributes", []) if not (hide_private and a.get("visibility") == "-")
    ]
    methods = [
        m
        for m in node.get("methods", [])
        if not (hide_private and m.get("visibility") == "-")
        and not (hide_dunder and m.get("isDunder") and m.get("name") != "__init__")
    ]

    stereotypes = list(node.get("stereotypes", []))
    kind = node.get("kind", "class")
    if kind != "class" and kind not in stereotypes:
        stereotypes.insert(0, kind)
    if node.get("isMultipleInheritance"):
        stereotypes.append(f"MRO:{node.get('baseCount', 0)}")

    header_lines: list[str] = []
    if stereotypes:
        stereo_str = ", ".join(stereotypes)
        header_lines.append(f"<i>&lt;&lt;{html.escape(stereo_str)}&gt;&gt;</i>")
    lang = node.get("language", "")
    lang_tag = f" <span style='font-size:10px;opacity:0.7;'>[{html.escape(lang)}]</span>" if lang else ""
    header_lines.append(f"<b>{html.escape(node['name'])}</b>{lang_tag}")

    attr_lines: list[str] = []
    for a in attrs[:14]:
        t = f": {html.escape(a['type'])}" if a.get("type") else ""
        attr_lines.append(f"{html.escape(a.get('visibility', '+'))} {html.escape(a['name'])}{t}")
    if len(attrs) > 14:
        attr_lines.append(f"<i>... +{len(attrs) - 14} more</i>")

    method_lines: list[str] = []
    for m in methods[:16]:
        p_str = ", ".join(
            f"{p['name']}: {p['type']}" if p.get("type") else p["name"]
            for p in m.get("params", [])
        )
        ret = f" -> {m['returnType']}" if m.get("returnType") else ""
        prefix = "async " if m.get("isAsync") else ""
        method_lines.append(
            f"{html.escape(m.get('visibility', '+'))} {prefix}{html.escape(m['name'])}({html.escape(p_str)}){html.escape(ret)}"
        )
    if len(methods) > 16:
        method_lines.append(f"<i>... +{len(methods) - 16} more</i>")

    sections = [
        "<div style='text-align:center;'>" + "<br/>".join(header_lines) + "</div>"
    ]
    if attr_lines:
        sections.append("<hr size='1'/>" + "<br/>".join(attr_lines))
    if method_lines:
        sections.append("<hr size='1'/>" + "<br/>".join(method_lines))
    html_label = "".join(sections)

    plain_lines = [node["name"]] + attr_lines + method_lines
    max_chars = max((len(line) for line in plain_lines), default=18)
    width = max(210, min(420, max_chars * 7 + 34))
    total_lines = len(header_lines) + len(attr_lines) + len(method_lines)
    height = max(68, 28 + total_lines * 16 + (14 if attr_lines else 0) + (14 if method_lines else 0))
    return width, height, html_label


def generate_drawio_xml(
    graph: dict[str, Any],
    *,
    theme: str = "light",
    group_by_package: bool = True,
    show_dependencies: bool = True,
    hide_private: bool = False,
    hide_dunder: bool = True,
    positions: dict[str, tuple[float, float]] | None = None,
) -> str:
    """Generate Draw.io (.drawio) mxfile XML from a Universal BlueprintGraph dict."""
    nodes = graph.get("nodes", [])
    edges = graph.get("edges", [])

    is_dark = theme == "dark"
    bg_color = "#05080f" if is_dark else "#ffffff"
    pkg_fill = "#081224" if is_dark else "#f8fafc"
    pkg_stroke = "#00f0ff" if is_dark else "#94a3b8"
    pkg_font = "#6f8fb3" if is_dark else "#334155"
    box_fill = "#0b1424" if is_dark else "#ffffff"
    box_stroke = "#00f0ff" if is_dark else "#1e293b"
    box_font = "#d6ecff" if is_dark else "#0f172a"
    multi_fill = "#1a0c18" if is_dark else "#fff1f2"
    multi_stroke = "#ff4d6d" if is_dark else "#e11d48"

    inh_color = "#ff4d6d" if is_dark else "#dc2626"
    imp_color = "#c792ea" if is_dark else "#7c3aed"
    comp_color = "#00f0ff" if is_dark else "#0284c7"
    dep_color = "#ffb84d" if is_dark else "#d97706"

    # Compute dimensions & fallback grid positions by package
    box_info: dict[str, tuple[int, int, str]] = {}
    for n in nodes:
        box_info[n["id"]] = _node_box_dimensions(n, hide_private, hide_dunder)

    computed_pos: dict[str, tuple[float, float]] = {}
    if positions:
        for n in nodes:
            nid = n["id"]
            if nid in positions:
                computed_pos[nid] = positions[nid]

    if len(computed_pos) < len(nodes):
        by_pkg: dict[str, list[dict[str, Any]]] = {}
        for n in nodes:
            by_pkg.setdefault(n.get("package", "(root)"), []).append(n)
        pkg_x = 40.0
        for pkg_nodes in by_pkg.values():
            cols = max(1, math.ceil(math.sqrt(len(pkg_nodes))))
            cur_y = 60.0
            col_widths = [0] * cols
            rows = [pkg_nodes[i : i + cols] for i in range(0, len(pkg_nodes), cols)]
            for row in rows:
                for c_idx, n in enumerate(row):
                    w, _, _ = box_info[n["id"]]
                    col_widths[c_idx] = max(col_widths[c_idx], w)
            for row in rows:
                row_h = max(box_info[n["id"]][1] for n in row)
                cur_x = pkg_x
                for c_idx, n in enumerate(row):
                    if n["id"] not in computed_pos:
                        computed_pos[n["id"]] = (cur_x, cur_y)
                    cur_x += col_widths[c_idx] + 48.0
                cur_y += row_h + 52.0
            pkg_x += sum(col_widths) + cols * 48.0 + 70.0

    cells: list[str] = [
        '<mxCell id="0"/>',
        '<mxCell id="1" parent="0"/>',
    ]

    next_id = 2
    id_map: dict[str, str] = {}

    if group_by_package and nodes:
        by_pkg_nodes: dict[str, list[dict[str, Any]]] = {}
        for n in nodes:
            by_pkg_nodes.setdefault(n.get("package", "(root)"), []).append(n)

        for pkg, pkg_nodes in by_pkg_nodes.items():
            min_x = min(computed_pos[n["id"]][0] for n in pkg_nodes) - 24
            min_y = min(computed_pos[n["id"]][1] for n in pkg_nodes) - 42
            max_x = max(computed_pos[n["id"]][0] + box_info[n["id"]][0] for n in pkg_nodes) + 24
            max_y = max(computed_pos[n["id"]][1] + box_info[n["id"]][1] for n in pkg_nodes) + 24

            pkg_cell_id = f"pkg_{next_id}"
            next_id += 1
            style = (
                f"swimlane;whiteSpace=wrap;html=1;startSize=28;rounded=1;"
                f"fillColor={pkg_fill};strokeColor={pkg_stroke};fontColor={pkg_font};"
                f"dashed=1;fontStyle=1;"
            )
            cells.append(
                f'<mxCell id="{pkg_cell_id}" value="{_xml_attr(pkg)}" style="{style}" vertex="1" parent="1">'
                f'<mxGeometry x="{min_x:.1f}" y="{min_y:.1f}" width="{max_x - min_x:.1f}" height="{max_y - min_y:.1f}" as="geometry"/>'
                f"</mxCell>"
            )

            for n in pkg_nodes:
                nid = n["id"]
                cid = f"node_{next_id}"
                next_id += 1
                id_map[nid] = cid
                w, h, label_html = box_info[nid]
                nx, ny = computed_pos[nid]
                rel_x = nx - min_x
                rel_y = ny - min_y
                fill = multi_fill if n.get("isMultipleInheritance") else box_fill
                stroke = multi_stroke if n.get("isMultipleInheritance") else box_stroke
                n_style = (
                    f"rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;"
                    f"spacingLeft=8;spacingRight=8;spacingTop=6;spacingBottom=6;"
                    f"fillColor={fill};strokeColor={stroke};fontColor={box_font};strokeWidth=1.5;"
                )
                cells.append(
                    f'<mxCell id="{cid}" value="{_xml_attr(label_html)}" style="{n_style}" vertex="1" parent="{pkg_cell_id}">'
                    f'<mxGeometry x="{rel_x:.1f}" y="{rel_y:.1f}" width="{w}" height="{h}" as="geometry"/>'
                    f"</mxCell>"
                )
    else:
        for n in nodes:
            nid = n["id"]
            cid = f"node_{next_id}"
            next_id += 1
            id_map[nid] = cid
            w, h, label_html = box_info[nid]
            nx, ny = computed_pos[nid]
            fill = multi_fill if n.get("isMultipleInheritance") else box_fill
            stroke = multi_stroke if n.get("isMultipleInheritance") else box_stroke
            n_style = (
                f"rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;"
                f"spacingLeft=8;spacingRight=8;spacingTop=6;spacingBottom=6;"
                f"fillColor={fill};strokeColor={stroke};fontColor={box_font};strokeWidth=1.5;"
            )
            cells.append(
                f'<mxCell id="{cid}" value="{_xml_attr(label_html)}" style="{n_style}" vertex="1" parent="1">'
                f'<mxGeometry x="{nx:.1f}" y="{ny:.1f}" width="{w}" height="{h}" as="geometry"/>'
                f"</mxCell>"
            )

    for edge in edges:
        kind = edge.get("kind", "dependency")
        if kind == "dependency" and not show_dependencies:
            continue
        src_cid = id_map.get(edge["source"])
        tgt_cid = id_map.get(edge["target"])
        if not src_cid or not tgt_cid:
            continue

        eid = f"edge_{next_id}"
        next_id += 1
        label = edge.get("label", "")

        if kind == "inheritance":
            e_style = (
                f"endArrow=block;endFill=0;html=1;rounded=1;edgeStyle=orthogonalEdgeStyle;"
                f"strokeColor={inh_color};fontColor={inh_color};strokeWidth=1.6;"
            )
        elif kind == "implementation":
            e_style = (
                f"dashed=1;endArrow=block;endFill=0;html=1;rounded=1;edgeStyle=orthogonalEdgeStyle;"
                f"strokeColor={imp_color};fontColor={imp_color};strokeWidth=1.5;"
            )
        elif kind == "composition":
            e_style = (
                f"startArrow=diamondThin;startFill=1;endArrow=open;endFill=0;html=1;rounded=1;"
                f"edgeStyle=orthogonalEdgeStyle;strokeColor={comp_color};fontColor={comp_color};strokeWidth=1.5;"
            )
        else:
            e_style = (
                f"dashed=1;endArrow=open;endFill=0;html=1;rounded=1;edgeStyle=orthogonalEdgeStyle;"
                f"strokeColor={dep_color};fontColor={dep_color};strokeWidth=1.2;"
            )

        cells.append(
            f'<mxCell id="{eid}" value="{_xml_attr(label)}" style="{e_style}" edge="1" parent="1" source="{src_cid}" target="{tgt_cid}">'
            f'<mxGeometry relative="1" as="geometry"/>'
            f"</mxCell>"
        )

    cells_xml = "\n        ".join(cells)
    return (
        f'<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<mxfile host="AdiGraph" agent="AdiGraph 0.1.0" version="24.0.0">\n'
        f'  <diagram id="adigraph-architecture" name="AdiGraph Architecture">\n'
        f'    <mxGraphModel dx="1422" dy="794" grid="1" gridSize="10" guides="1" tooltips="1" '
        f'connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1600" pageHeight="1200" '
        f'background="{bg_color}">\n'
        f"      <root>\n"
        f"        {cells_xml}\n"
        f"      </root>\n"
        f"    </mxGraphModel>\n"
        f"  </diagram>\n"
        f"</mxfile>\n"
    )

"""Standalone single-file offline HTML Blueprint generator for AdiGraph."""

from __future__ import annotations

import base64
import json
import os
from pathlib import Path
from typing import Any

WEB_DIR = Path(__file__).resolve().parent.parent / "web"


def _read_web_text(rel_path: str) -> str:
    return (WEB_DIR / rel_path).read_text(encoding="utf-8")


def _read_logo_data_uri() -> str:
    logo_path = WEB_DIR / "logo.png"
    if not logo_path.exists():
        return ""
    encoded = base64.b64encode(logo_path.read_bytes()).decode("ascii")
    return f"data:image/png;base64,{encoded}"


def _safe_inline_json(obj: Any) -> str:
    """Serialize JSON safely for embedding inside an inline <script> tag."""
    return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")


def _safe_inline_js(js_source: str) -> str:
    return js_source.replace("</script>", "<\\/script>").replace("</SCRIPT>", "<\\/SCRIPT>")


def build_html_document(
    graph: dict[str, Any],
    *,
    mode: str = "static",
    title: str | None = None,
) -> str:
    """Build a self-contained offline HTML document containing the full AdiGraph Blueprint UI."""
    template = _read_web_text("template.html")
    app_css = _read_web_text("app.css")
    app_js = _safe_inline_js(_read_web_text("app.js"))
    cy_js = _safe_inline_js(_read_web_text("vendor/cytoscape.min.js"))
    mermaid_js = _safe_inline_js(_read_web_text("vendor/mermaid.min.js"))
    logo_uri = _read_logo_data_uri()

    repo_name = os.path.basename(graph.get("root", "").rstrip("/\\")) or "Architecture"
    page_title = title or f"AdiGraph // {repo_name} Blueprint"

    bootstrap = {
        "mode": mode,
        "graph": graph,
        "logoUri": logo_uri,
    }

    html_out = template
    replacements = {
        "{{TITLE}}": page_title,
        "{{LOGO_URI}}": logo_uri,
        "{{APP_CSS}}": app_css,
        "{{BOOTSTRAP_JSON}}": _safe_inline_json(bootstrap),
        "{{CYTOSCAPE_JS}}": cy_js,
        "{{MERMAID_JS}}": mermaid_js,
        "{{APP_JS}}": app_js,
    }
    for token, value in replacements.items():
        html_out = html_out.replace(token, value)

    return html_out


def write_html_blueprint(
    graph: dict[str, Any],
    output_path: str,
    *,
    mode: str = "static",
    title: str | None = None,
) -> str:
    """Write the standalone HTML blueprint to disk and return the resolved output path."""
    out_abs = os.path.abspath(output_path)
    os.makedirs(os.path.dirname(out_abs) or ".", exist_ok=True)
    html_doc = build_html_document(graph, mode=mode, title=title)
    with open(out_abs, "w", encoding="utf-8") as fh:
        fh.write(html_doc)
    return out_abs

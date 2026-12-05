"""Command-line interface for AdiGraph."""

from __future__ import annotations

import argparse
import json
import os
import sys
import webbrowser
from pathlib import Path

from . import __version__
from .exporters.drawio_exporter import generate_drawio_xml
from .exporters.html_exporter import write_html_blueprint
from .exporters.mermaid_exporter import generate_mermaid_diagram
from .registry import ScannerRegistry
from .server import _pick_folder_dialog, serve_blueprint


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="adigraph",
        description="AdiGraph — Generate interactive HTML blueprints, Draw.io diagrams, and Mermaid UML from source repositories.",
    )
    parser.add_argument(
        "target",
        nargs="?",
        default=None,
        help="Repository directory to scan. If omitted with --serve (or no args), opens folder picker or uses current directory.",
    )
    parser.add_argument(
        "-o",
        "--html",
        dest="html_out",
        default=None,
        help="Write a self-contained offline HTML blueprint to this file path.",
    )
    parser.add_argument(
        "--drawio",
        dest="drawio_out",
        default=None,
        help="Write a Draw.io (.drawio) UML diagram directly from the CLI.",
    )
    parser.add_argument(
        "--drawio-theme",
        choices=["light", "dark"],
        default="light",
        help="Theme for CLI --drawio export (default: light).",
    )
    parser.add_argument(
        "--mmd",
        dest="mmd_out",
        default=None,
        help="Write Mermaid classDiagram (.mmd) directly from the CLI.",
    )
    parser.add_argument(
        "--json",
        dest="json_out",
        default=None,
        help="Write Universal BlueprintGraph IR (.json) directly from the CLI.",
    )
    parser.add_argument(
        "--exclude",
        default="",
        help="Comma-separated directory names to exclude.",
    )
    parser.add_argument(
        "--lang",
        default="",
        help="Comma-separated language IDs to scan (default: all registered).",
    )
    parser.add_argument(
        "--serve",
        action="store_true",
        help="Launch local interactive web server with Rescan and Open Folder support.",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=0,
        help="Port for --serve mode (default: auto-select free port).",
    )
    parser.add_argument(
        "--open",
        dest="open_browser",
        action="store_true",
        help="Open the generated HTML blueprint (or --serve URL) in your default browser.",
    )
    parser.add_argument(
        "--no-open",
        dest="no_open",
        action="store_true",
        help="Do not automatically open a browser window.",
    )
    parser.add_argument(
        "--version",
        action="version",
        version=f"AdiGraph {__version__}",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    extra_excludes = {x.strip() for x in args.exclude.split(",") if x.strip()}
    languages = {x.strip().lower() for x in args.lang.split(",") if x.strip()} or None

    target = args.target
    if target is None:
        if len(sys.argv) == 1 and not any([args.html_out, args.drawio_out, args.mmd_out, args.json_out]):
            picked = _pick_folder_dialog(os.getcwd())
            target = picked or os.getcwd()
            args.serve = True
        else:
            target = os.getcwd()

    if not os.path.isdir(target):
        print(f"Error: directory not found: {target}", file=sys.stderr)
        return 1

    if args.serve:
        serve_blueprint(
            target,
            port=args.port,
            open_browser=not args.no_open,
            extra_excludes=extra_excludes,
            languages=languages,
        )
        return 0

    registry = ScannerRegistry()
    graph = registry.scan_repository(
        target,
        extra_excludes=extra_excludes,
        languages=languages,
    )

    any_explicit_output = any([args.html_out, args.drawio_out, args.mmd_out, args.json_out])
    repo_slug = Path(os.path.abspath(target)).name or "architecture"

    if not any_explicit_output:
        args.html_out = f"{repo_slug}-blueprint.html"

    if args.json_out:
        out_p = os.path.abspath(args.json_out)
        os.makedirs(os.path.dirname(out_p) or ".", exist_ok=True)
        with open(out_p, "w", encoding="utf-8") as fh:
            json.dump(graph, fh, indent=2, ensure_ascii=False)
        print(f"Wrote IR JSON: {out_p}")

    if args.mmd_out:
        out_p = os.path.abspath(args.mmd_out)
        os.makedirs(os.path.dirname(out_p) or ".", exist_ok=True)
        with open(out_p, "w", encoding="utf-8") as fh:
            fh.write(generate_mermaid_diagram(graph) + "\n")
        print(f"Wrote Mermaid: {out_p}")

    if args.drawio_out:
        out_p = os.path.abspath(args.drawio_out)
        os.makedirs(os.path.dirname(out_p) or ".", exist_ok=True)
        with open(out_p, "w", encoding="utf-8") as fh:
            fh.write(generate_drawio_xml(graph, theme=args.drawio_theme))
        print(f"Wrote Draw.io: {out_p}")

    if args.html_out:
        out_p = write_html_blueprint(graph, args.html_out, mode="static")
        stats = graph["stats"]
        print(
            f"Wrote HTML Blueprint: {out_p} "
            f"({stats['filesScanned']} files, {stats['nodeCount']} nodes, {stats['edgeCount']} edges)"
        )
        if args.open_browser and not args.no_open:
            webbrowser.open(Path(out_p).as_uri())

    return 0

"""Lightweight stdlib HTTP server for AdiGraph interactive mode (--serve)."""

from __future__ import annotations

import json
import os
import threading
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from .exporters.html_exporter import build_html_document
from .registry import ScannerRegistry


def _pick_folder_dialog(initial_dir: str) -> str | None:
    """Open a native OS folder picker using stdlib tkinter, if available."""
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        selected = filedialog.askdirectory(
            initialdir=initial_dir if os.path.isdir(initial_dir) else os.getcwd(),
            title="AdiGraph — Select Repository Folder to Blueprint",
        )
        root.destroy()
        return selected or None
    except Exception:
        return None


class _AppState:
    def __init__(
        self,
        root_dir: str,
        registry: ScannerRegistry,
        extra_excludes: set[str],
        languages: set[str] | None,
    ) -> None:
        self.lock = threading.Lock()
        self.root_dir = os.path.abspath(root_dir)
        self.registry = registry
        self.extra_excludes = extra_excludes
        self.languages = languages
        self.graph: dict[str, Any] = self.scan()

    def scan(self) -> dict[str, Any]:
        return self.registry.scan_repository(
            self.root_dir,
            extra_excludes=self.extra_excludes,
            languages=self.languages,
        )


def serve_blueprint(
    root_dir: str,
    *,
    host: str = "127.0.0.1",
    port: int = 0,
    open_browser: bool = True,
    extra_excludes: set[str] | None = None,
    languages: set[str] | None = None,
) -> None:
    """Start AdiGraph's local interactive HTTP server."""
    registry = ScannerRegistry()
    state = _AppState(
        root_dir=root_dir,
        registry=registry,
        extra_excludes=extra_excludes or set(),
        languages=languages,
    )

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            return

        def _send(self, status: int, content_type: str, body: bytes) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            if self.path in ("/", "/index.html"):
                with state.lock:
                    html = build_html_document(state.graph, mode="server")
                self._send(HTTPStatus.OK, "text/html; charset=utf-8", html.encode("utf-8"))
            elif self.path == "/api/export-html":
                with state.lock:
                    html = build_html_document(state.graph, mode="static")
                self._send(HTTPStatus.OK, "text/html; charset=utf-8", html.encode("utf-8"))
            elif self.path == "/api/graph":
                with state.lock:
                    payload = json.dumps(state.graph, ensure_ascii=False).encode("utf-8")
                self._send(HTTPStatus.OK, "application/json; charset=utf-8", payload)
            else:
                self._send(HTTPStatus.NOT_FOUND, "text/plain; charset=utf-8", b"Not Found")

        def do_POST(self) -> None:
            if self.path == "/api/rescan":
                try:
                    with state.lock:
                        state.graph = state.scan()
                        payload = json.dumps(state.graph, ensure_ascii=False).encode("utf-8")
                    self._send(HTTPStatus.OK, "application/json; charset=utf-8", payload)
                except Exception as exc:
                    err = json.dumps({"error": str(exc)}).encode("utf-8")
                    self._send(HTTPStatus.INTERNAL_SERVER_ERROR, "application/json", err)
            elif self.path == "/api/pick-folder":
                selected = _pick_folder_dialog(state.root_dir)
                if not selected:
                    self._send(HTTPStatus.OK, "application/json", b'{"cancelled":true}')
                    return
                try:
                    with state.lock:
                        state.root_dir = os.path.abspath(selected)
                        state.graph = state.scan()
                        payload = json.dumps(state.graph, ensure_ascii=False).encode("utf-8")
                    self._send(HTTPStatus.OK, "application/json; charset=utf-8", payload)
                except Exception as exc:
                    err = json.dumps({"error": str(exc)}).encode("utf-8")
                    self._send(HTTPStatus.INTERNAL_SERVER_ERROR, "application/json", err)
            else:
                self._send(HTTPStatus.NOT_FOUND, "text/plain; charset=utf-8", b"Not Found")

    server = ThreadingHTTPServer((host, port), Handler)
    actual_port = server.server_address[1]
    url = f"http://{host}:{actual_port}/"
    print(f"AdiGraph Studio running at {url}")
    print(f"Scanning root: {state.root_dir}")
    print("Press Ctrl+C to stop.")

    if open_browser:
        threading.Timer(0.25, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nAdiGraph stopped.")
    finally:
        server.server_close()

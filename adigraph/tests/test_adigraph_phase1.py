"""Phase 1 tests for AdiGraph scanner, exporters, and CLI."""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
ADIGRAPH_DIR = Path(__file__).resolve().parents[1]
COMPLEX_LAB = ROOT_DIR / "complex_oop_lab"

sys.path.insert(0, str(ADIGRAPH_DIR))

from adigraph.cli import main as cli_main
from adigraph.exporters.drawio_exporter import generate_drawio_xml
from adigraph.exporters.html_exporter import build_html_document
from adigraph.exporters.mermaid_exporter import generate_mermaid_diagram
from adigraph.registry import scan_repository


class TestAdiGraphPhase1(unittest.TestCase):
    def test_scan_complex_oop_lab_universal_ir(self) -> None:
        self.assertTrue(COMPLEX_LAB.is_dir(), f"Missing fixture: {COMPLEX_LAB}")
        graph = scan_repository(str(COMPLEX_LAB))

        self.assertEqual(graph["schemaVersion"], "1.0")
        self.assertEqual(graph["languages"], ["python"])
        self.assertEqual(graph["stats"]["filesScanned"], 17)
        self.assertEqual(graph["stats"]["nodeCount"], 35)
        self.assertGreaterEqual(graph["stats"]["edgeCount"], 75)
        self.assertGreaterEqual(graph["stats"]["multiInheritanceCount"], 4)

        sample_node = graph["nodes"][0]
        self.assertIn("language", sample_node)
        self.assertIn("kind", sample_node)
        self.assertIn("metrics", sample_node)
        self.assertIn("fanIn", sample_node["metrics"])
        self.assertIn("fanOut", sample_node["metrics"])

        edge_kinds = {e["kind"] for e in graph["edges"]}
        self.assertIn("inheritance", edge_kinds)
        self.assertIn("composition", edge_kinds)

    def test_drawio_exporter_valid_xml(self) -> None:
        graph = scan_repository(str(COMPLEX_LAB))
        for theme in ("light", "dark"):
            xml_str = generate_drawio_xml(graph, theme=theme, group_by_package=True)
            root = ET.fromstring(xml_str)
            self.assertEqual(root.tag, "mxfile")
            cells = root.findall(".//mxCell")
            vertex_cells = [c for c in cells if c.get("vertex") == "1"]
            edge_cells = [c for c in cells if c.get("edge") == "1"]
            self.assertGreaterEqual(len(vertex_cells), 35)
            self.assertGreaterEqual(len(edge_cells), 50)

    def test_mermaid_exporter(self) -> None:
        graph = scan_repository(str(COMPLEX_LAB))
        mmd = generate_mermaid_diagram(graph)
        self.assertTrue(mmd.startswith("classDiagram"))
        self.assertIn("FusionSensor", mmd)
        self.assertIn("<|--", mmd)

    def test_html_exporter_self_contained(self) -> None:
        graph = scan_repository(str(COMPLEX_LAB))
        html_doc = build_html_document(graph, mode="static")
        self.assertIn("<!DOCTYPE html>", html_doc)
        self.assertIn("adigraph-bootstrap", html_doc)
        self.assertIn("FusionSensor", html_doc)
        self.assertIn("exportDrawioXml", html_doc)
        self.assertIn("buildPdfFromJpegDataUrl", html_doc)
        self.assertIn("data:image/png;base64,", html_doc)
        self.assertNotIn("{{BOOTSTRAP_JSON}}", html_doc)
        self.assertNotIn("{{CYTOSCAPE_JS}}", html_doc)

    def test_cli_generates_all_outputs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            html_out = os.path.join(tmp, "bp.html")
            drawio_out = os.path.join(tmp, "bp.drawio")
            mmd_out = os.path.join(tmp, "bp.mmd")
            json_out = os.path.join(tmp, "bp.json")

            rc = cli_main(
                [
                    str(COMPLEX_LAB),
                    "--html",
                    html_out,
                    "--drawio",
                    drawio_out,
                    "--mmd",
                    mmd_out,
                    "--json",
                    json_out,
                    "--no-open",
                ]
            )
            self.assertEqual(rc, 0)
            for path in (html_out, drawio_out, mmd_out, json_out):
                self.assertTrue(os.path.isfile(path), f"Missing output: {path}")
                self.assertGreater(os.path.getsize(path), 100)


if __name__ == "__main__":
    unittest.main()

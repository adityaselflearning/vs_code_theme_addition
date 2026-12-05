# AdiGraph

Standalone multi-language architecture blueprint studio. Scans codebases into a Universal `BlueprintGraph` IR and generates a self-contained offline HTML Blueprint with built-in **Draw.io (`.drawio`)**, **PNG**, **JPEG**, **PDF**, **SVG**, and **Mermaid (`.mmd`)** exports.

## Quick Start

```powershell
# From the adigraph/ folder (zero third-party dependencies in Phase 1)
python -m adigraph "..\complex_oop_lab" -o blueprint.html --open

# Or start the interactive local studio (with Rescan & Open Folder)
python -m adigraph "..\complex_oop_lab" --serve

# Direct CLI exports
python -m adigraph "..\complex_oop_lab" --drawio arch.drawio --drawio-theme light --mmd arch.mmd --json arch.json
```

### Optional editable install (`adigraph` command)
```powershell
pip install --no-build-isolation -e .
adigraph ..\complex_oop_lab --open
```

## Phase 1 Features
- **Universal Multi-Language IR (`schemaVersion: 1.0`)**: Language-agnostic `nodes`, `edges`, `packages`, `stereotypes`, `metrics` (`loc`, `fanIn`, `fanOut`).
- **Python 3 AST Adapter**: Deterministic scanning for classes, ABCs, Protocols, Enums, Exceptions, dataclasses, multiple inheritance, composition, and dependencies.
- **Self-Contained Offline HTML Blueprint**: Single `.html` file containing the graph JSON, Cytoscape, Mermaid, and exporter engines.
- **Built-in Browser Exports**:
  - **Draw.io (`.drawio`)**: Preserves live Cytoscape coordinates with Clean Light or Nocturne Dark themes, UML class compartments, package containers, and typed UML arrows.
  - **PNG & JPEG**: High-resolution raster export from both Interactive Graph and Mermaid UML tabs.
  - **PDF (`.pdf`)**: Direct `.pdf` binary download (zero external dependencies) plus Print / Vector PDF (`Ctrl+P`).
  - **Mermaid (`.mmd`), Markdown (`.md`), SVG (`.svg`), IR JSON (`.json`), Standalone HTML (`.html`)**.

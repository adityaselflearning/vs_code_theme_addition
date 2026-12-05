import * as path from 'path';
import * as vscode from 'vscode';
import {
  AstGraph,
  filterGraph,
  generateMermaidClassDiagram,
  UmlFilterOptions,
} from '../uml/mermaidGenerator';

export class BlueprintPanel {
  public static currentPanel: BlueprintPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private graph: AstGraph;
  private initialFocusClassId: string | null;
  private onRescanRequested: () => Promise<AstGraph | undefined>;
  private disposables: vscode.Disposable[] = [];

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    graph: AstGraph,
    initialFocusClassId: string | null,
    onRescanRequested: () => Promise<AstGraph | undefined>
  ) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.graph = graph;
    this.initialFocusClassId = initialFocusClassId;
    this.onRescanRequested = onRescanRequested;

    this.panel.webview.html = this.getHtml();
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.panel.webview.onDidReceiveMessage(
      async (msg) => {
        switch (msg.type) {
          case 'ready': {
            this.postInit();
            break;
          }
          case 'applyFilters': {
            const options = msg.options as UmlFilterOptions;
            const filtered = filterGraph(this.graph, options);
            const mermaidCode = generateMermaidClassDiagram(this.graph, options);
            this.panel.webview.postMessage({
              type: 'stateUpdate',
              filtered,
              mermaidCode,
            });
            break;
          }
          case 'openLocation': {
            const fileUri = vscode.Uri.file(msg.file as string);
            const line = Math.max(0, Number(msg.line || 1) - 1);
            const doc = await vscode.workspace.openTextDocument(fileUri);
            const editor = await vscode.window.showTextDocument(doc, {
              viewColumn: vscode.ViewColumn.One,
              preserveFocus: false,
            });
            const pos = new vscode.Position(line, 0);
            editor.selection = new vscode.Selection(pos, pos);
            editor.revealRange(
              new vscode.Range(pos, pos),
              vscode.TextEditorRevealType.InCenter
            );
            break;
          }
          case 'copyText': {
            await vscode.env.clipboard.writeText(String(msg.text || ''));
            this.panel.webview.postMessage({
              type: 'toast',
              message: 'Copied to clipboard',
            });
            break;
          }
          case 'exportFile': {
            const ext = String(msg.ext || 'mmd');
            const defaultUri = vscode.Uri.file(
              path.join(this.graph.root, `architecture.${ext}`)
            );
            const saveUri = await vscode.window.showSaveDialog({
              defaultUri,
              filters: { [ext.toUpperCase()]: [ext] },
            });
            if (saveUri) {
              await vscode.workspace.fs.writeFile(
                saveUri,
                Buffer.from(String(msg.content || ''), 'utf8')
              );
              this.panel.webview.postMessage({
                type: 'toast',
                message: `Saved ${path.basename(saveUri.fsPath)}`,
              });
            }
            break;
          }
          case 'rescan': {
            const updated = await this.onRescanRequested();
            if (updated) {
              this.graph = updated;
              this.postInit();
              this.panel.webview.postMessage({
                type: 'toast',
                message: `Rescanned ${updated.stats.classCount} classes`,
              });
            }
            break;
          }
        }
      },
      null,
      this.disposables
    );
  }

  public static createOrShow(
    extensionUri: vscode.Uri,
    graph: AstGraph,
    initialFocusClassId: string | null,
    onRescanRequested: () => Promise<AstGraph | undefined>
  ): void {
    const column = vscode.ViewColumn.Beside;

    if (BlueprintPanel.currentPanel) {
      BlueprintPanel.currentPanel.graph = graph;
      BlueprintPanel.currentPanel.initialFocusClassId = initialFocusClassId;
      BlueprintPanel.currentPanel.onRescanRequested = onRescanRequested;
      BlueprintPanel.currentPanel.panel.reveal(column);
      BlueprintPanel.currentPanel.postInit();
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      'adiarchStudioBlueprint',
      'AdiArch Studio // Python UML Blueprint',
      column,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
      }
    );

    BlueprintPanel.currentPanel = new BlueprintPanel(
      panel,
      extensionUri,
      graph,
      initialFocusClassId,
      onRescanRequested
    );
  }

  private postInit(): void {
    this.panel.webview.postMessage({
      type: 'init',
      graph: this.graph,
      initialFocusClassId: this.initialFocusClassId,
    });
  }

  private getHtml(): string {
    const webview = this.panel.webview;
    const cssUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'blueprint.css')
    );
    const jsUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'blueprint.js')
    );
    const cyUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'vendor', 'cytoscape.min.js')
    );
    const mermaidUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'vendor', 'mermaid.min.js')
    );
    const logoUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'logo.png')
    );

    const nonce = getNonce();

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} data:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AdiArch Studio — Python UML Blueprint</title>
  <link rel="stylesheet" href="${cssUri}" />
</head>
<body>
  <div class="hud-shell">
    <div class="hud-topbar">
      <div class="hud-brand">
        <img src="${logoUri}" class="brand-logo" alt="AdiArch Studios" />
        <span class="hud-title">ADIARCH STUDIO // PYTHON OOP BLUEPRINT</span>
        <div class="hud-stats" id="hudStats"></div>
      </div>
      <div class="hud-tabs">
        <button id="tabGraph" class="active">Interactive Graph</button>
        <button id="tabMermaid">Mermaid UML</button>
        <button id="btnRescan" class="amber">Rescan AST</button>
      </div>
    </div>

    <div class="hud-controls">
      <div class="control-group">
        <input type="text" id="searchInput" placeholder="Search class, module, docstring..." style="width:210px;" />
      </div>
      <div class="control-group">
        <select id="packageFilter"><option value="all">All Packages</option></select>
      </div>
      <div class="control-group">
        <select id="layoutSelect" title="Graph Layout">
          <option value="cose">Layout: Constellation</option>
          <option value="breadthfirst">Layout: OOP Hierarchy</option>
          <option value="concentric">Layout: Concentric</option>
        </select>
      </div>
      <div class="control-group">
        <select id="hopDepth" title="Neighborhood Focus Depth">
          <option value="0">Scope: Full View</option>
          <option value="1">Focus: 1-Hop</option>
          <option value="2">Focus: 2-Hop</option>
        </select>
      </div>
      <label class="toggle"><input type="checkbox" id="chkGroupPkg" checked /> Packages</label>
      <label class="toggle"><input type="checkbox" id="chkShowDeps" checked /> Dependencies</label>
      <label class="toggle"><input type="checkbox" id="chkHideDunder" checked /> Hide Dunders</label>
      <label class="toggle"><input type="checkbox" id="chkHidePrivate" /> Hide Private</label>
      <label class="toggle"><input type="checkbox" id="chkShowExternal" /> External Bases</label>
      <button id="btnFit">Fit</button>
      <button id="btnClearFocus">Reset</button>
    </div>

    <div class="hud-main">
      <div class="canvas-area">
        <div id="graphPane" class="view-pane active">
          <div class="graph-watermark">
            <img src="${logoUri}" alt="" />
          </div>
          <div id="cy"></div>
          <div class="graph-overlay">
            <span class="legend-item"><span class="legend-swatch" style="background:#ff4d6d;"></span>Inherits (--|&gt;)</span>
            <span class="legend-item"><span class="legend-swatch" style="background:#00f0ff;"></span>Composes (*--)</span>
            <span class="legend-item"><span class="legend-swatch" style="background:#ffb84d;"></span>Depends (--&gt;)</span>
            <span class="legend-item" style="color:#6f8fb3;">Scroll: Zoom · Drag: Pan · Click: Inspect · Double-click: Open Code</span>
          </div>
          <div class="graph-nav-dock">
            <button id="btnCyZoomOut" title="Zoom Out (-)">-</button>
            <button id="btnCyZoomReset" title="Reset Zoom to 100% (1)">100%</button>
            <button id="btnCyZoomIn" title="Zoom In (+)">+</button>
            <button id="btnCyFit" title="Fit All Nodes (0)">Fit</button>
            <button id="btnCyCenterSel" title="Center Selected Class">Center</button>
          </div>
        </div>

        <div id="mermaidPane" class="view-pane">
          <div class="mermaid-toolbar">
            <div class="control-group">
              <button id="btnZoomOut">-</button>
              <button id="btnZoomReset">100%</button>
              <button id="btnZoomIn">+</button>
            </div>
            <div class="control-group">
              <button id="btnToggleCode">Toggle .mmd Syntax</button>
              <button id="btnCopyMmd">Copy .mmd</button>
              <button id="btnSaveMmd">Save .mmd</button>
              <button id="btnSaveMd">Save .md</button>
              <button id="btnExportSvg" class="amber">Export .svg</button>
            </div>
          </div>
          <div class="mermaid-split">
            <div class="mermaid-render-wrap" id="mermaidRenderWrap"></div>
            <div class="mermaid-code-wrap hidden" id="mermaidCodeWrap">
              <textarea id="mermaidCodeArea" readonly></textarea>
            </div>
          </div>
        </div>
      </div>

      <aside id="inspector" class="inspector collapsed">
        <div class="inspector-header">
          <strong id="inspTitle" style="color:#00f0ff;font-size:13px;">Class</strong>
          <button id="btnCloseInsp">✕</button>
        </div>
        <div id="inspBody" class="inspector-body"></div>
      </aside>
    </div>
  </div>

  <div id="toast" class="toast"></div>

  <script nonce="${nonce}" src="${cyUri}"></script>
  <script nonce="${nonce}" src="${mermaidUri}"></script>
  <script nonce="${nonce}" src="${jsUri}"></script>
</body>
</html>`;
  }

  public dispose(): void {
    BlueprintPanel.currentPanel = undefined;
    this.panel.dispose();
    while (this.disposables.length) {
      const d = this.disposables.pop();
      if (d) {
        d.dispose();
      }
    }
  }
}

function getNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

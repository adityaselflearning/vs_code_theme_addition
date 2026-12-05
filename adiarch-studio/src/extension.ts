import * as path from 'path';
import * as vscode from 'vscode';
import { runPythonAstScan } from './ast/pythonAstRunner';
import { AstGraph, generateMermaidClassDiagram } from './uml/mermaidGenerator';
import { BlueprintPanel } from './webview/blueprintPanel';

export function activate(context: vscode.ExtensionContext) {
  // 1. Permanent Name Badge in the Footer (Bottom-Left)
  const nameBadge = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    1000
  );
  nameBadge.text = '$(sparkle) ADITYA // ADIARCH.ONLINE';
  nameBadge.tooltip = 'AdiArch Studio Active';
  nameBadge.color = '#00f0ff';
  nameBadge.show();

  // 2. Live Telemetry Readout in the Footer (Bottom-Right)
  const telemetryBadge = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100
  );
  telemetryBadge.color = '#ffb84d';

  // 2b. Quick-Launch Button for Python UML Blueprint
  const blueprintBadge = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    101
  );
  blueprintBadge.text = '$(type-hierarchy) BLUEPRINT';
  blueprintBadge.tooltip = 'Open AdiArch Studio Python OOP Blueprint';
  blueprintBadge.color = '#00f0ff';
  blueprintBadge.command = 'adiarch.openBlueprint';
  blueprintBadge.show();

  // 3. Sci-Fi HUD Decoration for Python functions/classes & text headers
  const hudNodeDecoration = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: 'rgba(0, 240, 255, 0.06)',
    borderWidth: '0 0 0 3px',
    borderStyle: 'solid',
    borderColor: '#00f0ff',
    after: {
      contentText: '   ⟨ NODE ⟩',
      color: 'rgba(0, 240, 255, 0.45)',
      fontStyle: 'italic',
    },
  });

  function updateHud(editor: vscode.TextEditor | undefined) {
    if (!editor) {
      telemetryBadge.hide();
      return;
    }

    const doc = editor.document;
    const lang = doc.languageId;

    // Apply specialized HUD mode to Python and Plain Text files
    if (lang !== 'python' && lang !== 'plaintext') {
      telemetryBadge.text = `$(terminal) STANDBY [${lang.toUpperCase()}]`;
      telemetryBadge.show();
      editor.setDecorations(hudNodeDecoration, []);
      return;
    }

    const lines = doc.lineCount;
    const chars = doc.getText().length;
    const modeLabel = lang === 'python' ? 'PY-CORE' : 'TXT-STREAM';
    telemetryBadge.text = `$(pulse) ${modeLabel} | LN:${lines} | CH:${chars}`;
    telemetryBadge.show();

    // Match Python defs/classes or ALL-CAPS/Markdown-style headers in .txt files
    const targetRegex =
      lang === 'python'
        ? /^\s*(async\s+def|def|class)\s+\w+/gm
        : /^([A-Z0-9\s]{4,}|#{1,3}\s+.+)$/gm;

    const text = doc.getText();
    const decorations: vscode.DecorationOptions[] = [];
    let match: RegExpExecArray | null;

    while ((match = targetRegex.exec(text)) !== null) {
      const startPos = doc.positionAt(match.index);
      const line = doc.lineAt(startPos.line);
      decorations.push({ range: line.range });
    }

    editor.setDecorations(hudNodeDecoration, decorations);
  }

  // Run immediately for the currently open file
  updateHud(vscode.window.activeTextEditor);

  // Update dynamically when switching tabs or editing text
  const onEditorChange = vscode.window.onDidChangeActiveTextEditor(updateHud);
  const onDocChange = vscode.workspace.onDidChangeTextDocument((event) => {
    const active = vscode.window.activeTextEditor;
    if (active && event.document === active.document) {
      updateHud(active);
    }
  });

  async function resolveTargetDirectory(folderUri?: vscode.Uri): Promise<string | undefined> {
    if (folderUri && folderUri.fsPath) {
      return folderUri.fsPath;
    }
    const activeEditor = vscode.window.activeTextEditor;
    if (activeEditor) {
      const wsFolder = vscode.workspace.getWorkspaceFolder(activeEditor.document.uri);
      if (wsFolder) {
        return wsFolder.uri.fsPath;
      }
      if (activeEditor.document.uri.scheme === 'file') {
        return path.dirname(activeEditor.document.uri.fsPath);
      }
    }
    const folders = vscode.workspace.workspaceFolders;
    if (folders && folders.length === 1) {
      return folders[0].uri.fsPath;
    }
    if (folders && folders.length > 1) {
      const picked = await vscode.window.showWorkspaceFolderPick({
        placeHolder: 'Select Python repository folder to scan',
      });
      return picked?.uri.fsPath;
    }
    const selected = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: false,
      openLabel: 'Scan Python Folder',
    });
    return selected?.[0]?.fsPath;
  }

  async function scanWithProgress(targetDir: string): Promise<AstGraph | undefined> {
    try {
      return await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `AdiArch Studio: Scanning Python AST in ${path.basename(targetDir)}...`,
          cancellable: false,
        },
        () => runPythonAstScan(context.extensionPath, targetDir)
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`AdiArch Studio scan failed: ${message}`);
      return undefined;
    }
  }

  const openBlueprintCmd = vscode.commands.registerCommand(
    'adiarch.openBlueprint',
    async (folderUri?: vscode.Uri) => {
      const targetDir = await resolveTargetDirectory(folderUri);
      if (!targetDir) {
        return;
      }
      const graph = await scanWithProgress(targetDir);
      if (!graph) {
        return;
      }
      BlueprintPanel.createOrShow(context.extensionUri, graph, null, () =>
        scanWithProgress(targetDir)
      );
    }
  );

  const openBlueprintForFileCmd = vscode.commands.registerCommand(
    'adiarch.openBlueprintForFile',
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'python') {
        vscode.window.showInformationMessage(
          'Open a Python (.py) file to inspect it in the UML Blueprint.'
        );
        return;
      }
      const targetDir = await resolveTargetDirectory();
      if (!targetDir) {
        return;
      }
      const graph = await scanWithProgress(targetDir);
      if (!graph) {
        return;
      }

      const activePath = path.resolve(editor.document.uri.fsPath).toLowerCase();
      const cursorLine = editor.selection.active.line + 1;
      const inFile = graph.classes.filter(
        (c) => path.resolve(c.absPath).toLowerCase() === activePath
      );

      let focusId: string | null = null;
      const atCursor = inFile.find(
        (c) => cursorLine >= c.line && cursorLine <= c.endLine
      );
      if (atCursor) {
        focusId = atCursor.id;
      } else if (inFile.length > 0) {
        focusId = inFile[0].id;
      }

      BlueprintPanel.createOrShow(context.extensionUri, graph, focusId, () =>
        scanWithProgress(targetDir)
      );
    }
  );

  const exportMermaidCmd = vscode.commands.registerCommand(
    'adiarch.exportMermaid',
    async (folderUri?: vscode.Uri) => {
      const targetDir = await resolveTargetDirectory(folderUri);
      if (!targetDir) {
        return;
      }
      const graph = await scanWithProgress(targetDir);
      if (!graph) {
        return;
      }

      const mmd = generateMermaidClassDiagram(graph, {
        packageFilter: 'all',
        searchQuery: '',
        focusClassId: null,
        hopDepth: 0,
        hidePrivate: false,
        hideDunder: true,
        showDependencies: true,
        showExternalBases: false,
        groupByPackage: true,
      });

      const doc = await vscode.workspace.openTextDocument({
        content: mmd,
        language: 'mermaid',
      });
      await vscode.window.showTextDocument(doc);
    }
  );

  context.subscriptions.push(
    nameBadge,
    telemetryBadge,
    blueprintBadge,
    hudNodeDecoration,
    onEditorChange,
    onDocChange,
    openBlueprintCmd,
    openBlueprintForFileCmd,
    exportMermaidCmd
  );
}

export function deactivate() {}

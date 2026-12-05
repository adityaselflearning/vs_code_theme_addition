# Project VS Code Extension — Agent CLI Execution Plan

## Objective
Build, compile, package into a `.vsix` file, and locally install a custom VS Code extension named **HUD Coder Interface** (`hud-coder-theme`).

The extension upgrades the native VS Code editor with:
1. A sci-fi dark HUD color theme (**Stark HUD Dark**) tailored for Python and plain text files.
2. A permanent personalized name badge in the bottom-left footer (`StatusBarItem`).
3. A live file telemetry readout in the bottom-right footer (`PY-CORE` / `TXT-STREAM`, line count, character count).
4. Live HUD line decorations highlighting Python functions/classes and plain text section headers.

---

## Configuration Variables (Update Before Execution)
- **`USER_DISPLAY_NAME`**: Replace `YOUR_NAME` in `src/extension.ts` with the desired name to display in the footer.
- **`PROJECT_DIR`**: `./hud-coder-theme`

---

## Step 1: Verify Prerequisites
Run the following commands to confirm Node.js, npm, and the VS Code CLI are available:

```bash
node -v
npm -v
code --version
```

*If `code` is not found in PATH, proceed with building the `.vsix` file and note that Step 9 must be done via the VS Code UI.*

---

## Step 2: Initialize Project Directory Structure
Create the workspace and required subdirectories without using interactive prompts:

```bash
mkdir -p hud-coder-theme/src hud-coder-theme/themes
cd hud-coder-theme
```

Expected directory layout after all files are created:
```text
hud-coder-theme/
├── .vscodeignore
├── README.md
├── package.json
├── tsconfig.json
├── src/
│   └── extension.ts
└── themes/
    └── stark-hud-color-theme.json
```

---

## Step 3: Create `package.json`
Write the following exact content to `hud-coder-theme/package.json`:

```json
{
  "name": "hud-coder-theme",
  "displayName": "HUD Coder Interface",
  "description": "Sci-fi HUD dark color theme, personalized footer badge, and live Python/Text editor decorations.",
  "version": "0.0.1",
  "publisher": "local-dev",
  "engines": {
    "vscode": "^1.85.0"
  },
  "categories": [
    "Themes",
    "Other"
  ],
  "activationEvents": [
    "onStartupFinished"
  ],
  "main": "./out/extension.js",
  "contributes": {
    "themes": [
      {
        "label": "Stark HUD Dark",
        "uiTheme": "vs-dark",
        "path": "./themes/stark-hud-color-theme.json"
      }
    ]
  },
  "scripts": {
    "vscode:prepublish": "npm run compile",
    "compile": "tsc -p ./",
    "watch": "tsc -watch -p ./"
  },
  "devDependencies": {
    "@types/node": "^20.11.0",
    "@types/vscode": "^1.85.0",
    "typescript": "^5.4.0"
  }
}
```

---

## Step 4: Create `tsconfig.json`
Write the following exact content to `hud-coder-theme/tsconfig.json`:

```json
{
  "compilerOptions": {
    "module": "CommonJS",
    "target": "ES2022",
    "outDir": "out",
    "lib": [
      "ES2022"
    ],
    "sourceMap": true,
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "exclude": [
    "node_modules",
    ".vscode-test"
  ]
}
```

---

## Step 5: Create `README.md` and `.vscodeignore`
Write the following content to `hud-coder-theme/README.md` (required so `@vscode/vsce` does not reject the build):

```markdown
# HUD Coder Interface

Custom sci-fi HUD theme, personalized footer badge, and live editor decorations for Python and Plain Text files in VS Code.

## Activation
1. Install the `.vsix` file.
2. Open Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).
3. Run **Preferences: Color Theme** and select **Stark HUD Dark**.
```

Write the following content to `hud-coder-theme/.vscodeignore`:

```text
.vscode/**
src/**
tsconfig.json
**/*.ts
**/*.map
node_modules/**
```

---

## Step 6: Create the Color Theme File
Write the following exact content to `hud-coder-theme/themes/stark-hud-color-theme.json`:

```json
{
  "name": "Stark HUD Dark",
  "type": "dark",
  "colors": {
    "editor.background": "#070b14",
    "editor.foreground": "#d6ecff",
    "editorCursor.foreground": "#00f0ff",
    "editor.lineHighlightBackground": "#0d1b2e",
    "editor.lineHighlightBorder": "#00f0ff33",
    "editor.selectionBackground": "#00f0ff30",
    "editorLineNumber.foreground": "#2b4b6f",
    "editorLineNumber.activeForeground": "#00f0ff",
    "sideBar.background": "#05080f",
    "sideBar.border": "#00f0ff22",
    "activityBar.background": "#05080f",
    "activityBar.foreground": "#00f0ff",
    "statusBar.background": "#050912",
    "statusBar.foreground": "#00f0ff",
    "statusBar.border": "#00f0ff44",
    "tab.activeBackground": "#0b1424",
    "tab.activeBorderTop": "#00f0ff",
    "tab.inactiveBackground": "#05080f"
  },
  "tokenColors": [
    {
      "scope": [
        "comment",
        "punctuation.definition.comment"
      ],
      "settings": {
        "foreground": "#46688a",
        "fontStyle": "italic"
      }
    },
    {
      "scope": [
        "keyword",
        "storage.type",
        "keyword.control.python"
      ],
      "settings": {
        "foreground": "#00f0ff",
        "fontStyle": "bold"
      }
    },
    {
      "scope": [
        "entity.name.function",
        "support.function.builtin.python"
      ],
      "settings": {
        "foreground": "#ffb84d"
      }
    },
    {
      "scope": [
        "entity.name.class",
        "entity.name.type"
      ],
      "settings": {
        "foreground": "#ff4d6d",
        "fontStyle": "bold"
      }
    },
    {
      "scope": [
        "string"
      ],
      "settings": {
        "foreground": "#7dffb3"
      }
    },
    {
      "scope": [
        "constant.numeric",
        "constant.language"
      ],
      "settings": {
        "foreground": "#c792ea"
      }
    }
  ]
}
```

---

## Step 7: Create `src/extension.ts`
Write the following exact content to `hud-coder-theme/src/extension.ts` (replace `YOUR_NAME` with the user's actual name):

```ts
import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext) {
  // 1. Permanent Name Badge in the Footer (Bottom-Left)
  const nameBadge = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    1000
  );
  nameBadge.text = '$(sparkle) YOUR_NAME // SYS.ONLINE';
  nameBadge.tooltip = 'Custom HUD Interface Active';
  nameBadge.color = '#00f0ff';
  nameBadge.show();

  // 2. Live Telemetry Readout in the Footer (Bottom-Right)
  const telemetryBadge = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100
  );
  telemetryBadge.color = '#ffb84d';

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
      fontStyle: 'italic'
    }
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

  context.subscriptions.push(
    nameBadge,
    telemetryBadge,
    hudNodeDecoration,
    onEditorChange,
    onDocChange
  );
}

export function deactivate() {}
```

---

## Step 8: Install Dependencies, Compile, and Package `.vsix`
Execute the following commands inside `hud-coder-theme/`:

```bash
npm install
npm run compile
npx --yes @vscode/vsce package --allow-missing-repository
```

**Verification:** Confirm that `out/extension.js` and `hud-coder-theme-0.0.1.vsix` exist in `hud-coder-theme/`.

---

## Step 9: Install the `.vsix` Extension in VS Code
Run the following command to install the packaged extension:

```bash
code --install-extension hud-coder-theme-0.0.1.vsix --force
```

**Verification:** Confirm `local-dev.hud-coder-theme` appears in the installed extensions list:

```bash
code --list-extensions | grep hud-coder-theme
```

---

## Step 10: Post-Install Activation (User Action)
1. Restart or reload VS Code (`Ctrl+Shift+P` / `Cmd+Shift+P` -> **Developer: Reload Window**).
2. Open Command Palette -> **Preferences: Color Theme** -> select **Stark HUD Dark**.
3. Open any `.py` or `.txt` file to verify:
   - Your name badge appears in the bottom-left status bar.
   - Live `PY-CORE` or `TXT-STREAM` telemetry appears in the bottom-right status bar.
   - Python `def`/`class` lines and `.txt` headers display the cyan left accent bar and `⟨ NODE ⟩` tag.
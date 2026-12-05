import { execFile } from 'child_process';
import * as path from 'path';
import * as vscode from 'vscode';
import { AstGraph } from '../uml/mermaidGenerator';

function execFileAsync(
  command: string,
  args: string[],
  cwd: string
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        cwd,
        maxBuffer: 25 * 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`${command} failed: ${stderr || error.message}`));
          return;
        }
        resolve({ stdout, stderr });
      }
    );
  });
}

async function resolvePythonCommand(cwd: string): Promise<string> {
  const configured = vscode.workspace
    .getConfiguration('adiarch')
    .get<string>('pythonPath', '')
    .trim();

  const candidates = configured
    ? [configured]
    : process.platform === 'win32'
      ? ['python', 'py', 'python3']
      : ['python3', 'python'];

  for (const cmd of candidates) {
    try {
      await execFileAsync(cmd, ['--version'], cwd);
      return cmd;
    } catch {
      // Try next candidate
    }
  }

  throw new Error(
    'Python 3 interpreter not found. Set "adiarch.pythonPath" in VS Code Settings.'
  );
}

export async function runPythonAstScan(
  extensionPath: string,
  targetDir: string
): Promise<AstGraph> {
  const scannerScript = path.join(extensionPath, 'python', 'ast_scanner.py');
  const pythonCmd = await resolvePythonCommand(targetDir);

  const excludePatterns = vscode.workspace
    .getConfiguration('adiarch')
    .get<string[]>('excludePatterns', []);

  const args = [scannerScript, targetDir];
  if (excludePatterns.length > 0) {
    args.push('--exclude', excludePatterns.join(','));
  }

  const { stdout } = await execFileAsync(pythonCmd, args, targetDir);
  const parsed = JSON.parse(stdout) as AstGraph & { error?: string };

  if (parsed.error) {
    throw new Error(parsed.error);
  }

  return parsed;
}

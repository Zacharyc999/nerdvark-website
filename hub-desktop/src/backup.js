import { execFile } from 'node:child_process';
import path from 'node:path';
import { BACKUP_KEEP } from './constants.js';

export function parseBackupOutput(stdout = '') {
  const line = String(stdout)
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find((item) => item.startsWith('Backup saved: '));
  if (!line) return null;
  const match = /^Backup saved: (.+?) \((\d+) bytes\)$/.exec(line);
  if (!match) return null;
  return { file: match[1], size: Number(match[2]) };
}

// Runs the existing Hub backup command with the bundled Node runtime.
export function runBackup({
  nodeExe,
  hubDir,
  dbPath,
  backupDir,
  keep = BACKUP_KEEP,
  execFileImpl = execFile
}) {
  const script = path.join(hubDir, 'src', 'backup-cli.js');
  const args = [script, '--db', dbPath, '--out', backupDir, '--keep', String(keep)];
  return new Promise((resolve, reject) => {
    execFileImpl(nodeExe, args, {
      cwd: hubDir,
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 1024 * 1024
    }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr || stdout || error.message || 'Backup failed.')
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .pop();
        reject(new Error(detail || 'Backup failed.'));
        return;
      }
      const parsed = parseBackupOutput(stdout);
      if (!parsed) {
        reject(new Error('Backup finished without a saved file message.'));
        return;
      }
      resolve({ ...parsed, backupDir });
    });
  });
}

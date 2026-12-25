import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_GIT_FILE_BYTES = 4096;

function normalizePath(value) {
  let text = String(value || '').trim();
  if (/^file:\/\/\//i.test(text)) {
    try { text = decodeURIComponent(new URL(text).pathname).replace(/^\/(?=[a-z]:)/i, ''); } catch { return ''; }
  }
  text = text.replace(/\\/g, '/');
  if (/^[a-z]:\//i.test(text)) text = path.win32.normalize(text).replace(/\\/g, '/');
  else if (text.startsWith('/')) text = path.posix.normalize(text);
  return text.replace(/\/+$/, '');
}

export function orcaWorkspacesRoot(options = {}) {
  if (options?.workspacesRoot) return options.workspacesRoot;
  return path.join(options?.home || os.homedir(), 'orca', 'workspaces');
}

// Chỉ kích hoạt với đường dẫn nằm dưới <home>/orca/workspaces/<repo>/<worktree> (tối đa 2 cấp dưới gốc workspaces).
export function parseOrcaWorktree(cwd, options = {}) {
  const normalizedCwd = normalizePath(cwd);
  if (!normalizedCwd) return null;
  const rawRoot = orcaWorkspacesRoot(options);
  const normalizedRoot = normalizePath(rawRoot);
  if (!normalizedRoot) return null;
  const rootParts = normalizedRoot.split('/');
  const cwdParts = normalizedCwd.split('/');
  if (cwdParts.length < rootParts.length + 2) return null;
  for (let i = 0; i < rootParts.length; i++) {
    if (cwdParts[i].toLowerCase() !== rootParts[i].toLowerCase()) return null;
  }
  const repoName = cwdParts[rootParts.length];
  const worktreeName = cwdParts[rootParts.length + 1];
  if (!repoName || !worktreeName || repoName === '.' || repoName === '..' || worktreeName === '.' || worktreeName === '..') {
    return null;
  }
  const resolvedRoot = path.resolve(rawRoot);
  const worktreeDir = path.resolve(resolvedRoot, repoName, worktreeName);
  const relative = path.relative(resolvedRoot, worktreeDir);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return null;
  if (relative.split(path.sep).length !== 2) return null;
  return {
    repoName,
    worktreeName,
    worktreeDir,
    worktreePath: normalizePath(worktreeDir),
  };
}

// Phân tích thuần chuỗi dòng đầu `gitdir: <đường dẫn>` khớp `.../.git/worktrees/<tên>`, không mở thêm tệp.
export function parseGitdirRepo(firstLine, worktreePath) {
  if (typeof firstLine !== 'string') return '';
  const match = firstLine.match(/^gitdir:\s*(.+)$/);
  if (!match) return '';
  const raw = match[1].trim();
  if (!raw || /[\u0000-\u001f]/.test(raw)) return '';
  const slashed = raw.replace(/\\/g, '/');
  // Từ chối đường dẫn mạng UNC và đường dẫn tương đối theo ổ đĩa kiểu D:foo.
  if (slashed.startsWith('//') || /^[a-z]:(?![/])/i.test(slashed)) return '';
  const wtNorm = normalizePath(worktreePath);
  if (!wtNorm) return '';
  const winWorktree = /^[a-z]:\//i.test(wtNorm);
  let resolved;
  if (/^[a-z]:\//i.test(slashed)) {
    resolved = path.win32.normalize(slashed).replace(/\\/g, '/').replace(/\/+$/, '');
  } else if (slashed.startsWith('/')) {
    if (winWorktree) return '';
    resolved = path.posix.normalize(slashed).replace(/\/+$/, '');
  } else {
    resolved = winWorktree
      ? path.win32.resolve(wtNorm, slashed).replace(/\\/g, '/').replace(/\/+$/, '')
      : path.posix.resolve(wtNorm, slashed).replace(/\/+$/, '');
  }
  const gitMatch = resolved.match(/^(.+)\/\.git\/worktrees\/([^/]+)$/i);
  if (!gitMatch) return '';
  const repoPath = gitMatch[1].replace(/\/+$/, '');
  const wtId = gitMatch[2];
  if (!repoPath || /^[a-z]:$/i.test(repoPath) || wtId === '.' || wtId === '..') return '';
  const lowerRepo = repoPath.toLowerCase();
  const lowerWt = wtNorm.toLowerCase();
  // Kết quả không được nằm tại chính thư mục worktree hoặc bên trong nó.
  if (lowerRepo === lowerWt || lowerRepo.startsWith(lowerWt + '/')) return '';
  return repoPath;
}

// Đọc tệp `.git` của worktree theo chuẩn danh sách cho phép: kiểm lstat từng thành phần, O_NOFOLLOW, so ino/dev, tối đa 4096 byte.
function readWorktreeRepo(parsed) {
  const { worktreeDir, worktreePath, repoName } = parsed;
  const fsRoot = path.parse(worktreeDir).root;
  let current = fsRoot;
  let dirInfo = null;
  for (const part of worktreeDir.slice(fsRoot.length).split(path.sep)) {
    if (!part) continue;
    current = path.join(current, part);
    try {
      dirInfo = lstatSync(current);
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return { status: 'deleted', repoName };
      return { status: 'invalid' };
    }
    if (dirInfo.isSymbolicLink()) return { status: 'invalid' };
  }
  if (!dirInfo?.isDirectory()) return { status: 'invalid' };

  const gitFile = path.join(worktreeDir, '.git');
  let fd;
  try {
    const before = lstatSync(gitFile, { bigint: true });
    if (before.isSymbolicLink() || !before.isFile() || before.size <= 0n || before.size > BigInt(MAX_GIT_FILE_BYTES)) {
      return { status: 'invalid' };
    }
    fd = openSync(gitFile, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const info = fstatSync(fd, { bigint: true });
    if (!info.isFile() || info.size <= 0n || info.size > BigInt(MAX_GIT_FILE_BYTES)
      || before.ino !== info.ino || before.dev !== info.dev) {
      return { status: 'invalid' };
    }
    const buffer = Buffer.alloc(Number(info.size));
    const bytesRead = readSync(fd, buffer, 0, buffer.length, 0);
    const firstLine = buffer.subarray(0, bytesRead).toString('utf8').split(/\r?\n/, 1)[0];
    const repoPath = parseGitdirRepo(firstLine, worktreePath);
    return repoPath ? { status: 'resolved', repoPath, repoName } : { status: 'invalid' };
  } catch {
    return { status: 'invalid' };
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* Bỏ qua lỗi đóng tệp. */ }
    }
  }
}

export function resolveOrcaWorktree(cwd, knownProjects = [], options = {}) {
  const parsed = parseOrcaWorktree(cwd, options);
  if (!parsed) return null;
  const cache = options?.cache;
  const cacheKey = parsed.worktreePath.toLowerCase();
  let disk;
  if (cache && cache.has(cacheKey)) disk = cache.get(cacheKey);
  else {
    disk = readWorktreeRepo(parsed);
    if (cache) cache.set(cacheKey, disk);
  }
  if (disk.status === 'resolved') {
    return { repoPath: disk.repoPath, source: 'gitdir', worktreePath: parsed.worktreePath };
  }
  if (disk.status === 'deleted') {
    const targetName = parsed.repoName.toLowerCase();
    const matches = [];
    for (const project of knownProjects || []) {
      if (!project || project.outsideClaude || !project.projectPath) continue;
      if (parseOrcaWorktree(project.projectPath, options)) continue;
      if (path.win32.basename(project.projectPath).toLowerCase() === targetName) matches.push(project);
    }
    if (matches.length === 1) {
      return {
        repoPath: normalizePath(matches[0].projectPath),
        project: matches[0],
        source: 'name-fallback',
        worktreePath: parsed.worktreePath,
      };
    }
  }
  return null;
}

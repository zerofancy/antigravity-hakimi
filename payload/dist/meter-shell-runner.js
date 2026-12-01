'use strict';

/**
 * Local shell code-block runner for 哈基米.app main process.
 *
 * Responsibilities:
 * - Resolves the active conversation's workspace directory (`cwd`) from
 *   `GetAllCascadeTrajectories` so relative paths (`./build-hakimi.sh`, `npm test`)
 *   and absolute paths work seamlessly without manually opening a terminal.
 * - Executes user-clicked shell code blocks inline with streaming stdout/stderr,
 *   process-group termination, output cap, and login-shell PATH preservation.
 * - Routes commands that restart the running `哈基米.app` (or explicit external
 *   terminal requests) to a detached `.command` script in macOS Terminal.app so
 *   restarting the host never kills the script mid-flight.
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fileURLToPath } = require('url');
const { spawn } = require('child_process');

const MAX_COMMAND_BYTES = 64 * 1024;
const MAX_OUTPUT_BYTES = 256 * 1024;
const MAX_CONCURRENT_PER_WINDOW = 8;
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const CWD_CACHE_TTL_MS = 15 * 1000;
const FLUSH_INTERVAL_MS = 40;
const UUID_RE = /^[a-f\d-]{36}$/i;

// Strip ANSI/OSC terminal escape sequences for clean inline rendering
const ANSI_ESCAPE_RE = /\x1B(?:\][^\x07\x1B]*(?:\x07|\x1B\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])/g;

const STRIPPED_ELECTRON_ENV_KEYS = [
  'ELECTRON_RUN_AS_NODE',
  'ELECTRON_NO_ASAR',
  'ELECTRON_OZONE_PLATFORM_HINT',
  'NODE_OPTIONS',
  'DEV_URL',
];

const cwdCache = new Map();
const activeRuns = new Map();

function stripAnsi(text) {
  return String(text || '').replace(ANSI_ESCAPE_RE, '');
}

function shellQuotePosix(str) {
  return `'${String(str).replace(/'/g, `'\\''`)}'`;
}

function uriOrPathToDirectory(raw, options = {}) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const homeDir = options.homeDir || os.homedir();
  const fsImpl = options.fs || fs;

  let candidate = trimmed;
  if (/^file:\/\//i.test(candidate)) {
    try {
      candidate = fileURLToPath(candidate);
    } catch {
      try {
        const u = new URL(candidate);
        candidate = decodeURIComponent(u.pathname || '');
      } catch {
        return null;
      }
    }
  } else if (candidate === '~' || candidate.startsWith('~/')) {
    candidate = path.join(homeDir, candidate.slice(1));
  }

  if (!path.isAbsolute(candidate)) return null;
  const resolved = path.resolve(candidate);
  try {
    const stat = fsImpl.statSync(resolved);
    if (stat.isDirectory()) return resolved;
    const parent = path.dirname(resolved);
    if (fsImpl.statSync(parent).isDirectory()) return parent;
  } catch {
    return null;
  }
  return null;
}

function extractWorkspaceCandidatesFromSummary(summary) {
  if (!summary || typeof summary !== 'object') return [];
  const out = [];
  const push = (val) => {
    if (typeof val === 'string' && val.trim()) out.push(val.trim());
  };
  const collectWorkspaceList = (list) => {
    if (!Array.isArray(list)) return;
    for (const ws of list) {
      if (!ws || typeof ws !== 'object') continue;
      push(ws.workspaceFolderAbsoluteUri);
      push(ws.workspace_folder_absolute_uri);
      push(ws.gitRootAbsoluteUri);
      push(ws.git_root_absolute_uri);
      push(ws.uri);
      push(ws.path);
    }
  };

  collectWorkspaceList(summary.workspaces);
  collectWorkspaceList(summary.trajectoryMetadata?.workspaces);
  collectWorkspaceList(summary.trajectory_metadata?.workspaces);

  const uriLists = [
    summary.workspaceUris,
    summary.workspace_uris,
    summary.trajectoryMetadata?.workspaceUris,
    summary.trajectoryMetadata?.workspace_uris,
    summary.trajectory_metadata?.workspaceUris,
    summary.trajectory_metadata?.workspace_uris,
    summary.metadata?.workspaceUris,
  ];
  for (const list of uriLists) {
    if (Array.isArray(list)) {
      for (const item of list) push(item);
    }
  }
  return out;
}

async function resolveConversationCwd(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const fsImpl = options.fs || fs;
  const cascadeId = typeof options.cascadeId === 'string' ? options.cascadeId.trim() : '';
  const workspaceUriHint = typeof options.workspaceUriHint === 'string' ? options.workspaceUriHint.trim() : '';
  const explicitCwd = typeof options.cwd === 'string' ? options.cwd.trim() : '';

  if (explicitCwd) {
    const dir = uriOrPathToDirectory(explicitCwd, { homeDir, fs: fsImpl });
    if (dir) return { ok: true, cwd: dir, cwdSource: 'explicit' };
  }

  const now = Date.now();
  if (cascadeId && UUID_RE.test(cascadeId) && options.bypassCache !== true) {
    const cached = cwdCache.get(cascadeId);
    if (cached && now - cached.ts < CWD_CACHE_TTL_MS) {
      const stillValid = uriOrPathToDirectory(cached.cwd, { homeDir, fs: fsImpl });
      if (stillValid) {
        return { ok: true, cwd: stillValid, cwdSource: cached.cwdSource };
      }
      cwdCache.delete(cascadeId);
    }
  }

  if (cascadeId && UUID_RE.test(cascadeId) && typeof options.callRpc === 'function') {
    try {
      const allTraj = await options.callRpc('GetAllCascadeTrajectories', {});
      const summaries = allTraj?.trajectorySummaries || {};
      const summary = summaries[cascadeId];
      const candidates = extractWorkspaceCandidatesFromSummary(summary);
      for (const raw of candidates) {
        const dir = uriOrPathToDirectory(raw, { homeDir, fs: fsImpl });
        if (dir) {
          cwdCache.set(cascadeId, { cwd: dir, cwdSource: 'workspace', ts: now });
          if (cwdCache.size > 64) {
            const oldestKey = cwdCache.keys().next().value;
            if (oldestKey) cwdCache.delete(oldestKey);
          }
          return { ok: true, cwd: dir, cwdSource: 'workspace' };
        }
      }
    } catch {}
  }

  if (workspaceUriHint) {
    const dir = uriOrPathToDirectory(workspaceUriHint, { homeDir, fs: fsImpl });
    if (dir) {
      return { ok: true, cwd: dir, cwdSource: 'hint' };
    }
  }

  const fallback = uriOrPathToDirectory(homeDir, { homeDir, fs: fsImpl }) || os.tmpdir();
  return { ok: true, cwd: fallback, cwdSource: 'home' };
}

/**
 * Detect commands that will quit/restart the running `哈基米.app` host process
 * (so running them inline inside the host would terminate the script mid-flight).
 */
function detectHostRestartCommand(command) {
  const text = String(command || '');
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|\s)#.*$/, '').trim())
    .filter(Boolean);

  for (const line of lines) {
    if (/(?:^|[\s/;|&])build-hakimi\.sh(?:\s|$)/.test(line)) {
      const safeFlags = /--stage-only\b|--no-restart\b|--no-open\b|--cli-only\b|--help\b|-h\b/;
      if (!safeFlags.test(line)) {
        return {
          needsExternalTerminal: true,
          reason: '检测到会覆盖并重启当前 哈基米.app 的构建命令，已自动在独立终端窗口运行以避免中断',
        };
      }
    }
    if (/(?:^|[\s/;|&])set-hakimi-icon\.sh(?:\s|$)/.test(line)) {
      if (/(?:^|\s)(?:--restart|-r)(?:\s|$)/.test(line)) {
        return {
          needsExternalTerminal: true,
          reason: '检测到会重启当前 哈基米.app 的图标替换命令，已自动在独立终端窗口运行以避免中断',
        };
      }
    }
  }

  return { needsExternalTerminal: false, reason: null };
}

function resolveLoginShell(options = {}) {
  const env = options.env || process.env;
  const fsImpl = options.fs || fs;
  const platform = options.platform || process.platform;
  if (platform === 'win32') {
    return { shell: env.ComSpec || 'cmd.exe', argsFor: (cmd) => ['/d', '/s', '/c', cmd] };
  }
  const preferred = [env.SHELL, '/bin/zsh', '/bin/bash', '/bin/sh'].filter(Boolean);
  for (const cand of preferred) {
    const base = path.basename(cand);
    if (!['zsh', 'bash', 'sh'].includes(base)) continue;
    try {
      if (fsImpl.existsSync(cand)) {
        const flag = base === 'sh' ? '-c' : '-lc';
        return { shell: cand, argsFor: (cmd) => [flag, cmd] };
      }
    } catch {}
  }
  return { shell: '/bin/sh', argsFor: (cmd) => ['-c', cmd] };
}

function buildCleanChildEnv(options = {}) {
  const baseEnv = { ...(options.env || process.env) };
  for (const k of STRIPPED_ELECTRON_ENV_KEYS) {
    delete baseEnv[k];
  }
  if (!baseEnv.LANG) baseEnv.LANG = 'en_US.UTF-8';
  baseEnv.TERM = 'xterm-256color';
  baseEnv.CLICOLOR = '0';
  baseEnv.NO_COLOR = '1';
  baseEnv.FORCE_COLOR = '0';

  // Ensure standard macOS / Homebrew tool paths are present even before login shell rc runs
  if ((options.platform || process.platform) === 'darwin') {
    const extra = ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
    const current = String(baseEnv.PATH || '').split(':').filter(Boolean);
    const merged = [...current];
    for (const p of extra) {
      if (!merged.includes(p)) merged.push(p);
    }
    baseEnv.PATH = merged.join(':');
  }
  return baseEnv;
}

function findExecutableOnPath(cmd, options = {}) {
  const fsImpl = options.fs || fs;
  const env = options.env || process.env;
  for (const dir of String(env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, cmd);
    try {
      if (fsImpl.statSync(candidate).isFile()) return candidate;
    } catch {}
  }
  return null;
}

function buildTerminalScript(command, cwd) {
  return [
    'clear',
    `cd ${shellQuotePosix(cwd)} || exit 1`,
    `printf '\\033[90m[哈基米] cwd: %s\\033[0m\\n' ${shellQuotePosix(cwd)}`,
    'rm -f -- "$0" 2>/dev/null || true',
    String(command),
    '_hakimi_rc=$?',
    'printf "\\n\\033[90m[哈基米] 退出码: %d\\033[0m\\n" "$_hakimi_rc"',
    'exit "$_hakimi_rc"',
    '',
  ].join('\n');
}

function launchInExternalTerminal(command, cwd, options = {}) {
  const platform = options.platform || process.platform;
  const fsImpl = options.fs || fs;
  const spawnImpl = options.spawn || spawn;
  const tmpDir = options.tmpDir || os.tmpdir();
  const token = crypto.randomBytes(6).toString('hex');

  if (platform === 'linux') {
    const scriptPath = path.join(tmpDir, `hakimi-run-${Date.now()}-${token}.sh`);
    const body = buildTerminalScript(command, cwd);
    fsImpl.writeFileSync(scriptPath, `#!/bin/sh\n${body}`, { encoding: 'utf8', mode: 0o700 });
    const cleanEnv = buildCleanChildEnv(options);
    const candidates = [
      ['x-terminal-emulator', ['-e', scriptPath]],
      ['gnome-terminal', ['--', scriptPath]],
      ['konsole', ['-e', scriptPath]],
      ['xfce4-terminal', ['-x', scriptPath]],
      ['kitty', [scriptPath]],
      ['alacritty', ['-e', scriptPath]],
      ['xterm', ['-e', scriptPath]],
    ];
    for (const [bin, args] of candidates) {
      const resolved = options.which ? options.which(bin) : findExecutableOnPath(bin, { fs: fsImpl, env: cleanEnv });
      if (!resolved) continue;
      try {
        const child = spawnImpl(resolved, args, {
          cwd,
          env: cleanEnv,
          detached: true,
          stdio: 'ignore',
        });
        if (child && typeof child.unref === 'function') child.unref();
        return { ok: true, mode: 'terminal', scriptPath, terminal: bin };
      } catch {}
    }
    return { ok: false, error: '未找到可用的终端模拟器（x-terminal-emulator / gnome-terminal / konsole / xterm）' };
  }

  if (platform !== 'darwin') {
    return { ok: false, error: '当前平台暂不支持独立终端启动，请使用内嵌运行模式' };
  }
  const scriptPath = path.join(tmpDir, `hakimi-run-${Date.now()}-${token}.command`);

  fsImpl.writeFileSync(scriptPath, `#!/bin/zsh\n${buildTerminalScript(command, cwd)}`, {
    encoding: 'utf8',
    mode: 0o700,
  });

  const openBin = fsImpl.existsSync('/usr/bin/open') ? '/usr/bin/open' : 'open';
  const child = spawnImpl(openBin, ['-a', 'Terminal', scriptPath], {
    cwd,
    env: buildCleanChildEnv(options),
    detached: true,
    stdio: 'ignore',
  });
  if (child && typeof child.unref === 'function') child.unref();

  return {
    ok: true,
    mode: 'terminal',
    scriptPath,
  };
}

function killProcessGroup(pid, signal) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    if (process.platform !== 'win32') {
      process.kill(-pid, signal);
      return;
    }
  } catch {}
  try {
    process.kill(pid, signal);
  } catch {}
}

function countActiveRunsForOwner(ownerKey) {
  let count = 0;
  for (const entry of activeRuns.values()) {
    if (entry.ownerKey === ownerKey) count += 1;
  }
  return count;
}

function startCodeBlockRun(payload = {}, options = {}) {
  const command = typeof payload.command === 'string' ? payload.command.replace(/\r\n/g, '\n') : '';
  if (!command.trim()) {
    return { ok: false, error: '命令内容为空' };
  }
  if (Buffer.byteLength(command, 'utf8') > MAX_COMMAND_BYTES) {
    return { ok: false, error: '命令内容过长（超过 64KB 限制）' };
  }

  const cwd = options.cwd || os.homedir();
  const cwdSource = options.cwdSource || 'home';
  const requestedMode = payload.mode === 'terminal' ? 'terminal' : payload.mode === 'inline' ? 'inline' : 'auto';

  const restartCheck = requestedMode === 'auto' ? detectHostRestartCommand(command) : { needsExternalTerminal: false, reason: null };
  if (requestedMode === 'terminal' || restartCheck.needsExternalTerminal) {
    const ext = launchInExternalTerminal(command, cwd, options);
    if (!ext.ok) return ext;
    const runId = `term-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    return {
      ok: true,
      runId,
      mode: 'terminal',
      cwd,
      cwdSource,
      autoTerminalReason: restartCheck.reason,
    };
  }

  const ownerKey = options.ownerKey || 'default';
  if (countActiveRunsForOwner(ownerKey) >= MAX_CONCURRENT_PER_WINDOW) {
    return { ok: false, error: `当前窗口同时运行的命令已达上限 (${MAX_CONCURRENT_PER_WINDOW})，请先停止部分任务` };
  }

  const runId = `run-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const startedAt = Date.now();
  const emit = typeof options.emit === 'function' ? options.emit : () => {};
  const spawnImpl = options.spawn || spawn;
  const maxOutputBytes = Number(options.maxOutputBytes) > 0 ? Number(options.maxOutputBytes) : MAX_OUTPUT_BYTES;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const { shell, argsFor } = resolveLoginShell(options);

  let child;
  try {
    child = spawnImpl(shell, argsFor(command), {
      cwd,
      env: buildCleanChildEnv(options),
      detached: (options.platform || process.platform) !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }

  const entry = {
    runId,
    ownerKey,
    child,
    cwd,
    startedAt,
    totalBytes: 0,
    truncated: false,
    stopped: false,
    timedOut: false,
    finished: false,
    pendingChunks: [],
    flushTimer: null,
    timeoutTimer: null,
    killTimer: null,
  };
  activeRuns.set(runId, entry);

  const flushPending = () => {
    if (entry.flushTimer) {
      clearTimeout(entry.flushTimer);
      entry.flushTimer = null;
    }
    if (!entry.pendingChunks.length) return;
    const batch = entry.pendingChunks.splice(0, entry.pendingChunks.length);
    for (const item of batch) {
      try {
        emit({ runId, type: 'chunk', stream: item.stream, text: item.text });
      } catch {}
    }
  };

  const enqueueChunk = (stream, rawBuf) => {
    if (entry.finished || entry.truncated) return;
    const clean = stripAnsi(Buffer.isBuffer(rawBuf) ? rawBuf.toString('utf8') : String(rawBuf || ''));
    if (!clean) return;
    const bytes = Buffer.byteLength(clean, 'utf8');
    let textToSend = clean;
    if (entry.totalBytes + bytes > maxOutputBytes) {
      const remaining = Math.max(0, maxOutputBytes - entry.totalBytes);
      textToSend = remaining > 0 ? Buffer.from(clean, 'utf8').subarray(0, remaining).toString('utf8') : '';
      entry.totalBytes = maxOutputBytes;
      entry.truncated = true;
    } else {
      entry.totalBytes += bytes;
    }

    if (textToSend) {
      const last = entry.pendingChunks[entry.pendingChunks.length - 1];
      if (last && last.stream === stream) {
        last.text += textToSend;
      } else {
        entry.pendingChunks.push({ stream, text: textToSend });
      }
    }
    if (entry.truncated) {
      entry.pendingChunks.push({ stream: 'stderr', text: '\n[输出超过上限，后续内容已省略]\n' });
      flushPending();
      return;
    }
    if (!entry.flushTimer) {
      entry.flushTimer = setTimeout(flushPending, FLUSH_INTERVAL_MS);
      if (typeof entry.flushTimer.unref === 'function') entry.flushTimer.unref();
    }
  };

  const finalize = ({ exitCode = null, signal = null, error = null }) => {
    if (entry.finished) return;
    entry.finished = true;
    if (entry.timeoutTimer) {
      clearTimeout(entry.timeoutTimer);
      entry.timeoutTimer = null;
    }
    if (entry.killTimer) {
      clearTimeout(entry.killTimer);
      entry.killTimer = null;
    }
    flushPending();
    activeRuns.delete(runId);
    try {
      emit({
        runId,
        type: 'exit',
        exitCode: typeof exitCode === 'number' ? exitCode : null,
        signal: signal || null,
        durationMs: Math.max(0, Date.now() - startedAt),
        truncated: entry.truncated,
        stopped: entry.stopped,
        timedOut: entry.timedOut,
        error: error || null,
      });
    } catch {}
  };

  if (child.stdout) {
    child.stdout.on('data', (chunk) => enqueueChunk('stdout', chunk));
  }
  if (child.stderr) {
    child.stderr.on('data', (chunk) => enqueueChunk('stderr', chunk));
  }
  child.on('error', (err) => {
    finalize({ exitCode: null, signal: null, error: err?.message || String(err) });
  });
  child.on('close', (code, signal) => {
    finalize({ exitCode: code, signal });
  });

  entry.timeoutTimer = setTimeout(() => {
    if (entry.finished) return;
    entry.timedOut = true;
    stopCodeBlockRun(runId, { reason: 'timeout' });
  }, timeoutMs);
  if (typeof entry.timeoutTimer.unref === 'function') entry.timeoutTimer.unref();

  return {
    ok: true,
    runId,
    mode: 'inline',
    cwd,
    cwdSource,
    pid: child.pid || null,
  };
}

function stopCodeBlockRun(runId, options = {}) {
  const id = typeof runId === 'string' ? runId.trim() : '';
  const entry = activeRuns.get(id);
  if (!entry || entry.finished) {
    return { ok: true, alreadyFinished: true };
  }
  if (options.ownerKey && entry.ownerKey !== options.ownerKey) {
    return { ok: false, error: '无权终止其他窗口的命令' };
  }
  if (options.reason !== 'timeout') {
    entry.stopped = true;
  }
  const pid = entry.child?.pid;
  killProcessGroup(pid, 'SIGTERM');
  if (!entry.killTimer) {
    entry.killTimer = setTimeout(() => {
      if (!entry.finished) killProcessGroup(pid, 'SIGKILL');
    }, 1500);
    if (typeof entry.killTimer.unref === 'function') entry.killTimer.unref();
  }
  return { ok: true, stopped: true };
}

function stopAllRunsForOwner(ownerKey) {
  let stopped = 0;
  for (const [runId, entry] of activeRuns.entries()) {
    if (!ownerKey || entry.ownerKey === ownerKey) {
      stopCodeBlockRun(runId);
      stopped += 1;
    }
  }
  return stopped;
}

function clearCachesForTest() {
  cwdCache.clear();
}

function getActiveRunCountForTest() {
  return activeRuns.size;
}

module.exports = {
  MAX_COMMAND_BYTES,
  MAX_OUTPUT_BYTES,
  MAX_CONCURRENT_PER_WINDOW,
  stripAnsi,
  shellQuotePosix,
  uriOrPathToDirectory,
  extractWorkspaceCandidatesFromSummary,
  resolveConversationCwd,
  detectHostRestartCommand,
  resolveLoginShell,
  buildCleanChildEnv,
  launchInExternalTerminal,
  startCodeBlockRun,
  stopCodeBlockRun,
  stopAllRunsForOwner,
  clearCachesForTest,
  getActiveRunCountForTest,
};

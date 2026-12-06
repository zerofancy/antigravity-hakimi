#!/usr/bin/env node
'use strict';

/**
 * 哈基米 · Windows `agy` CLI 地区解锁守护器。
 *
 * `agy` 自带后台自动更新，升级会覆盖已解锁的二进制。本守护器通过
 * 记录「上一次成功解锁后的 SHA-256」来判断二进制是否被替换，并在
 * Windows 计划任务（默认每 15 分钟 + 登录时）中静默重打补丁。
 *
 * 子命令：
 *   status     查看当前状态（二进制、哈希、解锁状态、计划任务）
 *   apply      检查一次，必要时重新解锁（计划任务实际执行的命令）
 *   install    注册计划任务（每 N 分钟 + 登录时）
 *   uninstall  删除计划任务
 *   watch      前台常驻监听（调试用，文件变化后 2s 内重打）
 *
 * 另外兼容 Linux 的 `install-timer` 语义命名：install-timer / uninstall-timer / timer-status。
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const cliUnlock = require(path.join(ROOT, 'payload', 'dist', 'meter-cli-unlock.js'));

const TASK_NAME = 'HakimiAgyRegionUnlock';
const TASK_NAME_LOGON = 'HakimiAgyRegionUnlockLogon';
const DEFAULT_INTERVAL_MIN = 15;
const BACKUP_KEEP = 2;
const LOCK_STALE_MS = 10 * 60 * 1000;

function getPaths(overrides = {}) {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roamingAppData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const root = path.join(localAppData, 'hakimi');
  return {
    stateDir: path.resolve(overrides.stateDir || path.join(root, 'state')),
    logDir: path.resolve(overrides.logDir || path.join(root, 'logs')),
    stateFile: path.resolve(overrides.stateFile || path.join(root, 'state', 'agy-guard.json')),
    logFile: path.resolve(overrides.logFile || path.join(root, 'logs', 'agy-guard.log')),
    lockFile: path.resolve(overrides.lockFile || path.join(root, 'state', 'agy-guard.lock')),
    launcherFile: path.resolve(overrides.launcherFile || path.join(root, 'state', 'agy-guard-launch.vbs')),
    startupShortcut: path.resolve(
      overrides.startupShortcut ||
        path.join(roamingAppData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'HakimiAgyGuard.lnk')
    ),
    backupDir: path.resolve(
      overrides.backupDir ||
        path.join(localAppData, 'AntigravityContextMeter', 'backups', 'cli-unlock')
    ),
  };
}

/** 分块读取，避免把 268 MiB 一次性读进内存。 */
function sha256File(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const hash = crypto.createHash('sha256');
  const chunk = Buffer.allocUnsafe(4 * 1024 * 1024);
  try {
    let read = 0;
    while ((read = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      hash.update(chunk.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, filePath);
}

function appendLog(logFile, message) {
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${message}\n`, 'utf8');
  } catch {
    // 日志失败不影响主流程
  }
}

/**
 * 纯决策函数：根据记录与当前观测判断该做什么。
 * @returns {{action: 'none'|'record'|'inspect'|'patch'|'missing'|'unsupported', reason: string}}
 */
function evaluateAgyState({ record = null, stat = null, sha256 = null, analysis = null } = {}) {
  if (!stat) {
    return { action: 'missing', reason: 'agy binary not found' };
  }
  if (record && record.sha256 && sha256 && record.sha256 === sha256) {
    return { action: 'none', reason: 'sha256 unchanged', patched: record.patched !== false };
  }
  if (analysis) {
    if (analysis.status === 'patched') {
      return { action: 'record', reason: 'binary already patched', patched: true };
    }
    if (analysis.status === 'unpatched') {
      return {
        action: 'patch',
        reason: record && record.sha256 ? 'binary replaced by update' : 'first run',
        patched: false,
      };
    }
    return {
      action: 'unsupported',
      reason: analysis.reason || analysis.status || 'unsupported binary',
      patched: false,
    };
  }
  return { action: 'inspect', reason: 'hash changed, analysis required' };
}

/** 计划任务命令（纯函数，便于测试）。 */
function buildTaskCommand({ nodePath, guardScript, extraArgs = ['apply', '--quiet'] }) {
  const quote = (v) => `"${String(v).replace(/"/g, '\\"')}"`;
  return [quote(nodePath), quote(guardScript), ...extraArgs].join(' ');
}

/** 隐藏窗口启动器（VBScript，窗口样式 0），避免计划任务周期性弹出控制台。 */
function buildHiddenLauncherScript({ nodePath, guardScript, extraArgs = ['apply', '--quiet'] }) {
  const inner = [nodePath, guardScript, ...extraArgs].map((v) => `"${v}"`).join(' ');
  const escaped = inner.replace(/"/g, '""');
  return ['Set sh = CreateObject("WScript.Shell")', `sh.Run "${escaped}", 0, False`, ''].join('\r\n');
}

function schtasksArgsCreate({ taskName, command, intervalMin }) {
  return ['/Create', '/TN', taskName, '/TR', command, '/SC', 'MINUTE', '/MO', String(intervalMin), '/F'];
}

function schtasksArgsCreateLogon({ taskName, command }) {
  return ['/Create', '/TN', taskName, '/TR', command, '/SC', 'ONLOGON', '/F'];
}

function schtasksArgsQuery(taskName) {
  return ['/Query', '/TN', taskName, '/FO', 'LIST'];
}

function schtasksArgsDelete(taskName) {
  return ['/Delete', '/TN', taskName, '/F'];
}

function runSchtasks(args, runner = spawnSync) {
  const res = runner('schtasks', args, { encoding: 'utf8', windowsHide: true });
  return {
    ok: res.status === 0,
    status: res.status,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
  };
}

function taskExists(taskName, runner) {
  const res = runSchtasks(schtasksArgsQuery(taskName), runner);
  return res.ok;
}

/** 保留最近的 N 份原始备份，避免每个版本堆积 268 MiB。 */
function pruneBackups(backupDir, keep = BACKUP_KEEP) {
  let entries;
  try {
    entries = fs.readdirSync(backupDir, { withFileTypes: true });
  } catch {
    return { removed: 0, kept: 0 };
  }
  const backups = entries
    .filter((e) => e.isFile() && /^agy\.exe_.*\.orig$/i.test(e.name))
    .map((e) => {
      const full = path.join(backupDir, e.name);
      return { full, mtimeMs: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  let removed = 0;
  for (const item of backups.slice(keep)) {
    try {
      fs.rmSync(item.full, { force: true });
      removed += 1;
    } catch {}
  }
  return { removed, kept: Math.min(backups.length, keep) };
}

function acquireLock(lockFile) {
  try {
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    fs.writeFileSync(lockFile, String(process.pid), { flag: 'wx' });
    return { ok: true };
  } catch (e) {
    if (e.code !== 'EEXIST') return { ok: false, reason: e.message };
    try {
      const age = Date.now() - fs.statSync(lockFile).mtimeMs;
      if (age > LOCK_STALE_MS) {
        fs.rmSync(lockFile, { force: true });
        fs.writeFileSync(lockFile, String(process.pid), { flag: 'wx' });
        return { ok: true, recovered: true };
      }
    } catch {}
    return { ok: false, reason: 'another agy-guard run is in progress' };
  }
}

function releaseLock(lockFile) {
  try {
    fs.rmSync(lockFile, { force: true });
  } catch {}
}

function readCliVersion(binaryPath) {
  try {
    const res = spawnSync(binaryPath, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    const text = `${res.stdout || ''}${res.stderr || ''}`.trim().split(/\r?\n/)[0];
    return text && text.length <= 64 ? text : null;
  } catch {
    return null;
  }
}

/**
 * 检查并（必要时）重新解锁一次。
 * @returns {object} 结果快照
 */
function applyOnce(options = {}) {
  const paths = getPaths(options);
  const log = (msg) => appendLog(paths.logFile, msg);
  const snapshot = {
    ok: true,
    checkedAt: new Date().toISOString(),
    action: 'none',
    reason: null,
    binaryPath: null,
    version: null,
    sha256: null,
    patched: false,
    changed: false,
    deferred: false,
    taskInstalled: false,
  };

  if (process.platform !== 'win32') {
    return { ...snapshot, ok: false, action: 'unsupported', reason: '仅支持 Windows' };
  }

  const detected = cliUnlock.detectAgyCliBinary();
  if (!detected.found || !detected.realPath) {
    log('agy not found; nothing to do');
    return { ...snapshot, action: 'missing', reason: 'agy CLI 未安装' };
  }
  const binaryPath = detected.realPath;
  snapshot.binaryPath = binaryPath;

  const record = readJson(paths.stateFile);
  const stat = fs.statSync(binaryPath);
  let sha256;
  try {
    sha256 = sha256File(binaryPath);
  } catch (e) {
    log(`hash failed: ${e.message}`);
    return { ...snapshot, ok: false, action: 'error', reason: `读取二进制失败: ${e.message}` };
  }
  snapshot.sha256 = sha256;

  let decision = evaluateAgyState({ record, stat, sha256 });
  let analysis = null;
  if (decision.action === 'patch' || decision.action === 'record' || decision.action === 'inspect') {
    analysis = cliUnlock.analyzeAgyCli({ binaryPath });
    decision = evaluateAgyState({ record, stat, sha256, analysis });
  }
  snapshot.action = decision.action;
  snapshot.reason = decision.reason;

  if (decision.action === 'none') {
    snapshot.patched = true;
    snapshot.version = record.version || null;
    return snapshot;
  }

  if (decision.action === 'record') {
    writeJsonAtomic(paths.stateFile, {
      ...(record || {}),
      binaryPath,
      sha256,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      version: record ? record.version : readCliVersion(binaryPath),
      patched: true,
      updatedAt: new Date().toISOString(),
    });
    snapshot.patched = true;
    snapshot.version = readCliVersion(binaryPath);
    log(`adopted already-patched binary sha=${sha256.slice(0, 12)} version=${snapshot.version || '?'}`);
    return snapshot;
  }

  if (decision.action === 'unsupported') {
    log(`unsupported binary: ${decision.reason}`);
    return { ...snapshot, ok: false, patched: false };
  }

  const previous = sha256; // 观测到的补丁前哈希（覆盖后即新版本的哈希）
  const applied = cliUnlock.applyAgyCliUnlock({ binaryPath });
  if (!applied.ok) {
    const busy = /EBUSY|EPERM|EACCES|being used by another process/i.test(String(applied.error || ''));
    log(`patch failed${busy ? ' (binary busy)' : ''}: ${applied.error}`);
    return {
      ...snapshot,
      ok: false,
      action: busy ? 'deferred' : 'error',
      deferred: busy,
      reason: applied.error,
    };
  }

  const afterSha = sha256File(binaryPath);
  const version = readCliVersion(binaryPath);
  writeJsonAtomic(paths.stateFile, {
    binaryPath,
    sha256: afterSha,
    size: fs.statSync(binaryPath).size,
    mtimeMs: fs.statSync(binaryPath).mtimeMs,
    version,
    patched: true,
    updatedAt: new Date().toISOString(),
  });
  const pruned = pruneBackups(paths.backupDir);
  log(
    `repatch ok${previous ? ' (detected overwrite)' : ''}: sha ${previous ? previous.slice(0, 12) : '-'} -> ${afterSha.slice(0, 12)} ` +
      `version=${version || '?'} changed=${applied.changed} backups_removed=${pruned.removed}`
  );
  return {
    ...snapshot,
    action: applied.changed ? 'patched' : 'none',
    reason: decision.reason,
    sha256: afterSha,
    version,
    patched: true,
    changed: Boolean(applied.changed),
    backupPath: applied.backupPath || null,
  };
}

function statusReport(options = {}) {
  const paths = getPaths(options);
  const record = readJson(paths.stateFile);
  const detected = cliUnlock.detectAgyCliBinary();
  const report = {
    ok: true,
    platform: process.platform,
    taskName: TASK_NAME,
    binaryPath: detected.found ? detected.realPath : null,
    installed: Boolean(detected.found),
    record: record || null,
    current: null,
    taskInstalled: process.platform === 'win32' ? taskExists(TASK_NAME) : false,
    logonTaskInstalled: process.platform === 'win32' ? taskExists(TASK_NAME_LOGON) : false,
    startupShortcutInstalled: fs.existsSync(paths.startupShortcut),
    startupShortcut: paths.startupShortcut,
    launcher: fs.existsSync(paths.launcherFile) ? paths.launcherFile : null,
    logFile: paths.logFile,
    stateFile: paths.stateFile,
    backups: (() => {
      try {
        return fs
          .readdirSync(paths.backupDir)
          .filter((n) => /^agy\.exe_.*\.orig$/i.test(n))
          .map((n) => ({ name: n, size: fs.statSync(path.join(paths.backupDir, n)).size }))
          .sort((a, b) => b.size - a.size);
      } catch {
        return [];
      }
    })(),
  };
  if (detected.found && detected.realPath) {
    const stat = fs.statSync(detected.realPath);
    const sha256 = sha256File(detected.realPath);
    const analysis = cliUnlock.analyzeAgyCli({ binaryPath: detected.realPath });
    report.current = {
      sha256,
      size: stat.size,
      mtime: new Date(stat.mtimeMs).toISOString(),
      status: analysis.status,
      format: analysis.format || null,
      arch: analysis.arch || null,
      version: (record && record.sha256 === sha256 && record.version) || readCliVersion(detected.realPath),
    };
    report.upToDate = Boolean(record && record.sha256 === sha256 && analysis.status === 'patched');
  }
  return report;
}

function installTask(options = {}) {
  if (process.platform !== 'win32') {
    throw new Error('计划任务仅支持 Windows');
  }
  const intervalMin = Number(options.intervalMin) > 0 ? Number(options.intervalMin) : DEFAULT_INTERVAL_MIN;
  const guardScript = path.resolve(__filename);
  const paths = getPaths(options);

  // 优先用隐藏窗口的 VBScript 启动器，避免每 15 分钟弹一次控制台
  let command = buildTaskCommand({ nodePath: process.execPath, guardScript });
  let launcher = null;
  const wscript = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
  if (fs.existsSync(wscript)) {
    const launcherPath = paths.launcherFile;
    fs.mkdirSync(path.dirname(launcherPath), { recursive: true });
    fs.writeFileSync(
      launcherPath,
      buildHiddenLauncherScript({ nodePath: process.execPath, guardScript }),
      'utf8'
    );
    command = `"${wscript}" "${launcherPath}"`;
    launcher = launcherPath;
  }

  const results = { ok: false, taskName: TASK_NAME, command, intervalMin, launcher, created: [], failed: [] };

  const create = runSchtasks(schtasksArgsCreate({ taskName: TASK_NAME, command, intervalMin }));
  if (create.ok) results.created.push(TASK_NAME);
  else results.failed.push({ task: TASK_NAME, error: create.stderr || create.stdout });

  const logon = runSchtasks(schtasksArgsCreateLogon({ taskName: TASK_NAME_LOGON, command }));
  if (logon.ok) {
    results.created.push(TASK_NAME_LOGON);
  } else {
    results.failed.push({ task: TASK_NAME_LOGON, error: logon.stderr || logon.stdout });
    // ONLOGON 任务需要管理员权限；普通用户退化为「启动文件夹」快捷方式（无需提权）
    try {
      const { createWindowsShortcut } = require(path.join(ROOT, 'payload', 'dist', 'hakimi-windows.js'));
      fs.mkdirSync(path.dirname(paths.startupShortcut), { recursive: true });
      const shortcut = createWindowsShortcut({
        target: wscript,
        args: `"${launcher || ''}"`,
        workingDir: paths.stateDir,
        shortcutPath: paths.startupShortcut,
      });
      if (shortcut.ok) {
        results.startupShortcut = paths.startupShortcut;
        results.created.push('startup-shortcut');
      } else {
        results.failed.push({ task: 'startup-shortcut', error: shortcut.error || 'shortcut failed' });
      }
    } catch (e) {
      results.failed.push({ task: 'startup-shortcut', error: e.message });
    }
  }

  results.ok = results.created.length > 0;
  results.taskInstalled = taskExists(TASK_NAME);
  results.logonTaskInstalled = taskExists(TASK_NAME_LOGON);
  if (results.ok) {
    const first = applyOnce(options);
    results.initialApply = first;
  }
  appendLog(
    getPaths(options).logFile,
    `task install interval=${intervalMin}m created=[${results.created.join(',')}] failed=[${results.failed
      .map((f) => f.task)
      .join(',')}]`
  );
  return results;
}

function uninstallTask(options = {}) {
  if (process.platform !== 'win32') {
    throw new Error('计划任务仅支持 Windows');
  }
  const paths = getPaths(options);
  const results = { ok: true, removed: [], failed: [] };
  for (const taskName of [TASK_NAME, TASK_NAME_LOGON]) {
    const res = runSchtasks(schtasksArgsDelete(taskName));
    if (res.ok) results.removed.push(taskName);
    else results.failed.push({ task: taskName, error: res.stderr || res.stdout });
  }
  for (const file of [paths.startupShortcut, paths.launcherFile]) {
    if (fs.existsSync(file)) {
      try {
        fs.rmSync(file, { force: true });
        results.removed.push(path.basename(file));
      } catch (e) {
        results.failed.push({ task: path.basename(file), error: e.message });
      }
    }
  }
  results.ok = results.removed.length > 0 || results.failed.every((f) => /cannot find|找不到|拒绝访问/i.test(f.error));
  appendLog(paths.logFile, `task uninstall removed=[${results.removed.join(',')}]`);
  return results;
}

function parseArgs(argv) {
  const opts = {
    command: 'apply',
    json: false,
    quiet: false,
    intervalMin: DEFAULT_INTERVAL_MIN,
    force: false,
  };
  const names = ['status', 'apply', 'install', 'uninstall', 'watch', 'install-timer', 'uninstall-timer', 'timer-status'];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (names.includes(a)) opts.command = a;
    else if (a === '--json') opts.json = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--interval') {
      const v = Number(argv[++i]);
      if (!(v > 0)) throw new Error('--interval 需要一个正整数（分钟）');
      opts.intervalMin = v;
    } else if (a === '-h' || a === '--help') {
      opts.command = 'help';
    } else {
      throw new Error(`未知参数: ${a}`);
    }
  }
  if (opts.command === 'install-timer') opts.command = 'install';
  if (opts.command === 'uninstall-timer') opts.command = 'uninstall';
  if (opts.command === 'timer-status') opts.command = 'status';
  return opts;
}

const HELP = `用法: node scripts/windows/agy-guard.js [命令] [选项]

命令:
  status              查看二进制、解锁状态、备份与计划任务
  apply               检查一次并在必要时重新解锁（默认命令）
  install             注册计划任务（默认每 15 分钟 + 登录时）
  uninstall           删除计划任务
  watch               前台常驻监听（调试用）

选项:
  --interval <分钟>   计划任务检查间隔（默认 15）
  --force             忽略记录，强制重新分析
  --json              以 JSON 输出
  --quiet             静默（计划任务使用）
`;

function printHuman(result, command) {
  if (command === 'status') {
    const current = result.current;
    console.log(`agy CLI: ${result.installed ? result.binaryPath : '未安装'}`);
    if (current) {
      console.log(`  版本: ${current.version || '?'}  (${current.format || '?'} ${current.arch || '?'})`);
      console.log(`  状态: ${current.status}  sha256=${current.sha256.slice(0, 16)}…`);
      console.log(`  修改时间: ${current.mtime}`);
    }
    const record = result.record;
    console.log(`  记录: ${record && record.sha256 ? `${record.sha256.slice(0, 16)}… patched=${record.patched !== false} @ ${record.updatedAt || '?'}` : '无'}`);
    console.log(`  计划任务: 每周期=${result.taskInstalled ? '已安装' : '未安装'}  登录时=${result.logonTaskInstalled || result.startupShortcutInstalled ? '已安装' : '未安装'}`);
    console.log(`  备份: ${result.backups.length} 份`);
    console.log(`  日志: ${result.logFile}`);
    console.log(result.upToDate ? '  ✅ 当前已是最新解锁状态' : '  ⚠️ 需要重新解锁（运行 apply）');
    return;
  }
  if (!result.ok && result.action !== 'missing') {
    console.error(`❌ ${result.reason || '操作失败'}`);
    return;
  }
  if (result.action === 'missing') {
    console.log('agy CLI 未安装，跳过');
    return;
  }
  if (result.action === 'deferred') {
    console.log('agy 正在运行，本轮跳过，下个周期会重试');
    return;
  }
  const verb = result.changed ? '已重新解锁' : '无需改动';
  console.log(`${verb}: ${result.binaryPath || ''} version=${result.version || '?'} action=${result.action} (${result.reason || ''})`);
}

function watchLoop(options) {
  const paths = getPaths(options);
  const target = (() => {
    const d = cliUnlock.detectAgyCliBinary();
    return d.found ? d.realPath : null;
  })();
  const run = () => {
    try {
      const res = applyOnce(options);
      if (!options.quiet && res.action !== 'none') printHuman(res, 'apply');
    } catch (e) {
      appendLog(paths.logFile, `watch apply failed: ${e.message}`);
    }
  };
  run();
  let timer = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      run();
      schedule();
    }, 2000);
  };
  if (target) {
    try {
      fs.watch(path.dirname(target), (_event, filename) => {
        if (!filename || /^agy\.exe$/i.test(filename)) schedule();
      });
    } catch (e) {
      appendLog(paths.logFile, `watch failed: ${e.message}`);
    }
  }
  const interval = setInterval(run, 5 * 60 * 1000);
  process.on('SIGINT', () => {
    clearInterval(interval);
    process.exit(0);
  });
  console.log('agy-guard 正在监听（Ctrl+C 退出）');
  return new Promise(() => {});
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  if (opts.command === 'help') {
    console.log(HELP);
    return;
  }

  if (opts.command === 'status') {
    const report = statusReport(opts);
    if (opts.json) console.log(JSON.stringify(report, null, 2));
    else printHuman(report, 'status');
    return;
  }

  if (opts.command === 'install') {
    const res = installTask(opts);
    if (opts.json) console.log(JSON.stringify(res, null, 2));
    else {
      console.log(`计划任务已创建: ${res.created.join(', ') || '（无）'}  间隔=${res.intervalMin} 分钟`);
      for (const f of res.failed) console.log(`  未创建 ${f.task}: ${f.error.split(/\r?\n/)[0]}`);
      if (res.initialApply) printHuman(res.initialApply, 'apply');
    }
    if (!res.ok) process.exit(1);
    return;
  }

  if (opts.command === 'uninstall') {
    const res = uninstallTask(opts);
    if (opts.json) console.log(JSON.stringify(res, null, 2));
    else console.log(`已删除计划任务: ${res.removed.join(', ') || '（无）'}`);
    if (!res.ok) process.exit(1);
    return;
  }

  if (opts.command === 'watch') {
    await watchLoop(opts);
    return;
  }

  const paths = getPaths(opts);
  const lock = acquireLock(paths.lockFile);
  if (!lock.ok) {
    if (opts.json) console.log(JSON.stringify({ ok: true, action: 'skipped', reason: lock.reason }));
    else if (!opts.quiet) console.log(`跳过：${lock.reason}`);
    return;
  }
  let res;
  try {
    res = applyOnce(opts);
  } finally {
    releaseLock(paths.lockFile);
  }
  if (opts.json) console.log(JSON.stringify(res, null, 2));
  else if (!opts.quiet) printHuman(res, 'apply');
  if (!res.ok && res.action !== 'deferred') process.exit(1);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(`❌ agy-guard 失败: ${e && e.message ? e.message : e}`);
    process.exit(1);
  });
}

module.exports = {
  TASK_NAME,
  TASK_NAME_LOGON,
  DEFAULT_INTERVAL_MIN,
  BACKUP_KEEP,
  getPaths,
  sha256File,
  evaluateAgyState,
  buildTaskCommand,
  buildHiddenLauncherScript,
  schtasksArgsCreate,
  schtasksArgsCreateLogon,
  schtasksArgsQuery,
  schtasksArgsDelete,
  pruneBackups,
  applyOnce,
  statusReport,
  installTask,
  uninstallTask,
  parseArgs,
};

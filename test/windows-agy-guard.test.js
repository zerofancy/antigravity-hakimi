'use strict';

/**
 * Windows `agy` 解锁守护器（scripts/windows/agy-guard.js）单元测试。
 *
 * 覆盖：覆盖检测决策、计划任务命令构造、备份保留策略、参数解析与状态目录解析。
 * 不启动真实计划任务、不改动本机 agy 二进制。
 */

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const guard = require(path.join(ROOT, 'scripts', 'windows', 'agy-guard.js'));

test('evaluateAgyState: unchanged hash means no action', () => {
  const res = guard.evaluateAgyState({
    record: { sha256: 'a'.repeat(64), patched: true },
    stat: { size: 100 },
    sha256: 'a'.repeat(64),
  });
  assert.equal(res.action, 'none');
  assert.equal(res.patched, true);
});

test('evaluateAgyState: replaced binary is detected as patch candidate', () => {
  const res = guard.evaluateAgyState({
    record: { sha256: 'a'.repeat(64), patched: true },
    stat: { size: 200 },
    sha256: 'b'.repeat(64),
    analysis: { status: 'unpatched' },
  });
  assert.equal(res.action, 'patch');
  assert.match(res.reason, /replaced by update/);
});

test('evaluateAgyState: first run and already-patched adoption', () => {
  const first = guard.evaluateAgyState({
    record: null,
    stat: { size: 1 },
    sha256: 'c'.repeat(64),
    analysis: { status: 'unpatched' },
  });
  assert.equal(first.action, 'patch');
  assert.equal(first.reason, 'first run');

  const adopted = guard.evaluateAgyState({
    record: { sha256: 'dead', patched: true },
    stat: { size: 1 },
    sha256: 'c'.repeat(64),
    analysis: { status: 'patched' },
  });
  assert.equal(adopted.action, 'record');
  assert.equal(adopted.patched, true);
});

test('evaluateAgyState: missing and unsupported binaries are reported', () => {
  assert.equal(guard.evaluateAgyState({ stat: null }).action, 'missing');
  const unsupported = guard.evaluateAgyState({
    stat: { size: 1 },
    sha256: 'd'.repeat(64),
    analysis: { status: 'unsupported', reason: '仅支持 PE' },
  });
  assert.equal(unsupported.action, 'unsupported');
  assert.match(unsupported.reason, /仅支持 PE/);
});

test('buildTaskCommand quotes node and guard paths', () => {
  const cmd = guard.buildTaskCommand({
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    guardScript: 'C:\\repo\\scripts\\windows\\agy-guard.js',
  });
  assert.equal(
    cmd,
    '"C:\\Program Files\\nodejs\\node.exe" "C:\\repo\\scripts\\windows\\agy-guard.js" apply --quiet'
  );
});

test('buildHiddenLauncherScript produces a windowless VBScript with doubled quotes', () => {
  const vbs = guard.buildHiddenLauncherScript({
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    guardScript: 'C:\\repo\\scripts\\windows\\agy-guard.js',
  });
  assert.match(vbs, /CreateObject\("WScript\.Shell"\)/);
  assert.match(vbs, /^sh\.Run "/m);
  assert.match(vbs, /, 0, False/);
  // VBScript 字符串内的双引号必须成对转义
  assert.ok(vbs.includes('""C:\\Program Files\\nodejs\\node.exe""'));
  assert.ok(vbs.includes('""C:\\repo\\scripts\\windows\\agy-guard.js""'));
});

test('schtasks argument builders match the documented task layout', () => {
  assert.deepEqual(
    guard.schtasksArgsCreate({ taskName: 'T', command: 'cmd', intervalMin: 15 }),
    ['/Create', '/TN', 'T', '/TR', 'cmd', '/SC', 'MINUTE', '/MO', '15', '/F']
  );
  assert.deepEqual(
    guard.schtasksArgsCreateLogon({ taskName: 'T2', command: 'cmd' }),
    ['/Create', '/TN', 'T2', '/TR', 'cmd', '/SC', 'ONLOGON', '/F']
  );
  assert.deepEqual(guard.schtasksArgsQuery('T'), ['/Query', '/TN', 'T', '/FO', 'LIST']);
  assert.deepEqual(guard.schtasksArgsDelete('T'), ['/Delete', '/TN', 'T', '/F']);
});

test('pruneBackups keeps only the newest backups', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-agy-guard-'));
  try {
    for (let i = 0; i < 4; i++) {
      const file = path.join(dir, `agy.exe_${'0'.repeat(11)}${i}.orig`);
      fs.writeFileSync(file, 'x');
      const t = new Date(Date.now() - (4 - i) * 60_000);
      fs.utimesSync(file, t, t);
    }
    fs.writeFileSync(path.join(dir, 'unrelated.txt'), 'x');

    const res = guard.pruneBackups(dir, 2);
    assert.equal(res.removed, 2);
    const left = fs.readdirSync(dir).filter((n) => n.endsWith('.orig'));
    assert.equal(left.length, 2);
    // 最新的两份（i=2,3）必须保留
    assert.ok(left.includes('agy.exe_000000000002.orig'));
    assert.ok(left.includes('agy.exe_000000000003.orig'));
    assert.ok(fs.existsSync(path.join(dir, 'unrelated.txt')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parseArgs accepts command aliases and interval parsing', () => {
  assert.equal(guard.parseArgs([]).command, 'apply');
  assert.equal(guard.parseArgs(['status']).command, 'status');
  assert.equal(guard.parseArgs(['install-timer', '--interval', '5']).command, 'install');
  assert.equal(guard.parseArgs(['install-timer', '--interval', '5']).intervalMin, 5);
  assert.equal(guard.parseArgs(['timer-status']).command, 'status');
  assert.equal(guard.parseArgs(['uninstall-timer']).command, 'uninstall');
  assert.equal(guard.parseArgs(['apply', '--quiet', '--json']).quiet, true);
  assert.throws(() => guard.parseArgs(['--interval', '0']), /正整数/);
  assert.throws(() => guard.parseArgs(['--nope']), /未知参数/);
});

test('getPaths honours LOCALAPPDATA overrides', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-agy-paths-'));
  const prev = process.env.LOCALAPPDATA;
  try {
    process.env.LOCALAPPDATA = tmp;
    const paths = guard.getPaths();
    assert.ok(paths.stateFile.toLowerCase().startsWith(path.join(tmp, 'hakimi').toLowerCase()));
    assert.ok(paths.logFile.toLowerCase().includes('agy-guard.log'));
    assert.ok(paths.backupDir.toLowerCase().includes('cli-unlock'));
  } finally {
    if (prev === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = prev;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

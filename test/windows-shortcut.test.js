'use strict';

/**
 * `scripts/windows/make-shortcut.js` 单元测试：
 * 参数解析与开始菜单/桌面目录解析（不实际创建快捷方式）。
 */

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const shortcut = require(path.join(ROOT, 'scripts', 'windows', 'make-shortcut.js'));

test('make-shortcut parseArgs defaults and options', () => {
  const defaults = shortcut.parseArgs([]);
  assert.equal(defaults.name, '哈基米');
  assert.equal(defaults.desktop, false);
  assert.equal(defaults.remove, false);
  assert.equal(defaults.installDir, null);

  const custom = shortcut.parseArgs(['--install-dir', 'D:\\Apps\\哈基米', '--name', 'Hakimi', '--desktop', '--json']);
  assert.equal(custom.installDir, 'D:\\Apps\\哈基米');
  assert.equal(custom.name, 'Hakimi');
  assert.equal(custom.desktop, true);
  assert.equal(custom.json, true);

  const remove = shortcut.parseArgs(['--remove']);
  assert.equal(remove.remove, true);

  assert.throws(() => shortcut.parseArgs(['--install-dir']), /缺少取值/);
  assert.throws(() => shortcut.parseArgs(['--unknown']), /未知参数/);
});

test('make-shortcut resolves the Start Menu folder from APPDATA', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-shortcut-'));
  const prev = process.env.APPDATA;
  try {
    process.env.APPDATA = tmp;
    const dir = shortcut.startMenuDir();
    assert.equal(dir, path.join(tmp, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
  } finally {
    if (prev === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = prev;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('make-shortcut resolves a desktop directory when one exists', () => {
  const dir = shortcut.desktopDir();
  assert.ok(typeof dir === 'string' && dir.length > 0);
});

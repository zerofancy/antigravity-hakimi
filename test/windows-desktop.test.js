'use strict';

/**
 * Windows 桌面客户端构建流水线单元测试（不依赖真实官方安装包）。
 *
 * 覆盖：官方清单解析与下载白名单、官方安装目录只读守卫、
 * 便携安装 / 启动器 / 自检、以及 patchWindowsAppDir 的错误路径。
 */

const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const win = require(path.join(ROOT, 'payload', 'dist', 'hakimi-windows.js'));
const linux = require(path.join(ROOT, 'payload', 'dist', 'hakimi-linux.js'));

function withTempLocalAppData(fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-win-appdata-'));
  const prev = process.env.LOCALAPPDATA;
  const prevProgramFiles = process.env.ProgramFiles;
  process.env.LOCALAPPDATA = tmp;
  process.env.ProgramFiles = path.join(tmp, 'ProgramFiles');
  try {
    return fn(tmp);
  } finally {
    if (prev === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = prev;
    if (prevProgramFiles === undefined) delete process.env.ProgramFiles;
    else process.env.ProgramFiles = prevProgramFiles;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function buildFakeInstalledApp(root, { version = '2.38.0', asarBody = 'asar-bytes', patched = true } = {}) {
  fs.mkdirSync(path.join(root, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(root, win.EXE_NAME), 'MZ fake');
  fs.writeFileSync(path.join(root, 'resources', 'app.asar'), asarBody);
  const meta = {
    product: 'hakimi-windows',
    platform: 'win32',
    arch: 'x64',
    antigravityVersion: version,
    asarSha256: sha256(Buffer.from(asarBody)),
    languageServer: [
      {
        path: path.join('resources', 'bin', 'language_server.exe'),
        format: 'PE64',
        arch: 'x64',
        beforeStatus: 'unpatched',
        afterStatus: patched ? 'patched' : 'unpatched',
        changed: patched,
      },
    ],
  };
  fs.writeFileSync(path.join(root, 'resources', win.META_FILE), `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

test('Windows manifest parsing picks the .exe asset and enforces the download allowlist', () => {
  const manifestText = [
    'version: 2.38.0',
    'files:',
    '  - url: https://storage.googleapis.com/antigravity-public/antigravity-hub/2.38.0/windows-x64/Antigravity-x64.exe',
    '    sha512: abc',
    '    size: 173276120',
    'path: Antigravity-x64.exe',
    'sha512: abc',
    '',
  ].join('\n');

  const manifest = linux.parseUpdateManifest(manifestText);
  assert.equal(manifest.version, '2.38.0');
  const asset = win.resolveWindowsAsset(manifest);
  assert.equal(asset.fileName, 'Antigravity-x64.exe');
  assert.equal(asset.size, 173276120);
  assert.equal(asset.sha512, 'abc');

  // 非白名单主机的资产必须被拒绝
  const hostile = linux.parseUpdateManifest(
    ['version: 1.0.0', 'files:', '  - url: https://evil.example.com/Antigravity.exe', '    size: 1', ''].join('\n')
  );
  assert.throws(() => win.resolveWindowsAsset(hostile), /白名单|不允许|allowlist/i);

  // 没有 .exe 资产时明确报错
  const empty = linux.parseUpdateManifest(['version: 1.0.0', 'files:', '  - url: https://storage.googleapis.com/x/Antigravity.AppImage', ''].join('\n'));
  assert.throws(() => win.resolveWindowsAsset(empty), /未找到 \.exe/);
});

test('official Windows install roots are strictly protected', () => {
  withTempLocalAppData((tmp) => {
    const official = path.join(tmp, 'Programs', 'Antigravity');
    const officialNested = path.join(official, 'resources', 'app.asar');
    const programFilesOfficial = path.join(tmp, 'ProgramFiles', 'Antigravity', 'Antigravity.exe');
    const hakimi = path.join(tmp, 'Programs', '哈基米');

    assert.equal(win.isOfficialWindowsAntigravityPath(official), true);
    assert.equal(win.isOfficialWindowsAntigravityPath(officialNested), true);
    assert.equal(win.isOfficialWindowsAntigravityPath(programFilesOfficial), true);
    assert.equal(win.isOfficialWindowsAntigravityPath(hakimi), false);
    assert.equal(win.isOfficialWindowsAntigravityPath(path.join(tmp, 'Programs', 'AntigravityCustom')), false);

    assert.throws(
      () => win.assertNotOfficialWindowsAntigravityApp(officialNested, 'write'),
      /拒绝写入官方 Antigravity 安装目录/
    );
    assert.doesNotThrow(() => win.assertNotOfficialWindowsAntigravityApp(path.join(hakimi, 'x'), 'write'));
  });
});

test('installWindowsApp copies the app, writes a launcher and replaces previous installs', () => {
  withTempLocalAppData((tmp) => {
    const appDir = path.join(tmp, 'stage', 'app');
    buildFakeInstalledApp(appDir);
    const installDir = path.join(tmp, 'Programs', '哈基米');

    const first = win.installWindowsApp({ appDir, installDir, createShortcut: false });
    assert.equal(first.installDir, installDir);
    assert.equal(fs.existsSync(path.join(installDir, win.EXE_NAME)), true);
    assert.equal(fs.existsSync(path.join(installDir, 'resources', 'app.asar')), true);
    const launcher = fs.readFileSync(first.launcherPath, 'utf8');
    assert.match(launcher, /start "" "%~dp0Antigravity\.exe"/);

    // 二次安装覆盖旧目录
    fs.writeFileSync(path.join(installDir, 'stale.txt'), 'old');
    buildFakeInstalledApp(appDir, { version: '2.39.0' });
    const second = win.installWindowsApp({ appDir, installDir, createShortcut: false });
    assert.equal(fs.existsSync(path.join(second.installDir, 'stale.txt')), false);
    const self = win.inspectWindowsInstall({ installDir });
    assert.equal(self.ok, true, self.problems.join('; '));
  });
});

test('installWindowsApp refuses official install directories', () => {
  withTempLocalAppData((tmp) => {
    const appDir = path.join(tmp, 'stage', 'app');
    buildFakeInstalledApp(appDir);
    const official = path.join(tmp, 'Programs', 'Antigravity');
    assert.throws(
      () => win.installWindowsApp({ appDir, installDir: official, createShortcut: false }),
      /拒绝写入官方 Antigravity 安装目录/
    );
  });
});

test('inspectWindowsInstall reports missing files, version drift and unpatched language_server', () => {
  withTempLocalAppData((tmp) => {
    const installDir = path.join(tmp, 'Programs', '哈基米');
    buildFakeInstalledApp(installDir);

    const ok = win.inspectWindowsInstall({ installDir });
    assert.equal(ok.ok, true, ok.problems.join('; '));

    // language_server 未解锁
    buildFakeInstalledApp(installDir, { patched: false });
    const unpatched = win.inspectWindowsInstall({ installDir });
    assert.equal(unpatched.ok, false);
    assert.ok(unpatched.problems.some((p) => /未处于地区解锁状态/.test(p)));

    // asar 摘要漂移
    buildFakeInstalledApp(installDir);
    fs.writeFileSync(path.join(installDir, 'resources', 'app.asar'), 'tampered');
    const drifted = win.inspectWindowsInstall({ installDir });
    assert.equal(drifted.ok, false);
    assert.ok(drifted.problems.some((p) => /摘要与构建元数据不一致/.test(p)));

    // 主程序缺失
    fs.rmSync(path.join(installDir, win.EXE_NAME));
    const missing = win.inspectWindowsInstall({ installDir });
    assert.ok(missing.problems.some((p) => /缺少主程序/.test(p)));
  });
});

test('patchWindowsAppDir refuses official dirs and reports a missing app.asar clearly', () => {
  withTempLocalAppData((tmp) => {
    const official = path.join(tmp, 'Programs', 'Antigravity');
    fs.mkdirSync(path.join(official, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(official, 'resources', 'app.asar'), 'x');
    assert.throws(() => win.patchWindowsAppDir(official), /拒绝写入官方 Antigravity 安装目录/);

    const empty = path.join(tmp, 'stage', 'empty');
    fs.mkdirSync(empty, { recursive: true });
    assert.throws(() => win.patchWindowsAppDir(empty), /未找到 resources\/app\.asar/);
  });
});

test('findSevenZip rejects a missing explicit path and extractInstaller fails with guidance', () => {
  assert.throws(() => win.findSevenZip({ sevenZipPath: path.join(os.tmpdir(), 'nope-7z.exe') }), /指定的 7-Zip 不存在/);

  // 标准安装目录（不在 PATH 上）也能被发现
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-win-7zip-'));
  try {
    const dir = path.join(tmp, '7-Zip');
    fs.mkdirSync(dir, { recursive: true });
    const fake = path.join(dir, '7z.exe');
    fs.writeFileSync(fake, 'MZ');
    const found = win.findSevenZip({ searchDirs: [dir] });
    assert.equal(found, fake);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-win-extract-'));
  try {
    const installer = path.join(tmp2, 'Antigravity-x64.exe');
    fs.writeFileSync(installer, 'MZ fake installer');
    assert.throws(
      () => win.extractInstaller(installer, path.join(tmp2, 'out'), { sevenZipPath: path.join(tmp2, 'nope-7z.exe') }),
      /指定的 7-Zip 不存在/
    );
  } finally {
    fs.rmSync(tmp2, { recursive: true, force: true });
  }
});

test('pruneNsisArtifacts removes installer leftovers but keeps the app payload', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-win-prune-'));
  try {
    fs.mkdirSync(path.join(tmp, '$PLUGINSDIR'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '$PLUGINSDIR', 'nsis7z.dll'), 'x');
    fs.mkdirSync(path.join(tmp, '$R0'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '$R0', 'Uninstall Antigravity.exe'), 'x');
    fs.writeFileSync(path.join(tmp, 'Uninstall Antigravity.exe'), 'x');
    fs.writeFileSync(path.join(tmp, win.EXE_NAME), 'MZ');
    fs.mkdirSync(path.join(tmp, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'resources', 'app.asar'), 'asar');

    win.pruneNsisArtifacts(tmp);

    assert.equal(fs.existsSync(path.join(tmp, '$PLUGINSDIR')), false);
    assert.equal(fs.existsSync(path.join(tmp, '$R0')), false);
    assert.equal(fs.existsSync(path.join(tmp, 'Uninstall Antigravity.exe')), false);
    assert.equal(fs.existsSync(path.join(tmp, win.EXE_NAME)), true);
    assert.equal(fs.existsSync(path.join(tmp, 'resources', 'app.asar')), true);
    // 文件名相似但非安装器残留的目录必须保留
    fs.mkdirSync(path.join(tmp, 'resources', '$R0'), { recursive: true });
    win.pruneNsisArtifacts(tmp);
    assert.equal(fs.existsSync(path.join(tmp, 'resources', '$R0')), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Windows launcher script starts the bundled exe from its own directory', () => {
  const script = win.buildLauncherScript();
  assert.match(script, /@echo off/);
  assert.match(script, /start "" "%~dp0Antigravity\.exe" %\*/);
});

test('ASAR executable flag comparison is skipped on Windows targets only', () => {
  const packer = require(path.join(ROOT, 'payload', 'dist', 'hakimi-asar-packer.js'));
  assert.equal(packer.shouldStrictlyCompareExecutable('win32'), false);
  assert.equal(packer.shouldStrictlyCompareExecutable('darwin'), true);
  assert.equal(packer.shouldStrictlyCompareExecutable('linux'), true);
});

test('assembleIco writes a valid ICONDIR with PNG-compressed entries', () => {
  const png16 = Buffer.from('PNG16');
  const png256 = Buffer.from('PNG256!');
  const ico = win.assembleIco([
    { size: 16, png: png16 },
    { size: 256, png: png256 },
  ]);
  assert.equal(ico.readUInt16LE(0), 0); // reserved
  assert.equal(ico.readUInt16LE(2), 1); // type: icon
  assert.equal(ico.readUInt16LE(4), 2); // image count

  const dirBase = 6;
  assert.equal(ico.readUInt8(dirBase), 16);
  assert.equal(ico.readUInt8(dirBase + 1), 16);
  assert.equal(ico.readUInt16LE(dirBase + 4), 1);
  assert.equal(ico.readUInt16LE(dirBase + 6), 32);
  assert.equal(ico.readUInt32LE(dirBase + 8), png16.length);
  assert.equal(ico.readUInt32LE(dirBase + 12), 6 + 32);

  const second = dirBase + 16;
  assert.equal(ico.readUInt8(second), 0); // 256 以 0 表示
  assert.equal(ico.readUInt8(second + 1), 0);
  assert.equal(ico.readUInt32LE(second + 12), 6 + 32 + png16.length);
  assert.deepEqual(ico.subarray(6 + 32, 6 + 32 + png16.length), png16);

  assert.throws(() => win.assembleIco([]), /至少一个图标条目/);
});

test('convertImageToIco passes through .ico and converts bitmaps on Windows', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-win-ico-'));
  try {
    const srcIco = path.join(tmp, 'src.ico');
    const outIco = path.join(tmp, 'out.ico');
    fs.writeFileSync(srcIco, Buffer.from('ICO-BYTES'));
    const copied = win.convertImageToIco({ inputPath: srcIco, outputPath: outIco });
    assert.equal(copied.passthrough, true);
    assert.deepEqual(fs.readFileSync(outIco), Buffer.from('ICO-BYTES'));

    if (process.platform !== 'win32') {
      t.skip('仅 Windows 上通过 System.Drawing 转换位图');
      return;
    }
    // 1x1 透明 PNG -> 多尺寸 ICO
    const srcPng = path.join(tmp, 'src.png');
    const onePixelPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    fs.writeFileSync(srcPng, onePixelPng);
    const converted = win.convertImageToIco({ inputPath: srcPng, outputPath: path.join(tmp, 'gen.ico') });
    assert.equal(converted.ok, true);
    assert.equal(converted.sizes.length, 7);
    const ico = fs.readFileSync(converted.outputPath);
    assert.equal(ico.readUInt16LE(2), 1);
    assert.equal(ico.readUInt16LE(4), 7);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

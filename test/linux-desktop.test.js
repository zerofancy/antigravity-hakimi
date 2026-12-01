'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const linux = require(path.join(ROOT, 'payload', 'dist', 'hakimi-linux.js'));
const { generateMeterPreloadCode } = require(path.join(ROOT, 'payload', 'dist', 'modular-installer.js'));

const SAMPLE_MANIFEST = `version: 2.36.0
files:
  - url: https://storage.googleapis.com/antigravity-public/antigravity-hub/2.36.0/linux-x64/Antigravity.AppImage
    sha512: FJbbT1gPVMOgy7gu4uIXNHB5A3v8/K4qToOy5EJaE14eOR1NgD8UqcbjyfDOm0vWGalxSEQnFzM5FKYkj7S3eA==
    size: 223003987
  - url: https://storage.googleapis.com/antigravity-public/antigravity-hub/2.36.0/linux-x64/Antigravity.deb
    sha512: 1qYBoKu9BbyDZt/wjAmD0IvYr/mBEDwLl6T8VF4z8Be9BxR6INqzzFYpg7EPIbXsZvA3tPwNiF6CcbdRAQPOYQ==
    size: 183819604
path: Antigravity.AppImage
sha512: FJbbT1gPVMOgy7gu4uIXNHB5A3v8/K4qToOy5EJaE14eOR1NgD8UqcbjyfDOm0vWGalxSEQnFzM5FKYkj7S3eA==
`;

function writeSyntheticSquashfsSuperblock(buf, offset) {
  buf.write('hsqs', offset, 'latin1');
  buf.writeUInt32LE(131072, offset + 12);
  buf.writeUInt16LE(4, offset + 28);
  buf.writeUInt16LE(0, offset + 30);
}

test('parseUpdateManifest parses official linux-x64 manifest and minimal version-only yml', () => {
  const parsed = linux.parseUpdateManifest(SAMPLE_MANIFEST);
  assert.equal(parsed.version, '2.36.0');
  assert.equal(parsed.files.length, 2);
  assert.equal(parsed.files[0].size, 223003987);
  assert.match(parsed.files[0].url, /Antigravity\.AppImage$/);
  assert.equal(parsed.path, 'Antigravity.AppImage');

  const minimal = linux.parseUpdateManifest('version: 2.37.1\n');
  assert.equal(minimal.version, '2.37.1');
  assert.deepEqual(minimal.files, []);
});

test('resolveLinuxAsset prefers AppImage, enforces HTTPS + host allowlist', () => {
  const asset = linux.resolveLinuxAsset(linux.parseUpdateManifest(SAMPLE_MANIFEST));
  assert.match(asset.url, /\.AppImage$/);
  assert.equal(asset.size, 223003987);
  assert.ok(asset.sha512.length > 40);

  assert.throws(() => linux.assertAllowedUrl('http://storage.googleapis.com/a', linux.DOWNLOAD_HOSTS), /HTTPS/);
  assert.throws(() => linux.assertAllowedUrl('https://evil.example.com/a', linux.DOWNLOAD_HOSTS), /白名单/);

  assert.throws(
    () => linux.resolveLinuxAsset({ version: '1.0.0', files: [{ url: 'https://evil.example.com/x.AppImage' }] }),
    /白名单/
  );
});

test('readAppImageImageOffset resolves squashfs offset from ELF section table and falls back to magic scan', () => {
  const elF = Buffer.alloc(0x4000);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]).copy(elF, 0);
  elF.writeBigUInt64LE(0x1000n, 40);
  elF.writeUInt16LE(64, 58);
  elF.writeUInt16LE(2, 60);
  const imageOffset = 0x1000 + 2 * 64;
  writeSyntheticSquashfsSuperblock(elF, imageOffset);
  assert.equal(linux.readAppImageImageOffset(elF), imageOffset);

  const fallback = Buffer.alloc(0x4000);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]).copy(fallback, 0);
  writeSyntheticSquashfsSuperblock(fallback, 0x2000);
  assert.equal(linux.readAppImageImageOffset(fallback), 0x2000);

  assert.throws(() => linux.readAppImageImageOffset(Buffer.alloc(64, 0x78)), /ELF/);
});

test('isValidSquashfsSuperblock rejects non-squashfs, wrong version and non-power-of-two block size', () => {
  const ok = Buffer.alloc(128);
  writeSyntheticSquashfsSuperblock(ok, 0);
  assert.equal(linux.isValidSquashfsSuperblock(ok, 0), true);

  const badMagic = Buffer.from(ok);
  badMagic.write('xxxx', 0, 'latin1');
  assert.equal(linux.isValidSquashfsSuperblock(badMagic, 0), false);

  const badVersion = Buffer.from(ok);
  badVersion.writeUInt16LE(3, 28);
  assert.equal(linux.isValidSquashfsSuperblock(badVersion, 0), false);

  const badBlock = Buffer.from(ok);
  badBlock.writeUInt32LE(5000, 12);
  assert.equal(linux.isValidSquashfsSuperblock(badBlock, 0), false);
});

test('official Linux install paths are guarded while user-local targets are allowed', () => {
  for (const forbidden of [
    '/opt/Antigravity',
    '/opt/antigravity-hub/bin',
    '/usr/share/antigravity/resources',
    '/usr/lib/antigravity',
    '/etc/antigravity/conf',
  ]) {
    assert.equal(linux.isOfficialLinuxInstallPath(forbidden), true, forbidden);
    assert.throws(
      () => linux.assertNotOfficialLinuxInstallPath(forbidden, 'modify'),
      /official Antigravity Linux install path/
    );
  }
  const home = os.homedir();
  assert.equal(linux.isOfficialLinuxInstallPath(path.join(home, '.local/opt/antigravity-hakimi')), false);
});

test('installLinuxApp installs app dir, launcher, desktop entry and icon; re-install replaces old dir', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-linux-install-'));
  try {
    const appDir = path.join(tmp, 'appdir');
    fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(appDir, 'antigravity'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    fs.writeFileSync(path.join(appDir, 'AppRun'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    fs.writeFileSync(path.join(appDir, 'antigravity.png'), 'png');
    fs.writeFileSync(path.join(appDir, 'resources', 'app.asar'), 'asar');
    fs.writeFileSync(
      path.join(appDir, 'resources', 'hakimi-build-meta.json'),
      JSON.stringify({ product: 'hakimi-linux', antigravityVersion: '2.36.0' })
    );

    const home = path.join(tmp, 'home');
    const res = linux.installLinuxApp({ appDir, homeDir: home, version: '2.36.0' });
    assert.ok(fs.existsSync(path.join(res.installDir, 'AppRun')));
    assert.ok(fs.existsSync(res.launcherPath));
    assert.ok(fs.existsSync(res.desktopPath));
    assert.ok(fs.existsSync(res.iconPath));

    const launcher = fs.readFileSync(res.launcherPath, 'utf8');
    assert.match(launcher, /AppRun" --no-sandbox/);
    const desktop = fs.readFileSync(res.desktopPath, 'utf8');
    assert.match(desktop, /Name=哈基米/);
    assert.match(desktop, /Exec=.*AppRun --no-sandbox %U/);
    assert.match(desktop, /StartupWMClass=Antigravity/);

    const installed = linux.inspectLinuxInstall({ installDir: res.installDir });
    assert.equal(installed.regionStatus, null);
    assert.equal(installed.ok, true);

    fs.writeFileSync(path.join(appDir, 'marker.txt'), 'second');
    linux.installLinuxApp({ appDir, homeDir: home, version: '2.37.0' });
    assert.ok(fs.existsSync(path.join(res.installDir, 'marker.txt')));
    assert.match(fs.readFileSync(res.desktopPath, 'utf8'), /X-AppImage-Version=2\.37\.0/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('installLinuxApp refuses official install directories', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-linux-guard-'));
  try {
    const appDir = path.join(tmp, 'appdir');
    fs.mkdirSync(appDir, { recursive: true });
    assert.throws(
      () => linux.installLinuxApp({ appDir, installDir: '/opt/Antigravity/hakimi' }),
      /official Antigravity Linux install path/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('injected preload prunes macOS-only APIs on Linux but keeps the cross-platform bridge', () => {
  const code = generateMeterPreloadCode();
  const runFor = (platform) => {
    let exposed = null;
    const sandbox = {
      process: { platform },
      console,
      require: () => ({}),
      electron_1: {
        contextBridge: { exposeInMainWorld: (_name, api) => { exposed = api; } },
        ipcRenderer: { invoke: async () => ({}), on() {}, removeListener() {} },
        webUtils: {},
      },
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(code, sandbox);
    return exposed;
  };

  const mac = runFor('darwin');
  const lx = runFor('linux');
  for (const key of ['getAccountsStatus', 'getHakimiUpgradeStatus', 'getHakimiIconStatus']) {
    assert.equal(typeof mac[key], 'function', `darwin should expose ${key}`);
    assert.equal(typeof lx[key], 'undefined', `linux must not expose ${key}`);
  }
  for (const key of ['getHostPlatform', 'getTokenHistory', 'runCodeBlock', 'forkSession', 'compactSession']) {
    assert.equal(typeof lx[key], 'function', `linux should keep ${key}`);
  }
});

test('native updater bridge is a silent no-op outside macOS', () => {
  const updater = require(path.join(ROOT, 'payload', 'dist', 'hakimi-updater.js'));
  const bridge = updater.createNativeUpdaterBridge();
  assert.deepEqual(bridge.getLastState(), { type: 'idle' });
  assert.doesNotThrow(() => bridge.initAutoUpdater(false, null));
  assert.doesNotThrow(() => bridge.setAutoUpdateChecking(true));
  assert.doesNotThrow(() => bridge.broadcastState());
  const status = bridge.getHostUpdateStatus();
  assert.equal(status.updateAvailable, false);
  assert.equal(typeof bridge.checkForUpdates, 'function');
});

test('launchInExternalTerminal supports Linux terminal emulators', () => {
  const runner = require(path.join(ROOT, 'payload', 'dist', 'meter-shell-runner.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-linux-term-'));
  try {
    const binDir = path.join(tmp, 'bin');
    fs.mkdirSync(binDir);
    const fakeTerm = path.join(binDir, 'x-terminal-emulator');
    fs.writeFileSync(fakeTerm, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const calls = [];
    const res = runner.launchInExternalTerminal('echo hello', tmp, {
      platform: 'linux',
      env: { PATH: binDir },
      spawn: (bin, args) => {
        calls.push({ bin, args });
        return { unref() {} };
      },
    });
    assert.equal(res.ok, true);
    assert.equal(res.terminal, 'x-terminal-emulator');
    assert.match(res.scriptPath, /\.sh$/);
    assert.equal(fs.statSync(res.scriptPath).mode & 0o777, 0o700);
    assert.match(fs.readFileSync(res.scriptPath, 'utf8'), /^#!\/bin\/sh\n/);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].args, ['-e', res.scriptPath]);

    const none = runner.launchInExternalTerminal('echo hello', tmp, {
      platform: 'linux',
      env: { PATH: path.join(tmp, 'empty') },
      spawn: () => { throw new Error('should not spawn'); },
    });
    assert.equal(none.ok, false);
    assert.match(none.error, /终端模拟器/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

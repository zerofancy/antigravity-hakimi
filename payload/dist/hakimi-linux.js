'use strict';

/**
 * 哈基米 Linux 桌面客户端构建引擎（纯 Node 内置模块实现）
 *
 * 官方 Linux 桌面端仅提供 x86-64 的 AppImage / deb（更新源 `latest-x64-linux.yml`）。
 * 本模块复用与 macOS 版本完全相同的补丁内核：
 *   1. 从官方更新源下载 AppImage 并校验 SHA-512；
 *   2. 解析 ELF runtime 尾部 squashfs 偏移并解包 AppDir；
 *   3. 复用 `hakimi-asar-packer` 向 `resources/app.asar` 注入全部增强载荷；
 *   4. 复用 `meter-cli-unlock` 对 `resources/bin/language_server`（Go ELF64）做地区解锁；
 *   5. 写回 `resources/hakimi-build-meta.json`，并以同盘 rename 原子替换的方式安装到
 *      `~/.local/opt/antigravity-hakimi`，同时生成桌面启动器与 .desktop 入口。
 *
 * 该模块不修改官方安装目录（`/opt/Antigravity*`、`/usr/share/antigravity*` 等），
 * 也不修改任何 macOS `.app` bundle；所有写入目标均通过路径守卫。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const http = require('http');
const { spawnSync } = require('child_process');

const { computeAsarHeaderSha256 } = require('./asar-engine');
const { packHakimiAsar } = require('./hakimi-asar-packer');
const { analyzeAgyCli, applyAgyCliUnlock } = require('./meter-cli-unlock');

const MANIFEST_HOSTS = new Set([
  'antigravity-hub-auto-updater-974169037036.us-central1.run.app',
]);
const DOWNLOAD_HOSTS = new Set([
  'storage.googleapis.com',
]);
const DEFAULT_MANIFEST_URL =
  'https://antigravity-hub-auto-updater-974169037036.us-central1.run.app/manifest/latest-x64-linux.yml';
const SQUASHFS_MAGIC = 'hsqs';
const APP_NAME = '哈基米';
const LAUNCHER_NAME = 'hakimi';

const OFFICIAL_LINUX_PREFIXES = [
  '/opt/antigravity',
  '/opt/antigravity-hub',
  '/usr/lib/antigravity',
  '/usr/lib/antigravity-hub',
  '/usr/libexec/antigravity',
  '/usr/share/antigravity',
  '/etc/antigravity',
];

function normalizePathKey(p) {
  return path.resolve(String(p || '')).replace(/\/+$/, '').toLowerCase();
}

/** 判定目标路径是否属于官方 Linux 安装目录（禁止写入/替换）。 */
function isOfficialLinuxInstallPath(targetPath) {
  const norm = normalizePathKey(targetPath);
  if (!norm) return false;
  return OFFICIAL_LINUX_PREFIXES.some(
    (prefix) => norm === prefix || norm.startsWith(`${prefix}/`)
  );
}

function assertNotOfficialLinuxInstallPath(targetPath, actionDesc) {
  if (isOfficialLinuxInstallPath(targetPath)) {
    throw new Error(
      `Refusing to ${actionDesc || 'modify'} official Antigravity Linux install path: ${targetPath}`
    );
  }
}

/** 校验远端地址：必须 HTTPS 且命中白名单主机。 */
function assertAllowedUrl(rawUrl, hosts, label) {
  let u;
  try {
    u = new URL(String(rawUrl || ''));
  } catch {
    throw new Error(`${label || 'URL'} 无效: ${rawUrl}`);
  }
  if (u.protocol !== 'https:') {
    throw new Error(`${label || 'URL'} 必须使用 HTTPS: ${rawUrl}`);
  }
  if (!hosts.has(u.hostname)) {
    throw new Error(`${label || 'URL'} 主机不在白名单内: ${u.hostname}`);
  }
  return u;
}

/** 解析 electron-updater 风格的 `latest-x64-linux.yml`（兼容仅含 version 的极简清单）。 */
function parseUpdateManifest(ymlText) {
  const out = { version: null, files: [], path: null, sha512: null, releaseDate: null };
  let inFiles = false;
  let current = null;
  const lines = String(ymlText || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line || /^\s*#/.test(line)) continue;

    if (/^files:\s*$/.test(line)) {
      inFiles = true;
      current = null;
      continue;
    }

    const listMatch = line.match(/^\s*-\s*([A-Za-z0-9_-]+):\s*(.*)$/);
    if (inFiles && listMatch) {
      current = { [listMatch[1]]: listMatch[2].trim() };
      out.files.push(current);
      continue;
    }

    const kv = line.match(/^(\s*)([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const indent = kv[1].length;
    const key = kv[2];
    const value = kv[3].trim();

    if (inFiles && indent > 0 && current) {
      current[key] = value;
      continue;
    }

    if (indent === 0) {
      inFiles = false;
      current = null;
      if (key === 'size') {
        const n = Number(value);
        out.size = Number.isFinite(n) ? n : null;
      } else {
        out[key] = value || null;
      }
    }
  }

  for (const file of out.files) {
    if (file.size !== undefined && file.size !== null) {
      const n = Number(file.size);
      file.size = Number.isFinite(n) ? n : null;
    }
  }

  return out;
}

/** 从清单中挑选 Linux 桌面底包（当前流水线仅支持 AppImage）。 */
function resolveLinuxAsset(manifest) {
  const files = Array.isArray(manifest && manifest.files) ? manifest.files : [];
  const asset = files.find(
    (f) => typeof f.url === 'string' && f.url.toLowerCase().split('?')[0].endsWith('.appimage')
  );
  if (!asset) {
    throw new Error('官方 Linux 清单中未找到 AppImage 资产（当前流水线暂不支持 deb）');
  }
  const url = asset.url;
  assertAllowedUrl(url, DOWNLOAD_HOSTS, 'Linux 底包下载地址');
  return {
    url,
    sha512: asset.sha512 || manifest.sha512 || null,
    size: Number.isFinite(asset.size) ? asset.size : null,
    fileName: decodeURIComponent(url.split('/').pop() || 'Antigravity.AppImage'),
  };
}

function sha512Base64(buf) {
  return crypto.createHash('sha512').update(buf).digest('base64');
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function httpGetStream(rawUrl, { timeoutMs = 30000, redirects = 5, hosts = DOWNLOAD_HOSTS } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = assertAllowedUrl(rawUrl, hosts, '下载地址');
    } catch (e) {
      reject(e);
      return;
    }
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.get(
      u,
      {
        timeout: timeoutMs,
        headers: { 'User-Agent': 'antigravity-hakimi-linux-builder' },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (redirects <= 0) {
            reject(new Error(`下载重定向次数过多: ${rawUrl}`));
            return;
          }
          const next = new URL(res.headers.location, u).toString();
          resolve(httpGetStream(next, { timeoutMs, redirects: redirects - 1, hosts }));
          return;
        }
        if (status !== 200) {
          res.resume();
          reject(new Error(`下载失败 (HTTP ${status}): ${rawUrl}`));
          return;
        }
        resolve(res);
      }
    );
    req.on('timeout', () => req.destroy(new Error(`下载超时: ${rawUrl}`)));
    req.on('error', reject);
  });
}

async function fetchText(rawUrl, options = {}) {
  const hosts = options.hosts || MANIFEST_HOSTS;
  const maxBytes = Number.isFinite(options.maxBytes) ? options.maxBytes : 2 * 1024 * 1024;
  const res = await httpGetStream(rawUrl, { ...options, hosts });
  return await new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    res.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        res.destroy(new Error(`响应体超过上限: ${rawUrl}`));
        return;
      }
      chunks.push(chunk);
    });
    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    res.on('error', reject);
  });
}

/**
 * 流式下载到文件并校验 SHA-512 / 大小；校验失败时删除临时文件。
 * 返回 `{ ok, path, size, sha512 }`。
 */
async function downloadFile(rawUrl, destPath, options = {}) {
  const hosts = options.hosts || DOWNLOAD_HOSTS;
  const res = await httpGetStream(rawUrl, { ...options, hosts });
  const expectedSize = Number.isFinite(options.expectedSize) ? options.expectedSize : null;
  const tmpPath = `${destPath}.part-${process.pid}`;
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const hash = options.skipVerify ? null : crypto.createHash('sha512');
  let size = 0;

  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(tmpPath);
    const fail = (err) => {
      try { out.destroy(); } catch {}
      try { fs.rmSync(tmpPath, { force: true }); } catch {}
      reject(err);
    };
    res.on('data', (chunk) => {
      size += chunk.length;
      if (expectedSize !== null && size > expectedSize) {
        res.destroy(new Error('下载体积超过清单声明大小'));
        return;
      }
      if (hash) hash.update(chunk);
      if (options.onProgress && size % (8 * 1024 * 1024) < chunk.length) {
        try { options.onProgress(size, expectedSize); } catch {}
      }
    });
    res.on('error', fail);
    out.on('error', fail);
    out.on('finish', resolve);
    res.pipe(out);
  });

  const gotSha512 = hash ? hash.digest('base64') : null;
  if (expectedSize !== null && size !== expectedSize) {
    fs.rmSync(tmpPath, { force: true });
    throw new Error(`下载体积不一致: got=${size} expected=${expectedSize}`);
  }
  if (hash && options.expectedSha512 && gotSha512 !== options.expectedSha512) {
    fs.rmSync(tmpPath, { force: true });
    throw new Error(`SHA-512 校验失败: ${rawUrl}`);
  }
  fs.renameSync(tmpPath, destPath);
  return { ok: true, path: destPath, size, sha512: gotSha512 };
}

function isValidSquashfsSuperblock(buf, offset) {
  if (!Buffer.isBuffer(buf)) return false;
  if (offset < 0 || offset + 96 > buf.length) return false;
  if (buf.subarray(offset, offset + 4).toString('latin1') !== SQUASHFS_MAGIC) return false;
  const blockSize = buf.readUInt32LE(offset + 12);
  const major = buf.readUInt16LE(offset + 28);
  const minor = buf.readUInt16LE(offset + 30);
  if (major !== 4 || minor !== 0) return false;
  if (blockSize < 4096 || blockSize > 1048576) return false;
  if ((blockSize & (blockSize - 1)) !== 0) return false;
  return true;
}

/**
 * 计算 AppImage 中内嵌 squashfs 的起始偏移。
 * 优先使用 ELF section header table 末尾（appimagetool 紧随其后追加 squashfs），
 * 失败时在前 4 MiB 内以 4 字节步进扫描合法 squashfs 超级块。
 */
function readAppImageImageOffset(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 64) {
    throw new Error('AppImage 文件过小，无法解析');
  }
  if (buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) {
    throw new Error('目标不是 ELF 可执行文件（AppImage runtime 缺失）');
  }
  if (buf[4] !== 2 || buf[5] !== 1) {
    throw new Error('仅支持 64 位小端 ELF AppImage');
  }

  const eShoff = Number(buf.readBigUInt64LE(40));
  const eShentsize = buf.readUInt16LE(58);
  const eShnum = buf.readUInt16LE(60);
  if (Number.isFinite(eShoff) && eShoff > 0 && eShentsize > 0 && eShnum > 0) {
    const end = eShoff + eShnum * eShentsize;
    if (end >= 4096 && end < buf.length && isValidSquashfsSuperblock(buf, end)) {
      return end;
    }
  }

  const scanLimit = Math.min(buf.length, 4 * 1024 * 1024);
  for (let off = 4096; off + 96 <= scanLimit; off += 4) {
    if (buf[off] === 0x68 && isValidSquashfsSuperblock(buf, off)) {
      return off;
    }
  }
  throw new Error('未能定位 AppImage 内嵌 squashfs 偏移');
}

function commandExists(cmd) {
  const r = spawnSync('sh', ['-c', `command -v ${JSON.stringify(cmd)} >/dev/null 2>&1`], {
    stdio: 'ignore',
  });
  return r.status === 0;
}

/**
 * 解包 AppImage 到 AppDir。
 * 优先 `unsquashfs -o <offset>`（无需执行下载的二进制），缺失时回退 `--appimage-extract`。
 */
function extractAppImage(appimagePath, destDir, options = {}) {
  const absImage = path.resolve(appimagePath);
  const absDest = path.resolve(destDir);
  if (!fs.existsSync(absImage)) throw new Error(`AppImage 不存在: ${absImage}`);
  fs.rmSync(absDest, { recursive: true, force: true });

  let imageOffset = options.imageOffset;
  if (!Number.isFinite(imageOffset)) {
    const head = fs.readFileSync(absImage);
    imageOffset = readAppImageImageOffset(head);
  }

  if (commandExists('unsquashfs')) {
    const r = spawnSync(
      'unsquashfs',
      ['-o', String(imageOffset), '-d', absDest, '-no-progress', absImage],
      { encoding: 'utf8' }
    );
    if (r.status !== 0) {
      throw new Error(`unsquashfs 解包失败: ${(r.stderr || r.stdout || '').trim() || `exit=${r.status}`}`);
    }
  } else {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-appimage-'));
    try {
      fs.chmodSync(absImage, 0o755);
      const r = spawnSync(absImage, ['--appimage-extract'], { cwd: tmpRoot, encoding: 'utf8' });
      if (r.status !== 0) {
        throw new Error(`--appimage-extract 失败: ${(r.stderr || '').trim() || `exit=${r.status}`}`);
      }
      const extracted = path.join(tmpRoot, 'squashfs-root');
      if (!fs.existsSync(extracted)) throw new Error('--appimage-extract 未生成 squashfs-root');
      fs.cpSync(extracted, absDest, { recursive: true, verbatimSymlinks: true });
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }

  const asarPath = path.join(absDest, 'resources', 'app.asar');
  if (!fs.existsSync(asarPath)) {
    throw new Error(`解包结果缺少 resources/app.asar: ${absDest}`);
  }
  return { ok: true, appDir: absDest, imageOffset };
}

/** 对解包后的 AppDir 注入全部增强载荷并做地区解锁。 */
function patchLinuxAppDir(appDir, options = {}) {
  const absDir = path.resolve(appDir);
  assertNotOfficialLinuxInstallPath(absDir, 'patch Linux AppDir');
  const resourcesDir = path.join(absDir, 'resources');
  const asarPath = path.join(resourcesDir, 'app.asar');
  if (!fs.existsSync(asarPath)) {
    throw new Error(`AppDir 缺少 resources/app.asar: ${absDir}`);
  }

  const tmpAsar = `${asarPath}.hakimi-new-${process.pid}`;
  let packResult;
  try {
    packResult = packHakimiAsar({
      srcAsar: asarPath,
      destAsar: tmpAsar,
      payloadDistDir: __dirname,
      skipConfig: true,
      stateDir: options.stateDir || path.join(os.tmpdir(), 'hakimi-linux-state'),
    });
    const asarStat = fs.statSync(asarPath);
    fs.renameSync(tmpAsar, asarPath);
    fs.chmodSync(asarPath, asarStat.mode & 0o777);
  } finally {
    try { fs.rmSync(tmpAsar, { force: true }); } catch {}
  }

  let languageServer = null;
  const lsPath = path.join(resourcesDir, 'bin', 'language_server');
  if (fs.existsSync(lsPath) && options.patchLanguageServer !== false) {
    const pre = analyzeAgyCli(lsPath);
    if (!pre.found) {
      throw new Error(`language_server 分析失败: ${pre.message || 'not found'}`);
    }
    if (pre.status === 'unsupported') {
      const reason = pre.reason || '不支持的二进制';
      if (options.tolerateLanguageServer === true) {
        languageServer = { status: 'skipped', reason };
      } else {
        throw new Error(`language_server 地区解锁不可用: ${reason}`);
      }
    } else {
      const applied = applyAgyCliUnlock({
        binaryPath: lsPath,
        stateDir: options.stateDir,
        backupDir: options.backupDir,
        skipCodesign: true,
      });
      if (!applied.ok) {
        throw new Error(`language_server 地区解锁失败: ${applied.error || applied.code || 'unknown'}`);
      }
      languageServer = {
        status: applied.analysis?.status || (applied.changed ? 'patched' : 'patched'),
        format: applied.format || null,
        arch: applied.arch || null,
        changed: Boolean(applied.changed),
        sha256: applied.afterSha256 || null,
        backupPath: applied.backupPath || null,
      };
    }
  }

  const asarSha256 = computeAsarHeaderSha256(asarPath);
  if (packResult && packResult.inspect) {
    packResult.inspect.asarPath = asarPath;
  }
  const meta = {
    schemaVersion: 1,
    product: 'hakimi-linux',
    antigravityVersion: options.antigravityVersion || null,
    channel: 'linux-x64',
    builtAt: new Date().toISOString(),
    payload: {
      meterReady: Boolean(packResult && packResult.inspect && packResult.inspect.meterReady),
      markdownFixReady: Boolean(packResult && packResult.inspect && packResult.inspect.markdownFixReady),
      chineseReady: Boolean(packResult && packResult.inspect && packResult.inspect.chineseReady),
      updaterReady: Boolean(packResult && packResult.inspect && packResult.inspect.updaterReady),
    },
    appAsarSha256: asarSha256,
    languageServer,
  };
  fs.writeFileSync(
    path.join(resourcesDir, 'hakimi-build-meta.json'),
    `${JSON.stringify(meta, null, 2)}\n`,
    'utf8'
  );

  return { ok: true, appDir: absDir, meta, inspect: packResult && packResult.inspect };
}

/**
 * 用原始 AppImage runtime + 重新打包的 squashfs 生成新的 AppImage。
 * 返回输出路径与校验信息。
 */
function packAppImage(options = {}) {
  const appDir = path.resolve(String(options.appDir || ''));
  const runtimeSource = path.resolve(String(options.runtimeSource || ''));
  const outPath = path.resolve(String(options.outPath || ''));
  if (!fs.existsSync(appDir)) throw new Error(`AppDir 不存在: ${appDir}`);
  if (!fs.existsSync(runtimeSource)) throw new Error(`原始 AppImage 不存在: ${runtimeSource}`);
  assertNotOfficialLinuxInstallPath(outPath, 'write AppImage');
  if (!commandExists('mksquashfs')) {
    throw new Error('缺少 mksquashfs（squashfs-tools），无法重新打包 AppImage');
  }

  const sourceBuf = fs.readFileSync(runtimeSource);
  const imageOffset = readAppImageImageOffset(sourceBuf);
  const tmpSquashfs = `${outPath}.squashfs-${process.pid}`;
  try {
    const r = spawnSync(
      'mksquashfs',
      [
        appDir,
        tmpSquashfs,
        '-comp', options.compression || 'gzip',
        '-b', String(options.blockSize || 131072),
        '-noappend',
        '-no-xattrs',
        '-no-fragments',
        '-all-root',
        '-quiet',
      ],
      { encoding: 'utf8' }
    );
    if (r.status !== 0) {
      throw new Error(`mksquashfs 打包失败: ${(r.stderr || r.stdout || '').trim() || `exit=${r.status}`}`);
    }

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const out = fs.openSync(outPath, 'w');
    try {
      fs.writeSync(out, sourceBuf.subarray(0, imageOffset));
      const squashfsBuf = fs.readFileSync(tmpSquashfs);
      fs.writeSync(out, squashfsBuf);
    } finally {
      fs.closeSync(out);
    }
    fs.chmodSync(outPath, 0o755);

    const head = fs.readFileSync(outPath);
    if (!isValidSquashfsSuperblock(head, imageOffset)) {
      throw new Error('新 AppImage 的 squashfs 超级块校验失败');
    }
    return {
      ok: true,
      outPath,
      imageOffset,
      size: head.length,
      sha256: sha256Hex(head),
    };
  } finally {
    fs.rmSync(tmpSquashfs, { force: true });
  }
}

function buildLauncherScript(appDir) {
  return `#!/bin/sh
# 哈基米 Linux 启动器（自动生成）
# 显式设置 APPDIR，避免从其他 AppImage（如 IDE / 终端）内启动时继承到错误的 APPDIR。
APP_DIR=${JSON.stringify(appDir)}
APPDIR="$APP_DIR"
export APPDIR
unset APPIMAGE_EXTRACT_AND_RUN 2>/dev/null || true
exec "$APP_DIR/AppRun" --no-sandbox "$@"
`;
}

function buildDesktopEntry({ execPath, iconName, version }) {
  return `[Desktop Entry]
Name=${APP_NAME}
Name[zh_CN]=${APP_NAME}
Comment=Antigravity（哈基米增强版）
Exec=${execPath} --no-sandbox %U
Terminal=false
Type=Application
Icon=${iconName}
StartupWMClass=Antigravity
MimeType=x-scheme-handler/antigravity;
Categories=Development;
X-AppImage-Version=${version || ''}
`;
}

/**
 * 安装 AppDir 到用户目录，并生成 launcher / .desktop / 图标。
 * 使用同盘临时目录 + rename 原子替换，避免半成品安装。
 */
function installLinuxApp(options = {}) {
  const appDir = path.resolve(String(options.appDir || ''));
  if (!fs.existsSync(appDir)) throw new Error(`AppDir 不存在: ${appDir}`);

  const home = options.homeDir || os.homedir();
  const installDir = path.resolve(
    options.installDir || path.join(home, '.local', 'opt', 'antigravity-hakimi')
  );
  const binDir = path.resolve(options.binDir || path.join(home, '.local', 'bin'));
  const desktopDir = path.resolve(
    options.desktopDir || path.join(home, '.local', 'share', 'applications')
  );
  const iconDir = path.resolve(
    options.iconDir || path.join(home, '.local', 'share', 'icons', 'hicolor', '512x512', 'apps')
  );

  assertNotOfficialLinuxInstallPath(installDir, 'install Linux desktop app');
  assertNotOfficialLinuxInstallPath(binDir, 'install launcher');
  assertNotOfficialLinuxInstallPath(desktopDir, 'install desktop entry');

  const stagingDir = `${installDir}.new-${process.pid}`;
  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(installDir), { recursive: true });
  fs.cpSync(appDir, stagingDir, { recursive: true, verbatimSymlinks: true });

  for (const rel of ['antigravity', 'chrome_crashpad_handler', 'AppRun', path.join('resources', 'bin', 'language_server')]) {
    const target = path.join(stagingDir, rel);
    try {
      if (fs.existsSync(target)) fs.chmodSync(target, 0o755);
    } catch {}
  }

  const launcherPath = path.join(stagingDir, LAUNCHER_NAME);
  fs.writeFileSync(launcherPath, buildLauncherScript(installDir), { mode: 0o755 });
  fs.chmodSync(launcherPath, 0o755);

  const prevDir = `${installDir}.prev-${process.pid}`;
  if (fs.existsSync(installDir)) {
    fs.renameSync(installDir, prevDir);
  }
  try {
    fs.renameSync(stagingDir, installDir);
  } catch (err) {
    if (fs.existsSync(prevDir) && !fs.existsSync(installDir)) {
      fs.renameSync(prevDir, installDir);
    }
    throw err;
  }
  fs.rmSync(prevDir, { recursive: true, force: true });

  fs.mkdirSync(binDir, { recursive: true });
  const cliPath = path.join(binDir, LAUNCHER_NAME);
  fs.writeFileSync(cliPath, buildLauncherScript(installDir), { mode: 0o755 });
  fs.chmodSync(cliPath, 0o755);

  fs.mkdirSync(desktopDir, { recursive: true });
  const iconName = 'antigravity-hakimi';
  const desktopPath = path.join(desktopDir, `${iconName}.desktop`);
  fs.writeFileSync(
    desktopPath,
    buildDesktopEntry({
      execPath: path.join(installDir, 'AppRun'),
      iconName,
      version: options.version || '',
    }),
    { mode: 0o644 }
  );

  let iconPath = null;
  const sourceIcon = path.join(installDir, 'antigravity.png');
  if (fs.existsSync(sourceIcon)) {
    fs.mkdirSync(iconDir, { recursive: true });
    iconPath = path.join(iconDir, `${iconName}.png`);
    fs.copyFileSync(sourceIcon, iconPath);
    fs.chmodSync(iconPath, 0o644);
  }

  if (commandExists('update-desktop-database')) {
    spawnSync('update-desktop-database', [desktopDir], { stdio: 'ignore' });
  }

  return {
    ok: true,
    installDir,
    launcherPath: cliPath,
    desktopPath,
    iconPath,
  };
}

/** 安装目录自检：ASAR 注入、地区解锁与启动器是否齐全。 */
function inspectLinuxInstall(options = {}) {
  const home = options.homeDir || os.homedir();
  const installDir = path.resolve(
    options.installDir || path.join(home, '.local', 'opt', 'antigravity-hakimi')
  );
  const problems = [];
  const asarPath = path.join(installDir, 'resources', 'app.asar');
  if (!fs.existsSync(asarPath)) problems.push(`缺少 ${asarPath}`);
  const metaPath = path.join(installDir, 'resources', 'hakimi-build-meta.json');
  let meta = null;
  if (fs.existsSync(metaPath)) {
    try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
  } else {
    problems.push('缺少 hakimi-build-meta.json');
  }
  let regionStatus = null;
  const lsPath = path.join(installDir, 'resources', 'bin', 'language_server');
  if (fs.existsSync(lsPath)) {
    try {
      const a = analyzeAgyCli(lsPath);
      regionStatus = a.regionUnlock ? a.regionUnlock.status : a.status;
      if (regionStatus !== 'patched') problems.push(`language_server 未解锁 (${regionStatus || 'unknown'})`);
    } catch (e) {
      problems.push(`language_server 分析失败: ${e.message}`);
    }
  }
  const launcherPath = path.join(installDir, LAUNCHER_NAME);
  if (!fs.existsSync(launcherPath)) problems.push('缺少启动器');
  return { ok: problems.length === 0, installDir, meta, regionStatus, problems };
}

module.exports = {
  APP_NAME,
  LAUNCHER_NAME,
  DEFAULT_MANIFEST_URL,
  MANIFEST_HOSTS,
  DOWNLOAD_HOSTS,
  isOfficialLinuxInstallPath,
  assertNotOfficialLinuxInstallPath,
  assertAllowedUrl,
  parseUpdateManifest,
  resolveLinuxAsset,
  sha512Base64,
  sha256Hex,
  fetchText,
  downloadFile,
  isValidSquashfsSuperblock,
  readAppImageImageOffset,
  extractAppImage,
  patchLinuxAppDir,
  packAppImage,
  buildLauncherScript,
  buildDesktopEntry,
  installLinuxApp,
  inspectLinuxInstall,
};

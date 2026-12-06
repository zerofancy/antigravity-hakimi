'use strict';

/**
 * 哈基米 Windows 桌面客户端构建模块。
 *
 * 流水线（与 Linux 端同构）：
 *   1. 读取官方 `latest-x64-win.yml`，校验 SHA-512 后下载 NSIS 安装包；
 *   2. 用 7-Zip 解出 `app-64.7z` 再解包出完整 app 目录（不运行官方安装器、不写注册表）；
 *   3. 复用 `hakimi-asar-packer` 注入全部增强载荷；
 *   4. 对 `resources/**\language_server.exe`（Go PE）执行地区解锁；
 *   5. 写回 `resources/hakimi-build-meta.json`，并以同盘临时目录 + rename 安装到
 *      `%LOCALAPPDATA%\Programs\哈基米`，生成 `hakimi.cmd` 启动器与开始菜单快捷方式。
 *
 * 安全边界：官方 `%LOCALAPPDATA%\Programs\Antigravity` 与 `Program Files\Antigravity*`
 * 全程只读，所有写入路径都必须先过 `assertNotOfficialWindowsAntigravityApp()`。
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const linux = require('./hakimi-linux');
const { packHakimiAsar } = require('./hakimi-asar-packer');
const { analyzePeRegionUnlock, patchPeBinaryFile } = require('./meter-pe');

const APP_NAME = '哈基米';
const EXE_NAME = 'Antigravity.exe';
const META_FILE = 'hakimi-build-meta.json';
const DEFAULT_MANIFEST_URL =
  'https://antigravity-hub-auto-updater-974169037036.us-central1.run.app/manifest/latest-x64-win.yml';
const MANIFEST_HOSTS = linux.MANIFEST_HOSTS;
const DOWNLOAD_HOSTS = linux.DOWNLOAD_HOSTS;
const INSTALLER_EXT = '.exe';

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function normalizePathForCompare(target) {
  return path.resolve(target).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

/**
 * 官方 Antigravity 在 Windows 上的安装根目录（只读保护范围）。
 */
function getOfficialWindowsRoots() {
  const roots = [];
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  roots.push(path.join(localAppData, 'Programs', 'Antigravity'));
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  roots.push(path.join(programFiles, 'Antigravity'));
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  roots.push(path.join(programFilesX86, 'Antigravity'));
  return roots;
}

function isUnder(parent, child) {
  const p = normalizePathForCompare(parent);
  const c = normalizePathForCompare(child);
  return c === p || c.startsWith(`${p}\\`);
}

/**
 * 判定目标路径是否属于官方 Antigravity 安装（大小写不敏感、支持符号链接后的真实路径）。
 */
function isOfficialWindowsAntigravityPath(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return false;
  let resolved = path.resolve(targetPath);
  try {
    if (fs.existsSync(resolved)) resolved = fs.realpathSync.native(resolved);
  } catch {
    // 目标不存在时按字面路径判定
  }
  return getOfficialWindowsRoots().some((root) => isUnder(root, resolved));
}

function assertNotOfficialWindowsAntigravityApp(targetPath, actionDesc) {
  if (isOfficialWindowsAntigravityPath(targetPath)) {
    throw new Error(
      `拒绝写入官方 Antigravity 安装目录（${actionDesc || 'modify'}）: ${targetPath}`
    );
  }
}

/** 从官方 Windows 清单中挑选 NSIS 安装包资产。 */
function resolveWindowsAsset(manifest) {
  const files = Array.isArray(manifest && manifest.files) ? manifest.files : [];
  const asset = files.find(
    (f) => typeof f.url === 'string' && f.url.toLowerCase().split('?')[0].endsWith(INSTALLER_EXT)
  );
  if (!asset) {
    throw new Error('官方 Windows 清单中未找到 .exe 安装包资产');
  }
  linux.assertAllowedUrl(asset.url, DOWNLOAD_HOSTS, 'Windows 底包下载地址');
  return {
    url: asset.url,
    sha512: asset.sha512 || manifest.sha512 || null,
    size: Number.isFinite(asset.size) ? asset.size : null,
    fileName: path.basename(asset.url.split('?')[0]) || 'Antigravity-x64.exe',
  };
}

function defaultWindowsPaths(overrides = {}) {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const root = path.join(localAppData, 'hakimi');
  return {
    cacheDir: path.resolve(overrides.cacheDir || path.join(root, 'cache')),
    stageDir: path.resolve(overrides.stageDir || path.join(root, 'stage')),
    stateDir: path.resolve(overrides.stateDir || path.join(root, 'state')),
    installDir: path.resolve(overrides.installDir || path.join(localAppData, 'Programs', APP_NAME)),
  };
}

/**
 * 定位可用的 7-Zip 可执行文件（PATH 上的 7z/7za/7zr，或仓库 tools/ 目录）。
 */
function findSevenZip(options = {}) {
  if (options.sevenZipPath) {
    const explicit = path.resolve(String(options.sevenZipPath));
    if (!fs.existsSync(explicit)) {
      throw new Error(`指定的 7-Zip 不存在: ${explicit}`);
    }
    return explicit;
  }
  const candidates = [];
  // 标准安装目录（7-Zip 默认不一定会写入 PATH，必须显式探测）
  const searchDirs = Array.isArray(options.searchDirs)
    ? options.searchDirs
    : [
        path.join(process.env.ProgramFiles || 'C:\\Program Files', '7-Zip'),
        path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', '7-Zip'),
        path.join(process.env.LOCALAPPDATA || '', 'Programs', '7-Zip'),
      ];
  for (const dir of searchDirs) {
    if (!dir) continue;
    for (const name of ['7z.exe', '7za.exe', '7zr.exe']) {
      candidates.push(path.join(dir, name));
    }
  }
  for (const name of ['7z.exe', '7za.exe', '7zr.exe']) {
    candidates.push(path.join(__dirname, '..', '..', 'tools', name));
  }
  const pathDirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const name of ['7z.exe', '7za.exe', '7zr.exe']) {
    for (const dir of pathDirs) candidates.push(path.join(dir, name));
  }
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    } catch {}
  }
  return null;
}

function listFilesRecursive(root, predicate, options = {}) {
  const maxDepth = Number.isFinite(options.maxDepth) ? options.maxDepth : 8;
  const results = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && predicate(full, entry.name)) {
        results.push(full);
      }
    }
  };
  walk(root, 0);
  return results;
}

function readZipNamesFallback(exePath) {
  // 兜底：直接扫描安装器内的 ASCII 名称，用于给出更准确的失败提示
  try {
    const fd = fs.openSync(exePath, 'r');
    const size = fs.fstatSync(fd).size;
    const chunk = Buffer.alloc(Math.min(size, 4 * 1024 * 1024));
    fs.readSync(fd, chunk, 0, chunk.length, 0);
    fs.closeSync(fd);
    return chunk.toString('latin1');
  } catch {
    return '';
  }
}

/**
 * 清理 NSIS 解包残留（$PLUGINSDIR、$R0 等临时目录与卸载器），
 * 避免把它们一起装进便携目录。
 */
function pruneNsisArtifacts(root) {
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    try {
      if (entry.isDirectory() && /^\$(PLUGINSDIR|R\d+)$/i.test(entry.name)) {
        fs.rmSync(full, { recursive: true, force: true });
      } else if (entry.isFile() && /^Uninstall.*\.exe$/i.test(entry.name)) {
        fs.rmSync(full, { force: true });
      }
    } catch {}
  }
}

/**
 * 解包官方 NSIS 安装器到目标目录（不执行安装器，不写注册表）。
 */
function extractInstaller(installerPath, destDir, options = {}) {
  const installer = path.resolve(String(installerPath || ''));
  if (!fs.existsSync(installer)) throw new Error(`安装包不存在: ${installer}`);
  const sevenZip = findSevenZip(options);
  if (!sevenZip) {
    throw new Error(
      [
        '未找到 7-Zip，无法解包官方 NSIS 安装包。',
        '请安装 7-Zip 后重试，或显式传入 --seven-zip <7z.exe 路径>，',
        '也可以先用 7-Zip 手动解包并改用 --local <已解包的 app 目录>。',
      ].join('')
    );
  }
  fs.mkdirSync(destDir, { recursive: true });

  // 两段式解包：NSIS 本体先解到隔离目录，再把内嵌的 app-64.7z 展开到干净的目标目录，
  // 避免 $PLUGINSDIR / $R0 / Uninstall 等安装器残留混进便携安装目录。
  const nsisDir = path.join(destDir, '_nsis');
  fs.rmSync(nsisDir, { recursive: true, force: true });
  fs.mkdirSync(nsisDir, { recursive: true });
  execFileSync(sevenZip, ['x', installer, `-o${nsisDir}`, '-y', '-bso0', '-bsp0'], {
    stdio: 'pipe',
  });

  const nested = listFilesRecursive(nsisDir, (_full, name) => /\.7z$/i.test(name), { maxDepth: 4 });
  if (nested.length > 0) {
    nested.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
    execFileSync(sevenZip, ['x', nested[0], `-o${destDir}`, '-y', '-bso0', '-bsp0'], {
      stdio: 'pipe',
    });
    fs.rmSync(nsisDir, { recursive: true, force: true });
  } else {
    // 极少数安装包把文件直接放在 NSIS 数据区，此时把内容提升到目标目录
    for (const name of fs.readdirSync(nsisDir)) {
      const from = path.join(nsisDir, name);
      const to = path.join(destDir, name);
      fs.rmSync(to, { recursive: true, force: true });
      fs.renameSync(from, to);
    }
    fs.rmSync(nsisDir, { recursive: true, force: true });
  }

  pruneNsisArtifacts(destDir);

  const exeCandidates = listFilesRecursive(destDir, (_full, name) => name.toLowerCase() === EXE_NAME.toLowerCase(), {
    maxDepth: 4,
  });
  if (exeCandidates.length === 0) {
    const hint = readZipNamesFallback(installer).includes('app-64.7z') ? '（检测到 app-64.7z 但解包失败）' : '';
    throw new Error(`解包后未找到 ${EXE_NAME}${hint}，安装包结构可能已变化`);
  }
  return {
    sevenZip,
    appDir: path.dirname(exeCandidates[0]),
    exePath: exeCandidates[0],
  };
}

/** 递归定位 language_server 可执行文件（优先 resources 下的二进制）。 */
function findLanguageServerBinaries(appDir) {
  const all = listFilesRecursive(
    appDir,
    (_full, name) => /^language_server(\.exe)?$/i.test(name),
    { maxDepth: 6 }
  );
  return all.sort((a, b) => {
    const aRes = /\\resources\\/i.test(a) ? 0 : 1;
    const bRes = /\\resources\\/i.test(b) ? 0 : 1;
    return aRes - bRes;
  });
}

/** 递归定位 app 内置的 agy CLI（Windows 为 agy.exe）。 */
function findBundledAgyBinaries(appDir) {
  return listFilesRecursive(appDir, (_full, name) => /^agy\.exe$/i.test(name), { maxDepth: 6 });
}

function readAsarAppVersion(asarPath) {
  try {
    const raw = require('./asar-engine').builtinAsar.extractFile(asarPath, 'package.json').toString('utf8');
    return JSON.parse(raw).version || null;
  } catch {
    return null;
  }
}

/**
 * 对已解包的 Windows app 目录注入增强载荷并解锁 language_server.exe。
 */
function patchWindowsAppDir(appDir, options = {}) {
  const root = path.resolve(String(appDir || ''));
  assertNotOfficialWindowsAntigravityApp(root, 'patch Windows app');

  const asarPath = path.join(root, 'resources', 'app.asar');
  if (!fs.existsSync(asarPath)) {
    throw new Error(`未找到 resources/app.asar（目录结构可能变化）: ${asarPath}`);
  }
  const tmpAsar = `${asarPath}.hakimi-new-${process.pid}`;
  const packed = packHakimiAsar({
    srcAsar: asarPath,
    destAsar: tmpAsar,
    stateDir: options.stateDir,
    clientLang: options.clientLang,
    hasExplicitLang: options.hasExplicitLang,
    forceConfig: options.forceConfig,
    skipConfig: options.skipConfig,
  });
  fs.renameSync(tmpAsar, asarPath);
  const asarSha256 = sha256Hex(fs.readFileSync(asarPath));

  const version =
    options.antigravityVersion ||
    readAsarAppVersion(asarPath) ||
    'unknown';

  const languageServers = findLanguageServerBinaries(root);
  const bundledAgy = findBundledAgyBinaries(root);
  if (languageServers.length === 0 && options.tolerateLanguageServer !== true) {
    throw new Error('未在 app 目录中找到 language_server 可执行文件');
  }
  const targets = [
    ...languageServers.map((binary) => ({ binary, role: 'language_server' })),
    ...bundledAgy.map((binary) => ({ binary, role: 'agy-cli' })),
  ];
  const patchResults = [];
  for (const { binary, role } of targets) {
    const before = analyzePeRegionUnlock(binary);
    const patch = patchPeBinaryFile(binary);
    const after = analyzePeRegionUnlock(binary);
    patchResults.push({
      path: path.relative(root, binary),
      role,
      format: after.format || before.format || null,
      arch: after.arch || before.arch || null,
      beforeStatus: before.status || null,
      afterStatus: after.status || null,
      changed: Boolean(patch.modified),
    });
  }
  const languageServerResults = patchResults.filter((entry) => entry.role === 'language_server');

  const meta = {
    product: 'hakimi-windows',
    platform: 'win32',
    arch: process.arch,
    antigravityVersion: version,
    builtAt: new Date().toISOString(),
    asarSha256,
    asarBytes: fs.statSync(asarPath).size,
    packer: packed && packed.headerSha256 ? { headerSha256: packed.headerSha256 } : null,
    languageServer: languageServerResults,
    binaries: patchResults,
  };
  const metaPath = path.join(root, 'resources', META_FILE);
  fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

  return {
    appDir: root,
    exePath: path.join(root, EXE_NAME),
    asarPath,
    metaPath,
    meta,
  };
}

function buildLauncherScript() {
  return [
    '@echo off',
    'setlocal',
    'start "" "%~dp0Antigravity.exe" %*',
    'endlocal',
    '',
  ].join('\r\n');
}

/**
 * 把若干 PNG 打包成 Vista+ 兼容的 ICO（PNG 压缩条目）。
 * @param {{ size: number, png: Buffer }[]} entries
 */
function assembleIco(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('assembleIco 需要至少一个图标条目');
  }
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const dir = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;
  const blobs = [];
  entries.forEach((entry, index) => {
    const { size, png } = entry;
    if (!Number.isInteger(size) || size < 1 || size > 256) {
      throw new Error(`非法的 ICO 尺寸: ${size}`);
    }
    if (!Buffer.isBuffer(png) || png.length === 0) {
      throw new Error(`ICO 条目 ${index} 缺少 PNG 数据`);
    }
    const base = 16 * index;
    dir.writeUInt8(size >= 256 ? 0 : size, base);
    dir.writeUInt8(size >= 256 ? 0 : size, base + 1);
    dir.writeUInt8(0, base + 2);
    dir.writeUInt8(0, base + 3);
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += png.length;
    blobs.push(png);
  });
  return Buffer.concat([header, dir, ...blobs]);
}

/**
 * 把 PNG/JPG 等位图转换为多尺寸 .ico；已是 .ico 时直接复制。
 * 仅使用 Windows 自带的 System.Drawing（PowerShell）做缩放，不引入第三方依赖。
 */
function convertImageToIco(options = {}) {
  const inputPath = path.resolve(String(options.inputPath || ''));
  const outputPath = path.resolve(String(options.outputPath || ''));
  if (!inputPath || !fs.existsSync(inputPath)) {
    throw new Error(`图标文件不存在: ${inputPath}`);
  }
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  if (inputPath.toLowerCase().endsWith('.ico')) {
    fs.copyFileSync(inputPath, outputPath);
    return { ok: true, outputPath, sizes: null, passthrough: true };
  }
  if (process.platform !== 'win32') {
    throw new Error('非 Windows 平台无法用 System.Drawing 生成 .ico，请直接提供 .ico 文件');
  }
  const sizes = Array.isArray(options.sizes) && options.sizes.length > 0
    ? options.sizes
    : [16, 24, 32, 48, 64, 128, 256];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-ico-'));
  try {
    const script = [
      "$ErrorActionPreference='Stop'",
      'Add-Type -AssemblyName System.Drawing',
      `$src = [System.Drawing.Image]::FromFile(${JSON.stringify(inputPath)})`,
      ...sizes.map((size) => {
        const out = path.join(tmpDir, `${size}.png`);
        return [
          `$s = ${size}`,
          `$bmp = New-Object System.Drawing.Bitmap $s, $s, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)`,
          '$g = [System.Drawing.Graphics]::FromImage($bmp)',
          '$g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy',
          '$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
          '$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality',
          '$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality',
          '$g.DrawImage($src, 0, 0, $s, $s)',
          '$g.Dispose()',
          `$bmp.Save(${JSON.stringify(out)}, [System.Drawing.Imaging.ImageFormat]::Png)`,
          '$bmp.Dispose()',
        ].join('; ');
      }),
      '$src.Dispose()',
    ].join('; ');
    const res = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      windowsHide: true,
    });
    if (res.status !== 0) {
      throw new Error(`生成 ICO 失败: ${(res.stderr || res.stdout || 'powershell 退出异常').trim()}`);
    }
    const entries = sizes.map((size) => ({
      size,
      png: fs.readFileSync(path.join(tmpDir, `${size}.png`)),
    }));
    const ico = assembleIco(entries);
    fs.writeFileSync(outputPath, ico);
    return { ok: true, outputPath, sizes, bytes: ico.length, passthrough: false };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * 创建 Windows 快捷方式（.lnk）。非 Windows 平台或缺少 PowerShell 时静默跳过。
 */
function createWindowsShortcut({ target, shortcutPath, workingDir, iconPath, args = '' }) {
  if (process.platform !== 'win32') {
    return { ok: false, skipped: true, reason: 'not-win32' };
  }
  // 通过临时 .ps1 文件执行，避免 PowerShell -Command 的引号/反斜杠转义陷阱。
  // 单引号字符串中 '' 表示一个 '，中文路径用 UTF-8 BOM 保证 PS 5.1 正确解析。
  const psQuote = (value) => `'${String(value).replace(/'/g, "''")}'`;
  fs.mkdirSync(path.dirname(shortcutPath), { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-lnk-'));
  const scriptPath = path.join(tmpDir, 'create-shortcut.ps1');
  const errorPath = path.join(tmpDir, 'error.txt');
  const script = [
    "$ErrorActionPreference='Stop'",
    `try {`,
    `$ws = New-Object -ComObject WScript.Shell`,
    `$s = $ws.CreateShortcut(${psQuote(shortcutPath)})`,
    `$s.TargetPath = ${psQuote(target)}`,
    `$s.WorkingDirectory = ${psQuote(workingDir)}`,
    `$s.Arguments = ${psQuote(args)}`,
    iconPath ? `$s.IconLocation = ${psQuote(iconPath)}` : '',
    `$s.Save()`,
    `} catch {`,
    `  $_.Exception.Message | Out-File -FilePath ${psQuote(errorPath)} -Encoding utf8`,
    `  exit 1`,
    `}`,
    '',
  ]
    .filter((line) => line !== '')
    .join('\r\n');
  fs.writeFileSync(scriptPath, `\uFEFF${script}\r\n`, 'utf8');
  try {
    // 不捕获子进程输出（沙箱环境下 piped stdio 会 EPERM），错误写入 error.txt
    const res = spawnSync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { stdio: 'ignore', windowsHide: true, timeout: 60000 }
    );
    if (res.error) return { ok: false, error: res.error.message };
    if (res.status !== 0) {
      let detail = '';
      try {
        detail = fs.readFileSync(errorPath, 'utf8').trim();
      } catch {}
      return { ok: false, error: detail || `powershell exited with ${res.status}` };
    }
    return { ok: true, shortcutPath };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * 安装到用户目录（同盘临时目录 + rename 原子替换）。
 */
function installWindowsApp(options = {}) {
  const appDir = path.resolve(String(options.appDir || ''));
  if (!fs.existsSync(appDir)) throw new Error(`app 目录不存在: ${appDir}`);
  const installDir = path.resolve(String(options.installDir || defaultWindowsPaths().installDir));
  assertNotOfficialWindowsAntigravityApp(installDir, 'install Windows app');

  const parent = path.dirname(installDir);
  fs.mkdirSync(parent, { recursive: true });
  const staging = `${installDir}.tmp-${process.pid}`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.cpSync(appDir, staging, { recursive: true });

  fs.rmSync(installDir, { recursive: true, force: true });
  fs.renameSync(staging, installDir);

  const launcherPath = path.join(installDir, 'hakimi.cmd');
  fs.writeFileSync(launcherPath, buildLauncherScript(), 'utf8');

  const exePath = path.join(installDir, EXE_NAME);

  // 可选自定义图标：转换为 .ico 放到 resources/hakimi.ico，并用于开始菜单快捷方式
  let iconPath = null;
  if (options.iconPath) {
    const icoTarget = path.join(installDir, 'resources', 'hakimi.ico');
    const converted = convertImageToIco({ inputPath: options.iconPath, outputPath: icoTarget });
    iconPath = converted.outputPath;
  }

  let shortcut = { ok: false, skipped: true };
  if (options.createShortcut !== false) {
    const programs = process.env.APPDATA
      ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
      : null;
    if (programs) {
      fs.mkdirSync(programs, { recursive: true });
      shortcut = createWindowsShortcut({
        target: exePath,
        shortcutPath: path.join(programs, `${APP_NAME}.lnk`),
        workingDir: installDir,
        iconPath:
          iconPath ||
          (fs.existsSync(path.join(installDir, 'resources', 'icon.ico'))
            ? path.join(installDir, 'resources', 'icon.ico')
            : exePath),
      });
    }
  }

  return {
    installDir,
    exePath,
    launcherPath,
    iconPath,
    shortcutPath: shortcut.ok ? shortcut.shortcutPath : null,
    shortcut,
  };
}

/**
 * 安装后自检。
 */
function inspectWindowsInstall(options = {}) {
  const installDir = path.resolve(String(options.installDir || defaultWindowsPaths().installDir));
  const problems = [];
  const exePath = path.join(installDir, EXE_NAME);
  if (!fs.existsSync(exePath)) problems.push(`缺少主程序 ${EXE_NAME}`);
  const asarPath = path.join(installDir, 'resources', 'app.asar');
  if (!fs.existsSync(asarPath)) problems.push('缺少 resources/app.asar');
  const metaPath = path.join(installDir, 'resources', META_FILE);
  let meta = null;
  if (!fs.existsSync(metaPath)) {
    problems.push(`缺少 ${META_FILE}`);
  } else {
    try {
      meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
      problems.push(`${META_FILE} 无法解析`);
    }
  }
  if (meta) {
    if (meta.antigravityVersion && meta.antigravityVersion !== 'unknown') {
      const actual = readAsarAppVersion(asarPath);
      if (actual && actual !== meta.antigravityVersion) {
        problems.push(`版本不一致: meta=${meta.antigravityVersion} asar=${actual}`);
      }
    }
    if (meta.asarSha256 && fs.existsSync(asarPath)) {
      const actualSha = sha256Hex(fs.readFileSync(asarPath));
      if (actualSha !== meta.asarSha256) problems.push('app.asar 摘要与构建元数据不一致');
    }
    const binaries = Array.isArray(meta.binaries)
      ? meta.binaries
      : Array.isArray(meta.languageServer)
        ? meta.languageServer
        : [];
    if (binaries.length === 0) {
      problems.push('构建元数据未记录已解锁二进制');
    }
    for (const entry of binaries) {
      if (entry.afterStatus && entry.afterStatus !== 'patched') {
        problems.push(`二进制未处于地区解锁状态 (${entry.path}: ${entry.afterStatus})`);
      }
    }
  }
  return { ok: problems.length === 0, installDir, exePath, meta, problems };
}

module.exports = {
  APP_NAME,
  EXE_NAME,
  META_FILE,
  DEFAULT_MANIFEST_URL,
  MANIFEST_HOSTS,
  DOWNLOAD_HOSTS,
  getOfficialWindowsRoots,
  isOfficialWindowsAntigravityPath,
  assertNotOfficialWindowsAntigravityApp,
  resolveWindowsAsset,
  defaultWindowsPaths,
  findSevenZip,
  pruneNsisArtifacts,
  extractInstaller,
  findLanguageServerBinaries,
  findBundledAgyBinaries,
  patchWindowsAppDir,
  buildLauncherScript,
  assembleIco,
  convertImageToIco,
  createWindowsShortcut,
  installWindowsApp,
  inspectWindowsInstall,
};

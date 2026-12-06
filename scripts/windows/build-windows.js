#!/usr/bin/env node
'use strict';

/**
 * 哈基米 Windows 桌面客户端构建 / 安装 CLI。
 *
 * 使用示例：
 *   node scripts/windows/build-windows.js                    # 拉取官方最新 x64 安装包，补丁后安装到 %LOCALAPPDATA%\Programs\哈基米
 *   node scripts/windows/build-windows.js --no-install       # 仅构建到 staging 目录
 *   node scripts/windows/build-windows.js --local <安装包.exe | 已解包 app 目录>
 *   node scripts/windows/build-windows.js --seven-zip "C:\Program Files\7-Zip\7z.exe"
 *   node scripts/windows/build-windows.js --manifest-url <url> --cache-dir .win-build\cache
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const win = require(path.join(ROOT, 'payload', 'dist', 'hakimi-windows.js'));
const linux = require(path.join(ROOT, 'payload', 'dist', 'hakimi-linux.js'));

function parseArgs(argv) {
  const opts = {
    manifestUrl: win.DEFAULT_MANIFEST_URL,
    local: null,
    cacheDir: null,
    stageDir: null,
    stateDir: null,
    installDir: null,
    sevenZip: null,
    icon: null,
    version: null,
    noInstall: false,
    noShortcut: false,
    keepStage: false,
    tolerateLanguageServer: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`参数 ${a} 缺少取值`);
      i += 1;
      return v;
    };
    if (a === '--manifest-url') opts.manifestUrl = next();
    else if (a === '--local') opts.local = next();
    else if (a === '--cache-dir') opts.cacheDir = next();
    else if (a === '--stage-dir') opts.stageDir = next();
    else if (a === '--state-dir') opts.stateDir = next();
    else if (a === '--install-dir') opts.installDir = next();
    else if (a === '--seven-zip') opts.sevenZip = next();
    else if (a === '--icon') opts.icon = next();
    else if (a === '--version') opts.version = next();
    else if (a === '--no-install') opts.noInstall = true;
    else if (a === '--no-shortcut') opts.noShortcut = true;
    else if (a === '--keep-stage') opts.keepStage = true;
    else if (a === '--tolerate-language-server') opts.tolerateLanguageServer = true;
    else if (a === '--json') opts.json = true;
    else if (a === '-h' || a === '--help') {
      console.log(
        [
          '用法: node scripts/windows/build-windows.js [选项]',
          '',
          '  --manifest-url <url>        官方 Windows 更新清单（默认 latest-x64-win.yml）',
          '  --local <path>              使用本地安装包 .exe，或已解包的 app 目录',
          '  --version <ver>             覆盖清单版本号（--local 模式）',
          '  --seven-zip <path>          显式指定 7z.exe（默认查找 PATH 与 tools/）',
          '  --icon <path>               自定义图标（.png/.jpg/.ico），用于开始菜单快捷方式',
          '  --cache-dir <dir>           下载缓存目录（默认 %LOCALAPPDATA%\\hakimi\\cache）',
          '  --stage-dir <dir>           解包/补丁工作目录',
          '  --state-dir <dir>           状态目录（默认 %LOCALAPPDATA%\\hakimi\\state）',
          '  --install-dir <dir>         安装目标（默认 %LOCALAPPDATA%\\Programs\\哈基米）',
          '  --no-install                只构建，不安装',
          '  --no-shortcut               不创建开始菜单快捷方式',
          '  --keep-stage                保留解包目录',
          '  --tolerate-language-server  地区解锁不可用时继续（默认报错）',
          '  --json                      以 JSON 输出构建结果',
        ].join('\n')
      );
      process.exit(0);
    } else {
      throw new Error(`未知参数: ${a}`);
    }
  }
  return opts;
}

function log(message) {
  process.stdout.write(`${message}\n`);
}

function readAsarAppVersion(asarPath) {
  try {
    const raw = require(path.join(ROOT, 'payload', 'dist', 'asar-engine.js'))
      .builtinAsar.extractFile(asarPath, 'package.json')
      .toString('utf8');
    return JSON.parse(raw).version || null;
  } catch {
    return null;
  }
}

function fail(message, code = 1) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    fail(e.message, 2);
  }
  if (process.platform !== 'win32') {
    fail('该脚本仅适用于 Windows 桌面端构建。');
  }

  const dirs = win.defaultWindowsPaths(opts);
  for (const dir of [dirs.cacheDir, dirs.stageDir, dirs.stateDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const result = {
    ok: false,
    platform: process.platform,
    arch: process.arch,
    manifestUrl: opts.manifestUrl,
    cacheDir: dirs.cacheDir,
    stageDir: dirs.stageDir,
    stateDir: dirs.stateDir,
    installDir: dirs.installDir,
  };

  let version = opts.version;
  let installerPath = null;
  let appDir = null;
  let exePath = null;

  if (opts.local) {
    const localPath = path.resolve(opts.local);
    if (!fs.existsSync(localPath)) fail(`本地路径不存在: ${localPath}`);
    if (fs.statSync(localPath).isDirectory()) {
      appDir = localPath;
    } else {
      installerPath = localPath;
    }
  } else {
    log(`==> 获取官方 Windows 更新清单: ${opts.manifestUrl}`);
    const yml = await linux.fetchText(opts.manifestUrl, {
      hosts: win.MANIFEST_HOSTS,
      maxBytes: 512 * 1024,
    });
    fs.writeFileSync(path.join(dirs.cacheDir, 'manifest.yml'), yml, 'utf8');
    const manifest = linux.parseUpdateManifest(yml);
    if (!manifest.version) fail('官方清单缺少 version 字段');
    version = manifest.version;
    const asset = win.resolveWindowsAsset(manifest);
    result.asset = { url: asset.url, size: asset.size };

    const cachedPath = path.join(dirs.cacheDir, `Antigravity-${version}-x64.exe`);
    if (fs.existsSync(cachedPath)) {
      log(`==> 复用已下载底包缓存: ${cachedPath}`);
      if (asset.size && fs.statSync(cachedPath).size !== asset.size) {
        fs.rmSync(cachedPath, { force: true });
      } else if (asset.sha512 && linux.sha512Base64(fs.readFileSync(cachedPath)) !== asset.sha512) {
        fs.rmSync(cachedPath, { force: true });
      }
    }
    if (!fs.existsSync(cachedPath)) {
      const sizeText = asset.size ? `${(asset.size / 1024 / 1024).toFixed(0)} MiB` : '未知大小';
      log(`==> 下载官方 Windows 底包 (${sizeText}): ${asset.url}`);
      await linux.downloadFile(asset.url, cachedPath, {
        expectedSize: asset.size,
        expectedSha512: asset.sha512 || null,
        onProgress: (done, total) => {
          if (total) {
            process.stdout.write(
              `\r    进度 ${(done / 1024 / 1024).toFixed(0)} / ${(total / 1024 / 1024).toFixed(0)} MiB`
            );
          }
        },
      });
      process.stdout.write('\n');
      log('==> SHA-512 校验通过');
    }
    // 单槽位缓存：删除其他版本底包
    for (const name of fs.readdirSync(dirs.cacheDir)) {
      if (/^Antigravity-.*-x64\.exe$/i.test(name) && name !== path.basename(cachedPath)) {
        fs.rmSync(path.join(dirs.cacheDir, name), { force: true });
      }
    }
    installerPath = cachedPath;
  }

  const stageAppDir = path.join(dirs.stageDir, `app-${version || 'local'}-${process.pid}`);
  fs.rmSync(stageAppDir, { recursive: true, force: true });

  if (appDir) {
    fs.cpSync(appDir, stageAppDir, { recursive: true });
    exePath = path.join(stageAppDir, win.EXE_NAME);
  } else {
    if (!installerPath || !fs.existsSync(installerPath)) fail('缺少可用的 Windows 安装包');
    log('==> 解包官方安装包（7-Zip，不运行官方安装器）');
    const extracted = win.extractInstaller(installerPath, stageAppDir, { sevenZipPath: opts.sevenZip });
    result.sevenZip = extracted.sevenZip;
    exePath = extracted.exePath;
    if (!version) {
      const asarPath = path.join(extracted.appDir, 'resources', 'app.asar');
      version = readAsarAppVersion(asarPath) || 'unknown';
    }
  }
  result.version = version;

  log(`==> 注入增强载荷与地区解锁 (Antigravity ${version})`);
  const patched = win.patchWindowsAppDir(stageAppDir, {
    stateDir: dirs.stateDir,
    antigravityVersion: version,
    tolerateLanguageServer: opts.tolerateLanguageServer,
  });
  result.appDir = patched.appDir;
  result.exePath = exePath;
  result.languageServer = patched.meta.languageServer;

  if (!opts.noInstall) {
    log(`==> 安装到 ${dirs.installDir}`);
    result.install = win.installWindowsApp({
      appDir: patched.appDir,
      installDir: dirs.installDir,
      createShortcut: !opts.noShortcut,
      iconPath: opts.icon ? path.resolve(opts.icon) : null,
    });
    result.selftest = win.inspectWindowsInstall({ installDir: dirs.installDir });
    if (!result.selftest.ok) {
      fail(`安装自检失败:\n- ${result.selftest.problems.join('\n- ')}`);
    }
    log(`==> 启动器: ${result.install.launcherPath}`);
    if (result.install.shortcutPath) log(`==> 开始菜单: ${result.install.shortcutPath}`);
  } else {
    log('==> 已跳过安装 (--no-install)');
  }

  if (!opts.keepStage) {
    fs.rmSync(stageAppDir, { recursive: true, force: true });
    result.appDir = null;
  }

  result.ok = true;
  if (opts.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    log('');
    log(`✅ Windows 桌面端构建完成: Antigravity ${version}`);
    for (const entry of result.languageServer || []) {
      log(`   language_server (${entry.path}): ${entry.afterStatus} (${entry.format || '?'} ${entry.arch || '?'})`);
    }
    if (result.install) {
      log(`   安装目录: ${result.install.installDir}`);
      log(`   启动器:   ${result.install.launcherPath}`);
      if (result.install.iconPath) log(`   图标:     ${result.install.iconPath}`);
    }
  }
}

main().catch((err) => {
  fail(`❌ Windows 构建失败: ${err && err.message ? err.message : err}`);
});

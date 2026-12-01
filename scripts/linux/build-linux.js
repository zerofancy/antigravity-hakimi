#!/usr/bin/env node
'use strict';

/**
 * 哈基米 Linux 桌面客户端构建 / 安装 CLI。
 *
 * 使用示例：
 *   node scripts/linux/build-linux.js                 # 拉取官方最新 x64 AppImage，补丁后安装到 ~/.local
 *   node scripts/linux/build-linux.js --no-install    # 仅构建到 staging 目录
 *   node scripts/linux/build-linux.js --local ~/下载/Antigravity.AppImage
 *   node scripts/linux/build-linux.js --manifest-url <url> --cache-dir .linux-build/cache
 *   node scripts/linux/build-linux.js --appimage-out ~/哈基米.AppImage
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const linux = require(path.join(ROOT, 'payload', 'dist', 'hakimi-linux.js'));
const { builtinAsar } = require(path.join(ROOT, 'payload', 'dist', 'asar-engine.js'));

function parseArgs(argv) {
  const opts = {
    manifestUrl: linux.DEFAULT_MANIFEST_URL,
    local: null,
    cacheDir: null,
    stageDir: null,
    stateDir: null,
    installDir: null,
    appimageOut: null,
    noInstall: false,
    keepStage: false,
    tolerateLanguageServer: false,
    version: null,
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
    else if (a === '--appimage-out') opts.appimageOut = next();
    else if (a === '--version') opts.version = next();
    else if (a === '--no-install') opts.noInstall = true;
    else if (a === '--keep-stage') opts.keepStage = true;
    else if (a === '--tolerate-language-server') opts.tolerateLanguageServer = true;
    else if (a === '--json') opts.json = true;
    else if (a === '-h' || a === '--help') {
      console.log(
        [
          '用法: node scripts/linux/build-linux.js [选项]',
          '',
          '  --manifest-url <url>        官方 Linux 更新清单地址（默认 latest-x64-linux.yml）',
          '  --local <path>              使用本地 AppImage，或已解包的 AppDir 目录',
          '  --version <ver>             覆盖清单版本号（--local 模式）',
          '  --cache-dir <dir>           下载缓存目录（默认 $XDG_CACHE_HOME/hakimi-linux）',
          '  --stage-dir <dir>           解包/补丁工作目录（默认 <cache>/stage）',
          '  --state-dir <dir>           备份与状态目录（默认 $XDG_STATE_HOME/hakimi-linux）',
          '  --install-dir <dir>         安装目标（默认 ~/.local/opt/antigravity-hakimi）',
          '  --appimage-out <path>       额外输出重新打包后的 AppImage',
          '  --no-install                只构建，不安装',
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

function defaultDirs(opts) {
  const home = os.homedir();
  const cacheRoot = process.env.XDG_CACHE_HOME || path.join(home, '.cache');
  const stateRoot = process.env.XDG_STATE_HOME || path.join(home, '.local', 'state');
  const cacheDir = path.resolve(opts.cacheDir || path.join(cacheRoot, 'hakimi-linux'));
  return {
    cacheDir,
    stageDir: path.resolve(opts.stageDir || path.join(cacheDir, 'stage')),
    stateDir: path.resolve(opts.stateDir || path.join(stateRoot, 'hakimi-linux')),
    installDir: path.resolve(opts.installDir || path.join(home, '.local', 'opt', 'antigravity-hakimi')),
  };
}

function readAsarAppVersion(asarPath) {
  try {
    const raw = builtinAsar.extractFile(asarPath, 'package.json').toString('utf8');
    const pkg = JSON.parse(raw);
    return pkg.version || null;
  } catch {
    return null;
  }
}

function log(message) {
  process.stdout.write(`${message}\n`);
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
  if (process.platform !== 'linux') {
    fail('该脚本仅适用于 Linux 桌面端构建。');
  }

  const dirs = defaultDirs(opts);
  fs.mkdirSync(dirs.cacheDir, { recursive: true });
  fs.mkdirSync(dirs.stageDir, { recursive: true });
  fs.mkdirSync(dirs.stateDir, { recursive: true });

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
  let appimagePath = null;

  if (opts.local) {
    const localPath = path.resolve(opts.local);
    if (!fs.existsSync(localPath)) fail(`本地路径不存在: ${localPath}`);
    if (fs.statSync(localPath).isDirectory()) {
      result.appDir = localPath;
    } else {
      appimagePath = localPath;
    }
  } else {
    log(`==> 获取官方 Linux 更新清单: ${opts.manifestUrl}`);
    const yml = await linux.fetchText(opts.manifestUrl, {
      hosts: linux.MANIFEST_HOSTS,
      maxBytes: 512 * 1024,
    });
    fs.writeFileSync(path.join(dirs.cacheDir, 'manifest.yml'), yml, 'utf8');
    const manifest = linux.parseUpdateManifest(yml);
    if (!manifest.version) fail('官方清单缺少 version 字段');
    version = manifest.version;
    const asset = linux.resolveLinuxAsset(manifest);
    result.asset = { url: asset.url, size: asset.size };

    const cachedName = `Antigravity-${version}-x64.AppImage`;
    const cachedPath = path.join(dirs.cacheDir, cachedName);
    if (fs.existsSync(cachedPath)) {
      log(`==> 复用已下载底包缓存: ${cachedPath}`);
      if (asset.size && fs.statSync(cachedPath).size !== asset.size) {
        fs.rmSync(cachedPath, { force: true });
      } else if (asset.sha512 && linux.sha512Base64(fs.readFileSync(cachedPath)) !== asset.sha512) {
        fs.rmSync(cachedPath, { force: true });
      }
    }
    if (!fs.existsSync(cachedPath)) {
      log(`==> 下载官方 Linux 底包 (${asset.size ? `${(asset.size / 1024 / 1024).toFixed(0)} MiB` : '未知大小'}): ${asset.url}`);
      await linux.downloadFile(asset.url, cachedPath, {
        expectedSize: asset.size,
        expectedSha512: asset.sha512 || null,
        onProgress: (done, total) => {
          if (total) {
            process.stdout.write(`\r    进度 ${(done / 1024 / 1024).toFixed(0)} / ${(total / 1024 / 1024).toFixed(0)} MiB`);
          }
        },
      });
      process.stdout.write('\n');
      log('==> SHA-512 校验通过');
    }
    // 单一槽位缓存：删除其他版本底包
    for (const name of fs.readdirSync(dirs.cacheDir)) {
      if (/^Antigravity-.*\.AppImage$/.test(name) && name !== cachedName) {
        fs.rmSync(path.join(dirs.cacheDir, name), { force: true });
      }
    }
    appimagePath = cachedPath;
  }

  // 解包
  const appDir = path.join(
    dirs.stageDir,
    `appdir-${version || 'local'}-${process.pid}`
  );
  fs.rmSync(appDir, { recursive: true, force: true });
  if (result.appDir) {
    fs.cpSync(result.appDir, appDir, { recursive: true, verbatimSymlinks: true });
  } else {
    if (!appimagePath || !fs.existsSync(appimagePath)) fail('缺少可用的 AppImage 底包');
    log(`==> 解包 AppImage 到 ${appDir}`);
    const extracted = linux.extractAppImage(appimagePath, appDir);
    result.imageOffset = extracted.imageOffset;
  }

  if (!version) {
    version = readAsarAppVersion(path.join(appDir, 'resources', 'app.asar')) || 'unknown';
  }
  result.version = version;
  result.appDir = appDir;

  log(`==> 注入增强载荷与地区解锁 (Antigravity ${version})`);
  const patched = linux.patchLinuxAppDir(appDir, {
    stateDir: dirs.stateDir,
    backupDir: path.join(dirs.stateDir, 'backups'),
    antigravityVersion: version,
    tolerateLanguageServer: opts.tolerateLanguageServer,
  });
  result.languageServer = patched.meta.languageServer;
  result.inspect = patched.inspect;

  if (opts.appimageOut) {
    if (!appimagePath) {
      fail('--appimage-out 需要以 AppImage 作为底包（--local 指向已解包 AppDir 时无法重新打包）');
    }
    log(`==> 重新打包 AppImage: ${path.resolve(opts.appimageOut)}`);
    result.appimage = linux.packAppImage({
      appDir,
      runtimeSource: appimagePath,
      outPath: path.resolve(opts.appimageOut),
    });
  }

  if (!opts.noInstall) {
    log(`==> 安装到 ${dirs.installDir}`);
    result.install = linux.installLinuxApp({
      appDir,
      installDir: dirs.installDir,
      version,
    });
    result.selftest = linux.inspectLinuxInstall({ installDir: dirs.installDir });
    if (!result.selftest.ok) {
      fail(`安装自检失败:\n- ${result.selftest.problems.join('\n- ')}`);
    }
    log(`==> 启动命令: ${result.install.launcherPath}   (或从应用菜单打开「${linux.APP_NAME}」)`);
  } else {
    log('==> 已跳过安装 (--no-install)');
  }

  if (!opts.keepStage) {
    fs.rmSync(appDir, { recursive: true, force: true });
    result.appDir = null;
  }

  result.ok = true;
  if (opts.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    log('');
    log(`✅ Linux 桌面端构建完成: Antigravity ${version}`);
    if (result.languageServer) {
      log(`   language_server: ${result.languageServer.status} (${result.languageServer.format || '?'} ${result.languageServer.arch || '?'})`);
    }
    if (result.install) {
      log(`   启动器: ${result.install.launcherPath}`);
      log(`   桌面入口: ${result.install.desktopPath}`);
    }
  }
}

main().catch((err) => {
  fail(`❌ Linux 构建失败: ${err && err.message ? err.message : err}`);
});

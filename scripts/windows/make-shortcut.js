#!/usr/bin/env node
'use strict';

/**
 * 为已安装的哈基米 Windows 桌面端创建 / 删除开始菜单快捷方式。
 *
 * 安装器默认会创建快捷方式；若用 `--no-shortcut` 构建，可用本脚本补建，
 * 让 Windows 开始菜单与搜索能直接找到「哈基米」。
 *
 * 用法：
 *   node scripts/windows/make-shortcut.js                # 创建开始菜单快捷方式
 *   node scripts/windows/make-shortcut.js --desktop      # 同时创建桌面快捷方式
 *   node scripts/windows/make-shortcut.js --remove       # 删除本脚本创建的快捷方式
 *   node scripts/windows/make-shortcut.js --install-dir "D:\Apps\哈基米" --name "哈基米"
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const win = require(path.join(ROOT, 'payload', 'dist', 'hakimi-windows.js'));

function parseArgs(argv) {
  const opts = {
    installDir: null,
    name: win.APP_NAME,
    icon: null,
    desktop: false,
    remove: false,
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
    if (a === '--install-dir') opts.installDir = next();
    else if (a === '--name') opts.name = next();
    else if (a === '--icon') opts.icon = next();
    else if (a === '--desktop') opts.desktop = true;
    else if (a === '--remove') opts.remove = true;
    else if (a === '--json') opts.json = true;
    else if (a === '-h' || a === '--help') {
      console.log(
        [
          '用法: node scripts/windows/make-shortcut.js [选项]',
          '',
          '  --install-dir <dir>  安装目录（默认 %LOCALAPPDATA%\\Programs\\哈基米）',
          '  --name <name>        快捷方式名称（默认 哈基米）',
          '  --icon <path>        自定义图标（.ico / .png / .jpg）',
          '  --desktop            同时创建桌面快捷方式',
          '  --remove             删除开始菜单/桌面快捷方式',
          '  --json               以 JSON 输出',
        ].join('\n')
      );
      process.exit(0);
    } else {
      throw new Error(`未知参数: ${a}`);
    }
  }
  return opts;
}

function startMenuDir() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
}

function desktopDir() {
  const candidates = [
    process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'Desktop') : null,
    process.env.PUBLIC ? path.join(process.env.PUBLIC, 'Desktop') : null,
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0];
}

function main() {
  if (process.platform !== 'win32') {
    console.error('该脚本仅适用于 Windows。');
    process.exit(1);
  }
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }

  const installDir = path.resolve(
    opts.installDir || (win.defaultWindowsPaths && win.defaultWindowsPaths().installDir) ||
      path.join(process.env.LOCALAPPDATA || '', 'Programs', win.APP_NAME)
  );
  const exePath = path.join(installDir, win.EXE_NAME);
  const targets = [{ dir: startMenuDir(), kind: 'start-menu' }];
  if (opts.desktop) targets.push({ dir: desktopDir(), kind: 'desktop' });

  const result = { ok: true, installDir, exePath, created: [], removed: [], problems: [] };
  for (const { dir, kind } of targets) {
    const linkPath = path.join(dir, `${opts.name}.lnk`);
    if (opts.remove) {
      if (fs.existsSync(linkPath)) {
        fs.rmSync(linkPath, { force: true });
        result.removed.push({ kind, path: linkPath });
      }
      continue;
    }
    if (!fs.existsSync(exePath)) {
      result.ok = false;
      result.problems.push(`主程序不存在: ${exePath}（请先运行 build-hakimi-windows.cmd）`);
      break;
    }
    const defaultIcon = path.join(installDir, 'resources', 'icon.ico');
    const iconPath = opts.icon
      ? path.resolve(opts.icon)
      : fs.existsSync(defaultIcon)
        ? defaultIcon
        : exePath;
    const res = win.createWindowsShortcut({
      target: exePath,
      shortcutPath: linkPath,
      workingDir: installDir,
      iconPath,
    });
    if (res.ok) result.created.push({ kind, path: linkPath, icon: iconPath });
    else {
      result.ok = false;
      result.problems.push(`${kind} 快捷方式创建失败: ${res.error || 'unknown'}`);
    }
  }

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (opts.remove) {
    if (result.removed.length === 0) console.log('没有需要删除的快捷方式');
    for (const item of result.removed) console.log(`已删除 ${item.kind}: ${item.path}`);
  } else if (result.ok) {
    for (const item of result.created) console.log(`已创建 ${item.kind}: ${item.path}`);
    console.log(`\n现在可以在开始菜单或搜索里输入「${opts.name}」找到它。`);
  } else {
    for (const p of result.problems) console.error(`❌ ${p}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { parseArgs, startMenuDir, desktopDir };

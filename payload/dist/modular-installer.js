'use strict';

const vm = require('vm');

const TAGS = {
  CHINESE_START: '// --- Antigravity Chinese Localization Injection Start ---',
  CHINESE_END: '// --- Antigravity Chinese Localization Injection End ---',
  METER_UTILS_START: '// --- Antigravity Context Meter utils Injection Start ---',
  METER_UTILS_END: '// --- Antigravity Context Meter utils Injection End ---',
  METER_PRELOAD_START: '// --- Antigravity Context Meter preload Injection Start ---',
  METER_PRELOAD_END: '// --- Antigravity Context Meter preload Injection End ---',
  MARKDOWN_PRELOAD_START: '// --- Antigravity Markdown Render Fix Injection Start ---',
  MARKDOWN_PRELOAD_END: '// --- Antigravity Markdown Render Fix Injection End ---',
  SSH_BOOTSTRAP_START: '// --- Antigravity Hakimi SSH Bootstrap Injection Start ---',
  SSH_BOOTSTRAP_END: '// --- Antigravity Hakimi SSH Bootstrap Injection End ---',
  SSH_MANAGER_START: '// --- Antigravity Hakimi SSH Manager Injection Start ---',
  SSH_MANAGER_END: '// --- Antigravity Hakimi SSH Manager Injection End ---',
  UPDATER_WRAPPER_START: '// --- Antigravity Hakimi Updater Wrapper Start ---',
  UPDATER_WRAPPER_END: '// --- Antigravity Hakimi Updater Wrapper End ---',
  NETWORK_INIT_START: '// --- Antigravity Hakimi Network Init Injection Start ---',
  NETWORK_INIT_END: '// --- Antigravity Hakimi Network Init Injection End ---',
  SLEEP_BLOCKER_START: '// --- Antigravity Hakimi SleepBlocker Injection Start ---',
  SLEEP_BLOCKER_END: '// --- Antigravity Hakimi SleepBlocker Injection End ---',
};

function validateSyntax(code, filename = 'script.js') {
  if (typeof code !== 'string') return false;
  try {
    new vm.Script(code, { filename });
    return true;
  } catch {
    return false;
  }
}

function generateMeterUtilsCode() {
  const storageFallbackLine =
    '    if (storageManager) globalThis.__agDefaultStorageManager = storageManager; else if (globalThis.__agDefaultStorageManager) storageManager = globalThis.__agDefaultStorageManager;';
  const hookLine = '    require("./meter-main").installContextMeter(win);\n';
  return {
    storageFallback: `\n${storageFallbackLine}`,
    windowLoadHook: `${TAGS.METER_UTILS_START}\n${hookLine}${TAGS.METER_UTILS_END}\n`,
    focusHook: `\n        try { require("./meter-main").installContextMeter(wins[0]); require("./meter-main").ensureMeterInjected(wins[0], { force: true }); } catch {}`,
    createHook: `\n        try { require("./meter-main").installContextMeter(_mWin); require("./meter-main").ensureMeterInjected(_mWin, { force: true }); } catch {}`,
  };
}

function generateSleepBlockerUtilsCode() {
  return (
    `\n${TAGS.SLEEP_BLOCKER_START}\n` +
    `try { require("./hakimi-power-save").patchSleepBlocker(SleepBlocker, electron_1.powerSaveBlocker); } catch (e) { try { console.warn("[HakimiPowerSave] patch failed:", e && e.message || e); } catch {} }\n` +
    `${TAGS.SLEEP_BLOCKER_END}`
  );
}

function generateMeterPreloadCode() {
  return `\n${TAGS.METER_PRELOAD_START}
// Context Meter v2: narrow read-only token history & settings API
var __hakimiMeterApi = { getHostPlatform: () => electron_1.ipcRenderer.invoke("context-meter:host-platform"), getTokenHistory: (force) => electron_1.ipcRenderer.invoke("context-meter:token-history", force === true), syncOverlay: (opts) => electron_1.ipcRenderer.invoke("context-meter:sync-overlay", opts), recordCalls: (calls) => electron_1.ipcRenderer.invoke("context-meter:record-calls", calls), getSettings: (opts) => electron_1.ipcRenderer.invoke("context-meter:get-settings", opts), saveSettings: (payload) => electron_1.ipcRenderer.invoke("context-meter:save-settings", payload), saveQuotaCycleConfig: (payload) => electron_1.ipcRenderer.invoke("context-meter:quota-cycle-save-config", payload), resetQuotaCycle: (payload) => electron_1.ipcRenderer.invoke("context-meter:quota-cycle-reset", payload), calibrateQuotaCycle: (payload) => electron_1.ipcRenderer.invoke("context-meter:quota-cycle-calibrate", payload), openExternal: (url) => electron_1.ipcRenderer.invoke("context-meter:open-external", url), compactSession: (cascadeId) => electron_1.ipcRenderer.invoke("context-meter:compact-session", cascadeId), runCodeBlock: (payload) => electron_1.ipcRenderer.invoke("context-meter:code-run", payload), stopCodeBlockRun: (runId) => electron_1.ipcRenderer.invoke("context-meter:code-run-stop", runId), resolveCodeBlockCwd: (payload) => electron_1.ipcRenderer.invoke("context-meter:code-run-cwd", payload), onCodeBlockRunEvent: (cb) => { if (typeof cb !== "function") return () => {}; const handler = (_ev, data) => { try { cb(data); } catch {} }; electron_1.ipcRenderer.on("context-meter:code-run-event", handler); return () => electron_1.ipcRenderer.removeListener("context-meter:code-run-event", handler); }, getFileOpenWithApps: () => electron_1.ipcRenderer.invoke("context-meter:file-apps"), resolveLocalFile: (payload) => electron_1.ipcRenderer.invoke("context-meter:file-resolve", payload), revealLocalFile: (payload) => electron_1.ipcRenderer.invoke("context-meter:file-reveal", payload), openFileWithApp: (payload) => electron_1.ipcRenderer.invoke("context-meter:file-open-with", payload), copyLocalFile: (payload) => electron_1.ipcRenderer.invoke("context-meter:file-copy", payload), getCliUnlockStatus: (opts) => electron_1.ipcRenderer.invoke("context-meter:cli-unlock-status", opts), applyCliUnlock: (opts) => electron_1.ipcRenderer.invoke("context-meter:cli-unlock-apply", opts), networkSettings: (input) => electron_1.ipcRenderer.invoke("context-meter:network-settings", input), sleepBlockerSettings: (input) => electron_1.ipcRenderer.invoke("context-meter:sleep-blocker-settings", input), restartHost: () => electron_1.ipcRenderer.invoke("context-meter:restart-host"), restartLanguageServers: () => electron_1.ipcRenderer.invoke("context-meter:restart-language-servers"), getModulesStatus: () => electron_1.ipcRenderer.invoke("context-meter:modules-status"), toggleModule: (name, enable, opts) => electron_1.ipcRenderer.invoke("context-meter:toggle-module", name, enable, opts), getAccountsStatus: (opts) => electron_1.ipcRenderer.invoke("context-meter:accounts-status", opts), saveCurrentAccount: (payload) => electron_1.ipcRenderer.invoke("context-meter:accounts-save-current", payload), switchAccount: (payload) => electron_1.ipcRenderer.invoke("context-meter:accounts-switch", payload), prepareAddAccount: (payload) => electron_1.ipcRenderer.invoke("context-meter:accounts-prepare-add", payload), renameAccount: (payload) => electron_1.ipcRenderer.invoke("context-meter:accounts-rename", payload), removeAccount: (payload) => electron_1.ipcRenderer.invoke("context-meter:accounts-remove", payload), getHakimiUpgradeStatus: () => electron_1.ipcRenderer.invoke("context-meter:hakimi-upgrade-status"), syncHakimiUpgrade: (opts) => electron_1.ipcRenderer.invoke("context-meter:hakimi-upgrade-sync", opts), installHakimiUpgrade: () => electron_1.ipcRenderer.invoke("context-meter:hakimi-upgrade-install"), onHakimiUpgradeChanged: (cb) => { if (typeof cb !== "function") return () => {}; const handler = (_ev, data) => { try { cb(data); } catch {} }; electron_1.ipcRenderer.on("context-meter:hakimi-upgrade-changed", handler); return () => electron_1.ipcRenderer.removeListener("context-meter:hakimi-upgrade-changed", handler); }, getHakimiIconStatus: (opts) => electron_1.ipcRenderer.invoke("context-meter:hakimi-icon-status", opts), pickHakimiIconFile: () => electron_1.ipcRenderer.invoke("context-meter:hakimi-icon-pick"), previewHakimiIcon: (payload) => electron_1.ipcRenderer.invoke("context-meter:hakimi-icon-preview", payload), applyHakimiIcon: (payload) => electron_1.ipcRenderer.invoke("context-meter:hakimi-icon-apply", payload), restoreHakimiIcon: (payload) => electron_1.ipcRenderer.invoke("context-meter:hakimi-icon-restore", payload), getFilePathForDrop: (file) => { try { return electron_1.webUtils && typeof electron_1.webUtils.getPathForFile === "function" ? electron_1.webUtils.getPathForFile(file) : (file && typeof file.path === "string" ? file.path : ""); } catch { return ""; } } };
    try {
      if (typeof process !== 'undefined' && process.platform !== 'darwin') {
        // macOS 专属能力（钥匙串多账号 / 应用图标替换 / 双源自更新）在 Linux 桌面端不暴露，
        // 渲染层据此自动隐藏对应入口，避免展示不可用功能。
        var __hakimiMacOnlyApis = [
          'getAccountsStatus', 'saveCurrentAccount', 'switchAccount', 'prepareAddAccount',
          'renameAccount', 'removeAccount', 'getHakimiUpgradeStatus', 'syncHakimiUpgrade',
          'installHakimiUpgrade', 'onHakimiUpgradeChanged', 'getHakimiIconStatus',
          'pickHakimiIconFile', 'previewHakimiIcon', 'applyHakimiIcon', 'restoreHakimiIcon'
        ];
        for (var __hakimiPi = 0; __hakimiPi < __hakimiMacOnlyApis.length; __hakimiPi++) {
          try { delete __hakimiMeterApi[__hakimiMacOnlyApis[__hakimiPi]]; } catch (__hakimiPdel) {}
        }
      }
    } catch (__hakimiPerr) {}
    electron_1.contextBridge.exposeInMainWorld("contextMeterAPI", __hakimiMeterApi);
${TAGS.METER_PRELOAD_END}\n`;
}

function buildMarkdownMainWorldPatchScript() {
  return `(function() {
  try {
    var g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    if (!g || g.__AGY_REMARK_GFM_NO_SINGLE_TILDE__) return;
    g.__AGY_REMARK_GFM_NO_SINGLE_TILDE__ = true;
    function wrapRemarkGfm(mod) {
      if (!mod || (typeof mod !== 'object' && typeof mod !== 'function')) return mod;
      var origDefault = mod.default;
      if (typeof origDefault !== 'function') return mod;
      if (origDefault.__agyNoSingleTilde) return mod;
      var patchedDefault = function remarkGfmNoSingleTilde(options) {
        var merged = options && typeof options === 'object'
          ? Object.assign({}, options, { singleTilde: options.singleTilde === true })
          : { singleTilde: false };
        return origDefault.call(this, merged);
      };
      patchedDefault.__agyNoSingleTilde = true;
      var out = {};
      var keys = Object.getOwnPropertyNames(mod);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (k === 'default') continue;
        var desc = Object.getOwnPropertyDescriptor(mod, k);
        if (desc) Object.defineProperty(out, k, desc);
      }
      var syms = Object.getOwnPropertySymbols(mod);
      for (var j = 0; j < syms.length; j++) {
        var s = syms[j];
        var sdesc = Object.getOwnPropertyDescriptor(mod, s);
        if (sdesc) Object.defineProperty(out, s, sdesc);
      }
      Object.defineProperty(out, 'default', {
        value: patchedDefault,
        enumerable: true,
        configurable: true,
        writable: true,
      });
      return out;
    }
    var current = g['remark-gfm'];
    var wrapped = current !== undefined ? wrapRemarkGfm(current) : undefined;
    Object.defineProperty(g, 'remark-gfm', {
      configurable: true,
      enumerable: true,
      get: function() { return wrapped; },
      set: function(v) { wrapped = wrapRemarkGfm(v); },
    });
  } catch (e) {}
})();`;
}

function generateMarkdownPreloadCode() {
  const mainWorldCode = buildMarkdownMainWorldPatchScript();
  return `\n${TAGS.MARKDOWN_PRELOAD_START}
(function() {
  try {
    var g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    var h = g && g.location && g.location.hostname;
    var okHost = !g || !g.location || (/^https?:$/.test(g.location.protocol || '') && (h === '127.0.0.1' || h === 'localhost' || h === '[::1]' || h === '::1'));
    if (!okHost || (g && g.top && g.self && g.top !== g.self)) {
      return;
    }
    if (typeof electron_1 !== 'undefined' && electron_1.webFrame && typeof electron_1.webFrame.executeJavaScript === 'function') {
      void Promise.resolve(electron_1.webFrame.executeJavaScript(${JSON.stringify(mainWorldCode)})).catch(function() {});
    }
  } catch (e) {}
})();
${TAGS.MARKDOWN_PRELOAD_END}\n`;
}

function generateChinesePreloadCode(_dictContent, runtimeContent) {
  return `\n${TAGS.CHINESE_START}
(function() {
  try {
    var _i18nConfig = { enabled: true, language: 'zh-CN' };
    try {
      if (typeof electron_1 !== 'undefined' && electron_1.ipcRenderer && typeof electron_1.ipcRenderer.sendSync === 'function') {
        var _syncCfg = electron_1.ipcRenderer.sendSync('context-meter:get-chinese-config-sync');
        if (_syncCfg && typeof _syncCfg === 'object') {
          _i18nConfig.enabled = _syncCfg.enabled !== false && _syncCfg.language !== 'en';
          _i18nConfig.language = _syncCfg.language || (_i18nConfig.enabled ? 'zh-CN' : 'en');
        }
      }
    } catch(ipcErr) {}
    var _fs = typeof require === 'function' ? (function() { try { return require('fs'); } catch(e) { return null; } })() : null;
    var _path = typeof require === 'function' ? (function() { try { return require('path'); } catch(e) { return null; } })() : null;
    var _os = typeof require === 'function' ? (function() { try { return require('os'); } catch(e) { return null; } })() : null;
    if (_fs && _path && _os) {
      var _overrideDir = (typeof process !== 'undefined' && process.env && (process.env.AG_METER_STATE_DIR || process.env.HAKIMI_STATE_DIR || process.env.ANTIGRAVITY_METER_STATE_DIR)) || null;
      var _localApp = typeof process !== 'undefined' && process.platform === 'win32'
        ? (process.env.LOCALAPPDATA || _path.join(_os.homedir(), 'AppData', 'Local'))
        : (typeof process !== 'undefined' && process.platform === 'darwin'
          ? _path.join(_os.homedir(), 'Library', 'Application Support')
          : _path.join(_os.homedir(), '.local', 'state'));
      var _stateDir = _overrideDir || _path.join(_localApp, 'AntigravityContextMeter');
      var _cfgP = _path.join(_stateDir, 'modules.json');
      if (_fs.existsSync(_cfgP)) {
        try {
          var _c = JSON.parse(_fs.readFileSync(_cfgP, 'utf8'));
          var _ch = _c && _c.modules && _c.modules.chinese ? _c.modules.chinese : null;
          if (_ch) {
            _i18nConfig.enabled = _ch.enabled !== false && _ch.language !== 'en';
            _i18nConfig.language = _ch.language || (_i18nConfig.enabled ? 'zh-CN' : 'en');
            if (_c && _c.modules && _c.modules.chinese && _c.modules.chinese.enabled === false) {
              return;
            }
          }
        } catch(e) {}
      }
    }
    if (_i18nConfig.enabled === false || _i18nConfig.language === 'en') {
      return;
    }

    var _dictData = null;
    try {
      if (typeof electron_1 !== 'undefined' && electron_1.ipcRenderer && typeof electron_1.ipcRenderer.sendSync === 'function') {
        var _ipcDict = electron_1.ipcRenderer.sendSync('context-meter:get-i18n-dict-sync');
        if (_ipcDict && typeof _ipcDict === 'object') {
          _dictData = _ipcDict;
        } else if (typeof _ipcDict === 'string' && _ipcDict.length > 2) {
          _dictData = JSON.parse(_ipcDict);
        }
      }
    } catch(dictIpcErr) {}
    if (!_dictData && _fs && _path && typeof __dirname === 'string') {
      try {
        var _extDictPath = _path.join(__dirname, 'i18n', 'zh-CN.json');
        if (_fs.existsSync(_extDictPath)) {
          _dictData = JSON.parse(_fs.readFileSync(_extDictPath, 'utf8'));
        }
      } catch(dictFsErr) {}
    }
    if (!_dictData || typeof _dictData !== 'object') {
      return;
    }
    if (typeof window !== 'undefined') {
      window.__AGY_I18N_CONFIG__ = _i18nConfig;
      window.__AGY_I18N_DATA__ = _dictData;
    }
    if (typeof globalThis !== 'undefined') {
      globalThis.__AGY_I18N_CONFIG__ = _i18nConfig;
      globalThis.__AGY_I18N_DATA__ = _dictData;
    }
    ${runtimeContent}
  } catch(e) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[AGY-i18n] Runtime Injection Error:', e);
    }
  }
})();
${TAGS.CHINESE_END}\n`;
}

function cleanUtilsSource(source) {
  if (!source || typeof source !== 'string') return source;
  let code = source;

  const legacyProxyRegex = /\n?\s*\/\/ --- Antigravity Proxy NoTun Injection Start ---[\s\S]*?\/\/ --- Antigravity Proxy NoTun Injection End ---\n?/g;
  code = code.replace(legacyProxyRegex, '\n');

  const meterRegex = new RegExp(
    `\\n?\\s*${TAGS.METER_UTILS_START}[\\s\\S]*?${TAGS.METER_UTILS_END}\\n?`,
    'g'
  );
  code = code.replace(meterRegex, '\n');

  const sleepBlockerRegex = new RegExp(
    `\\r?\\n?[ \\t]*${TAGS.SLEEP_BLOCKER_START}[\\s\\S]*?${TAGS.SLEEP_BLOCKER_END}`,
    'g'
  );
  code = code.replace(sleepBlockerRegex, '');

  const storageFallbackLine =
    '    if (storageManager) globalThis.__agDefaultStorageManager = storageManager; else if (globalThis.__agDefaultStorageManager) storageManager = globalThis.__agDefaultStorageManager;';
  code = code
    .replace(/\s*try\s*\{\s*require\("\.\/meter-main"\)\.ensureProxyEnvironment\(process\.env\);\s*\}\s*catch\s*\{\}\r?\n?/g, '')
    .replace(/\s*try\s*\{\s*require\("\.\/meter-main"\)\.ensureProxyEnvironment\(env\);\s*\}\s*catch\s*\{\}\r?\n?/g, '')
    .replace('\n' + storageFallbackLine, '')
    .replace(/\s*require\("\.\/meter-main"\)\.installContextMeter\(win\);?\r?\n?/g, '')
    .replace(/\n\s*try\s*\{\s*require\("\.\/meter-main"\)\.installContextMeter\(wins\[0\]\);[\s\S]*?\}\s*catch\s*\{\}/g, '')
    .replace(
      /const _mWin = createWindow\(`\$\{constants_1\.WINDOW_ORIGIN\}:\$\{port\}\/`\);\s*\n\s*try\s*\{\s*require\("\.\/meter-main"\)\.installContextMeter\(_mWin\);[\s\S]*?\}\s*catch\s*\{\}/g,
      'createWindow(`${constants_1.WINDOW_ORIGIN}:${port}/`);'
    )
    .replace(/\n {8}autoHideMenuBar:\s*true,/, '');

  return code;
}

function cleanPreloadSource(source) {
  if (!source || typeof source !== 'string') return source;
  let code = source;

  const chineseRegex = new RegExp(
    `\\n?\\s*${TAGS.CHINESE_START}[\\s\\S]*?${TAGS.CHINESE_END}\\n?`,
    'g'
  );
  code = code.replace(chineseRegex, '\n');

  const meterRegex = new RegExp(
    `\\n?\\s*${TAGS.METER_PRELOAD_START}[\\s\\S]*?${TAGS.METER_PRELOAD_END}\\n?`,
    'g'
  );
  code = code.replace(meterRegex, '\n');

  const markdownRegex = new RegExp(
    `\\n?\\s*${TAGS.MARKDOWN_PRELOAD_START}[\\s\\S]*?${TAGS.MARKDOWN_PRELOAD_END}\\n?`,
    'g'
  );
  code = code.replace(markdownRegex, '\n');

  const legacyMeterRegex =
    /\r?\n?\/\/ Context Meter v2: narrow read-only conversation scan API\r?\nelectron_1\.contextBridge\.exposeInMainWorld\("contextMeterAPI",\s*\{[\s\S]*?\}\);\r?\n?/g;
  code = code.replace(legacyMeterRegex, '\n');

  return code;
}

const WINDOW_LOAD_ANCHOR_RE =
  /^ {4}void (?:win\.loadURL\(url\)|loadHubWindowUrl\(win,\s*url(?:,\s*[^\r\n;]+)?\));(?=\r?$)/m;

function matchWindowLoadAnchors(source) {
  if (!source || typeof source !== 'string') return [];
  const globalRe = new RegExp(WINDOW_LOAD_ANCHOR_RE.source, 'gm');
  return source.match(globalRe) || [];
}

function verifyCleanStructure(cleanUtils) {
  if (!cleanUtils) return false;
  if (cleanUtils.includes('installContextMeter')) return false;
  if (cleanUtils.includes(TAGS.METER_UTILS_START)) return false;
  if (cleanUtils.includes(TAGS.SLEEP_BLOCKER_START)) return false;
  if (cleanUtils.includes('hakimi-power-save')) return false;
  const setupNodeMarker = 'function setupNodeWrapper(env) {';
  const structuralOk =
    matchWindowLoadAnchors(cleanUtils).length === 1 && cleanUtils.includes(setupNodeMarker);
  return structuralOk && validateSyntax(cleanUtils, 'dist/utils.js');
}

function cleanSshBootstrapSource(source) {
  if (!source || typeof source !== 'string') return source;
  const blockRe = new RegExp(
    `${TAGS.SSH_BOOTSTRAP_START}[\\s\\S]*?${TAGS.SSH_BOOTSTRAP_END}`,
    'g'
  );
  return source.replace(blockRe, 'return header + SCRIPT_BODY;');
}

function injectSshBootstrapSource(source) {
  const cleaned = cleanSshBootstrapSource(source);
  const anchor = 'return header + SCRIPT_BODY;';
  const parts = cleaned.split(anchor);
  if (parts.length !== 2) {
    throw new Error(`Expected unique anchor "${anchor}" in dist/remote/bootstrapScript.js (matches=${parts.length - 1})`);
  }
  const replacement = `${TAGS.SSH_BOOTSTRAP_START}\n    return require("../meter-ssh").decorateBootstrapScript(header + SCRIPT_BODY, typeof p !== "undefined" ? p : undefined);\n    ${TAGS.SSH_BOOTSTRAP_END}`;
  return parts[0] + replacement + parts[1];
}

function cleanRemoteManagerSource(source) {
  if (!source || typeof source !== 'string') return source;
  const blockRe = new RegExp(
    `\\r?\\n?[ \\t]*${TAGS.SSH_MANAGER_START}[\\s\\S]*?${TAGS.SSH_MANAGER_END}`,
    'g'
  );
  return source.replace(blockRe, '');
}

function injectRemoteManagerSource(source) {
  let code = cleanRemoteManagerSource(source);
  const onConnectedAnchor = '    onConnected(entry, sshSession) {';
  const onConnParts = code.split(onConnectedAnchor);
  if (onConnParts.length !== 2) {
    throw new Error(`Expected unique anchor "${onConnectedAnchor}" in dist/remote/remoteManager.js (matches=${onConnParts.length - 1})`);
  }
  code =
    onConnParts[0] +
    `${onConnectedAnchor}\n        ${TAGS.SSH_MANAGER_START}\n        try { require("../meter-ssh").recordRemoteSession(entry, sshSession, this); } catch {}\n        ${TAGS.SSH_MANAGER_END}` +
    onConnParts[1];

  const disposeAnchor = '    disposeHost(entry) {';
  const disposeParts = code.split(disposeAnchor);
  if (disposeParts.length !== 2) {
    throw new Error(`Expected unique anchor "${disposeAnchor}" in dist/remote/remoteManager.js (matches=${disposeParts.length - 1})`);
  }
  code =
    disposeParts[0] +
    `${disposeAnchor}\n        ${TAGS.SSH_MANAGER_START}\n        try { require("../meter-ssh").forgetRemoteSession(entry?.hostId); } catch {}\n        ${TAGS.SSH_MANAGER_END}` +
    disposeParts[1];

  return code;
}

function generateUpdaterWrapperSource() {
  return `${TAGS.UPDATER_WRAPPER_START}
'use strict';
module.exports = require('./hakimi-updater').createNativeUpdaterBridge();
${TAGS.UPDATER_WRAPPER_END}
`;
}

function isUpdaterWrappedSource(source) {
  if (!source || typeof source !== 'string') return false;
  return source.includes(TAGS.UPDATER_WRAPPER_START) && source.includes(TAGS.UPDATER_WRAPPER_END);
}

function cleanMainNetworkSource(source) {
  if (!source || typeof source !== 'string') return '';
  let code = source;
  const blockRe = new RegExp(
    `${TAGS.NETWORK_INIT_START}[\\s\\S]*?${TAGS.NETWORK_INIT_END}\\r?\\n?`,
    'g'
  );
  code = code.replace(blockRe, '');
  // Strip legacy untagged startup hook prepended by earlier builds
  code = code.replace(
    /^"use strict";\r?\nrequire\(["'][^"']*hakimi-network["']\)\.initializeNetwork\(\);\r?\n/,
    ''
  );
  return code;
}

function injectMainNetworkSource(source, networkModule = './hakimi-network') {
  const code = cleanMainNetworkSource(source);
  const hookBlock =
    `${TAGS.NETWORK_INIT_START}\n` +
    `try { require(${JSON.stringify(networkModule)}).initializeNetwork(); } catch (e) { try { console.warn("[HakimiNetwork] init failed:", e && e.message || e); } catch {} }\n` +
    `${TAGS.NETWORK_INIT_END}\n`;
  const strictPrefixRe = /^((?:#![^\r\n]*\r?\n)?(?:\s*["']use strict["'];?\r?\n))/;
  const match = code.match(strictPrefixRe);
  if (match) {
    return match[1] + hookBlock + code.slice(match[1].length);
  }
  const shebangRe = /^(#![^\r\n]*\r?\n)/;
  const shebangMatch = code.match(shebangRe);
  if (shebangMatch) {
    return shebangMatch[1] + hookBlock + code.slice(shebangMatch[1].length);
  }
  return hookBlock + code;
}

module.exports = {
  TAGS,
  WINDOW_LOAD_ANCHOR_RE,
  matchWindowLoadAnchors,
  validateSyntax,
  generateMeterUtilsCode,
  generateSleepBlockerUtilsCode,
  generateMeterPreloadCode,
  buildMarkdownMainWorldPatchScript,
  generateMarkdownPreloadCode,
  generateChinesePreloadCode,
  generateUpdaterWrapperSource,
  isUpdaterWrappedSource,
  cleanMainNetworkSource,
  injectMainNetworkSource,
  cleanUtilsSource,
  cleanPreloadSource,
  cleanSshBootstrapSource,
  injectSshBootstrapSource,
  cleanRemoteManagerSource,
  injectRemoteManagerSource,
  verifyCleanStructure,
};

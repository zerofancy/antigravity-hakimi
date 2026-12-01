(function () {
  const METER_VERSION = "1.0.0";
  'use strict';
  if (location.protocol !== 'https:' || location.hostname !== '127.0.0.1') return;
  globalThis.__AGContextMeter?.dispose();
  const {
    summarize,
    computeCacheMetrics,
    summarizeSessionCache,
    parseGeneratorCall,
    normalizeModelId,
    resolveModelQuota,
    resolveModelQuotaGroup,
    resolveModelQuotaGroupBuckets,
    formatResetTimeZh,
    resolveStableModelId,
    formatEffortLabel,
    detectModelVendor,
    groupModelProduct,
    formatTokensK,
    isValidSpeedSample,
    computeMedian,
    summarizeSpeedByModel,
    getLvlForRange,
    calculateIntervalTokens
  } = (globalThis.__AGContextMeterCore || {});
  const host = document.createElement('div');
  host.id = 'ag-context-meter';
  host.setAttribute('data-layout', 'wide');
  host.setAttribute('data-dock', 'fixed');
  host.setAttribute('data-window-active', 'true');
  const shadow = host.attachShadow({ mode: 'open' });

  // Antigravity 本地真实 Token 统计基准数据（纯净初始状态，启动时由宿主实时扫描本地实际账本注入）
  const ANTIGRAVITY_TOKEN_DATA = {
    updatedAt: "",
    firstUseDate: null,
    summary: {
      grandTotalTokens: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCacheTokens: 0,
      todayTokens: 0,
      monthTokens: 0,
      yearTokens: 0,
      totalSteps: 0,
      totalConversations: 0,
      firstUseDate: null,
      activeDaysCount: 0
    },
    dailyMap: {},
    speedRecords: []
  };

  const RING_RADIUS = 6.5;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

  shadow.innerHTML = `<style>
        :host{
      position:fixed;top:6px;right:138px;z-index:2147483000;
      font:12px/1.4 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;
      -webkit-app-region:no-drag;user-select:none;display:inline-flex;align-items:center;gap:2px;
      height:28px;flex-shrink:0;vertical-align:middle;

      /* 优先复用 Antigravity 0 级宿主主题变量，无变量时回退深色默认值 */
      --ag-toolbar-fg:var(--secondary-foreground,#b8b8c0);
      --ag-toolbar-fg-hover:var(--foreground,#ececef);
      --ag-toolbar-bg:transparent;
      --ag-toolbar-bg-hover:var(--secondary,rgba(255,255,255,0.08));
      --ag-toolbar-bg-active:var(--secondary,rgba(255,255,255,0.12));
      --ag-toolbar-border-focus:var(--primary,rgba(128,128,128,0.45));
      --ag-divider:var(--border,rgba(255,255,255,0.08));

      /* 圆环与各指标默认主题色 */
      --ag-ring-track-default:rgba(255,255,255,0.20);
      --ag-ring-used-default:#e6e6eb;
      --ag-ring-warn:#f59e0b;
      --ag-ring-danger:#ef4444;

      --ag-context-text-default:#ececef;
      --ag-speed-default:#b8b8c0;
      --ag-cache-default:#b8b8c0;
      --ag-token-total-default:#b8b8c0;
      --ag-token-accent-default:#a78bfa;

      /* 0 级主题背景与一级/二级严格统一背景色 */
      --ag-bg-panel-default:var(--ag-host-bg,var(--background,#181818));
      --ag-unified-bg:var(--ag-custom-panel-bg,var(--ag-bg-panel-default));

      --ag-float-bg:var(--ag-unified-bg);
      --ag-float-border:rgba(255,255,255,0.12);
      --ag-float-shadow:0 12px 32px rgba(0,0,0,0.52),0 2px 8px rgba(0,0,0,0.32);

      --ag-bg-panel:var(--ag-unified-bg);
      --ag-border-panel:rgba(255,255,255,0.11);
      --ag-shadow-panel:0 16px 40px rgba(0,0,0,0.58),0 2px 10px rgba(0,0,0,0.32);
      --ag-text-primary:#ececef;
      --ag-text-secondary:#c8c8d0;
      --ag-text-muted:#8a8a94;
      --ag-border-subtle:rgba(255,255,255,0.08);

      /* 一级面板与二级内部菜单/卡片/抽屉背景严格一致 */
      --ag-bg-card:var(--ag-unified-bg);
      --ag-bg-card-hover:var(--ag-unified-bg);
      --ag-border-card:rgba(255,255,255,0.09);
      --ag-bg-subcard:var(--ag-unified-bg);
      --ag-border-subcard:rgba(255,255,255,0.08);
      --ag-bg-status:var(--ag-unified-bg);
      --ag-text-status:#c8c8d0;

      --ag-btn-bg:var(--ag-unified-bg);
      --ag-btn-hover:rgba(255,255,255,0.08);
      --ag-btn-border:rgba(255,255,255,0.12);
      --ag-btn-border-hover:rgba(255,255,255,0.22);
      --ag-btn-text:#d4d4d8;

      --ag-pill-muted-bg:var(--ag-unified-bg);
      --ag-pill-muted-border:rgba(255,255,255,0.12);
      --ag-pill-muted-text:#9a9aa2;

      --ag-track-bg:rgba(255,255,255,0.12);
      --ag-track-shadow:none;

      --ag-heat-bg:var(--ag-unified-bg);
      --ag-heat-lvl-0:#27272a;
      --ag-heat-lvl-1:#3f1e6b;
      --ag-heat-lvl-2:#652ab7;
      --ag-heat-lvl-3:#9053f8;
      --ag-heat-lvl-4:#c084fc;
      --ag-heat-outline:#ffffff;

      --ag-pop-bg:var(--ag-unified-bg);
      --ag-pop-border:var(--ag-float-border);
      --ag-pop-shadow:var(--ag-float-shadow);
      --ag-pop-text:var(--ag-text-primary);
      --ag-pop-muted:var(--ag-text-secondary);
      --ag-pop-sub:var(--ag-text-muted);

      --ag-scrollbar-thumb:rgba(255,255,255,0.16);
      --ag-scrollbar-hover:rgba(255,255,255,0.28);

      --ag-bg-input:rgba(255,255,255,0.06);
      --ag-select-option-bg:#222226;
      --ag-select-option-fg:#ececef;

      color-scheme:dark;
      color:var(--ag-text-primary);
    }

    /* 融入宿主原生布局容器时参与正常 Flexbox 空间分配 */
    :host([data-dock="flow"]){
      position:relative !important;top:auto !important;right:auto !important;left:auto !important;bottom:auto !important;z-index:20;
      margin-right:4px;
    }

    /* 窗口非活动状态适度降低顶栏对比度 */
    :host([data-window-active="false"]) .ag-unit{
      opacity:0.72;
    }
    :host([data-window-active="false"]) .ag-unit:hover,
    :host([data-window-active="false"]) .ag-unit:focus-visible{
      opacity:1;
    }

    /* 浅色模式规范（与 0 级浅色主题协调，且一级/二级背景严格统一） */
    :host([data-theme="light"]),
    :host([data-panel-tone="light"]){
      --ag-toolbar-fg:#52525b;
      --ag-toolbar-fg-hover:#18181b;
      --ag-toolbar-bg:transparent;
      --ag-toolbar-bg-hover:rgba(0,0,0,0.06);
      --ag-toolbar-bg-active:rgba(0,0,0,0.10);
      --ag-toolbar-border-focus:rgba(0,0,0,0.35);
      --ag-divider:rgba(0,0,0,0.08);

      --ag-ring-track-default:rgba(0,0,0,0.18);
      --ag-ring-used-default:#18181b;
      --ag-ring-warn:#d97706;
      --ag-ring-danger:#dc2626;

      --ag-context-text-default:#18181b;
      --ag-speed-default:#52525b;
      --ag-cache-default:#52525b;
      --ag-token-total-default:#52525b;
      --ag-token-accent-default:#7c3aed;

      --ag-bg-panel-default:var(--ag-host-bg,var(--background,#ffffff));
      --ag-unified-bg:var(--ag-custom-panel-bg,var(--ag-bg-panel-default));

      --ag-float-bg:var(--ag-unified-bg);
      --ag-float-border:rgba(0,0,0,0.12);
      --ag-float-shadow:0 8px 24px rgba(0,0,0,0.12),0 2px 6px rgba(0,0,0,0.06);

      --ag-bg-panel:var(--ag-unified-bg);
      --ag-border-panel:rgba(0,0,0,0.12);
      --ag-shadow-panel:0 14px 36px rgba(0,0,0,0.14),0 2px 8px rgba(0,0,0,0.06);
      --ag-text-primary:#18181b;
      --ag-text-secondary:#3f3f46;
      --ag-text-muted:#71717a;
      --ag-border-subtle:rgba(0,0,0,0.08);

      --ag-bg-card:var(--ag-unified-bg);
      --ag-bg-card-hover:var(--ag-unified-bg);
      --ag-border-card:rgba(0,0,0,0.10);
      --ag-bg-subcard:var(--ag-unified-bg);
      --ag-border-subcard:rgba(0,0,0,0.09);
      --ag-bg-status:var(--ag-unified-bg);
      --ag-text-status:#27272a;

      --ag-btn-bg:var(--ag-unified-bg);
      --ag-btn-hover:rgba(0,0,0,0.05);
      --ag-btn-border:rgba(0,0,0,0.12);
      --ag-btn-border-hover:rgba(0,0,0,0.22);
      --ag-btn-text:#18181b;

      --ag-pill-muted-bg:var(--ag-unified-bg);
      --ag-pill-muted-border:rgba(0,0,0,0.12);
      --ag-pill-muted-text:#52525b;

      --ag-track-bg:rgba(0,0,0,0.08);
      --ag-track-shadow:none;

      --ag-heat-bg:var(--ag-unified-bg);
      --ag-heat-lvl-0:#e4e4e7;
      --ag-heat-lvl-1:#e9d5ff;
      --ag-heat-lvl-2:#c084fc;
      --ag-heat-lvl-3:#9333ea;
      --ag-heat-lvl-4:#6b21a8;
      --ag-heat-outline:#18181b;

      --ag-scrollbar-thumb:rgba(0,0,0,0.16);
      --ag-scrollbar-hover:rgba(0,0,0,0.28);

      --ag-bg-input:rgba(0,0,0,0.04);
      --ag-select-option-bg:#ffffff;
      --ag-select-option-fg:#18181b;

      color-scheme:light;
      color:var(--ag-text-primary);
    }

    *{box-sizing:border-box}
    .sr-only{
      position:absolute!important;width:1px!important;height:1px!important;
      padding:0!important;margin:-1px!important;overflow:hidden!important;
      clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important;
    }
    ::-webkit-scrollbar{width:5px;height:5px}
    ::-webkit-scrollbar-track{background:transparent}
    ::-webkit-scrollbar-thumb{background:var(--ag-scrollbar-thumb);border-radius:3px}
    ::-webkit-scrollbar-thumb:hover{background:var(--ag-scrollbar-hover)}
    button{font:inherit;color:inherit;cursor:pointer;background:none;border:0;padding:0}
    button:focus-visible{outline:1.5px solid var(--ag-toolbar-border-focus);outline-offset:1px}

    /* Basic Unit: 原生工具栏级别精密小单元 */
    .ag-unit{
      display:inline-flex;align-items:center;justify-content:center;
      height:28px;padding:0 7px;border-radius:8px;border:1px solid transparent;
      background:var(--ag-toolbar-bg);color:var(--ag-toolbar-fg);
      white-space:nowrap;font-variant-numeric:tabular-nums;
      font-size:12px;font-weight:500;letter-spacing:-0.01em;gap:4px;
      transition:background-color .14s ease,color .14s ease,border-color .14s ease,opacity .14s ease,transform .1s cubic-bezier(0.16,1,0.3,1);
      flex-shrink:0;
    }
    .ag-unit:hover,.ag-unit:focus-visible,.ag-unit[aria-expanded="true"]{
      background:var(--ag-toolbar-bg-hover);
      color:var(--ag-toolbar-fg-hover);
    }
    .ag-unit:active{
      background:var(--ag-toolbar-bg-active);
      transform:scale(0.96);
    }

    /* 单元 1: 上下文小圆环按钮（按内容自适应，圆环+百分比共存） */
    #badge.ag-unit-ring{
      width:auto!important;
      min-width:28px;
      height:28px;
      padding:0 6px 0 4px;
      gap:3px;
      display:inline-flex;
      align-items:center;
      justify-content:center;
    }
    :host([data-layout="ring-only"]) #badge.ag-unit-ring{
      width:28px!important;
      min-width:28px!important;
      padding:0!important;
      gap:0!important;
    }
    .ring-svg{
      width:18px;height:18px;display:block;flex-shrink:0;overflow:visible;
    }
    .ring-track{
      stroke:var(--ag-custom-ring-track,var(--ag-ring-track-default));
    }
    .ring-fill{
      stroke:var(--ag-custom-ring-used,var(--ag-ring-used-default));
      transition:stroke-dasharray .22s ease,opacity .15s ease;
    }
    :host([data-occupancy="warn"]) .ring-fill{
      stroke:var(--ag-ring-warn);
    }
    :host([data-occupancy="danger"]) .ring-fill{
      stroke:var(--ag-ring-danger);
    }

    /* 顶部快捷操作图标按钮（仅图标，悬停显示说明） */
    .ag-unit-quick{
      width:26px;min-width:26px;height:26px;padding:0;border-radius:7px;
      color:var(--ag-toolbar-fg);
    }
    .ag-unit-quick[hidden]{
      display:none!important;
    }
    .ag-unit-quick:disabled{
      opacity:0.48;cursor:wait;transform:none;
    }
    .topbar-quick-icon{
      width:14px;height:14px;display:block;flex-shrink:0;
    }
    .ag-unit-upgrade{
      height:24px;padding:0 8px;border-radius:999px;gap:4px;
      color:#22c55e;background:rgba(34,197,94,0.13);border-color:rgba(34,197,94,0.34);
      font-size:11px;font-weight:600;
    }
    .ag-unit-upgrade[hidden]{
      display:none!important;
    }
    .ag-unit-upgrade:hover,
    .ag-unit-upgrade:focus-visible{
      color:#4ade80;background:rgba(34,197,94,0.22);border-color:rgba(34,197,94,0.52);
    }
    :host([data-theme="light"]) .ag-unit-upgrade,
    :host([data-panel-tone="light"]) .ag-unit-upgrade{
      color:#15803d;background:rgba(22,163,74,0.12);border-color:rgba(22,163,74,0.32);
    }
    :host([data-theme="light"]) .ag-unit-upgrade:hover,
    :host([data-panel-tone="light"]) .ag-unit-upgrade:hover{
      color:#166534;background:rgba(22,163,74,0.20);
    }
    .topbar-upgrade-icon{
      width:12px;height:12px;display:block;flex-shrink:0;
    }
    :host([data-layout="ring-only"]) .ag-unit-upgrade{
      width:24px;min-width:24px;padding:0;
    }
    :host([data-layout="ring-only"]) .topbar-upgrade-label{
      display:none!important;
    }
    :host([data-occupancy="warn"]) .ag-unit-quick{
      color:var(--ag-ring-warn);
      background:rgba(245,158,11,0.10);
      border-color:rgba(245,158,11,0.24);
    }
    :host([data-occupancy="warn"]) .ag-unit-quick:hover,
    :host([data-occupancy="warn"]) .ag-unit-quick:focus-visible{
      background:rgba(245,158,11,0.18);
    }
    :host([data-occupancy="danger"]) #btn-topbar-compact{
      color:var(--ag-ring-danger);
      background:rgba(239,68,68,0.12);
      border-color:rgba(239,68,68,0.28);
    }
    :host([data-occupancy="danger"]) #btn-topbar-compact:hover,
    :host([data-occupancy="danger"]) #btn-topbar-compact:focus-visible{
      background:rgba(239,68,68,0.20);
    }

    /* 单元 2: 输出速度 */
    #badge-speed{
      color:var(--ag-custom-speed,var(--ag-speed-default));
      min-width:54px;
      justify-content:flex-start;
    }
    #badge-speed:hover,#badge-speed:focus-visible,#badge-speed[aria-expanded="true"]{
      color:var(--ag-custom-speed,var(--ag-toolbar-fg-hover));
    }
    .speed-icon{
      width:13px;height:13px;display:inline-flex;align-items:center;justify-content:center;
      flex-shrink:0;opacity:0.88;font-size:11.5px;line-height:1;
    }
    #speed-amount{
      font-variant-numeric:tabular-nums;
      display:inline-block;
      min-width:32px;
      text-align:left;
      color:inherit;
    }

    /* 单元 2.5: 上下文缓存命中率 */
    #badge-cache{
      color:var(--ag-custom-cache,var(--ag-cache-default));
      justify-content:flex-start;
    }
    #badge-cache:hover,#badge-cache:focus-visible,#badge-cache[aria-expanded="true"]{
      color:var(--ag-custom-cache,var(--ag-toolbar-fg-hover));
    }
    .cache-icon{
      width:13px;height:13px;display:inline-flex;align-items:center;justify-content:center;
      flex-shrink:0;opacity:0.9;
    }
    #cache-amount{
      font-variant-numeric:tabular-nums;
      display:inline-block;
      text-align:left;
      color:inherit;
    }
    #badge-cache[data-cache-state="high"] .cache-icon{
      color:#22c55e;
    }
    :host([data-theme="light"]) #badge-cache[data-cache-state="high"] .cache-icon,
    :host([data-panel-tone="light"]) #badge-cache[data-cache-state="high"] .cache-icon{
      color:#16a34a;
    }
    #badge-cache[data-cache-state="warn"]{
      color:var(--ag-ring-warn);
      background:rgba(245,158,11,0.10);
      border-color:rgba(245,158,11,0.28);
    }
    #badge-cache[data-cache-state="warn"]:hover,
    #badge-cache[data-cache-state="warn"]:focus-visible,
    #badge-cache[data-cache-state="warn"][aria-expanded="true"]{
      color:var(--ag-ring-warn);
      background:rgba(245,158,11,0.18);
    }
    #badge-cache[data-cache-state="low"]{
      color:var(--ag-ring-danger);
      background:rgba(239,68,68,0.12);
      border-color:rgba(239,68,68,0.34);
    }
    #badge-cache[data-cache-state="low"]:hover,
    #badge-cache[data-cache-state="low"]:focus-visible,
    #badge-cache[data-cache-state="low"][aria-expanded="true"]{
      color:var(--ag-ring-danger);
      background:rgba(239,68,68,0.20);
    }

    /* 单元 3: 累计 Token 用量 */
    #badge-tokens{
      color:var(--ag-custom-token-total,var(--ag-token-total-default));
      min-width:68px;
      justify-content:flex-start;
    }
    #badge-tokens:hover,#badge-tokens:focus-visible,#badge-tokens[aria-expanded="true"]{
      color:var(--ag-custom-token-total,var(--ag-toolbar-fg-hover));
    }
    .token-fire-dot{
      width:13px;height:13px;display:inline-flex;align-items:center;justify-content:center;
      color:var(--ag-custom-token-accent,var(--ag-token-accent-default));
      flex-shrink:0;opacity:0.95;
    }
    .badge-pct-val{
      font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;
      color:var(--ag-custom-context-text,var(--ag-context-text-default));
      padding-left:2px;
    }
    :host([data-layout="ring-only"]) .badge-pct-val{
      display:none!important;
    }
    #token-amount{
      font-variant-numeric:tabular-nums;
      display:inline-block;
      min-width:38px;
      text-align:left;
      color:inherit;
    }

    /* 下拉选择框与选项在深浅主题下的高对比度保底 */
    select {
      background-color: var(--ag-bg-input, rgba(255,255,255,0.08)) !important;
      color: var(--ag-text-primary, #ececef) !important;
      border: 1px solid var(--ag-border-subcard, rgba(255,255,255,0.15)) !important;
      border-radius: 4px;
      outline: none;
      color-scheme: dark;
    }
    :host([data-theme="light"]) select,
    :host([data-panel-tone="light"]) select {
      background-color: var(--ag-bg-input, #f4f4f5) !important;
      color: var(--ag-text-primary, #18181b) !important;
      border-color: var(--ag-border-subcard, rgba(0,0,0,0.15)) !important;
      color-scheme: light;
    }
    select option {
      background-color: var(--ag-select-option-bg, #27272a) !important;
      color: var(--ag-select-option-fg, #f4f4f5) !important;
    }
    :host([data-theme="light"]) select option,
    :host([data-panel-tone="light"]) select option {
      background-color: #ffffff !important;
      color: #18181b !important;
    }

    /* 单元 4: 窄屏溢出菜单入口 */
    #badge-overflow{
      width:28px;height:28px;padding:0;display:none;
    }
    .overflow-icon{
      width:16px;height:16px;display:block;
    }

    /* 渐进式宽度收缩四阶段: wide -> compact -> minimal -> ring-only */
    :host([data-layout="compact"]){
      gap:1px;
    }
    :host([data-layout="compact"]) .ag-unit-quick{
      width:24px;min-width:24px;height:24px;
    }
    :host([data-layout="compact"]) #badge-speed,
    :host([data-layout="compact"]) #badge-cache,
    :host([data-layout="compact"]) #badge-tokens{
      padding:0 5px;font-size:11.5px;gap:3px;
    }
    :host([data-layout="minimal"]) #badge-speed,
    :host([data-layout="minimal"]) #badge-cache,
    :host([data-layout="minimal"]) #badge-tokens{
      display:none!important;
    }
    :host([data-layout="minimal"]) #badge-overflow{
      display:inline-flex!important;
    }
    :host([data-layout="ring-only"]) #badge-speed,
    :host([data-layout="ring-only"]) #badge-cache,
    :host([data-layout="ring-only"]) #badge-tokens,
    :host([data-layout="ring-only"]) #badge-overflow,
    :host([data-layout="ring-only"]) .ag-unit-quick{
      display:none!important;
    }

    /* Top-layer popover UA 样式归一化，确保定位与外观完全由面板/气泡自身样式控制 */
    [popover]{
      inset:auto;
      margin:0;
      color:inherit;
    }
    [popover]::backdrop{
      background:transparent;
      pointer-events:none;
    }
    @supports selector(:popover-open){
      .ag-panel[popover]:not(:popover-open),
      #overflow-menu[popover]:not(:popover-open),
      #color-picker-popover[popover]:not(:popover-open),
      #context-tooltip[popover]:not(:popover-open),
      #topbar-action-tooltip[popover]:not(:popover-open),
      .heat-popover[popover]:not(:popover-open){
        display:none!important;
      }
    }
    @starting-style{
      .ag-panel[popover]:popover-open{
        opacity:0;
        transform:translateY(-6px);
      }
      #context-tooltip[popover]:popover-open,
      #topbar-action-tooltip[popover]:popover-open{
        opacity:0;
        transform:translateY(2px);
      }
      .heat-popover[popover]:popover-open{
        opacity:0;
      }
    }

    /* 上下文悬停信息气泡（严格还原参考图三层结构） */
    #context-tooltip{
      position:fixed;top:0;left:0;z-index:2147483600;
      min-width:166px;max-width:268px;padding:9px 13px;overflow:visible;
      border-radius:10px;border:1px solid var(--ag-float-border);
      background:var(--ag-float-bg);color:var(--ag-text-primary);
      box-shadow:var(--ag-float-shadow);
      pointer-events:none;opacity:0;visibility:hidden;
      transform:translateY(2px);
      transition:opacity .12s ease,transform .12s ease,visibility .12s ease;
      font-variant-numeric:tabular-nums;
    }
    #context-tooltip[data-visible="true"]{
      opacity:1;visibility:visible;transform:translateY(0);
    }
    .ctx-tip-title{
      font-size:12px;line-height:1.35;font-weight:500;
      color:var(--ag-text-muted);margin-bottom:2px;
    }
    .ctx-tip-pct{
      font-size:13px;line-height:1.38;font-weight:600;
      color:var(--ag-custom-context-text,var(--ag-context-text-default));
    }
    :host([data-occupancy="warn"]) .ctx-tip-pct{
      color:var(--ag-ring-warn);
    }
    :host([data-occupancy="danger"]) .ctx-tip-pct{
      color:var(--ag-ring-danger);
    }
    .ctx-tip-detail{
      font-size:12.5px;line-height:1.38;font-weight:500;
      color:var(--ag-custom-context-text,var(--ag-text-secondary));
      margin-top:1px;
    }

    /* 顶部快捷操作悬停说明与点击反馈气泡 */
    #topbar-action-tooltip{
      position:fixed;top:0;left:0;z-index:2147483601;
      min-width:148px;max-width:264px;padding:7px 11px;overflow:visible;
      border-radius:9px;border:1px solid var(--ag-float-border);
      background:var(--ag-float-bg);color:var(--ag-text-primary);
      box-shadow:var(--ag-float-shadow);
      pointer-events:none;opacity:0;visibility:hidden;
      transform:translateY(2px);
      transition:opacity .12s ease,transform .12s ease,visibility .12s ease;
    }
    #topbar-action-tooltip[data-visible="true"]{
      opacity:1;visibility:visible;transform:translateY(0);
    }
    #topbar-action-tooltip[data-tone="success"] .topbar-tip-title{
      color:#22c55e;
    }
    #topbar-action-tooltip[data-tone="warn"] .topbar-tip-title{
      color:var(--ag-ring-warn);
    }
    #topbar-action-tooltip[data-tone="error"] .topbar-tip-title{
      color:#ef4444;
    }
    .topbar-tip-title{
      font-size:12px;line-height:1.35;font-weight:600;
      color:var(--ag-text-primary);
    }
    .topbar-tip-desc{
      font-size:11px;line-height:1.38;font-weight:400;
      color:var(--ag-text-muted);margin-top:2px;white-space:pre-line;
    }
    .topbar-tip-desc[hidden]{
      display:none!important;
    }

    .twp-header{display:flex;align-items:center;justify-content:space-between;gap:6px}
    .twp-scope-label{font-size:11px;font-weight:600;color:var(--ag-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}
    .twp-scope-toggle-btn{
      font-size:10px;font-weight:500;padding:2px 6px;border-radius:4px;
      background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);
      color:var(--ag-text-secondary);cursor:pointer;flex-shrink:0;white-space:nowrap;
      transition:background-color .12s ease,color .12s ease,border-color .12s ease;
    }
    .twp-scope-toggle-btn:hover{background:var(--ag-btn-hover);color:var(--ag-text-primary);border-color:var(--ag-btn-border-hover)}
    .twp-preset-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
    .twp-preset-btn{
      display:flex;align-items:center;justify-content:center;
      height:26px;padding:0 4px;border-radius:6px;
      background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);
      color:var(--ag-text-secondary);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;
      cursor:pointer;white-space:nowrap;transition:all .14s ease;
    }
    .twp-preset-btn:hover:not(:disabled){background:var(--ag-btn-hover);color:var(--ag-text-primary);border-color:var(--ag-btn-border-hover)}
    .twp-preset-btn.is-active{border-color:#2563eb;background:rgba(37,99,235,0.16);color:var(--ag-text-primary);box-shadow:inset 0 0 0 1px rgba(37,99,235,0.35)}
    .twp-preset-btn:disabled{opacity:0.45;cursor:not-allowed;border-style:dashed}
    .twp-status-note{font-size:10.5px;line-height:1.35;color:var(--ag-text-muted)}
    .twp-status-note.is-success{color:#22c55e}
    .twp-status-note.is-error{color:#ef4444}
    .twp-status-note[hidden]{display:none!important}
    .twp-more-btn{
      width:100%;text-align:left;padding:5px 7px;border-radius:5px;
      font-size:10.5px;font-weight:500;color:var(--ag-text-secondary);
      background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);
      cursor:pointer;transition:background-color .12s ease,color .12s ease;
    }
    .twp-more-btn:hover{background:var(--ag-btn-hover);color:var(--ag-text-primary)}

    /* 窄屏溢出菜单浮层 */
    #overflow-menu{
      position:fixed;top:36px;right:12px;z-index:2147483500;
      width:220px;max-height:calc(100vh - 52px);overflow-y:auto;padding:6px;border-radius:10px;
      border:1px solid var(--ag-float-border);
      background:var(--ag-float-bg);color:var(--ag-text-primary);
      box-shadow:var(--ag-float-shadow);
    }
    #overflow-menu[hidden]{display:none!important}
    .overflow-item{
      width:100%;display:flex;align-items:center;justify-content:space-between;
      padding:7px 9px;border-radius:7px;font-size:12px;color:var(--ag-text-secondary);
      text-align:left;transition:background-color .12s ease,color .12s ease;
    }
    .overflow-item:hover,.overflow-item:focus-visible{
      background:var(--ag-toolbar-bg-hover);color:var(--ag-text-primary);
    }
    .overflow-item-label{display:flex;align-items:center;gap:6px;font-weight:500}
    .overflow-item-val{font-weight:600;font-variant-numeric:tabular-nums;color:var(--ag-text-primary)}
    .overflow-item-val.is-warn{color:var(--ag-ring-warn)}
    .overflow-item-val.is-low{color:var(--ag-ring-danger)}

    /* 会话面板：上下文缓存命中率速览卡片 */
    .cache-summary-card{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:11px 12px;margin:8px 0 10px}
    .cache-summary-title{color:var(--ag-custom-cache,var(--ag-text-primary))}
    .cache-stat-primary{color:var(--ag-custom-cache,var(--ag-text-primary))}
    #cache-summary[data-cache-state="warn"] .cache-stat-primary{color:var(--ag-ring-warn)}
    #cache-summary[data-cache-state="low"] .cache-stat-primary{color:var(--ag-ring-danger)}

    /* 详情二级抽屉折叠交互 */
    .tech-drawer{margin-top:10px;border-top:1px solid var(--ag-border-subtle);padding-top:9px}
    .drawer-trigger{
      width:100%;display:flex;justify-content:space-between;align-items:center;
      background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);
      border-radius:7px;padding:7px 11px;color:var(--ag-text-secondary);font-size:11.5px;font-weight:500;
      cursor:pointer;transition:background-color .15s ease,border-color .15s ease,color .15s ease;
    }
    .drawer-trigger:hover{background:var(--ag-bg-card-hover);color:var(--ag-text-primary);border-color:var(--ag-border-card)}
    .drawer-trigger-left{display:flex;align-items:center;gap:6px}
    .drawer-arrow{font-size:11px;color:var(--ag-text-muted);font-weight:600}
    .drawer-body{margin-top:9px}

    /* 自定义颜色设置网格与自定义颜色选取器面板 */
    .color-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:6px}
    .color-item{
      display:flex;align-items:center;justify-content:space-between;gap:6px;
      padding:6px 8px;border-radius:6px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);
    }
    .color-item-lbl{font-size:11px;color:var(--ag-text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .color-item-ctrls{display:flex;align-items:center;gap:4px;flex-shrink:0}
    .color-picker{display:none!important}
    .color-swatch-btn{
      width:20px;height:20px;padding:0;border:1px solid var(--ag-border-card);
      border-radius:4px;background:var(--swatch-color,#7748cf);cursor:pointer;
      display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;
      box-shadow:inset 0 0 0 1px rgba(0,0,0,0.18);transition:transform .12s ease,border-color .12s ease;
    }
    .color-swatch-btn:hover{transform:scale(1.08);border-color:var(--ag-text-primary)}
    .color-reset-btn{
      font-size:10.5px;padding:2px 6px;border-radius:4px;
      border:1px solid var(--ag-btn-border);background:var(--ag-btn-bg);color:var(--ag-text-muted);
    }
    .color-reset-btn:hover{color:var(--ag-text-primary);background:var(--ag-btn-hover)}
    .color-reset-btn[data-mode="auto"]{opacity:0.55}

    /* 自定义颜色选取器悬浮面板（参考样式：吸管 + 预设圆点 + SV主色区 + 色相条 + HEX/RGB/HSL三行） */
    #color-picker-popover{
      position:fixed;z-index:2147483640;width:304px;max-height:calc(100vh - 48px);overflow-y:auto;
      background:var(--ag-bg-panel);color:var(--ag-text-primary);
      border:1px solid var(--ag-border-panel);border-radius:10px;
      box-shadow:var(--ag-shadow-panel);padding:12px;
      user-select:none;
      opacity:1;transform:translateY(0);
      transition:opacity 170ms cubic-bezier(0.16, 1, 0.3, 1), transform 170ms cubic-bezier(0.16, 1, 0.3, 1);
      pointer-events:auto;
    }
    #color-picker-popover[hidden]{display:none!important}
    #color-picker-popover.is-opening{
      opacity:0;transform:translateY(-3px);
    }
    #color-picker-popover.is-closing{
      opacity:0;transform:translateY(-3px);
      transition:opacity 125ms cubic-bezier(0.4, 0, 1, 1), transform 125ms cubic-bezier(0.4, 0, 1, 1);
      pointer-events:none!important;
    }
    .cp-advanced-formats{
      margin-top:6px;border-top:1px solid var(--ag-border-subtle);padding-top:6px;
    }
    .cp-fmt-summary{
      font-size:11px;color:var(--ag-text-muted);cursor:pointer;outline:none;user-select:none;
    }
    .cp-fmt-summary:hover{color:var(--ag-text-primary)}
    .source-switch-bar,.view-switch-bar{
      display:inline-flex;align-items:center;background:var(--ag-bg-subcard);
      border:1px solid var(--ag-border-subcard);border-radius:6px;padding:2px;gap:2px;
    }
    .switch-pill-btn{
      border:0;background:transparent;color:var(--ag-text-muted);font-size:11px;font-weight:500;
      padding:2px 8px;border-radius:4px;cursor:pointer;transition:background-color .12s,color .12s;
    }
    .switch-pill-btn:hover{color:var(--ag-text-primary)}
    .switch-pill-btn.active{
      background:var(--ag-unified-bg);color:var(--ag-text-primary);font-weight:600;
      box-shadow:0 1px 3px rgba(0,0,0,0.18);
    }
    .plan-summary-bar{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;
      padding:7px 11px;margin-bottom:10px;font-size:11.5px;
    }
    .plan-summary-badge{
      display:inline-flex;align-items:center;gap:6px;font-weight:600;
      color:var(--ag-custom-token-accent,var(--ag-token-accent-default));
    }
    .plan-detail-dl{
      display:grid;
      grid-template-columns:115px minmax(0,1fr);
      gap:6px 12px;
      margin:0;
      align-items:baseline;
    }
    .plan-detail-dl dt{
      color:var(--ag-text-muted);
      font-size:11px;
      white-space:nowrap;
      text-align:left;
    }
    .plan-detail-dl dd{
      margin:0;
      text-align:left;
      max-width:none;
      min-width:0;
      color:var(--ag-text-primary);
      font-size:11.5px;
      line-height:1.45;
      overflow-wrap:break-word;
    }
    @media (max-width: 600px) {
      .plan-detail-dl{
        grid-template-columns:1fr;
        gap:3px 0;
      }
      .plan-detail-dl dt{
        font-weight:600;
        margin-top:3px;
      }
    }
        /* 所有详情与收起面板的丝滑物理展开动画 (匹配一级菜单质感) */
    @keyframes agSmoothExpand{
      0%{
        opacity:0;
        transform:translateY(-6px) scale(0.985);
      }
      100%{
        opacity:1;
        transform:translateY(0) scale(1);
      }
    }
    .collapsible-pane[style*="display: block"],
    .collapsible-pane:not([style*="display: none"]),
    #plan-detail-card:not([style*="display: none"]),
    .drawer-body:not([style*="display: none"]){
      animation: agSmoothExpand 0.2s cubic-bezier(0.16,1,0.3,1) forwards;
      transform-origin: top center;
    }

    /* Antigravity 原生定制下拉组件样式与动效 */
    .ag-dropdown-wrapper{
      position:relative;width:100%;box-sizing:border-box;
    }
    .ag-dropdown-trigger{
      width:100%;box-sizing:border-box;
      display:flex;align-items:center;justify-content:space-between;gap:6px;
      padding:5px 8px;font-size:11px;
      color:var(--ag-text-primary);
      background:var(--ag-bg-input);
      border:1px solid var(--ag-border-subcard);
      border-radius:5px;
      cursor:pointer;user-select:none;
      transition:background .15s cubic-bezier(0.16,1,0.3,1),border-color .15s cubic-bezier(0.16,1,0.3,1),box-shadow .15s cubic-bezier(0.16,1,0.3,1);
    }
    .ag-dropdown-trigger:hover{
      background:rgba(255,255,255,0.08);
      border-color:rgba(255,255,255,0.22);
    }
    :host([data-theme="light"]) .ag-dropdown-trigger:hover{
      background:rgba(0,0,0,0.05);
      border-color:rgba(0,0,0,0.22);
    }
    .ag-dropdown-wrapper.is-open .ag-dropdown-trigger{
      border-color:var(--ag-token-accent-default,#a78bfa);
      box-shadow:0 0 0 2px rgba(167,139,250,0.25);
      background:var(--ag-bg-subcard);
    }
    .ag-dropdown-arrow{
      width:10px;height:10px;display:flex;align-items:center;justify-content:center;
      flex-shrink:0;opacity:0.65;
      transition:transform 0.2s cubic-bezier(0.16,1,0.3,1),opacity 0.2s ease;
    }
    .ag-dropdown-wrapper.is-open .ag-dropdown-arrow{
      transform:rotate(180deg);opacity:1;
    }
    .plan-detail-card, .plan-detail-dl{
      overflow:visible !important;
    }
    .ag-dropdown-wrapper.is-open{
      z-index:2147483647 !important;
    }
    .ag-dropdown-menu{
      position:absolute;top:calc(100% + 4px);left:0;right:0;
      max-height:240px;overflow-y:auto;
      background:var(--ag-unified-bg,#1e1e24);
      border:1px solid var(--ag-float-border,rgba(255,255,255,0.14));
      border-radius:7px;
      box-shadow:0 16px 40px rgba(0,0,0,0.65),0 4px 12px rgba(0,0,0,0.4);
      backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);
      padding:4px;z-index:2147483647 !important;
      opacity:0;transform:translateY(-6px) scale(0.97);
      transform-origin:top center;pointer-events:none;
      transition:opacity 0.16s cubic-bezier(0.16,1,0.3,1),transform 0.16s cubic-bezier(0.16,1,0.3,1);
    }
    .ag-dropdown-search-wrap{
      position:sticky;top:-4px;margin:-4px -4px 4px -4px;padding:6px;
      background:var(--ag-unified-bg,#1e1e24);
      border-bottom:1px solid var(--ag-border-subcard);
      z-index:10;
    }
    .ag-dropdown-search-input{
      width:100%;box-sizing:border-box;
      background:var(--ag-bg-input);
      border:1px solid var(--ag-border-subcard);
      border-radius:4px;padding:4px 7px;font-size:11px;
      color:var(--ag-text-primary);outline:none;
    }
    .ag-dropdown-search-input:focus{
      border-color:var(--ag-token-accent-default,#a78bfa);
    }
    .ag-dropdown-wrapper.is-open .ag-dropdown-menu{
      opacity:1;transform:translateY(0) scale(1);pointer-events:auto;
    }
    .ag-dropdown-item{
      display:flex;align-items:center;justify-content:space-between;gap:6px;
      padding:5.5px 8px;border-radius:4px;
      font-size:11px;color:var(--ag-text-secondary);
      cursor:pointer;user-select:none;
      transition:background 0.12s ease,color 0.12s ease;
    }
    .ag-dropdown-item:hover{
      background:rgba(255,255,255,0.08);color:var(--ag-text-primary);
    }
    :host([data-theme="light"]) .ag-dropdown-item:hover{
      background:rgba(0,0,0,0.05);color:var(--ag-text-primary);
    }
    .ag-dropdown-item.is-selected{
      color:var(--ag-token-accent-default,#a78bfa);
      font-weight:600;background:rgba(167,139,250,0.12);
    }
    .ag-dropdown-item-check{
      font-size:10px;opacity:0;color:var(--ag-token-accent-default,#a78bfa);
    }
    .ag-dropdown-item.is-selected .ag-dropdown-item-check{
      opacity:1;
    }
    .ag-dropdown-item.is-keyboard-focus{
      background:rgba(255,255,255,0.12);outline:1px solid rgba(167,139,250,0.4);
    }
    :host([data-theme="light"]) .ag-dropdown-item.is-keyboard-focus{
      background:rgba(0,0,0,0.08);outline:1px solid rgba(124,58,237,0.4);
    }
    .ag-dropdown-wrapper.open-up .ag-dropdown-menu{
      top:auto;bottom:calc(100% + 4px);
      transform-origin:bottom center;
      transform:translateY(6px) scale(0.97);
    }
    .ag-dropdown-wrapper.is-open.open-up .ag-dropdown-menu{
      transform:translateY(0) scale(1);
    }
    .ag-dropdown-item-sub{
      font-size:9.5px;color:var(--ag-text-muted);margin-left:auto;padding-left:8px;
    }
    .ag-dropdown-item:hover .ag-dropdown-item-sub{
      color:var(--ag-text-secondary);
    }
    .ag-dropdown-menu::-webkit-scrollbar{width:4px}
    .ag-dropdown-menu::-webkit-scrollbar-thumb{background:var(--ag-scrollbar-thumb,rgba(255,255,255,0.2));border-radius:4px}

    .plan-detail-card{
      background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:8px;padding:10px 12px;margin-bottom:10px;font-size:11.5px;
    }
    .collapsible-pane{
      transition:opacity 0.18s ease;
    }
    .cp-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:9px}
    .cp-title{font-size:12.5px;font-weight:600;color:var(--ag-text-primary);display:flex;align-items:center;gap:6px}
    .cp-target-lbl{font-size:11px;font-weight:400;color:var(--ag-text-muted)}
    .cp-toolbar{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:9px}
    .cp-eyedropper-btn{
      display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border-radius:6px;
      border:1px solid var(--ag-btn-border);background:var(--ag-btn-bg);color:var(--ag-text-primary);
      font-size:11.5px;font-weight:500;cursor:pointer;flex-shrink:0;
    }
    .cp-eyedropper-btn:hover{background:var(--ag-btn-hover);border-color:var(--ag-btn-border-hover)}
    .cp-presets{display:flex;align-items:center;gap:5px}
    .cp-preset-dot{
      width:16px;height:16px;border-radius:50%;border:1.5px solid rgba(255,255,255,0.22);
      cursor:pointer;padding:0;transition:transform .12s ease;
    }
    :host([data-theme="light"]) .cp-preset-dot{border-color:rgba(0,0,0,0.18)}
    .cp-preset-dot:hover{transform:scale(1.16)}
    .cp-stage{display:grid;grid-template-columns:16px 1fr;gap:8px;margin-bottom:8px}
    .cp-side-preview{border-radius:6px;border:1px solid var(--ag-border-card);background:#652ab7}
    .cp-sv-area{
      position:relative;height:132px;border-radius:7px;overflow:hidden;cursor:crosshair;
      border:1px solid var(--ag-border-card);
      background-color:#ff0000;
      background-image:linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,transparent);
    }
    .cp-sv-thumb{
      position:absolute;width:12px;height:12px;border-radius:50%;
      border:2px solid #fff;box-shadow:0 0 3px rgba(0,0,0,0.75);
      transform:translate(-50%,-50%);pointer-events:none;left:50%;top:50%;
    }
    .cp-hue-wrap{
      position:relative;height:12px;border-radius:6px;margin-bottom:10px;cursor:ew-resize;
      border:1px solid var(--ag-border-card);
      background:linear-gradient(to right,#ff0000 0%,#ffff00 17%,#00ff00 33%,#00ffff 50%,#0000ff 67%,#ff00ff 83%,#ff0000 100%);
    }
    .cp-hue-thumb{
      position:absolute;top:50%;width:12px;height:12px;border-radius:50%;
      background:#fff;border:2px solid rgba(0,0,0,0.45);box-shadow:0 1px 3px rgba(0,0,0,0.5);
      transform:translate(-50%,-50%);pointer-events:none;left:0%;
    }
    .cp-rows{display:flex;flex-direction:column;gap:6px}
    .cp-row{
      display:grid;grid-template-columns:36px 1fr 24px;align-items:center;gap:6px;
      background:var(--ag-bg-subcard);border:1px solid var(--ag-border-card);
      border-radius:6px;padding:4px 7px;
    }
    .cp-fmt-lbl{font-size:11px;font-weight:600;color:var(--ag-text-muted)}
    .cp-fmt-input{
      width:100%;border:0;background:transparent;color:var(--ag-text-primary);
      font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;
      outline:none;padding:1px 2px;
    }
    .cp-copy-btn{
      border:0;background:transparent;color:var(--ag-text-muted);cursor:pointer;
      font-size:11.5px;padding:2px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;
    }
    .cp-copy-btn:hover{color:var(--ag-text-primary);background:var(--ag-toolbar-bg-hover)}
    .cp-footer{display:flex;justify-content:space-between;align-items:center;margin-top:8px;padding-top:7px;border-top:1px solid var(--ag-border-subtle)}

    /* 弹出面板：上下文 (#panel) 与 Token 用量一览 (#panel-tokens) 独立面板 */
    .ag-panel{
      box-sizing:border-box;
      position:fixed;top:38px;left:auto;right:16px;z-index:2147483500;
      max-width:calc(100vw - 24px);max-height:calc(100vh - 52px);
      overflow:auto;border:1px solid var(--ag-border-panel);border-radius:10px;
      background:var(--ag-bg-panel);color:var(--ag-text-primary);box-shadow:var(--ag-shadow-panel);padding:14px;
      opacity:1;transform:translateY(0);visibility:visible;pointer-events:auto;
      transform-origin:top right;
      transition:opacity .16s cubic-bezier(0.16,1,0.3,1),transform .16s cubic-bezier(0.16,1,0.3,1),visibility .16s ease;
      contain:layout paint;
    }
    #panel{width:472px;max-width:calc(100vw - 24px)}
    #panel-tokens{width:730px;transition:width .22s cubic-bezier(0.16,1,0.3,1),left .22s cubic-bezier(0.16,1,0.3,1),max-width .22s cubic-bezier(0.16,1,0.3,1),opacity .16s cubic-bezier(0.16,1,0.3,1),transform .16s cubic-bezier(0.16,1,0.3,1)}
    .ag-panel[hidden]{display:block!important;opacity:0;transform:translateY(-6px);visibility:hidden;pointer-events:none}

    /* 视图内平滑交叉淡入淡出（避免直接 display 硬切导致内容跳闪） */
    @keyframes agFadeIn{
      from{opacity:0;transform:translateY(4px)}
      to{opacity:1;transform:translateY(0)}
    }
    .view-pane-fade{transition:opacity .15s ease,transform .15s ease;opacity:1;transform:translateY(0)}
    .view-pane-fade.pane-hidden{opacity:0;transform:translateY(3px);display:none!important}

    /* 顶栏控制条（sticky 固定，防止表单或详情展开时滚出视口） */
    .panel-header-bar{
      position:sticky;top:-14px;background:var(--ag-bg-panel);z-index:20;
      margin-top:-14px;padding-top:14px;
      display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:nowrap;
      border-bottom:1px solid var(--ag-border-subtle);padding-bottom:9px;margin-bottom:9px
    }
    .panel-title{display:flex;align-items:center;gap:5px;min-width:0;flex:1 1 auto;overflow:hidden}
    .panel-title-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .panel-title-tokens{color:var(--ag-custom-token-accent,var(--ag-token-accent-default))}
    .panel-header-actions{display:flex;align-items:center;gap:2px;flex-wrap:nowrap;flex-shrink:0}
    .ctx-header-actions{justify-content:flex-end}

    .panel-icon-btn{
      background:none;border:0;color:var(--ag-text-muted);font-size:12px;line-height:1;
      padding:4px 7px;border-radius:6px;cursor:pointer;transition:background-color .14s ease,color .14s ease;
      display:inline-flex;align-items:center;justify-content:center;gap:3px;
    }
    .panel-icon-btn:hover{color:var(--ag-text-primary);background:var(--ag-toolbar-bg-hover)}
    #close,#close-tokens{font-size:16px;padding:2px 7px}

    h3{margin:0;font-size:13px;font-weight:600;color:var(--ag-text-primary)}
    h4{margin:12px 0 5px;font-size:11.5px;font-weight:600;color:var(--ag-text-secondary)}
    p{margin:5px 0;color:var(--ag-text-muted)}
    .drawer-body dl{display:grid;grid-template-columns:1fr auto;gap:5px;margin:0}
    .drawer-body dt{color:var(--ag-text-muted)}
    .drawer-body dd{margin:0;text-align:right;color:var(--ag-text-primary);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;max-width:270px}

    #key-summary{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:11px 12px;margin:6px 0 10px}
    .key-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:7px}
    .key-title{font-size:12px;font-weight:600;color:var(--ag-text-primary);display:flex;align-items:center;gap:5px}
    .key-pill{font-size:11px;font-weight:600;padding:1px 8px;border-radius:10px;border:1px solid transparent}
    .pill-good, .pill-ok{color:#52c41a;background:rgba(82,196,26,0.12);border-color:rgba(82,196,26,0.28)}
    :host([data-theme="light"]) .pill-good, :host([data-theme="light"]) .pill-ok{color:#389e0d;background:#f6ffed;border-color:#b7eb8f}
    .pill-info{color:#1890ff;background:rgba(24,144,255,0.12);border-color:rgba(24,144,255,0.28)}
    :host([data-theme="light"]) .pill-info{color:#096dd9;background:#e6f7ff;border-color:#91d5ff}
    .pill-warn{color:#faad14;background:rgba(250,173,20,0.12);border-color:rgba(250,173,20,0.28)}
    :host([data-theme="light"]) .pill-warn{color:#d46b08;background:#fff7e6;border-color:#ffd591}
    .pill-danger{color:#ff4d4f;background:rgba(255,77,79,0.14);border-color:rgba(255,77,79,0.32)}
    :host([data-theme="light"]) .pill-danger{color:#cf1322;background:#fff1f0;border-color:#ffa39e}
    .pill-muted{color:var(--ag-pill-muted-text);background:var(--ag-pill-muted-bg);border-color:var(--ag-pill-muted-border)}

    .key-bar-track{width:100%;height:6px;background:var(--ag-custom-ring-track,var(--ag-track-bg));border-radius:3px;overflow:hidden;margin-bottom:9px}
    .key-bar-fill{height:100%;width:0%;border-radius:3px;background:var(--ag-custom-ring-used,var(--bar-color,#69c0ff));transition:width .24s ease,background-color .2s ease}
    :host([data-occupancy="warn"]) .key-bar-fill{background:var(--ag-ring-warn)}
    :host([data-occupancy="danger"]) .key-bar-fill{background:var(--ag-ring-danger)}
    .key-stats{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;text-align:center;margin-bottom:7px}
    .key-stat{background:var(--ag-bg-subcard);padding:6px 4px;border-radius:6px;border:1px solid var(--ag-border-subcard)}
    .key-stat-label{font-size:10px;color:var(--ag-text-muted);margin-bottom:2px}
    .key-stat-val{font-size:12px;font-weight:600;color:var(--ag-text-primary);font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #key-used{color:var(--ag-custom-context-text,var(--ag-text-primary))}
    .key-takeaway{font-size:11px;color:var(--ag-text-secondary);padding-top:6px;border-top:1px solid var(--ag-border-subcard);line-height:1.4}

    .version-sync-banner{
      background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);
      color:var(--ag-text-primary);border-radius:7px;padding:7px 10px;
      margin-bottom:8px;font-size:11px;line-height:1.4;
    }
    .version-sync-banner[hidden]{display:none!important}
    .version-sync-banner-text code{
      font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
      font-size:10px;padding:1px 4px;border-radius:4px;
      background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);
    }
    .ssh-remote-banner{
      background:rgba(59,130,246,0.11);border:1px solid rgba(59,130,246,0.34);
      color:var(--ag-text-primary);border-radius:7px;padding:7px 10px;
      margin-bottom:8px;font-size:11px;line-height:1.45;
    }
    .ssh-remote-banner[hidden]{display:none!important}

    #status{padding:7px 10px;border:0;border-left:2.5px solid var(--tone,#666);border-radius:4px;background:var(--ag-bg-status);color:var(--ag-text-status);font-weight:500;font-size:11.5px}
    #model{overflow-wrap:anywhere;font-size:11.5px;color:var(--ag-text-muted)}
    #note,#coverage,#updated{font-size:11px;color:var(--ag-text-muted)}
    #refresh{border:1px solid var(--ag-btn-border);border-radius:6px;background:var(--ag-btn-bg);color:var(--ag-btn-text);padding:4px 10px;margin-top:8px;transition:background-color .14s ease,border-color .14s ease}
    #refresh:hover:not(:disabled){background:var(--ag-btn-hover);border-color:var(--ag-btn-border-hover)}

    #files{max-height:220px;overflow:auto}
    .file{padding:7px 0;border-top:1px solid var(--ag-border-subtle)}
    .file-name{overflow-wrap:anywhere;color:var(--ag-text-primary)}
    .file-detail{color:var(--ag-text-muted);font-size:11px}
    .file-unknown{color:#e6b865;font-size:11px}
    :host([data-theme="light"]) .file-unknown{color:#b45309}
    #v{color:var(--ag-text-muted);font-size:10px;font-weight:400;margin-left:2px;flex-shrink:0}

    /* 全局 Token 用量一览 */
    #view-tokens{display:flex;flex-direction:column;gap:10px}
    .token-stat-cards{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
    .t-card{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:3px;transition:background-color .14s ease}
    .t-card:hover{background:var(--ag-bg-card-hover)}
    .t-card-lbl{font-size:11px;color:var(--ag-text-muted);display:flex;justify-content:space-between}
    .t-card-val{font-size:16.5px;font-weight:700;color:var(--ag-text-primary);letter-spacing:-0.3px;font-variant-numeric:tabular-nums}
    #t-total-val{color:var(--ag-custom-token-total,var(--ag-text-primary))}
    #t-today-val{color:var(--ag-custom-token-accent,var(--ag-text-primary))}
    .t-card-sub{font-size:10px;color:var(--ag-text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

    .heatmap-section{background:var(--ag-heat-bg);border:1px solid var(--ag-border-card);border-radius:10px;padding:12px}
    .heat-header{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}
    .heat-header-left{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .heat-title{font-size:13px;font-weight:600;color:var(--ag-text-primary)}
    .first-use-badge{
      font-size:11px;font-weight:500;color:var(--ag-text-secondary);
      background:var(--ag-bg-subcard);border:1px solid var(--ag-border-card);
      border-radius:6px;padding:2px 8px;font-variant-numeric:tabular-nums;
    }
    .heat-win-nav{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--ag-text-muted);font-variant-numeric:tabular-nums}
    .heat-nav-btn{
      border:1px solid var(--ag-btn-border);background:var(--ag-btn-bg);color:var(--ag-text-secondary);
      border-radius:4px;padding:1px 6px;font-size:11px;line-height:1.25;cursor:pointer;
    }
    .heat-nav-btn:hover:not(:disabled){background:var(--ag-btn-hover);color:var(--ag-text-primary)}
    .heat-nav-btn:disabled{opacity:0.35;cursor:default}
    .heat-tabs{
      position:relative;display:inline-flex;align-items:center;
      background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);
      border-radius:9999px;padding:2px;gap:2px;user-select:none;
    }
    .heat-tab-thumb{
      position:absolute;top:2px;bottom:2px;left:0;width:0;
      border-radius:9999px;
      background:var(--ag-tab-thumb-bg, var(--ag-custom-token-accent, var(--ag-token-accent-default, #a78bfa)));
      opacity:0.25;pointer-events:none;
      transition:transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1), width 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
      will-change:transform, width;
    }
    @media (prefers-reduced-motion: reduce){
      .heat-tab-thumb{transition:none!important}
    }
    .heat-tab-btn{
      position:relative;z-index:1;border:0;background:transparent;
      color:var(--ag-text-muted);font-size:11px;font-weight:500;
      padding:3px 10px;border-radius:9999px;cursor:pointer;
      transition:color .14s ease;outline:none;white-space:nowrap;
    }
    .heat-tab-btn:hover{color:var(--ag-text-primary)}
    .heat-tab-btn.active{color:var(--ag-text-primary);font-weight:600}
    .heat-tab-btn:focus-visible{box-shadow:0 0 0 1.5px var(--ag-token-accent-default,#a78bfa)}

    .heat-scroll-box{overflow-x:auto;overflow-y:hidden;padding:6px 6px 4px 6px}
    .heat-grid-cols{display:flex;gap:3px}
    .heat-week-col{display:flex;flex-direction:column;gap:3px}
    .heat-cell{width:10px;height:10px;border-radius:2px;background:var(--ag-heat-lvl-0);cursor:pointer;transition:transform .12s ease}
    .heat-cell:hover{transform:scale(1.3);z-index:5;outline:1.5px solid var(--ag-heat-outline)}
    .heat-cell.is-future{opacity:0.36}
    .heat-cell.is-today{outline:1.5px solid var(--ag-custom-token-accent,var(--ag-token-accent-default));outline-offset:0.5px}
    .lvl-0{background:var(--ag-heat-lvl-0)}
    .lvl-1{background:var(--ag-heat-lvl-1)}
    .lvl-2{background:var(--ag-heat-lvl-2)}
    .lvl-3{background:var(--ag-heat-lvl-3)}
    .lvl-4{background:var(--ag-heat-lvl-4)}

    .heat-months{position:relative;height:18px;margin-top:4px;font-size:11px;color:var(--ag-text-muted);overflow:hidden}
    .heat-month-item{position:absolute;white-space:nowrap}

    #h-weekly-box{display:none;height:105px;align-items:flex-end;gap:3px;border-bottom:1px solid var(--ag-border-subtle);padding-bottom:3px}
    .w-bar-col{flex:1;height:100%;display:flex;align-items:flex-end;cursor:pointer}
    .w-bar-fill{width:100%;border-radius:2px 2px 0 0;background:var(--ag-heat-lvl-0);min-height:3px;transition:height .22s ease,background-color .14s ease}
    .w-bar-col:hover .w-bar-fill{background:var(--ag-custom-token-accent,var(--ag-heat-lvl-4))!important}

    #h-monthly-box{display:none;height:105px;width:100%;box-sizing:border-box;align-items:center;justify-content:center}
    .heat-month-grid{display:grid;width:100%;height:100%;align-content:center;justify-content:center}
    .heat-month-cell{display:flex;align-items:center;justify-content:center;border-radius:3px;cursor:pointer;transition:transform .12s ease}
    .heat-month-cell:hover{transform:scale(1.18);z-index:5;outline:1.5px solid var(--ag-heat-outline,#fff)}
    .heat-month-cell-num{font-size:9.5px;font-weight:600;color:rgba(255,255,255,0.9);text-shadow:0 1px 2px rgba(0,0,0,0.65);pointer-events:none}
    :host([data-theme="light"]) .heat-month-cell-num{color:#18181b;text-shadow:none}

    #h-yearly-box{display:none;height:105px;width:100%;box-sizing:border-box;align-items:center;justify-content:center}
    .heat-yearly-svg{width:100%;height:105px;display:block;overflow:visible}
    @keyframes bubblePopIn{0%{transform:scale(0.6);opacity:0}100%{transform:scale(1);opacity:1}}
    .heat-yearly-bubble-group{transform-origin:center center;animation:bubblePopIn 0.22s cubic-bezier(0.16,1,0.3,1) both;cursor:pointer}
    /* 上下文加长面板样式 */
    .unlock-panel-content{padding:4px 0 2px;display:flex;flex-direction:column;gap:8px}
    .unlock-status-row{display:flex;justify-content:space-between;align-items:flex-start;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:8px 10px}
    .unlock-label{font-size:11px;font-weight:600;color:var(--ag-text-primary);margin-bottom:2px}
    .unlock-desc{font-size:11px;color:var(--ag-text-secondary);line-height:1.4}
    .unlock-notice{background:rgba(234,179,8,0.08);border:1px solid rgba(234,179,8,0.22);border-radius:6px;padding:7px 9px}
    .unlock-notice-title{font-size:10.5px;font-weight:600;color:#eab308;margin-bottom:3px}
    .unlock-notice-list{margin:0;padding-left:14px;font-size:10px;color:var(--ag-text-secondary);line-height:1.4}
    .unlock-notice-list li{margin-bottom:2px}
    .unlock-notice-list strong{color:var(--ag-text-primary)}
    .unlock-actions-row{display:flex;gap:8px;align-items:center;margin-top:2px}
    .unlock-btn{display:inline-flex;align-items:center;justify-content:center;padding:5px 12px;border-radius:5px;font-size:11px;font-weight:500;cursor:pointer;transition:all .15s ease}
    .unlock-btn:disabled{opacity:0.5;cursor:not-allowed}
    .unlock-btn-primary{background:#2563eb;color:#fff;border:1px solid #1d4ed8}
    .unlock-btn-primary:hover:not(:disabled){background:#1d4ed8}
    .unlock-btn-secondary{background:var(--ag-bg-subcard);color:var(--ag-text-primary);border:1px solid var(--ag-border-subcard)}
    .unlock-btn-secondary:hover:not(:disabled){background:var(--ag-bg-card-hover)}
    .unlock-result-box{border-radius:6px;padding:7px 9px;font-size:11px;line-height:1.4}
    .unlock-result-box.result-success{background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.3);color:#22c55e}
    .unlock-result-box.result-error{background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.3);color:#ef4444}
    .unlock-meta-dl{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;font-size:10.5px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:7px 10px;margin:2px 0}
    .unlock-meta-dl dt{color:var(--ag-text-muted);font-weight:500}
    .unlock-meta-dl dd{margin:0;color:var(--ag-text-secondary);word-break:break-all;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}
    .unlock-credit-bar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;font-size:10.5px;color:var(--ag-text-muted);border-top:1px dashed var(--ag-border-subtle);padding-top:7px;margin-top:4px}
    .unlock-credit-left{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}
    .unlock-author-link{color:var(--ag-link,#38bdf8);text-decoration:underline;text-underline-offset:2px;font-weight:600;cursor:pointer;padding:1px 4px;border-radius:4px;transition:all .15s ease;display:inline-flex;align-items:center}
    .unlock-author-link:hover{color:#7dd3fc;background:rgba(56,189,248,0.12)}
    .unlock-author-link:focus-visible{outline:2px solid var(--ag-link,#38bdf8);background:rgba(56,189,248,0.18)}
    .unlock-copy-link-btn{background:transparent;border:1px solid var(--ag-border-subcard);color:var(--ag-text-muted);border-radius:4px;font-size:10px;padding:1px 6px;cursor:pointer;transition:all .15s ease}
    .unlock-copy-link-btn:hover{color:var(--ag-text-primary);border-color:var(--ag-text-muted);background:var(--ag-bg-card-hover)}
    .unlock-copy-link-btn:focus-visible{outline:1px solid var(--ag-link,#38bdf8)}
    .unlock-link-toast{margin-top:4px;font-size:10px;padding:4px 8px;border-radius:4px;background:rgba(56,189,248,0.12);color:var(--ag-text-primary);border:1px solid rgba(56,189,248,0.3);line-height:1.4;animation:agSmoothExpand 0.15s ease}
    .unlock-adapter-note{font-size:9.5px;opacity:0.8}
    .ctx-adjust-trigger{background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);color:var(--ag-text-primary);border-radius:5px;padding:3px 9px;font-size:11px;font-weight:500;cursor:pointer;transition:all .15s ease;white-space:nowrap}
    .ctx-adjust-trigger:hover{background:var(--ag-bg-card-hover);border-color:var(--ag-link,#38bdf8)}
    .ctx-model-card,.ctx-adjust-box{background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:8px 10px;display:flex;flex-direction:column;gap:6px}
    .ctx-model-header{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap}
    .ctx-model-name{font-size:11.5px;font-weight:600;color:var(--ag-text-primary);line-height:1.3}
    .ctx-model-id{font-size:10px;color:var(--ag-text-muted);font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;word-break:break-all;margin-top:1px}
    .ctx-model-picker-wrap{display:flex;flex-direction:column;gap:2px;min-width:140px;max-width:190px;flex:1 1 140px}
    .ctx-small-label{font-size:10px;color:var(--ag-text-muted)}
    .ctx-model-select{background:var(--ag-bg-card);color:var(--ag-text-primary);border:1px solid var(--ag-border-subcard);border-radius:4px;padding:3px 6px;font-size:10.5px;width:100%;outline:none}
    .ctx-pref-banner{border-top:1px dashed var(--ag-border-subtle);padding-top:5px;display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap}
    .ctx-pref-val{font-size:10.5px;font-weight:600;color:var(--ag-link,#38bdf8)}
    .ctx-preset-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
    .ctx-preset-btn{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;background:var(--ag-bg-card);border:1px solid var(--ag-border-subcard);border-radius:5px;padding:6px 8px;cursor:pointer;transition:all .15s ease;color:var(--ag-text-primary)}
    .ctx-preset-btn:hover:not(:disabled){background:var(--ag-bg-card-hover);border-color:var(--ag-text-muted)}
    .ctx-preset-btn.active{border-color:#2563eb;background:rgba(37,99,235,0.14);box-shadow:inset 0 0 0 1px rgba(37,99,235,0.35)}
    .ctx-preset-btn:disabled,.ctx-preset-btn.is-disabled{opacity:0.48;cursor:not-allowed;border-style:dashed}
    .ctx-preset-title{font-size:11px;font-weight:600;color:var(--ag-text-primary)}
    .ctx-preset-sub{font-size:9.5px;color:var(--ag-text-secondary);line-height:1.25}
    .ctx-custom-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:2px}
    .ctx-custom-input-wrap{display:flex;align-items:center;flex:1;background:var(--ag-bg-card);border:1px solid var(--ag-border-subcard);border-radius:5px;padding:0 8px}
    .ctx-custom-input-wrap:focus-within{border-color:#2563eb}
    .ctx-custom-input{flex:1;min-width:0;background:transparent;border:none;color:var(--ag-text-primary);font-size:11px;padding:5px 0;outline:none;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}
    .ctx-input-unit{font-size:10px;color:var(--ag-text-muted);margin-left:4px}
    .ctx-validation-msg{font-size:10px;color:var(--ag-text-secondary);line-height:1.35}
    .ctx-validation-msg.is-error{color:#ef4444;font-weight:500}
    .ctx-validation-msg.is-warn{color:#eab308}
    .ctx-pref-actions,.unlock-actions-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:2px}
    .ctx-scope-note{font-size:10px;color:#eab308;margin-top:4px;line-height:1.35}

    @media (prefers-reduced-motion: reduce){.heat-yearly-bubble-group{animation:none!important}}
    .heat-yearly-bubble-group:hover circle.bubble-main{filter:brightness(1.22);stroke:var(--ag-text-primary);stroke-width:1.5px}

    #h-cum-box{display:none;height:105px;position:relative}
    canvas#h-cum-canvas{width:100%;height:105px;display:block}

    .heat-summary-bar{
      display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
      margin-top:8px;padding:5px 8px;background:var(--ag-bg-subcard);border-radius:6px;
      border:1px solid var(--ag-border-subcard);font-size:11px;
    }
    .heat-sum-item{display:inline-flex;align-items:center;gap:4px}
    .heat-sum-label{color:var(--ag-text-muted);font-size:10px}
    .heat-sum-val{color:var(--ag-text-primary);font-weight:600;font-variant-numeric:tabular-nums}

    .heat-preset-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin:6px 0 8px}
    .heat-preset-group{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
    .heat-preset-btn{
      display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border-radius:6px;
      border:1px solid var(--ag-border-card);background:var(--ag-bg-subcard);color:var(--ag-text-secondary);
      font-size:11px;cursor:pointer;transition:border-color .12s ease,color .12s ease;
    }
    .heat-preset-btn:hover{color:var(--ag-text-primary);border-color:var(--ag-btn-border-hover)}
    .heat-preset-btn[data-active="true"]{
      color:var(--ag-text-primary);border-color:var(--ag-custom-token-accent,var(--ag-token-accent-default));
      font-weight:600;
    }
    .heat-preset-dots{display:inline-flex;gap:2px}
    .heat-preset-dots i{width:7px;height:7px;border-radius:1.5px;display:inline-block}

    .heat-leg-swatch{
      width:11px;height:11px;padding:0;border-radius:2.5px;
      border:1px solid var(--ag-border-card);
      background:var(--swatch-color,var(--ag-heat-lvl-0));
      cursor:pointer;flex-shrink:0;
      transition:transform .12s ease,border-color .12s ease,box-shadow .12s ease;
    }
    .heat-leg-swatch:hover{
      transform:scale(1.32);z-index:2;
      border-color:var(--ag-text-primary);
      box-shadow:0 0 0 1px var(--ag-text-primary);
    }
    .heat-leg-swatch[data-custom="true"]{
      border-color:var(--ag-text-secondary);
    }

    .heat-lvl-custom-bar{
      margin:6px 0 8px;padding:7px 8px;border-radius:7px;
      background:var(--ag-bg-card);border:1px solid var(--ag-border-card);
    }
    .heat-lvl-custom-hdr{
      display:flex;align-items:center;justify-content:space-between;gap:6px;
      margin-bottom:6px;flex-wrap:wrap;
    }
    .heat-lvl-grid{
      display:grid;grid-template-columns:repeat(auto-fit,minmax(122px,1fr));gap:6px;
    }
    .heat-lvl-item{
      display:flex;align-items:center;justify-content:space-between;gap:4px;
      padding:5px 7px;border-radius:6px;
      background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);
    }
    .heat-lvl-lbl{
      font-size:10.5px;color:var(--ag-text-secondary);font-weight:500;
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
    }

    .heat-popover{position:fixed;pointer-events:none;background:var(--ag-pop-bg);color:var(--ag-pop-text);border:1px solid var(--ag-pop-border);border-radius:8px;padding:7px 11px;box-shadow:var(--ag-pop-shadow);z-index:2147483600;overflow:visible;opacity:0;transform:translate(-50%,-100%) translateY(-6px);transition:opacity .12s ease}
    .pop-date{font-size:11.5px;color:var(--ag-pop-muted)}
    .pop-val{font-size:13.5px;font-weight:600;color:var(--ag-pop-text);margin:2px 0 4px}
    .pop-det{font-size:10.5px;color:var(--ag-pop-sub);margin-top:2px;display:flex;gap:12px;align-items:flex-start}
    .pop-det-col{display:inline-flex;flex-direction:column;align-items:flex-start;gap:2px}
    .pop-det-val{font-size:11px;font-weight:500;color:var(--ag-pop-sub);font-variant-numeric:tabular-nums;white-space:nowrap}
    .pop-det-trans{font-size:9.5px;color:var(--ag-pop-muted);opacity:0.88;white-space:nowrap;line-height:1.2}

    /* 上下文面板分页、模型卡片、状态条与速度对比图表 */
    .unlock-panel-content{padding:4px 0 2px;display:flex;flex-direction:column;gap:8px}
    .unlock-status-row{display:flex;justify-content:space-between;align-items:flex-start;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:8px 10px}
    .unlock-label{font-size:11px;font-weight:600;color:var(--ag-text-primary);margin-bottom:2px}
    .unlock-desc{font-size:11px;color:var(--ag-text-secondary);line-height:1.4}
    .unlock-notice{background:rgba(234,179,8,0.06);border:1px solid rgba(234,179,8,0.2);border-radius:6px;padding:8px 10px}
    .unlock-notice-list{margin:0;padding-left:15px;font-size:10.5px;color:var(--ag-text-secondary);line-height:1.45}
    .unlock-notice-list li{margin-bottom:4px}
    .unlock-notice-list strong{color:var(--ag-text-primary)}
    .unlock-actions-row{display:flex;gap:8px;align-items:center;margin-top:2px;flex-wrap:wrap}
    .unlock-btn{display:inline-flex;align-items:center;justify-content:center;padding:5px 11px;border-radius:5px;font-size:11px;font-weight:500;cursor:pointer;transition:all .15s ease;white-space:nowrap}
    .unlock-btn[hidden]{display:none!important}
    .unlock-btn:disabled{opacity:0.5;cursor:not-allowed}
    .unlock-btn-primary{background:#2563eb;color:#fff;border:1px solid #1d4ed8}
    .unlock-btn-primary:hover:not(:disabled){background:#1d4ed8}
    .unlock-btn-secondary{background:var(--ag-bg-subcard);color:var(--ag-text-primary);border:1px solid var(--ag-border-subcard)}
    .unlock-btn-secondary:hover:not(:disabled){background:var(--ag-bg-card-hover)}
    .unlock-result-box{border-radius:6px;padding:7px 9px;font-size:11px;line-height:1.4;margin-top:4px}
    .unlock-result-box.result-success{background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.3);color:#22c55e}
    .unlock-result-box.result-error{background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.3);color:#ef4444}
    .unlock-meta-dl{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;font-size:10.5px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:7px 10px;margin:2px 0}
    .unlock-meta-dl dt{color:var(--ag-text-muted);font-weight:500}
    .unlock-meta-dl dd{margin:0;color:var(--ag-text-secondary);word-break:break-all;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}
    .unlock-credit-bar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;font-size:10.5px;color:var(--ag-text-muted);border-top:1px dashed var(--ag-border-subtle);padding-top:7px;margin-top:4px}
    .unlock-credit-left{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}
    .unlock-author-link{color:var(--ag-link,#38bdf8);text-decoration:underline;text-underline-offset:2px;font-weight:600;cursor:pointer;padding:1px 4px;border-radius:4px;transition:all .15s ease;display:inline-flex;align-items:center}
    .unlock-author-link:hover{color:#7dd3fc;background:rgba(56,189,248,0.12)}
    .unlock-author-link:focus-visible{outline:2px solid var(--ag-link,#38bdf8);background:rgba(56,189,248,0.18)}
    .unlock-copy-link-btn{background:transparent;border:1px solid var(--ag-border-subcard);color:var(--ag-text-muted);border-radius:4px;font-size:10px;padding:1px 6px;cursor:pointer;transition:all .15s ease}
    .unlock-copy-link-btn:hover{color:var(--ag-text-primary);border-color:var(--ag-text-muted);background:var(--ag-bg-card-hover)}
    .unlock-link-toast{margin-top:4px;font-size:10px;padding:4px 8px;border-radius:4px;background:rgba(56,189,248,0.12);color:var(--ag-text-primary);border:1px solid rgba(56,189,248,0.3);line-height:1.4;animation:agSmoothExpand 0.15s ease}
    .unlock-adapter-note{font-size:9.5px;opacity:0.8}

    /* 模型选择器（模型设置页内） & 分页栏 */
    .ctx-header-model-ctrl{display:flex;align-items:center;gap:6px;min-width:0;max-width:100%;flex-wrap:wrap}
    .ctx-models-toolbar{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:7px 9px;margin-bottom:8px}
    .ctx-selector-role-lbl{font-size:10.5px;color:var(--ag-text-muted);white-space:nowrap;flex-shrink:0}
    .ctx-header-dropdown{flex:1 1 160px;min-width:0;max-width:100%}
    .ctx-compact-trigger{padding:4px 8px!important;font-size:11px!important;max-width:100%}
    .ctx-compact-trigger .ag-dropdown-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1}
    .ctx-model-dropdown-menu{min-width:220px;max-width:100%;left:0;right:auto}
    .ctx-card-details-drawer{border-top:1px solid var(--ag-border-subtle);padding-top:6px;margin-top:2px}
    .ctx-card-drawer-trigger{font-size:11px;padding:2px 0}
    .ctx-card-drawer-body{padding-top:6px}
    .ctx-model-group-hdr.is-history-hdr{margin-top:4px;border-top:1px dashed var(--ag-border-subtle);padding-top:6px;opacity:0.85}
    .ctx-product-row-history-tag{font-size:9.5px;padding:0 4px;border-radius:3px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);color:var(--ag-text-muted);flex-shrink:0}
    .ctx-mini-link-btn{background:none;border:0;color:var(--ag-link,#38bdf8);font-size:10px;padding:2px 4px;cursor:pointer;white-space:nowrap;text-decoration:underline;text-underline-offset:2px}
    .ctx-mini-link-btn[hidden]{display:none!important}
    .ag-dropdown-group-title{display:flex;align-items:center;gap:6px;padding:5px 8px 3px;font-size:10px;font-weight:600;color:var(--ag-text-muted);letter-spacing:0.2px;cursor:default;user-select:none;border-top:1px solid var(--ag-border-subtle);margin-top:3px}
    .ag-dropdown-group-title:first-child{border-top:0;margin-top:0}
    .ag-vendor-dot{width:7px;height:7px;border-radius:999px;display:inline-block;flex-shrink:0;background:var(--ag-text-muted)}
    .ag-dropdown-badge{font-size:9.5px;padding:0 5px;border-radius:9px;background:rgba(56,189,248,0.14);color:var(--ag-link,#38bdf8);border:1px solid rgba(56,189,248,0.3);margin-left:4px;flex-shrink:0}

    .ctx-tabs-bar{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:7px;padding:3px;margin-bottom:9px;box-sizing:border-box;width:100%}
    .ctx-tab-btn{display:flex;align-items:center;justify-content:center;min-width:0;border:1px solid transparent;background:transparent;color:var(--ag-text-muted);font-size:11.5px;font-weight:500;padding:5px 4px;border-radius:5px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background-color .15s ease,color .15s ease,border-color .15s ease,transform .05s ease}
    .ctx-tab-btn:hover{color:var(--ag-text-primary);background:rgba(255,255,255,0.05)}
    .ctx-tab-btn:active{transform:scale(0.97);background:rgba(255,255,255,0.08)}
    .ctx-tab-btn:focus-visible{outline:2px solid var(--primary,#38bdf8);outline-offset:1px}
    .ctx-tab-btn.active{background:var(--ag-unified-bg);color:var(--ag-text-primary);font-weight:600;box-shadow:0 1px 4px rgba(0,0,0,0.28);border:1px solid var(--ag-border-card)}
    :host([data-theme="light"]) .ctx-tab-btn.active{box-shadow:0 1px 3px rgba(0,0,0,0.12);border-color:rgba(0,0,0,0.12)}

    .ctx-lang-top-segmented{display:inline-flex;align-items:center;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:2px;gap:2px;flex-shrink:0;vertical-align:middle;margin-right:2px}
    .ctx-lang-top-segmented .ctx-seg-btn{border:1px solid transparent;background:transparent;color:var(--ag-text-muted);font-size:10.5px;font-weight:500;padding:2px 6px;border-radius:4px;cursor:pointer;line-height:15px;transition:all .15s ease}
    .ctx-lang-top-segmented .ctx-seg-btn:hover{color:var(--ag-text-primary);background:rgba(255,255,255,0.05)}
    .ctx-lang-top-segmented .ctx-seg-btn:active{transform:scale(0.96)}
    .ctx-lang-top-segmented .ctx-seg-btn:focus-visible{outline:1.5px solid var(--primary,#38bdf8);outline-offset:1px}
    .ctx-lang-top-segmented .ctx-seg-btn.active{background:var(--ag-unified-bg);color:var(--ag-text-primary);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,0.2);border:1px solid var(--ag-border-card)}

    .ag-modal-overlay{position:absolute;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);backdrop-filter:blur(3px);z-index:1000;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;animation:agFadeIn .15s ease-out}
    .ag-modal-overlay[hidden]{display:none !important}
    .ag-modal-card{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:10px;padding:16px 18px;max-width:340px;width:100%;box-shadow:0 16px 40px rgba(0,0,0,0.6),0 2px 10px rgba(0,0,0,0.3);display:flex;flex-direction:column;gap:12px}
    .ag-modal-title{font-size:13px;font-weight:600;color:var(--ag-text-primary)}
    .ag-modal-body{font-size:11.5px;line-height:1.5;color:var(--ag-text-secondary)}
    .ag-modal-feedback{font-size:11px;line-height:1.4;padding:6px 8px;border-radius:5px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);color:var(--ag-text-primary)}
    .ag-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
    .ctx-tab-pane[hidden]{display:none!important}

    /* 当前会话紧凑卡片 */
    .ctx-compact-card{display:flex;flex-direction:column;align-items:stretch;gap:7px;background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:9px 11px;margin:8px 0 4px}
    .ctx-compact-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
    .ctx-compact-info{min-width:0;display:flex;flex-direction:column;gap:3px;flex:1}
    .ctx-compact-title-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
    .ctx-compact-title{font-size:11.5px;font-weight:600;color:var(--ag-text-primary)}
    .ctx-compact-meta{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:10.5px;color:var(--ag-text-secondary)}
    .ctx-compact-meta strong{color:var(--ag-text-primary);font-weight:600}
    .ctx-compact-link-btn{background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);color:var(--ag-text-primary);border-radius:5px;padding:4px 9px;font-size:11px;font-weight:500;cursor:pointer;white-space:nowrap;flex-shrink:0}
    .ctx-compact-link-btn:hover{background:var(--ag-btn-hover);border-color:var(--ag-btn-border-hover)}

    /* 模型设置页：全局状态条 */
    .ctx-status-bar{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:8px 10px;margin-bottom:8px;display:flex;flex-direction:column;gap:6px}
    .ctx-status-bar-main{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .ctx-status-left{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
    .ctx-client-status-text{font-size:11px;font-weight:600;color:var(--ag-text-primary)}
    .ctx-restart-btn[hidden],.ctx-restart-confirm[hidden],.ctx-manual-restart-note[hidden],.ctx-restart-feedback[hidden],.ctx-status-subnote[hidden]{display:none!important}
    .ctx-status-subnote{font-size:10.5px;color:#eab308;line-height:1.35}
    .ctx-manual-restart-note{font-size:10.5px;color:var(--ag-text-secondary);background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:5px;padding:6px 8px;line-height:1.4}
    .ctx-restart-confirm{background:rgba(234,179,8,0.09);border:1px solid rgba(234,179,8,0.3);border-radius:6px;padding:7px 9px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .ctx-restart-confirm-text{font-size:10.5px;color:var(--ag-text-primary);line-height:1.35;flex:1;min-width:170px}
    .ctx-restart-confirm-actions{display:flex;gap:6px;align-items:center}
    .ctx-restart-feedback{font-size:10.5px;color:var(--ag-link,#38bdf8);line-height:1.35}

    /* 模式选择器（统一设置 vs 按模型分别设置） */
    .ctx-scope-selector-wrap{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:5px;margin-bottom:8px}
    .ctx-scope-mode-toggle{display:grid;grid-template-columns:1fr 1fr;gap:6px}
    .ctx-mode-tab-btn{display:flex;flex-direction:column;align-items:flex-start;text-align:left;gap:2px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:7px 9px;cursor:pointer;color:var(--ag-text-secondary);transition:all .15s ease}
    .ctx-mode-tab-btn:hover{background:var(--ag-btn-hover);color:var(--ag-text-primary)}
    .ctx-mode-tab-btn.is-active{background:rgba(37,99,235,0.12);border-color:rgba(37,99,235,0.48);color:var(--ag-text-primary);box-shadow:0 1px 3px rgba(0,0,0,0.06)}
    .ctx-mode-tab-title{font-size:11px;font-weight:600;color:var(--ag-text-primary)}
    .ctx-mode-tab-desc{font-size:9.5px;color:var(--ag-text-muted);line-height:1.3}

    /* 厂商分组模型列表 */
    .ctx-model-list{display:flex;flex-direction:column;gap:6px;max-height:175px;overflow-y:auto;background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:7px;margin-bottom:8px}
    .ctx-model-group{display:flex;flex-direction:column;gap:3px}
    .ctx-model-group-hdr{display:flex;align-items:center;gap:5px;font-size:10px;font-weight:600;color:var(--ag-text-muted);padding:2px 4px}
    .ctx-product-row{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;background:transparent;border:1px solid transparent;border-radius:5px;padding:5px 7px;cursor:pointer;color:var(--ag-text-secondary);font-size:11px;transition:background .12s ease,border-color .12s ease}
    .ctx-product-row:hover{background:var(--ag-btn-hover);color:var(--ag-text-primary)}
    .ctx-product-row.is-active{background:rgba(37,99,235,0.14);border-color:rgba(37,99,235,0.42);color:var(--ag-text-primary);font-weight:600}
    .ctx-product-row.is-unavailable{opacity:0.65}
    .ctx-product-row-unavailable-tag{font-size:9.5px;padding:0 4px;border-radius:3px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.3);color:#ef4444;flex-shrink:0}
    .ctx-product-row-notice-tag{font-size:9.5px;padding:0 4px;border-radius:3px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);color:#f59e0b;flex-shrink:0}
    .ctx-product-row-left{display:flex;align-items:center;gap:5px;min-width:0;overflow:hidden}
    .ctx-product-row-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ctx-product-row-right{display:flex;align-items:center;gap:4px;flex-shrink:0;font-size:10px;color:var(--ag-text-muted);font-variant-numeric:tabular-nums}
    .ctx-product-row-val.is-conflict{color:#f59e0b;font-weight:600}

    /* 模型大卡片 */
    .ctx-detail-card{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:10px 11px;margin-bottom:8px;display:flex;flex-direction:column;gap:8px}
    .ctx-conflict-banner{background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.34);border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:5px}
    .ctx-conflict-banner[hidden]{display:none!important}
    .ctx-conflict-title{font-size:10.5px;font-weight:600;color:#f59e0b}
    .ctx-conflict-rows{display:flex;flex-direction:column;gap:4px}
    .ctx-conflict-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:10.5px;color:var(--ag-text-primary)}
    .ctx-conflict-btn{background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);color:var(--ag-text-primary);border-radius:4px;padding:2px 8px;font-size:10px;cursor:pointer}
    .ctx-conflict-btn:hover{background:var(--ag-btn-hover);border-color:var(--ag-btn-border-hover)}

    .ctx-card-top{display:flex;flex-direction:column;gap:3px}
    .ctx-card-vendor-row{display:flex;align-items:center;gap:6px;font-size:10.5px;color:var(--ag-text-muted)}
    .ctx-card-product-name{font-size:13.5px;font-weight:600;color:var(--ag-text-primary);line-height:1.3;overflow-wrap:anywhere;word-break:break-word}
    .ctx-card-efforts-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:10.5px;color:var(--ag-text-secondary)}
    .ctx-card-session-effort{font-weight:600;color:var(--ag-link,#38bdf8)}
    .ctx-card-session-effort[hidden]{display:none!important}

    /* 精简主界面三项高亮网格 */
    .ctx-summary-highlight-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 10px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:8px 10px}
    .ctx-summary-item{display:flex;flex-direction:column;gap:2px;min-width:0}
    .ctx-summary-item-length{grid-column:1 / -1;border-top:1px dashed var(--ag-border-subtle);padding-top:6px;margin-top:2px}
    .ctx-summary-label{font-size:10px;font-weight:500;color:var(--ag-text-muted)}
    .ctx-summary-value{font-size:11.5px;font-weight:600;color:var(--ag-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ctx-summary-length-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    .ctx-length-val{font-size:12.5px;color:var(--ag-custom-token-accent,var(--ag-token-accent-default,#a78bfa))}

    .ctx-card-metrics{display:flex;flex-direction:column;gap:5px}
    .ctx-metric-row{display:grid;grid-template-columns:58px minmax(0,1fr) auto;align-items:start;gap:6px 8px;padding:5px 8px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-left-width:3px;border-radius:5px;font-size:11px}
    .ctx-metric-saved{border-left-color:var(--ag-custom-token-accent,var(--ag-token-accent-default,#a78bfa))}
    .ctx-metric-request{border-left-color:var(--ag-custom-speed,var(--ag-speed-default,#38bdf8))}
    .ctx-metric-client{border-left-color:var(--ag-text-muted)}
    .ctx-metric-observed{border-left-color:var(--ag-custom-speed,var(--ag-speed-default,#38bdf8))}
    .ctx-metric-convo{border-left-color:var(--ag-text-muted)}
    .ctx-metric-diagnosis{border-left-color:#10b981}
    .ctx-metric-diagnosis-val{font-size:10.5px;font-weight:500;line-height:1.4}
    .ctx-metric-diagnosis-val.is-confirmed{color:#10b981}
    .ctx-metric-diagnosis-val.is-mismatch{color:#ef4444}
    .ctx-metric-diagnosis-val.is-dispatched_pending_confirm,
    .ctx-metric-diagnosis-val.is-saved_pending_dispatch{color:#f59e0b}
    .ctx-metric-label{font-size:10.5px;color:var(--ag-text-muted);font-weight:500;padding-top:1px}
    .ctx-metric-value{font-size:11px;font-weight:600;color:var(--ag-text-primary);display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-variant-numeric:tabular-nums}
    .ctx-metric-value-col{display:flex;flex-direction:column;gap:3px;min-width:0}
    .ctx-metric-side{font-size:9.5px;color:var(--ag-text-muted);white-space:nowrap;padding-top:2px}
    .ctx-metric-pre-restart{font-size:10px;color:var(--ag-text-muted);opacity:0.78}
    .ctx-metric-pre-restart[hidden],.ctx-metric-service-limit[hidden],.ctx-card-hints[hidden],.ctx-reset-notice[hidden]{display:none!important}
    .ctx-metric-service-limit{font-size:10.5px;color:#f59e0b;font-weight:500}
    .ctx-speed-effort-lines{display:flex;flex-direction:column;gap:2px;font-size:10.5px;color:var(--ag-text-secondary);font-variant-numeric:tabular-nums}
    .ctx-inline-link-btn{background:none;border:0;padding:0;color:var(--ag-link,#38bdf8);font-size:10.5px;font-weight:500;cursor:pointer;text-align:left;align-self:flex-start}
    .ctx-inline-link-btn:hover{text-decoration:underline}
    .ctx-card-hints{display:flex;flex-direction:column;gap:4px;border-top:1px dashed var(--ag-border-subtle);padding-top:6px;font-size:10.5px;color:var(--ag-text-secondary);line-height:1.4}
    .ctx-card-hint-item{padding:4px 7px;background:var(--ag-bg-subcard);border-radius:4px;border-left:2px solid var(--ag-ring-warn,#f59e0b)}

    /* 设置操作区 */
    .ctx-adjust-box{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:9px 10px;margin-bottom:8px;display:flex;flex-direction:column;gap:7px}
    .ctx-small-label{font-size:10.5px;color:var(--ag-text-muted)}
    .ctx-model-select{background:var(--ag-bg-card);color:var(--ag-text-primary);border:1px solid var(--ag-border-subcard);border-radius:4px;padding:3px 6px;font-size:10.5px;width:100%;outline:none}
    .ctx-preset-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
    .ctx-preset-btn{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:5px;padding:6px 8px;cursor:pointer;transition:all .15s ease;color:var(--ag-text-primary)}
    .ctx-preset-btn:hover:not(:disabled){background:var(--ag-bg-card-hover);border-color:var(--ag-text-muted)}
    .ctx-preset-btn.active{border-color:#2563eb;background:rgba(37,99,235,0.14);box-shadow:inset 0 0 0 1px rgba(37,99,235,0.35)}
    .ctx-preset-btn:disabled,.ctx-preset-btn.is-disabled{opacity:0.48;cursor:not-allowed;border-style:dashed}
    .ctx-preset-title{font-size:11px;font-weight:600;color:var(--ag-text-primary)}
    .ctx-preset-sub{font-size:9.5px;color:var(--ag-text-secondary);line-height:1.25}
    .ctx-cap-ref-card{background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:6px;margin-top:2px}
    .ctx-cap-ref-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 10px}
    .ctx-cap-item{display:flex;flex-direction:column;gap:1px;min-width:0}
    .ctx-cap-item-wide{grid-column:1 / -1;border-top:1px dashed var(--ag-border-subtle);padding-top:4px;margin-top:1px}
    .ctx-cap-lbl{font-size:9.5px;color:var(--ag-text-muted);font-weight:500}
    .ctx-cap-val{font-size:11px;font-weight:600;color:var(--ag-text-primary);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
    .ctx-cap-sub{font-size:10px;color:var(--ag-text-secondary);line-height:1.35}
    .ctx-cap-verify-strip{display:flex;flex-wrap:wrap;gap:6px 12px;border-top:1px dashed var(--ag-border-subtle);padding-top:5px;font-size:10px;color:var(--ag-text-secondary)}
    .ctx-cap-v-cell{display:inline-flex;align-items:center;gap:4px;min-width:0}
    .ctx-cap-v-cell em{font-style:normal;color:var(--ag-text-muted)}
    .ctx-cap-v-cell strong{font-weight:600;color:var(--ag-text-primary);font-variant-numeric:tabular-nums}
    .ctx-unified-proj{display:flex;flex-direction:column;gap:3px;border-top:1px dashed var(--ag-border-subtle);padding-top:5px;font-size:10px}
    .ctx-unified-proj-title{font-weight:600;color:var(--ag-text-primary);margin-bottom:1px}
    .ctx-unified-proj-row{display:flex;justify-content:space-between;gap:8px;color:var(--ag-text-secondary);font-variant-numeric:tabular-nums}
    .ctx-unified-proj-row.is-clamped strong{color:#f59e0b}
    .ctx-custom-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:1px}
    .ctx-custom-input-wrap{display:flex;align-items:center;flex:1;background:var(--ag-bg-input);border:1px solid var(--ag-border-subcard);border-radius:5px;padding:0 8px}
    .ctx-custom-input-wrap:focus-within{border-color:#2563eb}
    .ctx-custom-input{flex:1;min-width:0;background:transparent;border:none;color:var(--ag-text-primary);font-size:11px;padding:5px 0;outline:none;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}
    .ctx-input-unit{font-size:10px;color:var(--ag-text-muted);margin-left:4px}
    .ctx-validation-msg{font-size:10px;color:var(--ag-text-secondary);line-height:1.35}
    .ctx-validation-msg.is-error{color:#ef4444;font-weight:500}
    .ctx-validation-msg.is-warn{color:#eab308}
    .ctx-pref-actions{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:2px}
    .ctx-text-action-btn{background:none;border:0;color:var(--ag-text-muted);font-size:11px;padding:4px 6px;cursor:pointer;text-decoration:underline;text-underline-offset:2px}
    .ctx-text-action-btn:hover{color:var(--ag-text-primary)}
    .ctx-reset-notice{font-size:10.5px;color:#f59e0b;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.24);border-radius:5px;padding:5px 8px;line-height:1.4}
    .ctx-plain-help{font-size:10px;color:var(--ag-text-muted);line-height:1.45;border-top:1px dashed var(--ag-border-subtle);padding-top:6px}
    .ctx-detail-ol{padding-left:16px}

    /* 速度对比分页与 SVG 图表 */
    .ctx-speed-toolbar{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:8px}
    .ctx-segmented{display:inline-flex;align-items:center;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:2px;gap:2px}
    .ctx-seg-btn{border:0;background:transparent;color:var(--ag-text-muted);font-size:10.5px;font-weight:500;padding:3px 7px;border-radius:4px;cursor:pointer;white-space:nowrap}
    .ctx-seg-btn:hover{color:var(--ag-text-primary)}
    .ctx-seg-btn.active{background:var(--ag-unified-bg);color:var(--ag-text-primary);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,0.2)}
    .ctx-chart-card{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:9px 10px;margin-bottom:8px;display:flex;flex-direction:column;gap:7px}
    .ctx-chart-header{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
    .ctx-chart-title{font-size:11.5px;font-weight:600;color:var(--ag-text-primary)}
    .ctx-speed-dropdown{min-width:170px;max-width:250px;flex:1}
    .ctx-svg-wrap{width:100%;overflow:hidden}
    .ctx-speed-svg{display:block;width:100%;height:auto;font-family:inherit}
    .ctx-chart-tooltip{position:absolute;z-index:30;pointer-events:none;background:var(--ag-pop-bg);border:1px solid var(--ag-pop-border);border-radius:6px;padding:5px 8px;box-shadow:var(--ag-pop-shadow);font-size:10px;color:var(--ag-pop-text);line-height:1.4;max-width:220px}
    .ctx-chart-tooltip[hidden]{display:none!important}
    .ctx-chart-note{font-size:10px;color:var(--ag-text-muted);line-height:1.35}
    .ctx-speed-empty{font-size:11px;color:var(--ag-text-muted);text-align:center;padding:18px 8px;background:var(--ag-bg-subcard);border:1px dashed var(--ag-border-subcard);border-radius:6px}
    .ctx-speed-empty[hidden],.ctx-svg-wrap[hidden]{display:none!important}
    .ctx-active-test-note{font-size:10.5px;color:var(--ag-text-muted);background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:7px 9px;line-height:1.4}

    /* 设置视图（紧凑可折叠卡片列表） */
    .ctx-settings-header{display:flex;align-items:center;gap:8px;padding-bottom:8px;margin-bottom:4px;border-bottom:1px solid var(--ag-border-subtle)}
    .ctx-back-btn{background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);color:var(--ag-text-primary);border-radius:5px;padding:3px 9px;font-size:11px;font-weight:500;cursor:pointer}
    .ctx-back-btn:hover{background:var(--ag-btn-hover)}
    .ctx-settings-title{font-size:12px;font-weight:600;color:var(--ag-text-primary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ctx-settings-card{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:7px;padding:0;margin-bottom:5px;display:flex;flex-direction:column;gap:0;overflow:hidden}
    .ctx-settings-card:last-child{margin-bottom:0}
    .ctx-settings-card[hidden]{display:none!important}
    .ctx-settings-card-hdr{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:nowrap}
    .ctx-settings-card-toggle{width:100%;padding:7px 10px;border:0;background:transparent;text-align:left;cursor:pointer;border-radius:7px;transition:background-color .14s ease}
    .ctx-settings-card-toggle:hover{background:var(--ag-btn-hover)}
    .ctx-settings-card[data-collapsed="false"] .ctx-settings-card-toggle,
    .ctx-settings-color-card .ctx-settings-card-toggle[aria-expanded="true"]{border-bottom-left-radius:0;border-bottom-right-radius:0}
    .ctx-settings-card-title{font-size:11.5px;font-weight:600;color:var(--ag-text-primary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ctx-settings-card-hdr-right{display:inline-flex;align-items:center;gap:6px;flex-shrink:0}
    .ctx-settings-card-hdr-right .key-pill{font-size:10.5px;padding:1px 7px;white-space:nowrap}
    .ctx-settings-card-chevron{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;font-size:10px;line-height:1;color:var(--ag-text-muted);transition:transform .16s cubic-bezier(0.22,1,0.36,1),color .14s ease}
    .ctx-settings-card[data-collapsed="false"] .ctx-settings-card-chevron,
    .ctx-settings-card-toggle[aria-expanded="true"] .ctx-settings-card-chevron{transform:rotate(180deg);color:var(--ag-text-primary)}
    .ctx-settings-card-body{display:flex;flex-direction:column;gap:5px;padding:7px 10px 9px;border-top:1px solid var(--ag-border-subtle)}
    .ctx-settings-card-body[hidden]{display:none!important}
    .ctx-settings-color-card .drawer-body{margin-top:0}
    .ctx-settings-card-desc{font-size:10.5px;color:var(--ag-text-muted);line-height:1.38}
    .ctx-lang-segmented{display:flex;width:100%;box-sizing:border-box}
    .ctx-lang-segmented .ctx-seg-btn{flex:1 1 0;min-width:0;text-align:center;padding:4px 7px;font-size:11px}
    .ctx-client-lang-note{font-size:10px;color:var(--ag-text-muted);background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:5px 7px;margin-top:0;line-height:1.38}
    .ctx-client-lang-note[hidden]{display:none!important}
    .ctx-pref-actions{flex-wrap:wrap}
    .ctx-preset-btn{min-width:0}
    .ctx-preset-sub{overflow-wrap:anywhere}
    .ctx-metric-label{flex-shrink:0}
    .ctx-metric-value,.ctx-metric-side{min-width:0;overflow-wrap:anywhere}

    /* 结果框内联重启操作区与增强设置中心 */
    .unlock-result-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:5px}
    .unlock-result-actions[hidden],.ctx-enhance-confirm[hidden],.ctx-preset-preview-box[hidden]{display:none!important}
    .ctx-result-manual-note{font-size:10px;color:var(--ag-text-secondary);line-height:1.38;margin-top:4px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:5px;padding:5px 7px}
    .ctx-selector-hint{font-size:10px;color:var(--ag-text-muted);line-height:1.35;margin-top:3px}

    .ctx-settings-card-actions{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:1px}
    .ctx-settings-card .unlock-btn{padding:4px 10px;font-size:11px}
    .ctx-settings-card .unlock-result-box{padding:5px 8px;margin-top:1px;font-size:10.5px}
    .network-address-label{font-size:10.5px;font-weight:600;color:var(--ag-text-secondary)}
    .network-address-input{box-sizing:border-box;width:100%;min-width:0;padding:5px 8px;border:1px solid var(--ag-border-subcard);border-radius:6px;background:var(--ag-bg-subcard);color:var(--ag-text-primary);font:inherit;font-size:11px}
    .network-address-input:focus-visible{outline:2px solid #2563eb;outline-offset:1px}
    .network-address-input:disabled{opacity:.55}
    #network-settings-card[hidden],#sleep-blocker-card[hidden]{display:none!important}

    .ctx-tier-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px}
    .ctx-tier-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:6px 4px;border-radius:6px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);color:var(--ag-text-secondary);cursor:pointer;text-align:center;min-width:0;transition:all .14s ease}
    .ctx-tier-btn:hover{background:var(--ag-bg-card-hover);color:var(--ag-text-primary);border-color:var(--ag-btn-border-hover)}
    .ctx-tier-btn.active{background:rgba(37,99,235,0.16);border-color:#2563eb;color:var(--ag-text-primary);font-weight:600;box-shadow:inset 0 0 0 1px rgba(37,99,235,0.32)}
    .ctx-tier-num{font-size:11px;font-weight:700;line-height:1.1}
    .ctx-tier-name{font-size:10px;line-height:1.2;overflow-wrap:anywhere}

    .ctx-tier-matrix{background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:4px;font-size:10.5px;line-height:1.4}
    .ctx-tier-matrix-title{font-weight:600;color:var(--ag-text-primary);margin-bottom:1px}
    .ctx-tier-matrix-row{display:grid;grid-template-columns:46px minmax(0,1fr);gap:6px;align-items:start}
    .ctx-tier-matrix-k{font-weight:600;color:var(--ag-text-muted);white-space:nowrap}
    .ctx-tier-matrix-v{color:var(--ag-text-secondary);overflow-wrap:anywhere}
    .ctx-tier-note-warn{font-size:10px;color:var(--ag-text-muted);background:rgba(234,179,8,0.07);border:1px solid rgba(234,179,8,0.22);border-radius:5px;padding:5px 8px;line-height:1.4}

    .ctx-toggle-list{display:flex;flex-direction:column;gap:4px}
    .ctx-toggle-row{display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:5px 8px;cursor:pointer;user-select:none;transition:border-color .14s ease,background-color .14s ease}
    .ctx-toggle-row:hover{border-color:var(--ag-btn-border-hover);background:var(--ag-bg-card-hover)}
    .ctx-toggle-row-text{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}
    .ctx-toggle-row-title{font-size:11px;font-weight:600;color:var(--ag-text-primary)}
    .ctx-toggle-row-sub{font-size:10px;color:var(--ag-text-muted);line-height:1.32}
    .ctx-switch{position:relative;display:inline-flex;align-items:center;box-sizing:border-box;width:32px;height:18px;padding:2px;margin:0;border:0;border-radius:999px;cursor:pointer;flex-shrink:0;background:rgba(128,128,128,0.28);box-shadow:inset 0 0 0 1px rgba(128,128,128,0.26);transition:background-color .16s ease,box-shadow .16s ease}
    .ctx-switch:focus-visible{outline:2px solid #38bdf8;outline-offset:2px}
    .ctx-switch[data-checked="true"]{background:#2563eb;box-shadow:inset 0 0 0 1px rgba(37,99,235,0.4)}
    .ctx-switch-thumb{display:block;width:14px;height:14px;border-radius:999px;background:#e4e4e7;box-shadow:0 1px 2px rgba(0,0,0,0.3);transform:translateX(0);transition:transform .16s cubic-bezier(0.22,1,0.36,1),background-color .16s ease}
    .ctx-switch[data-checked="true"] .ctx-switch-thumb{background:#ffffff;transform:translateX(14px)}

    .ctx-preset-checklist{display:flex;flex-direction:column;gap:5px}
    .ctx-preset-check-item{display:flex;align-items:flex-start;gap:7px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:6px;padding:6px 8px;cursor:pointer;font-size:10.5px;line-height:1.35}
    .ctx-preset-check-item input[type="checkbox"]{margin-top:2px;flex-shrink:0}
    .ctx-preset-check-meta{display:flex;flex-direction:column;gap:1px;min-width:0}
    .ctx-preset-check-meta strong{color:var(--ag-text-primary);font-size:11px}
    .ctx-preset-check-meta span{color:var(--ag-text-muted);font-size:10px}

    .ctx-enhance-confirm{background:rgba(234,179,8,0.09);border:1px solid rgba(234,179,8,0.32);border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:6px;font-size:10.5px;line-height:1.4;color:var(--ag-text-primary)}
    .ctx-enhance-confirm-actions{display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap}
    .unlock-btn-danger{background:rgba(239,68,68,0.12);color:#f87171;border:1px solid rgba(239,68,68,0.35)}
    .unlock-btn-danger:hover:not(:disabled){background:rgba(239,68,68,0.2)}
    :host([data-theme="light"]) .unlock-btn-danger{color:#dc2626}
    .unlock-btn-upgrade{background:#16a34a;color:#fff;border:1px solid #15803d}
    .unlock-btn-upgrade:hover:not(:disabled){background:#15803d}
    .hakimi-upgrade-diag{background:rgba(245,158,11,0.09);border:1px solid rgba(245,158,11,0.32);border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:4px}
    .hakimi-upgrade-diag[hidden]{display:none!important}
    .hakimi-upgrade-diag-title{font-size:11px;font-weight:600;color:#f59e0b}
    .hakimi-upgrade-diag-body{font-size:10px;line-height:1.45;color:var(--ag-text-secondary);white-space:pre-wrap;word-break:break-word;user-select:text;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}

    .acc-settings-list{display:flex;flex-direction:column;gap:4px;margin:0}
    .acc-settings-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 7px;border-radius:6px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard)}
    .acc-settings-row-info{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}
    .acc-settings-row-info strong{font-size:11px;color:var(--ag-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .acc-settings-row-info span{font-size:10px;color:var(--ag-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .acc-settings-row-actions{display:inline-flex;align-items:center;gap:5px;flex-shrink:0}
    .acc-settings-mini-btn{padding:2px 8px;font-size:10.5px}
    .acc-settings-confirm{display:flex;flex-direction:column;gap:6px;padding:7px 9px;border-radius:6px;background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard)}
    .acc-settings-confirm[hidden]{display:none!important}
    .acc-settings-confirm-text{font-size:10.5px;line-height:1.4;color:var(--ag-text-secondary)}
    .acc-settings-confirm-actions{display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap}

    /* 应用内换图标卡片与预览区 */
    .hakimi-icon-preview-row{display:flex;align-items:center;gap:9px;padding:6px 8px;border-radius:6px;background:var(--ag-bg-subcard);border:1px dashed var(--ag-border-subcard);transition:border-color .15s ease,background-color .15s ease}
    .hakimi-icon-preview-row.is-dragover{border-color:#38bdf8;background:rgba(56,189,248,0.1)}
    .hakimi-icon-tiles{display:inline-flex;align-items:center;gap:6px;flex-shrink:0}
    .hakimi-icon-tile-group{display:inline-flex;flex-direction:column;align-items:center;gap:2px}
    .hakimi-icon-tile-group[hidden]{display:none!important}
    .hakimi-icon-tile{position:relative;width:40px;height:40px;padding:3px;border-radius:9px;border:1px solid var(--ag-border-card);background-color:rgba(128,128,128,0.12);background-image:linear-gradient(45deg,rgba(128,128,128,0.14) 25%,transparent 25%,transparent 75%,rgba(128,128,128,0.14) 75%),linear-gradient(45deg,rgba(128,128,128,0.14) 25%,transparent 25%,transparent 75%,rgba(128,128,128,0.14) 75%);background-size:10px 10px;background-position:0 0,5px 5px;display:inline-flex;align-items:center;justify-content:center;overflow:hidden;box-sizing:border-box;flex-shrink:0}
    button.hakimi-icon-tile{cursor:pointer;transition:border-color .15s ease,transform .12s ease}
    button.hakimi-icon-tile:hover{border-color:#38bdf8;transform:scale(1.03)}
    .hakimi-icon-tile-next{border-color:rgba(34,197,94,0.55)}
    .hakimi-icon-tile-lg{width:56px;height:56px;border-radius:13px}
    .hakimi-icon-tile[hidden]{display:none!important}
    .hakimi-icon-img{width:100%;height:100%;object-fit:contain;display:block}
    .hakimi-icon-img[hidden]{display:none!important}
    .hakimi-icon-empty{font-size:18px;line-height:1;opacity:0.75}
    .hakimi-icon-empty[hidden]{display:none!important}
    .hakimi-icon-tile-cap{font-size:9.5px;color:var(--ag-text-muted);line-height:1.1}
    .hakimi-icon-arrow{font-size:13px;color:var(--ag-text-muted);margin-bottom:13px;flex-shrink:0}
    .hakimi-icon-arrow[hidden]{display:none!important}
    .hakimi-icon-meta-col{min-width:0;flex:1 1 auto;display:flex;flex-direction:column;gap:5px}
    .hakimi-icon-meta{font-size:10.5px;line-height:1.45;color:var(--ag-text-secondary);white-space:pre-line;word-break:break-word}
    .hakimi-icon-mask-toggle{display:inline-flex;align-items:center;gap:6px;font-size:10.5px;color:var(--ag-text-primary);cursor:pointer;user-select:none}
    .hakimi-icon-mask-toggle[hidden]{display:none!important}
    .hakimi-icon-mask-toggle input[type="checkbox"]{margin:0;cursor:pointer;flex-shrink:0}
    .hakimi-icon-modal-row{display:flex;align-items:flex-start;gap:12px}
    .hakimi-icon-modal-row .ag-modal-body{white-space:pre-line;flex:1;min-width:0}

    /* 本轮重置周期本机占比卡片 */
    .qc-card{background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:9px 11px;margin-bottom:10px;display:flex;flex-direction:column;gap:7px}
    .qc-card[hidden]{display:none!important}
    .qc-header{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .qc-title{font-size:12px;font-weight:600;color:var(--ag-text-primary);white-space:nowrap}
    .qc-header-actions{display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap}
    .qc-btn{padding:2px 8px;font-size:10.5px}
    .qc-btn.is-confirm{border-color:rgba(245,158,11,0.55);color:#f59e0b}
    .qc-feedback{font-size:10.5px;line-height:1.35;padding:4px 8px;border-radius:5px;background:rgba(56,189,248,0.1);border:1px solid rgba(56,189,248,0.28);color:var(--ag-text-primary)}
    .qc-feedback[data-tone="warn"]{background:rgba(245,158,11,0.1);border-color:rgba(245,158,11,0.35);color:#f59e0b}
    .qc-feedback[data-tone="ok"]{background:rgba(34,197,94,0.1);border-color:rgba(34,197,94,0.32);color:#22c55e}
    .qc-feedback[hidden]{display:none!important}
    .qc-groups{display:flex;flex-direction:column;gap:6px}
    .qc-group-row{background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:7px;padding:8px 10px;display:flex;flex-direction:column;gap:6px}
    .qc-group-row[data-alert="warn"]{border-color:rgba(245,158,11,0.48)}
    .qc-group-row[data-alert="danger"]{border-color:rgba(239,68,68,0.58);background:rgba(239,68,68,0.08)}
    .qc-group-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .qc-group-name-wrap{display:flex;align-items:baseline;gap:6px;min-width:0;flex-wrap:wrap}
    .qc-group-name{font-size:11.5px;font-weight:600;color:var(--ag-text-primary)}
    .qc-group-meta{font-size:10px;color:var(--ag-text-muted)}
    .qc-group-right{display:inline-flex;align-items:center;gap:4px;flex-shrink:0}
    .qc-group-hero{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .qc-hero-left{display:inline-flex;align-items:baseline;gap:6px;flex-wrap:wrap}
    .qc-local-pct{font-size:16px;font-weight:700;letter-spacing:-0.02em;color:#38bdf8;font-variant-numeric:tabular-nums;line-height:1.15}
    :host([data-theme="light"]) .qc-local-pct{color:#0284c7}
    .qc-group-row[data-alert="warn"] .qc-local-pct{color:#f59e0b}
    .qc-group-row[data-alert="danger"] .qc-local-pct{color:#ef4444}
    .qc-alert-pill{font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;background:rgba(245,158,11,0.16);color:#f59e0b}
    .qc-alert-pill[data-alert="danger"]{background:rgba(239,68,68,0.18);color:#f87171}
    :host([data-theme="light"]) .qc-alert-pill[data-alert="danger"]{color:#dc2626}
    .qc-hero-right{font-size:11px;color:var(--ag-text-secondary);font-variant-numeric:tabular-nums}
    .qc-bar-track{position:relative;width:100%;height:6px;border-radius:999px;background:rgba(128,128,128,0.2);overflow:hidden}
    .qc-bar-account{position:absolute;left:0;top:0;bottom:0;border-radius:999px;background:rgba(167,139,250,0.34);transition:width .25s ease}
    .qc-bar-local{position:absolute;left:0;top:0;bottom:0;border-radius:999px;background:linear-gradient(90deg,#0ea5e9,#38bdf8);transition:width .25s ease}
    .qc-group-row[data-alert="warn"] .qc-bar-local{background:linear-gradient(90deg,#d97706,#f59e0b)}
    .qc-group-row[data-alert="danger"] .qc-bar-local{background:linear-gradient(90deg,#dc2626,#ef4444)}
    .qc-bar-warn-mark{position:absolute;top:0;bottom:0;width:1.5px;background:rgba(245,158,11,0.9);pointer-events:none;z-index:2}
    .qc-mini-btn{padding:1px 6px;font-size:10px;border-radius:4px;border:1px solid var(--ag-border-subcard);background:var(--ag-bg-card);color:var(--ag-text-secondary);cursor:pointer}
    .qc-mini-btn:hover{color:var(--ag-text-primary);border-color:#38bdf8}
    .qc-mini-btn.is-confirm{color:#f59e0b;border-color:rgba(245,158,11,0.55)}
    .qc-empty{font-size:10.5px;color:var(--ag-text-muted);padding:4px 2px}
    .qc-config-drawer{border-top:1px dashed var(--ag-border-subcard);padding-top:8px;display:flex;flex-direction:column;gap:8px}
    .qc-config-drawer[hidden]{display:none!important}
    .qc-cfg-section{display:flex;flex-direction:column;gap:5px}
    .qc-cfg-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
    .qc-cfg-title{font-size:10.5px;font-weight:600;color:var(--ag-text-secondary)}
    .qc-link-btn{background:transparent;border:0;padding:0;font-size:10px;color:var(--ag-text-muted);cursor:pointer;text-decoration:underline}
    .qc-link-btn:hover{color:var(--ag-text-primary)}
    .qc-advanced-weights{font-size:10px;color:var(--ag-text-muted)}
    .qc-advanced-summary{cursor:pointer;user-select:none;padding:2px 0}
    .qc-weights-wrap{display:flex;align-items:center;gap:6px;margin-top:5px}
    .qc-weights-grid{flex:1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
    .qc-field{display:flex;align-items:center;gap:4px;font-size:10px;color:var(--ag-text-secondary);background:var(--ag-bg-subcard);border:1px solid var(--ag-border-subcard);border-radius:5px;padding:3px 6px}
    .qc-field span{flex-shrink:0}
    .qc-input{width:100%;min-width:0;background:transparent;border:0;outline:none;color:var(--ag-text-primary);font:inherit;font-size:10.5px;font-variant-numeric:tabular-nums;text-align:right}
    .qc-cfg-groups{display:flex;flex-direction:column;gap:5px}
    .qc-cfg-group-row{display:grid;grid-template-columns:minmax(84px,1.1fr) minmax(76px,0.75fr) minmax(96px,0.95fr) auto;gap:5px;align-items:center}
    .qc-cfg-group-lbl{font-size:10.5px;color:var(--ag-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .qc-cfg-input{width:100%;box-sizing:border-box;padding:4px 6px;border-radius:5px;border:1px solid var(--ag-border-subcard);background:var(--ag-bg-input);color:var(--ag-text-primary);font:inherit;font-size:10.5px;outline:none}
    .qc-cfg-input:focus{border-color:#38bdf8}
    .qc-cfg-footer{display:flex;justify-content:flex-end}
    .qc-save-btn{padding:4px 12px;font-size:11px}

    @media (max-width:440px){
      .ctx-preset-grid{grid-template-columns:1fr}
      .ctx-tier-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
      .color-grid{grid-template-columns:1fr}
    }
    @media (prefers-reduced-motion: reduce){
      *,.ag-unit,.ring-fill,.key-bar-fill,.ag-panel,#context-tooltip,#topbar-action-tooltip,.heat-cell,.w-bar-fill{
        transition:none!important;animation:none!important;
      }
    }
    @media(max-width:500px){
      #panel{width:calc(100vw - 24px)}
    }
    @media(max-width:760px){
      #panel-tokens{width:calc(100vw - 24px)}
    }

  </style>

    <!-- 顶部基本单元 1: 上下文小圆环 -->
  <button id="badge" class="ag-unit ag-unit-ring" type="button" aria-label="会话与上下文统计" data-i18n-aria="badge.aria" aria-describedby="context-tooltip" aria-expanded="false">
    <svg id="ring-svg" class="ring-svg" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <circle id="ring-track" class="ring-track" cx="9" cy="9" r="6.5" fill="none" stroke-width="2.1"></circle>
      <circle id="ring-fill" class="ring-fill" cx="9" cy="9" r="6.5" fill="none" stroke-width="2.1" stroke-linecap="round" transform="rotate(-90 9 9)" stroke-dasharray="3.2 4.97"></circle>
    </svg>
    <span id="badge-pct-val" class="badge-pct-val">--%</span>
    <div id="bar-wrap" class="sr-only" aria-hidden="true"><div id="bar-fill" class="meter-bar-fill"></div></div>
    <span id="amount" class="sr-only" data-i18n="badge.reading">读取中…</span>
    <span id="hover-wrap" class="sr-only"><span id="hover-extra"></span></span>
  </button>

  <!-- 顶部快捷操作: 一键 Compact（仅图标，悬停气泡说明） -->
  <button id="btn-topbar-compact" class="ag-unit ag-unit-quick" type="button" hidden aria-label="Compact 压缩上下文" data-i18n-aria="topbar.quick.compactTitle" aria-describedby="topbar-action-tooltip">
    <svg class="topbar-quick-icon" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 1.75v3.75M5.75 3.75L8 5.75l2.25-2M3 8h10M8 14.25v-3.75M5.75 12.25L8 10.25l2.25 2"></path>
    </svg>
  </button>

  <!-- 顶部就绪更新入口（仅后台沙盒试构建与验签全部通过后显示） -->
  <button id="btn-topbar-upgrade" class="ag-unit ag-unit-upgrade" type="button" hidden aria-label="重启并应用更新" data-i18n-aria="upgrade.topbarAria" aria-describedby="topbar-action-tooltip">
    <svg class="topbar-upgrade-icon" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 12.5V3.5M4.5 7L8 3.5 11.5 7"></path>
    </svg>
    <span id="topbar-upgrade-label" class="topbar-upgrade-label" data-i18n="upgrade.topbarLabel">重启更新</span>
  </button>

  <!-- 顶部基本单元 2: 输出速度 (tok/s) -->
  <button id="badge-speed" class="ag-unit" type="button" aria-label="模型输出速度与耗时统计" data-i18n-aria="badge.speed.aria" aria-expanded="false">
    <span class="speed-icon" aria-hidden="true">⚡</span>
    <span id="speed-amount">-- tok/s</span>
    <span id="speed-hover-extra" class="sr-only"></span>
  </button>

  <!-- 顶部基本单元 2.5: 上下文缓存命中率 (%) -->
  <button id="badge-cache" class="ag-unit" type="button" aria-label="上下文缓存命中率统计" data-i18n-aria="badge.cache.aria" aria-describedby="topbar-action-tooltip" aria-expanded="false" data-cache-state="idle">
    <span class="cache-icon" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="8" cy="3.75" rx="5.25" ry="2.1"></ellipse><path d="M2.75 3.75v4.1c0 1.16 2.35 2.1 5.25 2.1s5.25-.94 5.25-2.1v-4.1"></path><path d="M2.75 7.85v4.1c0 1.16 2.35 2.1 5.25 2.1s5.25-.94 5.25-2.1v-4.1"></path></svg></span>
    <span id="cache-amount">--%</span>
  </button>

  <!-- 顶部基本单元 3: 累计 Token 用量（细线统计图标） -->
  <button id="badge-tokens" class="ag-unit" type="button" aria-label="Token 用量一览" data-i18n-aria="badge.tokens.aria" aria-expanded="false">
    <span class="token-fire-dot" aria-hidden="true"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13V9M8 13V4M13 13V7"></path></svg></span>
    <span id="token-amount">--</span>
    <span id="token-hover-extra" class="sr-only"></span>
  </button>

  <!-- 顶部基本单元 4: 窄屏溢出菜单按钮 -->
  <button id="badge-overflow" class="ag-unit" type="button" aria-label="更多统计指标" data-i18n-aria="badge.overflow.aria" aria-expanded="false">
    <svg class="overflow-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.25"></circle>
      <circle cx="8" cy="8" r="1.25"></circle>
      <circle cx="12.5" cy="8" r="1.25"></circle>
    </svg>
  </button>

  <!-- 上下文圆环悬停/聚焦信息气泡（参考图三层结构） -->
  <div id="context-tooltip" popover="manual" role="tooltip" data-visible="false" data-placement="bottom">
    <div id="ctx-tip-title" class="ctx-tip-title" data-i18n="tip.title.default">上下文窗口：</div>
    <div id="ctx-tip-pct" class="ctx-tip-pct" data-i18n="tip.pct.notReady">数据尚未就绪</div>
    <div id="ctx-tip-detail" class="ctx-tip-detail" data-i18n="tip.detail.loading">正在读取当前会话上下文用量…</div>
  </div>

  <!-- 顶部快捷操作悬停说明与点击反馈气泡 -->
  <div id="topbar-action-tooltip" popover="manual" role="tooltip" data-visible="false" data-placement="bottom" data-tone="default">
    <div id="topbar-tip-title" class="topbar-tip-title"></div>
    <div id="topbar-tip-desc" class="topbar-tip-desc"></div>
  </div>

  <!-- 窄屏溢出菜单 -->
  <div id="overflow-menu" popover="manual" hidden aria-label="更多统计快捷菜单" data-i18n-aria="overflow.aria">
    <button id="overflow-speed-btn" class="overflow-item" type="button">
      <span class="overflow-item-label"><span>⚡</span><span data-i18n="overflow.speed">输出速度</span></span>
      <span id="overflow-speed-val" class="overflow-item-val">-- tok/s</span>
    </button>
    <button id="overflow-cache-btn" class="overflow-item" type="button">
      <span class="overflow-item-label"><span class="cache-icon"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="8" cy="3.75" rx="5.25" ry="2.1"></ellipse><path d="M2.75 3.75v4.1c0 1.16 2.35 2.1 5.25 2.1s5.25-.94 5.25-2.1v-4.1"></path><path d="M2.75 7.85v4.1c0 1.16 2.35 2.1 5.25 2.1s5.25-.94 5.25-2.1v-4.1"></path></svg></span><span data-i18n="overflow.cache">缓存命中率</span></span>
      <span id="overflow-cache-val" class="overflow-item-val">--%</span>
    </button>
    <button id="overflow-tokens-btn" class="overflow-item" type="button">
      <span class="overflow-item-label"><span class="token-fire-dot"></span><span data-i18n="overflow.tokens">Token 用量一览</span></span>
      <span id="overflow-tokens-val" class="overflow-item-val">--</span>
    </button>
  </div>

  <!-- 弹出式面板 1: 会话上下文与速度监控 (#panel, 450px) -->
  <section id="panel" class="ag-panel" popover="manual" hidden aria-label="会话与上下文详情" data-i18n-aria="panel.ctx.aria">
    <div class="panel-header-bar">
      <div class="panel-title">
        <span class="panel-title-text" style="font-size:13px;font-weight:600;color:var(--ag-text-primary)" data-i18n="panel.ctx.title">💬 当前会话上下文</span>
        <span id="v">v0.8.3</span>
      </div>
      <div class="panel-header-actions ctx-header-actions">
        <!-- 插件面板三语言快速切换分段按钮 -->
        <div id="panel-lang-top-segmented" class="ctx-segmented ctx-lang-top-segmented" role="group" aria-label="插件面板语言" data-i18n-aria="settings.panelLang.aria">
          <button id="btn-top-lang-zh-CN" class="ctx-seg-btn active" type="button" data-panel-lang="zh-CN" title="简体中文" aria-label="简体中文">简</button>
          <button id="btn-top-lang-zh-TW" class="ctx-seg-btn" type="button" data-panel-lang="zh-TW" title="繁體中文" aria-label="繁體中文">繁</button>
          <button id="btn-top-lang-en" class="ctx-seg-btn" type="button" data-panel-lang="en" title="English" aria-label="English">EN</button>
        </div>
        <button id="btn-github-repo-ctx" class="panel-icon-btn" type="button" aria-label="打开 GitHub 仓库" data-i18n-aria="header.github.aria" title="打开 GitHub 仓库" data-i18n-title="header.github.aria">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"></path></svg>
        </button>
        <button id="btn-panel-palette" class="panel-icon-btn" type="button" aria-label="外观与调色设置" data-i18n-aria="header.palette.aria" title="外观与调色设置" data-i18n-title="header.palette.aria">🎨</button>
        <button id="theme-toggle" class="panel-icon-btn" type="button" aria-label="切换浅色/深色主题" data-i18n-aria="header.theme.aria" title="当前：跟随IDE（点击切换：浅色 / 深色 / 自动）" data-i18n-title="header.theme.title">🌓</button>
        <button id="close" class="panel-icon-btn" type="button" aria-label="收起详情" data-i18n-aria="header.close.aria">×</button>
      </div>
    </div>

    <div id="version-sync-banner" class="version-sync-banner" hidden role="status">
      <div class="version-sync-banner-text" id="version-sync-text"></div>
    </div>

    <div id="view-context">
      <!-- 顶部 3 分页标签栏 -->
      <div id="ctx-tabs-bar" class="ctx-tabs-bar" role="tablist" aria-label="上下文面板分页" data-i18n-aria="tabs.aria">
        <button id="tab-ctx-session" class="ctx-tab-btn active" type="button" role="tab" aria-selected="true" data-ctx-tab="session" data-i18n="tab.session">当前会话</button>
        <button id="tab-ctx-speed" class="ctx-tab-btn" type="button" role="tab" aria-selected="false" data-ctx-tab="speed" data-i18n="tab.speed">速度对比</button>
        <button id="tab-ctx-settings" class="ctx-tab-btn" type="button" role="tab" aria-selected="false" data-ctx-tab="settings" data-i18n="tab.settings">配置</button>
      </div>

      <!-- 分页 1: 当前会话 -->
      <div id="pane-ctx-session" class="ctx-tab-pane" role="tabpanel" aria-labelledby="tab-ctx-session">
        <!-- 卡片 1: 核心用量速览 -->
        <div id="key-summary">
          <div class="key-header"><span class="key-title" data-i18n="session.keySummary.title">⭐ 核心用量速览</span><span id="key-badge" class="key-pill pill-muted" data-i18n="session.badge.reading">读取中</span></div>
          <div class="key-bar-track"><div id="key-bar-fill" class="key-bar-fill"></div></div>
          <div class="key-stats"><div class="key-stat"><div class="key-stat-label" data-i18n="session.stat.used">当前已用</div><div id="key-used" class="key-stat-val">—</div></div><div class="key-stat"><div class="key-stat-label" data-i18n="session.stat.limit">预算上限</div><div id="key-limit" class="key-stat-val">—</div></div><div class="key-stat"><div class="key-stat-label" data-i18n="session.stat.remaining">剩余可用</div><div id="key-remaining" class="key-stat-val">—</div></div></div>
          <div id="key-takeaway" class="key-takeaway" data-i18n="session.keyTakeaway.loading">正在计算核心指标…</div>
        </div>

        <!-- 卡片 2: 输出速度与延迟速览 -->
        <div id="speed-summary" style="background:var(--ag-bg-card);border:1px solid var(--ag-border-card);border-radius:8px;padding:11px 12px;margin:8px 0 10px;">
          <div class="key-header">
            <span class="key-title" style="color:var(--ag-custom-speed,var(--ag-text-primary));" data-i18n="session.speedSummary.title">⚡ 最新生成速度与耗时</span>
            <span id="speed-badge" class="key-pill pill-muted" data-i18n="session.speed.pending">待生成</span>
          </div>
          <div class="key-stats" style="grid-template-columns:repeat(4,1fr);">
            <div class="key-stat">
              <div class="key-stat-label" data-i18n="session.speed.rate">输出速度</div>
              <div id="speed-val" class="key-stat-val" style="color:var(--ag-custom-speed,var(--ag-text-primary));">—</div>
            </div>
            <div class="key-stat">
              <div class="key-stat-label" data-i18n="session.speed.duration">生成耗时</div>
              <div id="speed-duration" class="key-stat-val">—</div>
            </div>
            <div class="key-stat">
              <div class="key-stat-label" data-i18n="session.speed.ttft">首字延迟</div>
              <div id="speed-ttft" class="key-stat-val">—</div>
            </div>
            <div class="key-stat">
              <div class="key-stat-label" data-i18n="session.speed.tokens">本次输出</div>
              <div id="speed-tokens" class="key-stat-val">—</div>
            </div>
          </div>
          <div id="speed-takeaway" class="key-takeaway" data-i18n="session.speed.wait">等待首次模型输出产生速度统计…</div>
        </div>

        <!-- 卡片 2.5: 上下文缓存命中率速览 -->
        <div id="cache-summary" class="cache-summary-card">
          <div class="key-header">
            <span class="key-title cache-summary-title" data-i18n="session.cacheSummary.title">♻️ 上下文缓存命中</span>
            <span id="cache-badge" class="key-pill pill-muted" data-i18n="session.cache.pending">待统计</span>
          </div>
          <div class="key-stats" style="grid-template-columns:repeat(4,1fr);">
            <div class="key-stat">
              <div class="key-stat-label" data-i18n="session.cache.rate">本轮命中率</div>
              <div id="cache-val" class="key-stat-val cache-stat-primary">—</div>
            </div>
            <div class="key-stat">
              <div class="key-stat-label" data-i18n="session.cache.read">缓存复用</div>
              <div id="cache-read" class="key-stat-val">—</div>
            </div>
            <div class="key-stat">
              <div class="key-stat-label" data-i18n="session.cache.fresh">未缓存新增</div>
              <div id="cache-fresh" class="key-stat-val">—</div>
            </div>
            <div class="key-stat">
              <div class="key-stat-label" data-i18n="session.cache.sessionRate">会话命中率</div>
              <div id="cache-session-rate" class="key-stat-val">—</div>
            </div>
          </div>
          <div id="cache-takeaway" class="key-takeaway" data-i18n="session.cache.wait">等待请求返回输入与缓存复用统计…</div>
        </div>
      </div>

      <!-- 分页 3: 速度对比 -->
      <div id="pane-ctx-speed" class="ctx-tab-pane" role="tabpanel" aria-labelledby="tab-ctx-speed" hidden>
        <div class="ctx-speed-toolbar">
          <div class="ctx-segmented" role="group" aria-label="时间范围" data-i18n-aria="speed.range.aria">
            <button id="speed-range-7d" class="ctx-seg-btn active" type="button" data-speed-range="7" data-i18n="speed.range.7d">近 7 天</button>
            <button id="speed-range-30d" class="ctx-seg-btn" type="button" data-speed-range="30" data-i18n="speed.range.30d">近 30 天</button>
            <button id="speed-range-all" class="ctx-seg-btn" type="button" data-speed-range="all" data-i18n="speed.range.all">全部</button>
          </div>
          <div id="speed-origin-filter-wrap" class="ctx-segmented" role="group" aria-label="样本来源" data-i18n-aria="speed.origin.aria">
            <button id="speed-origin-all" class="ctx-seg-btn active" type="button" data-speed-origin="all" data-i18n="speed.origin.all">全部来源</button>
            <button id="speed-origin-chat" class="ctx-seg-btn" type="button" data-speed-origin="chat" data-i18n="speed.origin.chat">日常对话</button>
          </div>
        </div>

        <!-- 柱状图卡片 -->
        <div class="ctx-chart-card">
          <div class="ctx-chart-header">
            <span id="speed-bar-title" class="ctx-chart-title" data-i18n="speed.barTitle.tps">输出速度对比</span>
            <div class="ctx-segmented" role="group" aria-label="对比指标" data-i18n-aria="speed.metric.aria">
              <button id="speed-metric-tps" class="ctx-seg-btn active" type="button" data-speed-metric="tps" data-i18n="speed.metric.tps">输出速度</button>
              <button id="speed-metric-ttft" class="ctx-seg-btn" type="button" data-speed-metric="ttft" data-i18n="speed.metric.ttft">首字延迟</button>
              <button id="speed-metric-duration" class="ctx-seg-btn" type="button" data-speed-metric="duration" data-i18n="speed.metric.duration">总耗时</button>
            </div>
          </div>
          <div id="speed-bar-empty" class="ctx-speed-empty" hidden data-i18n="speed.empty">还没有可用的速度记录。正常对话后会自动积累。</div>
          <div id="speed-bar-chart-wrap" class="ctx-svg-wrap" style="position:relative;">
            <svg id="speed-bar-svg" class="ctx-speed-svg" role="img" aria-label="各模型与档位速度对比柱状图" data-i18n-aria="speed.barSvg.aria"></svg>
            <div id="speed-bar-tooltip" class="ctx-chart-tooltip" hidden></div>
          </div>
          <div id="speed-bar-note" class="ctx-chart-note" data-i18n="speed.barNote">以各模型与档位的中位数统计；不足 3 条标注“样本少”。总耗时受输出长度影响，条件相近时才可比较。</div>
        </div>

        <!-- 单模型折线图卡片 -->
        <div class="ctx-chart-card">
          <div class="ctx-chart-header ctx-line-header">
            <span class="ctx-chart-title" data-i18n="speed.lineTitle">单模型速度趋势</span>
            <div id="speed-model-dropdown-wrap" class="ag-dropdown-wrapper ctx-speed-dropdown">
              <div id="speed-model-dropdown-trigger" class="ag-dropdown-trigger ctx-compact-trigger" tabindex="0" title="选择一个模型与档位查看速度变化" data-i18n-title="speed.linePickTitle">
                <span id="speed-model-dropdown-label" class="ag-dropdown-label" data-i18n="speed.lineNoModel">暂无模型记录</span>
                <div class="ag-dropdown-arrow">
                  <svg viewBox="0 0 10 6" width="10" height="6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1 1l4 4 4-4"/></svg>
                </div>
              </div>
              <div id="speed-model-dropdown-menu" class="ag-dropdown-menu"></div>
            </div>
          </div>
          <div id="speed-line-empty" class="ctx-speed-empty" data-i18n="speed.empty">还没有可用的速度记录。正常对话后会自动积累。</div>
          <div id="speed-line-chart-wrap" class="ctx-svg-wrap" style="position:relative;" hidden>
            <svg id="speed-line-svg" class="ctx-speed-svg" role="img" aria-label="所选模型与档位历史输出速度折线图" data-i18n-aria="speed.lineSvg.aria"></svg>
            <div id="speed-line-tooltip" class="ctx-chart-tooltip" hidden></div>
          </div>
        </div>

        <div id="speed-active-test-note" class="ctx-active-test-note" data-i18n="speed.activeTestNote">主动测试：未接通。目前没有可靠的指定模型调用入口，暂时只能使用日常对话的实测记录。</div>
      </div>

      <!-- 设置与系统配置 (配置 / setting) -->
      <div id="pane-ctx-settings" class="ctx-tab-pane" role="tabpanel" aria-labelledby="tab-ctx-settings" hidden>
        <div id="enhance-ssh-remote-banner" class="ssh-remote-banner" hidden role="note">
          <div id="enhance-ssh-remote-banner-text" class="ssh-remote-banner-text"></div>
        </div>

        <!-- 0. 自动更新（官方反重力 & 哈基米） -->
        <div class="ctx-settings-card" id="hakimi-upgrade-card" data-collapsed="true">
          <button id="btn-collapse-hakimi-upgrade" class="ctx-settings-card-hdr ctx-settings-card-toggle" type="button" aria-expanded="false" aria-controls="hakimi-upgrade-body">
            <span class="ctx-settings-card-title" data-i18n="upgrade.card.title">🚀 自动更新（反重力 &amp; 哈基米）</span>
            <span class="ctx-settings-card-hdr-right">
              <span id="hakimi-upgrade-badge" class="key-pill pill-muted" data-i18n="settings.common.reading">读取中…</span>
              <span class="ctx-settings-card-chevron" aria-hidden="true">▾</span>
            </span>
          </button>
          <div id="hakimi-upgrade-body" class="ctx-settings-card-body" hidden>
            <div id="hakimi-upgrade-desc" class="ctx-settings-card-desc" data-i18n="upgrade.card.desc">后台静默检测官方 Antigravity 与哈基米 main 更新并在独立沙盒完成补丁与验签，仅全部通过后提示重启替换；试构建失败时安全保留当前版本。</div>
            <div id="hakimi-upgrade-meta" class="ctx-client-lang-note">—</div>
            <label class="ctx-toggle-row" for="btn-hakimi-upgrade-official-only">
              <span class="ctx-toggle-row-title" data-i18n="upgrade.topbarOfficialOnly">仅在 Antigravity 升级时显示顶栏提醒</span>
              <button id="btn-hakimi-upgrade-official-only" class="ctx-switch" type="button" role="switch" aria-checked="false" data-checked="false" data-i18n-aria="upgrade.topbarOfficialOnly">
                <span class="ctx-switch-thumb"></span>
              </button>
            </label>
            <div id="hakimi-upgrade-diag" class="hakimi-upgrade-diag" hidden>
              <div id="hakimi-upgrade-diag-title" class="hakimi-upgrade-diag-title"></div>
              <div id="hakimi-upgrade-diag-body" class="hakimi-upgrade-diag-body"></div>
            </div>
            <div class="ctx-settings-card-actions">
              <button id="btn-hakimi-upgrade-install" class="unlock-btn unlock-btn-upgrade" type="button" hidden data-i18n="upgrade.btn.install">立即重启并更新</button>
              <button id="btn-hakimi-upgrade-sync" class="unlock-btn unlock-btn-primary" type="button" data-i18n="upgrade.btn.sync">立即检查更新</button>
              <button id="btn-hakimi-upgrade-force-main" class="unlock-btn unlock-btn-secondary" type="button" hidden data-i18n="upgrade.btn.forceMain">强制同步远程 main</button>
              <button id="btn-hakimi-upgrade-copy-diag" class="unlock-btn unlock-btn-secondary" type="button" hidden data-i18n="upgrade.btn.copyDiag">复制诊断</button>
            </div>
            <div id="hakimi-upgrade-result" class="unlock-result-box" style="display:none;">
              <div id="hakimi-upgrade-result-text" class="unlock-result-text"></div>
            </div>
          </div>
        </div>

        <!-- 0.5 防休眠与熄屏策略 -->
        <div class="ctx-settings-card" id="sleep-blocker-card" data-collapsed="true">
          <button id="btn-collapse-sleep-blocker" class="ctx-settings-card-hdr ctx-settings-card-toggle" type="button" aria-expanded="false" aria-controls="sleep-blocker-body">
            <span class="ctx-settings-card-title" data-i18n="sleepBlocker.title">🌙 防休眠与熄屏</span>
            <span class="ctx-settings-card-hdr-right">
              <span id="sleep-blocker-badge" class="key-pill pill-muted">读取中…</span>
              <span class="ctx-settings-card-chevron" aria-hidden="true">▾</span>
            </span>
          </button>
          <div id="sleep-blocker-body" class="ctx-settings-card-body" hidden>
            <div class="ctx-settings-card-desc" data-i18n="sleepBlocker.desc">优化原生「保持电脑处于唤醒状态」：默认仅防系统休眠并允许自动熄屏；需要长时间桌面操控（Computer Use）时可开启保持常亮，即时生效无需重启。</div>
            <label class="ctx-toggle-row" for="btn-toggle-keep-display-awake">
              <span class="ctx-toggle-row-text">
                <span class="ctx-toggle-row-title" data-i18n="sleepBlocker.keepDisplayAwake">防休眠时保持屏幕常亮</span>
                <span class="ctx-toggle-row-sub" data-i18n="sleepBlocker.keepDisplayAwakeSub">默认关闭（允许自动熄屏，仅防系统休眠）；开启后恢复官方常亮模式</span>
              </span>
              <button id="btn-toggle-keep-display-awake" class="ctx-switch" type="button" role="switch" aria-checked="false" data-checked="false" aria-label="防休眠时保持屏幕常亮" data-i18n-aria="sleepBlocker.keepDisplayAwake" disabled>
                <span class="ctx-switch-thumb"></span>
              </button>
            </label>
            <div id="sleep-blocker-status-note" class="ctx-client-lang-note" role="status">—</div>
          </div>
        </div>

        <div class="ctx-settings-card" id="network-settings-card" data-collapsed="true">
          <button id="btn-collapse-network-settings" class="ctx-settings-card-hdr ctx-settings-card-toggle" type="button" aria-expanded="false" aria-controls="network-settings-body">
            <span class="ctx-settings-card-title" data-i18n="network.title">🌐 网络代理</span>
            <span class="ctx-settings-card-hdr-right">
              <span id="network-settings-badge" class="key-pill pill-muted" data-i18n="settings.common.reading">读取中…</span>
              <span class="ctx-settings-card-chevron" aria-hidden="true">▾</span>
            </span>
          </button>
          <div id="network-settings-body" class="ctx-settings-card-body" hidden>
            <div class="ctx-settings-card-desc" data-i18n="network.desc">为客户端和后台模型服务设置代理。保存后重启生效，后续从 Dock 或 Finder 打开时自动使用。</div>
            <label class="ctx-toggle-row" for="network-enabled">
              <span class="ctx-toggle-row-text">
                <span class="ctx-toggle-row-title" data-i18n="network.enable">启用自定义代理</span>
                <span class="ctx-toggle-row-sub" data-i18n="network.offNote">关闭时沿用外部代理配置。</span>
              </span>
              <button id="network-enabled" class="ctx-switch" type="button" role="switch" aria-checked="false" data-checked="false" aria-label="启用自定义代理" data-i18n-aria="network.enable" disabled><span class="ctx-switch-thumb"></span></button>
            </label>
            <label class="network-address-label" for="network-address" data-i18n="network.address">HTTP 代理地址</label>
            <input id="network-address" class="network-address-input" type="url" placeholder="http://127.0.0.1:7897" spellcheck="false" autocomplete="off" disabled />
            <div class="ctx-settings-card-actions">
              <button id="network-save" class="unlock-btn unlock-btn-primary" type="button" data-i18n="network.save" disabled>保存设置</button>
              <button id="network-restart" class="unlock-btn unlock-btn-secondary" type="button" data-i18n="network.restart" hidden>立即重启</button>
            </div>
            <div id="network-result" class="ctx-client-lang-note" role="status" hidden></div>
          </div>
        </div>

        <!-- 1. 客户端界面语言 (哈基米) -->
        <div class="ctx-settings-card" id="client-lang-card" data-collapsed="true">
          <button id="btn-collapse-client-lang" class="ctx-settings-card-hdr ctx-settings-card-toggle" type="button" aria-expanded="false" aria-controls="client-lang-body">
            <span class="ctx-settings-card-title" data-i18n="settings.clientLang.title">🖥️ 客户端界面语言（哈基米）</span>
            <span class="ctx-settings-card-hdr-right">
              <span id="chinese-badge" class="key-pill pill-muted" data-i18n="settings.common.reading">读取中…</span>
              <span class="ctx-settings-card-chevron" aria-hidden="true">▾</span>
            </span>
          </button>
          <div id="client-lang-body" class="ctx-settings-card-body" hidden>
            <div id="chinese-status-desc" class="ctx-settings-card-desc" data-i18n="settings.clientLang.detecting">正在检测桌面端汉化运行状态…</div>
            <div class="ctx-segmented ctx-lang-segmented" id="client-lang-segmented" role="group" aria-label="客户端界面语言" data-i18n-aria="settings.clientLang.aria">
              <button id="btn-client-lang-zh-CN" class="ctx-seg-btn" type="button" data-client-lang="zh-CN">简体中文</button>
              <button id="btn-client-lang-en" class="ctx-seg-btn" type="button" data-client-lang="en">English</button>
            </div>
            <div id="client-lang-license-note" class="ctx-client-lang-note" data-i18n="settings.clientLang.licenseNote">说明：此设置控制桌面端壳层，与顶部插件面板语言相互独立。切换客户端语言在保存后需重启客户端完全生效。</div>
            <div class="ctx-settings-card-actions">
              <button id="btn-toggle-chinese-module" class="unlock-btn unlock-btn-primary" type="button" data-i18n="settings.clientLang.toggle">切换汉化状态</button>
              <button id="btn-client-lang-restart" class="unlock-btn unlock-btn-secondary" type="button" hidden data-i18n="models.restartBtn">重启客户端使设置生效</button>
            </div>
            <div id="client-lang-result" class="unlock-result-box" style="display:none;">
              <div id="client-lang-result-text" class="unlock-result-text"></div>
            </div>
          </div>
        </div>

        <!-- 2. agy CLI 地区解锁 -->
        <div class="ctx-settings-card" id="cli-unlock-card" data-collapsed="true">
          <button id="btn-collapse-cli-unlock" class="ctx-settings-card-hdr ctx-settings-card-toggle" type="button" aria-expanded="false" aria-controls="cli-unlock-body">
            <span class="ctx-settings-card-title" data-i18n="settings.cliUnlock.title">⌨️ agy CLI 地区解锁</span>
            <span class="ctx-settings-card-hdr-right">
              <span id="cli-unlock-badge" class="key-pill pill-muted" data-i18n="settings.common.reading">读取中…</span>
              <span class="ctx-settings-card-chevron" aria-hidden="true">▾</span>
            </span>
          </button>
          <div id="cli-unlock-body" class="ctx-settings-card-body" hidden>
            <div id="cli-unlock-desc" class="ctx-settings-card-desc" data-i18n="settings.cliUnlock.desc">检测本机 agy 命令行二进制，应用账号地区解锁补丁并自动完成签名校验。</div>
            <div id="cli-unlock-meta" class="ctx-client-lang-note">—</div>
            <div class="ctx-settings-card-actions">
              <button id="btn-cli-unlock-apply" class="unlock-btn unlock-btn-primary" type="button" data-i18n="settings.cliUnlock.applyBtn">一键应用 agy CLI 地区解锁</button>
              <button id="btn-cli-unlock-refresh" class="unlock-btn unlock-btn-secondary" type="button" data-i18n="models.btn.refreshStatus">刷新状态</button>
            </div>
            <div id="cli-unlock-result" class="unlock-result-box" style="display:none;">
              <div id="cli-unlock-result-text" class="unlock-result-text"></div>
            </div>
          </div>
        </div>

        <!-- 3. 多账号快捷冷切换（macOS 系统钥匙串） -->
        <div class="ctx-settings-card" id="accounts-settings-card" data-collapsed="true" hidden>
          <button id="btn-collapse-accounts-settings" class="ctx-settings-card-hdr ctx-settings-card-toggle" type="button" aria-expanded="false" aria-controls="accounts-settings-body">
            <span class="ctx-settings-card-title" data-i18n="accounts.settingsTitle">👤 多账号冷切换（钥匙串）</span>
            <span class="ctx-settings-card-hdr-right">
              <span id="accounts-settings-badge" class="key-pill pill-muted">0</span>
              <span class="ctx-settings-card-chevron" aria-hidden="true">▾</span>
            </span>
          </button>
          <div id="accounts-settings-body" class="ctx-settings-card-body" hidden>
            <div class="ctx-settings-card-desc" data-i18n="accounts.settingsDesc">仅在 macOS 系统钥匙串内搬运登录快照（零明文落盘），切号时通过外部接力进程全冷停重启以防串号，并保留共享历史对话；添加新账号前自动备份当前账号且不吊销原 Token。</div>
            <div id="accounts-settings-summary" class="ctx-client-lang-note">—</div>
            <div id="accounts-settings-list" class="acc-settings-list"></div>
            <div class="ctx-settings-card-actions">
              <button id="btn-accounts-settings-save" class="unlock-btn unlock-btn-primary" type="button" data-i18n="accounts.saveCurrent">保存当前</button>
              <button id="btn-accounts-settings-add" class="unlock-btn unlock-btn-secondary" type="button" aria-expanded="false" aria-controls="accounts-settings-add-confirm" data-i18n="accounts.addBtn">+ 添加新账号</button>
              <button id="btn-accounts-settings-refresh" class="unlock-btn unlock-btn-secondary" type="button" data-i18n="models.btn.refreshStatus">刷新状态</button>
            </div>
            <div id="accounts-settings-add-confirm" class="acc-settings-confirm" hidden>
              <div id="accounts-settings-add-confirm-text" class="acc-settings-confirm-text" data-i18n="accounts.addConfirmText">将先自动备份当前账号至系统钥匙串，再重启并清除本地活动凭据以进入官方登录页（不会吊销原账号 Token，历史对话保持共享）。</div>
              <div class="acc-settings-confirm-actions">
                <button id="btn-accounts-settings-add-cancel" class="unlock-btn unlock-btn-secondary acc-settings-mini-btn" type="button" data-i18n="accounts.cancel">取消</button>
                <button id="btn-accounts-settings-add-go" class="unlock-btn unlock-btn-primary acc-settings-mini-btn" type="button" data-i18n="accounts.addConfirmGo">备份并重启登录</button>
              </div>
            </div>
            <div id="accounts-settings-result" class="unlock-result-box" style="display:none;">
              <div id="accounts-settings-result-text" class="unlock-result-text"></div>
            </div>
          </div>
        </div>

        <!-- 4. 应用图标自定义（哈基米） -->
        <div class="ctx-settings-card" id="hakimi-icon-card" data-collapsed="true" hidden>
          <button id="btn-collapse-hakimi-icon" class="ctx-settings-card-hdr ctx-settings-card-toggle" type="button" aria-expanded="false" aria-controls="hakimi-icon-body">
            <span class="ctx-settings-card-title" data-i18n="icon.card.title">🖼️ 应用图标（哈基米）</span>
            <span class="ctx-settings-card-hdr-right">
              <span id="hakimi-icon-badge" class="key-pill pill-muted" data-i18n="settings.common.reading">读取中…</span>
              <span class="ctx-settings-card-chevron" aria-hidden="true">▾</span>
            </span>
          </button>
          <div id="hakimi-icon-body" class="ctx-settings-card-body" hidden>
            <div id="hakimi-icon-desc" class="ctx-settings-card-desc" data-i18n="icon.card.desc">选择或拖入本地图片（PNG / JPG / WebP / HEIC / ICNS）实时预览并替换 哈基米.app 图标；在沙盒完成签名校验后再原子冷替换重启，后续自动升级会自动沿用。</div>
            <div id="hakimi-icon-dropzone" class="hakimi-icon-preview-row" role="region" aria-label="应用图标预览与拖放区" data-i18n-aria="icon.dropzoneAria">
              <div class="hakimi-icon-tiles">
                <div class="hakimi-icon-tile-group">
                  <button id="btn-hakimi-icon-tile-pick" class="hakimi-icon-tile" type="button" title="点击选择图片或拖入图片文件" data-i18n-title="icon.tilePickTitle">
                    <img id="hakimi-icon-cur-img" class="hakimi-icon-img" alt="" hidden />
                    <span id="hakimi-icon-cur-empty" class="hakimi-icon-empty">🖼️</span>
                  </button>
                  <span class="hakimi-icon-tile-cap" data-i18n="icon.cap.current">当前</span>
                </div>
                <span id="hakimi-icon-arrow" class="hakimi-icon-arrow" hidden aria-hidden="true">→</span>
                <div id="hakimi-icon-next-wrap" class="hakimi-icon-tile-group" hidden>
                  <div class="hakimi-icon-tile hakimi-icon-tile-next">
                    <img id="hakimi-icon-next-img" class="hakimi-icon-img" alt="" hidden />
                    <span id="hakimi-icon-next-empty" class="hakimi-icon-empty">…</span>
                  </div>
                  <span class="hakimi-icon-tile-cap" data-i18n="icon.cap.preview">新图标</span>
                </div>
              </div>
              <div class="hakimi-icon-meta-col">
                <div id="hakimi-icon-meta" class="hakimi-icon-meta">—</div>
                <label id="hakimi-icon-mask-wrap" class="hakimi-icon-mask-toggle" hidden>
                  <input id="chk-hakimi-icon-mask" type="checkbox" checked />
                  <span data-i18n="icon.maskLabel">自动添加 macOS 圆角留白遮罩</span>
                </label>
              </div>
            </div>
            <div class="ctx-settings-card-actions">
              <button id="btn-hakimi-icon-pick" class="unlock-btn unlock-btn-primary" type="button" data-i18n="icon.btn.pick">选择图片…</button>
              <button id="btn-hakimi-icon-apply" class="unlock-btn unlock-btn-upgrade" type="button" hidden data-i18n="icon.btn.apply">应用并重启生效</button>
              <button id="btn-hakimi-icon-clear" class="unlock-btn unlock-btn-secondary" type="button" hidden data-i18n="icon.btn.clear">取消选择</button>
              <button id="btn-hakimi-icon-restore" class="unlock-btn unlock-btn-secondary" type="button" hidden data-i18n="icon.btn.restore">恢复默认图标</button>
            </div>
            <div id="hakimi-icon-result" class="unlock-result-box" style="display:none;">
              <div id="hakimi-icon-result-text" class="unlock-result-text"></div>
            </div>
          </div>
        </div>

        <!-- 5. 会话快捷按钮显示（归档 / 置顶防误触） -->
        <div class="ctx-settings-card" id="conv-actions-card" data-collapsed="true">
          <button id="btn-collapse-conv-actions" class="ctx-settings-card-hdr ctx-settings-card-toggle" type="button" aria-expanded="false" aria-controls="conv-actions-body">
            <span class="ctx-settings-card-title" data-i18n="settings.convActions.title">🔘 会话快捷按钮显示</span>
            <span class="ctx-settings-card-hdr-right">
              <span id="conv-actions-badge" class="key-pill pill-muted" data-i18n="settings.convActions.badgeAllShown">全部显示</span>
              <span class="ctx-settings-card-chevron" aria-hidden="true">▾</span>
            </span>
          </button>
          <div id="conv-actions-body" class="ctx-settings-card-body" hidden>
            <div class="ctx-settings-card-desc" data-i18n="settings.convActions.desc">分别控制左侧边栏会话行外露的归档、置顶图标按钮显示，防止误触；隐藏后仍可在右侧「⋮」菜单或右键菜单中操作，实时生效无需重启。</div>
            <div class="ctx-toggle-list">
              <label class="ctx-toggle-row" for="btn-toggle-archive-visibility">
                <span class="ctx-toggle-row-text">
                  <span class="ctx-toggle-row-title" data-i18n="settings.convActions.archiveTitle">显示归档按钮</span>
                  <span class="ctx-toggle-row-sub" data-i18n="settings.convActions.archiveSub">关闭后隐藏侧边栏会话行外露的归档图标，避免点击或悬停时误触归档</span>
                </span>
                <button id="btn-toggle-archive-visibility" class="ctx-switch" type="button" role="switch" aria-checked="true" data-checked="true" data-i18n-aria="settings.convActions.archiveTitle">
                  <span class="ctx-switch-thumb"></span>
                </button>
              </label>
              <label class="ctx-toggle-row" for="btn-toggle-pin-visibility">
                <span class="ctx-toggle-row-text">
                  <span class="ctx-toggle-row-title" data-i18n="settings.convActions.pinTitle">显示置顶按钮</span>
                  <span class="ctx-toggle-row-sub" data-i18n="settings.convActions.pinSub">关闭后隐藏侧边栏会话行外露的置顶图标，界面更清爽</span>
                </span>
                <button id="btn-toggle-pin-visibility" class="ctx-switch" type="button" role="switch" aria-checked="true" data-checked="true" data-i18n-aria="settings.convActions.pinTitle">
                  <span class="ctx-switch-thumb"></span>
                </button>
              </label>
            </div>
          </div>
        </div>

        <!-- 5.6 拼车本机占比显示开关（默认关闭，拼车用户按需开启） -->
        <div class="ctx-settings-card" id="quota-share-settings-card" data-collapsed="true">
          <button id="btn-collapse-quota-share" class="ctx-settings-card-hdr ctx-settings-card-toggle" type="button" aria-expanded="false" aria-controls="quota-share-settings-body">
            <span class="ctx-settings-card-title" data-i18n="settings.quotaShare.title">🚗 拼车本机占比</span>
            <span class="ctx-settings-card-hdr-right">
              <span id="quota-share-settings-badge" class="key-pill pill-muted" data-i18n="settings.quotaShare.badgeOff">已关闭</span>
              <span class="ctx-settings-card-chevron" aria-hidden="true">▾</span>
            </span>
          </button>
          <div id="quota-share-settings-body" class="ctx-settings-card-body" hidden>
            <label class="ctx-toggle-row" for="btn-toggle-quota-local-share">
              <span class="ctx-toggle-row-text">
                <span class="ctx-toggle-row-title" data-i18n="settings.quotaShare.toggleTitle">显示本轮本机占比与预警</span>
                <span class="ctx-toggle-row-sub" data-i18n="settings.quotaShare.toggleSub">默认关闭；多人拼车时开启，可在左下角额度卡片与 Token 面板查看本机占比、设置预警并一键复制</span>
              </span>
              <button id="btn-toggle-quota-local-share" class="ctx-switch" type="button" role="switch" aria-checked="false" data-checked="false" data-i18n-aria="settings.quotaShare.toggleTitle">
                <span class="ctx-switch-thumb"></span>
              </button>
            </label>
          </div>
        </div>

        <!-- 保留：兼容隐藏旧中文折叠触发节点 -->
        <div id="chinese-i18n-drawer" hidden>
          <button id="btn-toggle-chinese" type="button" hidden></button>
          <div id="chinese-drawer-body" style="display:none;"><span id="chinese-drawer-arrow"></span></div>
        </div>

        <!-- 6. 面板背景与指标颜色自定义 -->
        <div class="ctx-settings-card ctx-settings-color-card" id="color-settings-card">
          <button id="btn-toggle-colors" class="ctx-settings-card-hdr ctx-settings-card-toggle" aria-expanded="false" aria-controls="color-drawer-body" type="button">
            <span class="ctx-settings-card-title" data-i18n="settings.colors.title">🎨 指标与背景颜色自定义（默认跟随主题）</span>
            <span class="ctx-settings-card-hdr-right">
              <span id="color-drawer-arrow" class="drawer-arrow" data-i18n="drawer.expandSettings">▼ 展开设置</span>
            </span>
          </button>
          <div id="color-drawer-body" class="ctx-settings-card-body drawer-body" style="display:none;">
            <div class="color-grid">
              <div class="color-item" style="grid-column:1 / -1">
                <span class="color-item-lbl" data-i18n="settings.colors.panelBg">面板与菜单统一背景色（0级跟随 / 自定义）</span>
                <div class="color-item-ctrls">
                  <input id="color-panelBg" class="color-picker" type="color" value="#181818" data-i18n-aria="settings.colors.panelBg" aria-label="面板背景色" />
                  <button id="swatch-panelBg" class="color-swatch-btn" type="button" data-color-slot="panelBg" data-color-label="面板与菜单背景色" data-i18n-title="colors.swatchTitle" title="点击打开颜色选取器"></button>
                  <button id="reset-panelBg" class="color-reset-btn" type="button" data-mode="auto" data-i18n="colors.followTheme">跟随主题</button>
                </div>
              </div>
              <div class="color-item">
                <span class="color-item-lbl" data-i18n="settings.colors.ringUsed">圆环已用部分</span>
                <div class="color-item-ctrls">
                  <input id="color-ringUsed" class="color-picker" type="color" value="#e6e6eb" data-i18n-aria="settings.colors.ringUsed" aria-label="上下文圆环已用部分颜色" />
                  <button id="swatch-ringUsed" class="color-swatch-btn" type="button" data-color-slot="ringUsed" data-color-label="圆环已用部分" data-i18n-title="colors.swatchTitle" title="点击打开颜色选取器"></button>
                  <button id="reset-ringUsed" class="color-reset-btn" type="button" data-mode="auto" data-i18n="colors.followTheme">跟随主题</button>
                </div>
              </div>
              <div class="color-item">
                <span class="color-item-lbl" data-i18n="settings.colors.ringTrack">圆环轨道</span>
                <div class="color-item-ctrls">
                  <input id="color-ringTrack" class="color-picker" type="color" value="#52525b" data-i18n-aria="settings.colors.ringTrack" aria-label="圆环轨道颜色" />
                  <button id="swatch-ringTrack" class="color-swatch-btn" type="button" data-color-slot="ringTrack" data-color-label="圆环轨道" data-i18n-title="colors.swatchTitle" title="点击打开颜色选取器"></button>
                  <button id="reset-ringTrack" class="color-reset-btn" type="button" data-mode="auto" data-i18n="colors.followTheme">跟随主题</button>
                </div>
              </div>
              <div class="color-item">
                <span class="color-item-lbl" data-i18n="settings.colors.contextText">上下文用量文字</span>
                <div class="color-item-ctrls">
                  <input id="color-contextText" class="color-picker" type="color" value="#ececef" data-i18n-aria="settings.colors.contextText" aria-label="上下文用量文字颜色" />
                  <button id="swatch-contextText" class="color-swatch-btn" type="button" data-color-slot="contextText" data-color-label="上下文用量文字" data-i18n-title="colors.swatchTitle" title="点击打开颜色选取器"></button>
                  <button id="reset-contextText" class="color-reset-btn" type="button" data-mode="auto" data-i18n="colors.followTheme">跟随主题</button>
                </div>
              </div>
              <div class="color-item">
                <span class="color-item-lbl" data-i18n="settings.colors.speedText">输出速度</span>
                <div class="color-item-ctrls">
                  <input id="color-speedText" class="color-picker" type="color" value="#38bdf8" data-i18n-aria="settings.colors.speedText" aria-label="输出速度颜色" />
                  <button id="swatch-speedText" class="color-swatch-btn" type="button" data-color-slot="speedText" data-color-label="输出速度" data-i18n-title="colors.swatchTitle" title="点击打开颜色选取器"></button>
                  <button id="reset-speedText" class="color-reset-btn" type="button" data-mode="auto" data-i18n="colors.followTheme">跟随主题</button>
                </div>
              </div>
              <div class="color-item">
                <span class="color-item-lbl" data-i18n="settings.colors.cacheText">缓存命中率</span>
                <div class="color-item-ctrls">
                  <input id="color-cacheText" class="color-picker" type="color" value="#34d399" data-i18n-aria="settings.colors.cacheText" aria-label="缓存命中率颜色" />
                  <button id="swatch-cacheText" class="color-swatch-btn" type="button" data-color-slot="cacheText" data-color-label="缓存命中率" data-i18n-color-label="settings.colors.cacheText" data-i18n-title="colors.swatchTitle" title="点击打开颜色选取器"></button>
                  <button id="reset-cacheText" class="color-reset-btn" type="button" data-mode="auto" data-i18n="colors.followTheme">跟随主题</button>
                </div>
              </div>
              <div class="color-item">
                <span class="color-item-lbl" data-i18n="settings.colors.tokenTotal">累计 token 用量</span>
                <div class="color-item-ctrls">
                  <input id="color-tokenTotal" class="color-picker" type="color" value="#c084fc" data-i18n-aria="settings.colors.tokenTotal" aria-label="累计 token 用量颜色" />
                  <button id="swatch-tokenTotal" class="color-swatch-btn" type="button" data-color-slot="tokenTotal" data-color-label="累计 token 用量" data-i18n-title="colors.swatchTitle" title="点击打开颜色选取器"></button>
                  <button id="reset-tokenTotal" class="color-reset-btn" type="button" data-mode="auto" data-i18n="colors.followTheme">跟随主题</button>
                </div>
              </div>
              <div class="color-item">
                <span class="color-item-lbl" data-i18n="settings.colors.tokenAccent">其他 token 指标</span>
                <div class="color-item-ctrls">
                  <input id="color-tokenAccent" class="color-picker" type="color" value="#a78bfa" data-i18n-aria="settings.colors.tokenAccent" aria-label="其他 token 指标颜色" />
                  <button id="swatch-tokenAccent" class="color-swatch-btn" type="button" data-color-slot="tokenAccent" data-color-label="其他 token 指标" data-i18n-title="colors.swatchTitle" title="点击打开颜色选取器"></button>
                  <button id="reset-tokenAccent" class="color-reset-btn" type="button" data-mode="auto" data-i18n="colors.followTheme">跟随主题</button>
                </div>
              </div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:7px">
              <span style="font-size:10.5px;color:var(--ag-text-muted)" data-i18n="settings.colors.note">注：高占用与超限告警色独立保留，不被常态颜色覆盖。</span>
              <button id="reset-all-colors" class="color-reset-btn" type="button" data-i18n="settings.colors.resetAll">全部恢复跟随主题</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 全局统一居中重启确认模态弹窗（立即可见，支持顶部、底部与配置区所有重启入口） -->
    <div id="global-restart-modal" class="ag-modal-overlay" hidden role="dialog" aria-modal="true" aria-labelledby="modal-restart-title">
      <div class="ag-modal-card">
        <div id="modal-restart-title" class="ag-modal-title" data-i18n="models.restartConfirm.title">重启 Antigravity 客户端</div>
        <div id="modal-restart-text" class="ag-modal-body" data-i18n="models.restartConfirm.text">重启会中断正在运行的任务。请先保存未保存的内容。</div>
        <div id="modal-restart-feedback" class="ag-modal-feedback" hidden></div>
        <div class="ag-modal-actions">
          <button id="btn-modal-restart-cancel" class="unlock-btn unlock-btn-secondary" type="button" data-i18n="models.restartConfirm.cancel">取消</button>
          <button id="btn-modal-restart-confirm" class="unlock-btn unlock-btn-primary" type="button" data-i18n="models.restartConfirm.go">确认重启</button>
        </div>
      </div>
    </div>

    <!-- 哈基米冷切更新确认模态弹窗 -->
    <div id="hakimi-upgrade-modal" class="ag-modal-overlay" hidden role="dialog" aria-modal="true" aria-labelledby="modal-upgrade-title">
      <div class="ag-modal-card">
        <div id="modal-upgrade-title" class="ag-modal-title" data-i18n="upgrade.modal.title">重启并应用更新</div>
        <div id="modal-upgrade-body" class="ag-modal-body"></div>
        <div id="modal-upgrade-feedback" class="ag-modal-feedback" hidden></div>
        <div class="ag-modal-actions">
          <button id="btn-modal-upgrade-cancel" class="unlock-btn unlock-btn-secondary" type="button" data-i18n="models.restartConfirm.cancel">取消</button>
          <button id="btn-modal-upgrade-confirm" class="unlock-btn unlock-btn-upgrade" type="button" data-i18n="upgrade.btn.install">立即重启并更新</button>
        </div>
      </div>
    </div>

    <!-- 哈基米应用图标替换/恢复确认模态弹窗 -->
    <div id="hakimi-icon-modal" class="ag-modal-overlay" hidden role="dialog" aria-modal="true" aria-labelledby="modal-icon-title">
      <div class="ag-modal-card">
        <div id="modal-icon-title" class="ag-modal-title" data-i18n="icon.modal.applyTitle">替换应用图标并重启</div>
        <div class="hakimi-icon-modal-row">
          <div id="modal-icon-preview-box" class="hakimi-icon-tile hakimi-icon-tile-lg" hidden>
            <img id="modal-icon-preview-img" class="hakimi-icon-img" alt="" />
          </div>
          <div id="modal-icon-body" class="ag-modal-body"></div>
        </div>
        <div id="modal-icon-feedback" class="ag-modal-feedback" hidden></div>
        <div class="ag-modal-actions">
          <button id="btn-modal-icon-cancel" class="unlock-btn unlock-btn-secondary" type="button" data-i18n="models.restartConfirm.cancel">取消</button>
          <button id="btn-modal-icon-confirm" class="unlock-btn unlock-btn-upgrade" type="button" data-i18n="icon.btn.apply">应用并重启生效</button>
        </div>
      </div>
    </div>
  </section>

  <!-- 弹出式面板 2: Token 用量一览 (#panel-tokens, 730px) -->
  <section id="panel-tokens" class="ag-panel" popover="manual" hidden aria-label="Token 用量一览" data-i18n-aria="badge.tokens.aria">
    <div class="panel-header-bar">
      <div class="panel-title panel-title-tokens">
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ag-custom-token-accent,var(--ag-token-accent-default))"><path d="M3 13V9M8 13V4M13 13V7"></path></svg>
        <span id="panel-tokens-title" style="font-size:13px;font-weight:600;color:var(--ag-custom-token-accent,var(--ag-token-accent-default))" data-i18n="tokens.title">本机已记录用量</span>
      </div>
      <div class="panel-header-actions">
        <button id="btn-github-repo" class="panel-icon-btn" type="button" aria-label="打开 GitHub 仓库" data-i18n-aria="header.github.aria" title="打开 GitHub 仓库" data-i18n-title="header.github.aria">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"></path></svg>
        </button>
        <button id="btn-panel-tokens-palette" class="panel-icon-btn" type="button" aria-label="外观与调色设置" data-i18n-aria="header.palette.aria" title="外观与调色设置" data-i18n-title="header.palette.aria">🎨</button>
        <button id="theme-toggle-tokens" class="panel-icon-btn" type="button" aria-label="切换浅色/深色主题" data-i18n-aria="header.theme.aria" title="当前：跟随IDE（点击切换：浅色 / 深色 / 自动）" data-i18n-title="header.theme.title">🌓</button>
        <button id="close-tokens" class="panel-icon-btn" type="button" aria-label="收起详情" data-i18n-aria="header.close.aria">×</button>
      </div>
    </div>

    <div id="view-tokens">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px">
        <div class="source-switch-bar">
          <span style="font-size:10.5px;color:var(--ag-text-muted);padding:0 4px" data-i18n="tokens.sourceLabel">来源:</span>
          <button id="src-tab-all" class="switch-pill-btn active" type="button" data-i18n="tokens.src.all">全部</button>
          <button id="src-tab-desktop" class="switch-pill-btn" type="button" data-i18n="tokens.src.desktop">桌面端</button>
          <button id="src-tab-cli" class="switch-pill-btn" type="button" data-i18n="tokens.src.cli">CLI</button>
        </div>
      </div>

      <!-- 账号套餐状态摘要行 -->
      <div id="plan-summary-bar" class="plan-summary-bar">
        <div class="plan-summary-badge" style="display:flex;align-items:center;gap:6px;flex:1;overflow:hidden">
          <span>💎</span>
          <span id="plan-summary-text" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Pro · ...</span>
        </div>
        <button id="btn-plan-detail-toggle" class="switch-pill-btn" type="button" style="padding:2px 6px;flex-shrink:0" data-i18n="plan.detail.toggleOpen">详情 ▼</button>
      </div>

      <!-- 套餐详情卡片（仅显示套餐与额度池状态，不含货币费率） -->
      <div id="plan-detail-card" class="plan-detail-card collapsible-pane" style="display:none">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--ag-border-subcard)">
          <div style="display:flex;align-items:center;gap:6px">
            <span style="font-size:11.5px;font-weight:600;color:var(--ag-text-primary)" data-i18n="plan.detail.title">💎 AI 订阅与额度详情</span>
          </div>
          <button id="btn-plan-detail-collapse-top" class="switch-pill-btn" type="button" style="padding:2px 8px;font-size:10.5px" data-i18n="plan.detail.toggleClose">详情收回 ▲</button>
        </div>
        <dl class="plan-detail-dl">
          <dt data-i18n="plan.dt.plan">当前套餐：</dt>
          <dd id="p-det-name" style="font-weight:600">Google AI Pro</dd>
          <dt data-i18n="plan.dt.account">当前账号：</dt>
          <dd id="p-det-account">—</dd>
          <dt data-i18n="plan.dt.promptCredits">Prompt 额度池：</dt>
          <dd id="p-det-prompt-credits"><span id="p-det-credits">—</span></dd>
          <dt data-i18n="plan.dt.flowCredits">Flow 额度池：</dt>
          <dd id="p-det-flow-credits">—</dd>
          <dt data-i18n="plan.dt.updated">状态更新时间：</dt>
          <dd id="p-det-time" style="font-size:11px;color:var(--ag-text-muted)">—</dd>
        </dl>

        <div style="display:flex;justify-content:flex-start;align-items:center;margin-top:8px;padding-top:6px;border-top:1px dashed var(--ag-border-subcard)">
          <button id="btn-plan-detail-collapse" class="switch-pill-btn" type="button" style="padding:3px 10px;font-size:11px" data-i18n="plan.detail.toggleClose">详情收回 ▲</button>
        </div>
      </div>

      <!-- 专属 Token 统计页（本轮周期对账、卡片统计、热力图与调色抽屉） -->
      <div id="tokens-main-view">
        <!-- 本轮重置周期本机占比卡片 -->
        <div id="quota-cycle-card" class="qc-card" hidden>
          <div class="qc-header">
            <span class="qc-title" data-i18n="qc.title">📊 本轮本机占比</span>
            <div class="qc-header-actions">
              <button id="btn-qc-copy" class="switch-pill-btn qc-btn" type="button" data-i18n="qc.btn.copy">复制</button>
              <button id="btn-qc-config" class="switch-pill-btn qc-btn" type="button" aria-expanded="false" data-i18n="qc.btn.config">预警/校准</button>
              <button id="btn-qc-reset-all" class="switch-pill-btn qc-btn" type="button" data-i18n="qc.btn.resetAll">重新计时</button>
            </div>
          </div>
          <div id="qc-feedback" class="qc-feedback" hidden role="status"></div>
          <div id="qc-groups" class="qc-groups"></div>
          <div id="qc-config-drawer" class="qc-config-drawer" hidden>
            <div class="qc-cfg-section">
              <div class="qc-cfg-head">
                <span class="qc-cfg-title" data-i18n="qc.cfg.groupsTitle">预警线与占比修正（选填，留空自动观测）</span>
              </div>
              <div id="qc-cfg-groups" class="qc-cfg-groups"></div>
            </div>
            <details class="qc-advanced-weights">
              <summary class="qc-advanced-summary" data-i18n="qc.cfg.advancedWeights">高级权重设置（默认 1 : 4 : 0.1）</summary>
              <div class="qc-weights-wrap">
                <div class="qc-weights-grid">
                  <label class="qc-field"><span data-i18n="qc.cfg.wInput">输入</span><input id="qc-w-input" class="qc-input" type="number" min="0" max="100" step="0.1" value="1" /></label>
                  <label class="qc-field"><span data-i18n="qc.cfg.wOutput">输出</span><input id="qc-w-output" class="qc-input" type="number" min="0" max="100" step="0.1" value="4" /></label>
                  <label class="qc-field"><span data-i18n="qc.cfg.wCache">缓存读</span><input id="qc-w-cache" class="qc-input" type="number" min="0" max="100" step="0.05" value="0.1" /></label>
                </div>
                <button id="btn-qc-reset-weights" class="qc-link-btn" type="button" data-i18n="qc.cfg.resetDefault">恢复默认</button>
              </div>
            </details>
            <div class="qc-cfg-footer">
              <button id="btn-qc-save-config" class="unlock-btn unlock-btn-primary qc-save-btn" type="button" data-i18n="qc.cfg.save">保存</button>
            </div>
          </div>
        </div>

        <div class="token-stat-cards" id="token-stat-cards">
          <div class="t-card">
            <div class="t-card-lbl"><span data-i18n="tokens.card.total">累计处理 Token</span><span style="color:var(--ag-custom-token-accent,var(--ag-token-accent-default))">Total</span></div>
            <div style="font-size:9.5px;color:var(--ag-text-muted);margin:-2px 0 4px" data-i18n="tokens.card.includeCache">含缓存读取</div>
            <div class="t-card-val" id="t-total-val">--</div>
            <div class="t-card-sub" id="t-total-sub" data-i18n="common.loading">读取中...</div>
          </div>
          <div class="t-card">
            <div class="t-card-lbl"><span data-i18n="tokens.card.today">今日使用</span><span style="color:var(--ag-custom-token-accent,#0284c7)">Today</span></div>
            <div class="t-card-val" id="t-today-val">--</div>
            <div class="t-card-sub" id="t-today-sub" data-i18n="common.loading">读取中...</div>
          </div>
          <div class="t-card">
            <div class="t-card-lbl"><span data-i18n="tokens.card.month">本月使用</span><span style="color:var(--ag-custom-token-accent,var(--ag-token-accent-default))">Month</span></div>
            <div class="t-card-val" id="t-month-val">--</div>
            <div class="t-card-sub" id="t-month-sub" data-i18n="common.loading">读取中...</div>
          </div>
          <div class="t-card">
            <div class="t-card-lbl"><span data-i18n="tokens.card.year">年度使用</span><span style="color:var(--ag-custom-token-accent,var(--ag-token-accent-default))">Year</span></div>
            <div class="t-card-val" id="t-year-val">--</div>
            <div class="t-card-sub" id="t-year-sub" data-i18n="common.loading">读取中...</div>
          </div>
        </div>

      <div class="heatmap-section">
        <div class="heat-header">
          <div class="heat-header-left">
            <div class="heat-title" data-i18n="tokens.heat.title">Token 活动</div>
            <span id="first-use-badge" class="first-use-badge" data-i18n="tokens.heat.firstUsePlaceholder">首次使用：--</span>
            <div class="heat-win-nav">
              <button id="h-page-prev" class="heat-nav-btn" type="button" title="查看更早的 12 个月窗口" data-i18n-title="tokens.heat.prevTitle" disabled>‹</button>
              <span id="h-win-range">--</span>
              <button id="h-page-next" class="heat-nav-btn" type="button" title="查看更新的 12 个月窗口" data-i18n-title="tokens.heat.nextTitle" disabled>›</button>
            </div>
          </div>
          <div class="heat-tabs" id="heat-tabs-bar" role="tablist" aria-label="热力图统计周期" data-i18n-aria="tokens.heat.tabsAria">
            <div class="heat-tab-thumb" id="heat-tab-thumb" aria-hidden="true"></div>
            <button class="heat-tab-btn active" id="h-tab-daily" role="tab" aria-selected="true" type="button" tabindex="0" data-i18n="tokens.heat.daily">每天</button>
            <button class="heat-tab-btn" id="h-tab-weekly" role="tab" aria-selected="false" type="button" tabindex="-1" data-i18n="tokens.heat.weekly">每周</button>
            <button class="heat-tab-btn" id="h-tab-monthly" role="tab" aria-selected="false" type="button" tabindex="-1" data-i18n="tokens.heat.monthly">每月</button>
            <button class="heat-tab-btn" id="h-tab-yearly" role="tab" aria-selected="false" type="button" tabindex="-1" data-i18n="tokens.heat.yearly">今年</button>
            <button class="heat-tab-btn" id="h-tab-cum" role="tab" aria-selected="false" type="button" tabindex="-1" data-i18n="tokens.heat.cum">累计总量</button>
          </div>
        </div>
        <div class="heat-scroll-box" id="h-scroll-box">
          <div id="h-daily-box">
            <div class="heat-grid-cols" id="h-grid-cols"></div>
            <div class="heat-months" id="h-months"></div>
          </div>
          <div id="h-weekly-box" style="display:none"></div>
          <div id="h-monthly-box" style="display:none"></div>
          <div id="h-yearly-box" style="display:none"></div>
          <div id="h-cum-box" style="display:none">
            <canvas id="h-cum-canvas"></canvas>
          </div>
        </div>
        <div id="h-summary-bar" class="heat-summary-bar">
          <div class="heat-sum-item">
            <span class="heat-sum-label" data-i18n="tokens.heat.sumTokens">区间合计:</span>
            <span id="h-sum-tokens" class="heat-sum-val">-- Tokens</span>
          </div>
          <div class="heat-sum-item">
            <span class="heat-sum-label" data-i18n="tokens.heat.sumDailyAvg">折合每天:</span>
            <span id="h-sum-daily-avg" class="heat-sum-val">0 Tokens</span>
          </div>
          <div class="heat-sum-item">
            <span class="heat-sum-label" data-i18n="tokens.heat.sumActiveAvg">活跃日均:</span>
            <span id="h-sum-active-avg" class="heat-sum-val" data-i18n="tokens.heat.activeAvgPlaceholder">0 Tokens (0天)</span>
          </div>
          <div class="heat-sum-item">
            <span class="heat-sum-label" data-i18n="tokens.heat.sumCacheRate">缓存命中:</span>
            <span id="h-sum-cache-rate" class="heat-sum-val">--%</span>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;font-size:11px;color:var(--ag-text-muted);flex-wrap:wrap;gap:6px">
          <span data-i18n="tokens.heat.tip">点击或悬浮格子查看当日详细 Token 构成</span>
          <div style="display:flex;align-items:center;gap:6px">
            <div id="heat-legend-scale" style="display:flex;align-items:center;gap:4px;cursor:pointer" title="点击任一色块单独修改该档位颜色，或点击文字展开设置" data-i18n-title="tokens.heat.legendTitle">
              <span data-i18n="tokens.heat.less">少</span>
              <button id="heat-leg-0" class="heat-leg-swatch" type="button" data-color-slot="heatLvl0" data-color-label="色阶第 1 档（少/无用量）" title="第 1 档（少/无用量）：点击单独修改此格颜色" data-i18n-title="colors.lvl0Title"></button>
              <button id="heat-leg-1" class="heat-leg-swatch" type="button" data-color-slot="heatLvl1" data-color-label="色阶第 2 档（低用量）" title="第 2 档（低用量）：点击单独修改此格颜色" data-i18n-title="colors.lvl1Title"></button>
              <button id="heat-leg-2" class="heat-leg-swatch" type="button" data-color-slot="heatLvl2" data-color-label="色阶第 3 档（中等用量）" title="第 3 档（中等用量）：点击单独修改此格颜色" data-i18n-title="colors.lvl2Title"></button>
              <button id="heat-leg-3" class="heat-leg-swatch" type="button" data-color-slot="heatLvl3" data-color-label="色阶第 4 档（高用量）" title="第 4 档（高用量）：点击单独修改此格颜色" data-i18n-title="colors.lvl3Title"></button>
              <button id="heat-leg-4" class="heat-leg-swatch" type="button" data-color-slot="heatLvl4" data-color-label="色阶第 5 档（多/峰值用量）" title="第 5 档（多/峰值用量）：点击单独修改此格颜色" data-i18n-title="colors.lvl4Title"></button>
              <span data-i18n="tokens.heat.more">多</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 二级交互折叠区（就近放置于面板 A 内部）：面板背景色 + 热力图 5 档色阶预设、5 档逐格独立自定义与两端插值自定义 -->
      <div class="tech-drawer" style="margin-top:2px">
        <button id="btn-toggle-token-colors" class="drawer-trigger" aria-expanded="false" type="button">
          <span class="drawer-trigger-left"><span data-i18n="tokens.colors.title">🎨 热力图色阶与面板外观自定义（默认跟随主题）</span></span>
          <span id="token-color-drawer-arrow" class="drawer-arrow" data-i18n="drawer.expandSettings">▼ 展开设置</span>
        </button>
        <div id="token-color-drawer-body" class="drawer-body" style="display:none;">
          <div class="heat-preset-bar">
            <span style="font-size:11px;color:var(--ag-text-secondary);font-weight:500" data-i18n="tokens.heat.presetLabel">5 档色阶预设：</span>
            <div class="heat-preset-group" id="heat-preset-group">
              <button class="heat-preset-btn" type="button" data-heat-preset="purple" data-active="true">
                <span class="heat-preset-dots"><i style="background:#27272a"></i><i style="background:#3f1e6b"></i><i style="background:#652ab7"></i><i style="background:#9053f8"></i><i style="background:#c084fc"></i></span>
                <span data-i18n="tokens.heat.presetPurple">紫色系</span>
              </button>
              <button class="heat-preset-btn" type="button" data-heat-preset="yellow" data-active="false">
                <span class="heat-preset-dots"><i style="background:#27272a"></i><i style="background:#713f12"></i><i style="background:#a16207"></i><i style="background:#eab308"></i><i style="background:#fde047"></i></span>
                <span data-i18n="tokens.heat.presetYellow">黄色系</span>
              </button>
              <button class="heat-preset-btn" type="button" data-heat-preset="green" data-active="false">
                <span class="heat-preset-dots"><i style="background:#27272a"></i><i style="background:#14532d"></i><i style="background:#15803d"></i><i style="background:#22c55e"></i><i style="background:#86efac"></i></span>
                <span data-i18n="tokens.heat.presetGreen">绿色系</span>
              </button>
              <button class="heat-preset-btn" type="button" data-heat-preset="blue" data-active="false">
                <span class="heat-preset-dots"><i style="background:#27272a"></i><i style="background:#1e3a8a"></i><i style="background:#1d4ed8"></i><i style="background:#3b82f6"></i><i style="background:#93c5fd"></i></span>
                <span data-i18n="tokens.heat.presetBlue">蓝色系</span>
              </button>
              <button class="heat-preset-btn" type="button" data-heat-preset="red" data-active="false">
                <span class="heat-preset-dots"><i style="background:#27272a"></i><i style="background:#7f1d1d"></i><i style="background:#b91c1c"></i><i style="background:#ef4444"></i><i style="background:#fca5a5"></i></span>
                <span data-i18n="tokens.heat.presetRed">红色系</span>
              </button>
            </div>
          </div>

          <div class="heat-lvl-custom-bar">
            <div class="heat-lvl-custom-hdr">
              <span style="font-size:11px;color:var(--ag-text-secondary);font-weight:500" data-i18n="tokens.heat.customTitle">5 档逐格独立自定义（点击任意一格或图例「少 ▢▢▢▢▢ 多」单独调色，可设 5 种不同颜色）：</span>
              <button id="reset-heat-lvls" class="color-reset-btn" type="button" data-i18n="tokens.heat.resetLvls">恢复 5 档预设</button>
            </div>
            <div class="heat-lvl-grid" id="heat-lvl-grid">
              <div class="heat-lvl-item">
                <span class="heat-lvl-lbl" data-i18n="tokens.heat.lvl0">1档 · 少/无</span>
                <div class="color-item-ctrls">
                  <input id="color-heatLvl0" class="color-picker" type="color" value="#27272a" aria-label="热力图第1档颜色" data-i18n-aria-label="tokens.heat.lvl0Aria" />
                  <button id="swatch-heatLvl0" class="color-swatch-btn" type="button" data-color-slot="heatLvl0" data-color-label="色阶第 1 档（少/无用量）" data-i18n-color-label="tokens.heat.lvl0Swatch"></button>
                  <button id="reset-heatLvl0" class="color-reset-btn" type="button" data-mode="auto" data-i18n="tokens.heat.btnPreset">预设</button>
                </div>
              </div>
              <div class="heat-lvl-item">
                <span class="heat-lvl-lbl" data-i18n="tokens.heat.lvl1">2档 · 低</span>
                <div class="color-item-ctrls">
                  <input id="color-heatLvl1" class="color-picker" type="color" value="#3f1e6b" aria-label="热力图第2档颜色" data-i18n-aria-label="tokens.heat.lvl1Aria" />
                  <button id="swatch-heatLvl1" class="color-swatch-btn" type="button" data-color-slot="heatLvl1" data-color-label="色阶第 2 档（低用量）" data-i18n-color-label="tokens.heat.lvl1Swatch"></button>
                  <button id="reset-heatLvl1" class="color-reset-btn" type="button" data-mode="auto" data-i18n="tokens.heat.btnPreset">预设</button>
                </div>
              </div>
              <div class="heat-lvl-item">
                <span class="heat-lvl-lbl" data-i18n="tokens.heat.lvl2">3档 · 中</span>
                <div class="color-item-ctrls">
                  <input id="color-heatLvl2" class="color-picker" type="color" value="#652ab7" aria-label="热力图第3档颜色" data-i18n-aria-label="tokens.heat.lvl2Aria" />
                  <button id="swatch-heatLvl2" class="color-swatch-btn" type="button" data-color-slot="heatLvl2" data-color-label="色阶第 3 档（中等用量）" data-i18n-color-label="tokens.heat.lvl2Swatch"></button>
                  <button id="reset-heatLvl2" class="color-reset-btn" type="button" data-mode="auto" data-i18n="tokens.heat.btnPreset">预设</button>
                </div>
              </div>
              <div class="heat-lvl-item">
                <span class="heat-lvl-lbl" data-i18n="tokens.heat.lvl3">4档 · 高</span>
                <div class="color-item-ctrls">
                  <input id="color-heatLvl3" class="color-picker" type="color" value="#9053f8" aria-label="热力图第4档颜色" data-i18n-aria-label="tokens.heat.lvl3Aria" />
                  <button id="swatch-heatLvl3" class="color-swatch-btn" type="button" data-color-slot="heatLvl3" data-color-label="色阶第 4 档（高用量）" data-i18n-color-label="tokens.heat.lvl3Swatch"></button>
                  <button id="reset-heatLvl3" class="color-reset-btn" type="button" data-mode="auto" data-i18n="tokens.heat.btnPreset">预设</button>
                </div>
              </div>
              <div class="heat-lvl-item">
                <span class="heat-lvl-lbl" data-i18n="tokens.heat.lvl4">5档 · 多/峰</span>
                <div class="color-item-ctrls">
                  <input id="color-heatLvl4" class="color-picker" type="color" value="#c084fc" aria-label="热力图第5档颜色" data-i18n-aria-label="tokens.heat.lvl4Aria" />
                  <button id="swatch-heatLvl4" class="color-swatch-btn" type="button" data-color-slot="heatLvl4" data-color-label="色阶第 5 档（多/峰值用量）" data-i18n-color-label="tokens.heat.lvl4Swatch"></button>
                  <button id="reset-heatLvl4" class="color-reset-btn" type="button" data-mode="auto" data-i18n="tokens.heat.btnPreset">预设</button>
                </div>
              </div>
            </div>
          </div>

          <div class="color-grid">
            <div class="color-item">
              <span class="color-item-lbl" data-i18n="tokens.heat.lowEnd">色阶「少」端颜色（自动插值）</span>
              <div class="color-item-ctrls">
                <input id="color-heatLow" class="color-picker" type="color" value="#27272a" aria-label="热力图少端颜色" data-i18n-aria-label="tokens.heat.lowEndAria" />
                <button id="swatch-heatLow" class="color-swatch-btn" type="button" data-color-slot="heatLow" data-color-label="热力图「少」端颜色" data-i18n-color-label="tokens.heat.lowEndSwatch"></button>
                <button id="reset-heatLow" class="color-reset-btn" type="button" data-mode="auto" data-i18n="tokens.heat.btnPreset">预设</button>
              </div>
            </div>
            <div class="color-item">
              <span class="color-item-lbl" data-i18n="tokens.heat.highEnd">色阶「多」端颜色（自动插值）</span>
              <div class="color-item-ctrls">
                <input id="color-heatHigh" class="color-picker" type="color" value="#c084fc" aria-label="热力图多端颜色" data-i18n-aria-label="tokens.heat.highEndAria" />
                <button id="swatch-heatHigh" class="color-swatch-btn" type="button" data-color-slot="heatHigh" data-color-label="热力图「多」端颜色" data-i18n-color-label="tokens.heat.highEndSwatch"></button>
                <button id="reset-heatHigh" class="color-reset-btn" type="button" data-mode="auto" data-i18n="tokens.heat.btnPreset">预设</button>
              </div>
            </div>
            <div class="color-item">
              <span class="color-item-lbl" data-i18n="tokens.heat.panelBg">面板与菜单统一背景色</span>
              <div class="color-item-ctrls">
                <button id="swatch-panelBg-tokens" class="color-swatch-btn" type="button" data-color-slot="panelBg" data-color-label="面板与菜单背景色" data-i18n-color-label="colors.panelBgSwatch"></button>
                <button id="reset-panelBg-tokens" class="color-reset-btn" type="button" data-mode="auto" data-i18n="tokens.colors.followTheme">跟随主题</button>
              </div>
            </div>
            <div class="color-item">
              <span class="color-item-lbl" data-i18n="tokens.heat.accentColors">累计与强调指标色</span>
              <div class="color-item-ctrls">
                <button id="swatch-tokenTotal-tokens" class="color-swatch-btn" type="button" data-color-slot="tokenTotal" data-color-label="累计 token 用量" data-i18n-color-label="tokens.heat.totalSwatch"></button>
                <button id="swatch-tokenAccent-tokens" class="color-swatch-btn" type="button" data-color-slot="tokenAccent" data-color-label="Token 强调色" data-i18n-color-label="tokens.heat.accentSwatch"></button>
                <button id="reset-all-colors-tokens" class="color-reset-btn" type="button" data-i18n="settings.colors.resetAll">全部恢复跟随主题</button>
              </div>
            </div>
          </div>
        </div>
      </div>
      </div><!-- end #tokens-main-view -->
    </div>
  </section>

  <!-- 自定义颜色选取器面板（替换系统原生取色器） -->
  <div id="color-picker-popover" popover="manual" hidden role="dialog" aria-label="颜色选取器" data-i18n-aria="cp.title">
    <div class="cp-header">
      <div class="cp-title">
        <span data-i18n="cp.title">🎨 颜色选取器</span>
        <span id="cp-target-name" class="cp-target-lbl"></span>
      </div>
      <button id="cp-close" class="panel-icon-btn" type="button" aria-label="关闭颜色选取器" data-i18n-aria="cp.closeAria">×</button>
    </div>
    <div class="cp-toolbar">
      <button id="cp-eyedropper" class="cp-eyedropper-btn" type="button" title="从屏幕吸取颜色" data-i18n-title="cp.eyedropperTitle" data-i18n="cp.eyedropper">🖊 取色</button>
      <div class="cp-presets" id="cp-presets">
        <button class="cp-preset-dot" type="button" data-cp-hex="#ef4444" style="background:#ef4444" title="#EF4444"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#f97316" style="background:#f97316" title="#F97316"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#eab308" style="background:#eab308" title="#EAB308"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#22c55e" style="background:#22c55e" title="#22C55E"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#06b6d4" style="background:#06b6d4" title="#06B6D4"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#3b82f6" style="background:#3b82f6" title="#3B82F6"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#a855f7" style="background:#a855f7" title="#A855F7"></button>
      </div>
    </div>
    <div class="cp-stage">
      <div id="cp-side-preview" class="cp-side-preview"></div>
      <div id="cp-sv-area" class="cp-sv-area">
        <div id="cp-sv-thumb" class="cp-sv-thumb"></div>
      </div>
    </div>
    <div id="cp-hue-wrap" class="cp-hue-wrap">
      <div id="cp-hue-thumb" class="cp-hue-thumb"></div>
    </div>
    <div class="cp-rows">
      <div class="cp-row">
        <span class="cp-fmt-lbl">HEX</span>
        <input id="cp-input-hex" class="cp-fmt-input" type="text" value="#652ab7" spellcheck="false" aria-label="HEX 色值输入" data-i18n-aria="cp.hexAria" />
        <button id="cp-copy-hex" class="cp-copy-btn" type="button" title="复制 HEX" data-i18n-title="cp.copyHex">📋</button>
      </div>
      <details class="cp-advanced-formats">
        <summary class="cp-fmt-summary" data-i18n="cp.moreFormats">更多格式 (RGB / HSL)</summary>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:6px">
          <div class="cp-row">
            <span class="cp-fmt-lbl">RGB</span>
            <input id="cp-input-rgb" class="cp-fmt-input" type="text" value="rgb(101, 42, 183)" spellcheck="false" aria-label="RGB 色值输入" data-i18n-aria="cp.rgbAria" />
            <button id="cp-copy-rgb" class="cp-copy-btn" type="button" title="复制 RGB" data-i18n-title="cp.copyRgb">📋</button>
          </div>
          <div class="cp-row">
            <span class="cp-fmt-lbl">HSL</span>
            <input id="cp-input-hsl" class="cp-fmt-input" type="text" value="hsl(265, 63%, 44%)" spellcheck="false" aria-label="HSL 色值输入" data-i18n-aria="cp.hslAria" />
            <button id="cp-copy-hsl" class="cp-copy-btn" type="button" title="复制 HSL" data-i18n-title="cp.copyHsl">📋</button>
          </div>
        </div>
      </details>
    </div>
    <div class="cp-footer">
      <span id="cp-status-msg" style="font-size:10.5px;color:var(--ag-text-muted)" data-i18n="cp.hint">支持直接输入或粘贴 HEX 色值</span>
      <button id="cp-reset-slot" class="color-reset-btn" type="button" data-i18n="cp.followTheme">跟随主题</button>
    </div>
  </div>

  <!-- 热力图浮动 Tooltip -->
  <div class="heat-popover" id="heat-pop" popover="manual">
    <div class="pop-date" id="heat-pop-date">10月24日</div>
    <div class="pop-val" id="heat-pop-val">2.47亿 个 Token</div>
    <div class="pop-det" id="heat-pop-det"></div>
  </div>
`;

  (document.body || document.documentElement).appendChild(host);
  const el = id => shadow.getElementById(id);
  // =========================================================================
  // 模块 0: 插件面板三语言国际化 (简体中文 / 繁體中文 / English)
  // =========================================================================
  const VALID_PANEL_LANGUAGES = new Set(['zh-CN', 'zh-TW', 'en']);
  let currentPanelLanguage = 'zh-CN';

  function normalizePanelLanguage(lang) {
    if (typeof lang !== 'string') return 'zh-CN';
    const trimmed = lang.trim();
    if (VALID_PANEL_LANGUAGES.has(trimmed)) return trimmed;
    const lower = trimmed.toLowerCase();
    if (lower === 'zh-tw' || lower === 'zh-hant' || lower === 'tw') return 'zh-TW';
    if (lower === 'en' || lower.startsWith('en-')) return 'en';
    return 'zh-CN';
  }

  function getPanelLanguage() {
    return currentPanelLanguage;
  }

  const PANEL_I18N = {
    // 顶部入口单元与气泡
    'badge.aria': { 'zh-CN': '会话与上下文统计', 'zh-TW': '工作階段與上下文統計', en: 'Session and context statistics' },
    'badge.reading': { 'zh-CN': '读取中…', 'zh-TW': '讀取中…', en: 'Loading…' },
    'badge.speed.aria': { 'zh-CN': '模型输出速度与耗时统计', 'zh-TW': '模型輸出速度與耗時統計', en: 'Model output speed and latency' },
    'badge.cache.aria': { 'zh-CN': '上下文缓存命中率统计', 'zh-TW': '上下文快取命中率統計', en: 'Context cache hit rate' },
    'badge.tokens.aria': { 'zh-CN': 'Token 用量一览', 'zh-TW': 'Token 用量一覽', en: 'Token usage overview' },
    'badge.overflow.aria': { 'zh-CN': '更多统计指标', 'zh-TW': '更多統計指標', en: 'More metrics' },
    'tip.title.default': { 'zh-CN': '上下文窗口：', 'zh-TW': '上下文視窗：', en: 'Context window:' },
    'tip.pct.notReady': { 'zh-CN': '数据尚未就绪', 'zh-TW': '資料尚未就緒', en: 'Data not ready' },
    'tip.detail.loading': { 'zh-CN': '正在读取当前会话上下文用量…', 'zh-TW': '正在讀取目前工作階段上下文用量…', en: 'Reading current session context usage…' },
    'overflow.aria': { 'zh-CN': '更多统计快捷菜单', 'zh-TW': '更多統計快捷選單', en: 'More metrics menu' },
    'overflow.speed': { 'zh-CN': '输出速度', 'zh-TW': '輸出速度', en: 'Output speed' },
    'overflow.cache': { 'zh-CN': '缓存命中率', 'zh-TW': '快取命中率', en: 'Cache hit rate' },
    'overflow.tokens': { 'zh-CN': 'Token 用量一览', 'zh-TW': 'Token 用量一覽', en: 'Token usage' },

    // 上下文面板头部与分页
    'panel.ctx.aria': { 'zh-CN': '会话与上下文详情', 'zh-TW': '工作階段與上下文詳情', en: 'Session & Context Details' },
    'panel.ctx.title': { 'zh-CN': '💬 当前会话上下文', 'zh-TW': '💬 目前工作階段上下文', en: '💬 Current Session Context' },
    'panel.ctx.viewModel': { 'zh-CN': '查看模型', 'zh-TW': '檢視模型', en: 'Model' },
    'panel.ctx.viewModelTitle': { 'zh-CN': '按厂商查看不同模型的上下文设置', 'zh-TW': '依廠商檢視不同模型的上下文設定', en: 'Inspect context settings by vendor and model' },
    'panel.ctx.loadingModels': { 'zh-CN': '正在读取模型…', 'zh-TW': '正在讀取模型…', en: 'Loading models…' },
    'panel.ctx.backCurrent': { 'zh-CN': '回到当前模型', 'zh-TW': '回到目前模型', en: 'Back to current' },
    'panel.ctx.backCurrentTitle': { 'zh-CN': '回到当前会话正在使用的模型', 'zh-TW': '回到目前工作階段正在使用的模型', en: 'Switch back to the active session model' },
    'header.settings.aria': { 'zh-CN': '打开设置', 'zh-TW': '開啟設定', en: 'Open settings' },
    'header.settings.title': { 'zh-CN': '设置（语言、标题与外观）', 'zh-TW': '設定（語言、標題與外觀）', en: 'Settings (Language, Titles & Appearance)' },
    'header.github.aria': { 'zh-CN': '打开 GitHub 仓库', 'zh-TW': '開啟 GitHub 儲存庫', en: 'Open GitHub repository' },
    'header.palette.aria': { 'zh-CN': '外观与调色设置', 'zh-TW': '外觀與調色設定', en: 'Appearance & color settings' },
    'header.close.aria': { 'zh-CN': '收起详情', 'zh-TW': '收起詳情', en: 'Close panel' },
    'tabs.aria': { 'zh-CN': '上下文面板分页', 'zh-TW': '上下文面板分頁', en: 'Context panel tabs' },
    'tab.session': { 'zh-CN': '当前会话', 'zh-TW': '目前工作階段', en: 'Session' },
    'tab.models': { 'zh-CN': '模型设置', 'zh-TW': '模型設定', en: 'Models' },
    'tab.speed': { 'zh-CN': '速度对比', 'zh-TW': '速度對比', en: 'Speed' },
    'tab.settings': { 'zh-CN': '配置', 'zh-TW': '配置', en: 'setting' },

    // 分页 1: 当前会话与版本同步提示
    'versionSync.mismatch': { 'zh-CN': '⚠️ 检测到官方 Antigravity 已更新至 v{officialVer}（当前哈基米基于 v{hakimiVer}）。如需同步新版底座，请运行：bash ./build-hakimi.sh', 'zh-TW': '⚠️ 偵測到官方 Antigravity 已更新至 v{officialVer}（目前哈基米基於 v{hakimiVer}）。如需同步新版底座，請執行：bash ./build-hakimi.sh', en: '⚠️ Official Antigravity updated to v{officialVer} (Hakimi is on v{hakimiVer}). Rebuild with: bash ./build-hakimi.sh' },
    'ssh.remote.contextBanner': {
      'zh-CN': '🌐 SSH 远端窗口（{host}）：远端 language_server 已在连接时自动应用地区解锁；客户端界面语言与 CLI 地区解锁设置仅作用于本机。',
      'zh-TW': '🌐 SSH 遠端視窗（{host}）：遠端 language_server 已在連線時自動套用地區解鎖；用戶端介面語言與 CLI 地區解鎖設定僅作用於本機。',
      en: '🌐 SSH Remote Window ({host}): Remote language_server region unlock is applied automatically on connect; client UI language and CLI region unlock settings apply locally.'
    },
    'ssh.remote.localRestartLsTitle': {
      'zh-CN': '仅重启本机 哈基米.app 语言服务（不影响已连接的 SSH 远端主机）',
      'zh-TW': '僅重啟本機 哈基米.app 語言服務（不影響已連線的 SSH 遠端主機）',
      en: 'Only restarts local 哈基米.app language_server (does not restart connected SSH remote host)'
    },
    'session.quick.compactBusy': { 'zh-CN': '⏳ 正在压缩…', 'zh-TW': '⏳ 正在壓縮…', en: '⏳ Compacting…' },
    'session.quick.compactDone': { 'zh-CN': '✔ 已向当前会话发送 /compact 指令，上下文即将更新。', 'zh-TW': '✔ 已向目前工作階段發送 /compact 指令，上下文即將更新。', en: '✔ Sent /compact command to active chat; context will refresh shortly.' },
    'session.quick.compactFail': { 'zh-CN': '✖ 触发压缩失败：{err}', 'zh-TW': '✖ 觸發壓縮失敗：{err}', en: '✖ Failed to trigger compact: {err}' },
    'session.quick.compactNoSession': { 'zh-CN': '请先打开一个对话会话并确保后台已就绪。', 'zh-TW': '請先開啟一個對話工作階段並確保後台已就緒。', en: 'Open an active chat and wait until backend is ready.' },
    'topbar.quick.compactTitle': { 'zh-CN': 'Compact 压缩上下文', 'zh-TW': 'Compact 壓縮上下文', en: 'Compact Context' },
    'topbar.quick.compactDesc': { 'zh-CN': '向当前会话发送 /compact，清理历史冗余释放空间', 'zh-TW': '向目前對話發送 /compact，清理歷史冗餘釋放空間', en: 'Send /compact to summarize chat history and free space' },
    'topbar.quick.compactBusyDesc': { 'zh-CN': '正在向当前会话发送 /compact 指令…', 'zh-TW': '正在向目前對話發送 /compact 指令…', en: 'Sending /compact command to active chat…' },
    'codeRun.run': { 'zh-CN': '运行', 'zh-TW': '執行', en: 'Run' },
    'codeRun.stop': { 'zh-CN': '停止', 'zh-TW': '停止', en: 'Stop' },
    'codeRun.rerun': { 'zh-CN': '重跑', 'zh-TW': '重跑', en: 'Rerun' },
    'codeRun.running': { 'zh-CN': '运行中…', 'zh-TW': '執行中…', en: 'Running…' },
    'codeRun.exitOk': { 'zh-CN': '完成 (0)', 'zh-TW': '完成 (0)', en: 'Done (0)' },
    'codeRun.exitFail': { 'zh-CN': '退出 ({code})', 'zh-TW': '退出 ({code})', en: 'Exit ({code})' },
    'codeRun.stopped': { 'zh-CN': '已停止', 'zh-TW': '已停止', en: 'Stopped' },
    'codeRun.timedOut': { 'zh-CN': '已超时终止', 'zh-TW': '已逾時終止', en: 'Timed out' },
    'codeRun.failedStart': { 'zh-CN': '执行失败', 'zh-TW': '執行失敗', en: 'Failed' },
    'codeRun.noOutput': { 'zh-CN': '（命令已成功执行，无输出内容）', 'zh-TW': '（指令已成功執行，無輸出內容）', en: '(Command succeeded with no output)' },
    'codeRun.emptyCommand': { 'zh-CN': '命令内容为空', 'zh-TW': '指令內容為空', en: 'Command is empty' },
    'codeRun.copyOutput': { 'zh-CN': '复制输出', 'zh-TW': '複製輸出', en: 'Copy' },
    'codeRun.copiedOutput': { 'zh-CN': '已复制', 'zh-TW': '已複製', en: 'Copied' },
    'codeRun.collapse': { 'zh-CN': '折叠', 'zh-TW': '折疊', en: 'Hide' },
    'codeRun.expand': { 'zh-CN': '展开', 'zh-TW': '展開', en: 'Show' },
    'codeRun.tipRun': { 'zh-CN': '点击直接运行（Shift+点击 / 右键：独立终端）', 'zh-TW': '點擊直接執行（Shift+點擊 / 右鍵：獨立終端）', en: 'Click to run (Shift+click / Right-click: External Terminal)' },
    'codeRun.tipRunWithCwd': { 'zh-CN': '直接运行 · 目录: {cwd}（Shift+点击 / 右键：独立终端）', 'zh-TW': '直接執行 · 目錄: {cwd}（Shift+點擊 / 右鍵：獨立終端）', en: 'Run in {cwd} (Shift+click / Right-click: External Terminal)' },
    'codeRun.tipStop': { 'zh-CN': '点击立即停止当前命令', 'zh-TW': '點擊立即停止目前指令', en: 'Click to stop running command' },
    'codeRun.launchedTerminal': { 'zh-CN': '已在独立终端启动', 'zh-TW': '已在獨立終端啟動', en: 'Launched in Terminal' },
    'codeRun.launchedTerminalNote': { 'zh-CN': '已在新打开的独立终端窗口中运行该命令。', 'zh-TW': '已在新開啟的獨立終端視窗中執行該指令。', en: 'Command launched in a separate Terminal window.' },
    'codeRun.menuInlineTitle': { 'zh-CN': '在此处直接运行', 'zh-TW': '在此處直接執行', en: 'Run Inline Here' },
    'codeRun.menuInlineDesc': { 'zh-CN': '在代码块下方实时显示输出（自动对齐当前工作区目录）', 'zh-TW': '在程式碼區塊下方即時顯示輸出（自動對齊目前工作區目錄）', en: 'Stream output right below this code block in workspace cwd' },
    'codeRun.menuTerminalTitle': { 'zh-CN': '在独立终端窗口运行', 'zh-TW': '在獨立終端視窗執行', en: 'Run in External Terminal' },
    'codeRun.menuTerminalDesc': { 'zh-CN': '适合 sudo、交互输入或会重启 哈基米.app 的脚本', 'zh-TW': '適合 sudo、互動輸入或會重啟 哈基米.app 的腳本', en: 'Best for sudo, interactive prompts, or app-restarting scripts' },
    'twp.aria': { 'zh-CN': '调整上下文窗口上限', 'zh-TW': '調整上下文視窗上限', en: 'Adjust context window limit' },
    'twp.tipTitle': { 'zh-CN': '上下文窗口（{cur}）', 'zh-TW': '上下文視窗（{cur}）', en: 'Context Window ({cur})' },
    'twp.tipDescUnified': { 'zh-CN': '全局统一 · 点击切换 512K / 1M / 动态', 'zh-TW': '全域統一 · 點擊切換 512K / 1M / 動態', en: 'All models · Click to switch 512K / 1M / Dynamic' },
    'twp.tipDescModel': { 'zh-CN': '{model} · 点击切换 512K / 1M / 动态', 'zh-TW': '{model} · 點擊切換 512K / 1M / 動態', en: '{model} · Click to switch 512K / 1M / Dynamic' },
    'twp.scopeUnified': { 'zh-CN': '作用域：全部模型统一', 'zh-TW': '作用域：全部模型統一', en: 'Scope: All Models' },
    'twp.scopeModel': { 'zh-CN': '当前：{model}', 'zh-TW': '目前：{model}', en: 'Model: {model}' },
    'twp.scopeModelPending': { 'zh-CN': '当前模型：待识别', 'zh-TW': '目前模型：待識別', en: 'Current Model: Detecting…' },
    'twp.switchToPerModel': { 'zh-CN': '切分模型', 'zh-TW': '切分模型', en: 'Per-Model' },
    'twp.switchToUnified': { 'zh-CN': '切统一', 'zh-TW': '切統一', en: 'Unified' },
    'twp.preset.default': { 'zh-CN': '默认', 'zh-TW': '預設', en: 'Default' },
    'twp.preset.dynamic': { 'zh-CN': '动态', 'zh-TW': '動態', en: 'Auto' },
    'twp.moreModels': { 'zh-CN': '⚙️ 自定义数值 / 管理全部模型 ›', 'zh-TW': '⚙️ 自訂數值 / 管理全部模型 ›', en: '⚙️ Custom Limit / All Models ›' },
    'twp.unconfirmedHint': { 'zh-CN': '暂未识别当前聊天模型，请先打开对话或点击下方管理全部模型。', 'zh-TW': '暫未識別目前聊天模型，請先開啟對話或點擊下方管理全部模型。', en: 'Active model not detected yet; open a chat or manage all models below.' },
    'twp.customActiveNote': { 'zh-CN': '当前自定义上限：{val}', 'zh-TW': '目前自訂上限：{val}', en: 'Custom limit active: {val}' },
    'twp.savedDone': { 'zh-CN': '✔ 已设为 {target}（下一条消息生效）', 'zh-TW': '✔ 已設為 {target}（下一則訊息生效）', en: '✔ Set to {target} (applies on next message)' },
    'twp.savedNeedRestart': { 'zh-CN': '✔ 已设为 {target} 并解锁底座，请重启客户端生效', 'zh-TW': '✔ 已設為 {target} 並解鎖底座，請重啟用戶端生效', en: '✔ Set to {target} & unlocked backend; restart client to apply' },
    'twp.saveFail': { 'zh-CN': '✖ 调整上限失败：{err}', 'zh-TW': '✖ 調整上限失敗：{err}', en: '✖ Failed to update limit: {err}' },
    'key.limitNextTip': { 'zh-CN': '当前轮次预算 {cur}，下一条消息将按 {next} 生效', 'zh-TW': '目前輪次預算 {cur}，下一則訊息將按 {next} 生效', en: 'Current turn budget {cur}; next message will use {next}' },
    'session.keySummary.title': { 'zh-CN': '⭐ 核心用量速览', 'zh-TW': '⭐ 核心用量速覽', en: '⭐ Context Summary' },
    'session.badge.reading': { 'zh-CN': '读取中', 'zh-TW': '讀取中', en: 'Loading' },
    'session.stat.used': { 'zh-CN': '当前已用', 'zh-TW': '目前已用', en: 'Used' },
    'session.stat.limit': { 'zh-CN': '预算上限', 'zh-TW': '預算上限', en: 'Budget Limit' },
    'session.stat.remaining': { 'zh-CN': '剩余可用', 'zh-TW': '剩餘可用', en: 'Remaining' },
    'session.keyTakeaway.loading': { 'zh-CN': '正在计算核心指标…', 'zh-TW': '正在計算核心指標…', en: 'Calculating key metrics…' },
    'session.speedSummary.title': { 'zh-CN': '⚡ 最新生成速度与耗时', 'zh-TW': '⚡ 最新生成速度與耗時', en: '⚡ Latest Speed & Latency' },
    'session.speed.pending': { 'zh-CN': '待生成', 'zh-TW': '待生成', en: 'Idle' },
    'session.speed.rate': { 'zh-CN': '输出速度', 'zh-TW': '輸出速度', en: 'Output Speed' },
    'session.speed.duration': { 'zh-CN': '生成耗时', 'zh-TW': '生成耗時', en: 'Duration' },
    'session.speed.ttft': { 'zh-CN': '首字延迟', 'zh-TW': '首字延遲', en: 'TTFT' },
    'session.speed.tokens': { 'zh-CN': '本次输出', 'zh-TW': '本次輸出', en: 'Output' },
    'session.speed.wait': { 'zh-CN': '等待首次模型输出产生速度统计…', 'zh-TW': '等待首次模型輸出產生速度統計…', en: 'Waiting for the first model response…' },
    'session.cacheSummary.title': { 'zh-CN': '♻️ 上下文缓存命中', 'zh-TW': '♻️ 上下文快取命中', en: '♻️ Context Cache Reuse' },
    'session.cache.pending': { 'zh-CN': '待统计', 'zh-TW': '待統計', en: 'Pending' },
    'session.cache.rate': { 'zh-CN': '本轮命中率', 'zh-TW': '本輪命中率', en: 'Turn Hit Rate' },
    'session.cache.read': { 'zh-CN': '缓存复用', 'zh-TW': '快取複用', en: 'Cache Read' },
    'session.cache.fresh': { 'zh-CN': '未缓存新增', 'zh-TW': '未快取新增', en: 'Uncached' },
    'session.cache.sessionRate': { 'zh-CN': '会话命中率', 'zh-TW': '工作階段命中率', en: 'Session Rate' },
    'session.cache.wait': { 'zh-CN': '等待请求返回输入与缓存复用统计…', 'zh-TW': '等待請求回傳輸入與快取複用統計…', en: 'Waiting for input and cache read token stats…' },
    'session.compact.title': { 'zh-CN': '上下文设置', 'zh-TW': '上下文設定', en: 'Context Settings' },
    'session.compact.scopeUnified': { 'zh-CN': '上下文上限 · 全局统一', 'zh-TW': '上下文上限 · 全域統一', en: 'Context Limit · All Models' },
    'session.compact.scopeModel': { 'zh-CN': '上下文上限 · {model}', 'zh-TW': '上下文上限 · {model}', en: 'Context Limit · {model}' },
    'session.compact.savedLabel': { 'zh-CN': '本模型已保存：', 'zh-TW': '本模型已儲存：', en: 'Saved for model: ' },
    'session.compact.clientLabel': { 'zh-CN': '客户端当前使用：', 'zh-TW': '用戶端目前使用：', en: 'Client active: ' },
    'session.compact.gotoModels': { 'zh-CN': '管理全部模型 ›', 'zh-TW': '管理全部模型 ›', en: 'All Models ›' },

    // 分页 2: 模型设置
    'models.list.aria': { 'zh-CN': '按厂商分组的模型产品列表', 'zh-TW': '依廠商分組的模型產品清單', en: 'Models grouped by vendor' },
    'models.list.empty': { 'zh-CN': '暂无已知模型，发一条消息或等待模型列表加载后显示。', 'zh-TW': '暫無已知模型，發送一則訊息或等待模型清單載入後顯示。', en: 'No models detected yet. Send a message or wait for the model list to load.' },
    'models.restartBtn': { 'zh-CN': '重启客户端使设置生效', 'zh-TW': '重新啟動用戶端使設定生效', en: 'Restart client to apply' },
    'models.manualRestart': { 'zh-CN': '请手动重启：关闭所有 Antigravity 窗口（包括托盘图标里的“退出”），再重新打开 Antigravity。', 'zh-TW': '請手動重新啟動：關閉所有 Antigravity 視窗（包含系統匣圖示中的「結束」），再重新開啟 Antigravity。', en: 'Please restart manually: close all Antigravity windows (including Quit from the tray icon) and reopen Antigravity.' },
    'models.restartConfirm.text': { 'zh-CN': '重启会中断正在运行的任务。请先保存未保存的内容。', 'zh-TW': '重新啟動會中斷正在執行的任務。請先儲存未儲存的內容。', en: 'Restarting will interrupt active tasks. Please save any unsaved work first.' },
    'models.restartConfirm.cancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
    'models.restartConfirm.go': { 'zh-CN': '重启', 'zh-TW': '重新啟動', en: 'Restart' },
    'models.restart.restarting': { 'zh-CN': '正在重启客户端…', 'zh-TW': '正在重新啟動用戶端…', en: 'Restarting client…' },
    'models.restart.notExited': { 'zh-CN': '客户端没有退出，可能被取消或正在等待。请手动重启。', 'zh-TW': '用戶端沒有結束，可能被取消或正在等待。請手動重新啟動。', en: 'The client did not exit (cancelled or busy). Please restart manually.' },
    'models.conflict.title': { 'zh-CN': '这个模型的不同档位保存过不同长度，请选一个统一值。', 'zh-TW': '此模型的不同檔位儲存過不同長度，請選一個統一值。', en: 'Different efforts of this model have different saved limits. Pick one unified value.' },
    'models.conflict.keep': { 'zh-CN': '保留此值', 'zh-TW': '保留此值', en: 'Use this' },
    'models.card.waiting': { 'zh-CN': '等待读取模型…', 'zh-TW': '等待讀取模型…', en: 'Waiting for model…' },
    'models.card.efforts': { 'zh-CN': '可用档位：{val}', 'zh-TW': '可用檔位：{val}', en: 'Efforts: {val}' },
    'models.card.effortsEmpty': { 'zh-CN': '可用档位：—', 'zh-TW': '可用檔位：—', en: 'Efforts: —' },
    'models.card.sessionEffort': { 'zh-CN': '当前会话：{val}', 'zh-TW': '目前工作階段：{val}', en: 'Current session: {val}' },
    'models.card.saved': { 'zh-CN': '已保存', 'zh-TW': '已儲存', en: 'Saved' },
    'models.card.savedSide': { 'zh-CN': '为这个模型记下的长度', 'zh-TW': '為此模型記下的長度', en: 'Saved limit for this model' },
    'models.card.request': { 'zh-CN': '请求携带', 'zh-TW': '請求攜帶', en: 'Request Attached' },
    'models.mode.aria': { 'zh-CN': '上下文设置模式', 'zh-TW': '上下文設定模式', en: 'Context setting mode' },
    'models.mode.unifiedTitle': { 'zh-CN': '所有模型统一设置', 'zh-TW': '所有模型統一設定', en: 'Unified for All Models' },
    'models.mode.unifiedDesc': { 'zh-CN': '设置一次，所有模型使用相同的上下文长度。', 'zh-TW': '設定一次，所有模型使用相同的上下文長度。', en: 'Set once; all models use the same context length.' },
    'models.mode.perModelTitle': { 'zh-CN': '按模型分别设置', 'zh-TW': '依模型個別設定', en: 'Per-Model Separate Settings' },
    'models.mode.perModelDesc': { 'zh-CN': '每个模型分别保存，使用哪个模型，就采用它的上下文长度。', 'zh-TW': '每個模型分別儲存，使用哪個模型，就採用其上下文長度。', en: 'Each model saved separately; active model uses its own length.' },
    'models.summary.mode': { 'zh-CN': '当前模式', 'zh-TW': '目前模式', en: 'Active Mode' },
    'models.summary.model': { 'zh-CN': '当前模型', 'zh-TW': '目前模型', en: 'Active Model' },
    'models.summary.length': { 'zh-CN': '目标设置与状态', 'zh-TW': '目標設定與狀態', en: 'Target & Status' },
    'models.status.savedPendingDispatch': { 'zh-CN': '已保存，下一次发送时尝试应用', 'zh-TW': '已儲存，下一次發送時嘗試套用', en: 'Saved; will attempt to apply on next message' },
    'models.status.dispatchedPendingConfirm': { 'zh-CN': '已发送设置，等待确认', 'zh-TW': '已發送設定，等待確認', en: 'Setting dispatched; awaiting confirmation' },
    'models.status.confirmed': { 'zh-CN': '实际预算已确认', 'zh-TW': '實際預算已確認', en: 'Observed budget confirmed' },
    'models.status.mismatch': { 'zh-CN': '未生效：目标值与观测值不一致', 'zh-TW': '未生效：目標值與觀測值不一致', en: 'Not active: target differs from observed budget' },
    'panel.ctx.currentModelUnconfirmed': { 'zh-CN': '当前会话模型待确认（请在输入框选择模型或发送消息）', 'zh-TW': '目前工作階段模型待確認（請在輸入框選擇模型或發送訊息）', en: 'Active model pending confirmation (select a model or send a message first)' },
    'models.card.targetTitle': { 'zh-CN': '目标设置', 'zh-TW': '目標設定', en: 'Target Setting' },
    'models.card.actualRequestTitle': { 'zh-CN': '实际请求值', 'zh-TW': '實際請求值', en: 'Actual Request' },
    'models.card.convoIdTitle': { 'zh-CN': '对应会话', 'zh-TW': '對應工作階段', en: 'Conversation' },
    'models.card.diagnosisTitle': { 'zh-CN': '生效诊断', 'zh-TW': '生效診斷', en: 'Diagnosis' },
    'models.card.modelUnavailable': { 'zh-CN': '不可用', 'zh-TW': '不可用', en: 'Unavailable' },
    'models.card.modelHistorical': { 'zh-CN': '历史归档', 'zh-TW': '歷史歸檔', en: 'Historical' },
    'models.summary.unconfirmed': { 'zh-CN': '待确认', 'zh-TW': '待確認', en: 'Pending' },
    'models.summary.pendingRestart': { 'zh-CN': '待重启生效', 'zh-TW': '待重啟生效', en: 'Pending Restart' },
    'models.summary.modelDefault': { 'zh-CN': '使用模型默认值', 'zh-TW': '使用模型預設值', en: 'Use model default' },
    'models.summary.unifiedTarget': { 'zh-CN': '所有模型（统一生效）', 'zh-TW': '所有模型（統一生效）', en: 'All models (unified)' },
    'models.card.detailsToggle': { 'zh-CN': '详细信息（能力参考、请求参数与预算验证）', 'zh-TW': '詳細資訊（能力參考、請求參數與預算驗證）', en: 'Details (Capabilities, request & budget)' },
    'models.card.requestSide': { 'zh-CN': '本次请求发送给底座的参数', 'zh-TW': '本次請求發送給底座的參數', en: 'Limit sent in request' },
    'models.card.client': { 'zh-CN': '底座引擎', 'zh-TW': '底座引擎', en: 'Base Engine' },
    'models.card.clientSide': { 'zh-CN': '底座透传与门禁状态', 'zh-TW': '底座透傳與門禁狀態', en: 'Pass-through & gate status' },
    'models.card.observedBudget': { 'zh-CN': '实测预算', 'zh-TW': '實測預算', en: 'Observed Budget' },
    'models.card.observedBudgetNone': { 'zh-CN': '尚未观测', 'zh-TW': '尚未觀測', en: 'Not observed yet' },
    'models.card.observedBudgetSide': { 'zh-CN': '对话中实际分配', 'zh-TW': '對話中實際分配', en: 'Allocated in live turns' },
    'models.card.observedSpeed': { 'zh-CN': '实测速度', 'zh-TW': '實測速度', en: 'Observed Speed' },
    'models.card.observedSpeedNone': { 'zh-CN': '暂无实测数据', 'zh-TW': '暫無實測資料', en: 'No speed data yet' },
    'models.card.gotoSpeed': { 'zh-CN': '查看速度对比 ›', 'zh-TW': '檢視速度對比 ›', en: 'Compare speed ›' },
    'models.preset.aria': { 'zh-CN': '上下文长度预设', 'zh-TW': '上下文長度預設', en: 'Context length presets' },
    'models.preset.default': { 'zh-CN': '恢复客户端默认', 'zh-TW': '恢復用戶端預設', en: 'Restore Client Default' },
    'models.preset.defaultSub': { 'zh-CN': '清除请求覆盖，由当前底座策略决定', 'zh-TW': '清除請求覆寫，由目前底座策略決定', en: 'Clear request override; follow active host policy' },
    'models.preset.p512Sub': { 'zh-CN': '标准预设 · 512,000 tokens', 'zh-TW': '標準預設 · 512,000 tokens', en: 'Standard preset · 512,000 tokens' },
    'models.preset.p1mSub': { 'zh-CN': '1M 满血窗口 · 自动预留输出', 'zh-TW': '1M 滿血視窗 · 自動預留輸出', en: '1M full window · auto output reserve' },
    'models.preset.modelMax': { 'zh-CN': '按模型最大可用', 'zh-TW': '依模型最大可用', en: 'Max Usable for Model' },
    'models.preset.modelMaxSub': { 'zh-CN': '总窗口 - 最大输出（需元数据）', 'zh-TW': '總視窗 - 最大輸出（需中繼資料）', en: 'Context window - max output (needs metadata)' },
    'models.preset.dynamic': { 'zh-CN': '动态跟随', 'zh-TW': '動態跟隨', en: 'Dynamic Follow' },
    'models.preset.dynamicSub': { 'zh-CN': '不固定数值，按底座动态计算', 'zh-TW': '不固定數值，依底座動態計算', en: 'No fixed cap; compute dynamically on host' },
    'models.cap.window': { 'zh-CN': '模型总窗口', 'zh-TW': '模型總視窗', en: 'Context Window' },
    'models.cap.output': { 'zh-CN': '最大输出', 'zh-TW': '最大輸出', en: 'Max Output' },
    'models.cap.modelMax': { 'zh-CN': '模型理论输入上限', 'zh-TW': '模型理論輸入上限', en: 'Model Theoretical Input Cap' },
    'models.cap.clientPolicy': { 'zh-CN': '当前客户端限制', 'zh-TW': '目前用戶端限制', en: 'Current Client Policy Limit' },
    'models.cap.defaultCap': { 'zh-CN': '当前策略默认预算', 'zh-TW': '目前策略預設預算', en: 'Current Strategy Default' },
    'models.cap.range': { 'zh-CN': '当前可采纳输入范围', 'zh-TW': '目前可採納輸入範圍', en: 'Adoptable Input Range' },
    'models.cap.formulaLbl': { 'zh-CN': '来源与计算说明', 'zh-TW': '來源與計算說明', en: 'Source & Formula' },
    'models.cap.saved': { 'zh-CN': '已保存', 'zh-TW': '已儲存', en: 'Saved' },
    'models.cap.sent': { 'zh-CN': '最近请求携带', 'zh-TW': '最近請求攜帶', en: 'Last Request' },
    'models.cap.adopted': { 'zh-CN': '后端实际采用', 'zh-TW': '後端實際採用', en: 'Backend Adopted' },
    'models.card.tierCaps': { 'zh-CN': '档位能力', 'zh-TW': '檔位能力', en: 'Tier Capabilities' },
    'models.custom.label': { 'zh-CN': '自定义长度', 'zh-TW': '自訂長度', en: 'Custom limit' },
    'models.custom.placeholder': { 'zh-CN': '输入整数，例如 333333', 'zh-TW': '輸入整數，例如 333333', en: 'Enter integer, e.g. 333333' },
    'models.validation.defaultRange': { 'zh-CN': '可设置范围：16,384 – 2,097,152 tokens。', 'zh-TW': '可設定範圍：16,384 – 2,097,152 tokens。', en: 'Valid range: 16,384 – 2,097,152 tokens.' },
    'models.validation.empty': { 'zh-CN': '请输入 16,384 到 2,097,152 之间的整数。', 'zh-TW': '請輸入 16,384 到 2,097,152 之間的整數。', en: 'Enter an integer between 16,384 and 2,097,152.' },
    'models.validation.int': { 'zh-CN': '请输入整数（不要带小数或单位）。', 'zh-TW': '請輸入整數（不要帶小數或單位）。', en: 'Enter a whole integer without decimals or units.' },
    'models.validation.range': { 'zh-CN': '数值必须在 16,384 – 2,097,152 tokens 之间。', 'zh-TW': '數值必須在 16,384 – 2,097,152 tokens 之間。', en: 'Value must be between 16,384 and 2,097,152 tokens.' },
    'models.btn.save': { 'zh-CN': '保存自定义', 'zh-TW': '儲存自訂', en: 'Save Custom' },
    'models.btn.saveApply': { 'zh-CN': '保存并应用', 'zh-TW': '儲存並套用', en: 'Save & Apply' },
    'models.btn.reset': { 'zh-CN': '恢复默认', 'zh-TW': '恢復預設', en: 'Reset to Default' },
    'models.help.line1': { 'zh-CN': '点击预设即时生效；自定义整数请填写后点「保存自定义」（底座在动态跟随解锁后逐模型生效）。', 'zh-TW': '點擊預設即時生效；自訂整數請填寫後點「儲存自訂」（底座在動態跟隨解鎖後逐模型生效）。', en: 'Presets apply on click; enter custom integer and click Save Custom (dynamic backend routes per model).' },
    'models.help.line2': { 'zh-CN': '各模型根据保存的设置独立生效，多会话与模型切换互不干扰。', 'zh-TW': '各模型依儲存的設定獨立生效，多工作階段與模型切換互不干擾。', en: 'Each model applies its saved setting independently without crosstalk across sessions or switches.' },
    'models.details.title': { 'zh-CN': '详细说明', 'zh-TW': '詳細說明', en: 'Details & Notes' },
    'models.details.li1': { 'zh-CN': '<strong>设置存在哪里</strong>：模型设置保存在插件的本地设置文件里，按模型产品记录。「应用」会把一种设置写入客户端的语言服务，重启后由新进程读取。', 'zh-TW': '<strong>設定儲存在哪裡</strong>：模型設定儲存在外掛的本機設定檔中，依模型產品記錄。「套用」會將設定寫入用戶端語言服務，重新啟動後由新行程讀取。', en: '<strong>Where settings live</strong>: Per-model preferences are stored in local plugin settings. "Apply" writes the selected limit to the client language server for the next restart.' },
    'models.details.li2': {
      'zh-CN': '<strong>几个数字的区别</strong>：<div>已保存：你为模型记下的目标。</div><div>请求携带：本次对话请求实际发送给底座的参数。</div><div>底座引擎：底座语言服务的动态跟随状态。</div><div>实测预算：对话请求中客户端实际分配的上下文预算。</div><div>服务端报错上限：只有服务端拒绝请求时才会出现。</div>',
      'zh-TW': '<strong>幾個數字的區別</strong>：<div>已儲存：你為模型記下的目標。</div><div>請求攜帶：本次對話請求實際發送給底座的參數。</div><div>底座引擎：底座語言服務的動態跟隨狀態。</div><div>實測預算：對話請求中用戶端實際分配的上下文預算。</div><div>伺服器端報錯上限：只有伺服器端拒絕請求時才會出現。</div>',
      en: '<strong>Understanding the numbers</strong>:<div>Saved: target limit for this model.</div><div>Request Attached: parameter sent in this turn.</div><div>Base Engine: follow state of the language server.</div><div>Observed budget: actual budget allocated in live turns.</div><div>Service limit: appears only when the server rejects a request.</div>'
    },
    'models.details.li3': { 'zh-CN': '<strong>影响范围</strong>：底座引擎采用动态跟随架构，每个对话请求按当前所选模型分别携带独立上下文参数，多会话与多模型并发隔离生效。', 'zh-TW': '<strong>影響範圍</strong>：底座引擎採用動態跟隨架構，每個對話請求按目前所選模型分別攜帶獨立上下文參數，多工作階段與多模型並發隔離生效。', en: '<strong>Scope</strong>: The base engine uses a dynamic follow architecture, where each request carries independent context limits per model with full multi-session isolation.' },
    'models.details.li4': {
      'zh-CN': '<strong>验证范围</strong>：<div>已验证：客户端重启后读到了新设置，并在之后的会话中观测到对应预算。</div><div>未验证：真实超长请求能否被服务端完整接受；账号风险未知。</div>',
      'zh-TW': '<strong>驗證範圍</strong>：<div>已驗證：用戶端重啟後讀到了新設定，並在之後的對話中觀測到對應預算。</div><div>未驗證：真實超長請求能否被伺服器端完整接受；帳號風險未知。</div>',
      en: '<strong>Verification scope</strong>:<div>Verified: client read the new setting after restart and live turns showed the updated budget.</div><div>Unverified: whether the server accepts full ultra-long requests; account risk is unknown.</div>'
    },
    'models.details.li5': { 'zh-CN': '<strong>精确数值</strong>：512K = 512,000 tokens；1M = 1,000,000 tokens；可设置范围 16,384 – 2,097,152 tokens；跟随模型不固定数值。', 'zh-TW': '<strong>精確數值</strong>：512K = 512,000 tokens；1M = 1,000,000 tokens；可設定範圍 16,384 – 2,097,152 tokens；跟隨模型不固定數值。', en: '<strong>Exact values</strong>: 512K = 512,000; 1M = 1,000,000 tokens; allowed range 16,384 – 2,097,152 tokens; Follow Model has no fixed cap.' },
    'models.btn.restoreOriginal': { 'zh-CN': '客户端恢复原始设置', 'zh-TW': '用戶端恢復原始設定', en: 'Restore Client Default' },
    'models.btn.refreshStatus': { 'zh-CN': '刷新状态', 'zh-TW': '重新整理狀態', en: 'Refresh' },
    'models.status.detecting': { 'zh-CN': '正在检测当前 Antigravity 状态…', 'zh-TW': '正在偵測目前 Antigravity 狀態…', en: 'Detecting current Antigravity status…' },
    'models.meta.mode': { 'zh-CN': '当前配置 / 实测', 'zh-TW': '目前設定 / 實測', en: 'Config / Observed' },
    'models.meta.target': { 'zh-CN': '目标进程', 'zh-TW': '目標行程', en: 'Target Binary' },
    'models.meta.arch': { 'zh-CN': '系统架构', 'zh-TW': '系統架構', en: 'Architecture' },
    'models.meta.backup': { 'zh-CN': '原版备份状态', 'zh-TW': '原版備份狀態', en: 'Original Backup' },
    'models.credit.source': { 'zh-CN': '方案来源：', 'zh-TW': '方案來源：', en: 'Source:' },
    'models.credit.author': { 'zh-CN': '原作者帖子 (Linux.do @23375) ↗', 'zh-TW': '原作者文章 (Linux.do @23375) ↗', en: 'Original Post (Linux.do @23375) ↗' },
    'models.credit.copy': { 'zh-CN': '📋 复制链接', 'zh-TW': '📋 複製連結', en: '📋 Copy Link' },
    'models.credit.adapter': { 'zh-CN': '本项目负责 Node.js 适配与集成', 'zh-TW': '本專案負責 Node.js 適配與整合', en: 'Node.js adaptation & integration by this project' },

    // 状态与反馈通用
    'status.savedDefault': { 'zh-CN': '未单独设置（使用默认）', 'zh-TW': '未單獨設定（使用預設）', en: 'Not set (Default)' },
    'status.savedShortDefault': { 'zh-CN': '默认', 'zh-TW': '預設', en: 'Default' },
    'status.badge.unavailable': { 'zh-CN': '暂时无法读取客户端状态', 'zh-TW': '暫時無法讀取用戶端狀態', en: 'Client status unavailable' },
    'status.badge.reading': { 'zh-CN': '状态读取中…', 'zh-TW': '狀態讀取中…', en: 'Reading status…' },
    'status.badge.pendingRestart': { 'zh-CN': '需要重启', 'zh-TW': '需要重新啟動', en: 'Restart Required' },
    'status.badge.notPatched': { 'zh-CN': '未修改（使用默认）', 'zh-TW': '未修改（使用預設）', en: 'Unmodified (Default)' },
    'status.badge.unconfirmed': { 'zh-CN': '状态未确认', 'zh-TW': '狀態未確認', en: 'Unconfirmed' },
    'status.badge.loaded': { 'zh-CN': '已加载', 'zh-TW': '已載入', en: 'Active' },
    'status.badge.failed': { 'zh-CN': '应用失败', 'zh-TW': '套用失敗', en: 'Apply Failed' },
    'status.client.reading': { 'zh-CN': '客户端设置：状态读取中…', 'zh-TW': '用戶端設定：狀態讀取中…', en: 'Client setting: reading…' },
    'status.client.pendingRestart': { 'zh-CN': '待重启：已设置为 {val}，重启后生效', 'zh-TW': '待重啟：已設定為 {val}，重啟後生效', en: 'Pending restart: set to {val}, restart client to apply' },
    'status.client.loadedFixed': { 'zh-CN': '当前已加载的设置：{val}', 'zh-TW': '目前已載入的設定：{val}', en: 'Active loaded setting: {val}' },
    'status.client.loadedDynamic': { 'zh-CN': '当前已加载的设置：跟随模型', 'zh-TW': '目前已載入的設定：跟隨模型', en: 'Active loaded setting: Follow Model' },
    'status.client.loadedDefault': { 'zh-CN': '当前已加载的设置：官方默认', 'zh-TW': '目前已載入的設定：官方預設', en: 'Active loaded setting: Official Default' },
    'status.client.unknown': { 'zh-CN': '当前已加载设置：未知', 'zh-TW': '目前已載入設定：未知', en: 'Active loaded setting: unknown' },
    'status.client.dynamic': { 'zh-CN': '客户端设置：跟随模型（各模型实际长度可能不同）', 'zh-TW': '用戶端設定：跟隨模型（各模型實際長度可能不同）', en: 'Client setting: Follow Model (varies by model)' },
    'status.client.fixed': { 'zh-CN': '客户端设置：{val}（所有模型同一长度）', 'zh-TW': '用戶端設定：{val}（所有模型同一長度）', en: 'Client setting: {val} (shared across models)' },
    'msg.savedUnified': { 'zh-CN': '已为该模型保存统一设置。', 'zh-TW': '已為此模型儲存統一設定。', en: 'Saved unified setting for this model.' },
    'msg.saveUnifiedFail': { 'zh-CN': '保存统一设置失败：{err}', 'zh-TW': '儲存統一設定失敗：{err}', en: 'Failed to save unified setting: {err}' },
    'msg.saved': { 'zh-CN': '已保存', 'zh-TW': '已儲存', en: 'Saved' },
    'msg.resetDefault': { 'zh-CN': '已恢复默认设置。', 'zh-TW': '已恢復預設設定。', en: 'Reset to default.' },
    'msg.resetStillUsing': { 'zh-CN': '客户端仍在使用 {val}。需要时请在「详细说明」里点「客户端恢复原始设置」。', 'zh-TW': '用戶端仍在使用 {val}。需要時請在「詳細說明」中點擊「用戶端恢復原始設定」。', en: 'Client is still using {val}. Use "Restore Client Default" in Details if needed.' },
    'msg.clearFail': { 'zh-CN': '清除设置失败：{err}', 'zh-TW': '清除設定失敗：{err}', en: 'Failed to clear setting: {err}' },
    'msg.appliedRestart': { 'zh-CN': '已应用。重启客户端后生效。', 'zh-TW': '已套用。重新啟動用戶端後生效。', en: 'Applied. Restart the client to take effect.' },
    'msg.alreadyClient': { 'zh-CN': '客户端已经是这个设置', 'zh-TW': '用戶端已經是此設定', en: 'Client is already using this setting.' },
    'msg.applied': { 'zh-CN': '已应用当前设置。', 'zh-TW': '已套用目前設定。', en: 'Setting applied.' },
    'msg.restoredRestart': { 'zh-CN': '客户端已恢复原始设置，重启客户端后生效。', 'zh-TW': '用戶端已恢復原始設定，重新啟動用戶端後生效。', en: 'Client restored to original default. Restart to take effect.' },
    'msg.restoreFail': { 'zh-CN': '恢复原始设置失败', 'zh-TW': '恢復原始設定失敗', en: 'Failed to restore client default' },
    'msg.writeBusy': { 'zh-CN': '客户端正在占用文件，写入失败。请关闭客户端后再试。', 'zh-TW': '用戶端正在佔用檔案，寫入失敗。請關閉用戶端後再試。', en: 'File is in use by the client. Close the client and try again.' },
    'msg.writeFail': { 'zh-CN': '写入失败：{err}', 'zh-TW': '寫入失敗：{err}', en: 'Write failed: {err}' },
    'msg.unknownErr': { 'zh-CN': '未知错误', 'zh-TW': '未知錯誤', en: 'Unknown error' },

    // 分页 3: 速度对比
    'speed.range.aria': { 'zh-CN': '时间范围', 'zh-TW': '時間範圍', en: 'Time range' },
    'speed.range.7d': { 'zh-CN': '近 7 天', 'zh-TW': '近 7 天', en: '7D' },
    'speed.range.30d': { 'zh-CN': '近 30 天', 'zh-TW': '近 30 天', en: '30D' },
    'speed.range.all': { 'zh-CN': '全部', 'zh-TW': '全部', en: 'All' },
    'speed.origin.aria': { 'zh-CN': '样本来源', 'zh-TW': '樣本來源', en: 'Sample origin' },
    'speed.origin.all': { 'zh-CN': '全部来源', 'zh-TW': '全部來源', en: 'All sources' },
    'speed.origin.chat': { 'zh-CN': '日常对话', 'zh-TW': '日常對話', en: 'Chat' },
    'speed.metric.aria': { 'zh-CN': '对比指标', 'zh-TW': '對比指標', en: 'Metric' },
    'speed.metric.tps': { 'zh-CN': '输出速度', 'zh-TW': '輸出速度', en: 'Speed' },
    'speed.metric.ttft': { 'zh-CN': '首字延迟', 'zh-TW': '首字延遲', en: 'TTFT' },
    'speed.metric.duration': { 'zh-CN': '总耗时', 'zh-TW': '總耗時', en: 'Duration' },
    'speed.barTitle.tps': { 'zh-CN': '输出速度对比', 'zh-TW': '輸出速度對比', en: 'Output Speed Comparison' },
    'speed.barTitle.ttft': { 'zh-CN': '首字延迟对比', 'zh-TW': '首字延遲對比', en: 'First-Token Latency (TTFT)' },
    'speed.barTitle.duration': { 'zh-CN': '总耗时对比', 'zh-TW': '總耗時對比', en: 'Total Duration Comparison' },
    'speed.empty': { 'zh-CN': '还没有可用的速度记录。正常对话后会自动积累。', 'zh-TW': '還沒有可用的速度記錄。正常對話後會自動累積。', en: 'No speed samples yet. Samples are recorded automatically during normal chats.' },
    'speed.barNote': { 'zh-CN': '以各模型与档位的中位数统计；不足 3 条标注“样本少”。总耗时受输出长度影响，条件相近时才可比较。', 'zh-TW': '以各模型與檔位的中位數統計；不足 3 筆標註「樣本少」。總耗時受輸出長度影響，條件相近時才可比較。', en: 'Bars show median per model & effort; <3 samples are marked "Low n". Total duration depends on output length.' },
    'speed.lineTitle': { 'zh-CN': '单模型速度趋势', 'zh-TW': '單模型速度趨勢', en: 'Model Speed Trend' },
    'speed.linePickTitle': { 'zh-CN': '选择一个模型与档位查看速度变化', 'zh-TW': '選擇一個模型與檔位檢視速度變化', en: 'Select a model & effort to view speed trend' },
    'speed.lineNoModel': { 'zh-CN': '暂无模型记录', 'zh-TW': '暫無模型記錄', en: 'No model records' },
    'speed.activeTestNote': { 'zh-CN': '主动测试：未接通。目前没有可靠的指定模型调用入口，暂时只能使用日常对话的实测记录。', 'zh-TW': '主動測試：未接通。目前沒有可靠的指定模型呼叫入口，暫時只能使用日常對話的實測記錄。', en: 'Active benchmark: unavailable. No reliable per-model probe endpoint exists yet; showing live chat measurements only.' },
    'speed.lowSample': { 'zh-CN': '样本少', 'zh-TW': '樣本少', en: 'Low n' },
    'speed.samples': { 'zh-CN': '{n} 条', 'zh-TW': '{n} 筆', en: '{n} samples' },
    'speed.median': { 'zh-CN': '中位数：{val}', 'zh-TW': '中位數：{val}', en: 'Median: {val}' },
    'speed.avg': { 'zh-CN': '均值：{val}', 'zh-TW': '均值：{val}', en: 'Avg: {val}' },
    'speed.sampleCount': { 'zh-CN': '样本数：{n} 条', 'zh-TW': '樣本數：{n} 筆', en: 'Samples: {n}' },
    'speed.latestAt': { 'zh-CN': '最近：{time}', 'zh-TW': '最近：{time}', en: 'Latest: {time}' },

    "network.title": {"zh-CN": "🌐 网络代理", "zh-TW": "🌐 網路代理", "en": "🌐 Network Proxy"},
    "network.desc": {"zh-CN": "为客户端和后台模型服务设置代理。保存后重启生效，后续从 Dock 或 Finder 打开时自动使用。", "zh-TW": "為用戶端和背景模型服務設定代理。儲存後重啟生效，之後從 Dock 或 Finder 開啟時自動使用。", "en": "Set a proxy for the client and background model service. Save and restart to apply; future Dock and Finder launches reuse it."},
    "network.enable": {"zh-CN": "启用自定义代理", "zh-TW": "啟用自訂代理", "en": "Use custom proxy"},
    "network.offNote": {"zh-CN": "关闭时沿用外部代理配置。", "zh-TW": "關閉時沿用外部代理設定。", "en": "When off, keep externally supplied proxy settings."},
    "network.address": {"zh-CN": "HTTP 代理地址", "zh-TW": "HTTP 代理位址", "en": "HTTP proxy address"},
    "network.save": {"zh-CN": "保存设置", "zh-TW": "儲存設定", "en": "Save settings"},
    "network.restart": {"zh-CN": "立即重启", "zh-TW": "立即重啟", "en": "Restart now"},
    "network.unsaved": {"zh-CN": "未保存", "zh-TW": "尚未儲存", "en": "Unsaved"},
    "network.pending": {"zh-CN": "待重启生效", "zh-TW": "待重啟生效", "en": "Restart required"},
    "network.on": {"zh-CN": "已启用", "zh-TW": "已啟用", "en": "Enabled"},
    "network.off": {"zh-CN": "未启用", "zh-TW": "未啟用", "en": "Off"},
    "network.savedPending": {"zh-CN": "已保存，重启后生效。", "zh-TW": "已儲存，重啟後生效。", "en": "Saved. Restart to apply."},
    "network.saved": {"zh-CN": "已保存。", "zh-TW": "已儲存。", "en": "Saved."},

    'sleepBlocker.title': { 'zh-CN': '🌙 防休眠与熄屏', 'zh-TW': '🌙 防休眠與熄屏', en: '🌙 Sleep & Display' },
    'sleepBlocker.desc': { 'zh-CN': '优化原生「保持电脑处于唤醒状态」：默认仅防系统休眠并允许自动熄屏；需要长时间桌面操控（Computer Use）时可开启保持常亮，即时生效无需重启。', 'zh-TW': '最佳化原生「保持電腦處於喚醒狀態」：預設僅防系統休眠並允許自動熄屏；需要長時間桌面操控（Computer Use）時可開啟保持常亮，即時生效無需重啟。', en: 'Optimizes native "Keep computer awake": prevents system sleep while allowing the display to turn off by default. Enable below to keep the screen awake (e.g. for Computer Use). Takes effect immediately.' },
    'sleepBlocker.keepDisplayAwake': { 'zh-CN': '防休眠时保持屏幕常亮', 'zh-TW': '防休眠時保持螢幕常亮', en: 'Keep display awake while preventing sleep' },
    'sleepBlocker.keepDisplayAwakeSub': { 'zh-CN': '默认关闭（允许自动熄屏，仅防系统休眠）；开启后恢复官方常亮模式', 'zh-TW': '預設關閉（允許自動熄屏，僅防系統休眠）；開啟後恢復官方常亮模式', en: 'Off by default (allows display sleep, prevents system sleep); turn on to restore display-awake mode' },
    'sleepBlocker.badgeAllowSleep': { 'zh-CN': '允许熄屏', 'zh-TW': '允許熄屏', en: 'Allow display sleep' },
    'sleepBlocker.badgeKeepAwake': { 'zh-CN': '保持常亮', 'zh-TW': '保持常亮', en: 'Keep display awake' },
    'sleepBlocker.statusActiveAllow': { 'zh-CN': '当前生效：原生防休眠已开启，正在以「允许熄屏」模式运行（prevent-app-suspension）。', 'zh-TW': '目前生效：原生防休眠已開啟，正以「允許熄屏」模式運行（prevent-app-suspension）。', en: 'Active: Native Keep computer awake is ON, running in allow-display-sleep mode (prevent-app-suspension).' },
    'sleepBlocker.statusActiveKeep': { 'zh-CN': '当前生效：原生防休眠已开启，正在以「保持常亮」模式运行（prevent-display-sleep）。', 'zh-TW': '目前生效：原生防休眠已開啟，正以「保持常亮」模式運行（prevent-display-sleep）。', en: 'Active: Native Keep computer awake is ON, running in keep-display-awake mode (prevent-display-sleep).' },
    'sleepBlocker.statusNativeOff': { 'zh-CN': '原生「保持电脑处于唤醒状态」当前未开启；开启后将自动按此策略生效。', 'zh-TW': '原生「保持電腦處於喚醒狀態」目前未開啟；開啟後將自動按此策略生效。', en: 'Native "Keep computer awake" is currently off; this policy will apply automatically once enabled.' },
    'sleepBlocker.statusUnpatched': { 'zh-CN': '主程序防休眠钩子尚未注入，请重新构建 哈基米.app 后生效。', 'zh-TW': '主程式防休眠鉤子尚未注入，請重新建置 哈基米.app 後生效。', en: 'Main-process sleep blocker hook is not installed; rebuild 哈基米.app to activate.' },

    // 齿轮设置页
    'settings.back': { 'zh-CN': '‹ 返回', 'zh-TW': '‹ 返回', en: '‹ Back' },
    'settings.title': { 'zh-CN': '设置（语言、网络代理与外观）', 'zh-TW': '設定（語言、網路代理與外觀）', en: 'Settings (Language, Proxy & Appearance)' },
    'settings.panelLang.title': { 'zh-CN': '🌐 插件面板语言（Context Meter）', 'zh-TW': '🌐 外掛面板語言（Context Meter）', en: '🌐 Panel Language (Context Meter)' },
    'settings.panelLang.aria': { 'zh-CN': '插件面板语言', 'zh-TW': '外掛面板語言', en: 'Panel language' },
    'settings.panelLang.desc': { 'zh-CN': '控制 Context Meter 面板、按钮、图表与提示文字。切换立即生效并保存，重启后保留；不改写上下文长度，不触发重启。', 'zh-TW': '控制 Context Meter 面板、按鈕、圖表與提示文字。切換立即生效並儲存，重啟後保留；不改寫上下文長度，不觸發重啟。', en: 'Controls Context Meter UI, charts, and messages. Applies and saves immediately without changing context limits or restarting.' },
    'settings.panelLang.saved': { 'zh-CN': '已切换并保存', 'zh-TW': '已切換並儲存', en: 'Saved' },
    'settings.panelLang.saveLocal': { 'zh-CN': '已切换（仅本地生效）', 'zh-TW': '已切換（僅本機生效）', en: 'Applied locally' },
    'settings.clientLang.title': { 'zh-CN': '🖥️ 客户端界面语言（Antigravity 本身）', 'zh-TW': '🖥️ 用戶端介面語言（Antigravity 本身）', en: '🖥️ Client UI Language (Antigravity)' },
    'settings.clientLang.aria': { 'zh-CN': '客户端界面语言', 'zh-TW': '用戶端介面語言', en: 'Client UI language' },
    'settings.clientLang.statusLabel': { 'zh-CN': '客户端当前语言与生效方式', 'zh-TW': '用戶端目前語言與生效方式', en: 'Client language status & apply behavior' },
    'settings.clientLang.licenseNote': { 'zh-CN': '说明：此设置控制 Antigravity 客户端本身，与上方插件面板语言相互独立。切换客户端语言需重新安装/重启客户端后生效。由于上游客户端繁體中文词典（qqxpee/antigravity2-cn）未声明开源许可证，暂未内置客户端繁體中文选项。', 'zh-TW': '說明：此設定控制 Antigravity 用戶端本身，與上方外掛面板語言相互獨立。切換用戶端語言需重新安裝／重新啟動用戶端後生效。由於上游用戶端繁體中文詞典（qqxpee/antigravity2-cn）未聲明開源授權，暫未內建用戶端繁體中文選項。', en: 'Note: Controls Antigravity itself, independent from Panel Language. Changing client language requires reinstalling/restarting Antigravity. Traditional Chinese client dicts (upstream qqxpee/antigravity2-cn) have no declared license and are not bundled.' },
    'settings.clientLang.sourceLabel': { 'zh-CN': '汉化方案来源：', 'zh-TW': '中文化方案來源：', en: 'Localization source:' },
    'settings.clientLang.sourceValue': { 'zh-CN': 'AntigravityChinese (开源社区贡献)', 'zh-TW': 'AntigravityChinese（開源社群貢獻）', en: 'AntigravityChinese (Community)' },
    'settings.colors.title': { 'zh-CN': '🎨 指标与背景颜色自定义（默认跟随主题）', 'zh-TW': '🎨 指標與背景顏色自訂（預設跟隨主題）', en: '🎨 Metric & Background Colors (Follow Theme)' },
    'settings.colors.panelBg': { 'zh-CN': '面板与菜单统一背景色（0级跟随 / 自定义）', 'zh-TW': '面板與選單統一背景色（0 級跟隨 / 自訂）', en: 'Panel & menu background (Auto / Custom)' },
    'settings.colors.ringUsed': { 'zh-CN': '圆环已用部分', 'zh-TW': '圓環已用部分', en: 'Ring used' },
    'settings.colors.ringTrack': { 'zh-CN': '圆环轨道', 'zh-TW': '圓環軌道', en: 'Ring track' },
    'settings.colors.contextText': { 'zh-CN': '上下文用量文字', 'zh-TW': '上下文用量文字', en: 'Context text' },
    'settings.colors.speedText': { 'zh-CN': '输出速度', 'zh-TW': '輸出速度', en: 'Output speed' },
    'settings.colors.cacheText': { 'zh-CN': '缓存命中率', 'zh-TW': '快取命中率', en: 'Cache hit rate' },
    'settings.colors.tokenTotal': { 'zh-CN': '累计 token 用量', 'zh-TW': '累計 token 用量', en: 'Total tokens' },
    'settings.colors.tokenAccent': { 'zh-CN': '其他 token 指标', 'zh-TW': '其他 token 指標', en: 'Token accent' },
    'settings.colors.note': { 'zh-CN': '注：高占用与超限告警色独立保留，不被常态颜色覆盖。', 'zh-TW': '註：高佔用與超限告警色獨立保留，不被常態顏色覆蓋。', en: 'Note: High-usage and overflow alert colors remain independent.' },
    'settings.colors.resetAll': { 'zh-CN': '全部恢复跟随主题', 'zh-TW': '全部恢復跟隨主題', en: 'Reset all to theme' },
    'drawer.expand': { 'zh-CN': '▼ 展开', 'zh-TW': '▼ 展開', en: '▼ Expand' },
    'drawer.collapse': { 'zh-CN': '▲ 收起', 'zh-TW': '▲ 收起', en: '▲ Collapse' },
    'drawer.expandSettings': { 'zh-CN': '▼ 展开设置', 'zh-TW': '▼ 展開設定', en: '▼ Expand' },
    'drawer.collapseSettings': { 'zh-CN': '▲ 收起设置', 'zh-TW': '▲ 收起設定', en: '▲ Collapse' },

    // 下拉菜单通用
    'dropdown.searchPlaceholder': { 'zh-CN': '🔍 搜索...', 'zh-TW': '🔍 搜尋...', en: '🔍 Search...' },
    'dropdown.empty': { 'zh-CN': '未找到匹配项', 'zh-TW': '找不到符合項目', en: 'No matching items' },
    'dropdown.modelSearch': { 'zh-CN': '🔍 搜索模型或厂商…', 'zh-TW': '🔍 搜尋模型或廠商…', en: '🔍 Search model or vendor…' },
    'dropdown.modelEmpty': { 'zh-CN': '未找到匹配的模型', 'zh-TW': '找不到符合的模型', en: 'No matching models' },
    'dropdown.speedSearch': { 'zh-CN': '🔍 搜索模型或档位…', 'zh-TW': '🔍 搜尋模型或檔位…', en: '🔍 Search model or effort…' },
    'dropdown.speedEmpty': { 'zh-CN': '未找到匹配的模型记录', 'zh-TW': '找不到符合的模型記錄', en: 'No matching speed records' },

    // Token 面板 & 颜色选择器 & 更新浮层
    'tokens.title': { 'zh-CN': '本机已记录用量', 'zh-TW': '本機已記錄用量', en: 'Local Recorded Usage' },
    'tokens.sourceLabel': { 'zh-CN': '来源:', 'zh-TW': '來源:', en: 'Source:' },
    'tokens.src.all': { 'zh-CN': '全部', 'zh-TW': '全部', en: 'All' },
    'tokens.src.desktop': { 'zh-CN': '桌面端', 'zh-TW': '桌面端', en: 'Desktop' },
    'tokens.src.cli': { 'zh-CN': 'CLI', 'zh-TW': 'CLI', en: 'CLI' },
    'tokens.card.total': { 'zh-CN': '累计处理 Token', 'zh-TW': '累計處理 Token', en: 'Total Tokens' },
    'tokens.card.includeCache': { 'zh-CN': '含缓存读取', 'zh-TW': '含快取讀取', en: 'Incl. cache reads' },
    'tokens.card.today': { 'zh-CN': '今日使用', 'zh-TW': '今日使用', en: 'Today' },
    'tokens.card.month': { 'zh-CN': '本月使用', 'zh-TW': '本月使用', en: 'This Month' },
    'tokens.card.year': { 'zh-CN': '年度使用', 'zh-TW': '年度使用', en: 'This Year' },
    'tokens.heat.title': { 'zh-CN': 'Token 活动', 'zh-TW': 'Token 活動', en: 'Token Activity' },
    'tokens.heat.daily': { 'zh-CN': '每天', 'zh-TW': '每天', en: 'Daily' },
    'tokens.heat.weekly': { 'zh-CN': '每周', 'zh-TW': '每週', en: 'Weekly' },
    'tokens.heat.monthly': { 'zh-CN': '每月', 'zh-TW': '每月', en: 'Monthly' },
    'tokens.heat.yearly': { 'zh-CN': '今年', 'zh-TW': '今年', en: 'Year' },
    'tokens.heat.cum': { 'zh-CN': '累计总量', 'zh-TW': '累計總量', en: 'Cumulative' },
    'tokens.heat.sumTokens': { 'zh-CN': '区间合计:', 'zh-TW': '區間合計:', en: 'Range total:' },
    'tokens.heat.sumDailyAvg': { 'zh-CN': '折合每天:', 'zh-TW': '折合每天:', en: 'Daily avg:' },
    'tokens.heat.sumActiveAvg': { 'zh-CN': '活跃日均:', 'zh-TW': '活躍日均:', en: 'Active avg:' },
    'tokens.heat.sumCacheRate': { 'zh-CN': '缓存命中:', 'zh-TW': '快取命中:', en: 'Cache hit:' },
    'tokens.heat.tip': { 'zh-CN': '点击或悬浮格子查看当日详细 Token 构成', 'zh-TW': '點擊或懸停格子檢視當日詳細 Token 構成', en: 'Click or hover a cell to view daily token breakdown' },
    'tokens.heat.less': { 'zh-CN': '少', 'zh-TW': '少', en: 'Less' },
    'tokens.heat.more': { 'zh-CN': '多', 'zh-TW': '多', en: 'More' },
    'tokens.colors.title': { 'zh-CN': '🎨 热力图色阶与面板外观自定义（默认跟随主题）', 'zh-TW': '🎨 熱力圖色階與面板外觀自訂（預設跟隨主題）', en: '🎨 Heatmap Palette & Panel Appearance' },
    'cp.title': { 'zh-CN': '🎨 颜色选取器', 'zh-TW': '🎨 顏色選取器', en: '🎨 Color Picker' },
    'cp.eyedropper': { 'zh-CN': '🖊 取色', 'zh-TW': '🖊 取色', en: '🖊 Pick' },
    'cp.moreFormats': { 'zh-CN': '更多格式 (RGB / HSL)', 'zh-TW': '更多格式 (RGB / HSL)', en: 'More formats (RGB / HSL)' },
    'cp.hint': { 'zh-CN': '支持直接输入或粘贴 HEX 色值', 'zh-TW': '支援直接輸入或貼上 HEX 色值', en: 'Type or paste a HEX color value' },
    'cp.followTheme': { 'zh-CN': '跟随主题', 'zh-TW': '跟隨主題', en: 'Follow Theme' },
    'colors.btn.restore': { 'zh-CN': '恢复', 'zh-TW': '恢復', en: 'Reset' },
    'colors.btn.preset': { 'zh-CN': '预设', 'zh-TW': '預設', en: 'Preset' },
    'colors.btn.restorePreset': { 'zh-CN': '恢复预设', 'zh-TW': '恢復預設', en: 'Reset Preset' },
    'colors.btn.restoreDefault': { 'zh-CN': '恢复默认', 'zh-TW': '恢復預設', en: 'Default' },
    'theme.light': { 'zh-CN': '浅色', 'zh-TW': '淺色', en: 'Light' },
    'theme.dark': { 'zh-CN': '深色', 'zh-TW': '深色', en: 'Dark' },
    'theme.autoTitle': { 'zh-CN': '当前主题：跟随宿主 ({mode})\n点击切换为：浅色模式', 'zh-TW': '目前主題：跟隨宿主 ({mode})\n點擊切換為：淺色模式', en: 'Theme: Follow IDE ({mode})\nClick to switch to Light' },
    'theme.lightTitle': { 'zh-CN': '当前主题：浅色模式 (固定)\n点击切换为：深色模式', 'zh-TW': '目前主題：淺色模式 (固定)\n點擊切換為：深色模式', en: 'Theme: Light (Fixed)\nClick to switch to Dark' },
    'theme.darkTitle': { 'zh-CN': '当前主题：深色模式 (固定)\n点击切换为：跟随宿主', 'zh-TW': '目前主題：深色模式 (固定)\n點擊切換為：跟隨宿主', en: 'Theme: Dark (Fixed)\nClick to switch to Follow IDE' },

    // 模块状态（客户端语言 / 代理）
    'mod.readFail': { 'zh-CN': '⚠️ 读取失败', 'zh-TW': '⚠️ 讀取失敗', en: '⚠️ Read Failed' },
    'mod.readErr': { 'zh-CN': '⚠️ 读取异常', 'zh-TW': '⚠️ 讀取異常', en: '⚠️ Read Error' },
    'mod.processing': { 'zh-CN': '正在处理…', 'zh-TW': '正在處理…', en: 'Processing…' },
    'mod.zh.failDetect': { 'zh-CN': '检测汉化状态失败: {err}', 'zh-TW': '偵測中文化狀態失敗: {err}', en: 'Failed to detect client language status: {err}' },
    'mod.zh.errDetect': { 'zh-CN': '检测汉化状态异常: {err}', 'zh-TW': '偵測中文化狀態異常: {err}', en: 'Error detecting client language status: {err}' },
    'mod.zh.badgeRestartEn': { 'zh-CN': '⏳ 需重启恢复英文', 'zh-TW': '⏳ 需重啟恢復英文', en: '⏳ Restart for English' },
    'mod.zh.badgeOffReady': { 'zh-CN': '⚪ 已关闭 (官方英文)', 'zh-TW': '⚪ 已關閉 (官方英文)', en: '⚪ English (Active)' },
    'mod.zh.badgeNotInstalled': { 'zh-CN': '⚪ 官方英文 (未注入汉化)', 'zh-TW': '⚪ 官方英文 (未注入中文化)', en: '⚪ English (Default)' },
    'mod.zh.badgeActive': { 'zh-CN': '🟢 已翻译生效', 'zh-TW': '🟢 已翻譯生效', en: '🟢 zh-CN Active' },
    'mod.zh.badgeNotInjected': { 'zh-CN': '⚠️ 磁盘未注入', 'zh-TW': '⚠️ 磁碟未注入', en: '⚠️ Not Injected' },
    'mod.zh.badgePendingRestart': { 'zh-CN': '⏳ 待重启客户端生效', 'zh-TW': '⏳ 待重啟用戶端生效', en: '⏳ Restart Required' },
    'mod.zh.descRestartEn': { 'zh-CN': '已切换为官方英文；当前界面仍保留已加载的中文 DOM 缓存，需完全退出并重新打开 Antigravity 客户端后彻底生效。', 'zh-TW': '已切換為官方英文；目前介面仍保留已載入的中文 DOM 快取，需完全結束並重新開啟 Antigravity 用戶端後徹底生效。', en: 'Switched to English; current UI still retains loaded Chinese DOM cache. Fully quit and reopen Antigravity to apply.' },
    'mod.zh.descOffReady': { 'zh-CN': '客户端当前保持官方原生英文（磁盘已具备简体中文资源与配置门禁，切换为简体中文并重启即可生效）。', 'zh-TW': '用戶端目前保持官方原生英文（磁碟已具備簡體中文資源與設定門禁，切換為簡體中文並重啟即可生效）。', en: 'Client is running native English (zh-CN resources are staged on disk; switch to zh-CN and restart to apply).' },
    'mod.zh.descOffNotInstalled': { 'zh-CN': '客户端汉化处于未安装状态，保持官方原生英文界面。', 'zh-TW': '用戶端中文化處於未安裝狀態，保持官方原生英文介面。', en: 'Client localization is not installed; running native English.' },
    'mod.zh.descActive': { 'zh-CN': '客户端简体中文运行中：DOM 监听器正常工作，左侧边栏与核心菜单已翻译。', 'zh-TW': '用戶端簡體中文執行中：DOM 監聽器正常運作，左側邊欄與核心選單已翻譯。', en: 'Client zh-CN localization is active.' },
    'mod.zh.descNeedInject': { 'zh-CN': '配置已开启简体中文，但当前磁盘 ASAR 未注入汉化资源；请重新运行 bash ./build-hakimi.sh 重建 哈基米.app。', 'zh-TW': '設定已開啟簡體中文，但目前磁碟 ASAR 未注入中文化資源；請重新執行 bash ./build-hakimi.sh 重建 哈基米.app。', en: 'zh-CN is enabled in config, but ASAR lacks localization injection. Rebuild with: bash ./build-hakimi.sh' },
    'mod.zh.descPendingRestart': { 'zh-CN': '简体中文代码已注入且配置已开启；需完全退出并重新打开 Antigravity 客户端加载生效。', 'zh-TW': '簡體中文程式碼已注入且設定已開啟；需完全結束並重新開啟 Antigravity 用戶端載入生效。', en: 'zh-CN localization is injected and enabled; quit and reopen Antigravity to take effect.' },
    'mod.zh.btnDisable': { 'zh-CN': '切换为官方英文 (需重启)', 'zh-TW': '切換為官方英文 (需重啟)', en: 'Switch to English (Restart)' },
    'mod.zh.btnEnable': { 'zh-CN': '切换为简体中文 (需重启)', 'zh-TW': '切換為簡體中文 (需重啟)', en: 'Switch to 简体中文 (Restart)' },
    'mod.zh.toggleFail': { 'zh-CN': '切换客户端语言失败', 'zh-TW': '切換用戶端語言失敗', en: 'Failed to switch client language' },

    // 模型卡片与列表细节
    'models.list.currentTag': { 'zh-CN': '当前', 'zh-TW': '目前', en: 'Current' },
    'models.list.conflictPill': { 'zh-CN': '多档位冲突', 'zh-TW': '多檔位衝突', en: 'Conflict' },
    'models.card.savedConflict': { 'zh-CN': '多档位冲突（请统一）', 'zh-TW': '多檔位衝突（請統一）', en: 'Conflict (pick one)' },
    'models.card.savedCustom': { 'zh-CN': '自定义 {val}', 'zh-TW': '自訂 {val}', en: 'Custom {val}' },
    'models.card.savedShortCustom': { 'zh-CN': '自定义', 'zh-TW': '自訂', en: 'Custom' },
    'models.card.clientFollowing': { 'zh-CN': '跟随模型', 'zh-TW': '跟隨模型', en: 'Follow Model' },
    'models.card.clientDefault': { 'zh-CN': '默认（未修改）', 'zh-TW': '預設（未修改）', en: 'Default (Original)' },
    'models.card.preRestart': { 'zh-CN': '重启前已观测：{val}', 'zh-TW': '重啟前已觀測：{val}', en: 'Before restart: {val}' },
    'models.card.serviceLimit': { 'zh-CN': '服务端报错上限：{val}', 'zh-TW': '伺服器端報錯上限：{val}', en: 'Server error limit: {val}' },
    'models.card.hintDynamic': { 'zh-CN': '已应用跟随模型；正在使用的模型实际预算需由对话请求确认。', 'zh-TW': '已套用跟隨模型；正在使用的模型實際預算需由對話請求確認。', en: 'Follow Model is active; exact per-model budget is confirmed during live chat.' },
    'models.card.hintSavedDiff': { 'zh-CN': '已保存目标（{saved}）与客户端当前配置（{client}）不同；点击下方「保存并应用」写入客户端。', 'zh-TW': '已儲存目標（{saved}）與用戶端目前設定（{client}）不同；點擊下方「儲存並套用」寫入用戶端。', en: 'Saved target ({saved}) differs from client active ({client}); click "Save & Apply" to update.' },
    'models.card.hintRestartWait': { 'zh-CN': '新设置已写入客户端，重启后生效，目前对话仍使用旧设置。', 'zh-TW': '新設定已寫入用戶端，重啟後生效，目前對話仍使用舊設定。', en: 'New setting written to client; restart required before new chats use it.' },
    'models.card.speedLine': { 'zh-CN': '{effort}：中位 {tps} tok/s · {n} 条', 'zh-TW': '{effort}：中位 {tps} tok/s · {n} 筆', en: '{effort}: median {tps} tok/s · {n}' },
    'models.card.defaultEffort': { 'zh-CN': '标准', 'zh-TW': '標準', en: 'Standard' },
    'models.mismatch': { 'zh-CN': '客户端重启后读到的配置（{actual}）与目标不一致，请重新应用。', 'zh-TW': '用戶端重啟後讀到的設定（{actual}）與目標不一致，請重新套用。', en: 'Client loaded ({actual}) after restart, which differs from target. Please reapply.' },
    'models.meta.modeLine': { 'zh-CN': '配置 {cfg} / 实测 {obs}', 'zh-TW': '設定 {cfg} / 實測 {obs}', en: 'Config {cfg} / Observed {obs}' },
    'models.meta.unobserved': { 'zh-CN': '未观测', 'zh-TW': '未觀測', en: 'Unobserved' },
    'models.meta.backupOk': { 'zh-CN': '已备份完整', 'zh-TW': '已備份完整', en: 'Backed up' },
    'models.meta.backupNone': { 'zh-CN': '无（未修改原版）', 'zh-TW': '無（未修改原版）', en: 'None (original)' },
    'models.copyOk': { 'zh-CN': '已复制链接', 'zh-TW': '已複製連結', en: 'Link copied' },
    'models.linkOpened': { 'zh-CN': '已在系统默认浏览器中打开原作者帖子', 'zh-TW': '已在系統預設瀏覽器中開啟原作者文章', en: 'Opened original author post in default browser' },
    'models.linkCopyFallback': { 'zh-CN': '无法直接唤起外部浏览器，原作者帖子链接已复制到剪贴板，可直接在浏览器粘贴访问。', 'zh-TW': '無法直接開啟外部瀏覽器，原作者文章連結已複製到剪貼簿，可直接在瀏覽器貼上存取。', en: 'Could not launch browser; author post URL copied to clipboard.' },
    'models.copyFail': { 'zh-CN': '无法自动打开，请手动复制：{url}', 'zh-TW': '無法自動開啟，請手動複製：{url}', en: 'Could not open automatically. URL: {url}' },
    'models.validation.dynamicDesc': { 'zh-CN': '跟随模型：所有模型使用同一种方式，每个模型按自己支持的长度分配，实际预算可能不同。', 'zh-TW': '跟隨模型：所有模型使用同一種方式，每個模型依自身支援的長度分配，實際預算可能不同。', en: 'Follow Model: each model uses its own supported limit; active budgets may differ.' },
    'models.validation.defaultDesc': { 'zh-CN': '默认：使用客户端原本的长度。', 'zh-TW': '預設：使用用戶端原本的長度。', en: 'Default: uses the native client limit.' },
    'models.validation.outOfRange': { 'zh-CN': '超出可设置范围（{min} – {max}）', 'zh-TW': '超出可設定範圍（{min} – {max}）', en: 'Out of allowed range ({min} – {max})' },
    'models.validation.tooSmall': { 'zh-CN': '设置值 {val} 偏小，可能很快触发上下文压缩。', 'zh-TW': '設定值 {val} 偏小，可能很快觸發上下文壓縮。', en: 'Value {val} is small and may trigger early compression.' },
    'models.validation.aboveService': { 'zh-CN': '高于最近一次服务端报错上限（{val}）。', 'zh-TW': '高於最近一次伺服器端報錯上限（{val}）。', en: 'Above recent server error limit ({val}).' },
    'models.card.observedWaitRestart': { 'zh-CN': '重启后尚未观测，发一条消息后更新', 'zh-TW': '重啟後尚未觀測，發送一則訊息後更新', en: 'Not observed after restart; send a message to update' },
    'models.card.observedTitle': { 'zh-CN': '实际分配预算：{val} tokens', 'zh-TW': '實際分配預算：{val} tokens', en: 'Allocated budget: {val} tokens' },
    'models.card.preRestartTitle': { 'zh-CN': '重启前预算：{val} tokens', 'zh-TW': '重啟前預算：{val} tokens', en: 'Budget before restart: {val} tokens' },
    'models.card.serviceLimitTitle': { 'zh-CN': '服务端报错上限：{val} tokens', 'zh-TW': '伺服器端報錯上限：{val} tokens', en: 'Server error limit: {val} tokens' },
    'models.card.speedLineText': { 'zh-CN': '{prefix}{tps} tokens/秒 · 近 {count} 次中位数{low}{ts}', 'zh-TW': '{prefix}{tps} tokens/秒 · 近 {count} 次中位數{low}{ts}', en: '{prefix}{tps} tok/s · median of {count}{low}{ts}' },
    'models.card.lowSampleParen': { 'zh-CN': '（样本少）', 'zh-TW': '（樣本少）', en: ' (low n)' },
    'models.card.hintDiffClient': { 'zh-CN': '与客户端当前使用的长度不同。应用后，所有模型都会改用这个长度。', 'zh-TW': '與用戶端目前使用的長度不同。套用後，所有模型都會改用此長度。', en: 'Differs from current client setting. Applying will update all models.' },
    'models.card.hintBelowSet': { 'zh-CN': '实际分配低于设置值，可能受模型或服务端限制。', 'zh-TW': '實際分配低於設定值，可能受模型或伺服器端限制。', en: 'Allocated budget is lower than configured; may be capped by model or server.' },
    'models.conflict.useThis': { 'zh-CN': '用这个', 'zh-TW': '用這個', en: 'Use this' },
    'models.conflict.orCustom': { 'zh-CN': '或重新设定一个统一值', 'zh-TW': '或重新設定一個統一值', en: 'Or set a unified value' },
    'models.conflict.selfSet': { 'zh-CN': '自己设置', 'zh-TW': '自行設定', en: 'Set manually' },
    'models.dropdown.empty': { 'zh-CN': '暂无已知模型', 'zh-TW': '暫無已知模型', en: 'No models yet' },

    // 速度图内部与提示
    'speed.unitSec': { 'zh-CN': '{val} 秒', 'zh-TW': '{val} 秒', en: '{val} s' },
    'speed.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
    'speed.originProbe': { 'zh-CN': '主动测试', 'zh-TW': '主動測試', en: 'Probe' },
    'speed.tip.samples': { 'zh-CN': '样本数：{n}{low}', 'zh-TW': '樣本數：{n}{low}', en: 'Samples: {n}{low}' },
    'speed.tip.timeRange': { 'zh-CN': '时间范围：{range}', 'zh-TW': '時間範圍：{range}', en: 'Range: {range}' },
    'speed.tip.medOut': { 'zh-CN': '输出 tokens 中位数：{val}', 'zh-TW': '輸出 tokens 中位數：{val}', en: 'Median output tokens: {val}' },
    'speed.tip.medIn': { 'zh-CN': '输入 tokens 中位数：{val}', 'zh-TW': '輸入 tokens 中位數：{val}', en: 'Median input tokens: {val}' },
    'speed.tip.time': { 'zh-CN': '时间：{val}', 'zh-TW': '時間：{val}', en: 'Time: {val}' },
    'speed.tip.output': { 'zh-CN': '输出：{val} tokens', 'zh-TW': '輸出：{val} tokens', en: 'Output: {val} tokens' },
    'speed.tip.ttft': { 'zh-CN': '首字延迟：{val}', 'zh-TW': '首字延遲：{val}', en: 'TTFT: {val}' },
    'speed.tip.origin': { 'zh-CN': '来源：{val}', 'zh-TW': '來源：{val}', en: 'Source: {val}' },
    'speed.tip.tpsLine': { 'zh-CN': '#{idx} · {tps} tokens/秒', 'zh-TW': '#{idx} · {tps} tokens/秒', en: '#{idx} · {tps} tok/s' },

      // 悬停气泡与顶部胶囊
      'tip.title.normal': { 'zh-CN': '上下文窗口：', 'zh-TW': '上下文視窗：', en: 'Context window:' },
      'tip.title.stale': { 'zh-CN': '上下文窗口（数据过期）：', 'zh-TW': '上下文視窗（資料過期）：', en: 'Context window (stale):' },
      'tip.title.high90': { 'zh-CN': '上下文窗口（高占用告警）：', 'zh-TW': '上下文視窗（高佔用警示）：', en: 'Context window (high usage):' },
      'tip.title.high75': { 'zh-CN': '上下文窗口（占用偏高）：', 'zh-TW': '上下文視窗（佔用偏高）：', en: 'Context window (elevated):' },
      'tip.title.est': { 'zh-CN': '上下文窗口（本地估算）：', 'zh-TW': '上下文視窗（本機估算）：', en: 'Context window (local est.):' },
      'tip.pct.staleVal': { 'zh-CN': '{used}% 已用（剩余 {rem}% · 统计延迟）', 'zh-TW': '{used}% 已用（剩餘 {rem}% · 統計延遲）', en: '{used}% used ({rem}% left · delayed)' },
      'tip.pct.staleUnknown': { 'zh-CN': '统计读取延迟（剩余未知）', 'zh-TW': '統計讀取延遲（剩餘未知）', en: 'Stats delayed (remaining unknown)' },
      'tip.pct.high90': { 'zh-CN': '{used}% 已用（剩余 {rem}% · 接近上限）', 'zh-TW': '{used}% 已用（剩餘 {rem}% · 接近上限）', en: '{used}% used ({rem}% left · near limit)' },
      'tip.pct.high75': { 'zh-CN': '{used}% 已用（剩余 {rem}% · 占用偏高）', 'zh-TW': '{used}% 已用（剩餘 {rem}% · 佔用偏高）', en: '{used}% used ({rem}% left · elevated)' },
      'tip.pct.normal': { 'zh-CN': '{used}% 已用（剩余 {rem}%）', 'zh-TW': '{used}% 已用（剩餘 {rem}%）', en: '{used}% used ({rem}% left)' },
      'tip.pct.noBudget': { 'zh-CN': '容量未知（未返回上限）', 'zh-TW': '容量未知（未回傳上限）', en: 'Limit unknown (not returned)' },
      'tip.pct.estOnly': { 'zh-CN': '真实占比未知（仅估算）', 'zh-TW': '真實佔比未知（僅估算）', en: 'Actual % unknown (estimate only)' },
      'tip.pct.notReady': { 'zh-CN': '数据尚未就绪', 'zh-TW': '資料尚未就緒', en: 'Data not ready' },
      'tip.detail.usedOfBudget': { 'zh-CN': '已用 {used} token，共 {budget}{inc}', 'zh-TW': '已用 {used} token，共 {budget}{inc}', en: '{used} / {budget} tokens used{inc}' },
      'tip.detail.usedNoBudget': { 'zh-CN': '已用 {used} token，总容量未知', 'zh-TW': '已用 {used} token，總容量未知', en: '{used} tokens used, limit unknown' },
      'tip.detail.estUsed': { 'zh-CN': '已用 ≈ {used} token{budget}', 'zh-TW': '已用 ≈ {used} token{budget}', en: 'Used ≈ {used} tokens{budget}' },
      'tip.detail.estBudgetPart': { 'zh-CN': '，共 {budget}', 'zh-TW': '，共 {budget}', en: ' of {budget}' },
      'tip.detail.estNoBudgetPart': { 'zh-CN': '，总容量未知', 'zh-TW': '，總容量未知', en: ', limit unknown' },
      'tip.detail.waitBg': { 'zh-CN': '正在等待后台更新统计数据', 'zh-TW': '正在等待背景更新統計資料', en: 'Waiting for background stats update' },
      'tip.detail.readingSession': { 'zh-CN': '正在读取当前会话上下文用量…', 'zh-TW': '正在讀取目前工作階段上下文用量…', en: 'Reading current session context usage…' },
      'badge.noSession': { 'zh-CN': '未打开会话', 'zh-TW': '未開啟工作階段', en: 'No active chat' },
      'badge.clickOpen': { 'zh-CN': ' · 点击查看详情', 'zh-TW': ' · 點擊檢視詳情', en: ' · Click to view details' },
      'badge.contexts': { 'zh-CN': 'contexts', 'zh-TW': 'contexts', en: 'contexts' },
      'badge.delayed': { 'zh-CN': '统计延迟', 'zh-TW': '統計延遲', en: 'Delayed' },
      'badge.actualUnknown': { 'zh-CN': '真实量未知', 'zh-TW': '真實量未知', en: 'Actual unknown' },
      'badge.tokensTitle': { 'zh-CN': 'Token 用量一览（点击展开详情）', 'zh-TW': 'Token 用量一覽（點擊展開詳情）', en: 'Token Usage Overview (click to open)' },
      'badge.speedCalc': { 'zh-CN': '计算中…', 'zh-TW': '計算中…', en: 'Calculating…' },
      'badge.speedHoverIdle': { 'zh-CN': ' · 待生成', 'zh-TW': ' · 待生成', en: ' · Idle' },
      'badge.speedTitleIdle': { 'zh-CN': '模型输出速度与耗时 (tok/s)', 'zh-TW': '模型輸出速度與耗時 (tok/s)', en: 'Model output speed & latency (tok/s)' },
      'badge.speedTitleWait': { 'zh-CN': '正在等待模型返回或计算生成指标…', 'zh-TW': '正在等待模型回傳或計算生成指標…', en: 'Waiting for model response or metrics…' },
      'badge.speedTitleDetail': { 'zh-CN': '最新模型输出速度：{tps} tok/s{streaming}\n总耗时：{duration}s (首字 {ttft}s + 流式 {streamSec}s)\n本次产出：{output} tokens', 'zh-TW': '最新模型輸出速度：{tps} tok/s{streaming}\n總耗時：{duration}s (首字 {ttft}s + 流式 {streamSec}s)\n本次產出：{output} tokens', en: 'Latest output speed: {tps} tok/s{streaming}\nTotal: {duration}s (TTFT {ttft}s + streaming {streamSec}s)\nOutput: {output} tokens' },
      'badge.speedStreamingPart': { 'zh-CN': ' (流式 {tps} tok/s)', 'zh-TW': ' (流式 {tps} tok/s)', en: ' (streaming {tps} tok/s)' },
      'badge.cacheWide': { 'zh-CN': '缓存 {pct}%', 'zh-TW': '快取 {pct}%', en: 'Cache {pct}%' },
      'badge.cacheCalcWide': { 'zh-CN': '缓存 …', 'zh-TW': '快取 …', en: 'Cache …' },
      'badge.cacheIdleWide': { 'zh-CN': '缓存 --%', 'zh-TW': '快取 --%', en: 'Cache --%' },
      'badge.cacheTitleIdle': { 'zh-CN': '上下文缓存命中率', 'zh-TW': '上下文快取命中率', en: 'Context cache hit rate' },
      'cache.tip.idleTitle': { 'zh-CN': '上下文缓存命中率：待统计', 'zh-TW': '上下文快取命中率：待統計', en: 'Context Cache Hit Rate: Idle' },
      'cache.tip.idleDesc': { 'zh-CN': '打开对话并完成一轮请求后，将实时统计缓存复用比例。', 'zh-TW': '開啟對話並完成一輪請求後，將即時統計快取複用比例。', en: 'Cache reuse ratio will appear after a completed chat turn.' },
      'cache.tip.title': { 'zh-CN': '本轮缓存命中率：{pct}%', 'zh-TW': '本輪快取命中率：{pct}%', en: 'Turn Cache Hit Rate: {pct}%' },
      'cache.tip.titleLow': { 'zh-CN': '⚠ 缓存命中率过低：{pct}%', 'zh-TW': '⚠ 快取命中率過低：{pct}%', en: '⚠ Low Cache Hit Rate: {pct}%' },
      'cache.tip.titleWarn': { 'zh-CN': '⚡ 缓存命中率偏低：{pct}%', 'zh-TW': '⚡ 快取命中率偏低：{pct}%', en: '⚡ Reduced Cache Hit Rate: {pct}%' },
      'cache.tip.breakdown': { 'zh-CN': '本轮复用 {cached} · 未缓存新增 {uncached}（共 {total}）', 'zh-TW': '本輪複用 {cached} · 未快取新增 {uncached}（共 {total}）', en: 'Reused {cached} · Uncached {uncached} (total {total})' },
      'cache.tip.sessionLine': { 'zh-CN': '本会话累计命中 {pct}%（{turns} 轮，共复用 {cached}）', 'zh-TW': '本工作階段累計命中 {pct}%（{turns} 輪，共複用 {cached}）', en: 'Session cumulative: {pct}% ({turns} turns, {cached} reused)' },
      'cache.tip.warnHint': { 'zh-CN': '未命中部分需重新处理，可能消耗更多输入 Token（常见于频繁改动前置上下文或缓存过期）。', 'zh-TW': '未命中部分需重新處理，可能消耗更多輸入 Token（常見於頻繁改動前置上下文或快取過期）。', en: 'Uncached input is reprocessed, consuming more input tokens (often from prefix edits or cache expiry).' },
      'cache.tip.coldHint': { 'zh-CN': '首轮建缓存或短上下文（正常冷启动，后续轮次通常会复用）。', 'zh-TW': '首輪建快取或短上下文（正常冷啟動，後續輪次通常會複用）。', en: 'Initial cold cache or short context (subsequent turns typically reuse it).' },

      // 折叠抽屉开关
      'drawer.colors.expand': { 'zh-CN': '▼ 展开设置', 'zh-TW': '▼ 展開設定', en: '▼ Expand' },
      'drawer.colors.collapse': { 'zh-CN': '▲ 收起设置', 'zh-TW': '▲ 收起設定', en: '▲ Collapse' },

      // 会话关键摘要 & 技术明细
      'key.overflowUsed': { 'zh-CN': '超限', 'zh-TW': '超限', en: 'Exceeded' },
      'key.overflowRem': { 'zh-CN': '0 (已溢出)', 'zh-TW': '0 (已溢位)', en: '0 (Overflow)' },
      'key.estShort': { 'zh-CN': '约 {val} (估算)', 'zh-TW': '約 {val} (估算)', en: '~{val} (est.)' },
      'key.estPrefix': { 'zh-CN': '约 {val}', 'zh-TW': '約 {val}', en: '~{val}' },
      'key.pending': { 'zh-CN': '待确认', 'zh-TW': '待確認', en: 'Pending' },
      'key.pill.tight': { 'zh-CN': '紧张', 'zh-TW': '緊張', en: 'Critical' },
      'key.pill.elevated': { 'zh-CN': '偏高', 'zh-TW': '偏高', en: 'High' },
      'key.pill.normal': { 'zh-CN': '正常', 'zh-TW': '正常', en: 'Normal' },
      'key.pill.est': { 'zh-CN': '估算', 'zh-TW': '估算', en: 'Estimate' },
      'key.pill.reading': { 'zh-CN': '读取中', 'zh-TW': '讀取中', en: 'Reading' },
      'key.takeaway.90': { 'zh-CN': '⚠ 上下文已消耗 {pct}%，仅剩约 {rem} tokens，接近预算上限！建议清理冗余上下文。', 'zh-TW': '⚠ 上下文已消耗 {pct}%，僅剩約 {rem} tokens，接近預算上限！建議清理多餘上下文。', en: '⚠ Context usage is at {pct}% (~{rem} tokens left), near the limit. Consider trimming context.' },
      'key.takeaway.75': { 'zh-CN': '⚡ 已使用 {pct}%，剩余可用空间约 {rem} tokens，注意大文件或长输出。', 'zh-TW': '⚡ 已使用 {pct}%，剩餘可用空間約 {rem} tokens，注意大型檔案或長輸出。', en: '⚡ {pct}% used (~{rem} tokens left). Watch large files or long outputs.' },
      'key.takeaway.ok': { 'zh-CN': '✔ 当前用量健康（{pct}%），剩余可用空间充足（约 {rem} tokens），可正常继续对话。', 'zh-TW': '✔ 目前用量健康（{pct}%），剩餘可用空間充足（約 {rem} tokens），可正常繼續對話。', en: '✔ Healthy usage ({pct}%), plenty of room (~{rem} tokens left).' },
      'key.takeaway.est': { 'zh-CN': 'ℹ 当前主要依赖本地估算或待服务端返回实际统计，暂不计算精确剩余空间。', 'zh-TW': 'ℹ 目前主要依賴本機估算或待伺服器端回傳實際統計，暫不計算精確剩餘空間。', en: 'ℹ Relying on local estimates or awaiting server stats; exact remaining space unavailable.' },
      'speed.pill.fast': { 'zh-CN': '极速', 'zh-TW': '極速', en: 'Fast' },
      'speed.pill.smooth': { 'zh-CN': '流畅', 'zh-TW': '流暢', en: 'Smooth' },
      'speed.pill.good': { 'zh-CN': '良好', 'zh-TW': '良好', en: 'Good' },
      'speed.pill.slow': { 'zh-CN': '偏慢', 'zh-TW': '偏慢', en: 'Slow' },
      'speed.pill.calc': { 'zh-CN': '计算中', 'zh-TW': '計算中', en: 'Calculating' },
      'speed.pill.idle': { 'zh-CN': '待生成', 'zh-TW': '待生成', en: 'Idle' },
      'speed.takeaway.ok': { 'zh-CN': '✔ 输出{tone}（{tps} tok/s{stream}），总耗时 {dur}s 内生成 {tok} tokens{model}。', 'zh-TW': '✔ 輸出{tone}（{tps} tok/s{stream}），總耗時 {dur}s 內產生 {tok} tokens{model}。', en: '✔ Output {tone} ({tps} tok/s{stream}), generated {tok} tokens in {dur}s{model}.' },
      'speed.tone.smooth': { 'zh-CN': '流畅', 'zh-TW': '流暢', en: 'smooth' },
      'speed.tone.steady': { 'zh-CN': '平稳', 'zh-TW': '平穩', en: 'steady' },
      'speed.streamPart': { 'zh-CN': '，纯流式传输达 {tps} tok/s', 'zh-TW': '，純串流傳輸達 {tps} tok/s', en: ', streaming {tps} tok/s' },
      'speed.takeaway.idle': { 'zh-CN': 'ℹ 等待当前或下一次模型输出完成，将自动计算精确输出速度 (tok/s)、首字延迟与总耗时。', 'zh-TW': 'ℹ 等待目前或下一次模型輸出完成，將自動計算精確輸出速度 (tok/s)、首字延遲與總耗時。', en: 'ℹ Waiting for the next model response to measure output speed (tok/s), TTFT, and duration.' },
      'cache.pill.high': { 'zh-CN': '高效复用', 'zh-TW': '高效複用', en: 'High Hit' },
      'cache.pill.good': { 'zh-CN': '正常', 'zh-TW': '正常', en: 'Normal' },
      'cache.pill.cold': { 'zh-CN': '冷启动', 'zh-TW': '冷啟動', en: 'Cold Start' },
      'cache.pill.warn': { 'zh-CN': '命中偏低', 'zh-TW': '命中偏低', en: 'Reduced' },
      'cache.pill.low': { 'zh-CN': '命中过低', 'zh-TW': '命中過低', en: 'Low Hit' },
      'cache.pill.idle': { 'zh-CN': '待统计', 'zh-TW': '待統計', en: 'Idle' },
      'cache.takeaway.cold': { 'zh-CN': 'ℹ 当前为首轮冷启动或短输入（总输入 {total} tokens，复用 {cached}），属于正常建缓存阶段。', 'zh-TW': 'ℹ 目前為首輪冷啟動或短輸入（總輸入 {total} tokens，複用 {cached}），屬於正常建快取階段。', en: 'ℹ Initial cold start or short input ({total} total tokens, {cached} cached); normal cache warmup.' },
      'cache.takeaway.low': { 'zh-CN': '⚠ 缓存命中率过低（仅 {pct}%）：本轮多达 {uncached} tokens 未命中缓存，需要重新处理输入，将显著增加 Token 消耗！可能原因：长时间未对话导致缓存过期、切换了模型/系统提示，或前置上下文被修改。', 'zh-TW': '⚠ 快取命中率過低（僅 {pct}%）：本輪多達 {uncached} tokens 未命中快取，需要重新處理輸入，將顯著增加 Token 消耗！可能原因：長時間未對話導致快取過期、切換了模型／系統提示，或前置上下文被修改。', en: '⚠ Very low cache hit rate ({pct}%): {uncached} tokens were uncached and reprocessed this turn, increasing token consumption. Possible causes: cache TTL expiry, model/prefix change, or history rewrite.' },
      'cache.takeaway.warn': { 'zh-CN': '⚡ 缓存命中率偏低（{pct}%）：本轮新增未缓存输入 {uncached} tokens，复用 {cached} tokens；若非刚插入大文件，请留意缓存是否部分失效。', 'zh-TW': '⚡ 快取命中率偏低（{pct}%）：本輪新增未快取輸入 {uncached} tokens，複用 {cached} tokens；若非剛插入大型檔案，請留意快取是否部分失效。', en: '⚡ Reduced cache hit rate ({pct}%): {uncached} uncached vs {cached} cached tokens. Unless adding large files, check if prefix cache partially invalidated.' },
      'cache.takeaway.high': { 'zh-CN': '✔ 缓存高效复用（{pct}%）：本轮 {total} 输入中直接命中 {cached} tokens，仅重算 {uncached} tokens。', 'zh-TW': '✔ 快取高效複用（{pct}%）：本輪 {total} 輸入中直接命中 {cached} tokens，僅重算 {uncached} tokens。', en: '✔ High cache efficiency ({pct}%): {cached} of {total} input tokens reused; only {uncached} uncached.' },
      'cache.takeaway.good': { 'zh-CN': '✔ 缓存正常复用（{pct}%）：复用 {cached} tokens，新增未缓存 {uncached} tokens。', 'zh-TW': '✔ 快取正常複用（{pct}%）：複用 {cached} tokens，新增未快取 {uncached} tokens。', en: '✔ Normal cache reuse ({pct}%): {cached} cached, {uncached} uncached tokens.' },
      'cache.takeaway.idle': { 'zh-CN': 'ℹ 等待请求返回输入明细后，将自动计算上下文缓存命中率与低命中提醒。', 'zh-TW': 'ℹ 等待請求回傳輸入明細後，將自動計算上下文快取命中率與低命中提醒。', en: 'ℹ Waiting for request usage details to calculate cache hit rate and low-hit alerts.' },

      // 热力图与 Token 用量弹窗
      'heat.today': { 'zh-CN': '（今日）', 'zh-TW': '（今日）', en: ' (Today)' },
      'heat.firstUse': { 'zh-CN': '（首次使用）', 'zh-TW': '（首次使用）', en: ' (First use)' },
      'heat.future': { 'zh-CN': '未来日期（待产生记录）', 'zh-TW': '未來日期（待產生記錄）', en: 'Future date (no records yet)' },
      'heat.prompt': { 'zh-CN': '提示词', 'zh-TW': '提示詞', en: 'Prompt' },
      'heat.output': { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Output' },
      'heat.cache': { 'zh-CN': '缓存', 'zh-TW': '快取', en: 'Cache' },
      'heat.weeklyTotal': { 'zh-CN': '周累计 · 折合日均 {avg} Tokens', 'zh-TW': '週累計 · 折合日均 {avg} Tokens', en: 'Weekly Total · Avg {avg} Tokens/d' },
      'heat.cumSuffix': { 'zh-CN': ' (累计)', 'zh-TW': ' (累計)', en: ' (Cumulative)' },
      'heat.cumTotal': { 'zh-CN': '截至当日累计 · 折合日均 {avg} Tokens', 'zh-TW': '截至當日累計 · 折合日均 {avg} Tokens', en: 'Cumulative to Date · Avg {avg} Tokens/d' },
      'heat.activeDays': { 'zh-CN': '{avg} Tokens ({days}天)', 'zh-TW': '{avg} Tokens ({days}天)', en: '{avg} Tokens ({days}d)' },
      'heat.peak': { 'zh-CN': '峰值', 'zh-TW': '峰值', en: 'Peak' },

      // 模型卡片折叠详情、历史分组与按钮状态补齐
      'models.card.detailsToggle': { 'zh-CN': '实测预算、速度与内部详情', 'zh-TW': '實測預算、速度與內部詳情', en: 'Observed budget, speed & details' },
      'models.list.historyGroup': { 'zh-CN': '仅历史记录 / 本地设置', 'zh-TW': '僅歷史記錄 / 本機設定', en: 'History / Local Only' },
      'models.list.historyTag': { 'zh-CN': '仅历史', 'zh-TW': '僅歷史', en: 'History' },
      'models.btn.partialBlocked': { 'zh-CN': '需先还原后端', 'zh-TW': '需先還原後端', en: 'Restore backend first' },
      'models.btn.retryApply': { 'zh-CN': '重新检测并应用', 'zh-TW': '重新偵測並套用', en: 'Retry detect & apply' },
      'models.btn.unsupported': { 'zh-CN': '当前环境不可应用', 'zh-TW': '目前環境無法套用', en: 'Unsupported environment' },
      'header.theme.aria': { 'zh-CN': '切换浅色/深色主题', 'zh-TW': '切換淺色/深色主題', en: 'Toggle light/dark theme' },
      'header.theme.title': { 'zh-CN': '当前：跟随IDE（点击切换：浅色 / 深色 / 自动）', 'zh-TW': '目前：跟隨IDE（點擊切換：淺色 / 深色 / 自動）', en: 'Current: Follow IDE (click to cycle Light / Dark / Auto)' },

      'quota.label': { 'zh-CN': '模型额度', 'zh-TW': '模型額度', en: 'Model quota' },
      'quota.unavailable': { 'zh-CN': '暂无额度数据', 'zh-TW': '暫無額度資料', en: 'Quota unavailable' },
      'quota.windowUsed': { 'zh-CN': '{window}已用 {percent}%', 'zh-TW': '{window}已用 {percent}%', en: '{window} · {percent}% used' },
      'quota.window.5h': { 'zh-CN': '5 小时', 'zh-TW': '5 小時', en: '5h' },
      'quota.window.daily': { 'zh-CN': '每日', 'zh-TW': '每日', en: 'Daily' },
      'quota.window.weekly': { 'zh-CN': '本周', 'zh-TW': '本週', en: 'Weekly' },
      'quota.used': { 'zh-CN': '已用 {percent}%', 'zh-TW': '已用 {percent}%', en: '{percent}% used' },
      'quota.remaining': { 'zh-CN': '剩余 {percent}%', 'zh-TW': '剩餘 {percent}%', en: '{percent}% remaining' },
      'quota.windowRemaining': { 'zh-CN': '{window}剩余 {percent}%', 'zh-TW': '{window}剩餘 {percent}%', en: '{window} · {percent}% remaining' },
      'quota.mode.used': { 'zh-CN': '已用', 'zh-TW': '已用', en: 'Used' },
      'quota.mode.remaining': { 'zh-CN': '剩余', 'zh-TW': '剩餘', en: 'Left' },
      'quota.mode.showUsed': { 'zh-CN': '显示已用额度', 'zh-TW': '顯示已用額度', en: 'Show quota used' },
      'quota.mode.showRemaining': { 'zh-CN': '显示剩余额度', 'zh-TW': '顯示剩餘額度', en: 'Show remaining quota' },
      'quota.resetAt': { 'zh-CN': '重置：{time}', 'zh-TW': '重設：{time}', en: 'Resets: {time}' },
      'quota.resetIn.dh': { 'zh-CN': '{d}天{h}时重置', 'zh-TW': '{d}天{h}時重設', en: '{d}d {h}h' },
      'quota.resetIn.d': { 'zh-CN': '{d}天重置', 'zh-TW': '{d}天重設', en: '{d}d' },
      'quota.resetIn.hm': { 'zh-CN': '{h}时{m}分重置', 'zh-TW': '{h}時{m}分重設', en: '{h}h {m}m' },
      'quota.resetIn.h': { 'zh-CN': '{h}小时重置', 'zh-TW': '{h}小時重設', en: '{h}h' },
      'quota.resetIn.m': { 'zh-CN': '{m}分重置', 'zh-TW': '{m}分重設', en: '{m}m' },
      'quota.resetIn.soon': { 'zh-CN': '即将重置', 'zh-TW': '即將重設', en: 'soon' },
      'quota.toggle5h.show': { 'zh-CN': '展开 5 小时额度', 'zh-TW': '展開 5 小時額度', en: 'Show 5h quota' },
      'quota.toggle5h.hide': { 'zh-CN': '收起 5 小时额度（仅显示本周）', 'zh-TW': '收起 5 小時額度（僅顯示本週）', en: 'Hide 5h quota (weekly only)' },
      'quota.minimize': { 'zh-CN': '收起为状态小点', 'zh-TW': '收起為狀態小點', en: 'Minimize to dot' },
      'quota.expand': { 'zh-CN': '展开模型额度', 'zh-TW': '展開模型額度', en: 'Expand model quota' },
      'quota.effort.prefix': { 'zh-CN': 'Effort', 'zh-TW': 'Effort', en: 'Effort' },
      'quota.effort.upTip': { 'zh-CN': '提高思考档位 → {next}', 'zh-TW': '提高思考檔位 → {next}', en: 'Increase effort → {next}' },
      'quota.effort.downTip': { 'zh-CN': '降低思考档位 → {next}', 'zh-TW': '降低思考檔位 → {next}', en: 'Decrease effort → {next}' },
      'quota.effort.cycleTip': { 'zh-CN': '点击循环切换档位 → {next}', 'zh-TW': '點擊循環切換檔位 → {next}', en: 'Click to cycle effort → {next}' },
      'quota.effort.currentOnly': { 'zh-CN': '当前思考档位：{effort}', 'zh-TW': '目前思考檔位：{effort}', en: 'Current effort: {effort}' },
      'quota.effort.atMax': { 'zh-CN': '已是最高档位 · {effort}', 'zh-TW': '已是最高檔位 · {effort}', en: 'Already at max effort · {effort}' },
      'quota.effort.atMin': { 'zh-CN': '已是最低档位 · {effort}', 'zh-TW': '已是最低檔位 · {effort}', en: 'Already at lowest effort · {effort}' },
      'quota.effort.none': { 'zh-CN': '当前模型不支持切换 Effort', 'zh-TW': '目前模型不支援切換 Effort', en: 'Current model has no effort levels' },
      'quota.shortcuts.btnTitle': { 'zh-CN': '模型 / Effort 快捷切换设置', 'zh-TW': '模型 / Effort 快捷切換設定', en: 'Model & Effort shortcuts' },
      'quota.shortcuts.btnTitleCount': { 'zh-CN': '模型 / Effort 快捷切换设置（已设 {n} 项）', 'zh-TW': '模型 / Effort 快捷切換設定（已設 {n} 項）', en: 'Model & Effort shortcuts ({n} set)' },
      'quota.shortcuts.title': { 'zh-CN': '快捷切换设置', 'zh-TW': '快捷切換設定', en: 'Quick Switch Shortcuts' },
      'quota.shortcuts.actionsTitle': { 'zh-CN': '快速切换动作', 'zh-TW': '快速切換動作', en: 'Quick actions' },
      'quota.shortcuts.presetsTitle': { 'zh-CN': '直达模型 / 档位', 'zh-TW': '直達模型 / 檔位', en: 'Direct model / effort' },
      'quota.shortcuts.addPreset': { 'zh-CN': '+ 添加', 'zh-TW': '+ 新增', en: '+ Add' },
      'quota.shortcuts.cancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
      'quota.shortcuts.confirmAdd': { 'zh-CN': '添加', 'zh-TW': '新增', en: 'Add' },
      'quota.shortcuts.effortDefault': { 'zh-CN': '默认 / 保持档位', 'zh-TW': '預設 / 保持檔位', en: 'Default / keep effort' },
      'quota.shortcuts.noModels': { 'zh-CN': '暂未读取到可用模型', 'zh-TW': '暫未讀取到可用模型', en: 'No models available' },
      'quota.shortcuts.presetsEmpty': { 'zh-CN': '暂无直达快捷键，可点右上角「+ 添加」', 'zh-TW': '暫無直達快捷鍵，可點右上角「+ 新增」', en: 'No direct shortcuts yet. Click "+ Add".' },
      'quota.shortcuts.action.effortUp': { 'zh-CN': '提高 Effort（↑）', 'zh-TW': '提高 Effort（↑）', en: 'Effort Up (↑)' },
      'quota.shortcuts.action.effortDown': { 'zh-CN': '降低 Effort（↓）', 'zh-TW': '降低 Effort（↓）', en: 'Effort Down (↓)' },
      'quota.shortcuts.action.effortCycle': { 'zh-CN': '循环切换 Effort', 'zh-TW': '循環切換 Effort', en: 'Cycle Effort' },
      'quota.shortcuts.action.modelNext': { 'zh-CN': '切换下一个模型', 'zh-TW': '切換下一個模型', en: 'Next Model' },
      'quota.shortcuts.action.modelPrev': { 'zh-CN': '切换上一个模型', 'zh-TW': '切換上一個模型', en: 'Previous Model' },
      'quota.shortcuts.unset': { 'zh-CN': '未设置', 'zh-TW': '未設定', en: 'Not set' },
      'quota.shortcuts.pressKeys': { 'zh-CN': '请按键…', 'zh-TW': '請按鍵…', en: 'Press keys…' },
      'quota.shortcuts.clickToRecord': { 'zh-CN': '点击录入快捷键（Esc 取消，Backspace 清空）', 'zh-TW': '點擊錄入快捷鍵（Esc 取消，Backspace 清空）', en: 'Click to record (Esc cancel, Backspace clear)' },
      'quota.shortcuts.recordingHint': { 'zh-CN': '请按下含 ⌘/⌥/⌃ 的组合键或 F1–F12（Esc 取消，Backspace 清空）', 'zh-TW': '請按下含 ⌘/⌥/⌃ 的組合鍵或 F1–F12（Esc 取消，Backspace 清空）', en: 'Press a combo with Cmd/Alt/Ctrl or F1–F12 (Esc cancel, Backspace clear)' },
      'quota.shortcuts.errNeedModifier': { 'zh-CN': '请配合 ⌘ / ⌥ / ⌃（或使用 F1–F12），避免与日常输入冲突', 'zh-TW': '請配合 ⌘ / ⌥ / ⌃（或使用 F1–F12），避免與日常輸入衝突', en: 'Include Cmd / Alt / Ctrl (or use F1–F12) to avoid typing conflicts' },
      'quota.shortcuts.errReserved': { 'zh-CN': '该组合键为系统保留快捷键，请换一个组合', 'zh-TW': '該組合鍵為系統保留快捷鍵，請換一個組合', en: 'Reserved system shortcut; please choose another combo' },
      'quota.shortcuts.conflictReplaced': { 'zh-CN': '已自动替换原「{prev}」的快捷键', 'zh-TW': '已自動替換原「{prev}」的快捷鍵', en: 'Reassigned from "{prev}"' },
      'quota.shortcuts.clearOne': { 'zh-CN': '清空此快捷键', 'zh-TW': '清空此快捷鍵', en: 'Clear shortcut' },
      'quota.shortcuts.deletePreset': { 'zh-CN': '删除此直达项', 'zh-TW': '刪除此直達項', en: 'Remove shortcut' },
      'quota.shortcuts.clearAll': { 'zh-CN': '全部清空', 'zh-TW': '全部清空', en: 'Clear all' },
      'quota.shortcuts.footerHint': { 'zh-CN': '默认为空，点击按钮录入组合键', 'zh-TW': '預設為空，點擊按鈕錄入組合鍵', en: 'Empty by default · click any slot to bind' },
      'quota.shortcuts.modelNotFound': { 'zh-CN': '当前列表未找到模型：{model}', 'zh-TW': '目前清單未找到模型：{model}', en: 'Model unavailable: {model}' },
      'quota.shortcuts.noOtherModels': { 'zh-CN': '当前仅保留 1 个可见模型', 'zh-TW': '目前僅保留 1 個可見模型', en: 'Only 1 visible model enabled' },
      'quota.shortcuts.unavailable': { 'zh-CN': '当前页面暂不支持快捷切换', 'zh-TW': '目前頁面暫不支援快捷切換', en: 'Quick switch unavailable on this view' },
      'modelVis.editBadge': { 'zh-CN': '显示 / 隐藏', 'zh-TW': '顯示 / 隱藏', en: 'Show / Hide' },
      'modelVis.showAll': { 'zh-CN': '全部显示', 'zh-TW': '全部顯示', en: 'Show all' },
      'modelVis.hiddenCount': { 'zh-CN': '已隐藏 {n} 个', 'zh-TW': '已隱藏 {n} 個', en: '{n} hidden' },
      'modelVis.active': { 'zh-CN': '当前', 'zh-TW': '目前', en: 'Active' },
      'modelVis.gearTitle': { 'zh-CN': '管理模型显示与隐藏', 'zh-TW': '管理模型顯示與隱藏', en: 'Show / hide models' },
      'modelVis.gearDoneTitle': { 'zh-CN': '完成管理', 'zh-TW': '完成管理', en: 'Done editing' },
      'modelVis.toggleAria': { 'zh-CN': '切换 {model} 显示状态', 'zh-TW': '切換 {model} 顯示狀態', en: 'Toggle visibility of {model}' },

      // 多账号冷切换（macOS 钥匙串）
      'accounts.title': { 'zh-CN': '账号冷切换', 'zh-TW': '帳號冷切換', en: 'Cold Account Switcher' },
      'accounts.loginPill': { 'zh-CN': '切换已保存账号', 'zh-TW': '切換已儲存帳號', en: 'Switch saved account' },
      'accounts.settingsTitle': { 'zh-CN': '👤 多账号冷切换（钥匙串）', 'zh-TW': '👤 多帳號冷切換（鑰匙圈）', en: '👤 Cold Account Switcher (Keychain)' },
      'accounts.settingsDesc': {
        'zh-CN': '仅在 macOS 系统钥匙串内搬运登录快照（零明文落盘），切号时通过外部接力进程全冷停重启以防串号，并保留共享历史对话；添加新账号前自动备份当前账号且不吊销原 Token。',
        'zh-TW': '僅在 macOS 系統鑰匙圈內搬運登入快照（零明文落盤），切號時透過外部接力行程全冷停重啟以防串號，並保留共享歷史對話；新增帳號前自動備份目前帳號且不撤銷原 Token。',
        en: 'Stores account snapshots strictly inside macOS Keychain (zero plaintext files). Switching performs a full cold restart via a detached helper to prevent cross-account state leakage while preserving shared conversation history.'
      },
      'accounts.btnTitle': { 'zh-CN': '账号冷切换（macOS 钥匙串）', 'zh-TW': '帳號冷切換（macOS 鑰匙圈）', en: 'Cold account switcher (macOS Keychain)' },
      'accounts.btnTitleCount': { 'zh-CN': '当前：{email} · 已保存 {n} 个账号（点击切换）', 'zh-TW': '目前：{email} · 已儲存 {n} 個帳號（點擊切換）', en: 'Active: {email} · {n} saved (click to switch)' },
      'accounts.currentLabel': { 'zh-CN': '当前登录', 'zh-TW': '目前登入', en: 'Active' },
      'accounts.savedHeading': { 'zh-CN': '已保存账号（系统钥匙串）', 'zh-TW': '已儲存帳號（系統鑰匙圈）', en: 'Saved accounts (Keychain)' },
      'accounts.savedCountBadge': { 'zh-CN': '已存 {n} 个', 'zh-TW': '已存 {n} 個', en: '{n} saved' },
      'accounts.saveCurrent': { 'zh-CN': '保存当前', 'zh-TW': '儲存目前', en: 'Save current' },
      'accounts.updateSnapshot': { 'zh-CN': '更新快照', 'zh-TW': '更新快照', en: 'Update' },
      'accounts.switchBtn': { 'zh-CN': '切换', 'zh-TW': '切換', en: 'Switch' },
      'accounts.switchConfirmText': {
        'zh-CN': '即将安全关闭并自动重启 哈基米.app（约 3–5 秒）以无串号切换到「{name}」；当前账号最新凭据将自动回写备份，历史对话保持共享。',
        'zh-TW': '即將安全關閉並自動重啟 哈基米.app（約 3–5 秒）以無串號切換至「{name}」；目前帳號最新憑證將自動回寫備份，歷史對話維持共享。',
        en: 'Safely quits and relaunches 哈基米.app (~3–5s) for a clean cold switch to "{name}". Current credentials are backed up automatically and conversation history remains shared.'
      },
      'accounts.switchConfirmGo': { 'zh-CN': '确认冷切换', 'zh-TW': '確認冷切換', en: 'Cold switch' },
      'accounts.renameTip': { 'zh-CN': '编辑备注名', 'zh-TW': '編輯備註名', en: 'Rename label' },
      'accounts.renamePlaceholder': { 'zh-CN': '输入备注（如 主力 Pro）', 'zh-TW': '輸入備註（如 主力 Pro）', en: 'Label (e.g. Work Pro)' },
      'accounts.renameSave': { 'zh-CN': '保存', 'zh-TW': '儲存', en: 'Save' },
      'accounts.deleteBtn': { 'zh-CN': '删除', 'zh-TW': '刪除', en: 'Delete' },
      'accounts.deleteTip': { 'zh-CN': '删除该备份快照（不影响当前登录）', 'zh-TW': '刪除該備份快照（不影響目前登入）', en: 'Remove snapshot (does not sign out active session)' },
      'accounts.confirmDelete': { 'zh-CN': '确认删除', 'zh-TW': '確認刪除', en: 'Confirm' },
      'accounts.cancel': { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
      'accounts.addBtn': { 'zh-CN': '+ 添加新账号', 'zh-TW': '+ 新增帳號', en: '+ Add account' },
      'accounts.addConfirmText': {
        'zh-CN': '将先自动备份当前账号至系统钥匙串，再重启并清除本地活动凭据以进入官方登录页（不会吊销原账号 Token，历史对话保持共享）。',
        'zh-TW': '將先自動備份目前帳號至系統鑰匙圈，再重啟並清除本機活動憑證以進入官方登入頁（不會撤銷原帳號 Token，歷史對話維持共享）。',
        en: 'Automatically backs up the current account to Keychain, then restarts cleanly with an empty local credential slot so you can sign into another account without revoking the previous token.'
      },
      'accounts.addConfirmGo': { 'zh-CN': '备份并重启登录', 'zh-TW': '備份並重啟登入', en: 'Backup & Restart' },
      'accounts.footerNote': { 'zh-CN': '钥匙串冷切 · 共享历史对话', 'zh-TW': '鑰匙圈冷切 · 共享歷史對話', en: 'Cold Keychain switch · Shared chats' },
      'accounts.loading': { 'zh-CN': '读取钥匙串状态中…', 'zh-TW': '讀取鑰匙圈狀態中…', en: 'Checking Keychain…' },
      'accounts.notSignedIn': { 'zh-CN': '当前未登录（等待登录）', 'zh-TW': '目前未登入（等待登入）', en: 'Not signed in' },
      'accounts.notSignedInSummary': { 'zh-CN': '当前活动凭据为空，可在此一键冷切回已保存账号', 'zh-TW': '目前活動憑證為空，可在此一鍵冷切回已儲存帳號', en: 'No active login; cold-switch back to any saved account below' },
      'accounts.unknownEmail': { 'zh-CN': '当前已登录账号', 'zh-TW': '目前已登入帳號', en: 'Signed-in account' },
      'accounts.pill.saved': { 'zh-CN': '已保存', 'zh-TW': '已儲存', en: 'Saved' },
      'accounts.pill.unsaved': { 'zh-CN': '未保存', 'zh-TW': '未儲存', en: 'Unsaved' },
      'accounts.pill.current': { 'zh-CN': '当前', 'zh-TW': '目前', en: 'Active' },
      'accounts.vaultMissing': { 'zh-CN': '钥匙串快照缺失', 'zh-TW': '鑰匙圈快照遺失', en: 'Snapshot missing' },
      'accounts.emptyHint': {
        'zh-CN': '尚未保存任何账号快照。点击上方「保存当前」备份当前登录态，再点「+ 添加新账号」即可在多号间一键冷切。',
        'zh-TW': '尚未儲存任何帳號快照。點擊上方「儲存目前」備份目前登入態，再點「+ 新增帳號」即可在多號間一鍵冷切。',
        en: 'No snapshots saved yet. Click "Save current" to back up this session, then "+ Add account" to enable cold switching.'
      },
      'accounts.agyBlockedBanner': {
        'zh-CN': '检测到终端正在运行 agy CLI（PID: {pids}）。为避免并发抢写钥匙串，请先退出 agy 后点右上角刷新再切号。',
        'zh-TW': '偵測到終端正在執行 agy CLI（PID: {pids}）。為避免並行搶寫鑰匙圈，請先結束 agy 後點右上角重新整理再切號。',
        en: 'agy CLI is currently running (PID: {pids}). Exit agy and refresh before switching to avoid Keychain contention.'
      },
      'accounts.agyBlockedShort': {
        'zh-CN': '检测到 agy CLI 运行中（PID: {pids}），请先退出后再切号',
        'zh-TW': '偵測到 agy CLI 執行中（PID: {pids}），請先結束後再切號',
        en: 'agy CLI running (PID: {pids}); exit it before switching'
      },
      'accounts.msg.saved': { 'zh-CN': '已备份当前账号快照：{name}', 'zh-TW': '已備份目前帳號快照：{name}', en: 'Saved snapshot: {name}' },
      'accounts.msg.coldSwitching': { 'zh-CN': '正在安全关闭并冷切换至「{name}」，客户端将在数秒后自动重开…', 'zh-TW': '正在安全關閉並冷切換至「{name}」，用戶端將於數秒後自動重開…', en: 'Safely closing to cold-switch to "{name}"; relaunching shortly…' },
      'accounts.msg.coldPreparingAdd': { 'zh-CN': '正在安全关闭、备份当前账号并进入官方登录页，客户端将在数秒后自动重开…', 'zh-TW': '正在安全關閉、備份目前帳號並進入官方登入頁，用戶端將於數秒後自動重開…', en: 'Backing up current account and restarting to official sign-in…' },
      'accounts.msg.switched': { 'zh-CN': '已无串号冷切换至：{name}', 'zh-TW': '已無串號冷切換至：{name}', en: 'Cold-switched to: {name}' },
      'accounts.msg.switchedAutoSaved': { 'zh-CN': '已冷切换至 {name}（原未保存账号已自动备份进钥匙串）', 'zh-TW': '已冷切換至 {name}（原未儲存帳號已自動備份進鑰匙圈）', en: 'Cold-switched to {name} (previous account auto-backed up)' },
      'accounts.msg.coldFailed': { 'zh-CN': '上次冷切换未完成：{err}', 'zh-TW': '上次冷切換未完成：{err}', en: 'Last cold switch failed: {err}' },
      'accounts.msg.renamed': { 'zh-CN': '备注已更新', 'zh-TW': '備註已更新', en: 'Label updated' },
      'accounts.msg.removed': { 'zh-CN': '已删除该账号快照（不影响当前登录态）', 'zh-TW': '已刪除該帳號快照（不影響目前登入態）', en: 'Removed snapshot (active login unchanged)' },
      'accounts.msg.identityMismatch': {
        'zh-CN': '当前会话账号（{live}）与系统钥匙串凭据（{keychain}）不一致，建议先点右上角刷新或重启客户端后再操作。',
        'zh-TW': '目前工作階段帳號（{live}）與系統鑰匙圈憑證（{keychain}）不一致，建議先點右上角重新整理或重啟用戶端後再操作。',
        en: 'Active session ({live}) differs from Keychain credential ({keychain}); refresh or restart before saving/switching.'
      },
      'accounts.toast.switched': { 'zh-CN': '已冷切换账号：{name}', 'zh-TW': '已冷切換帳號：{name}', en: 'Switched account: {name}' },
      'accounts.err.noBridge': { 'zh-CN': '当前宿主版本缺少账号切换桥接，请重新构建 哈基米.app', 'zh-TW': '目前宿主版本缺少帳號切換橋接，請重新建置 哈基米.app', en: 'Account switcher bridge unavailable; rebuild 哈基米.app' },
      'accounts.err.saveFail': { 'zh-CN': '保存当前账号失败', 'zh-TW': '儲存目前帳號失敗', en: 'Failed to save current account' },
      'accounts.err.switchFail': { 'zh-CN': '发起账号冷切换失败', 'zh-TW': '發起帳號冷切換失敗', en: 'Failed to start cold switch' },
      'accounts.err.addFail': { 'zh-CN': '发起新增账号冷切换失败', 'zh-TW': '發起新增帳號冷切換失敗', en: 'Failed to prepare new account' },
      'accounts.err.renameFail': { 'zh-CN': '更新账号备注失败', 'zh-TW': '更新帳號備註失敗', en: 'Failed to rename account' },
      'accounts.err.removeFail': { 'zh-CN': '删除账号快照失败', 'zh-TW': '刪除帳號快照失敗', en: 'Failed to remove snapshot' },
      'accounts.ssh.title': { 'zh-CN': '远端账号切换', 'zh-TW': '遠端帳號切換', en: 'Remote Account Switch' },
      'accounts.ssh.loginPill': { 'zh-CN': '切换远端账号', 'zh-TW': '切換遠端帳號', en: 'Switch remote account' },
      'accounts.ssh.settingsTitle': { 'zh-CN': '👤 远端 SSH 账号冷切换（{host}）', 'zh-TW': '👤 遠端 SSH 帳號冷切換（{host}）', en: '👤 Remote SSH Account Switch ({host})' },
      'accounts.ssh.settingsDesc': {
        'zh-CN': '从本机 macOS 钥匙串选择已保存账号并安全同步到当前远端 SSH 主机，自动重启远端服务并原地重连（不影响本机桌面端登录态；新增、保存或删除账号快照请在本地桌面窗口操作）。',
        'zh-TW': '從本機 macOS 鑰匙圈選擇已儲存帳號並安全同步至目前遠端 SSH 主機，自動重啟遠端服務並原地重連（不影響本機桌面端登入態；新增、儲存或刪除帳號快照請在本機桌面視窗操作）。',
        en: 'Select a locally saved macOS Keychain account to sync to this SSH host, automatically restarting the remote service and reconnecting in place. Your local desktop sign-in is untouched; manage saved snapshots from a local desktop window.'
      },
      'accounts.ssh.btnTitle': { 'zh-CN': '远端账号切换（{host}）', 'zh-TW': '遠端帳號切換（{host}）', en: 'Remote account switch ({host})' },
      'accounts.ssh.btnTitleCount': { 'zh-CN': '远端（{host}）：{email} · 本机已存 {n} 个账号（点击切换）', 'zh-TW': '遠端（{host}）：{email} · 本機已存 {n} 個帳號（點擊切換）', en: 'Remote ({host}): {email} · {n} local saved (click to switch)' },
      'accounts.ssh.currentLabel': { 'zh-CN': '远端当前登录', 'zh-TW': '遠端目前登入', en: 'Remote active' },
      'accounts.ssh.savedHeading': { 'zh-CN': '本机已保存账号（钥匙串）', 'zh-TW': '本機已儲存帳號（鑰匙圈）', en: 'Locally saved accounts (Keychain)' },
      'accounts.ssh.pill.unsavedLocal': { 'zh-CN': '未存本机', 'zh-TW': '未存本機', en: 'Not saved locally' },
      'accounts.ssh.switchConfirmText': {
        'zh-CN': '即将重启远端主机「{host}」的 Antigravity 服务并自动原地重连，切换到「{name}」（该远端运行中的 Agent 与终端任务会中断，本机桌面端账号不受影响）。',
        'zh-TW': '即將重啟遠端主機「{host}」的 Antigravity 服務並自動原地重連，切換至「{name}」（該遠端執行中的 Agent 與終端任務會中斷，本機桌面端帳號不受影響）。',
        en: 'Restarts the Antigravity server on "{host}" and reconnects in place as "{name}". Running remote agents/terminals on this host will be interrupted; your local desktop account is untouched.'
      },
      'accounts.ssh.switchConfirmGo': { 'zh-CN': '确认切换并重连', 'zh-TW': '確認切換並重連', en: 'Switch & Reconnect' },
      'accounts.ssh.footerNote': { 'zh-CN': 'SSH 远端冷切（{host}）· 仅选本机快照', 'zh-TW': 'SSH 遠端冷切（{host}）· 僅選本機快照', en: 'SSH cold switch ({host}) · Local Vault only' },
      'accounts.ssh.notSignedIn': { 'zh-CN': '远端当前未登录', 'zh-TW': '遠端目前未登入', en: 'Remote not signed in' },
      'accounts.ssh.notSignedInSummary': { 'zh-CN': '当前远端主机未登录，可选择本机已保存账号一键切换并重连', 'zh-TW': '目前遠端主機未登入，可選擇本機已儲存帳號一鍵切換並重連', en: 'Remote host is not signed in; pick a locally saved account below to switch and reconnect' },
      'accounts.ssh.statusUnknown': { 'zh-CN': '暂未读取到远端登录状态', 'zh-TW': '暫未讀取到遠端登入狀態', en: 'Remote sign-in status unavailable' },
      'accounts.ssh.emptyHint': {
        'zh-CN': '本机钥匙串暂无已保存账号。请先在本地桌面窗口点击「保存当前」备份账号，再回到 SSH 窗口切换。',
        'zh-TW': '本機鑰匙圈暫無已儲存帳號。請先在本機桌面視窗點擊「儲存目前」備份帳號，再回到 SSH 視窗切換。',
        en: 'No locally saved accounts in macOS Keychain yet. Save an account from a local desktop window first, then switch here.'
      },
      'accounts.ssh.switching': { 'zh-CN': '正在重启远端主机「{host}」服务并切换至「{name}」，即将自动重连…', 'zh-TW': '正在重啟遠端主機「{host}」服務並切換至「{name}」，即將自動重連…', en: 'Restarting remote service on "{host}" and switching to "{name}"; reconnecting shortly…' },
      'accounts.ssh.switched': { 'zh-CN': '已切换远端主机「{host}」账号：{name}', 'zh-TW': '已切換遠端主機「{host}」帳號：{name}', en: 'Switched remote host "{host}" to: {name}' },
      'accounts.ssh.toastSwitched': { 'zh-CN': '已切换远端账号（{host}）：{name}', 'zh-TW': '已切換遠端帳號（{host}）：{name}', en: 'Switched remote ({host}): {name}' },
      'accounts.ssh.coldFailed': { 'zh-CN': '上次远端账号切换未完成：{err}', 'zh-TW': '上次遠端帳號切換未完成：{err}', en: 'Last remote account switch failed: {err}' },

      // 订阅与额度详情
      'plan.detail.toggleOpen': { 'zh-CN': '详情 ▼', 'zh-TW': '詳情 ▼', en: 'Details ▼' },
      'plan.detail.toggleClose': { 'zh-CN': '详情收回 ▲', 'zh-TW': '詳情收回 ▲', en: 'Hide ▲' },
      'plan.detail.title': { 'zh-CN': '💎 AI 订阅与额度详情', 'zh-TW': '💎 AI 訂閱與額度詳情', en: '💎 AI Subscription & Credits' },
      'plan.summary.identified': { 'zh-CN': '已自动识别', 'zh-TW': '已自動識別', en: 'Auto-detected' },
      'plan.summary.unknown': { 'zh-CN': '未识别/默认', 'zh-TW': '未識別/預設', en: 'Default / Unknown' },
      'plan.summary.justNow': { 'zh-CN': '刚刚更新', 'zh-TW': '剛剛更新', en: 'Just now' },
      'plan.dt.plan': { 'zh-CN': '当前套餐：', 'zh-TW': '目前方案：', en: 'Plan:' },
      'plan.dt.account': { 'zh-CN': '当前账号：', 'zh-TW': '目前帳號：', en: 'Account:' },
      'plan.dt.promptCredits': { 'zh-CN': 'Prompt 额度池：', 'zh-TW': 'Prompt 額度池：', en: 'Prompt credits:' },
      'plan.dt.flowCredits': { 'zh-CN': 'Flow 额度池：', 'zh-TW': 'Flow 額度池：', en: 'Flow credits:' },
      'plan.dt.updated': { 'zh-CN': '状态更新时间：', 'zh-TW': '狀態更新時間：', en: 'Updated:' },
      'plan.account.unknown': { 'zh-CN': '未识别当前登录邮箱', 'zh-TW': '未識別目前登入信箱', en: 'Signed-in email not detected' },
      'plan.tag.saved': { 'zh-CN': '已保存', 'zh-TW': '已儲存', en: 'Saved' },
      'models.restartConfirm.title': { 'zh-CN': '重启 Antigravity 客户端', 'zh-TW': '重新啟動 Antigravity 用戶端', en: 'Restart Antigravity Client' },
      'plan.credits.avail': { 'zh-CN': '{avail} 可用 / {monthly} 月额度', 'zh-TW': '{avail} 可用 / {monthly} 月額度', en: '{avail} left / {monthly} monthly' },

      // Token 统计与热力图控制
      'tokens.firstUse': { 'zh-CN': '首次使用：{date}', 'zh-TW': '首次使用：{date}', en: 'First use: {date}' },
      'tokens.heat.presetLabel': { 'zh-CN': '5 档色阶预设：', 'zh-TW': '5 檔色階預設：', en: '5-step presets:' },
      'tokens.heat.presetPurple': { 'zh-CN': '紫色系', 'zh-TW': '紫色系', en: 'Purple' },
      'tokens.heat.presetYellow': { 'zh-CN': '黄色系', 'zh-TW': '黃色系', en: 'Yellow' },
      'tokens.heat.presetGreen': { 'zh-CN': '绿色系', 'zh-TW': '綠色系', en: 'Green' },
      'tokens.heat.presetBlue': { 'zh-CN': '蓝色系', 'zh-TW': '藍色系', en: 'Blue' },
      'tokens.heat.presetRed': { 'zh-CN': '红色系', 'zh-TW': '紅色系', en: 'Red' },
      'tokens.heat.customTitle': { 'zh-CN': '5 档逐格独立自定义（点击任意一格或图例「少 ▢▢▢▢▢ 多」单独调色，可设 5 种不同颜色）：', 'zh-TW': '5 檔逐格獨立自訂（點擊任意一格或圖例「少 ▢▢▢▢▢ 多」單獨調色，可設 5 種不同顏色）：', en: 'Customize each of the 5 steps independently:' },
      'tokens.heat.resetLvls': { 'zh-CN': '恢复 5 档预设', 'zh-TW': '恢復 5 檔預設', en: 'Reset 5 steps' },
      'tokens.heat.lvl0': { 'zh-CN': '1档 · 少/无', 'zh-TW': '1檔 · 少/無', en: 'L1 · None/Min' },
      'tokens.heat.lvl1': { 'zh-CN': '2档 · 低', 'zh-TW': '2檔 · 低', en: 'L2 · Low' },
      'tokens.heat.lvl2': { 'zh-CN': '3档 · 中', 'zh-TW': '3檔 · 中', en: 'L3 · Med' },
      'tokens.heat.lvl3': { 'zh-CN': '4档 · 高', 'zh-TW': '4檔 · 高', en: 'L4 · High' },
      'tokens.heat.lvl4': { 'zh-CN': '5档 · 多/峰', 'zh-TW': '5檔 · 多/峰', en: 'L5 · Peak' },
      'tokens.heat.btnPreset': { 'zh-CN': '预设', 'zh-TW': '預設', en: 'Preset' },
      'tokens.heat.lowEnd': { 'zh-CN': '色阶「少」端颜色（自动插值）', 'zh-TW': '色階「少」端顏色（自動插值）', en: 'Low end color (auto-interpolated)' },
      'tokens.heat.highEnd': { 'zh-CN': '色阶「多」端颜色（自动插值）', 'zh-TW': '色階「多」端顏色（自動插值）', en: 'High end color (auto-interpolated)' },
      'tokens.heat.panelBg': { 'zh-CN': '面板与菜单统一背景色', 'zh-TW': '面板與選單統一背景色', en: 'Unified panel background' },
      'tokens.heat.accentColors': { 'zh-CN': '累计与强调指标色', 'zh-TW': '累計與強調指標色', en: 'Total & accent colors' },
      'tokens.colors.followTheme': { 'zh-CN': '跟随主题', 'zh-TW': '跟隨主題', en: 'Follow theme' },

      // Token 数据与来源标签
      'tokens.firstUseNone': { 'zh-CN': '首次使用：--', 'zh-TW': '首次使用：--', en: 'First use: --' },
      'tokens.srcAllLabel': { 'zh-CN': '全部来源', 'zh-TW': '全部來源', en: 'All Sources' },
      'tokens.srcDesktopLabel': { 'zh-CN': '桌面端', 'zh-TW': '桌面端', en: 'Desktop' },

      // 模型卡片/解锁/异常状态与动态文案补齐
      'models.status.savedPendingDispatch': { 'zh-CN': '已保存，下一次发送时尝试应用', 'zh-TW': '已儲存，下一次發送時嘗試套用', en: 'Saved; will attempt to apply on next message' },
      'models.status.dispatchedPendingConfirm': { 'zh-CN': '已发送设置，等待确认', 'zh-TW': '已發送設定，等待確認', en: 'Setting dispatched; awaiting confirmation' },
      'models.status.confirmed': { 'zh-CN': '实际预算已确认', 'zh-TW': '實際預算已確認', en: 'Observed budget confirmed' },
      'models.status.mismatch': { 'zh-CN': '未生效：目标值与观测值不一致', 'zh-TW': '未生效：目標值與觀測值不一致', en: 'Not active: target differs from observed budget' },
      'panel.ctx.currentModelUnconfirmed': { 'zh-CN': '当前会话模型待确认（请在输入框选择模型或发送消息）', 'zh-TW': '目前工作階段模型待確認（請在輸入框選擇模型或發送訊息）', en: 'Active model pending confirmation (select a model or send a message first)' },
      'models.card.targetTitle': { 'zh-CN': '目标设置', 'zh-TW': '目標設定', en: 'Target Setting' },
      'models.card.actualRequestTitle': { 'zh-CN': '实际请求值', 'zh-TW': '實際請求值', en: 'Actual Request' },
      'models.card.convoIdTitle': { 'zh-CN': '对应会话', 'zh-TW': '對應工作階段', en: 'Conversation' },
      'models.card.diagnosisTitle': { 'zh-CN': '生效诊断', 'zh-TW': '生效診斷', en: 'Diagnosis' },
      'models.card.modelUnavailable': { 'zh-CN': '不可用', 'zh-TW': '不可用', en: 'Unavailable' },
      'models.card.modelHistorical': { 'zh-CN': '历史归档', 'zh-TW': '歷史歸檔', en: 'Historical' },
      'models.pref.none': { 'zh-CN': '未单独设置（使用默认）', 'zh-TW': '未單獨設定（使用預設）', en: 'Not set (Default)' },
      'models.pref.noneShort': { 'zh-CN': '默认', 'zh-TW': '預設', en: 'Default' },
      'models.pref.inconsistent': { 'zh-CN': '档位设置不一致', 'zh-TW': '檔位設定不一致', en: 'Effort mismatch' },
      'models.card.waiting': { 'zh-CN': '等待读取模型…', 'zh-TW': '等待讀取模型…', en: 'Waiting for model…' },
      'models.card.effortsEmpty': { 'zh-CN': '可用档位：—', 'zh-TW': '可用檔位：—', en: 'Efforts: —' },
      'models.card.effortsList': { 'zh-CN': '可用档位：{list}', 'zh-TW': '可用檔位：{list}', en: 'Efforts: {list}' },
      'models.card.effortStandard': { 'zh-CN': '可用档位：标准', 'zh-TW': '可用檔位：標準', en: 'Efforts: Standard' },
      'models.card.sessionEffort': { 'zh-CN': '当前会话：{effort}', 'zh-TW': '目前會話：{effort}', en: 'Session: {effort}' },
      'models.toast.savedUniform': { 'zh-CN': '已为该模型保存统一设置。', 'zh-TW': '已為該模型儲存統一設定。', en: 'Saved uniform setting for this model.' },
      'models.toast.saveFailed': { 'zh-CN': '保存统一设置失败：{err}', 'zh-TW': '儲存統一設定失敗：{err}', en: 'Failed to save uniform setting: {err}' },
      'models.input.phFollow': { 'zh-CN': '当前为跟随模型（可点 512K 或输入整数）', 'zh-TW': '目前為跟隨模型（可點 512K 或輸入整數）', en: 'Follow model (click 512K or enter integer)' },
      'models.input.phDefault': { 'zh-CN': '当前为默认（可点 512K 或输入整数）', 'zh-TW': '目前為預設（可點 512K 或輸入整數）', en: 'Default (click 512K or enter integer)' },
      'models.input.validFixed': { 'zh-CN': '将设定固定长度：{short}（{full} tokens）', 'zh-TW': '將設定固定長度：{short}（{full} tokens）', en: 'Will set fixed limit: {short} ({full} tokens)' },
      'models.err.noSettingsBridge': { 'zh-CN': '未连接到宿主设置桥接', 'zh-TW': '未連線到宿主設定橋接', en: 'Not connected to host settings bridge' },
      'models.err.noApplyBridge': { 'zh-CN': '未连接到客户端设置桥接', 'zh-TW': '未連線到用戶端設定橋接', en: 'Not connected to client settings bridge' },
      'models.err.noModels': { 'zh-CN': '尚未检测到可选模型，请先开启对话或等待列表读取。', 'zh-TW': '尚未偵測到可選模型，請先開啟對話或等待清單讀取。', en: 'No models detected yet. Start a chat or wait for the list.' },
      'models.err.saveFailed': { 'zh-CN': '保存失败', 'zh-TW': '儲存失敗', en: 'Save failed' },
      'models.status.line': { 'zh-CN': '当前状态：{badge} · 配置：{mode}', 'zh-TW': '目前狀態：{badge} · 設定：{mode}', en: 'Status: {badge} · Mode: {mode}' },
      'status.client.unavailable': { 'zh-CN': '当前环境无法读取客户端状态', 'zh-TW': '目前環境無法讀取用戶端狀態', en: 'Unable to read client status in this environment' },
      'models.status.restartMismatch': { 'zh-CN': '重启后读到的设置与目标不同（实际：{actual}）', 'zh-TW': '重啟後讀到的設定與目標不同（實際：{actual}）', en: 'Post-restart config differs from target (actual: {actual})' },
      'models.meta.targetDesktop': { 'zh-CN': '桌面端核心服务', 'zh-TW': '桌面端核心服務', en: 'Desktop Core Service' },
      'models.meta.targetDesktopArch': { 'zh-CN': '桌面端核心服务 ({arch})', 'zh-TW': '桌面端核心服務 ({arch})', en: 'Desktop Core Service ({arch})' },
      'models.meta.archUnknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
      'models.meta.backupStale': { 'zh-CN': '客户端已更新，历史备份已过期', 'zh-TW': '用戶端已更新，歷史備份已過期', en: 'Client updated; legacy backup expired' },
      'models.meta.backupReady': { 'zh-CN': '已自动备份原始文件', 'zh-TW': '已自動備份原始檔案', en: 'Original binary backed up' },
      'models.meta.backupNone': { 'zh-CN': '尚未产生备份（首次修改前自动备份）', 'zh-TW': '尚未產生備份（首次修改前自動備份）', en: 'No backup yet (created before first patch)' },
      'models.credit.openedBrowser': { 'zh-CN': '已在系统默认浏览器中打开原作者帖子', 'zh-TW': '已在系統預設瀏覽器中開啟原作者貼文', en: 'Opened author thread in default browser' },
      'models.credit.openFallback': { 'zh-CN': '无法直接唤起外部浏览器，原作者帖子链接已复制到剪贴板，可直接在浏览器粘贴访问。', 'zh-TW': '無法直接開啟外部瀏覽器，原作者貼文連結已複製到剪貼簿，可直接在瀏覽器貼上存取。', en: 'Could not launch browser; link copied to clipboard.' },
      'models.credit.copiedLink': { 'zh-CN': '已复制原作者帖子链接', 'zh-TW': '已複製原作者貼文連結', en: 'Author thread link copied' },

      // 异常诊断态
      'diag.ctx.badge': { 'zh-CN': '超限', 'zh-TW': '超限', en: 'Limit' },
      'diag.ctx.amount': { 'zh-CN': '服务端超限', 'zh-TW': '伺服器端超限', en: 'Server Limit' },
      'diag.ctx.keyBadge': { 'zh-CN': '已超限', 'zh-TW': '已超限', en: 'Exceeded' },
      'diag.ctx.hover': { 'zh-CN': ' · 100% 已溢出', 'zh-TW': ' · 100% 已溢出', en: ' · 100% overflow' },
      'diag.ctx.tipTitle': { 'zh-CN': '上下文窗口（超限告警）：', 'zh-TW': '上下文視窗（超限警示）：', en: 'Context Window (Exceeded):' },
      'diag.ctx.tipPct': { 'zh-CN': '100% 已用（已超出上限）', 'zh-TW': '100% 已用（已超出上限）', en: '100% used (exceeded)' },
      'diag.ctx.tipDetailLim': { 'zh-CN': '已超上限，共 {lim} token', 'zh-TW': '已超上限，共 {lim} token', en: 'Exceeded {lim} tokens' },
      'diag.ctx.tipDetailDef': { 'zh-CN': '服务端已拒绝输入（超出容量上限）', 'zh-TW': '伺服器端已拒絕輸入（超出容量上限）', en: 'Input rejected by server (over limit)' },
      'diag.ctx.status': { 'zh-CN': '服务端已拒绝：输入超限{lim}。本地估算不可靠，需精简或新建会话。', 'zh-TW': '伺服器端已拒絕：輸入超限{lim}。本機估算不可靠，需精簡或新建會話。', en: 'Server rejected: input exceeded{lim}. Trim context or start a new chat.' },
      'diag.ctx.statusLim': { 'zh-CN': '（上限 {lim} tokens）', 'zh-TW': '（上限 {lim} tokens）', en: ' (limit {lim} tokens)' },
      'diag.ctx.takeaway': { 'zh-CN': '✖ 已超出服务端最大限制{lim}，当前对话已被拒绝。需精简或新建会话。', 'zh-TW': '✖ 已超出伺服器端最大限制{lim}，目前對話已被拒絕。需精簡或新建會話。', en: '✖ Exceeded server max limit{lim}; current chat rejected. Trim or start new chat.' },
      'diag.quota.badge': { 'zh-CN': '额度耗尽', 'zh-TW': '額度耗盡', en: 'Quota' },
      'diag.quota.amount': { 'zh-CN': '额度耗尽', 'zh-TW': '額度耗盡', en: 'Out of Quota' },
      'diag.quota.hover': { 'zh-CN': ' · 模型额度用尽，可切换模型', 'zh-TW': ' · 模型額度用盡，可切換模型', en: ' · Model quota exhausted' },
      'diag.quota.tipTitle': { 'zh-CN': '模型额度（额度耗尽）：', 'zh-TW': '模型額度（額度耗盡）：', en: 'Model Quota (Exhausted):' },
      'diag.quota.tipPct': { 'zh-CN': '当前模型配额已用尽', 'zh-TW': '目前模型配額已用盡', en: 'Current model quota exhausted' },
      'diag.quota.reset': { 'zh-CN': '，预计将于 {time} 重置', 'zh-TW': '，預計將於 {time} 重置', en: ', resets around {time}' },
      'diag.quota.tipDetail': { 'zh-CN': '{pool}额度已耗尽{reset}。可手动切换至其他可用模型', 'zh-TW': '{pool}額度已耗盡{reset}。可手動切換至其他可用模型', en: '{pool} quota exhausted{reset}. Switch to another model.' },
      'diag.quota.status': { 'zh-CN': '模型额度耗尽：{pool}额度已耗尽{reset}。可手动切换至其他可用模型。', 'zh-TW': '模型額度耗盡：{pool}額度已耗盡{reset}。可手動切換至其他可用模型。', en: 'Quota exhausted: {pool} quota depleted{reset}. Switch to another model.' },
      'diag.quota.takeaway': { 'zh-CN': '✖ {pool}额度已耗尽{reset}。可手动切换至其他可用模型继续对话。', 'zh-TW': '✖ {pool}額度已耗盡{reset}。可手動切換至其他可用模型繼續對話。', en: '✖ {pool} quota exhausted{reset}. Switch to another model to continue.' },
      'diag.rate.badge': { 'zh-CN': '限流', 'zh-TW': '限流', en: '429' },
      'diag.rate.amount': { 'zh-CN': '请求限流', 'zh-TW': '請求限流', en: 'Rate Limited' },
      'diag.rate.hover': { 'zh-CN': ' · 触发频率限制，请稍候', 'zh-TW': ' · 觸發頻率限制，請稍候', en: ' · Rate limited, wait a moment' },
      'diag.rate.tipTitle': { 'zh-CN': '请求限制（请求过频）：', 'zh-TW': '請求限制（請求過頻）：', en: 'Rate Limit (Too Many Requests):' },
      'diag.rate.tipPct': { 'zh-CN': '触发服务端频率限制（429）', 'zh-TW': '觸發伺服器端頻率限制（429）', en: 'Server rate limit (429)' },
      'diag.rate.retry': { 'zh-CN': '（建议等待 {sec} 秒）', 'zh-TW': '（建議等待 {sec} 秒）', en: ' (retry in {sec}s)' },
      'diag.rate.tipDetail': { 'zh-CN': '请求过于频繁{retry}，请稍候重试', 'zh-TW': '請求過於頻繁{retry}，請稍候重試', en: 'Too many requests{retry}, try again later' },
      'diag.rate.status': { 'zh-CN': '请求频率限制：请求过于频繁，触发服务端限制（429）{retry}。稍候重试即可恢复。', 'zh-TW': '請求頻率限制：請求過於頻繁，觸發伺服器端限制（429）{retry}。稍候重試即可恢復。', en: 'Rate limited (429){retry}. Wait and retry.' },
      'diag.rate.takeaway': { 'zh-CN': '⚠ 触发服务端请求频率限制（HTTP 429）{retry}，短时间内发送请求过多，稍候重试即可恢复。', 'zh-TW': '⚠ 觸發伺服器端請求頻率限制（HTTP 429）{retry}，短時間內發送請求過多，稍候重試即可恢復。', en: '⚠ HTTP 429 rate limit{retry}. Wait briefly and retry.' },
      'diag.net.defDiag': { 'zh-CN': '连接中断或超时', 'zh-TW': '連線中斷或逾時', en: 'Connection dropped or timed out' },
      'diag.net.badge': { 'zh-CN': '网络', 'zh-TW': '網路', en: 'Network' },
      'diag.net.amount': { 'zh-CN': '网络故障', 'zh-TW': '網路故障', en: 'Network Error' },
      'diag.net.hover': { 'zh-CN': ' · 连接异常，请检查网络', 'zh-TW': ' · 連線異常，請檢查網路', en: ' · Connection error, check network' },
      'diag.net.tipTitle': { 'zh-CN': '网络连接（连接故障）：', 'zh-TW': '網路連線（連線故障）：', en: 'Network (Connection Failed):' },
      'diag.net.tipPct': { 'zh-CN': '网络连接失败或超时', 'zh-TW': '網路連線失敗或逾時', en: 'Connection failed or timed out' },
      'diag.net.tipDetail': { 'zh-CN': '连接异常（{diag}）。请检查本地网络代理与连接', 'zh-TW': '連線異常（{diag}）。請檢查本機網路代理與連線', en: 'Connection error ({diag}). Check proxy & network.' },
      'diag.net.status': { 'zh-CN': '网络连接异常：{diag}。请检查本地网络代理与网络链路设置。', 'zh-TW': '網路連線異常：{diag}。請檢查本機網路代理與網路鏈路設定。', en: 'Network error: {diag}. Check local proxy and network settings.' },
      'diag.net.takeaway': { 'zh-CN': '✖ 网络连接出现异常（{diag}）。请检查本地网络代理与链路状态。', 'zh-TW': '✖ 網路連線出現異常（{diag}）。請檢查本機網路代理與鏈路狀態。', en: '✖ Network error ({diag}). Check proxy and connection.' },
      'diag.auth.badge': { 'zh-CN': '认证', 'zh-TW': '認證', en: 'Auth' },
      'diag.auth.amount': { 'zh-CN': '认证失败', 'zh-TW': '認證失敗', en: 'Auth Failed' },
      'diag.auth.keyBadge': { 'zh-CN': '认证异常', 'zh-TW': '認證異常', en: 'Auth Error' },
      'diag.auth.hover': { 'zh-CN': ' · 权限不足或登录异常', 'zh-TW': ' · 權限不足或登入異常', en: ' · Unauthorized or session expired' },
      'diag.auth.tipTitle': { 'zh-CN': '账号权限（身份异常）：', 'zh-TW': '帳號權限（身份異常）：', en: 'Account Auth (Error):' },
      'diag.auth.tipPct': { 'zh-CN': '身份认证失败或缺少权限', 'zh-TW': '身份認證失敗或缺少權限', en: 'Authentication failed or unauthorized' },
      'diag.auth.tipDetail': { 'zh-CN': '身份认证失败或无权限访问，请检查账号登录状态', 'zh-TW': '身份認證失敗或無權限存取，請檢查帳號登入狀態', en: 'Auth failed or no access. Check sign-in status.' },
      'diag.auth.status': { 'zh-CN': '身份认证失败或无访问权限，请检查账号登录状态或订阅权限。', 'zh-TW': '身份認證失敗或無存取權限，請檢查帳號登入狀態或訂閱權限。', en: 'Authentication failed or unauthorized (401/403). Check account sign-in.' },
      'diag.auth.takeaway': { 'zh-CN': '✖ 身份认证失败或无访问权限（401/403）。请检查账号登录状态或订阅权限。', 'zh-TW': '✖ 身份認證失敗或無存取權限（401/403）。請檢查帳號登入狀態或訂閱權限。', en: '✖ Auth failed or forbidden (401/403). Check account sign-in or plan.' },
      'diag.svc.badge': { 'zh-CN': '服务异常', 'zh-TW': '服務異常', en: '503' },
      'diag.svc.amount': { 'zh-CN': '服务受限', 'zh-TW': '服務受限', en: 'Unavailable' },
      'diag.svc.hover': { 'zh-CN': ' · 服务端繁忙，请稍候', 'zh-TW': ' · 伺服器端繁忙，請稍候', en: ' · Server overloaded, wait briefly' },
      'diag.svc.tipTitle': { 'zh-CN': '服务端状态（服务受限）：', 'zh-TW': '伺服器端狀態（服務受限）：', en: 'Service Status (Unavailable):' },
      'diag.svc.tipPct': { 'zh-CN': '模型服务暂不可用或过载', 'zh-TW': '模型服務暫不可用或過載', en: 'Model service overloaded or unavailable' },
      'diag.svc.tipDetail': { 'zh-CN': '服务端暂时过载或维护中，请稍后重试', 'zh-TW': '伺服器端暫時過載或維護中，請稍後重試', en: 'Server overloaded or under maintenance. Retry later.' },
      'diag.svc.status': { 'zh-CN': '模型服务暂不可用或处于高负载（503/Overloaded），请稍后重试。', 'zh-TW': '模型服務暫不可用或處於高負載（503/Overloaded），請稍後重試。', en: 'Model service unavailable or overloaded (503). Retry later.' },
      'diag.svc.takeaway': { 'zh-CN': '⚠ 服务端暂时不可用或处于高负载（503/Overloaded），请稍后重试。', 'zh-TW': '⚠ 伺服器端暫時不可用或處於高負載（503/Overloaded），請稍後重試。', en: '⚠ Service unavailable or overloaded (503). Retry later.' },
      'diag.cancel.badge': { 'zh-CN': '已取消', 'zh-TW': '已取消', en: 'Cancelled' },
      'diag.cancel.amount': { 'zh-CN': '请求取消', 'zh-TW': '請求取消', en: 'Cancelled' },
      'diag.cancel.hover': { 'zh-CN': ' · 请求已取消', 'zh-TW': ' · 請求已取消', en: ' · Request cancelled' },
      'diag.cancel.tipTitle': { 'zh-CN': '请求状态（已取消）：', 'zh-TW': '請求狀態（已取消）：', en: 'Request Status (Cancelled):' },
      'diag.cancel.tipPct': { 'zh-CN': '本次请求被中止或取消', 'zh-TW': '本次請求被中止或取消', en: 'Request aborted or cancelled' },
      'diag.cancel.tipDetail': { 'zh-CN': '本次生成已被用户取消或中断，可重新发送消息', 'zh-TW': '本次生成已被使用者取消或中斷，可重新發送訊息', en: 'Generation cancelled. Resend message if needed.' },
      'diag.cancel.status': { 'zh-CN': '请求已取消：当前轮次生成被中断。', 'zh-TW': '請求已取消：目前輪次生成被中斷。', en: 'Request cancelled: current generation aborted.' },
      'diag.cancel.takeaway': { 'zh-CN': 'ℹ 本轮生成已被用户取消或中断，未完整输出。', 'zh-TW': 'ℹ 本輪生成已被使用者取消或中斷，未完整輸出。', en: 'ℹ Generation cancelled before completion.' },
      'diag.quota.defPool': { 'zh-CN': '当前模型', 'zh-TW': '目前模型', en: 'Current model' },
      'diag.unknown.badge': { 'zh-CN': '待确认', 'zh-TW': '待確認', en: 'Error' },
      'diag.unknown.amount': { 'zh-CN': '请求异常', 'zh-TW': '請求異常', en: 'Request Error' },
      'diag.unknown.keyBadge': { 'zh-CN': '原因待确认', 'zh-TW': '原因待確認', en: 'Unconfirmed' },
      'diag.unknown.hover': { 'zh-CN': ' · 失败原因待确认', 'zh-TW': ' · 失敗原因待確認', en: ' · Reason unconfirmed' },
      'diag.unknown.tipTitle': { 'zh-CN': '请求状态（原因待确认）：', 'zh-TW': '請求狀態（原因待確認）：', en: 'Request Status (Unconfirmed):' },
      'diag.unknown.tipPct': { 'zh-CN': '最近请求失败（原因未知）', 'zh-TW': '最近請求失敗（原因未知）', en: 'Recent request failed (unknown reason)' },
      'diag.unknown.tipDetail': { 'zh-CN': '当前无法确认具体原因（{diag}）', 'zh-TW': '目前無法確認具體原因（{diag}）', en: 'Cannot confirm exact reason ({diag})' },
      'diag.unknown.status': { 'zh-CN': '最近请求遇到错误，当前无法独立确认具体原因（{diag}）。', 'zh-TW': '最近請求遇到錯誤，目前無法獨立確認具體原因（{diag}）。', en: 'Recent request failed; cannot confirm exact reason ({diag}).' },
      'diag.unknown.takeaway': { 'zh-CN': '✖ 最近请求遇到错误，当前无法独立确认具体原因（{diag}）。', 'zh-TW': '✖ 最近請求遇到錯誤，目前無法獨立確認具體原因（{diag}）。', en: '✖ Recent request failed; cannot confirm exact reason ({diag}).' },

      // Token 统计、热力图与成本细节补齐
      'tokens.badge.today': { 'zh-CN': ' · 今日 {val}', 'zh-TW': ' · 今日 {val}', en: ' · Today {val}' },
      'common.unknown': { 'zh-CN': '未知', 'zh-TW': '未知', en: 'Unknown' },
      'common.notProvided': { 'zh-CN': '未提供', 'zh-TW': '未提供', en: 'Not provided' },
      'common.loading': { 'zh-CN': '读取中...', 'zh-TW': '讀取中...', en: 'Loading...' },
      'tokens.heat.firstUsePlaceholder': { 'zh-CN': '首次使用：--', 'zh-TW': '首次使用：--', en: 'First use: --' },
      'tokens.heat.activeAvgPlaceholder': { 'zh-CN': '0 Tokens (0天)', 'zh-TW': '0 Tokens (0天)', en: '0 Tokens (0d)' },
      'tokens.card.todaySub': { 'zh-CN': '{n} 会话实时累加', 'zh-TW': '{n} 會話即時累加', en: '{n} chat(s) live' },
      'tokens.card.monthSub': { 'zh-CN': '日均约 {val}', 'zh-TW': '日均約 {val}', en: '~{val}/day avg' },
      'tokens.card.yearSub': { 'zh-CN': '{n} 天活动记录', 'zh-TW': '{n} 天活動記錄', en: '{n} active day(s)' },
      'tokens.range.month': { 'zh-CN': '{y}年{m}月', 'zh-TW': '{y}年{m}月', en: '{y}-{m}' },
      'tokens.range.year': { 'zh-CN': '{y}年', 'zh-TW': '{y}年', en: '{y}' },
      'tokens.range.yearToToday': { 'zh-CN': '{y}年（1月1日–今天）', 'zh-TW': '{y}年（1月1日–今天）', en: '{y} (Jan 1 – Today)' },
      'heatmap.pop.inProgress': { 'zh-CN': '（进行中）', 'zh-TW': '（進行中）', en: ' (Current)' },
      'heatmap.pop.peak': { 'zh-CN': '（年度峰值）', 'zh-TW': '（年度峰值）', en: ' (Peak)' },
      'heatmap.pop.future': { 'zh-CN': '未来月份（尚未产生用量）', 'zh-TW': '未來月份（尚未產生用量）', en: 'Future month (no usage)' },
      'heatmap.pop.monthlyDet': { 'zh-CN': '月度合计 · 折合日均 {avg} Tokens (活跃 {days} 天)', 'zh-TW': '月度合計 · 折合日均 {avg} Tokens (活躍 {days} 天)', en: 'Monthly Total · Avg {avg} Tokens/d ({days} active days)' },

      // 调色板与 agy CLI 解锁文案
      'colors.resetLevel': { 'zh-CN': '恢复该档预设', 'zh-TW': '恢復該檔預設', en: 'Reset step' },
      'colors.followTheme': { 'zh-CN': '跟随主题', 'zh-TW': '跟隨主題', en: 'Follow theme' },
      'colors.lvl0': { 'zh-CN': '色阶第 1 档（少/无用量）', 'zh-TW': '色階第 1 檔（少/無用量）', en: 'Step 1 (None/Min)' },
      'colors.lvl1': { 'zh-CN': '色阶第 2 档（低用量）', 'zh-TW': '色階第 2 檔（低用量）', en: 'Step 2 (Low)' },
      'colors.lvl2': { 'zh-CN': '色阶第 3 档（中等用量）', 'zh-TW': '色階第 3 檔（中等用量）', en: 'Step 3 (Medium)' },
      'colors.lvl3': { 'zh-CN': '色阶第 4 档（高用量）', 'zh-TW': '色階第 4 檔（高用量）', en: 'Step 4 (High)' },
      'colors.lvl4': { 'zh-CN': '色阶第 5 档（多/峰值用量）', 'zh-TW': '色階第 5 檔（多/峰值用量）', en: 'Step 5 (Peak)' },
      'colors.eyedropperPicked': { 'zh-CN': '已吸取 {hex}', 'zh-TW': '已吸取 {hex}', en: 'Picked {hex}' },
      'colors.eyedropperUnsupported': { 'zh-CN': '当前环境不支持原生吸管，可直接粘贴 HEX', 'zh-TW': '目前環境不支援原生滴管，可直接貼上 HEX', en: 'Eyedropper unsupported; paste HEX directly' },
      'colors.appliedHex': { 'zh-CN': '已应用 {hex}', 'zh-TW': '已套用 {hex}', en: 'Applied {hex}' },
      'colors.copied': { 'zh-CN': '✔ 已复制 {label}: {val}', 'zh-TW': '✔ 已複製 {label}: {val}', en: '✔ Copied {label}: {val}' },
      'settings.cliUnlock.title': { 'zh-CN': '⌨️ agy CLI 地区解锁', 'zh-TW': '⌨️ agy CLI 地區解鎖', en: '⌨️ agy CLI Region Unlock' },
      'settings.cliUnlock.desc': { 'zh-CN': '检测本机 agy 命令行二进制，应用账号地区解锁补丁并自动完成签名校验。', 'zh-TW': '偵測本機 agy 命令列二進位檔，套用帳號地區解鎖修補並自動完成簽章校驗。', en: 'Detects the local agy CLI binary, applies the account region unlock patch, and re-signs it.' },
      'settings.cliUnlock.applyBtn': { 'zh-CN': '一键应用 agy CLI 地区解锁', 'zh-TW': '一鍵套用 agy CLI 地區解鎖', en: 'Apply agy CLI Region Unlock' },
      'settings.cliUnlock.busy': { 'zh-CN': '正在修补并重签名 agy CLI…', 'zh-TW': '正在修補並重簽章 agy CLI…', en: 'Patching & codesigning agy CLI…' },
      'settings.cliUnlock.patched': { 'zh-CN': '🟢 已解锁 ({ok}/{total})', 'zh-TW': '🟢 已解鎖 ({ok}/{total})', en: '🟢 Unlocked ({ok}/{total})' },
      'settings.cliUnlock.unpatched': { 'zh-CN': '⚪ 未修补', 'zh-TW': '⚪ 未修補', en: '⚪ Unpatched' },
      'settings.cliUnlock.partial': { 'zh-CN': '⚠️ 部分匹配', 'zh-TW': '⚠️ 部分符合', en: '⚠️ Partial Match' },
      'settings.cliUnlock.notFound': { 'zh-CN': '⚪ 未安装 agy CLI', 'zh-TW': '⚪ 未安裝 agy CLI', en: '⚪ agy CLI Not Found' },
      'settings.cliUnlock.unsupported': { 'zh-CN': '⚠️ 架构不支持', 'zh-TW': '⚠️ 架構不支援', en: '⚠️ Unsupported Arch' },
      'settings.cliUnlock.brokenLinks': { 'zh-CN': '检测到失效软链接：{paths}', 'zh-TW': '偵測到失效軟連結：{paths}', en: 'Broken symlink(s): {paths}' },
      'settings.cliUnlock.metaPath': { 'zh-CN': '二进制路径：{path}', 'zh-TW': '二進位路徑：{path}', en: 'Binary: {path}' },
      'settings.cliUnlock.metaCfg': { 'zh-CN': '已同步 CLI 配置：{n} 项', 'zh-TW': '已同步 CLI 設定：{n} 項', en: 'Synced CLI configs: {n}' },

      // 速度图表 Aria 与 设置/更新弹窗
      'speed.barSvg.aria': { 'zh-CN': '各模型与档位速度对比柱状图', 'zh-TW': '各模型與檔位速度對比長條圖', en: 'Model & effort speed comparison bar chart' },
      'speed.lineSvg.aria': { 'zh-CN': '所选模型与档位历史输出速度折线图', 'zh-TW': '所選模型與檔位歷史輸出速度折線圖', en: 'Selected model & effort speed trend line chart' },
      'settings.common.reading': { 'zh-CN': '读取中…', 'zh-TW': '讀取中…', en: 'Loading…' },
      'settings.clientLang.detecting': { 'zh-CN': '正在检测桌面端汉化运行状态…', 'zh-TW': '正在偵測桌面端漢化執行狀態…', en: 'Checking desktop localization status…' },
      'settings.clientLang.toggle': { 'zh-CN': '切换汉化状态', 'zh-TW': '切換漢化狀態', en: 'Toggle Localization' },

      // 模型查看提示 & 状态扩展 & 重启交互
      'panel.ctx.viewModelHint': { 'zh-CN': '仅查看模型配置；在此切换不会改变发送模型', 'zh-TW': '僅檢視模型設定；在此切換不會改變發送模型', en: 'Inspect model config only; does not change active chat model' },
      'status.badge.partialMatch': { 'zh-CN': '特征未识别（部分匹配）', 'zh-TW': '特徵未識別（部分匹配）', en: 'Signature mismatch (partial)' },
      'client.restart.hostNotSupported': { 'zh-CN': '当前窗口为热注入或预览模式，不支持一键重启客户端，请手动完全退出后重新打开。', 'zh-TW': '目前視窗為熱注入或預覽模式，不支援一鍵重啟用戶端，請手動完全結束後重新開啟。', en: 'Current mode does not support one-click host restart. Fully quit and reopen 哈基米 manually.' },
      'client.restart.triggering': { 'zh-CN': '正在通知客户端退出并重启…', 'zh-TW': '正在通知用戶端結束並重新啟動…', en: 'Requesting restart…' },
      'client.restart.triggered': { 'zh-CN': '已触发客户端重启；若未自动拉起，请手动重新打开 哈基米.app。', 'zh-TW': '已觸發用戶端重啟；若未自動拉起，請手動重新開啟 哈基米.app。', en: 'Restart requested. Reopen 哈基米.app manually if it does not relaunch automatically.' },
      'client.restart.failed': { 'zh-CN': '无法自动重启：{err}，请手动完全退出后重新打开客户端。', 'zh-TW': '無法自動重啟：{err}，請手動完全結束後重新開啟用戶端。', en: 'Auto-restart failed: {err}. Please quit and reopen manually.' },
      'client.restart.manualNote': { 'zh-CN': '请手动完全退出 哈基米.app（Cmd+Q）并重新打开，然后刷新状态确认是否生效。', 'zh-TW': '請手動完全結束 哈基米.app（Cmd+Q）並重新開啟，然後重新整理狀態確認是否生效。', en: 'Quit 哈基米.app completely (Cmd+Q) and reopen it, then refresh status to verify.' },
      'msg.saveFail': { 'zh-CN': '保存失败', 'zh-TW': '儲存失敗', en: 'Save failed' },
      'msg.noHostBridge': { 'zh-CN': '未连接到宿主设置桥接', 'zh-TW': '未連線到宿主設定橋接', en: 'Host settings bridge is not connected' },
      'msg.noModelsDetected': { 'zh-CN': '尚未检测到可选模型，请先开启对话或等待列表读取。', 'zh-TW': '尚未偵測到可選模型，請先開啟對話或等待清單讀取。', en: 'No models detected yet. Start a chat or wait for the model list to load.' },
      'models.btn.recheck': { 'zh-CN': '重新检测', 'zh-TW': '重新偵測', en: 'Re-detect' },
      'models.card.partialFailDetail': { 'zh-CN': '未定位到完整的上下文写入点，为保护二进制完整性已中止写入。{reason}', 'zh-TW': '未定位到完整的上下文寫入點，為保護二進位完整性已中止寫入。{reason}', en: 'Could not locate all required binary gates; aborted safely. {reason}' },

      // 推荐配置设置
      'enhance.preset.title': { 'zh-CN': '✨ 推荐配置（按需主动应用）', 'zh-TW': '✨ 推薦設定（依需求主動套用）', en: '✨ Recommended Setup (Opt-In)' },
      'enhance.preset.desc': { 'zh-CN': '下方列出推荐增强组合；勾选并确认后写入 哈基米.app，且始终保留账号地区免切锁补丁。', 'zh-TW': '下方列出推薦增強組合；勾選並確認後寫入 哈基米.app，且始終保留帳號地區免切鎖修補。', en: 'Select desired features below and confirm before writing to 哈基米.app. Region unlock patch is always preserved.' },
      'enhance.preset.itemLang': { 'zh-CN': '客户端界面简体中文', 'zh-TW': '用戶端介面簡體中文', en: 'Client Simplified Chinese UI' },
      'enhance.preset.itemLangSub': { 'zh-CN': '切换桌面端宿主本身为简体中文（可随时切回官方英文）', 'zh-TW': '切換桌面端宿主本身為簡體中文（可隨時切回官方英文）', en: 'Switches host UI to zh-CN (reversible to English)' },
      'enhance.preset.itemCtx': { 'zh-CN': '上下文跟随模型 (推荐上限释放)', 'zh-TW': '上下文跟隨模型 (推薦上限釋放)', en: 'Follow Model Context Limit' },
      'enhance.preset.itemCtxSub': { 'zh-CN': '解除前端硬编码上限，按当前模型原生能力透传真实预算', 'zh-TW': '解除前端寫死上限，依目前模型原生能力透傳真實預算', en: 'Lifts hardcoded client cap so each model uses its native limit' },
      'enhance.preset.applyBtn': { 'zh-CN': '应用所选推荐配置…', 'zh-TW': '套用所選推薦設定…', en: 'Apply Selected Preset…' },
      'enhance.restoreAll.btn': { 'zh-CN': '恢复功能默认…', 'zh-TW': '恢復功能預設…', en: 'Restore Feature Defaults…' },
      'enhance.confirm.go': { 'zh-CN': '确认执行', 'zh-TW': '確認執行', en: 'Confirm' },
      'enhance.confirm.presetSummary': { 'zh-CN': '即将执行以下已勾选项：{items}；未勾选项目保持不变。变更后可能需要重启语言服务或 哈基米 客户端加载生效。', 'zh-TW': '即將執行以下已勾選項：{items}；未勾選項目維持不變。變更後可能需要重啟語言服務或 哈基米 用戶端載入生效。', en: 'About to apply checked items: {items}; unchecked items stay untouched. A language server or client restart may be required.' },
      'enhance.confirm.restoreSummary': { 'zh-CN': '「恢复功能默认」将还原以下 2 项：切换客户端为英文界面、还原宿主默认上下文行为；账号地区免切锁补丁会完整保留，已保存的模型偏好不清除。是否继续？', 'zh-TW': '「恢復功能預設」將還原以下 2 項：切換用戶端為英文介面、還原宿主預設上下文行為；帳號地區免切鎖修補會完整保留，已儲存的模型偏好不清除。是否繼續？', en: '"Restore Feature Defaults" resets these 2 items: English host UI and native context behavior. Account region unlock and saved model preferences are preserved. Continue?' },
      'enhance.confirm.noneSelected': { 'zh-CN': '请至少勾选一项要应用的配置。', 'zh-TW': '請至少勾選一項要套用的設定。', en: 'Select at least one option first.' },
      'enhance.btn.restartLs': { 'zh-CN': '重启语言服务', 'zh-TW': '重啟語言服務', en: 'Restart Language Server' },
      'enhance.btn.applyPresetBusy': { 'zh-CN': '正在应用推荐配置…', 'zh-TW': '正在套用推薦設定…', en: 'Applying preset…' },
      'enhance.btn.restoreAllBusy': { 'zh-CN': '正在恢复默认…', 'zh-TW': '正在恢復預設…', en: 'Restoring defaults…' },
      'enhance.status.unread': { 'zh-CN': '未读取', 'zh-TW': '未讀取', en: 'Unread' },
      'enhance.status.pendingRestartLs': { 'zh-CN': '待重启语言服务', 'zh-TW': '待重啟語言服務', en: 'LS Restart Needed' },
      'enhance.status.patchedActive': { 'zh-CN': '已写入', 'zh-TW': '已寫入', en: 'Patched' },
      'enhance.status.stock': { 'zh-CN': '官方原版', 'zh-TW': '官方原版', en: 'Stock' },
      'enhance.status.backupYes': { 'zh-CN': '已备份', 'zh-TW': '已備份', en: 'Backed up' },
      'enhance.status.backupNo': { 'zh-CN': '无（未改写）', 'zh-TW': '無（未改寫）', en: 'None (stock)' },
      'enhance.result.presetDone': { 'zh-CN': '✔ 所选推荐配置已写入（{summary}）。请重启语言服务或客户端让全部变更加载生效。', 'zh-TW': '✔ 所選推薦設定已寫入（{summary}）。請重啟語言服務或用戶端讓全部變更載入生效。', en: '✔ Selected preset applied ({summary}). Restart language server or client to load changes.' },
      'enhance.result.restoredDone': { 'zh-CN': '✔ 已恢复为功能默认状态（官方英文界面与默认上下文，已保留地区解锁）。请重启客户端完整生效。', 'zh-TW': '✔ 已恢復為功能預設狀態（官方英文介面與預設上下文，已保留地區解鎖）。請重啟用戶端完整生效。', en: '✔ Restored defaults (English host UI, native context; region unlock preserved). Restart client to take effect.' },
      'enhance.result.partialFail': { 'zh-CN': '⚠ 部分完成，未全部成功。已成功：{done}；失败：{failed}。请处理异常项后重试。', 'zh-TW': '⚠ 部分完成，未全部成功。已成功：{done}；失敗：{failed}。請處理異常項後重試。', en: '⚠ Partial completion. Succeeded: {done}; Failed: {failed}. Please retry failed items.' },
      'enhance.result.lsRestarted': { 'zh-CN': '✔ 已通知语言服务重载（终止 {killed} 个旧进程），哈基米 将自动拉起新版后端。', 'zh-TW': '✔ 已通知語言服務重載（終止 {killed} 個舊行程），哈基米 將自動拉起新版後端。', en: '✔ Language server signaled to reload ({killed} process(es) cycled); 哈基米 will respawn it.' },
      'enhance.result.lsRestartFail': { 'zh-CN': '重启语言服务失败：{err}', 'zh-TW': '重啟語言服務失敗：{err}', en: 'Failed to restart language server: {err}' },
      'enhance.result.noBridge': { 'zh-CN': '当前预览模式未连接到语言服务增强桥接。', 'zh-TW': '目前預覽模式未連線到語言服務增強橋接。', en: 'Enhance bridge unavailable in this mode.' },
      'enhance.result.fail': { 'zh-CN': '操作失败：{err}', 'zh-TW': '操作失敗：{err}', en: 'Action failed: {err}' },

      // 颜色与拾色器
      'colors.swatchTitle': { 'zh-CN': '点击打开调色板', 'zh-TW': '點擊開啟調色盤', en: 'Click to pick color' },
      'colors.lvl0Title': { 'zh-CN': '热力图第1档：少/无用量（点击独立调色）', 'zh-TW': '熱力圖第1檔：少/無用量（點擊獨立調色）', en: 'Heatmap Level 1: None/Low (click to edit)' },
      'colors.lvl1Title': { 'zh-CN': '热力图第2档：低用量（点击独立调色）', 'zh-TW': '熱力圖第2檔：低用量（點擊獨立調色）', en: 'Heatmap Level 2: Light (click to edit)' },
      'colors.lvl2Title': { 'zh-CN': '热力图第3档：中等用量（点击独立调色）', 'zh-TW': '熱力圖第3檔：中等用量（點擊獨立調色）', en: 'Heatmap Level 3: Medium (click to edit)' },
      'colors.lvl3Title': { 'zh-CN': '热力图第4档：高用量（点击独立调色）', 'zh-TW': '熱力圖第4檔：高用量（點擊獨立調色）', en: 'Heatmap Level 4: High (click to edit)' },
      'colors.lvl4Title': { 'zh-CN': '热力图第5档：多/峰值用量（点击独立调色）', 'zh-TW': '熱力圖第5檔：多/峰值用量（點擊獨立調色）', en: 'Heatmap Level 5: Peak (click to edit)' },
      'colors.panelBgSwatch': { 'zh-CN': '面板与菜单背景色', 'zh-TW': '面板與選單背景色', en: 'Panel & Menu Background' },
      'cp.closeAria': { 'zh-CN': '关闭调色器', 'zh-TW': '關閉調色盤', en: 'Close color picker' },
      'cp.eyedropperTitle': { 'zh-CN': '屏幕取色器 (吸管)', 'zh-TW': '螢幕取色器 (吸管)', en: 'Eyedropper' },
      'cp.hexAria': { 'zh-CN': 'HEX 色值', 'zh-TW': 'HEX 色值', en: 'HEX value' },
      'cp.copyHex': { 'zh-CN': '复制 HEX', 'zh-TW': '複製 HEX', en: 'Copy HEX' },
      'cp.rgbAria': { 'zh-CN': 'RGB 色值', 'zh-TW': 'RGB 色值', en: 'RGB value' },
      'cp.copyRgb': { 'zh-CN': '复制 RGB', 'zh-TW': '複製 RGB', en: 'Copy RGB' },
      'cp.hslAria': { 'zh-CN': 'HSL 色值', 'zh-TW': 'HSL 色值', en: 'HSL value' },
      'cp.copyHsl': { 'zh-CN': '复制 HSL', 'zh-TW': '複製 HSL', en: 'Copy HSL' },

      // 热力图与色彩自定义补充
      'tokens.heat.prevTitle': { 'zh-CN': '上一个周期', 'zh-TW': '上一個週期', en: 'Previous period' },
      'tokens.heat.nextTitle': { 'zh-CN': '下一个周期', 'zh-TW': '下一個週期', en: 'Next period' },
      'tokens.heat.tabsAria': { 'zh-CN': '热力图时间维度', 'zh-TW': '熱力圖時間維度', en: 'Heatmap time dimension' },
      'tokens.heat.legendTitle': { 'zh-CN': '点击任意档位色块即可单独自定义该档颜色', 'zh-TW': '點擊任意檔位色塊即可單獨自訂該檔顏色', en: 'Click any legend swatch to customize its color' },
      'tokens.heat.lvl0Aria': { 'zh-CN': '热力图第1档颜色', 'zh-TW': '熱力圖第1檔顏色', en: 'Heatmap level 1 color' },
      'tokens.heat.lvl0Swatch': { 'zh-CN': '色阶第 1 档（少/无用量）', 'zh-TW': '色階第 1 檔（少/無用量）', en: 'Heatmap Level 1 (None/Low)' },
      'tokens.heat.lvl1Aria': { 'zh-CN': '热力图第2档颜色', 'zh-TW': '熱力圖第2檔顏色', en: 'Heatmap level 2 color' },
      'tokens.heat.lvl1Swatch': { 'zh-CN': '色阶第 2 档（低用量）', 'zh-TW': '色階第 2 檔（低用量）', en: 'Heatmap Level 2 (Light)' },
      'tokens.heat.lvl2Aria': { 'zh-CN': '热力图第3档颜色', 'zh-TW': '熱力圖第3檔顏色', en: 'Heatmap level 3 color' },
      'tokens.heat.lvl2Swatch': { 'zh-CN': '色阶第 3 档（中等用量）', 'zh-TW': '色階第 3 檔（中等用量）', en: 'Heatmap Level 3 (Medium)' },
      'tokens.heat.lvl3Aria': { 'zh-CN': '热力图第4档颜色', 'zh-TW': '熱力圖第4檔顏色', en: 'Heatmap level 4 color' },
      'tokens.heat.lvl3Swatch': { 'zh-CN': '色阶第 4 档（高用量）', 'zh-TW': '色階第 4 檔（高用量）', en: 'Heatmap Level 4 (High)' },
      'tokens.heat.lvl4Aria': { 'zh-CN': '热力图第5档颜色', 'zh-TW': '熱力圖第5檔顏色', en: 'Heatmap level 5 color' },
      'tokens.heat.lvl4Swatch': { 'zh-CN': '色阶第 5 档（多/峰值用量）', 'zh-TW': '色階第 5 檔（多/峰值用量）', en: 'Heatmap Level 5 (Peak)' },
      'tokens.heat.lowEndAria': { 'zh-CN': '热力图少端颜色', 'zh-TW': '熱力圖少端顏色', en: 'Heatmap low end color' },
      'tokens.heat.lowEndSwatch': { 'zh-CN': '热力图「少」端颜色', 'zh-TW': '熱力圖「少」端顏色', en: 'Heatmap Low Color' },
      'tokens.heat.highEndAria': { 'zh-CN': '热力图多端颜色', 'zh-TW': '熱力圖多端顏色', en: 'Heatmap high end color' },
      'tokens.heat.highEndSwatch': { 'zh-CN': '热力图「多」端颜色', 'zh-TW': '熱力圖「多」端顏色', en: 'Heatmap High Color' },
      'tokens.heat.totalSwatch': { 'zh-CN': '累计 token 用量', 'zh-TW': '累計 token 用量', en: 'Total Tokens Color' },
      'tokens.heat.accentSwatch': { 'zh-CN': 'Token 強調色', 'zh-TW': 'Token 強調色', en: 'Token Accent Color' },

      // 其余散落文案
      'drawer.shortExpand': { 'zh-CN': '▼ 展开', 'zh-TW': '▼ 展開', en: '▼ Expand' },
      'drawer.shortCollapse': { 'zh-CN': '▲ 收起', 'zh-TW': '▲ 收起', en: '▲ Collapse' },
      'scan.failPrefix': { 'zh-CN': '读取会话失败：{err}', 'zh-TW': '讀取工作階段失敗：{err}', en: 'Failed to read session: {err}' },
      'scan.notLoadedPrefix': { 'zh-CN': '无法读取全量会话：{err}', 'zh-TW': '無法讀取全量工作階段：{err}', en: 'Failed to scan session: {err}' },

      // 哈基米双源自更新
      'upgrade.topbarAria': { 'zh-CN': '重启并应用已校验的新版本', 'zh-TW': '重啟並套用已校驗的新版本', en: 'Restart and apply verified upgrade' },
      'upgrade.topbarOfficialOnly': { 'zh-CN': '仅在 Antigravity 升级时显示顶栏提醒', 'zh-TW': '僅在 Antigravity 升級時顯示頂欄提醒', en: 'Show top bar reminder only for Antigravity upgrades' },
      'upgrade.topbarLabel': { 'zh-CN': '重启更新', 'zh-TW': '重啟更新', en: 'Restart Upgrade' },
      'upgrade.topbarTipTitle': { 'zh-CN': '新版本已校验就绪', 'zh-TW': '新版本已校驗就緒', en: 'Verified Upgrade Ready' },
      'upgrade.topbarTipFallback': { 'zh-CN': '后台沙盒补丁与签名校验已通过，点击重启即可原子替换生效', 'zh-TW': '後台沙盒修補與簽章校驗已通過，點擊重啟即可原子替換生效', en: 'Sandbox patch & codesign verified. Click to restart and apply.' },
      'upgrade.card.title': { 'zh-CN': '🚀 自动更新（反重力 & 哈基米）', 'zh-TW': '🚀 自動更新（反重力 & 哈基米）', en: '🚀 Auto Upgrade (Antigravity & Hakimi)' },
      'upgrade.card.desc': { 'zh-CN': '后台静默检测官方 Antigravity 与哈基米 main 更新并在独立沙盒完成补丁与验签，仅全部通过后提示重启替换；试构建失败时安全保留当前版本。', 'zh-TW': '後台靜默偵測官方 Antigravity 與哈基米 main 更新並在獨立沙盒完成修補與驗簽，僅全部通過後提示重啟替換；試建構失敗時安全保留目前版本。', en: 'Silently checks official Antigravity & Hakimi main updates in an isolated sandbox and only prompts when patching & signing succeed. Current app stays untouched on failure.' },
      'upgrade.badge.idle': { 'zh-CN': '已是最新', 'zh-TW': '已是最新', en: 'Up to Date' },
      'upgrade.badge.checking': { 'zh-CN': '检查中…', 'zh-TW': '檢查中…', en: 'Checking…' },
      'upgrade.badge.staging': { 'zh-CN': '后台试构建…', 'zh-TW': '後台試建構…', en: 'Staging…' },
      'upgrade.badge.ready': { 'zh-CN': '🟢 更新就绪', 'zh-TW': '🟢 更新就緒', en: '🟢 Ready' },
      'upgrade.badge.incompatible': { 'zh-CN': '⚠️ 暂不兼容', 'zh-TW': '⚠️ 暫不相容', en: '⚠️ Incompatible' },
      'upgrade.badge.localDev': { 'zh-CN': '🛠️ 本地开发版', 'zh-TW': '🛠️ 本機開發版', en: '🛠️ Local Dev' },
      'upgrade.badge.error': { 'zh-CN': '检测异常', 'zh-TW': '偵測異常', en: 'Error' },
      'upgrade.badge.unsupported': { 'zh-CN': '仅限 macOS', 'zh-TW': '僅限 macOS', en: 'macOS Only' },
      'upgrade.btn.install': { 'zh-CN': '立即重启并更新', 'zh-TW': '立即重啟並更新', en: 'Restart & Upgrade' },
      'upgrade.btn.sync': { 'zh-CN': '立即检查更新', 'zh-TW': '立即檢查更新', en: 'Check Now' },
      'upgrade.btn.syncBusy': { 'zh-CN': '正在后台检测与试构建…', 'zh-TW': '正在後台偵測與試建構…', en: 'Checking & Staging…' },
      'upgrade.btn.forceMain': { 'zh-CN': '强制同步远程 main', 'zh-TW': '強制同步遠端 main', en: 'Sync Remote main' },
      'upgrade.btn.copyDiag': { 'zh-CN': '复制诊断', 'zh-TW': '複製診斷', en: 'Copy Diagnostics' },
      'upgrade.meta.installed': { 'zh-CN': '当前版本：Antigravity v{ag} · 哈基米 {commit}', 'zh-TW': '目前版本：Antigravity v{ag} · 哈基米 {commit}', en: 'Installed: Antigravity v{ag} · Hakimi {commit}' },
      'upgrade.meta.cache': { 'zh-CN': '单槽底包缓存：v{ver}', 'zh-TW': '單槽底包快取：v{ver}', en: 'Clean base cache: v{ver}' },
      'upgrade.meta.checked': { 'zh-CN': '上次检查：{time}', 'zh-TW': '上次檢查：{time}', en: 'Last checked: {time}' },
      'upgrade.meta.localDevNote': { 'zh-CN': '当前包包含本地未推送或超前提交，已自动保护不降级回旧 main。', 'zh-TW': '目前套件包含本機未推送或超前提交，已自動保護不降級回舊 main。', en: 'Local unpushed/ahead commit detected; auto-protected from downgrading to main.' },
      'upgrade.readySummary.both': { 'zh-CN': 'Antigravity v{agFrom} → v{agTo} · 哈基米 {cFrom} → {cTo}', 'zh-TW': 'Antigravity v{agFrom} → v{agTo} · 哈基米 {cFrom} → {cTo}', en: 'Antigravity v{agFrom} → v{agTo} · Hakimi {cFrom} → {cTo}' },
      'upgrade.readySummary.agOnly': { 'zh-CN': 'Antigravity v{agFrom} → v{agTo}（补丁与验签已通过）', 'zh-TW': 'Antigravity v{agFrom} → v{agTo}（修補與驗簽已通過）', en: 'Antigravity v{agFrom} → v{agTo} (patched & signed)' },
      'upgrade.readySummary.hakimiOnly': { 'zh-CN': '哈基米 {cFrom} → {cTo}（基于 Antigravity v{agTo}）', 'zh-TW': '哈基米 {cFrom} → {cTo}（基於 Antigravity v{agTo}）', en: 'Hakimi {cFrom} → {cTo} (on Antigravity v{agTo})' },
      'upgrade.diag.title': { 'zh-CN': '⚠️ 官方 Antigravity v{ver} 后台试构建未通过（已安全留在当前版本）', 'zh-TW': '⚠️ 官方 Antigravity v{ver} 後台試建構未通過（已安全留在目前版本）', en: '⚠️ Official Antigravity v{ver} failed sandbox staging (current app untouched)' },
      'upgrade.diag.body': { 'zh-CN': '失败阶段：{stage}\n原因：{err}\n测试提交：{commit} · 哈基米 main 有新提交后会自动重试。', 'zh-TW': '失敗階段：{stage}\n原因：{err}\n測試提交：{commit} · 哈基米 main 有新提交後會自動重試。', en: 'Stage: {stage}\nError: {err}\nTested commit: {commit} · Auto-retries when Hakimi main updates.' },
      'upgrade.diag.copied': { 'zh-CN': '✔ 已复制更新诊断信息到剪贴板', 'zh-TW': '✔ 已複製更新診斷資訊到剪貼簿', en: '✔ Diagnostics copied to clipboard' },
      'upgrade.modal.title': { 'zh-CN': '重启并应用更新', 'zh-TW': '重啟並套用更新', en: 'Restart & Apply Upgrade' },
      'upgrade.modal.body': { 'zh-CN': '即将应用已通过验签的新版本：\n{summary}\n\n确认后将优雅退出当前 哈基米.app，由独立接力进程原子替换并重新打开（约 2 秒，不会中断或修改官方 Antigravity.app）。', 'zh-TW': '即將套用已通過驗簽的新版本：\n{summary}\n\n確認後將優雅結束目前 哈基米.app，由獨立接力行程原子替換並重新開啟（約 2 秒，不會修改官方 Antigravity.app）。', en: 'Ready to install verified upgrade:\n{summary}\n\nConfirm to cleanly quit 哈基米.app, atomically swap via the detached helper, and relaunch (~2s; official Antigravity.app is never touched).' },
      'upgrade.modal.starting': { 'zh-CN': '正在启动冷切更新接力进程并退出当前客户端…', 'zh-TW': '正在啟動冷切更新接力行程並結束目前用戶端…', en: 'Launching detached swap helper and quitting…' },
      'upgrade.modal.failed': { 'zh-CN': '启动更新失败：{err}', 'zh-TW': '啟動更新失敗：{err}', en: 'Upgrade failed to start: {err}' },
      'upgrade.sync.upToDate': { 'zh-CN': '当前已是最新版本。', 'zh-TW': '目前已是最新版本。', en: 'Already up to date.' },
      'upgrade.sync.readyNow': { 'zh-CN': '✔ 后台试构建与验签已通过，可立即重启应用更新！', 'zh-TW': '✔ 後台試建構與驗簽已通過，可立即重啟套用更新！', en: '✔ Verified in sandbox — ready to restart and upgrade!' },

      // 哈基米应用内换图标
      'icon.card.title': { 'zh-CN': '🖼️ 应用图标（哈基米）', 'zh-TW': '🖼️ 應用圖示（哈基米）', en: '🖼️ App Icon (Hakimi)' },
      'icon.card.desc': { 'zh-CN': '选择或拖入本地图片（PNG / JPG / WebP / HEIC / ICNS）实时预览并替换 哈基米.app 图标；在沙盒完成签名校验后再原子冷替换重启，后续自动升级会自动沿用。', 'zh-TW': '選擇或拖入本機圖片（PNG / JPG / WebP / HEIC / ICNS）即時預覽並替換 哈基米.app 圖示；在沙盒完成簽章校驗後再原子冷替換重啟，後續自動升級會自動沿用。', en: 'Pick or drop a local image (PNG / JPG / WebP / HEIC / ICNS) to preview and replace the 哈基米.app icon. Verified in an isolated sandbox before atomic cold-swap restart, and auto-preserved on future upgrades.' },
      'icon.dropzoneAria': { 'zh-CN': '应用图标预览与拖放区', 'zh-TW': '應用圖示預覽與拖放區', en: 'App icon preview and dropzone' },
      'icon.tilePickTitle': { 'zh-CN': '点击选择图片或拖入图片文件', 'zh-TW': '點擊選擇圖片或拖入圖片檔案', en: 'Click to pick an image or drop one here' },
      'icon.cap.current': { 'zh-CN': '当前', 'zh-TW': '目前', en: 'Current' },
      'icon.cap.preview': { 'zh-CN': '新图标', 'zh-TW': '新圖示', en: 'Preview' },
      'icon.maskLabel': { 'zh-CN': '自动添加 macOS 圆角留白遮罩', 'zh-TW': '自動套用 macOS 圓角留白遮罩', en: 'Auto-apply macOS rounded squircle mask' },
      'icon.badge.custom': { 'zh-CN': '自定义图标', 'zh-TW': '自訂圖示', en: 'Custom Icon' },
      'icon.badge.default': { 'zh-CN': '官方默认', 'zh-TW': '官方預設', en: 'Official Default' },
      'icon.badge.busy': { 'zh-CN': '处理中…', 'zh-TW': '處理中…', en: 'Processing…' },
      'icon.badge.unsupported': { 'zh-CN': '仅限 macOS', 'zh-TW': '僅限 macOS', en: 'macOS Only' },
      'icon.badge.error': { 'zh-CN': '读取异常', 'zh-TW': '讀取異常', en: 'Error' },
      'icon.btn.pick': { 'zh-CN': '选择图片…', 'zh-TW': '選擇圖片…', en: 'Choose Image…' },
      'icon.btn.pickAnother': { 'zh-CN': '重选图片…', 'zh-TW': '重選圖片…', en: 'Change Image…' },
      'icon.btn.apply': { 'zh-CN': '应用并重启生效', 'zh-TW': '套用並重啟生效', en: 'Apply & Restart' },
      'icon.btn.clear': { 'zh-CN': '取消选择', 'zh-TW': '取消選擇', en: 'Cancel Selection' },
      'icon.btn.restore': { 'zh-CN': '恢复默认图标', 'zh-TW': '恢復預設圖示', en: 'Restore Default Icon' },
      'icon.meta.custom': { 'zh-CN': '当前已启用自定义图标，后续构建与自动升级都会自动沿用。\n点击左侧图标或拖入新图片即可更换。', 'zh-TW': '目前已啟用自訂圖示，後續建構與自動升級都會自動沿用。\n點擊左側圖示或拖入新圖片即可更換。', en: 'Custom icon is active and auto-preserved across upgrades.\nClick the icon or drop a new image to change.' },
      'icon.meta.default': { 'zh-CN': '当前使用 Antigravity 官方默认图标。\n点击左侧图标或拖入图片即可实时预览效果。', 'zh-TW': '目前使用 Antigravity 官方預設圖示。\n點擊左側圖示或拖入圖片即可即時預覽效果。', en: 'Using official Antigravity default icon.\nClick the icon or drop an image to preview.' },
      'icon.meta.previewBusy': { 'zh-CN': '正在渲染预览（{name}）…', 'zh-TW': '正在算繪預覽（{name}）…', en: 'Rendering preview ({name})…' },
      'icon.meta.previewMasked': { 'zh-CN': '{name} · {w}×{h}\n已自动居中裁剪并套用 macOS 圆角留白遮罩', 'zh-TW': '{name} · {w}×{h}\n已自動置中裁切並套用 macOS 圓角留白遮罩', en: '{name} · {w}×{h}\nCenter-cropped with macOS rounded squircle mask' },
      'icon.meta.previewTransparent': { 'zh-CN': '{name} · {w}×{h}\n检测到透明边缘，已自动保留原图标轮廓', 'zh-TW': '{name} · {w}×{h}\n偵測到透明邊緣，已自動保留原圖示輪廓', en: '{name} · {w}×{h}\nTransparent corners detected — original silhouette preserved' },
      'icon.meta.previewRaw': { 'zh-CN': '{name} · {w}×{h}\n原图直出（已关闭圆角留白遮罩）', 'zh-TW': '{name} · {w}×{h}\n原圖直出（已關閉圓角留白遮罩）', en: '{name} · {w}×{h}\nRaw full-bleed mode (squircle mask disabled)' },
      'icon.meta.previewIcns': { 'zh-CN': '{name} · macOS .icns\n将原样应用 .icns 图标并提取 512×512 Dock 图标', 'zh-TW': '{name} · macOS .icns\n將原樣套用 .icns 圖示並擷取 512×512 Dock 圖示', en: '{name} · macOS .icns\nWill apply .icns directly and extract 512×512 Dock PNG' },
      'icon.dropUnsupported': { 'zh-CN': '无法读取拖入文件的本地路径，请点击「选择图片…」按钮选取。', 'zh-TW': '無法讀取拖入檔案的本機路徑，請點擊「選擇圖片…」按鈕選取。', en: 'Could not read dropped file path. Please use "Choose Image…".' },
      'icon.modal.applyTitle': { 'zh-CN': '替换应用图标并重启', 'zh-TW': '替換應用圖示並重啟', en: 'Apply Custom Icon & Restart' },
      'icon.modal.applyBody': { 'zh-CN': '即将把 哈基米.app 图标替换为：{name}\n\n确认后会先在隔离沙盒中更新图标、重算 ASAR 完整性摘要并严格校验 codesign；全部通过后再优雅退出、原子替换并重启（约 2 秒，绝不修改官方 Antigravity.app）。', 'zh-TW': '即將把 哈基米.app 圖示替換為：{name}\n\n確認後會先在隔離沙盒中更新圖示、重算 ASAR 完整性摘要並嚴格校驗 codesign；全部通過後再優雅結束、原子替換並重啟（約 2 秒，絕不修改官方 Antigravity.app）。', en: 'Replace 哈基米.app icon with: {name}\n\nThe bundle will be cloned in an isolated sandbox, updated, re-signed, and strictly verified before cleanly quitting and atomically swapping (~2s; official Antigravity.app is never touched).' },
      'icon.modal.restoreTitle': { 'zh-CN': '恢复默认图标并重启', 'zh-TW': '恢復預設圖示並重啟', en: 'Restore Default Icon & Restart' },
      'icon.modal.restoreBody': { 'zh-CN': '即将将 哈基米.app 恢复为 Antigravity 官方默认图标。\n\n确认后会先在隔离沙盒中还原图标资源并严格校验 codesign；全部通过后再优雅退出、原子替换并重启（约 2 秒，仅只读提取，不修改官方 Antigravity.app）。', 'zh-TW': '即將將 哈基米.app 恢復為 Antigravity 官方預設圖示。\n\n確認後會先在隔離沙盒中還原圖示資源並嚴格校驗 codesign；全部通過後再優雅結束、原子替換並重啟（約 2 秒，僅唯讀擷取，不修改官方 Antigravity.app）。', en: 'Restore 哈基米.app back to the official Antigravity default icon.\n\nIcon resources will be restored in an isolated sandbox and strictly verified before cleanly quitting and atomically swapping (~2s; official Antigravity.app is read-only).' },
      'icon.modal.staging': { 'zh-CN': '正在沙盒中生成图标并严格校验签名（当前应用不受影响）…', 'zh-TW': '正在沙盒中產生圖示並嚴格校驗簽章（目前應用不受影響）…', en: 'Staging icon & verifying codesign in sandbox…' },
      'icon.modal.swapping': { 'zh-CN': '✔ 校验通过，正在启动冷替换接力进程并重启 哈基米.app…', 'zh-TW': '✔ 校驗通過，正在啟動冷替換接力行程並重啟 哈基米.app…', en: '✔ Verified — launching detached cold-swap and restarting…' },
      'icon.modal.failed': { 'zh-CN': '图标替换未执行（当前版本未受影响）：{err}', 'zh-TW': '圖示替換未執行（目前版本未受影響）：{err}', en: 'Icon swap aborted (current app untouched): {err}' },
      'icon.lastResult.okCustom': { 'zh-CN': '✔ 自定义应用图标已生效！', 'zh-TW': '✔ 自訂應用圖示已生效！', en: '✔ Custom app icon applied!' },
      'icon.lastResult.okRestore': { 'zh-CN': '✔ 已恢复为官方默认应用图标！', 'zh-TW': '✔ 已恢復為官方預設應用圖示！', en: '✔ Official default app icon restored!' },
      'icon.lastResult.fail': { 'zh-CN': '上次图标冷替换未完成：{err}', 'zh-TW': '上次圖示冷替換未完成：{err}', en: 'Previous icon cold-swap did not complete: {err}' },

      // 会话快捷按钮显示（归档 / 置顶防误触）
      'settings.convActions.title': { 'zh-CN': '🔘 会话快捷按钮显示', 'zh-TW': '🔘 工作階段快捷按鈕顯示', en: '🔘 Conversation Action Buttons' },
      'settings.convActions.desc': { 'zh-CN': '分别控制左侧边栏会话行外露的归档、置顶图标按钮显示，防止误触；隐藏后仍可在右侧「⋮」菜单或右键菜单中操作，实时生效无需重启。', 'zh-TW': '分別控制左側邊欄工作階段列外露的封存、置頂圖示按鈕顯示，防止誤觸；隱藏後仍可在右側「⋮」選單或右鍵選單中操作，即時生效無需重啟。', en: 'Toggle inline Archive and Pin icon buttons on sidebar conversation rows to prevent accidental clicks. Actions remain accessible in the "⋮" and context menus, and take effect immediately.' },
      'settings.convActions.badgeAllShown': { 'zh-CN': '全部显示', 'zh-TW': '全部顯示', en: 'All Shown' },
      'settings.convActions.badgeArchiveHidden': { 'zh-CN': '已隐藏归档', 'zh-TW': '已隱藏封存', en: 'Archive Hidden' },
      'settings.convActions.badgePinHidden': { 'zh-CN': '已隐藏置顶', 'zh-TW': '已隱藏置頂', en: 'Pin Hidden' },
      'settings.convActions.badgeBothHidden': { 'zh-CN': '已隐藏 2 项', 'zh-TW': '已隱藏 2 項', en: '2 Hidden' },
      'settings.convActions.archiveTitle': { 'zh-CN': '显示归档按钮', 'zh-TW': '顯示封存按鈕', en: 'Show Archive Button' },
      'settings.convActions.archiveSub': { 'zh-CN': '关闭后隐藏侧边栏会话行外露的归档图标，避免点击或悬停时误触归档', 'zh-TW': '關閉後隱藏側邊欄工作階段列外露的封存圖示，避免點擊或懸停時誤觸封存', en: 'Hide the inline Archive icon on sidebar conversation rows to avoid accidental archiving' },
      'settings.convActions.pinTitle': { 'zh-CN': '显示置顶按钮', 'zh-TW': '顯示置頂按鈕', en: 'Show Pin Button' },
      'settings.convActions.pinSub': { 'zh-CN': '关闭后隐藏侧边栏会话行外露的置顶图标，界面更清爽', 'zh-TW': '關閉後隱藏側邊欄工作階段列外露的置頂圖示，介面更清爽', en: 'Hide the inline Pin icon on sidebar conversation rows for a cleaner sidebar' },
      'settings.quotaShare.title': { 'zh-CN': '🚗 拼车本机占比', 'zh-TW': '🚗 拼車本機佔比', en: '🚗 Shared-Account Local Share' },
      'settings.quotaShare.badgeOff': { 'zh-CN': '已关闭', 'zh-TW': '已關閉', en: 'Off' },
      'settings.quotaShare.badgeOn': { 'zh-CN': '已开启', 'zh-TW': '已開啟', en: 'On' },
      'settings.quotaShare.toggleTitle': { 'zh-CN': '显示本轮本机占比与预警', 'zh-TW': '顯示本輪本機佔比與預警', en: 'Show Local Cycle Share & Alerts' },
      'settings.quotaShare.toggleSub': { 'zh-CN': '默认关闭；多人拼车时开启，可在左下角额度卡片与 Token 面板查看本机占比、设置预警并一键复制', 'zh-TW': '預設關閉；多人拼車時開啟，可在左下角額度卡片與 Token 面板檢視本機佔比、設定預警並一鍵複製', en: 'Off by default. Enable when sharing an account to track this machine\'s cycle share, alerts, and quick copy.' },

      // 本轮重置周期本机占比与拼车预警
      'qc.title': { 'zh-CN': '📊 本轮本机占比', 'zh-TW': '📊 本輪本機佔比', en: '📊 Local Cycle Share' },
      'qc.btn.copy': { 'zh-CN': '复制', 'zh-TW': '複製', en: 'Copy' },
      'qc.btn.copied': { 'zh-CN': '✔ 已复制', 'zh-TW': '✔ 已複製', en: '✔ Copied' },
      'qc.btn.copyFail': { 'zh-CN': '复制失败', 'zh-TW': '複製失敗', en: 'Copy failed' },
      'qc.btn.config': { 'zh-CN': '预警/校准', 'zh-TW': '預警/校準', en: 'Alert / Calibrate' },
      'qc.btn.resetAll': { 'zh-CN': '重新计时', 'zh-TW': '重新計時', en: 'Reset' },
      'qc.btn.resetConfirm': { 'zh-CN': '确认重置?', 'zh-TW': '確認重置?', en: 'Confirm?' },
      'qc.btn.calibrate': { 'zh-CN': '一键校准', 'zh-TW': '一鍵校準', en: 'Calibrate' },
      'qc.btn.calibrateTip': { 'zh-CN': '本轮若由你独立使用，点击按当前降幅 ({drop}%) 锁定精准比例', 'zh-TW': '本輪若由你獨立使用，點擊依目前降幅 ({drop}%) 鎖定精準比例', en: 'Lock ratio using the observed {drop}% drop (for solo usage)' },
      'qc.btn.clearCal': { 'zh-CN': '自动', 'zh-TW': '自動', en: 'Auto' },
      'qc.btn.clearCalTip': { 'zh-CN': '切回自动观测模式', 'zh-TW': '切回自動觀測模式', en: 'Switch back to automatic tracking' },
      'qc.btn.resetGroupTip': { 'zh-CN': '重新开始该配额池本轮计时', 'zh-TW': '重新開始該配額池本輪計時', en: 'Restart local cycle counter for this pool' },
      'qc.accountTotal': { 'zh-CN': '账号总 {pct}%', 'zh-TW': '帳號總 {pct}%', en: 'Total {pct}%' },
      'qc.accountUnknown': { 'zh-CN': '账号总 --', 'zh-TW': '帳號總 --', en: 'Total --' },
      'qc.localMain': { 'zh-CN': '本机约 {pct}', 'zh-TW': '本機約 {pct}', en: 'Local ~{pct}' },
      'qc.warnTag': { 'zh-CN': '⚠ 超 {warn}% 预警', 'zh-TW': '⚠ 超 {warn}% 預警', en: '⚠ Over {warn}%' },
      'qc.nearTag': { 'zh-CN': '接近 {warn}% 预警', 'zh-TW': '接近 {warn}% 預警', en: 'Near {warn}%' },
      'qc.warnLine': { 'zh-CN': '预警 {warn}%', 'zh-TW': '預警 {warn}%', en: 'Alert {warn}%' },
      'qc.source.observed': { 'zh-CN': '自动观测', 'zh-TW': '自動觀測', en: 'Auto' },
      'qc.source.calibrated': { 'zh-CN': '已校准', 'zh-TW': '已校準', en: 'Calibrated' },
      'qc.reason.initial': { 'zh-CN': '首次监测', 'zh-TW': '首次監測', en: 'Initial' },
      'qc.reason.natural_reset': { 'zh-CN': '自然重置', 'zh-TW': '自然重置', en: 'Scheduled reset' },
      'qc.reason.reset_time_shifted': { 'zh-CN': '重置变更', 'zh-TW': '重置變更', en: 'Reset shifted' },
      'qc.reason.fraction_rebounded': { 'zh-CN': '官方突发重置', 'zh-TW': '官方突發重置', en: 'Unexpected reset' },
      'qc.reason.manual_reset': { 'zh-CN': '手动重置', 'zh-TW': '手動重置', en: 'Manual reset' },
      'qc.empty': { 'zh-CN': '暂未读取到主额度周期。', 'zh-TW': '暫未讀取到主額度週期。', en: 'Primary quota cycle not ready yet.' },
      'qc.sshUnsupported': { 'zh-CN': 'SSH 远端窗口不统计本机占比。', 'zh-TW': 'SSH 遠端視窗不統計本機佔比。', en: 'Local cycle share is unavailable in SSH windows.' },
      'qc.cfg.groupsTitle': { 'zh-CN': '预警线与占比修正（选填，留空自动观测）', 'zh-TW': '預警線與佔比修正（選填，留空自動觀測）', en: 'Alert Limit & Ratio Correction (Optional)' },
      'qc.cfg.warnPlaceholder': { 'zh-CN': '预警线 %', 'zh-TW': '預警線 %', en: 'Alert %' },
      'qc.cfg.actualPlaceholder': { 'zh-CN': '修正当前约 %', 'zh-TW': '修正目前約 %', en: 'Fix current %' },
      'qc.cfg.advancedWeights': { 'zh-CN': '高级权重设置（默认 1 : 4 : 0.1）', 'zh-TW': '進階權重設定（預設 1 : 4 : 0.1）', en: 'Advanced weights (default 1 : 4 : 0.1)' },
      'qc.cfg.wInput': { 'zh-CN': '输入', 'zh-TW': '輸入', en: 'In' },
      'qc.cfg.wOutput': { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Out' },
      'qc.cfg.wCache': { 'zh-CN': '缓存读', 'zh-TW': '快取讀', en: 'Cache' },
      'qc.cfg.resetDefault': { 'zh-CN': '恢复默认', 'zh-TW': '恢復預設', en: 'Reset' },
      'qc.cfg.save': { 'zh-CN': '保存', 'zh-TW': '儲存', en: 'Save' },
      'qc.cfg.saved': { 'zh-CN': '✔ 已保存', 'zh-TW': '✔ 已儲存', en: '✔ Saved' },
      'qc.cfg.calibrated': { 'zh-CN': '✔ 已校准本机占比比例', 'zh-TW': '✔ 已校準本機佔比比例', en: '✔ Calibrated local ratio' },
      'qc.cfg.cleared': { 'zh-CN': '✔ 已切回自动观测', 'zh-TW': '✔ 已切回自動觀測', en: '✔ Switched to automatic tracking' },
      'qc.cfg.resetDone': { 'zh-CN': '✔ 已重新开始本轮计时', 'zh-TW': '✔ 已重新開始本輪計時', en: '✔ Cycle restarted' },
      'qc.card.label': { 'zh-CN': '本机', 'zh-TW': '本機', en: 'Local' },
      'qc.card.labelOver': { 'zh-CN': '⚠ 本机', 'zh-TW': '⚠ 本機', en: '⚠ Local' },
      'qc.card.pctText': { 'zh-CN': '约 {pct}', 'zh-TW': '約 {pct}', en: '~{pct}' },
      'qc.card.tip': { 'zh-CN': '本轮本机约用 {local} / 账号总 {total}（{source}，起自 {start}）· 点击复制或设置预警', 'zh-TW': '本輪本機約用 {local} / 帳號總 {total}（{source}，起自 {start}）· 點擊複製或設定預警', en: 'Local ~{local} / Account {total} ({source}, since {start}) · Click to copy or configure alert' },

      // 文件路径右键定位与打开方式菜单
      'fileMenu.revealInFinder': { 'zh-CN': '在 Finder 中显示', 'zh-TW': '在 Finder 中顯示', en: 'Reveal in Finder' },
      'fileMenu.openWith': { 'zh-CN': '打开方式', 'zh-TW': '打開方式', en: 'Open With' },
      'fileMenu.defaultApp': { 'zh-CN': '系统默认应用', 'zh-TW': '系統預設應用程式', en: 'Default App' },
      'fileMenu.finder': { 'zh-CN': 'Finder', 'zh-TW': 'Finder', en: 'Finder' },
      'fileMenu.copyPath': { 'zh-CN': '复制路径', 'zh-TW': '複製路徑', en: 'Copy Path' },
      'fileMenu.copyFile': { 'zh-CN': '复制文件', 'zh-TW': '複製檔案', en: 'Copy File' },
      'fileMenu.detectingApps': { 'zh-CN': '正在探测本机应用…', 'zh-TW': '正在偵測本機應用程式…', en: 'Detecting installed apps…' },
      'fileMenu.noApps': { 'zh-CN': '未检测到可用应用', 'zh-TW': '未偵測到可用應用程式', en: 'No compatible apps found' },
      'fileMenu.openInTerminalTip': { 'zh-CN': '在终端打开所在目录', 'zh-TW': '在終端機開啟所在目錄', en: 'Open containing folder in terminal' },
      'fileMenu.copiedPath': { 'zh-CN': '已复制路径', 'zh-TW': '已複製路徑', en: 'Path copied' },
      'fileMenu.copyPathFailed': { 'zh-CN': '复制路径失败', 'zh-TW': '複製路徑失敗', en: 'Failed to copy path' },
      'fileMenu.copiedFile': { 'zh-CN': '已复制文件到剪贴板', 'zh-TW': '已複製檔案至剪貼簿', en: 'File copied to clipboard' },
      'fileMenu.copyFileFailed': { 'zh-CN': '复制文件失败', 'zh-TW': '複製檔案失敗', en: 'Failed to copy file' },
      'fileMenu.parentOpened': { 'zh-CN': '原文件已移除，已打开所在目录', 'zh-TW': '原檔案已移除，已開啟所在目錄', en: 'File removed; opened parent folder' },
      'fileMenu.revealFailed': { 'zh-CN': '在 Finder 中显示失败', 'zh-TW': '在 Finder 中顯示失敗', en: 'Failed to reveal in Finder' },
      'fileMenu.openFailed': { 'zh-CN': '打开文件失败', 'zh-TW': '開啟檔案失敗', en: 'Failed to open file' }
  };

  function t(key, vars = null) {
    const entry = PANEL_I18N[key];
    let text = entry
      ? (entry[currentPanelLanguage] ?? entry['zh-CN'] ?? key)
      : key;
    if (vars && typeof vars === 'object') {
      text = text.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
    }
    return text;
  }

  function applyStaticPanelTranslations(rootNode = shadow) {
    if (!rootNode || typeof rootNode.querySelectorAll !== 'function') return;
    for (const node of rootNode.querySelectorAll('[data-i18n]')) {
      const key = node.getAttribute('data-i18n');
      if (key) node.textContent = t(key);
    }
    for (const node of rootNode.querySelectorAll('[data-i18n-html]')) {
      const key = node.getAttribute('data-i18n-html');
      if (key) node.innerHTML = t(key);
    }
    for (const node of rootNode.querySelectorAll('[data-i18n-title]')) {
      const key = node.getAttribute('data-i18n-title');
      if (key) node.setAttribute('title', t(key));
    }
    for (const node of rootNode.querySelectorAll('[data-i18n-aria]')) {
      const key = node.getAttribute('data-i18n-aria');
      if (key) node.setAttribute('aria-label', t(key));
    }
    for (const node of rootNode.querySelectorAll('[data-i18n-aria-label]')) {
      const key = node.getAttribute('data-i18n-aria-label');
      if (key) node.setAttribute('aria-label', t(key));
    }
    for (const node of rootNode.querySelectorAll('[data-i18n-color-label]')) {
      const key = node.getAttribute('data-i18n-color-label');
      if (key) node.setAttribute('data-color-label', t(key));
    }
    for (const node of rootNode.querySelectorAll('[data-i18n-placeholder]')) {
      const key = node.getAttribute('data-i18n-placeholder');
      if (key) node.setAttribute('placeholder', t(key));
    }
  }

  const BACKEND_EXACT_TRANSLATIONS = {
    '未知错误': { 'zh-TW': '未知錯誤', en: 'Unknown error' },
    '无效的设置参数': { 'zh-TW': '無效的設定參數', en: 'Invalid settings payload' },
    '宿主暂不支持重启': { 'zh-TW': '宿主暫不支援重新啟動', en: 'Host restart is not supported' },
    '未检测到语言服务二进制文件': { 'zh-TW': '未偵測到語言服務二進位檔案', en: 'Language server binary not found' },
    '未检测到可用的语言服务目标文件': { 'zh-TW': '未偵測到可用的語言服務目標檔案', en: 'No language server binary target found' },
    '原版备份不存在': { 'zh-TW': '原版備份不存在', en: 'Original backup not found' },
    '当前已是原版，无需恢复': { 'zh-TW': '目前已經是原版，無需恢復', en: 'Already using the original binary' },
    '写入失败': { 'zh-TW': '寫入失敗', en: 'Write failed' },
    '未连接到宿主设置桥接': { 'zh-TW': '未連線到宿主設定橋接', en: 'Host settings bridge is not connected' },
    '尚未检测到可选模型，请先开启对话或等待列表读取。': { 'zh-TW': '尚未偵測到可選模型，請先開啟對話或等待清單讀取。', en: 'No models detected yet. Start a chat or wait for the list to load.' },
    '未找到可用的上下文写入模式或目标特征不完整': { 'zh-TW': '未找到可用的上下文寫入模式或目標特徵不完整', en: 'Context patch target signature is incomplete' },
    '当前架构暂不支持上下文补丁': { 'zh-TW': '目前架構暫不支援上下文修補', en: 'Context patching is unsupported on this architecture' },
    '后台尚未就绪': { 'zh-TW': '背景服務尚未就緒', en: 'Backend is not ready yet' },
    '读取超时': { 'zh-TW': '讀取逾時', en: 'Request timed out' }
  };

  function localizeUnknownLabel(val) {
    if (val === null || val === undefined || val === '') return t('speed.unknown');
    const s = String(val).trim();
    if (s === '未知' || s === 'Unknown' || s.includes('未在当前会话中获取')) return t('speed.unknown');
    return s;
  }

  function translateBackendText(text) {
    if (text === null || text === undefined) return '';
    const str = String(text);
    if (currentPanelLanguage === 'zh-CN') return str;
    const hit = BACKEND_EXACT_TRANSLATIONS[str.trim()];
    if (hit && hit[currentPanelLanguage]) return hit[currentPanelLanguage];
    return str;
  }

  function formatVendorLabel(vendor) {
    if (!vendor) return currentPanelLanguage === 'en' ? 'Other' : '其他';
    if (vendor === '其他') return currentPanelLanguage === 'en' ? 'Other' : '其他';
    return vendor;
  }

  const fmt = v => v == null ? '—' : Math.round(v).toLocaleString('en-US');
  const short = v => {
    if (v == null) return '—';
    if (v >= 1e9) return `${parseFloat((v / 1e9).toFixed(2))}B`;
    if (v >= 1e6) return `${parseFloat((v / 1e6).toFixed(2))}M`;
    if (v >= 1000) return `${parseFloat((v / 1000).toFixed(1))}K`;
    return fmt(v);
  };
  // 悬停信息气泡专用紧凑计数格式（如 37k、475k、1.05M）
  const fmtBubbleToken = v => {
    if (v == null) return t('common.unknown');
    if (v >= 1e9) return `${parseFloat((v / 1e9).toFixed(2))}B`;
    if (v >= 1e6) return `${parseFloat((v / 1e6).toFixed(2))}M`;
    if (v >= 1000) {
      const k = v / 1000;
      return k >= 10 ? `${Math.round(k)}k` : `${parseFloat(k.toFixed(1))}k`;
    }
    return String(Math.round(v));
  };
  const HISTORY_IDLE_SYNC_INTERVAL_MS = 120000;
  const HISTORY_RESUME_STALE_MS = 60000;
  const HISTORY_PANEL_FORCE_STALE_MS = 15000;
  const REQUEST_POLL_VISIBLE_MS = 3000;
  const REQUEST_POLL_HIDDEN_MS = 30000;
  const state = {
    route: null, count: 0, latest: null, requestAt: 0, requestError: '',
    requestBusy: false, requestNext: 0, generation: 0, controllers: new Set(),
    modelQuotaConfigs: [], modelQuotaGroups: [], quotaSynced: false,
    disposed: false, layoutMode: 'wide', tooltipOpen: false,
    reportedFinalCallIds: new Set(), reportedFinalCallOutputs: new Map()
  };
  const route = () => location.pathname.match(/^\/c\/([a-f\d-]{36})(?:\/|$)/i)?.[1] || null;
  let activeHeatView = 'daily';
  let heatViewDirty = true;
  let heatPageOffset = 0;
  let heatMonthOffset = 0;
  let heatYearOffset = 0;
  function isTokensPanelVisible() {
    const p = el('panel-tokens');
    return Boolean(p && !p.hidden);
  }

  // =========================================================================
  // 模块 1: 0 级主题跟随、面板与菜单统一背景色、热力图 5 档色阶与自定义颜色选取器
  // =========================================================================
  const COLOR_SLOTS = {
    panelBg: '--ag-custom-panel-bg',
    ringUsed: '--ag-custom-ring-used',
    ringTrack: '--ag-custom-ring-track',
    contextText: '--ag-custom-context-text',
    speedText: '--ag-custom-speed',
    cacheText: '--ag-custom-cache',
    tokenTotal: '--ag-custom-token-total',
    tokenAccent: '--ag-custom-token-accent',
    heatLow: '--ag-custom-heat-low',
    heatHigh: '--ag-custom-heat-high',
    heatLvl0: '--ag-custom-heat-lvl-0',
    heatLvl1: '--ag-custom-heat-lvl-1',
    heatLvl2: '--ag-custom-heat-lvl-2',
    heatLvl3: '--ag-custom-heat-lvl-3',
    heatLvl4: '--ag-custom-heat-lvl-4'
  };
  const COLOR_STORAGE_KEY = 'ag_custom_colors_v1';
  const HEAT_PRESET_STORAGE_KEY = 'ag_heat_preset_v1';
  const customColors = {
    panelBg: '',
    ringUsed: '',
    ringTrack: '',
    contextText: '',
    speedText: '',
    cacheText: '',
    tokenTotal: '',
    tokenAccent: '',
    heatLow: '',
    heatHigh: '',
    heatLvl0: '',
    heatLvl1: '',
    heatLvl2: '',
    heatLvl3: '',
    heatLvl4: ''
  };
  let heatPreset = 'purple';

  const HEAT_PRESETS = {
    purple: {
      dark: ['#27272a', '#3f1e6b', '#652ab7', '#9053f8', '#c084fc'],
      light: ['#e4e4e7', '#e9d5ff', '#c084fc', '#9333ea', '#6b21a8']
    },
    yellow: {
      dark: ['#27272a', '#713f12', '#a16207', '#eab308', '#fde047'],
      light: ['#e4e4e7', '#fef08a', '#facc15', '#ca8a04', '#854d0e']
    },
    green: {
      dark: ['#27272a', '#14532d', '#15803d', '#22c55e', '#86efac'],
      light: ['#e4e4e7', '#bbf7d0', '#4ade80', '#16a34a', '#14532d']
    },
    blue: {
      dark: ['#27272a', '#1e3a8a', '#1d4ed8', '#3b82f6', '#93c5fd'],
      light: ['#e4e4e7', '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a']
    },
    red: {
      dark: ['#27272a', '#7f1d1d', '#b91c1c', '#ef4444', '#fca5a5'],
      light: ['#e4e4e7', '#fecaca', '#f87171', '#dc2626', '#7f1d1d']
    }
  };

  try {
    const rawColors = typeof localStorage !== 'undefined' && localStorage.getItem(COLOR_STORAGE_KEY);
    if (rawColors) {
      const parsed = JSON.parse(rawColors);
      for (const k of Object.keys(COLOR_SLOTS)) {
        if (typeof parsed?.[k] === 'string') customColors[k] = parsed[k];
      }
      if (typeof parsed?.heatPreset === 'string' && HEAT_PRESETS[parsed.heatPreset]) {
        heatPreset = parsed.heatPreset;
      }
    }
    const savedPreset = typeof localStorage !== 'undefined' && localStorage.getItem(HEAT_PRESET_STORAGE_KEY);
    if (savedPreset && HEAT_PRESETS[savedPreset]) heatPreset = savedPreset;
  } catch {}

  function saveCustomColors() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(COLOR_STORAGE_KEY, JSON.stringify({ ...customColors, heatPreset }));
        localStorage.setItem(HEAT_PRESET_STORAGE_KEY, heatPreset);
      }
    } catch {}
  }

  // 色彩空间转换与格式化工具（HEX <-> RGB <-> HSV <-> HSL）
  function clampNum(n, min, max) {
    return Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));
  }

  function rgbToHex(r, g, b) {
    const to2 = v => clampNum(Math.round(v), 0, 255).toString(16).padStart(2, '0');
    return `#${to2(r)}${to2(g)}${to2(b)}`;
  }

  function hexToRgb(hexStr) {
    if (!hexStr || typeof hexStr !== 'string') return null;
    const clean = hexStr.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(clean)) return null;
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
    const num = parseInt(full, 16);
    if (Number.isNaN(num)) return null;
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function hslToRgb(h, s, l) {
    const hn = ((Number(h) % 360) + 360) % 360;
    const sn = clampNum(Number(s), 0, 100) / 100;
    const ln = clampNum(Number(l), 0, 100) / 100;
    const c = (1 - Math.abs(2 * ln - 1)) * sn;
    const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
    const m = ln - c / 2;
    let r1 = 0, g1 = 0, b1 = 0;
    if (hn < 60) { r1 = c; g1 = x; }
    else if (hn < 120) { r1 = x; g1 = c; }
    else if (hn < 180) { g1 = c; b1 = x; }
    else if (hn < 240) { g1 = x; b1 = c; }
    else if (hn < 300) { r1 = x; b1 = c; }
    else { r1 = c; b1 = x; }
    return {
      r: Math.round((r1 + m) * 255),
      g: Math.round((g1 + m) * 255),
      b: Math.round((b1 + m) * 255)
    };
  }

  function normalizeHex(input) {
    if (!input || typeof input !== 'string') return null;
    const s = input.trim();
    const direct = hexToRgb(s);
    if (direct) return rgbToHex(direct.r, direct.g, direct.b);
    const mRgb = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (mRgb) return rgbToHex(Number(mRgb[1]), Number(mRgb[2]), Number(mRgb[3]));
    const mHsl = s.match(/hsla?\(\s*([\d.]+)\s*,\s*([\d.]+)%?\s*,\s*([\d.]+)%?/i);
    if (mHsl) {
      const rgb = hslToRgb(Number(mHsl[1]), Number(mHsl[2]), Number(mHsl[3]));
      return rgbToHex(rgb.r, rgb.g, rgb.b);
    }
    return null;
  }

  function rgbToHsv(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
      else if (max === gn) h = ((bn - rn) / d + 2) * 60;
      else h = ((rn - gn) / d + 4) * 60;
    }
    const s = max === 0 ? 0 : (d / max) * 100;
    const v = max * 100;
    return { h: Math.round(h), s: Math.round(s), v: Math.round(v) };
  }

  function hsvToRgb(h, s, v) {
    const hn = ((Number(h) % 360) + 360) % 360;
    const sn = clampNum(Number(s), 0, 100) / 100;
    const vn = clampNum(Number(v), 0, 100) / 100;
    const c = vn * sn;
    const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
    const m = vn - c;
    let r1 = 0, g1 = 0, b1 = 0;
    if (hn < 60) { r1 = c; g1 = x; }
    else if (hn < 120) { r1 = x; g1 = c; }
    else if (hn < 180) { g1 = c; b1 = x; }
    else if (hn < 240) { g1 = x; b1 = c; }
    else if (hn < 300) { r1 = x; b1 = c; }
    else { r1 = c; b1 = x; }
    return {
      r: Math.round((r1 + m) * 255),
      g: Math.round((g1 + m) * 255),
      b: Math.round((b1 + m) * 255)
    };
  }

  function rgbToHsl(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    const d = max - min;
    let h = 0, s = 0;
    if (d !== 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
      else if (max === gn) h = ((bn - rn) / d + 2) * 60;
      else h = ((rn - gn) / d + 4) * 60;
    }
    return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  function interpolateHex(hexA, hexB, t) {
    const a = hexToRgb(hexA) || { r: 39, g: 39, b: 42 };
    const b = hexToRgb(hexB) || { r: 192, g: 132, b: 252 };
    const ratio = clampNum(t, 0, 1);
    return rgbToHex(
      a.r + (b.r - a.r) * ratio,
      a.g + (b.g - a.g) * ratio,
      a.b + (b.b - a.b) * ratio
    );
  }

  let currentThemeMode = 'auto';
  try {
    currentThemeMode = (typeof localStorage !== 'undefined' && localStorage.getItem('ag_theme_mode')) || 'auto';
  } catch {}

  function parseRgbLuminance(colorStr) {
    if (!colorStr || typeof colorStr !== 'string') return null;
    const rgb = hexToRgb(normalizeHex(colorStr));
    if (rgb) return (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
    return null;
  }

  function getHostZeroLevelBg(isLight) {
    try {
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const rootEl = document.body || document.documentElement;
        if (rootEl) {
          const cs = window.getComputedStyle(rootEl);
          const raw = cs.getPropertyValue('--background')?.trim() || cs.backgroundColor?.trim();
          const norm = normalizeHex(raw);
          if (norm) return norm;
        }
      }
    } catch {}
    return isLight ? '#ffffff' : '#181818';
  }

  function getSystemTheme() {
    try {
      const body = document.body;
      const doc = document.documentElement;
      if (body?.classList?.contains('theme-light') || body?.classList?.contains('light') || doc?.classList?.contains('light') || body?.classList?.contains('vscode-light')) return 'light';
      if (body?.classList?.contains('theme-dark') || body?.classList?.contains('dark') || doc?.classList?.contains('dark') || body?.classList?.contains('vscode-dark')) return 'dark';
      if (doc?.style?.colorScheme === 'light') return 'light';
      if (doc?.style?.colorScheme === 'dark') return 'dark';
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function' && (body || doc)) {
        const cs = window.getComputedStyle(body || doc);
        const bgVar = cs.getPropertyValue('--background') || cs.backgroundColor;
        const lum = parseRgbLuminance(bgVar);
        if (lum != null) return lum > 0.55 ? 'light' : 'dark';
      }
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        if (window.matchMedia('(prefers-color-scheme: light)').matches) return 'light';
      }
    } catch {}
    return 'dark';
  }

  function resolveTheme() {
    if (currentThemeMode === 'light') return 'light';
    if (currentThemeMode === 'dark') return 'dark';
    return getSystemTheme();
  }

  function getPresetHeatmapScale() {
    const isLight = resolveTheme() === 'light';
    const presetObj = HEAT_PRESETS[heatPreset] || HEAT_PRESETS.purple;
    return (isLight ? presetObj.light : presetObj.dark).slice();
  }

  function getBaseHeatmapScale() {
    const base = getPresetHeatmapScale();
    const lowCustom = normalizeHex(customColors.heatLow);
    const highCustom = normalizeHex(customColors.heatHigh);
    if (lowCustom || highCustom) {
      const c0 = lowCustom || base[0];
      const c4 = highCustom || base[4];
      return [
        c0,
        interpolateHex(c0, c4, 0.25),
        interpolateHex(c0, c4, 0.5),
        interpolateHex(c0, c4, 0.75),
        c4
      ];
    }
    return base;
  }

  function getEffectiveHeatmapScale() {
    const scale = getBaseHeatmapScale();
    for (let i = 0; i < 5; i++) {
      const lvlCustom = normalizeHex(customColors[`heatLvl${i}`]);
      if (lvlCustom) scale[i] = lvlCustom;
    }
    return scale;
  }

  function getDefaultSlotColor(slotKey) {
    const isLight = resolveTheme() === 'light';
    const presetScale = getPresetHeatmapScale();
    const baseScale = getBaseHeatmapScale();
    switch (slotKey) {
      case 'panelBg': return getHostZeroLevelBg(isLight);
      case 'ringUsed': return isLight ? '#18181b' : '#e6e6eb';
      case 'ringTrack': return isLight ? '#b8b8c2' : '#52525b';
      case 'contextText': return isLight ? '#18181b' : '#ececef';
      case 'speedText': return isLight ? '#0284c7' : '#38bdf8';
      case 'cacheText': return isLight ? '#059669' : '#34d399';
      case 'tokenTotal': return isLight ? '#7c3aed' : '#c084fc';
      case 'tokenAccent': return isLight ? '#7c3aed' : '#a78bfa';
      case 'heatLow': return presetScale[0];
      case 'heatHigh': return presetScale[4];
      case 'heatLvl0': return baseScale[0];
      case 'heatLvl1': return baseScale[1];
      case 'heatLvl2': return baseScale[2];
      case 'heatLvl3': return baseScale[3];
      case 'heatLvl4': return baseScale[4];
      default: return '#7748cf';
    }
  }

  function getEffectiveSlotColor(slotKey) {
    return normalizeHex(customColors[slotKey]) || getDefaultSlotColor(slotKey);
  }

  function applyHeatmapPalette() {
    const scale = getEffectiveHeatmapScale();
    for (let i = 0; i < 5; i++) {
      host.style.setProperty(`--ag-heat-lvl-${i}`, scale[i]);
      const legEl = el(`heat-leg-${i}`);
      if (legEl) {
        legEl.style.background = scale[i];
        legEl.style.setProperty('--swatch-color', scale[i]);
        legEl.setAttribute('data-custom', String(Boolean(customColors[`heatLvl${i}`])));
      }
    }
    const hasCustomHeat = Boolean(
      customColors.heatLow || customColors.heatHigh ||
      customColors.heatLvl0 || customColors.heatLvl1 || customColors.heatLvl2 || customColors.heatLvl3 || customColors.heatLvl4
    );
    try {
      const group = el('heat-preset-group');
      if (group?.querySelectorAll) {
        const btns = group.querySelectorAll('[data-heat-preset]');
        for (const btn of btns) {
          const pName = btn.getAttribute('data-heat-preset');
          btn.setAttribute('data-active', String(!hasCustomHeat && pName === heatPreset));
        }
      }
    } catch {}
  }

  function syncSwatchAndResetButtons() {
    for (const key of Object.keys(COLOR_SLOTS)) {
      const val = customColors[key];
      const eff = getEffectiveSlotColor(key);
      const inputEl = el(`color-${key}`);
      if (inputEl) inputEl.value = eff;
      const swatchEl = el(`swatch-${key}`);
      if (swatchEl) {
        swatchEl.style.setProperty('--swatch-color', eff);
        swatchEl.style.background = eff;
      }
      const resetBtn = el(`reset-${key}`);
      if (resetBtn) {
        resetBtn.setAttribute('data-mode', val ? 'custom' : 'auto');
        if (key.startsWith('heatLvl')) {
          resetBtn.textContent = val ? t('colors.btn.restore') : t('colors.btn.preset');
        } else if (key === 'heatLow' || key === 'heatHigh') {
          resetBtn.textContent = val ? t('colors.btn.restorePreset') : t('colors.btn.preset');
        } else {
          resetBtn.textContent = val ? t('colors.btn.restoreDefault') : t('cp.followTheme');
        }
      }
    }
    const resetHeatLvlsBtn = el('reset-heat-lvls');
    if (resetHeatLvlsBtn) {
      const anyHeatLvl = Boolean(
        customColors.heatLvl0 || customColors.heatLvl1 || customColors.heatLvl2 || customColors.heatLvl3 || customColors.heatLvl4 ||
        customColors.heatLow || customColors.heatHigh
      );
      resetHeatLvlsBtn.setAttribute('data-mode', anyHeatLvl ? 'custom' : 'auto');
    }
    // 面板 A 中的镜像色块按钮同步
    const mirrorMap = {
      'swatch-panelBg-tokens': 'panelBg',
      'swatch-tokenTotal-tokens': 'tokenTotal',
      'swatch-tokenAccent-tokens': 'tokenAccent'
    };
    for (const [id, slot] of Object.entries(mirrorMap)) {
      const sw = el(id);
      if (sw) {
        const eff = getEffectiveSlotColor(slot);
        sw.style.setProperty('--swatch-color', eff);
        sw.style.background = eff;
      }
    }
    const resetBgTokens = el('reset-panelBg-tokens');
    if (resetBgTokens) {
      const hasBg = Boolean(customColors.panelBg);
      resetBgTokens.setAttribute('data-mode', hasBg ? 'custom' : 'auto');
      resetBgTokens.textContent = hasBg ? t('colors.btn.restoreDefault') : t('cp.followTheme');
    }
  }

  function applyCustomColors() {
    for (const [key, cssVar] of Object.entries(COLOR_SLOTS)) {
      const val = customColors[key];
      if (val) {
        host.style.setProperty(cssVar, val);
      } else if (host.style.removeProperty) {
        host.style.removeProperty(cssVar);
      } else {
        host.style.setProperty(cssVar, '');
      }
    }
    if (customColors.panelBg) {
      const lum = parseRgbLuminance(customColors.panelBg);
      if (lum != null) {
        host.setAttribute('data-panel-tone', lum > 0.55 ? 'light' : 'dark');
      }
    } else {
      host.removeAttribute('data-panel-tone');
    }
    if (typeof syncModelQuotaTheme === 'function') syncModelQuotaTheme();
    applyHeatmapPalette();
    syncSwatchAndResetButtons();
    if (isTokensPanelVisible()) {
      if (activeHeatView === 'weekly') renderHeatmapWeekly();
      else if (activeHeatView === 'cum') renderHeatmapCum();
    } else if (activeHeatView === 'weekly' || activeHeatView === 'cum') {
      heatViewDirty = true;
    }
  }

  function setCustomColor(key, value) {
    if (!Object.prototype.hasOwnProperty.call(COLOR_SLOTS, key)) return;
    const raw = value ? String(value).trim() : '';
    const norm = raw ? (normalizeHex(raw) || raw) : '';
    customColors[key] = norm;
    if (key === 'heatLow' && norm) customColors.heatLvl0 = '';
    if (key === 'heatHigh' && norm) customColors.heatLvl4 = '';
    saveCustomColors();
    applyCustomColors();
  }

  function setHeatPreset(presetName) {
    if (!HEAT_PRESETS[presetName]) return;
    heatPreset = presetName;
    customColors.heatLow = '';
    customColors.heatHigh = '';
    for (let i = 0; i < 5; i++) {
      customColors[`heatLvl${i}`] = '';
    }
    saveCustomColors();
    applyCustomColors();
  }

  function resetHeatmapLevels() {
    customColors.heatLow = '';
    customColors.heatHigh = '';
    for (let i = 0; i < 5; i++) {
      customColors[`heatLvl${i}`] = '';
    }
    saveCustomColors();
    applyCustomColors();
  }

  function resetCustomColors() {
    for (const key of Object.keys(COLOR_SLOTS)) customColors[key] = '';
    heatPreset = 'purple';
    saveCustomColors();
    applyCustomColors();
  }

  function applyTheme() {
    const activeTheme = resolveTheme();
    host.setAttribute('data-theme', activeTheme);
    const hostBg = getHostZeroLevelBg(activeTheme === 'light');
    host.style.setProperty('--ag-host-bg', hostBg);
    if (typeof syncModelQuotaTheme === 'function') syncModelQuotaTheme();
    const btns = [el('theme-toggle'), el('theme-toggle-tokens')].filter(Boolean);
    btns.forEach(btn => {
      if (currentThemeMode === 'auto') {
        btn.textContent = activeTheme === 'light' ? '🌗' : '🌓';
        btn.title = t('theme.autoTitle', { mode: activeTheme === 'light' ? t('theme.light') : t('theme.dark') });
      } else if (currentThemeMode === 'light') {
        btn.textContent = '☀️';
        btn.title = t('theme.lightTitle');
      } else {
        btn.textContent = '🌙';
        btn.title = t('theme.darkTitle');
      }
    });
    applyHeatmapPalette();
    syncSwatchAndResetButtons();
    if (isTokensPanelVisible()) {
      if (activeHeatView === 'weekly') renderHeatmapWeekly();
      else if (activeHeatView === 'cum') renderHeatmapCum();
    } else if (activeHeatView === 'weekly' || activeHeatView === 'cum') {
      heatViewDirty = true;
    }
    syncNativeOverlayTheme();
  }

  let lastSyncedOverlayKey = '';
  function syncNativeOverlayTheme() {
    try {
      if (typeof window === 'undefined') return;
      const isLight = resolveTheme() === 'light';
      const rootEl = document.body || document.documentElement;
      const cs = (rootEl && typeof window.getComputedStyle === 'function') ? window.getComputedStyle(rootEl) : null;
      const bg = cs?.getPropertyValue?.('--background')?.trim() || (isLight ? '#FAFAFA' : '#131313');
      const fg = cs?.getPropertyValue?.('--foreground')?.trim() || (isLight ? '#383A42' : '#FAFAFA');
      const overlayKey = `${bg}|${fg}|40`;
      if (overlayKey === lastSyncedOverlayKey) return;
      lastSyncedOverlayKey = overlayKey;
      if (typeof window.contextMeterAPI?.syncOverlay === 'function') {
        void window.contextMeterAPI.syncOverlay({ color: bg, symbolColor: fg, height: 40, heightCssPx: 40 });
      } else if (typeof window.electronNative?.setTitleBarOverlay === 'function') {
        void window.electronNative.setTitleBarOverlay({ color: bg, symbolColor: fg });
      }
    } catch {}
  }

  function cycleTheme() {
    if (currentThemeMode === 'auto') currentThemeMode = 'light';
    else if (currentThemeMode === 'light') currentThemeMode = 'dark';
    else currentThemeMode = 'auto';
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('ag_theme_mode', currentThemeMode);
    } catch {}
    applyTheme();
  }

  let themeObserver = null;
  try {
    if (typeof MutationObserver !== 'undefined' && document.body) {
      themeObserver = new MutationObserver(() => {
        if (currentThemeMode === 'auto') applyTheme();
      });
      themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
      if (document.documentElement) {
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
      }
    }
  } catch {}

  applyTheme();
  applyCustomColors();

  // =========================================================================
  // 自定义「颜色选取器」面板交互逻辑（吸管 + 预设圆点 + SV主色区 + 色相条 + HEX/RGB/HSL）
  // =========================================================================
  let activePickerSlot = null;
  let activePickerAnchor = null;
  let cpHsv = { h: 265, s: 77, v: 72 };

  function syncPickerUiFromHsv(skipInputId = '', exactRgb = null) {
    const rgb = exactRgb || hsvToRgb(cpHsv.h, cpHsv.s, cpHsv.v);
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);

    const svArea = el('cp-sv-area');
    const svThumb = el('cp-sv-thumb');
    const hueThumb = el('cp-hue-thumb');
    const sidePreview = el('cp-side-preview');
    if (svArea) svArea.style.backgroundColor = `hsl(${cpHsv.h}, 100%, 50%)`;
    if (svThumb) {
      svThumb.style.left = `${cpHsv.s}%`;
      svThumb.style.top = `${100 - cpHsv.v}%`;
    }
    if (hueThumb) {
      hueThumb.style.left = `${(cpHsv.h / 360) * 100}%`;
    }
    if (sidePreview) {
      sidePreview.style.background = hex;
    }

    const inHex = el('cp-input-hex');
    const inRgb = el('cp-input-rgb');
    const inHsl = el('cp-input-hsl');
    if (inHex && skipInputId !== 'cp-input-hex') inHex.value = hex;
    if (inRgb && skipInputId !== 'cp-input-rgb') inRgb.value = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
    if (inHsl && skipInputId !== 'cp-input-hsl') inHsl.value = `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
    return hex;
  }

  function applyPickerHex(hexStr, skipInputId = '') {
    const norm = normalizeHex(hexStr);
    if (!norm) return false;
    const rgb = hexToRgb(norm);
    if (!rgb) return false;
    cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    const appliedHex = syncPickerUiFromHsv(skipInputId, rgb);
    if (activePickerSlot) {
      setCustomColor(activePickerSlot, appliedHex);
    }
    return true;
  }

  let pickerOpVersion = 0;

  function positionColorPickerPopover() {
    const pop = el('color-picker-popover');
    if (!pop || pop.hidden) return;
    try {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const popW = 304;
      const popH = pop.offsetHeight > 0 ? pop.offsetHeight : 340;
      let minLeft = 12;
      if (typeof document.querySelector === 'function') {
        const navEl = document.querySelector('div[role="navigation"]');
        if (navEl?.getBoundingClientRect) {
          const nr = navEl.getBoundingClientRect();
          if (nr.width > 0 && nr.left <= 8 && nr.right < vw - 320) {
            minLeft = Math.ceil(nr.right + 12);
          }
        }
      }
      let left = Math.round((vw - popW) / 2);
      let top = 90;
      if (activePickerAnchor?.getBoundingClientRect) {
        const ar = activePickerAnchor.getBoundingClientRect();
        if (ar.width > 0 || ar.height > 0) {
          left = Math.round(ar.right - popW);
          top = Math.round(ar.bottom + 6);
          if (top + popH > vh - 12 && ar.top > popH + 12) {
            top = Math.round(ar.top - popH - 6);
          }
        }
      }
      left = Math.max(minLeft, Math.min(vw - popW - 12, left));
      top = Math.max(42, Math.min(vh - popH - 12, top));
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    } catch {}
  }

  function openColorPicker(slotKey, anchorEl = null, labelText = '') {
    if (!Object.prototype.hasOwnProperty.call(COLOR_SLOTS, slotKey)) return;
    const pop = el('color-picker-popover');
    if (!pop) return;

    const op = ++pickerOpVersion;
    activePickerSlot = slotKey;
    activePickerAnchor = anchorEl;

    const lbl = el('cp-target-name');
    if (lbl) lbl.textContent = labelText ? `· ${labelText}` : `· ${slotKey}`;
    const cpResetBtn = el('cp-reset-slot');
    if (cpResetBtn) {
      cpResetBtn.textContent = slotKey.startsWith('heat') ? t('colors.resetLevel') : t('colors.followTheme');
    }
    const startHex = getEffectiveSlotColor(slotKey);
    const rgb = hexToRgb(startHex) || { r: 101, g: 42, b: 183 };
    cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    syncPickerUiFromHsv();

    pop.setAttribute?.('data-closing', 'false');
    pop.classList?.remove?.('is-closing');
    pop.classList?.add?.('is-opening');
    pop.hidden = false;
    showTopLayerPopover(pop);
    positionColorPickerPopover();

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (pickerOpVersion === op) {
          pop.classList?.remove?.('is-opening');
        }
      });
    } else {
      pop.classList?.remove?.('is-opening');
    }
  }

  function closeColorPicker(immediate = false) {
    const pop = el('color-picker-popover');
    const isMock = !pop?.classList || typeof pop.classList.add !== 'function' || typeof pop.animate !== 'function';
    const isClosing = pop?.classList ? pop.classList.contains('is-closing') : pop?.getAttribute('data-closing') === 'true';
    if (!pop || pop.hidden || isClosing) {
      activePickerSlot = null;
      activePickerAnchor = null;
      return;
    }
    const op = ++pickerOpVersion;
    activePickerSlot = null;
    activePickerAnchor = null;

    const isImmediate = typeof immediate === 'boolean' ? immediate : false;
    if (isImmediate || isMock || (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)) {
      pop.setAttribute?.('data-closing', 'false');
      pop.classList?.remove?.('is-opening', 'is-closing');
      pop.hidden = true;
      hideTopLayerPopover(pop);
      return;
    }

    pop.setAttribute?.('data-closing', 'true');
    pop.classList?.add?.('is-closing');
    setTimeout(() => {
      if (pickerOpVersion === op) {
        pop.setAttribute?.('data-closing', 'false');
        pop.classList?.remove?.('is-opening', 'is-closing');
        pop.hidden = true;
        hideTopLayerPopover(pop);
      }
    }, 130);
  }

  const getHeatLvlLabel = (idx) => t(`colors.lvl${idx}`);

  // 绑定所有颜色色块与恢复按钮事件
  for (const key of Object.keys(COLOR_SLOTS)) {
    const inputEl = el(`color-${key}`);
    const resetBtn = el(`reset-${key}`);
    const swatchBtn = el(`swatch-${key}`);
    inputEl?.addEventListener('input', e => setCustomColor(key, e.target?.value || ''));
    inputEl?.addEventListener('change', e => setCustomColor(key, e.target?.value || ''));
    resetBtn?.addEventListener('click', () => {
      setCustomColor(key, '');
      if (activePickerSlot === key) {
        const eff = getEffectiveSlotColor(key);
        const rgb = hexToRgb(eff) || { r: 101, g: 42, b: 183 };
        cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
        syncPickerUiFromHsv();
      }
    });
    swatchBtn?.addEventListener('click', e => {
      e?.stopPropagation?.();
      openColorPicker(key, swatchBtn, swatchBtn.getAttribute('data-color-label') || key);
    });
  }

  // 热力图右下角「少 ▢▢▢▢▢ 多」5 个小色块图例直接点击弹出颜色选取器单独调色
  for (let i = 0; i < 5; i++) {
    const legBtn = el(`heat-leg-${i}`);
    const slotKey = `heatLvl${i}`;
    legBtn?.addEventListener('click', e => {
      e?.stopPropagation?.();
      toggleTokenColorsDrawer(true);
      const swatchBtn = el(`swatch-${slotKey}`) || legBtn;
      openColorPicker(slotKey, swatchBtn, getHeatLvlLabel(i));
    });
  }
  el('reset-heat-lvls')?.addEventListener('click', () => {
    resetHeatmapLevels();
    if (activePickerSlot?.startsWith('heat')) {
      const eff = getEffectiveSlotColor(activePickerSlot);
      const rgb = hexToRgb(eff) || { r: 101, g: 42, b: 183 };
      cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      syncPickerUiFromHsv();
    }
  });

  // 面板 A 镜像色块与预设按钮事件
  ['swatch-panelBg-tokens', 'swatch-tokenTotal-tokens', 'swatch-tokenAccent-tokens'].forEach(id => {
    const btn = el(id);
    btn?.addEventListener('click', e => {
      e?.stopPropagation?.();
      const slot = btn.getAttribute('data-color-slot');
      if (slot) openColorPicker(slot, btn, btn.getAttribute('data-color-label') || slot);
    });
  });
  el('reset-panelBg-tokens')?.addEventListener('click', () => setCustomColor('panelBg', ''));
  el('reset-all-colors')?.addEventListener('click', () => { resetCustomColors(); closeColorPicker(); });
  el('reset-all-colors-tokens')?.addEventListener('click', () => { resetCustomColors(); closeColorPicker(); });

  try {
    const presetGroup = el('heat-preset-group');
    if (presetGroup?.querySelectorAll) {
      for (const btn of presetGroup.querySelectorAll('[data-heat-preset]')) {
        btn.addEventListener('click', () => {
          const p = btn.getAttribute('data-heat-preset');
          if (p) setHeatPreset(p);
        });
      }
    }
  } catch {}

  // 颜色选取器内部控件绑定（SV 拖拽、Hue 拖拽、预设圆点、吸管、HEX/RGB/HSL 输入与复制）
  el('cp-close')?.addEventListener('click', () => closeColorPicker(false));
  el('cp-reset-slot')?.addEventListener('click', () => {
    if (activePickerSlot) {
      setCustomColor(activePickerSlot, '');
      const eff = getEffectiveSlotColor(activePickerSlot);
      const rgb = hexToRgb(eff) || { r: 101, g: 42, b: 183 };
      cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      syncPickerUiFromHsv();
    }
  });

  try {
    const presetsWrap = el('cp-presets');
    if (presetsWrap?.querySelectorAll) {
      for (const dot of presetsWrap.querySelectorAll('[data-cp-hex]')) {
        dot.addEventListener('click', () => {
          const hex = dot.getAttribute('data-cp-hex');
          if (hex) applyPickerHex(hex);
        });
      }
    }
  } catch {}

  el('cp-eyedropper')?.addEventListener('click', async () => {
    const statusEl = el('cp-status-msg');
    try {
      if (typeof window !== 'undefined' && typeof window.EyeDropper === 'function') {
        const dropper = new window.EyeDropper();
        const res = await dropper.open();
        if (res?.sRGBHex) {
          applyPickerHex(res.sRGBHex);
          if (statusEl) statusEl.textContent = t('colors.eyedropperPicked', { hex: res.sRGBHex.toUpperCase() });
        }
      } else {
        el('cp-input-hex')?.focus?.();
        if (statusEl) statusEl.textContent = t('colors.eyedropperUnsupported');
      }
    } catch {}
  });

  el('cp-input-hex')?.addEventListener('input', e => {
    const raw = e.target?.value || '';
    const norm = normalizeHex(raw);
    if (norm) {
      applyPickerHex(norm, 'cp-input-hex');
      const statusEl = el('cp-status-msg');
      if (statusEl) statusEl.textContent = t('colors.appliedHex', { hex: norm.toUpperCase() });
    }
  });
  el('cp-input-hex')?.addEventListener('change', e => {
    const raw = e.target?.value || '';
    const norm = normalizeHex(raw);
    if (norm) applyPickerHex(norm);
  });

  el('cp-input-rgb')?.addEventListener('input', e => {
    const norm = normalizeHex(e.target?.value || '');
    if (norm) applyPickerHex(norm, 'cp-input-rgb');
  });
  el('cp-input-hsl')?.addEventListener('input', e => {
    const norm = normalizeHex(e.target?.value || '');
    if (norm) applyPickerHex(norm, 'cp-input-hsl');
  });

  function copyPickerText(inputId, label) {
    const input = el(inputId);
    const val = input?.value || '';
    if (!val) return;
    try {
      navigator?.clipboard?.writeText?.(val);
    } catch {}
    const statusEl = el('cp-status-msg');
    if (statusEl) statusEl.textContent = t('colors.copied', { label, val });
  }
  el('cp-copy-hex')?.addEventListener('click', () => copyPickerText('cp-input-hex', 'HEX'));
  el('cp-copy-rgb')?.addEventListener('click', () => copyPickerText('cp-input-rgb', 'RGB'));
  el('cp-copy-hsl')?.addEventListener('click', () => copyPickerText('cp-input-hsl', 'HSL'));

  const svAreaEl = el('cp-sv-area');
  const hueWrapEl = el('cp-hue-wrap');
  let draggingSv = false;
  let draggingHue = false;

  function updateSvFromPointer(e) {
    if (!svAreaEl?.getBoundingClientRect) return;
    const r = svAreaEl.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const s = clampNum(((e.clientX - r.left) / r.width) * 100, 0, 100);
    const v = clampNum(100 - ((e.clientY - r.top) / r.height) * 100, 0, 100);
    cpHsv.s = Math.round(s);
    cpHsv.v = Math.round(v);
    const hex = syncPickerUiFromHsv();
    if (activePickerSlot) setCustomColor(activePickerSlot, hex);
  }

  function updateHueFromPointer(e) {
    if (!hueWrapEl?.getBoundingClientRect) return;
    const r = hueWrapEl.getBoundingClientRect();
    if (!r.width) return;
    const h = clampNum(((e.clientX - r.left) / r.width) * 360, 0, 360);
    cpHsv.h = Math.round(h);
    const hex = syncPickerUiFromHsv();
    if (activePickerSlot) setCustomColor(activePickerSlot, hex);
  }

  svAreaEl?.addEventListener('mousedown', e => {
    draggingSv = true;
    updateSvFromPointer(e);
  });
  hueWrapEl?.addEventListener('mousedown', e => {
    draggingHue = true;
    updateHueFromPointer(e);
  });
  const onPointerMove = e => {
    if (draggingSv) updateSvFromPointer(e);
    else if (draggingHue) updateHueFromPointer(e);
  };
  const onPointerUp = () => {
    draggingSv = false;
    draggingHue = false;
  };
  try {
    window.addEventListener?.('mousemove', onPointerMove);
    window.addEventListener?.('mouseup', onPointerUp);
  } catch {}


  // =========================================================================
  // 模块 2: 宿主布局挂载、右上角原生窗口控制区预留、渐进式宽度收缩与悬浮层定位
  // =========================================================================
  let resizeObserver = null;
  let hostDomObserver = null;
  let observedTitlebar = null;
  let observedRightGroup = null;
  let observedRightNativeGroup = null;
  let layoutRaf = 0;

  function findHostTitlebar() {
    try {
      if (typeof document.querySelector !== 'function') return null;
      return document.querySelector('[class*="@container/titlebar"]');
    } catch {
      return null;
    }
  }

  function isTopRightToolbarCluster(el) {
    if (!el || typeof el.getAttribute !== 'function') return false;
    const cls = el.className || '';
    if (typeof cls !== 'string') return false;
    const classList = typeof el.classList?.contains === 'function'
      ? el.classList
      : { contains: c => cls.split(/\s+/).includes(c) };
    if (!classList.contains('absolute') || !classList.contains('right-0')) return false;

    const styleTop = el.style?.top || el.getAttribute('style') || '';
    const hasTopClass = classList.contains('top-0');
    const hasTopStyle = /(?:^|;)\s*top:\s*0(?:px)?(?:\s*;|$)/i.test(styleTop);
    const rectTop = el.getBoundingClientRect ? el.getBoundingClientRect().top : 0;
    if (el.getBoundingClientRect && rectTop >= 20) return false;
    const isAtTop = hasTopClass || hasTopStyle || (rectTop <= 10 && rectTop >= 0);
    if (!isAtTop) return false;

    // 排除明显非顶栏容器（右侧全高抽屉、全屏浮层或带有明确非零高度下沉定位的浮层）
    if (classList.contains('bottom-0') || classList.contains('h-screen') || classList.contains('h-full')) {
      return false;
    }

    // 排除右侧滚动条滑槽（特征：包含 top-0.5 / bottom-0.5 / w-3 等滚动条特征）
    if (classList.contains('w-3') || classList.contains('right-0.5')) {
      return false;
    }

    // 必须符合顶栏控制按钮容器特征：
    // a) 包含右侧栏切换按钮
    // b) 或包含 z-50 并具有 flex / items-center 水平布局
    const hasAuxToggle = Boolean(el.querySelector && el.querySelector('[data-testid="toggle-aux-sidebar"]'));
    const hasToolbarLayout = classList.contains('z-50') && (classList.contains('items-center') || classList.contains('flex'));

    return hasAuxToggle || hasToolbarLayout;
  }

  function findTopRightCluster() {
    try {
      if (typeof document.querySelector !== 'function') return null;
      // 1. 优先从右侧栏切换按钮向上寻找最近的顶栏容器
      const auxToggle = document.querySelector('[data-testid="toggle-aux-sidebar"]');
      if (auxToggle?.closest) {
        // 先尝试带 top-0 的经典结构（Antigravity 1.x）
        let cluster = auxToggle.closest('div.absolute.right-0.top-0');
        if (cluster && isTopRightToolbarCluster(cluster)) return cluster;
        // 兼容 Antigravity 2.x（top: 0px 写在内联 style，class 无 top-0）
        cluster = auxToggle.closest('div.absolute.right-0');
        if (cluster && isTopRightToolbarCluster(cluster)) return cluster;
      }

      // 2. 备用安全探测：当 auxToggle 尚未挂载或被动态卸载时，精确匹配顶栏容器
      // 严格检查顶部坐标与容器特征，绝不误伤滚动条、侧栏抽屉或模态弹窗
      const selectors = [
        'div.h-screen.w-screen > div.flex-1 > div.absolute.right-0.top-0.z-50',
        'div.h-screen.w-screen > div.flex-1 > div.absolute.right-0.z-50',
        'div.absolute.right-0.z-50'
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el && isTopRightToolbarCluster(el)) return el;
      }
      return null;
    } catch {
      return null;
    }
  }

  // 动态计算右上角原生窗口控制区（Minimize / Maximize / Close）独占宽度（CSS px）
  function computeWindowControlsWidth(topRight) {
    if (!topRight) return 0;
    try {
      const plat = (typeof navigator !== 'undefined' && navigator.platform) || '';
      if (/^Mac|iPhone|iPad/i.test(plat)) return 0;
      if (topRight?.getBoundingClientRect) {
        const tr = topRight.getBoundingClientRect();
        // 若顶部已单独渲染菜单栏（top >= 20），则 40px 工具栏不在窗口顶边，无需重复留白
        if (tr.height > 0 && tr.top >= 20) return 0;
      }
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 0;
      // 优先 1: 标准 WCO 接口 navigator.windowControlsOverlay
      const wco = typeof navigator !== 'undefined' ? navigator.windowControlsOverlay : null;
      if (wco?.visible && typeof wco.getTitlebarAreaRect === 'function') {
        const rect = wco.getTitlebarAreaRect();
        if (rect && rect.width > 0 && vw > 0 && rect.width < vw) {
          return Math.max(0, Math.ceil(vw - rect.right));
        }
      }
      // 优先 2: 根据 Electron titleBarOverlay 几何规格（Windows 3 颗原生控制按钮共 138 OS DIP）与实时缩放比动态换算
      let zoomFactor = 1;
      if (typeof window !== 'undefined') {
        const nativeZoom = window.electronNative?.getZoomLevel?.();
        if (typeof nativeZoom === 'number' && nativeZoom >= 0.25 && nativeZoom <= 5) {
          zoomFactor = nativeZoom;
        } else if (window.outerWidth > 0 && window.innerWidth > 0) {
          const ratio = window.outerWidth / window.innerWidth;
          if (ratio >= 0.25 && ratio <= 5) zoomFactor = ratio;
        }
      }
      const rawCssWidth = Math.ceil(138 / zoomFactor);
      let existingSpacerWidth = 0;
      if (topRight?.querySelectorAll) {
        const spacers = topRight.querySelectorAll('div[aria-hidden="true"]');
        for (const sp of spacers) {
          if (sp.id !== 'ag-wco-spacer' && sp.getBoundingClientRect) {
            existingSpacerWidth += Math.round(sp.getBoundingClientRect().width || parseFloat(sp.style?.width) || 0);
          }
        }
      }
      return Math.max(0, rawCssWidth - existingSpacerWidth);
    } catch {
      return 98;
    }
  }

  function syncWindowControlsOverlay() {
    if (state.disposed) return;
    try {
      const topRight = findTopRightCluster();
      const wcoWidth = computeWindowControlsWidth(topRight);
      const spacer = typeof document.getElementById === 'function' ? document.getElementById('ag-wco-spacer') : null;
      if (topRight && typeof document.createElement === 'function' && wcoWidth > 0) {
        let activeSpacer = spacer;
        if (!activeSpacer || activeSpacer.parentElement !== topRight) {
          activeSpacer?.remove?.();
          activeSpacer = document.createElement('div');
          activeSpacer.id = 'ag-wco-spacer';
          activeSpacer.setAttribute('aria-hidden', 'true');
          topRight.appendChild(activeSpacer);
        }
        const targetCss = `width:${wcoWidth}px;height:100%;flex-shrink:0;pointer-events:none;`;
        if (activeSpacer.style.cssText !== targetCss) {
          activeSpacer.style.cssText = targetCss;
        }
      } else {
        if (spacer) {
          spacer.remove();
        }
        if (topRight?.querySelectorAll) {
          const oldSpacers = topRight.querySelectorAll('#ag-wco-spacer');
          for (const s of oldSpacers) {
            s.remove?.();
          }
        }
      }

      if (typeof document.head !== 'undefined' && document.head && typeof document.createElement === 'function') {
        let styleEl = typeof document.getElementById === 'function' ? document.getElementById('ag-topbar-host-fix') : null;
        if (!styleEl) {
          styleEl = document.createElement('style');
          styleEl.id = 'ag-topbar-host-fix';
          document.head.appendChild(styleEl);
        }
        const cssText = [
          '[data-aux-pane-focus-scope="true"] > div[data-active-tab-id] {',
          '  padding-right: calc(var(--right-cluster-width, 140px) - 4px) !important;',
          '}',
          wcoWidth > 0 ? [
            '[class*="@container/titlebar"],',
            '[data-aux-pane-focus-scope="true"] > div[data-active-tab-id],',
            'div[role="navigation"][aria-label] > div.shrink-0:first-child {',
            '  -webkit-app-region: drag;',
            '}',
            '[class*="@container/titlebar"] button,',
            '[class*="@container/titlebar"] a,',
            '[class*="@container/titlebar"] input,',
            '[class*="@container/titlebar"] [role="button"],',
            '[data-testid="pane-titlebar-toolbar"] > *,',
            '[data-aux-pane-focus-scope="true"] > div[data-active-tab-id] button,',
            '[data-aux-pane-focus-scope="true"] > div[data-active-tab-id] [data-tab-id],',
            'div[role="navigation"][aria-label] > div.shrink-0:first-child button,',
            'div[role="navigation"][aria-label] > div.shrink-0:first-child a,',
            '#ag-context-meter {',
            '  -webkit-app-region: no-drag;',
            '}'
          ].join('\n') : ''
        ].join('\n');
        if (styleEl.textContent !== cssText) {
          styleEl.textContent = cssText;
        }
      }
      syncNativeOverlayTheme();
    } catch {}
  }

  function supportsTopLayerPopover(node) {
    return Boolean(
      node &&
      typeof node.showPopover === 'function' &&
      typeof node.hidePopover === 'function'
    );
  }

  function isTopLayerPopoverOpen(node) {
    if (!node) return false;
    try {
      if (typeof node.matches === 'function') {
        return node.matches(':popover-open');
      }
    } catch {}
    return false;
  }

  function showTopLayerPopover(node) {
    if (!supportsTopLayerPopover(node)) return false;
    try {
      if (!isTopLayerPopoverOpen(node)) {
        node.showPopover();
      }
      return true;
    } catch {
      return false;
    }
  }

  function hideTopLayerPopover(node) {
    if (!supportsTopLayerPopover(node)) return false;
    try {
      if (isTopLayerPopoverOpen(node)) {
        node.hidePopover();
      }
      return true;
    } catch {
      return false;
    }
  }

  function isColorPickerActivelyOpen(node) {
    return Boolean(
      node &&
      !node.hidden &&
      node.getAttribute?.('data-closing') !== 'true' &&
      !node.classList?.contains?.('is-closing')
    );
  }

  function hasDetachedOpenTopLayerPopover() {
    const pContext = el('panel');
    if (pContext && !pContext.hidden && supportsTopLayerPopover(pContext) && !isTopLayerPopoverOpen(pContext)) return true;
    const pTokens = el('panel-tokens');
    if (pTokens && !pTokens.hidden && supportsTopLayerPopover(pTokens) && !isTopLayerPopoverOpen(pTokens)) return true;
    const pOverflow = el('overflow-menu');
    if (pOverflow && !pOverflow.hidden && supportsTopLayerPopover(pOverflow) && !isTopLayerPopoverOpen(pOverflow)) return true;
    const ctxTip = el('context-tooltip');
    if (ctxTip && ctxTip.getAttribute?.('data-visible') === 'true' && supportsTopLayerPopover(ctxTip) && !isTopLayerPopoverOpen(ctxTip)) return true;
    const actionTip = el('topbar-action-tooltip');
    if (actionTip && actionTip.getAttribute?.('data-visible') === 'true' && supportsTopLayerPopover(actionTip) && !isTopLayerPopoverOpen(actionTip)) return true;
    const colorPop = el('color-picker-popover');
    if (isColorPickerActivelyOpen(colorPop) && supportsTopLayerPopover(colorPop) && !isTopLayerPopoverOpen(colorPop)) return true;
    const hPop = el('heat-pop');
    if (hPop && hPop.style?.opacity === '1' && supportsTopLayerPopover(hPop) && !isTopLayerPopoverOpen(hPop)) return true;
    return false;
  }

  function repromoteOpenTopLayerPopovers() {
    const pContext = el('panel');
    const pTokens = el('panel-tokens');
    const pOverflow = el('overflow-menu');
    const ctxTip = el('context-tooltip');
    const actionTip = el('topbar-action-tooltip');
    const colorPop = el('color-picker-popover');
    const hPop = el('heat-pop');
    if (pContext && !pContext.hidden) showTopLayerPopover(pContext);
    if (pTokens && !pTokens.hidden) showTopLayerPopover(pTokens);
    if (pOverflow && !pOverflow.hidden) showTopLayerPopover(pOverflow);
    if (ctxTip && ctxTip.getAttribute?.('data-visible') === 'true') showTopLayerPopover(ctxTip);
    if (actionTip && actionTip.getAttribute?.('data-visible') === 'true') showTopLayerPopover(actionTip);
    if (isColorPickerActivelyOpen(colorPop)) showTopLayerPopover(colorPop);
    if (hPop && hPop.style?.opacity === '1') showTopLayerPopover(hPop);
  }

  function hideAllTopLayerPopovers() {
    for (const id of ['heat-pop', 'color-picker-popover', 'topbar-action-tooltip', 'context-tooltip', 'overflow-menu', 'panel-tokens', 'panel']) {
      hideTopLayerPopover(el(id));
    }
  }

  function mountHostToContainer(parent, refNode = null) {
    if (!parent || host.parentElement === parent) return;
    let movedAtomically = false;
    if (host.isConnected && typeof parent.moveBefore === 'function') {
      try {
        parent.moveBefore(host, refNode || null);
        movedAtomically = host.parentElement === parent;
      } catch {
        movedAtomically = false;
      }
    }
    if (!movedAtomically) {
      if (refNode && typeof parent.insertBefore === 'function') {
        parent.insertBefore(host, refNode);
      } else if (typeof parent.appendChild === 'function') {
        parent.appendChild(host);
      }
    }
  }

  function ensureHostDocked() {
    if (state.disposed) return;
    syncWindowControlsOverlay();
    const titlebar = findHostTitlebar();
    if (titlebar) {
      // 自愈保护：若主对话区（div.flex[style*="min-width"]）的 inline flex-grow 被意外清空，立即恢复为 1，绝不覆写其他分栏属性
      try {
        const convPane = titlebar.closest?.('div.flex[style*="min-width"]');
        if (convPane?.style && (!convPane.style.flexGrow || convPane.style.flexGrow === '0')) {
          convPane.style.flexGrow = '1';
        }
      } catch {}

      let targetContainer = titlebar;
      try {
        const rightGroup = titlebar.querySelector(':scope > div.shrink-0') || titlebar.lastElementChild;
        if (rightGroup && rightGroup !== titlebar.firstElementChild) {
          targetContainer = rightGroup;
        }
      } catch {}

      const refNode = (targetContainer !== titlebar && targetContainer.firstChild) ? targetContainer.firstChild : null;
      mountHostToContainer(targetContainer, refNode);
      host.setAttribute('data-dock', 'flow');
      try {
        host.style.removeProperty?.('right');
        host.style.removeProperty?.('top');
      } catch {}
      host.style.right = '';
      host.style.top = '';

      const rightNativeGroup =
        targetContainer !== titlebar
          ? Array.from(targetContainer.children || []).find((c) => c !== host) || null
          : null;
      if (
        observedTitlebar !== titlebar ||
        observedRightGroup !== targetContainer ||
        observedRightNativeGroup !== rightNativeGroup
      ) {
        observedTitlebar = titlebar;
        observedRightGroup = targetContainer;
        observedRightNativeGroup = rightNativeGroup;
        try {
          if (resizeObserver) {
            resizeObserver.disconnect();
            resizeObserver.observe(titlebar);
            if (targetContainer && targetContainer !== titlebar) {
              resizeObserver.observe(targetContainer);
            }
            if (rightNativeGroup) {
              resizeObserver.observe(rightNativeGroup);
            }
            if (document.body) resizeObserver.observe(document.body);
          }
        } catch {}
      }
    } else {
      const fallbackParent = document.body || document.documentElement;
      mountHostToContainer(fallbackParent, null);
      host.setAttribute('data-dock', 'fixed');
      updateFixedFallbackPosition();
    }
    repromoteOpenTopLayerPopovers();
    updateResponsiveLayout();
  }

  function findNativeTopRightAnchor() {
    try {
      if (typeof document.querySelector !== 'function') return null;
      const buttons = Array.from(document.querySelectorAll('button, a, [role="button"]'));
      const openIdeBtn = buttons.find(b => {
        const text = (b.textContent || '').trim();
        return (text === 'Open IDE' || text === '打开 IDE' || text.includes('Open IDE') || text.includes('打开 IDE')) && b.getBoundingClientRect?.().top < 50;
      });
      if (openIdeBtn) {
        const parentGroup = openIdeBtn.closest('div.flex.items-center, div.absolute.right-0') || openIdeBtn;
        return parentGroup;
      }
      const auxToggle = document.querySelector('[data-testid="toggle-aux-sidebar"]');
      if (auxToggle?.closest) {
        return auxToggle.closest('div.absolute.right-0.top-0') || auxToggle;
      }
      return document.querySelector('div.absolute.right-0.top-0');
    } catch {
      return null;
    }
  }

  function updateFixedFallbackPosition() {
    if (host.getAttribute?.('data-dock') === 'flow') {
      try {
        host.style.removeProperty?.('right');
        host.style.removeProperty?.('top');
      } catch {}
      host.style.right = '';
      host.style.top = '';
      return;
    }
    try {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      let rightOffset = 144;
      const anchor = findNativeTopRightAnchor();
      if (anchor?.getBoundingClientRect) {
        const r = anchor.getBoundingClientRect();
        if (r.width > 0 && r.left > 0 && r.left < vw) {
          rightOffset = Math.max(144, Math.ceil(vw - r.left + 6));
        }
      }
      host.style.top = '6px';
      host.style.right = `${rightOffset}px`;
    } catch {}
  }

  // 带迟滞区间（Hysteresis）的四阶段渐进收缩计算，防止临界宽度抖动
  function computeNextLayoutMode(availWidth, currentMode) {
    // 阈值设计：
    // wide <-> compact: 收缩 < 285px, 恢复 >= 300px
    // compact <-> minimal: 收缩 < 212px, 恢复 >= 226px
    // minimal <-> ring-only: 收缩 < 68px, 恢复 >= 82px
    if (availWidth == null || Number.isNaN(availWidth)) return 'wide';
    if (currentMode === 'wide') {
      if (availWidth < 68) return 'ring-only';
      if (availWidth < 212) return 'minimal';
      if (availWidth < 285) return 'compact';
      return 'wide';
    }
    if (currentMode === 'compact') {
      if (availWidth >= 300) return 'wide';
      if (availWidth < 68) return 'ring-only';
      if (availWidth < 212) return 'minimal';
      return 'compact';
    }
    if (currentMode === 'minimal') {
      if (availWidth >= 300) return 'wide';
      if (availWidth >= 226) return 'compact';
      if (availWidth < 68) return 'ring-only';
      return 'minimal';
    }
    // currentMode === 'ring-only'
    if (availWidth >= 300) return 'wide';
    if (availWidth >= 226) return 'compact';
    if (availWidth >= 82) return 'minimal';
    return 'ring-only';
  }

  function measureAvailableWidth() {
    try {
      const titlebar = findHostTitlebar();
      if (titlebar?.getBoundingClientRect) {
        const tbRect = titlebar.getBoundingClientRect();
        if (tbRect.width > 0) {
          const titleEl = titlebar.firstElementChild;
          const titleInner = titleEl?.firstElementChild;
          const contentStart = titleInner?.getBoundingClientRect
            ? Math.max(8, titleInner.getBoundingClientRect().left - tbRect.left)
            : (tbRect.left < 168 ? (168 - tbRect.left) : 12);
          const titleRealW = titleEl?.scrollWidth ? Math.min(320, titleEl.scrollWidth) : 160;
          const minTitleWidth = Math.max(150, titleRealW);
          let nativeButtonsWidth = 64;
          let rightPad = 8;
          const rightGroup = host.parentElement;
          if (rightGroup && rightGroup !== titlebar) {
            const auxOpen = typeof document.querySelector === 'function'
              && !!document.querySelector('[data-testid="aux-pane-sash"]');
            const root = typeof document.querySelector === 'function'
              ? document.querySelector('div.h-screen.w-screen')
              : null;
            const rightClusterVar = root?.style?.getPropertyValue?.('--right-cluster-width')?.trim() || '';
            if (auxOpen) {
              rightPad = 8;
            } else if (rightClusterVar) {
              rightPad = Math.max(8, (parseFloat(rightClusterVar) || 44) - 4);
            } else if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
              rightPad = parseFloat(window.getComputedStyle(rightGroup).paddingRight) || 0;
            }
            if (rightGroup.children) {
              let sum = 0;
              for (const child of rightGroup.children) {
                if (child !== host && child.getBoundingClientRect) {
                  sum += child.getBoundingClientRect().width;
                }
              }
              if (sum > 0) nativeButtonsWidth = sum + 6;
            }
          }
          return tbRect.width - contentStart - minTitleWidth - rightPad - nativeButtonsWidth;
        }
      }
      if (typeof window !== 'undefined' && window.innerWidth) {
        return window.innerWidth - 360;
      }
    } catch {}
    return 400;
  }

  function applyLayoutMode(nextMode) {
    if (!nextMode) return;
    const prev = state.layoutMode;
    state.layoutMode = nextMode;
    host.setAttribute('data-layout', nextMode);
    if (prev !== nextMode) {
      if (nextMode !== 'minimal') {
        const om = el('overflow-menu');
        if (om) {
          om.hidden = true;
          hideTopLayerPopover(om);
        }
        el('badge-overflow')?.setAttribute('aria-expanded', 'false');
      }
      syncSpeedBadgeText();
      syncCacheBadgeText();
    }
  }

  function getTopbarVisibleQuickWidth() {
    let w = 0;
    const btnCompact = el('btn-topbar-compact');
    if (btnCompact && !btnCompact.hidden) w += 28;
    const btnUpgrade = el('btn-topbar-upgrade');
    if (btnUpgrade && !btnUpgrade.hidden) {
      const rectW = btnUpgrade.getBoundingClientRect ? Math.ceil(btnUpgrade.getBoundingClientRect().width || 0) : 0;
      w += rectW > 0 ? rectW + 4 : 88;
    }
    return w;
  }

  function updateResponsiveLayout() {
    if (state.disposed) return;
    syncWindowControlsOverlay();
    const avail = measureAvailableWidth();
    const nextMode = computeNextLayoutMode(avail - getTopbarVisibleQuickWidth(), state.layoutMode);
    applyLayoutMode(nextMode);
    if (state.tooltipOpen) positionContextTooltip();
    if (el('topbar-action-tooltip')?.getAttribute('data-visible') === 'true') {
      const anchor = activeTopbarTipKind === 'cache'
        ? el('badge-cache')
        : (activeTopbarTipKind === 'upgrade' ? el('btn-topbar-upgrade') : el('btn-topbar-compact'));
      positionTopbarActionTooltip(anchor);
    }
    if (isAnyPanelOpen() || !el('overflow-menu')?.hidden) positionFloatingPanels();
  }

  function scheduleLayoutSync() {
    if (state.disposed) return;
    if (typeof requestAnimationFrame === 'function') {
      if (layoutRaf) return;
      layoutRaf = requestAnimationFrame(() => {
        layoutRaf = 0;
        ensureHostDocked();
      });
    } else {
      ensureHostDocked();
    }
  }

  // 定位上下文悬停气泡：空间足够时优先在圆环上方，顶部空间不足时自动翻转至下方，左右防裁切
  function positionContextTooltip() {
    const tip = el('context-tooltip');
    const badge = el('badge');
    if (!tip || !badge || !badge.getBoundingClientRect) return;
    try {
      const bRect = badge.getBoundingClientRect();
      if (bRect.width === 0 && bRect.height === 0) return;
      const tRect = tip.getBoundingClientRect ? tip.getBoundingClientRect() : { width: 190, height: 66 };
      const tipW = tRect.width || 190;
      const tipH = tRect.height || 66;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const gap = 7;

      const spaceAbove = bRect.top;
      const spaceBelow = vh - bRect.bottom;
      let top;
      if (spaceAbove >= tipH + gap + 6 || spaceAbove > spaceBelow) {
        top = bRect.top - tipH - gap;
        tip.setAttribute('data-placement', 'top');
      } else {
        top = bRect.bottom + gap;
        tip.setAttribute('data-placement', 'bottom');
      }
      top = Math.max(6, Math.min(vh - tipH - 6, Math.round(top)));

      let left = Math.round(bRect.left + bRect.width / 2 - tipW / 2);
      left = Math.max(8, Math.min(vw - tipW - 8, left));

      tip.style.top = `${top}px`;
      tip.style.left = `${left}px`;
    } catch {}
  }

  function showContextTooltip() {
    const tip = el('context-tooltip');
    if (!tip || !el('panel')?.hidden) return;
    hideTopbarActionTooltip(true);
    state.tooltipOpen = true;
    tip.setAttribute('data-visible', 'true');
    showTopLayerPopover(tip);
    positionContextTooltip();
  }

  function hideContextTooltip() {
    const tip = el('context-tooltip');
    if (!tip) return;
    state.tooltipOpen = false;
    tip.setAttribute('data-visible', 'false');
    hideTopLayerPopover(tip);
  }

  let activeTopbarTipKind = null;
  let isTopbarTipFeedback = false;
  let topbarTipFeedbackTimer = null;

  function positionTopbarActionTooltip(anchorEl) {
    const tip = el('topbar-action-tooltip');
    const target = (anchorEl && !anchorEl.hidden) ? anchorEl : el('badge');
    if (!tip || !target || !target.getBoundingClientRect) return;
    try {
      const bRect = target.getBoundingClientRect();
      if (bRect.width === 0 && bRect.height === 0) return;
      const tRect = tip.getBoundingClientRect ? tip.getBoundingClientRect() : { width: 210, height: 52 };
      const tipW = tRect.width || 210;
      const tipH = tRect.height || 52;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const gap = 7;

      const spaceAbove = bRect.top;
      const spaceBelow = vh - bRect.bottom;
      let top;
      if (spaceAbove >= tipH + gap + 6 || spaceAbove > spaceBelow) {
        top = bRect.top - tipH - gap;
        tip.setAttribute('data-placement', 'top');
      } else {
        top = bRect.bottom + gap;
        tip.setAttribute('data-placement', 'bottom');
      }
      top = Math.max(6, Math.min(vh - tipH - 6, Math.round(top)));

      let left = Math.round(bRect.left + bRect.width / 2 - tipW / 2);
      left = Math.max(8, Math.min(vw - tipW - 8, left));

      tip.style.top = `${top}px`;
      tip.style.left = `${left}px`;
    } catch {}
  }

  function syncTopbarActionTooltipContent(kind) {
    const tip = el('topbar-action-tooltip');
    const titleEl = el('topbar-tip-title');
    const descEl = el('topbar-tip-desc');
    if (!tip || !titleEl || !descEl) return;
    tip.setAttribute('data-tone', 'default');
    if (kind === 'compact') {
      titleEl.textContent = isQuickCompactBusy ? t('session.quick.compactBusy') : t('topbar.quick.compactTitle');
      descEl.textContent = isQuickCompactBusy ? t('topbar.quick.compactBusyDesc') : t('topbar.quick.compactDesc');
      descEl.hidden = false;
    } else if (kind === 'upgrade') {
      tip.setAttribute('data-tone', 'success');
      titleEl.textContent = t('upgrade.topbarTipTitle');
      descEl.textContent = typeof formatHakimiUpgradeSummary === 'function'
        ? formatHakimiUpgradeSummary(currentHakimiUpgradeState)
        : t('upgrade.topbarTipFallback');
      descEl.hidden = false;
    } else if (kind === 'cache') {
      const cm = state.route ? getEffectiveCacheMetrics(state.latest) : null;
      if (!cm) {
        tip.setAttribute('data-tone', 'default');
        titleEl.textContent = t('cache.tip.idleTitle');
        descEl.textContent = t('cache.tip.idleDesc');
        descEl.hidden = false;
      } else {
        const tone = cm.level === 'low' ? 'error' : (cm.level === 'warn' ? 'warn' : 'default');
        tip.setAttribute('data-tone', tone);
        const pctFixed = cm.hitRate.toFixed(1);
        titleEl.textContent = cm.level === 'low'
          ? t('cache.tip.titleLow', { pct: pctFixed })
          : (cm.level === 'warn'
            ? t('cache.tip.titleWarn', { pct: pctFixed })
            : t('cache.tip.title', { pct: pctFixed }));
        const lines = [
          t('cache.tip.breakdown', {
            cached: fmtBubbleToken(cm.cachedTokens),
            uncached: fmtBubbleToken(cm.uncachedTokens),
            total: fmtBubbleToken(cm.totalInputTokens)
          })
        ];
        const sessCache = typeof summarizeSessionCache === 'function' ? summarizeSessionCache(state.sessionCalls) : null;
        if (sessCache && sessCache.turns >= 2) {
          lines.push(t('cache.tip.sessionLine', {
            pct: sessCache.hitRate.toFixed(1),
            turns: sessCache.turns,
            cached: fmtBubbleToken(sessCache.cachedTokens)
          }));
        }
        if (cm.level === 'low' || cm.level === 'warn') {
          lines.push(t('cache.tip.warnHint'));
        } else if (cm.level === 'cold') {
          lines.push(t('cache.tip.coldHint'));
        }
        descEl.textContent = lines.join('\n');
        descEl.hidden = false;
      }
    }
  }

  function showTopbarActionTooltip(kind, anchorEl) {
    const tip = el('topbar-action-tooltip');
    if (!tip) return;
    hideContextTooltip();
    if (topbarTipFeedbackTimer) {
      clearTimeout(topbarTipFeedbackTimer);
      topbarTipFeedbackTimer = null;
    }
    isTopbarTipFeedback = false;
    activeTopbarTipKind = kind;
    syncTopbarActionTooltipContent(kind);
    tip.setAttribute('data-visible', 'true');
    showTopLayerPopover(tip);
    positionTopbarActionTooltip(anchorEl);
  }

  function showTopbarTransientFeedback(ok, msg, anchorEl) {
    const tip = el('topbar-action-tooltip');
    const titleEl = el('topbar-tip-title');
    const descEl = el('topbar-tip-desc');
    if (!tip || !titleEl || !descEl || !msg) return;
    hideContextTooltip();
    if (topbarTipFeedbackTimer) {
      clearTimeout(topbarTipFeedbackTimer);
      topbarTipFeedbackTimer = null;
    }
    isTopbarTipFeedback = true;
    activeTopbarTipKind = null;
    tip.setAttribute('data-tone', ok ? 'success' : 'error');
    titleEl.textContent = msg;
    descEl.textContent = '';
    descEl.hidden = true;
    tip.setAttribute('data-visible', 'true');
    showTopLayerPopover(tip);
    positionTopbarActionTooltip(anchorEl);
    topbarTipFeedbackTimer = setTimeout(() => {
      hideTopbarActionTooltip(true);
    }, ok ? 2800 : 3800);
  }

  function hideTopbarActionTooltip(force = false) {
    if (isTopbarTipFeedback && !force) return;
    if (topbarTipFeedbackTimer) {
      clearTimeout(topbarTipFeedbackTimer);
      topbarTipFeedbackTimer = null;
    }
    isTopbarTipFeedback = false;
    activeTopbarTipKind = null;
    const tip = el('topbar-action-tooltip');
    tip?.setAttribute('data-visible', 'false');
    hideTopLayerPopover(tip);
  }

  let elevatedStackAncestor = null;

  function syncHostStackingElevation(elevate) {
    try {
      if (elevate) {
        const activeOverlay = !el('panel-tokens')?.hidden
          ? el('panel-tokens')
          : (!el('panel')?.hidden
            ? el('panel')
            : (!el('overflow-menu')?.hidden ? el('overflow-menu') : null));
        if (activeOverlay && isTopLayerPopoverOpen(activeOverlay)) {
          if (elevatedStackAncestor?.style) {
            elevatedStackAncestor.style.zIndex = '';
            elevatedStackAncestor = null;
          }
          return;
        }
        const z0 = host.closest?.('div.relative.z-0');
        if (z0?.style) {
          elevatedStackAncestor = z0;
          z0.style.zIndex = '2147483000';
        }
      } else if (elevatedStackAncestor?.style) {
        elevatedStackAncestor.style.zIndex = '';
        elevatedStackAncestor = null;
      }
    } catch {}
  }

  function getLeftProjectSidebarRight(vw) {
    try {
      if (typeof document.querySelector === 'function') {
        const navEl = document.querySelector('div[role="navigation"]');
        if (navEl?.getBoundingClientRect) {
          const nr = navEl.getBoundingClientRect();
          if (nr.width > 0 && nr.left <= 8 && nr.right > 0 && nr.right < vw - 260) {
            return Math.ceil(nr.right);
          }
        }
      }
    } catch {}
    return 0;
  }

  function positionFloatingPanels() {
    if (!host.getBoundingClientRect) return;
    try {
      const hRect = host.getBoundingClientRect();
      if (hRect.width === 0 && hRect.height === 0) return;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const navRight = getLeftProjectSidebarRight(vw);
      const minLeft = navRight > 0 ? Math.max(12, navRight + 12) : 12;

      const placePanel = (panelEl, targetW, anchorBtn) => {
        if (!panelEl) return;
        const bRect = (anchorBtn && anchorBtn.getBoundingClientRect && anchorBtn !== host && anchorBtn.getBoundingClientRect().right > hRect.left)
          ? anchorBtn.getBoundingClientRect()
          : hRect;
        const top = Math.max(36, Math.min(vh - 120, Math.round((bRect.bottom || hRect.bottom) + 6)));
        const isCompact = panelEl.classList?.contains?.('cost-compact-view') || panelEl.getAttribute?.('class')?.includes?.('cost-compact-view');
        const effW = isCompact ? 400 : targetW;
        const maxAvailW = Math.max(260, vw - minLeft - 12);
        const finalW = Math.min(effW, maxAvailW);

        // 核心锚点：右侧精确对齐到触发按钮右边缘，确保任何视口宽度下右边缘绝不溢出
        let left = Math.round(bRect.right - finalW);
        left = Math.min(left, vw - finalW - 12);
        left = Math.max(minLeft, left);

        panelEl.style.top = `${top}px`;
        panelEl.style.left = `${left}px`;
        panelEl.style.right = 'auto';
        panelEl.style.maxWidth = `${Math.max(260, vw - left - 12)}px`;
        panelEl.style.transformOrigin = 'top right';
      };

      placePanel(el('panel'), 472, el('badge'));
      placePanel(el('panel-tokens'), 730, el('badge-tokens'));
      placePanel(el('overflow-menu'), 220, el('badge-overflow'));
      positionColorPickerPopover();
    } catch {}
  }

  try {
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => updateResponsiveLayout());
      if (document.body) resizeObserver.observe(document.body);
    }
    if (typeof MutationObserver !== 'undefined' && document.body) {
      hostDomObserver = new MutationObserver((mutations) => {
        if (!host.isConnected || host.getAttribute('data-dock') !== 'flow' || !findHostTitlebar()?.contains?.(host) || hasDetachedOpenTopLayerPopover()) {
          scheduleLayoutSync();
          return;
        }
        if (observedRightGroup && Array.isArray(mutations)) {
          for (const m of mutations) {
            if (m.target === observedRightGroup || (observedRightGroup.contains && observedRightGroup.contains(m.target))) {
              scheduleLayoutSync();
              return;
            }
          }
        }
      });
      hostDomObserver.observe(document.body, { childList: true, subtree: true });
    }
  } catch {}

  const onWindowResize = () => {
    updateResponsiveLayout();
    if (typeof renderModelQuota === 'function') renderModelQuota(true);
  };
  const onWindowFocus = () => host.setAttribute('data-window-active', 'true');
  const onWindowBlur = () => host.setAttribute('data-window-active', 'false');
  try {
    window.addEventListener?.('resize', onWindowResize);
    window.addEventListener?.('focus', onWindowFocus);
    window.addEventListener?.('blur', onWindowBlur);
    navigator?.windowControlsOverlay?.addEventListener?.('geometrychange', onWindowResize);
  } catch {}

  ensureHostDocked();

  // =========================================================================
  // 模块 3: 面板、气泡与溢出菜单交互
  // =========================================================================
  function isAnyPanelOpen() {
    return !el('panel').hidden || !el('panel-tokens').hidden;
  }

  function showPanel(target) {
    const pContext = el('panel');
    const pTokens = el('panel-tokens');
    const pOverflow = el('overflow-menu');
    const bContext = el('badge');
    const bSpeed = el('badge-speed');
    const bCache = el('badge-cache');
    const bTokens = el('badge-tokens');
    const bOverflow = el('badge-overflow');

    if (pOverflow) {
      pOverflow.hidden = true;
      hideTopLayerPopover(pOverflow);
    }
    bOverflow?.setAttribute('aria-expanded', 'false');
    hidePopover();

    if (target === 'tokens') {
      hideContextTooltip();
      hideTopbarActionTooltip(true);
      closeColorPicker(true);
      if (typeof resetAccountsSettingsConfirm === 'function') resetAccountsSettingsConfirm();
      pContext.hidden = true;
      hideTopLayerPopover(pContext);
      pTokens.hidden = false;
      showTopLayerPopover(pTokens);
      bContext.setAttribute('aria-expanded', 'false');
      bSpeed?.setAttribute('aria-expanded', 'false');
      bCache?.setAttribute('aria-expanded', 'false');
      bTokens.setAttribute('aria-expanded', 'true');
      syncHostStackingElevation(true);
      positionFloatingPanels();
      if (heatViewDirty) {
        renderActiveHeatView(true);
      } else {
        updateHeatTabThumb();
      }
      const shouldForceTokenRefresh = lastHistorySync === 0 || (Date.now() - lastHistorySync >= HISTORY_PANEL_FORCE_STALE_MS);
      void syncTokenHistoryFromHost(shouldForceTokenRefresh);
    } else if (target === 'context') {
      hideContextTooltip();
      hideTopbarActionTooltip(true);
      closeColorPicker(true);
      setPlanDetailExpanded(false, { skipReposition: true });
      pTokens.hidden = true;
      hideTopLayerPopover(pTokens);
      pContext.hidden = false;
      showTopLayerPopover(pContext);
      bContext.setAttribute('aria-expanded', 'true');
      bSpeed?.setAttribute('aria-expanded', 'true');
      bCache?.setAttribute('aria-expanded', String(activeContextTab === 'session'));
      bTokens.setAttribute('aria-expanded', 'false');
      syncHostStackingElevation(true);
      positionFloatingPanels();
      applyContextViewVisibility?.();
      if (activeContextTab === 'speed' && !isContextSettingsView) {
        renderSpeedComparisonTab?.();
      }
      if (isContextSettingsView) {
        renderSshRemoteContextBanners();
        void refreshModulesDisplay();
        void refreshCliUnlockDisplay();
        if (typeof refreshHakimiUpgradeStatus === 'function') void refreshHakimiUpgradeStatus();
        if (typeof refreshHakimiIconStatus === 'function') void refreshHakimiIconStatus();
        if (typeof refreshSleepBlockerSettings === 'function') void refreshSleepBlockerSettings();
        if (typeof refreshAccountsStatus === 'function') void refreshAccountsStatus({ silent: true });
      }
    } else {
      setPlanDetailExpanded(false, { skipReposition: true });
      if (typeof resetAccountsSettingsConfirm === 'function') resetAccountsSettingsConfirm();
      pContext.hidden = true;
      pTokens.hidden = true;
      hideTopLayerPopover(pContext);
      hideTopLayerPopover(pTokens);
      bContext.setAttribute('aria-expanded', 'false');
      bSpeed?.setAttribute('aria-expanded', 'false');
      bCache?.setAttribute('aria-expanded', 'false');
      bTokens.setAttribute('aria-expanded', 'false');
      closeColorPicker(true);
      syncHostStackingElevation(false);
    }
  }

  function toggle(open, tab = 'context') {
    if (!open) {
      showPanel('none');
    } else {
      showPanel(tab === 'tokens' ? 'tokens' : 'context');
    }
  }

  function toggleContext() {
    if (!el('panel').hidden) showPanel('none');
    else showPanel('context');
  }

  function toggleTokens() {
    if (!el('panel-tokens').hidden) showPanel('none');
    else showPanel('tokens');
  }

  function toggleOverflowMenu() {
    const pOverflow = el('overflow-menu');
    if (!pOverflow) return;
    const willOpen = pOverflow.hidden;
    showPanel('none');
    hideContextTooltip();
    hideTopbarActionTooltip(true);
    pOverflow.hidden = !willOpen;
    if (willOpen) showTopLayerPopover(pOverflow);
    else hideTopLayerPopover(pOverflow);
    el('badge-overflow')?.setAttribute('aria-expanded', String(willOpen));
    syncHostStackingElevation(willOpen);
    if (willOpen) positionFloatingPanels();
  }

  // 外观调色按钮进入设置视图并直接展开颜色自定义抽屉
  el('btn-panel-palette')?.addEventListener('click', () => {
    openContextSettings?.({ openColors: true });
  });
  el('btn-panel-tokens-palette')?.addEventListener('click', () => toggleTokenColorsDrawer());

  function hasClass(node, cls) {
    if (!node) return false;
    if (node.classList?.contains) return node.classList.contains(cls);
    return String(node.className || '').split(/\s+/).includes(cls);
  }
  function addClass(node, cls) {
    if (!node) return;
    if (node.classList?.add) { node.classList.add(cls); return; }
    const cur = String(node.className || '').trim();
    if (!cur.split(/\s+/).includes(cls)) node.className = cur ? `${cur} ${cls}` : cls;
  }
  function removeClass(node, cls) {
    if (!node) return;
    if (node.classList?.remove) { node.classList.remove(cls); return; }
    const parts = String(node.className || '').split(/\s+/).filter(c => c !== cls);
    node.className = parts.join(' ');
  }

  // 纯同步 UI 控件回填防护守卫（仅在纯同步赋值代码块内开启，严禁跨越 await）
  let isHydratingUiControls = false;
  function runWithUiHydration(fn) {
    const prev = isHydratingUiControls;
    isHydratingUiControls = true;
    try {
      return fn();
    } finally {
      isHydratingUiControls = prev;
    }
  }

  // 兼容老调用声明
  let isRestoringSettings = false;

  // 异步时序保护：用户主动修改序列号与恢复请求版本号
  let userActionSeq = 0;
  let restoreRequestSeq = 0;

  function closeAllDropdowns(exceptWrap = null) {
    const rootScope = (typeof shadow !== 'undefined' && shadow && shadow.querySelectorAll) ? shadow : (typeof document !== 'undefined' ? document : null);
    try {
      rootScope?.querySelectorAll?.('.ag-dropdown-wrapper.is-open')?.forEach(w => {
        if (w !== exceptWrap) removeClass(w, 'is-open');
      });
    } catch {}
  }

  function initDropdownController(cfg) {
    const wrap = el(cfg.wrapId);
    const trigger = el(cfg.triggerId);
    const label = el(cfg.labelId);
    const menu = el(cfg.menuId);
    const linkedSelect = cfg.selectId ? el(cfg.selectId) : null;
    if (!wrap || !trigger || !label || !menu) return null;
    if (trigger._bound) return wrap._controller || null;
    trigger._bound = true;

    let keyboardFocusIndex = -1;

    function renderMenu(kw = '') {
      menu.innerHTML = '';
      if (typeof menu.replaceChildren === 'function') menu.replaceChildren();
      keyboardFocusIndex = -1;

      // 1. 搜索框
      const searchWrap = document.createElement('div');
      searchWrap.className = 'ag-dropdown-search-wrap';
      const searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'ag-dropdown-search-input';
      searchInput.placeholder = (typeof cfg.searchPlaceholder === 'function' ? cfg.searchPlaceholder() : cfg.searchPlaceholder) || t('dropdown.searchPlaceholder');
      searchInput.value = kw;
      searchWrap.appendChild(searchInput);
      menu.appendChild(searchWrap);

      searchInput.addEventListener('click', (e) => e?.stopPropagation?.());
      searchInput.addEventListener('input', (e) => {
        renderList(e.target.value.trim().toLowerCase());
      });

      // 2. 列表容器
      const listContainer = document.createElement('div');
      listContainer.className = 'ag-dropdown-list-container';
      menu.appendChild(listContainer);

      let visibleItems = [];

      function updateKeyboardHighlight(newIdx) {
        const itemEls = listContainer.querySelectorAll ? listContainer.querySelectorAll('.ag-dropdown-item') : (listContainer.children || []);
        if (!itemEls.length) return;
        keyboardFocusIndex = Math.max(0, Math.min(newIdx, itemEls.length - 1));
        Array.from(itemEls).forEach((elNode, idx) => {
          if (idx === keyboardFocusIndex) {
            addClass(elNode, 'is-keyboard-focus');
            elNode.scrollIntoView?.({ block: 'nearest' });
          } else {
            removeClass(elNode, 'is-keyboard-focus');
          }
        });
      }

      function renderList(searchKey = '') {
        if (typeof listContainer.replaceChildren === 'function') listContainer.replaceChildren();
        listContainer.innerHTML = '';
        const allItems = cfg.getOptions();
        const selectedVal = cfg.getSelectedValue();

        const matchesItem = it => {
          if (!searchKey) return true;
          if (cfg.filterItem) return cfg.filterItem(it, searchKey);
          const t1 = String(it.label || '').toLowerCase();
          const t2 = String(it.value || '').toLowerCase();
          const t3 = String(it.code || '').toLowerCase();
          const aliases = (it.aliases || []).map(a => String(a).toLowerCase());
          return t1.includes(searchKey) || t2.includes(searchKey) || t3.includes(searchKey) || aliases.some(a => a.includes(searchKey));
        };

        // 过滤可选项；组标题仅在后续存在命中项时显示且不可选
        const renderEntries = [];
        let pendingHeader = null;
        visibleItems = [];
        for (const it of allItems) {
          if (it && it.isGroupHeader) {
            pendingHeader = it;
            continue;
          }
          if (matchesItem(it)) {
            if (pendingHeader) {
              renderEntries.push(pendingHeader);
              pendingHeader = null;
            }
            renderEntries.push(it);
            visibleItems.push(it);
          }
        }

        if (!visibleItems.length) {
          const emptyDiv = document.createElement('div');
          emptyDiv.style.cssText = 'padding:10px;text-align:center;color:var(--ag-text-muted);font-size:11px';
          emptyDiv.textContent = (typeof cfg.emptyText === 'function' ? cfg.emptyText() : cfg.emptyText) || t('dropdown.empty');
          listContainer.appendChild(emptyDiv);
          return;
        }

        let selectableIdx = 0;
        renderEntries.forEach((opt) => {
          if (opt && opt.isGroupHeader) {
            const groupEl = document.createElement('div');
            groupEl.className = 'ag-dropdown-group-title';
            groupEl.setAttribute?.('role', 'presentation');
            if (opt.dotColor) {
              const dot = document.createElement('span');
              dot.className = 'ag-vendor-dot';
              dot.style.backgroundColor = opt.dotColor;
              groupEl.appendChild(dot);
            }
            const lbl = document.createElement('span');
            lbl.textContent = opt.label || '';
            groupEl.appendChild(lbl);
            listContainer.appendChild(groupEl);
            return;
          }

          const idx = selectableIdx++;
          const itemEl = document.createElement('div');
          const isSelected = cfg.isItemSelected ? cfg.isItemSelected(opt, selectedVal) : (opt.value === selectedVal);
          itemEl.className = 'ag-dropdown-item' + (isSelected ? ' is-selected' : '');
          itemEl.setAttribute?.('data-index', String(idx));

          const leftSpan = document.createElement('span');
          leftSpan.textContent = opt.displayLeft || opt.label;
          itemEl.appendChild(leftSpan);

          if (opt.badgeText) {
            const b = document.createElement('span');
            b.className = 'ag-dropdown-badge';
            b.textContent = opt.badgeText;
            itemEl.appendChild(b);
          }

          const rightSpan = document.createElement('span');
          rightSpan.className = 'ag-dropdown-item-sub';
          if (opt.displayRight) {
            rightSpan.textContent = opt.displayRight;
          }

          const check = document.createElement('span');
          check.className = 'ag-dropdown-item-check';
          check.textContent = '✓';

          if (opt.displayRight) itemEl.appendChild(rightSpan);
          itemEl.appendChild(check);

          itemEl.addEventListener('click', (e) => {
            e?.stopPropagation?.();
            selectOption(opt);
          });

          listContainer.appendChild(itemEl);
        });

        // 滚入可视区
        setTimeout(() => {
          const selNode = listContainer.querySelector ? listContainer.querySelector('.ag-dropdown-item.is-selected') : null;
          selNode?.scrollIntoView?.({ block: 'nearest' });
        }, 30);
      }

      function selectOption(opt) {
        removeClass(wrap, 'is-open');
        const text = cfg.getLabelText ? cfg.getLabelText(opt) : (opt.label || opt.value);
        label.textContent = text;
        if (linkedSelect) {
          runWithUiHydration(() => {
            linkedSelect.value = opt.value;
          });
        }
        if (cfg.onSelect) cfg.onSelect(opt);
        trigger.focus?.();
      }

      renderList(kw);

      // 键盘导航
      const keyHandler = (e) => {
        if (!hasClass(wrap, 'is-open')) return;
        if (e.key === 'ArrowDown') {
          e.preventDefault?.();
          updateKeyboardHighlight(keyboardFocusIndex + 1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault?.();
          updateKeyboardHighlight(keyboardFocusIndex <= 0 ? 0 : keyboardFocusIndex - 1);
        } else if (e.key === 'Enter') {
          e.preventDefault?.();
          if (keyboardFocusIndex >= 0 && visibleItems[keyboardFocusIndex]) {
            selectOption(visibleItems[keyboardFocusIndex]);
          } else if (visibleItems.length === 1) {
            selectOption(visibleItems[0]);
          }
        } else if (e.key === 'Escape') {
          e.preventDefault?.();
          removeClass(wrap, 'is-open');
          trigger.focus?.();
        }
      };

      searchInput.addEventListener('keydown', keyHandler);
      menu.addEventListener('keydown', keyHandler);
    }

    // 立即预渲染一次菜单内容，避免初次点击或测试环境遇到空白
    renderMenu();

    function toggleOpen() {
      const isOpen = hasClass(wrap, 'is-open');
      if (!isOpen) {
        closeAllDropdowns(wrap);

        // 空间不足检测，自适应展开方向
        try {
          const rect = trigger.getBoundingClientRect?.() || { bottom: 0, top: 0 };
          const spaceBelow = (typeof window !== 'undefined' ? (window.innerHeight || 800) : 800) - rect.bottom;
          if (spaceBelow < 240 && rect.top > 240) {
            addClass(wrap, 'open-up');
          } else {
            removeClass(wrap, 'open-up');
          }
        } catch {
          removeClass(wrap, 'open-up');
        }

        renderMenu();
        addClass(wrap, 'is-open');
        setTimeout(() => {
          const input = menu.querySelector ? menu.querySelector('.ag-dropdown-search-input') : null;
          input?.focus?.();
        }, 50);
      } else {
        removeClass(wrap, 'is-open');
      }
    }

    trigger.addEventListener('click', (e) => {
      e?.stopPropagation?.();
      toggleOpen();
    });

    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault?.();
        toggleOpen();
      } else if (e.key === 'Escape') {
        removeClass(wrap, 'is-open');
      }
    });

    const controller = {
      refresh: () => {
        const val = cfg.getSelectedValue();
        const opts = cfg.getOptions();
        const found = opts.find(o => !o.isGroupHeader && o.value === val);
        if (found) {
          label.textContent = cfg.getLabelText ? cfg.getLabelText(found) : (found.label || found.value);
        } else if (cfg.emptyLabel) {
          label.textContent = cfg.emptyLabel;
        }
      },
      close: () => removeClass(wrap, 'is-open'),
      open: () => toggleOpen()
    };
    wrap._controller = controller;
    return controller;
  }

  // =========================================================================
  // 套餐详情面板生命周期管理
  // =========================================================================
  let planDetailExpanded = false;

  // 统一控制订阅与额度详情面板展开与收回
  function setPlanDetailExpanded(expanded, options = {}) {
    const next = Boolean(expanded);
    planDetailExpanded = next;
    const card = el('plan-detail-card');
    const btn = el('btn-plan-detail-toggle');

    if (card) {
      card.style.display = next ? 'block' : 'none';
      card.classList?.toggle?.('is-expanded', next);
      card.setAttribute?.('data-expanded', String(next));
      if (!next) {
        try { card.scrollTop = 0; } catch {}
      }
    }
    if (btn) {
      btn.textContent = next ? t('plan.detail.toggleClose') : t('plan.detail.toggleOpen');
      btn.setAttribute?.('aria-expanded', String(next));
    }
    if (!next) {
      closeAllDropdowns();
    }
    if (!options.skipReposition) {
      positionFloatingPanels();
    }
    return planDetailExpanded;
  }

  // 全局点击外部关闭所有下拉
  if (typeof shadow !== 'undefined' && shadow && shadow.addEventListener) {
    shadow.addEventListener('click', (e) => {
      if (!e.target?.closest?.('.ag-dropdown-wrapper')) {
        closeAllDropdowns();
      }
    });
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', (e) => {
      if (!e.target?.closest?.('.ag-dropdown-wrapper')) {
        closeAllDropdowns();
      }
    });
  }

  // 套餐详情卡片展开与收回（统一走 setPlanDetailExpanded）
  el('btn-plan-detail-toggle')?.addEventListener('click', () => {
    const card = el('plan-detail-card');
    const currentlyHidden = !card || card.style.display === 'none' || !card.style.display;
    setPlanDetailExpanded(currentlyHidden);
  });
  el('btn-plan-detail-collapse-top')?.addEventListener('click', () => {
    setPlanDetailExpanded(false);
  });
  el('btn-plan-detail-collapse')?.addEventListener('click', () => {
    setPlanDetailExpanded(false);
  });

  // =========================================================================
  // 模型与思考强度（Effort）快速切换引擎与快捷键编解码器
  // 通过宿主 [data-testid="model-selector-trigger"] 的 React Fiber 读取原生
  // ModelSelectorProvider（selectedModel / setSelectedModel / effortIndex / groups），
  // 实现零闪烁、零延迟的原生模型与 Effort 切换，不触碰任何提示词或外发请求体。
  // =========================================================================
  const MODEL_SHORTCUT_ACTION_IDS = ['effortUp', 'effortDown', 'effortCycle', 'modelNext', 'modelPrev'];
  const EFFORT_ASC_RANK = {
    minimal: 1,
    low: 2,
    medium: 3,
    high: 4,
    xhigh: 5,
    extra: 6,
    'extra high': 7,
    max: 8
  };
  const EFFORT_CANONICAL_DISPLAY = {
    minimal: 'Minimal',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra',
    extra: 'Extra',
    'extra high': 'Extra High',
    max: 'Max'
  };
  const lastEffortByModelGroup = new Map();

  function isMacPlatform() {
    try {
      const plat = (typeof navigator !== 'undefined' && (navigator.platform || navigator.userAgent)) || '';
      return /Mac|iPhone|iPad|iPod/i.test(plat);
    } catch {
      return false;
    }
  }

  function normalizeEffortKeyToken(raw) {
    return String(raw || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  }

  function normalizeModelVisibilityKey(raw) {
    return String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function isOrchestratorModelId(rawId) {
    const id = String(rawId || '').trim().toLowerCase();
    return id === 'gemini-pro-coordinator' || id === 'gemini-pro-orchestrator' || id.startsWith('gemini-pro-orchestrator-');
  }

  function getModelGroupVisibilityKeys(modelGroup) {
    const keys = new Set();
    if (!modelGroup || typeof modelGroup !== 'object') return keys;
    const idNorm = normalizeModelVisibilityKey(modelGroup.id);
    const baseNorm = normalizeModelVisibilityKey(modelGroup.baseLabel);
    const optLabelNorm = normalizeModelVisibilityKey(modelGroup.defaultOption?.label);
    const optIdNorm = normalizeModelVisibilityKey(modelGroup.defaultOption?.modelId);
    if (
      isOrchestratorModelId(modelGroup.id) ||
      isOrchestratorModelId(modelGroup.defaultOption?.modelId) ||
      baseNorm === 'orchestrator' ||
      optLabelNorm === 'orchestrator'
    ) {
      keys.add('orchestrator');
    }
    if (baseNorm) keys.add(baseNorm);
    if (idNorm) keys.add(idNorm);
    if (!Array.isArray(modelGroup.efforts) || modelGroup.efforts.length === 0) {
      if (optLabelNorm) keys.add(optLabelNorm);
      if (optIdNorm) keys.add(optIdNorm);
    }
    return keys;
  }

  function isModelGroupHidden(modelGroup, hiddenSet) {
    if (!modelGroup || !hiddenSet || hiddenSet.size === 0) return false;
    for (const k of getModelGroupVisibilityKeys(modelGroup)) {
      if (hiddenSet.has(k)) return true;
    }
    return false;
  }

  function formatEffortShortName(effortKey, explicitDisplay = '') {
    const cleanExplicit = String(explicitDisplay || '').trim();
    if (cleanExplicit) return cleanExplicit;
    const norm = normalizeEffortKeyToken(effortKey);
    if (!norm) return '';
    if (EFFORT_CANONICAL_DISPLAY[norm]) return EFFORT_CANONICAL_DISPLAY[norm];
    return norm.replace(/\b[a-z]/g, ch => ch.toUpperCase());
  }

  function getEffortSortRank(effortKey, explicitOrderIdx = -1) {
    if (explicitOrderIdx >= 0) return explicitOrderIdx;
    const norm = normalizeEffortKeyToken(effortKey);
    return Object.prototype.hasOwnProperty.call(EFFORT_ASC_RANK, norm) ? EFFORT_ASC_RANK[norm] : 99;
  }

  function findHostModelSelectorContext(triggerEl = null) {
    const trigger = triggerEl || (typeof peekHostSelectedTrigger === 'function' ? peekHostSelectedTrigger() : null);
    if (!trigger || typeof trigger !== 'object') return null;
    try {
      const fiberKey = Object.keys(trigger).find(
        k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')
      );
      if (!fiberKey) return null;
      let fiber = trigger[fiberKey];
      for (let depth = 0; fiber && depth < 80; depth++, fiber = fiber.return) {
        const val = fiber.memoizedProps?.value;
        if (
          val &&
          typeof val === 'object' &&
          typeof val.setSelectedModel === 'function' &&
          (val.effortIndex instanceof Map || Array.isArray(val.modelOptions) || Array.isArray(val.groups))
        ) {
          return val;
        }
      }
    } catch {}
    return null;
  }

  function sameModelOption(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.modelId && b.modelId && String(a.modelId) === String(b.modelId)) return true;
    if (a.label && b.label && String(a.label) === String(b.label)) {
      if (a.value !== undefined && b.value !== undefined) return String(a.value) === String(b.value);
      return true;
    }
    return false;
  }

  function buildEffortEntriesFromMap(groupKey, byEffortMap, groupedModelsMap, selectedModel) {
    const groupedMeta = groupedModelsMap && typeof groupedModelsMap === 'object'
      ? groupedModelsMap[groupKey]
      : null;
    const supportedLevels = Array.isArray(groupedMeta?.supportedThinkingLevels)
      ? groupedMeta.supportedThinkingLevels
      : null;
    const levelDisplayByKey = new Map();
    const levelOrderByKey = new Map();
    if (supportedLevels) {
      supportedLevels.forEach((lvl, idx) => {
        const suffix = String(lvl?.thinkingSuffix || '').trim();
        if (!suffix) return;
        if (lvl.thinkingDisplayName) levelDisplayByKey.set(suffix, String(lvl.thinkingDisplayName).trim());
        levelOrderByKey.set(suffix, idx);
      });
    }

    const entries = [];
    let seq = 0;
    for (const [effortKey, opt] of byEffortMap.entries()) {
      if (!opt) continue;
      const isSelected = sameModelOption(opt, selectedModel);
      if (opt.disabled && !isSelected) continue;
      const keyStr = String(effortKey || '').trim();
      const explicitIdx = levelOrderByKey.has(keyStr) ? levelOrderByKey.get(keyStr) : -1;
      const displayName = formatEffortShortName(keyStr, levelDisplayByKey.get(keyStr) || '');
      entries.push({
        key: keyStr,
        label: displayName,
        option: opt,
        disabled: Boolean(opt.disabled),
        _order: explicitIdx >= 0 ? explicitIdx : getEffortSortRank(keyStr, -1),
        _hasExplicitOrder: explicitIdx >= 0,
        _seq: seq++
      });
    }
    if (entries.length > 1) {
      const useExplicit = entries.every(e => e._hasExplicitOrder);
      entries.sort((a, b) => {
        if (useExplicit) return a._order - b._order;
        if (a._order !== b._order) return a._order - b._order;
        return a._seq - b._seq;
      });
    }
    return {
      baseLabel: String(groupedMeta?.displayName || '').trim(),
      entries: entries.map(({ key, label, option, disabled }) => ({ key, label, option, disabled }))
    };
  }

  function resolveBaseLabelFromOption(opt, fallbackGroupKey = '') {
    if (!opt) return String(fallbackGroupKey || '').trim();
    const g = groupProductSafe({ modelId: opt.modelId || opt.value || opt.label, label: opt.label || '' });
    return String(g?.productLabel || opt.label || fallbackGroupKey || '').trim();
  }

  function buildSwitchableModelsFromContext(ctx) {
    if (!ctx) return [];
    const selectedModel = ctx.selectedModel || null;
    const groupedModelsMap = ctx.userStatus?.cascadeModelConfigData?.groupedModels || null;
    const effortIndex = ctx.effortIndex instanceof Map ? ctx.effortIndex : null;

    // 1. 预先建立 option -> effortGroup 元数据索引
    const groupMetaByKey = new Map();
    const optionToGroupKey = new Map();
    if (effortIndex) {
      for (const [groupKey, byEffortMap] of effortIndex.entries()) {
        if (!(byEffortMap instanceof Map) || byEffortMap.size === 0) continue;
        const built = buildEffortEntriesFromMap(groupKey, byEffortMap, groupedModelsMap, selectedModel);
        if (!built.entries.length) continue;
        const firstOpt = built.entries[0].option;
        const baseLabel = built.baseLabel || resolveBaseLabelFromOption(firstOpt, groupKey);
        const meta = {
          id: String(groupKey),
          baseLabel,
          efforts: built.entries.length >= 2 ? built.entries : [],
          allOptions: built.entries.map(e => e.option),
          defaultOption: built.entries[0].option
        };
        groupMetaByKey.set(String(groupKey), meta);
        for (const opt of byEffortMap.values()) {
          if (opt) optionToGroupKey.set(opt, String(groupKey));
        }
      }
    }

    const findGroupForOption = (opt) => {
      if (!opt) return null;
      if (optionToGroupKey.has(opt)) return groupMetaByKey.get(optionToGroupKey.get(opt)) || null;
      for (const meta of groupMetaByKey.values()) {
        if (meta.allOptions.some(o => sameModelOption(o, opt))) return meta;
      }
      return null;
    };

    // 2. 按 Antigravity 原生 groups 顺序收集可切换模型（回退到 modelOptions + customModels）
    const orderedCandidates = [];
    if (Array.isArray(ctx.groups) && ctx.groups.length > 0) {
      for (const grp of ctx.groups) {
        if (!Array.isArray(grp?.options)) continue;
        for (const opt of grp.options) {
          if (opt) orderedCandidates.push(opt);
        }
      }
    } else if (Array.isArray(ctx.modelOptions)) {
      for (const opt of ctx.modelOptions) {
        if (opt) orderedCandidates.push(opt);
      }
    }
    if (Array.isArray(ctx.customModels)) {
      for (const opt of ctx.customModels) {
        if (opt && !orderedCandidates.some(o => sameModelOption(o, opt))) {
          orderedCandidates.push(opt);
        }
      }
    }

    const models = [];
    const seenIds = new Set();
    const fallbackByProductKey = new Map();

    // 当原生 effortIndex 为空时，按 groupProductSafe 自动归并同产品的不同 Effort 档位
    if (!effortIndex || effortIndex.size === 0) {
      for (const opt of orderedCandidates) {
        if (!opt || (opt.disabled && !sameModelOption(opt, selectedModel))) continue;
        const g = groupProductSafe({ modelId: opt.modelId || opt.value || opt.label, label: opt.label || '' });
        if (!g?.productKey || !g.effort) continue;
        let bucket = fallbackByProductKey.get(g.productKey);
        if (!bucket) {
          bucket = { id: g.productKey, baseLabel: g.productLabel || opt.label, entries: [] };
          fallbackByProductKey.set(g.productKey, bucket);
        }
        const effKey = normalizeEffortKeyToken(g.effort);
        if (!bucket.entries.some(e => e.key === effKey)) {
          bucket.entries.push({
            key: effKey,
            label: formatEffortShortName(effKey, g.effort),
            option: opt,
            disabled: Boolean(opt.disabled)
          });
        }
      }
      for (const bucket of fallbackByProductKey.values()) {
        bucket.entries.sort((a, b) => getEffortSortRank(a.key) - getEffortSortRank(b.key));
      }
    }

    for (const opt of orderedCandidates) {
      if (!opt) continue;
      const meta = findGroupForOption(opt);
      if (meta) {
        if (seenIds.has(meta.id)) continue;
        const enabledEfforts = meta.efforts.filter(e => !e.disabled || sameModelOption(e.option, selectedModel));
        if (meta.efforts.length >= 2 && enabledEfforts.length === 0) continue;
        if (meta.efforts.length < 2 && opt.disabled && !sameModelOption(opt, selectedModel)) continue;
        seenIds.add(meta.id);
        models.push({
          id: meta.id,
          baseLabel: meta.baseLabel,
          efforts: enabledEfforts.length >= 2 ? enabledEfforts : [],
          defaultOption: enabledEfforts[0]?.option || meta.defaultOption || opt
        });
        continue;
      }

      if (opt.disabled && !sameModelOption(opt, selectedModel)) continue;
      const g = groupProductSafe({ modelId: opt.modelId || opt.value || opt.label, label: opt.label || '' });
      const fallbackBucket = g?.productKey ? fallbackByProductKey.get(g.productKey) : null;
      if (fallbackBucket && fallbackBucket.entries.length >= 2) {
        if (seenIds.has(fallbackBucket.id)) continue;
        seenIds.add(fallbackBucket.id);
        models.push({
          id: fallbackBucket.id,
          baseLabel: fallbackBucket.baseLabel,
          efforts: fallbackBucket.entries,
          defaultOption: fallbackBucket.entries[0].option
        });
        continue;
      }

      const standaloneId = String(opt.modelId || opt.label || opt.value || '').trim();
      if (!standaloneId || seenIds.has(standaloneId)) continue;
      seenIds.add(standaloneId);
      models.push({
        id: standaloneId,
        baseLabel: String(opt.label || standaloneId).trim(),
        efforts: [],
        defaultOption: opt
      });
    }

    return models;
  }

  function inspectHostModelSwitcherState(triggerEl = null) {
    const ctx = findHostModelSelectorContext(triggerEl);
    const selected = typeof extractHostSelectedModel === 'function' ? extractHostSelectedModel() : null;
    if (!ctx) {
      const fallbackEffort = selected?.effort ? formatEffortShortName(selected.effort) : '';
      return {
        supported: false,
        ctx: null,
        selectedModel: null,
        currentGroupId: selected?.productKey || null,
        baseLabel: selected?.productLabel || selected?.rawText || '',
        effortKey: fallbackEffort ? normalizeEffortKeyToken(fallbackEffort) : null,
        effortLabel: fallbackEffort,
        efforts: [],
        effortIndex: -1,
        canStepUp: false,
        canStepDown: false,
        models: [],
        modelIndex: -1
      };
    }

    const models = buildSwitchableModelsFromContext(ctx);
    const selectedModel = ctx.selectedModel || null;
    let modelIndex = -1;
    let effortIndex = -1;
    let activeModelGroup = null;

    if (selectedModel) {
      for (let i = 0; i < models.length; i++) {
        const m = models[i];
        if (m.efforts.length > 0) {
          const eIdx = m.efforts.findIndex(e => sameModelOption(e.option, selectedModel));
          if (eIdx >= 0) {
            modelIndex = i;
            effortIndex = eIdx;
            activeModelGroup = m;
            break;
          }
        }
        if (sameModelOption(m.defaultOption, selectedModel)) {
          modelIndex = i;
          activeModelGroup = m;
          break;
        }
      }
    }

    const efforts = activeModelGroup ? activeModelGroup.efforts : [];
    const activeEffort = effortIndex >= 0 ? efforts[effortIndex] : null;
    if (activeModelGroup && activeEffort) {
      lastEffortByModelGroup.set(activeModelGroup.id, activeEffort.key);
    }

    const baseLabel = activeModelGroup?.baseLabel
      || (selectedModel ? resolveBaseLabelFromOption(selectedModel) : '')
      || selected?.productLabel
      || selected?.rawText
      || '';
    const effortKey = activeEffort?.key || (selected?.effort ? normalizeEffortKeyToken(selected.effort) : null);
    const effortLabel = activeEffort?.label || (selected?.effort ? formatEffortShortName(selected.effort) : '');

    return {
      supported: true,
      ctx,
      selectedModel,
      currentGroupId: activeModelGroup?.id || null,
      baseLabel,
      effortKey,
      effortLabel,
      efforts,
      effortIndex,
      canStepUp: efforts.length >= 2 && effortIndex >= 0 && effortIndex < efforts.length - 1,
      canStepDown: efforts.length >= 2 && effortIndex > 0,
      models,
      modelIndex
    };
  }

  function pickPreferredOptionForModelGroup(targetGroup, preferredEffortKey = '') {
    if (!targetGroup) return { option: null, effortKey: '', effortLabel: '' };
    if (!Array.isArray(targetGroup.efforts) || targetGroup.efforts.length === 0) {
      return { option: targetGroup.defaultOption || null, effortKey: '', effortLabel: '' };
    }
    const candidates = [
      preferredEffortKey,
      lastEffortByModelGroup.get(targetGroup.id) || ''
    ].filter(Boolean);
    for (const want of candidates) {
      const wantNorm = normalizeEffortKeyToken(want);
      const hit = targetGroup.efforts.find(
        e => normalizeEffortKeyToken(e.key) === wantNorm || normalizeEffortKeyToken(e.label) === wantNorm
      );
      if (hit && hit.option) {
        return { option: hit.option, effortKey: hit.key, effortLabel: hit.label };
      }
    }
    const fallback = targetGroup.efforts.find(e => e.option && !e.disabled) || targetGroup.efforts[0];
    return {
      option: fallback?.option || targetGroup.defaultOption || null,
      effortKey: fallback?.key || '',
      effortLabel: fallback?.label || ''
    };
  }

  function applyHostSelectedOption(ctx, option, groupId = '', effortKey = '') {
    if (!ctx || typeof ctx.setSelectedModel !== 'function' || !option) return false;
    if (groupId && effortKey) lastEffortByModelGroup.set(groupId, effortKey);
    ctx.setSelectedModel(option);
    if (typeof renderModelQuota === 'function') {
      try { renderModelQuota(true); } catch {}
      try {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => { if (!state.disposed) renderModelQuota(true); });
        }
      } catch {}
      try {
        setTimeout(() => { if (!state.disposed) renderModelQuota(true); }, 80);
      } catch {}
    }
    return true;
  }

  function switchHostEffortStep(delta, opts = {}) {
    const info = inspectHostModelSwitcherState();
    if (!info.supported || !info.ctx) {
      return { ok: false, reason: 'unsupported' };
    }
    const { efforts, effortIndex, baseLabel, currentGroupId } = info;
    if (!efforts.length || efforts.length < 2 || effortIndex < 0) {
      return { ok: false, reason: 'no_efforts', modelLabel: baseLabel };
    }
    const step = delta >= 0 ? 1 : -1;
    let nextIdx = effortIndex + step;
    if (opts.wrap) {
      nextIdx = (effortIndex + step + efforts.length) % efforts.length;
    } else if (nextIdx >= efforts.length) {
      return {
        ok: false,
        reason: 'at_max',
        modelLabel: baseLabel,
        effortKey: efforts[effortIndex].key,
        effortLabel: efforts[effortIndex].label
      };
    } else if (nextIdx < 0) {
      return {
        ok: false,
        reason: 'at_min',
        modelLabel: baseLabel,
        effortKey: efforts[effortIndex].key,
        effortLabel: efforts[effortIndex].label
      };
    }
    const next = efforts[nextIdx];
    if (!next?.option) return { ok: false, reason: 'no_target' };
    applyHostSelectedOption(info.ctx, next.option, currentGroupId, next.key);
    return {
      ok: true,
      modelLabel: baseLabel,
      effortKey: next.key,
      effortLabel: next.label,
      index: nextIdx,
      total: efforts.length
    };
  }

  function cycleHostEffort() {
    return switchHostEffortStep(1, { wrap: true });
  }

  function switchHostModelStep(delta) {
    const info = inspectHostModelSwitcherState();
    if (!info.supported || !info.ctx) {
      return { ok: false, reason: 'unsupported' };
    }
    const { models, modelIndex, effortKey } = info;
    if (!models.length || models.length < 2) {
      return { ok: false, reason: 'no_models' };
    }
    const hiddenSet = typeof getHiddenModelsSet === 'function' ? getHiddenModelsSet() : null;
    const isHidden = (m) => Boolean(hiddenSet && hiddenSet.size > 0 && isModelGroupHidden(m, hiddenSet));
    const step = delta >= 0 ? 1 : -1;
    let targetGroup = null;
    if (modelIndex >= 0) {
      for (let offset = 1; offset < models.length; offset++) {
        const idx = (modelIndex + step * offset + models.length) % models.length;
        const candidate = models[idx];
        if (candidate && !isHidden(candidate)) {
          targetGroup = candidate;
          break;
        }
      }
      if (!targetGroup) {
        return { ok: false, reason: 'no_models' };
      }
    } else {
      const visible = models.filter(m => m && !isHidden(m));
      if (!visible.length) {
        return { ok: false, reason: 'no_models' };
      }
      targetGroup = step > 0 ? visible[0] : visible[visible.length - 1];
    }
    const remembered = lastEffortByModelGroup.get(targetGroup.id) || '';
    const picked = pickPreferredOptionForModelGroup(targetGroup, remembered || effortKey || '');
    if (!picked.option) return { ok: false, reason: 'no_target' };
    applyHostSelectedOption(info.ctx, picked.option, targetGroup.id, picked.effortKey);
    return {
      ok: true,
      modelId: targetGroup.id,
      modelLabel: targetGroup.baseLabel,
      effortKey: picked.effortKey,
      effortLabel: picked.effortLabel
    };
  }

  function switchHostModelPreset(preset) {
    if (!preset || typeof preset !== 'object') return { ok: false, reason: 'invalid_preset' };
    const info = inspectHostModelSwitcherState();
    if (!info.supported || !info.ctx) {
      return { ok: false, reason: 'unsupported' };
    }
    const wantId = String(preset.modelKey || '').trim().toLowerCase();
    const wantLabel = String(preset.modelLabel || '').trim().toLowerCase();
    const targetGroup = info.models.find(m =>
      (wantId && m.id.toLowerCase() === wantId) ||
      (wantLabel && m.baseLabel.toLowerCase() === wantLabel) ||
      (wantLabel && String(m.defaultOption?.label || '').trim().toLowerCase() === wantLabel)
    );
    if (!targetGroup) {
      return { ok: false, reason: 'model_not_found', modelLabel: preset.modelLabel || preset.modelKey || '' };
    }
    const wantEffort = String(preset.effortKey || '').trim();
    const picked = pickPreferredOptionForModelGroup(targetGroup, wantEffort || info.effortKey || '');
    if (!picked.option) {
      return { ok: false, reason: 'no_target', modelLabel: targetGroup.baseLabel };
    }
    applyHostSelectedOption(info.ctx, picked.option, targetGroup.id, picked.effortKey);
    return {
      ok: true,
      modelId: targetGroup.id,
      modelLabel: targetGroup.baseLabel,
      effortKey: picked.effortKey,
      effortLabel: picked.effortLabel
    };
  }

  // ---- 快捷键编解码、校验与跨平台展示 ----
  const CODE_TO_KEY_TOKEN = {
    ArrowUp: 'ArrowUp',
    ArrowDown: 'ArrowDown',
    ArrowLeft: 'ArrowLeft',
    ArrowRight: 'ArrowRight',
    Space: 'Space',
    Tab: 'Tab',
    Enter: 'Enter',
    Minus: 'Minus',
    Equal: 'Equal',
    BracketLeft: 'BracketLeft',
    BracketRight: 'BracketRight',
    Backslash: 'Backslash',
    Semicolon: 'Semicolon',
    Quote: 'Quote',
    Backquote: 'Backquote',
    Comma: 'Comma',
    Period: 'Period',
    Slash: 'Slash',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown'
  };
  const CHAR_TO_CODE_FALLBACK = {
    ' ': 'Space',
    '-': 'Minus',
    '=': 'Equal',
    '[': 'BracketLeft',
    ']': 'BracketRight',
    '\\': 'Backslash',
    ';': 'Semicolon',
    "'": 'Quote',
    '`': 'Backquote',
    ',': 'Comma',
    '.': 'Period',
    '/': 'Slash'
  };
  const KEY_TOKEN_DISPLAY_COMMON = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Space: 'Space',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Backquote: '`',
    Comma: ',',
    Period: '.',
    Slash: '/',
    PageUp: 'PgUp',
    PageDown: 'PgDn'
  };
  const PURE_MODIFIER_KEYS = new Set([
    'Meta', 'Control', 'Alt', 'Shift', 'CapsLock', 'OS',
    'MetaLeft', 'MetaRight', 'ControlLeft', 'ControlRight',
    'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight'
  ]);

  function extractCanonicalKeyToken(e) {
    const code = String(e?.code || '').trim();
    if (code) {
      if (/^Key[A-Z]$/.test(code)) return code;
      if (/^Digit[0-9]$/.test(code)) return code;
      if (/^F([1-9]|1[0-2])$/.test(code)) return code;
      if (CODE_TO_KEY_TOKEN[code]) return CODE_TO_KEY_TOKEN[code];
    }
    const key = String(e?.key || '').trim();
    if (!key) return '';
    if (/^[a-zA-Z]$/.test(key)) return `Key${key.toUpperCase()}`;
    if (/^[0-9]$/.test(key)) return `Digit${key}`;
    if (/^F([1-9]|1[0-2])$/i.test(key)) return key.toUpperCase();
    if (CODE_TO_KEY_TOKEN[key]) return CODE_TO_KEY_TOKEN[key];
    if (CHAR_TO_CODE_FALLBACK[key]) return CHAR_TO_CODE_FALLBACK[key];
    return '';
  }

  function isFunctionKeyToken(token) {
    return /^F([1-9]|1[0-2])$/.test(String(token || ''));
  }

  function normalizeShortcutCombo(raw) {
    if (typeof raw !== 'string') return '';
    const parts = raw.split('+').map(s => s.trim()).filter(Boolean);
    if (!parts.length) return '';
    let hasMeta = false;
    let hasCtrl = false;
    let hasAlt = false;
    let hasShift = false;
    let keyToken = '';
    for (const part of parts) {
      const low = part.toLowerCase();
      if (low === 'meta' || low === 'cmd' || low === 'command') hasMeta = true;
      else if (low === 'ctrl' || low === 'control') hasCtrl = true;
      else if (low === 'alt' || low === 'opt' || low === 'option') hasAlt = true;
      else if (low === 'shift') hasShift = true;
      else if (!keyToken) {
        keyToken = extractCanonicalKeyToken({ code: part, key: part });
      }
    }
    if (!keyToken) return '';
    if (!hasMeta && !hasCtrl && !hasAlt && !isFunctionKeyToken(keyToken)) return '';
    const out = [];
    if (hasMeta) out.push('Meta');
    if (hasCtrl) out.push('Ctrl');
    if (hasAlt) out.push('Alt');
    if (hasShift) out.push('Shift');
    out.push(keyToken);
    const combo = out.join('+');
    if (combo === 'Meta+KeyQ') return '';
    return combo;
  }

  function eventToShortcutCombo(e) {
    if (!e) return { combo: '', valid: false, reason: 'empty' };
    const rawKey = String(e.key || '');
    const rawCode = String(e.code || '');
    const hasMeta = Boolean(e.metaKey);
    const hasCtrl = Boolean(e.ctrlKey);
    const hasAlt = Boolean(e.altKey);
    const hasShift = Boolean(e.shiftKey);
    const anyMod = hasMeta || hasCtrl || hasAlt || hasShift;

    if (PURE_MODIFIER_KEYS.has(rawKey) || PURE_MODIFIER_KEYS.has(rawCode)) {
      return { combo: '', valid: false, reason: 'modifier_only' };
    }
    if (!anyMod && (rawKey === 'Escape' || rawCode === 'Escape')) {
      return { combo: '', valid: false, isCancel: true, reason: 'cancel' };
    }
    if (!anyMod && (rawKey === 'Backspace' || rawKey === 'Delete' || rawCode === 'Backspace' || rawCode === 'Delete')) {
      return { combo: '', valid: false, isClear: true, reason: 'clear' };
    }

    const token = extractCanonicalKeyToken(e);
    if (!token) {
      return { combo: '', valid: false, reason: 'unsupported_key' };
    }
    if (!hasMeta && !hasCtrl && !hasAlt && !isFunctionKeyToken(token)) {
      return { combo: '', valid: false, reason: 'need_modifier' };
    }
    const parts = [];
    if (hasMeta) parts.push('Meta');
    if (hasCtrl) parts.push('Ctrl');
    if (hasAlt) parts.push('Alt');
    if (hasShift) parts.push('Shift');
    parts.push(token);
    const combo = parts.join('+');
    if (combo === 'Meta+KeyQ') {
      return { combo: '', valid: false, reason: 'reserved' };
    }
    return { combo, valid: true, reason: '' };
  }

  function formatShortcutForDisplay(combo, macOverride = null) {
    const norm = normalizeShortcutCombo(combo);
    if (!norm) return '';
    const mac = macOverride === null ? isMacPlatform() : Boolean(macOverride);
    const parts = norm.split('+');
    const keyToken = parts.pop() || '';
    const keyDisp = /^Key([A-Z])$/.test(keyToken)
      ? keyToken.slice(3)
      : /^Digit([0-9])$/.test(keyToken)
        ? keyToken.slice(5)
        : (keyToken === 'Tab' && mac ? '⇥' : keyToken === 'Enter' && mac ? '↵' : (KEY_TOKEN_DISPLAY_COMMON[keyToken] || keyToken));

    if (mac) {
      const modOrder = ['Ctrl', 'Alt', 'Shift', 'Meta'];
      const modSym = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };
      const mods = modOrder.filter(m => parts.includes(m)).map(m => modSym[m]).join('');
      return `${mods}${keyDisp}`;
    }
    const modOrder = ['Ctrl', 'Alt', 'Shift', 'Meta'];
    const modLabel = { Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Win' };
    const mods = modOrder.filter(m => parts.includes(m)).map(m => modLabel[m]);
    return [...mods, keyDisp].join('+');
  }

  function createEmptyModelShortcutsConfig() {
    return {
      actions: {
        effortUp: '',
        effortDown: '',
        effortCycle: '',
        modelNext: '',
        modelPrev: ''
      },
      presets: []
    };
  }

  function sanitizeModelShortcutsConfig(raw) {
    const out = createEmptyModelShortcutsConfig();
    if (!raw || typeof raw !== 'object') return out;
    const seen = new Set();
    const rawActions = raw.actions && typeof raw.actions === 'object' ? raw.actions : {};
    for (const id of MODEL_SHORTCUT_ACTION_IDS) {
      const norm = normalizeShortcutCombo(rawActions[id] || '');
      if (norm && !seen.has(norm)) {
        out.actions[id] = norm;
        seen.add(norm);
      }
    }
    if (Array.isArray(raw.presets)) {
      let seq = 0;
      for (const item of raw.presets) {
        if (!item || typeof item !== 'object') continue;
        const modelKey = String(item.modelKey || '').trim();
        const modelLabel = String(item.modelLabel || modelKey || '').trim();
        if (!modelKey && !modelLabel) continue;
        const effortKey = String(item.effortKey || '').trim();
        const effortLabel = String(item.effortLabel || (effortKey ? formatEffortShortName(effortKey) : '')).trim();
        const rawShortcut = normalizeShortcutCombo(item.shortcut || '');
        const shortcut = (rawShortcut && !seen.has(rawShortcut)) ? rawShortcut : '';
        if (shortcut) seen.add(shortcut);
        const id = String(item.id || `preset_${++seq}`).trim();
        out.presets.push({ id, modelKey: modelKey || modelLabel, modelLabel, effortKey, effortLabel, shortcut });
        if (out.presets.length >= 20) break;
      }
    }
    return out;
  }

  function countConfiguredModelShortcuts(cfg) {
    if (!cfg || typeof cfg !== 'object') return 0;
    let count = 0;
    for (const id of MODEL_SHORTCUT_ACTION_IDS) {
      if (cfg.actions?.[id]) count++;
    }
    if (Array.isArray(cfg.presets)) {
      for (const p of cfg.presets) {
        if (p?.shortcut) count++;
      }
    }
    return count;
  }

  // =========================================================================
  // 左下角当前模型额度模块：独立 Shadow DOM 宿主、侧栏流式停靠/收起记忆、双同心环与持久化
  // =========================================================================
  const QUOTA_DOT_OUTER_CIRC = 2 * Math.PI * 7.75;
  const QUOTA_DOT_INNER_CIRC = 2 * Math.PI * 4.35;
  const QUOTA_WINDOW_I18N_MAP = {
    '5h': 'quota.window.5h',
    '5_hour': 'quota.window.5h',
    '5 hours': 'quota.window.5h',
    daily: 'quota.window.daily',
    day: 'quota.window.daily',
    '24h': 'quota.window.daily',
    weekly: 'quota.window.weekly',
    week: 'quota.window.weekly',
    '7d': 'quota.window.weekly'
  };

  var quotaHost = document.createElement('div');
  quotaHost.id = 'ag-model-quota-host';
  quotaHost.setAttribute('data-dock', 'sidebar');
  quotaHost.hidden = true;
  var quotaShadow = quotaHost.attachShadow({ mode: 'open' });
  quotaShadow.innerHTML = `<style>
    :host{
      display:block;flex-shrink:0;width:100%;box-sizing:border-box;
      -webkit-app-region:no-drag;user-select:none;
      --ag-quota-bg:var(--ag-custom-panel-bg,rgba(255,255,255,0.035));
      --ag-quota-fixed-bg:var(--ag-custom-panel-bg,rgba(24,24,27,0.88));
      --ag-quota-border:rgba(255,255,255,0.09);
      --ag-quota-border-hover:rgba(255,255,255,0.16);
      --ag-quota-text:#ececef;
      --ag-quota-sub:#a1a1aa;
      --ag-quota-muted:#71717a;
      --ag-quota-track:rgba(255,255,255,0.10);
      --ag-quota-dot-track:rgba(255,255,255,0.16);
      --ag-quota-fill:linear-gradient(90deg,#8b5cf6,#a78bfa);
      --ag-quota-5h-fill:linear-gradient(90deg,#6366f1,#818cf8);
      --ag-quota-warn:#f59e0b;
      --ag-quota-warn-bar:linear-gradient(90deg,#d97706,#f59e0b);
      --ag-quota-danger:#ef4444;
      --ag-quota-danger-bar:linear-gradient(90deg,#dc2626,#ef4444);
      --ag-quota-accent-solid:#a78bfa;
      --ag-quota-5h-solid:#818cf8;
      --ag-quota-btn-hover:rgba(255,255,255,0.09);
      --ag-quota-shadow:0 8px 24px rgba(0,0,0,0.36),0 1px 4px rgba(0,0,0,0.22);
      color-scheme:dark;
    }
    :host([hidden]){display:none!important}
    :host([data-dock="sidebar"]){padding:4px 8px 6px}
    :host([data-dock="sidebar"][data-minimized="true"]){padding:2px 10px 6px}
    :host([data-dock="fixed"]){
      position:fixed;left:12px;bottom:12px;z-index:2147482000;
      width:222px;max-width:calc(100vw - 24px);
    }
    :host([data-dock="fixed"][data-minimized="true"]){width:auto}
    :host([data-theme="light"]),
    :host([data-panel-tone="light"]){
      --ag-quota-bg:var(--ag-custom-panel-bg,rgba(0,0,0,0.028));
      --ag-quota-fixed-bg:var(--ag-custom-panel-bg,rgba(255,255,255,0.92));
      --ag-quota-border:rgba(0,0,0,0.09);
      --ag-quota-border-hover:rgba(0,0,0,0.16);
      --ag-quota-text:#18181b;
      --ag-quota-sub:#52525b;
      --ag-quota-muted:#71717a;
      --ag-quota-track:rgba(0,0,0,0.08);
      --ag-quota-dot-track:rgba(0,0,0,0.13);
      --ag-quota-fill:linear-gradient(90deg,#7c3aed,#8b5cf6);
      --ag-quota-5h-fill:linear-gradient(90deg,#4f46e5,#6366f1);
      --ag-quota-warn:#d97706;
      --ag-quota-warn-bar:linear-gradient(90deg,#b45309,#f59e0b);
      --ag-quota-danger:#dc2626;
      --ag-quota-danger-bar:linear-gradient(90deg,#b91c1c,#ef4444);
      --ag-quota-accent-solid:#7c3aed;
      --ag-quota-5h-solid:#6366f1;
      --ag-quota-btn-hover:rgba(0,0,0,0.07);
      --ag-quota-shadow:0 6px 20px rgba(0,0,0,0.12),0 1px 3px rgba(0,0,0,0.06);
      color-scheme:light;
    }
    .sr-only{
      position:absolute!important;width:1px!important;height:1px!important;
      padding:0!important;margin:-1px!important;overflow:hidden!important;
      clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important;
    }
    #model-quota{
      box-sizing:border-box;width:100%;padding:7px 9px 8px;
      border:1px solid var(--ag-quota-border);border-radius:10px;
      background:var(--ag-quota-bg);color:var(--ag-quota-text);
      font:11px/1.3 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;
      transition:border-color .16s ease,background-color .16s ease;
    }
    #model-quota[hidden]{display:none!important}
    #model-quota:hover{border-color:var(--ag-quota-border-hover)}
    :host([data-dock="fixed"]) #model-quota{
      background:var(--ag-quota-fixed-bg);
      backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
      box-shadow:var(--ag-quota-shadow);
    }
    .model-quota-header{display:flex;flex-direction:column;gap:4px}
    .model-quota-title-row{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:18px}
    #model-quota-label{
      min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
      font-size:11.5px;font-weight:600;letter-spacing:-0.015em;color:var(--ag-quota-text);
    }
    .model-quota-actions{flex-shrink:0;display:inline-flex;align-items:center;gap:2px}
    .model-quota-actions .quota-icon-btn:not(#model-quota-display-mode){opacity:0.55}
    #model-quota:hover .quota-icon-btn,.model-quota-actions .quota-icon-btn:not(#model-quota-display-mode):focus-visible,#model-quota-shortcuts-btn[aria-expanded="true"],#model-quota-shortcuts-btn[data-has-shortcuts="true"],#model-quota-accounts-btn[aria-expanded="true"],#model-quota-accounts-btn[data-has-accounts="true"]{opacity:1}
    .quota-icon-btn{
      position:relative;display:inline-flex;align-items:center;justify-content:center;
      width:18px;height:18px;padding:0;border:0;border-radius:5px;
      background:transparent;color:var(--ag-quota-sub);cursor:pointer;
      transition:background-color .14s ease,color .14s ease;
    }
    #model-quota-display-mode{width:auto;min-width:28px;padding:0 4px;font:inherit;font-size:10px;white-space:nowrap}
    .quota-icon-btn[hidden]{display:none!important}
    .quota-icon-btn:hover,#model-quota-shortcuts-btn[aria-expanded="true"],#model-quota-accounts-btn[aria-expanded="true"]{background:var(--ag-quota-btn-hover);color:var(--ag-quota-text)}
    .quota-icon-btn svg{width:13px;height:13px;display:block;transition:transform .16s ease}
    #model-quota-toggle-5h[aria-pressed="false"] svg{transform:rotate(180deg)}
    .quota-5h-alert-dot{
      position:absolute;top:2px;right:2px;width:4px;height:4px;border-radius:999px;
      background:var(--ag-quota-warn);pointer-events:none;
    }
    .quota-5h-alert-dot[hidden]{display:none!important}
    .quota-5h-alert-dot[data-level="danger"]{background:var(--ag-quota-danger)}
    .quota-shortcuts-dot{
      position:absolute;top:2px;right:2px;width:4px;height:4px;border-radius:999px;
      background:var(--ag-quota-accent-solid);pointer-events:none;
    }
    .quota-shortcuts-dot[hidden]{display:none!important}
    .model-quota-effort-bar{
      display:flex;align-items:center;justify-content:space-between;gap:4px;
      min-height:20px;padding:1px 2px 1px 6px;border-radius:6px;
      background:rgba(255,255,255,0.04);border:1px solid var(--ag-quota-border);
    }
    :host([data-theme="light"]) .model-quota-effort-bar,
    :host([data-panel-tone="light"]) .model-quota-effort-bar{
      background:rgba(0,0,0,0.032);
    }
    .model-quota-effort-bar[hidden]{display:none!important}
    .quota-effort-pill{
      flex:1 1 auto;min-width:0;display:inline-flex;align-items:center;gap:5px;
      height:18px;padding:0 2px 0 0;border:0;border-radius:4px;
      background:transparent;color:var(--ag-quota-text);font:inherit;font-size:10.5px;
      cursor:pointer;text-align:left;transition:color .14s ease;
    }
    .quota-effort-pill:disabled{cursor:default;opacity:0.85}
    .quota-effort-pill:not(:disabled):hover .quota-effort-value{color:var(--ag-quota-accent-solid)}
    .quota-effort-dots{display:inline-flex;align-items:flex-end;gap:1.5px;flex-shrink:0;height:9px}
    .quota-effort-dots[hidden]{display:none!important}
    .quota-effort-dot-bar{
      width:2px;border-radius:1px;background:var(--ag-quota-track);
      transition:background-color .14s ease;
    }
    .quota-effort-dot-bar.is-on{background:var(--ag-quota-accent-solid)}
    .quota-effort-prefix{color:var(--ag-quota-muted);font-size:10px;flex-shrink:0}
    .quota-effort-value{
      min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
      font-weight:600;color:var(--ag-quota-text);
    }
    .quota-effort-stepper{
      flex-shrink:0;display:inline-flex;align-items:center;gap:1px;
    }
    .quota-effort-stepper[hidden]{display:none!important}
    .quota-effort-step-btn{
      display:inline-flex;align-items:center;justify-content:center;
      width:18px;height:16px;padding:0;border:0;border-radius:4px;
      background:transparent;color:var(--ag-quota-sub);cursor:pointer;
      transition:background-color .12s ease,color .12s ease,opacity .12s ease;
    }
    .quota-effort-step-btn:not(:disabled):hover{background:var(--ag-quota-btn-hover);color:var(--ag-quota-text)}
    .quota-effort-step-btn:not(:disabled):active{transform:scale(0.92)}
    .quota-effort-step-btn:disabled{opacity:0.28;cursor:not-allowed}
    .quota-effort-step-btn svg{width:11px;height:11px;display:block}
    .quota-row{margin-top:6px}
    .quota-row[hidden]{display:none!important}
    .quota-row-5h{margin-top:7px}
    .quota-row-meta{display:flex;align-items:baseline;justify-content:space-between;gap:6px;font-size:10.5px;line-height:1.2}
    .quota-row-left{min-width:0;display:flex;align-items:baseline;gap:4px;overflow:hidden;white-space:nowrap}
    .quota-row-title{flex-shrink:0;color:var(--ag-quota-sub);font-weight:500}
    .quota-row-reset{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ag-quota-muted);font-size:10px}
    .quota-row-reset[hidden]{display:none!important}
    .quota-row-pct{flex-shrink:0;font-variant-numeric:tabular-nums;color:var(--ag-quota-sub);font-weight:500}
    .quota-row[data-state="warn"] .quota-row-pct{color:var(--ag-quota-warn);font-weight:600}
    .quota-row[data-state="danger"] .quota-row-pct{color:var(--ag-quota-danger);font-weight:600}
    .quota-track{position:relative;width:100%;height:4px;margin-top:4px;overflow:hidden;border-radius:999px;background:var(--ag-quota-track)}
    .quota-row-5h .quota-track{height:3px}
    .quota-fill{height:100%;width:0%;border-radius:999px;background:var(--ag-quota-fill);transition:width .28s cubic-bezier(0.22,1,0.36,1),background .16s ease}
    .quota-row-5h .quota-fill{background:var(--ag-quota-5h-fill)}
    .quota-row[data-state="warn"] .quota-fill{background:var(--ag-quota-warn-bar)}
    .quota-row[data-state="danger"] .quota-fill{background:var(--ag-quota-danger-bar)}
    #model-quota-dot{
      display:inline-flex;align-items:center;justify-content:center;
      width:26px;height:26px;padding:0;border:1px solid var(--ag-quota-border);
      border-radius:999px;background:var(--ag-quota-bg);cursor:pointer;
      transition:transform .15s ease,border-color .15s ease,background-color .15s ease;
    }
    #model-quota-dot[hidden]{display:none!important}
    :host([data-dock="fixed"]) #model-quota-dot{
      background:var(--ag-quota-fixed-bg);
      backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
      box-shadow:var(--ag-quota-shadow);
    }
    #model-quota-dot:hover{transform:scale(1.08);border-color:var(--ag-quota-border-hover)}
    #model-quota-dot svg{width:20px;height:20px;display:block}
    .quota-dot-track{stroke:var(--ag-quota-dot-track);fill:none}
    .quota-dot-track-outer{stroke-width:2.1}
    .quota-dot-track-inner{stroke-width:2}
    .quota-dot-track[hidden],.quota-dot-ring[hidden]{display:none!important}
    .quota-dot-ring{fill:none;stroke-linecap:round;transition:stroke-dasharray .24s ease,stroke .16s ease,stroke-opacity .16s ease}
    .quota-dot-ring-outer{stroke:var(--ag-quota-accent-solid);stroke-width:2.1}
    .quota-dot-ring-inner{stroke:var(--ag-quota-5h-solid);stroke-width:2}
    .quota-dot-ring[data-state="warn"]{stroke:var(--ag-quota-warn)}
    .quota-dot-ring[data-state="danger"]{stroke:var(--ag-quota-danger)}
    .quota-dot-ring[data-state="unknown"]{stroke:var(--ag-quota-muted)}
    .quota-local-share{
      display:block;width:100%;margin-top:6px;padding:0;border:0;border-radius:4px;
      background:transparent;color:var(--ag-quota-sub);font:inherit;line-height:1.2;
      cursor:pointer;text-align:left;box-sizing:border-box;
      transition:color .14s ease,opacity .14s ease;
    }
    .quota-local-share[hidden]{display:none!important}
    .quota-local-share-meta{display:flex;align-items:baseline;justify-content:space-between;gap:6px;width:100%;font-size:10.5px;line-height:1.2}
    .quota-local-share-label{color:var(--ag-quota-sub);font-weight:500;transition:color .14s ease}
    .quota-local-share-pct{flex-shrink:0;font-variant-numeric:tabular-nums;color:var(--ag-quota-sub);font-weight:500;transition:color .14s ease}
    .quota-local-share:hover .quota-local-share-label,
    .quota-local-share:hover .quota-local-share-pct{color:var(--ag-quota-text)}
    .quota-local-share[data-alert="warn"] .quota-local-share-label,
    .quota-local-share[data-alert="warn"] .quota-local-share-pct{color:var(--ag-quota-warn);font-weight:600}
    .quota-local-share[data-alert="danger"] .quota-local-share-label,
    .quota-local-share[data-alert="danger"] .quota-local-share-pct{color:var(--ag-quota-danger);font-weight:600}
    .quota-local-share-track{position:relative;display:block;width:100%;height:3px;margin-top:4px;border-radius:999px;background:var(--ag-quota-track);overflow:hidden}
    .quota-local-share-fill{display:block;height:100%;width:0%;border-radius:999px;background:linear-gradient(90deg,rgba(56,189,248,0.72),rgba(125,211,252,0.88));transition:width .28s cubic-bezier(0.22,1,0.36,1),background .16s ease}
    :host([data-theme="light"]) .quota-local-share-fill,
    :host([data-panel-tone="light"]) .quota-local-share-fill{background:linear-gradient(90deg,rgba(2,132,199,0.72),rgba(14,165,233,0.85))}
    .quota-local-share[data-alert="warn"] .quota-local-share-fill{background:var(--ag-quota-warn-bar)}
    .quota-local-share[data-alert="danger"] .quota-local-share-fill{background:var(--ag-quota-danger-bar)}
    .quota-local-share-mark{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,0.45);pointer-events:none}
    :host([data-theme="light"]) .quota-local-share-mark,
    :host([data-panel-tone="light"]) .quota-local-share-mark{background:rgba(0,0,0,0.35)}
    .quota-local-share-mark[hidden]{display:none!important}
  </style>
  <button id="model-quota-dot" type="button" hidden aria-label="展开模型额度">
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle id="model-quota-dot-outer-track" class="quota-dot-track quota-dot-track-outer" cx="10" cy="10" r="7.75"></circle>
      <circle id="model-quota-dot-outer-ring" class="quota-dot-ring quota-dot-ring-outer" cx="10" cy="10" r="7.75" transform="rotate(-90 10 10)" stroke-dasharray="0 48.69" stroke-opacity="0" data-state="unknown"></circle>
      <circle id="model-quota-dot-inner-track" class="quota-dot-track quota-dot-track-inner" cx="10" cy="10" r="4.35" hidden></circle>
      <circle id="model-quota-dot-inner-ring" class="quota-dot-ring quota-dot-ring-inner" cx="10" cy="10" r="4.35" transform="rotate(-90 10 10)" stroke-dasharray="0 27.33" stroke-opacity="0" data-state="unknown" hidden></circle>
    </svg>
  </button>
  <div id="model-quota">
    <div class="model-quota-header">
      <div class="model-quota-title-row">
        <span id="model-quota-label"></span>
        <span class="model-quota-actions">
          <button id="model-quota-display-mode" class="quota-icon-btn" type="button"></button>
          <button id="model-quota-accounts-btn" class="quota-icon-btn" type="button" hidden aria-expanded="false" aria-haspopup="dialog" data-has-accounts="false">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="8" cy="5.25" r="2.6"></circle>
              <path d="M2.75 13.5c.8-2.3 2.75-3.5 5.25-3.5s4.45 1.2 5.25 3.5"></path>
            </svg>
          </button>
          <button id="model-quota-shortcuts-btn" class="quota-icon-btn" type="button" aria-expanded="false" aria-haspopup="dialog" data-has-shortcuts="false">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="1.75" y="3.5" width="12.5" height="9" rx="1.8"></rect>
              <path d="M4.25 6.5h1M7.5 6.5h1M10.75 6.5h1M4.75 9.5h6.5"></path>
            </svg>
            <span id="model-quota-shortcuts-dot" class="quota-shortcuts-dot" hidden></span>
          </button>
          <button id="model-quota-toggle-5h" class="quota-icon-btn" type="button" hidden aria-pressed="true">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6.5L8 10l3.5-3.5"></path></svg>
            <span id="model-quota-5h-alert-dot" class="quota-5h-alert-dot" hidden></span>
          </button>
          <button id="model-quota-minimize" class="quota-icon-btn" type="button">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4.5 8h7"></path></svg>
          </button>
        </span>
      </div>
      <div id="model-quota-effort-bar" class="model-quota-effort-bar" hidden>
        <button id="model-quota-effort-pill" class="quota-effort-pill" type="button">
          <span id="model-quota-effort-dots" class="quota-effort-dots" hidden aria-hidden="true"></span>
          <span id="model-quota-effort-prefix" class="quota-effort-prefix">Effort</span>
          <span id="model-quota-effort-value" class="quota-effort-value"></span>
        </button>
        <span id="model-quota-effort-stepper" class="quota-effort-stepper" role="group" hidden>
          <button id="model-quota-effort-down" class="quota-effort-step-btn" type="button">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"></path></svg>
          </button>
          <button id="model-quota-effort-up" class="quota-effort-step-btn" type="button">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l4-4 4 4"></path></svg>
          </button>
        </span>
      </div>
    </div>
    <span id="model-quota-description" class="sr-only" data-i18n="quota.label">模型额度用量</span>
    <div id="model-quota-row-primary" class="quota-row" data-state="normal">
      <div class="quota-row-meta">
        <span class="quota-row-left">
          <span id="model-quota-primary-title" class="quota-row-title"></span>
          <span id="model-quota-primary-reset" class="quota-row-reset" hidden></span>
        </span>
        <span id="model-quota-amount" class="quota-row-pct"></span>
      </div>
      <div id="model-quota-progress" class="quota-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-labelledby="model-quota-label model-quota-description" aria-describedby="model-quota-amount"><div id="model-quota-progress-fill" class="quota-fill"></div></div>
    </div>
    <button id="model-quota-local-share" class="quota-local-share" type="button" hidden data-alert="none">
      <span class="quota-local-share-meta">
        <span id="model-quota-local-share-label" class="quota-local-share-label"></span>
        <span id="model-quota-local-share-text" class="quota-local-share-pct"></span>
      </span>
      <span class="quota-local-share-track" aria-hidden="true">
        <span id="model-quota-local-share-fill" class="quota-local-share-fill"></span>
        <span id="model-quota-local-share-mark" class="quota-local-share-mark" hidden></span>
      </span>
    </button>
    <div id="model-quota-row-5h" class="quota-row quota-row-5h" data-state="normal" hidden>
      <div class="quota-row-meta">
        <span class="quota-row-left">
          <span id="model-quota-5h-title" class="quota-row-title"></span>
          <span id="model-quota-5h-reset" class="quota-row-reset" hidden></span>
        </span>
        <span id="model-quota-5h-amount" class="quota-row-pct"></span>
      </div>
      <div id="model-quota-5h-progress" class="quota-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-labelledby="model-quota-label model-quota-5h-title" aria-describedby="model-quota-5h-amount"><div id="model-quota-5h-progress-fill" class="quota-fill"></div></div>
    </div>
  </div>`;

  // 独立浮层宿主（挂载在 document.body，避免被侧边栏 overflow:hidden 或 transform 裁切）
  var shortcutsHost = document.createElement('div');
  shortcutsHost.id = 'ag-model-shortcuts-host';
  var shortcutsShadow = shortcutsHost.attachShadow({ mode: 'open' });
  shortcutsShadow.innerHTML = `<style>
    :host{
      position:fixed;left:0;top:0;width:0;height:0;z-index:2147482500;
      -webkit-app-region:no-drag;user-select:none;
      --ag-ms-bg:var(--ag-custom-panel-bg,rgba(24,24,27,0.96));
      --ag-ms-card:rgba(255,255,255,0.045);
      --ag-ms-border:rgba(255,255,255,0.12);
      --ag-ms-border-subtle:rgba(255,255,255,0.08);
      --ag-ms-text:#ececef;
      --ag-ms-sub:#a1a1aa;
      --ag-ms-muted:#71717a;
      --ag-ms-accent:#a78bfa;
      --ag-ms-accent-bg:rgba(167,139,250,0.16);
      --ag-ms-btn-hover:rgba(255,255,255,0.09);
      --ag-ms-warn:#f59e0b;
      --ag-ms-shadow:0 12px 32px rgba(0,0,0,0.45),0 2px 8px rgba(0,0,0,0.28);
      color-scheme:dark;
    }
    :host([data-theme="light"]),
    :host([data-panel-tone="light"]){
      --ag-ms-bg:var(--ag-custom-panel-bg,rgba(255,255,255,0.97));
      --ag-ms-card:rgba(0,0,0,0.03);
      --ag-ms-border:rgba(0,0,0,0.12);
      --ag-ms-border-subtle:rgba(0,0,0,0.07);
      --ag-ms-text:#18181b;
      --ag-ms-sub:#52525b;
      --ag-ms-muted:#71717a;
      --ag-ms-accent:#7c3aed;
      --ag-ms-accent-bg:rgba(124,58,237,0.12);
      --ag-ms-btn-hover:rgba(0,0,0,0.07);
      --ag-ms-warn:#d97706;
      --ag-ms-shadow:0 12px 30px rgba(0,0,0,0.14),0 2px 8px rgba(0,0,0,0.08);
      color-scheme:light;
    }
    [popover]{
      inset:auto;
      margin:0;
      padding:0;
      color:inherit;
    }
    [popover]::backdrop{
      background:transparent;
      pointer-events:none;
    }
    @supports selector(:popover-open){
      #model-shortcuts-popover[popover]:not(:popover-open){
        display:none!important;
      }
    }
    #model-shortcuts-popover{
      position:fixed;left:12px;bottom:12px;width:296px;max-width:calc(100vw - 24px);
      max-height:min(460px,calc(100vh - 24px));display:flex;flex-direction:column;
      border:1px solid var(--ag-ms-border);border-radius:11px;
      background:var(--ag-ms-bg);color:var(--ag-ms-text);
      backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
      box-shadow:var(--ag-ms-shadow);overflow:hidden;
      font:11.5px/1.35 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;
    }
    #model-shortcuts-popover[hidden]{display:none!important}
    .ms-header{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:9px 11px 8px;border-bottom:1px solid var(--ag-ms-border-subtle);
    }
    .ms-title{font-size:12px;font-weight:600;color:var(--ag-ms-text)}
    .ms-close-btn{
      display:inline-flex;align-items:center;justify-content:center;
      width:20px;height:20px;padding:0;border:0;border-radius:5px;
      background:transparent;color:var(--ag-ms-sub);font-size:14px;line-height:1;cursor:pointer;
    }
    .ms-close-btn:hover{background:var(--ag-ms-btn-hover);color:var(--ag-ms-text)}
    .ms-body{padding:8px 11px;overflow-y:auto;display:flex;flex-direction:column;gap:10px}
    .ms-section{display:flex;flex-direction:column;gap:5px}
    .ms-section-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
    .ms-section-title{font-size:10.5px;font-weight:600;color:var(--ag-ms-sub);letter-spacing:0.01em}
    .ms-list{display:flex;flex-direction:column;gap:4px}
    .ms-row{
      display:flex;align-items:center;justify-content:space-between;gap:6px;
      padding:4px 6px;border-radius:7px;background:var(--ag-ms-card);
      border:1px solid transparent;transition:border-color .14s ease;
    }
    .ms-row.is-recording{border-color:var(--ag-ms-accent);background:var(--ag-ms-accent-bg)}
    .ms-row-label{
      min-width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
      font-size:11px;color:var(--ag-ms-text);
    }
    .ms-row-sub{color:var(--ag-ms-muted);font-size:10px;margin-left:4px}
    .ms-row-controls{flex-shrink:0;display:inline-flex;align-items:center;gap:3px}
    .ms-key-btn{
      min-width:58px;max-width:128px;height:21px;padding:0 7px;
      border:1px dashed var(--ag-ms-border);border-radius:5px;
      background:transparent;color:var(--ag-ms-muted);cursor:pointer;
      font:inherit;font-size:10.5px;font-weight:500;white-space:nowrap;
      overflow:hidden;text-overflow:ellipsis;
      transition:border-color .14s ease,background-color .14s ease,color .14s ease;
    }
    .ms-key-btn:hover{border-color:var(--ag-ms-accent);color:var(--ag-ms-text);background:var(--ag-ms-btn-hover)}
    .ms-key-btn.is-bound{
      border-style:solid;border-color:var(--ag-ms-border);
      background:var(--ag-ms-btn-hover);color:var(--ag-ms-text);
      font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
    }
    .ms-key-btn.is-recording{
      border-style:solid;border-color:var(--ag-ms-accent);
      background:var(--ag-ms-accent-bg);color:var(--ag-ms-accent);
      font-family:inherit;
    }
    .ms-mini-btn{
      display:inline-flex;align-items:center;justify-content:center;
      width:18px;height:18px;padding:0;border:0;border-radius:4px;
      background:transparent;color:var(--ag-ms-muted);font-size:12px;line-height:1;cursor:pointer;
    }
    .ms-mini-btn:hover{background:var(--ag-ms-btn-hover);color:var(--ag-ms-text)}
    .ms-mini-btn[hidden]{display:none!important}
    .ms-link-btn{
      padding:2px 6px;border:1px solid var(--ag-ms-border);border-radius:5px;
      background:transparent;color:var(--ag-ms-sub);font:inherit;font-size:10.5px;cursor:pointer;
      transition:background-color .14s ease,color .14s ease,border-color .14s ease;
    }
    .ms-link-btn:hover{background:var(--ag-ms-btn-hover);color:var(--ag-ms-text);border-color:var(--ag-ms-accent)}
    .ms-link-btn[hidden]{display:none!important}
    .ms-empty{font-size:10.5px;color:var(--ag-ms-muted);padding:3px 2px}
    .ms-add-form{
      display:flex;flex-direction:column;gap:6px;padding:7px 8px;
      border-radius:7px;background:var(--ag-ms-card);border:1px solid var(--ag-ms-border-subtle);
    }
    .ms-add-form[hidden]{display:none!important}
    .ms-form-row{display:flex;align-items:center;gap:6px}
    .ms-select{
      flex:1 1 auto;min-width:0;height:24px;padding:0 6px;border-radius:5px;
      border:1px solid var(--ag-ms-border);background:var(--ag-ms-bg);color:var(--ag-ms-text);
      font:inherit;font-size:11px;outline:none;
    }
    .ms-select[hidden]{display:none!important}
    .ms-select:focus{border-color:var(--ag-ms-accent)}
    .ms-form-actions{display:flex;justify-content:flex-end;gap:5px}
    .ms-btn-primary{
      padding:2px 9px;border:0;border-radius:5px;background:var(--ag-ms-accent);color:#fff;
      font:inherit;font-size:10.5px;font-weight:600;cursor:pointer;
    }
    .ms-btn-primary:hover{filter:brightness(1.08)}
    .ms-btn-primary:disabled{opacity:0.45;cursor:not-allowed}
    .ms-status{
      font-size:10.5px;line-height:1.35;padding:5px 7px;border-radius:6px;
      background:var(--ag-ms-accent-bg);color:var(--ag-ms-text);
    }
    .ms-status[hidden]{display:none!important}
    .ms-status[data-tone="warn"]{color:var(--ag-ms-warn)}
    .ms-footer{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:7px 11px 8px;border-top:1px solid var(--ag-ms-border-subtle);
    }
    .ms-footer-hint{font-size:10px;color:var(--ag-ms-muted);min-width:0}
    #model-switch-toast{
      position:fixed;left:14px;bottom:48px;pointer-events:none;
      padding:5px 10px;border-radius:8px;border:1px solid var(--ag-ms-border);
      background:var(--ag-ms-bg);color:var(--ag-ms-text);
      backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
      box-shadow:var(--ag-ms-shadow);font:600 11px/1.3 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
      white-space:nowrap;max-width:calc(100vw - 28px);overflow:hidden;text-overflow:ellipsis;
    }
    #model-switch-toast[hidden]{display:none!important}
  </style>
  <div id="model-shortcuts-popover" popover="manual" hidden role="dialog" aria-label="快捷切换设置">
    <div class="ms-header">
      <span id="ms-title" class="ms-title" data-i18n="quota.shortcuts.title">快捷切换设置</span>
      <button id="ms-close" class="ms-close-btn" type="button" aria-label="关闭">×</button>
    </div>
    <div class="ms-body">
      <div class="ms-section">
        <div class="ms-section-head">
          <span id="ms-actions-heading" class="ms-section-title" data-i18n="quota.shortcuts.actionsTitle">快速切换动作</span>
        </div>
        <div id="ms-actions-list" class="ms-list"></div>
      </div>
      <div class="ms-section">
        <div class="ms-section-head">
          <span id="ms-presets-heading" class="ms-section-title" data-i18n="quota.shortcuts.presetsTitle">直达模型 / 档位</span>
          <button id="ms-btn-add-preset" class="ms-link-btn" type="button" data-i18n="quota.shortcuts.addPreset">+ 添加</button>
        </div>
        <div id="ms-add-preset-form" class="ms-add-form" hidden>
          <div class="ms-form-row">
            <select id="ms-preset-model" class="ms-select" aria-label="选择模型"></select>
            <select id="ms-preset-effort" class="ms-select" aria-label="选择思考档位" hidden></select>
          </div>
          <div class="ms-form-actions">
            <button id="ms-preset-cancel" class="ms-link-btn" type="button" data-i18n="quota.shortcuts.cancel">取消</button>
            <button id="ms-preset-confirm" class="ms-btn-primary" type="button" data-i18n="quota.shortcuts.confirmAdd">添加</button>
          </div>
        </div>
        <div id="ms-presets-list" class="ms-list"></div>
      </div>
      <div id="ms-status-note" class="ms-status" hidden></div>
    </div>
    <div class="ms-footer">
      <span id="ms-footer-hint" class="ms-footer-hint" data-i18n="quota.shortcuts.footerHint">默认为空，点击按钮录入组合键</span>
      <button id="ms-btn-clear-all" class="ms-link-btn" type="button" hidden data-i18n="quota.shortcuts.clearAll">全部清空</button>
    </div>
  </div>
  <div id="model-switch-toast" hidden role="status" aria-live="polite"></div>`;

  const qEl = id => quotaShadow.getElementById(id);
  const msEl = id => shortcutsShadow.getElementById(id);
  const qDom = {
    card: qEl('model-quota'),
    dotBtn: qEl('model-quota-dot'),
    dotOuterRing: qEl('model-quota-dot-outer-ring'),
    dotInnerTrack: qEl('model-quota-dot-inner-track'),
    dotInnerRing: qEl('model-quota-dot-inner-ring'),
    label: qEl('model-quota-label'),
    displayModeBtn: qEl('model-quota-display-mode'),
    accountsBtn: qEl('model-quota-accounts-btn'),
    shortcutsBtn: qEl('model-quota-shortcuts-btn'),
    shortcutsDot: qEl('model-quota-shortcuts-dot'),
    toggle5hBtn: qEl('model-quota-toggle-5h'),
    alertDot5h: qEl('model-quota-5h-alert-dot'),
    minimizeBtn: qEl('model-quota-minimize'),
    effortBar: qEl('model-quota-effort-bar'),
    effortPill: qEl('model-quota-effort-pill'),
    effortDots: qEl('model-quota-effort-dots'),
    effortPrefix: qEl('model-quota-effort-prefix'),
    effortValue: qEl('model-quota-effort-value'),
    effortStepper: qEl('model-quota-effort-stepper'),
    effortDownBtn: qEl('model-quota-effort-down'),
    effortUpBtn: qEl('model-quota-effort-up'),
    primary: {
      row: qEl('model-quota-row-primary'),
      title: qEl('model-quota-primary-title'),
      reset: qEl('model-quota-primary-reset'),
      amount: qEl('model-quota-amount'),
      progress: qEl('model-quota-progress'),
      fill: qEl('model-quota-progress-fill')
    },
    fiveHour: {
      row: qEl('model-quota-row-5h'),
      title: qEl('model-quota-5h-title'),
      reset: qEl('model-quota-5h-reset'),
      amount: qEl('model-quota-5h-amount'),
      progress: qEl('model-quota-5h-progress'),
      fill: qEl('model-quota-5h-progress-fill')
    },
    localShareBtn: qEl('model-quota-local-share'),
    localShareLabel: qEl('model-quota-local-share-label'),
    localShareText: qEl('model-quota-local-share-text'),
    localShareFill: qEl('model-quota-local-share-fill'),
    localShareMark: qEl('model-quota-local-share-mark')
  };
  qDom.localShareBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    showPanel('tokens');
  });
  const msDom = {
    popover: msEl('model-shortcuts-popover'),
    title: msEl('ms-title'),
    closeBtn: msEl('ms-close'),
    actionsList: msEl('ms-actions-list'),
    presetsList: msEl('ms-presets-list'),
    addPresetBtn: msEl('ms-btn-add-preset'),
    addForm: msEl('ms-add-preset-form'),
    presetModelSelect: msEl('ms-preset-model'),
    presetEffortSelect: msEl('ms-preset-effort'),
    presetCancelBtn: msEl('ms-preset-cancel'),
    presetConfirmBtn: msEl('ms-preset-confirm'),
    statusNote: msEl('ms-status-note'),
    footerHint: msEl('ms-footer-hint'),
    clearAllBtn: msEl('ms-btn-clear-all'),
    toast: msEl('model-switch-toast')
  };

  function qSetText(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }
  function qSetAttr(node, name, val) {
    if (!node) return;
    if (val === null || val === undefined) {
      if (node.hasAttribute(name)) node.removeAttribute(name);
    } else if (node.getAttribute(name) !== String(val)) {
      node.setAttribute(name, String(val));
    }
  }
  function qSetHidden(node, hidden, syncAttr = false) {
    if (!node) return;
    node.hidden = Boolean(hidden);
    if (syncAttr) {
      if (hidden) node.setAttribute('hidden', '');
      else node.removeAttribute('hidden');
    }
  }

  function syncModelQuotaTheme() {
    for (const targetHost of [quotaHost, shortcutsHost]) {
      if (!targetHost) continue;
      qSetAttr(targetHost, 'data-theme', host.getAttribute('data-theme'));
      qSetAttr(targetHost, 'data-panel-tone', host.getAttribute('data-panel-tone'));
      const hostBg = host.style?.getPropertyValue?.('--ag-host-bg');
      if (hostBg) targetHost.style.setProperty('--ag-host-bg', hostBg);
      const customBg = host.style?.getPropertyValue?.('--ag-custom-panel-bg');
      if (customBg) targetHost.style.setProperty('--ag-custom-panel-bg', customBg);
      else if (targetHost.style?.removeProperty) targetHost.style.removeProperty('--ag-custom-panel-bg');
    }
    if (typeof syncAccountsTheme === 'function') syncAccountsTheme();
  }
  syncModelQuotaTheme();

  // ---- 状态与持久化 ----
  let lastQuotaRenderSig = '';
  let lastQuotaTriggerEl = null;
  let lastQuotaTriggerRawText = '';
  let lastQuotaConfigsRef = null;
  let lastQuotaGroupsRef = null;
  let quotaNavResizeObserver = null;
  let observedQuotaNav = null;
  let show5hQuota = true;
  let quotaDisplayMode = 'used';
  // userMinimized 记住「侧边栏展开时」的用户偏好；侧边栏收起时自动缩为左下角小圆环，重新打开侧边栏后恢复至记忆态
  let userMinimized = false;
  let collapsedTempExpanded = false;
  let lastQuotaSidebarOpen = null;
  let modelShortcutsConfig = createEmptyModelShortcutsConfig();
  let shortcutLookupMap = new Map();
  let shortcutsPopoverOpen = false;
  let shortcutRecordingTarget = null; // { kind: 'action', id } | { kind: 'preset', id } | null
  let shortcutStatusTimer = null;
  let switchToastTimer = null;
  let addPresetOpen = false;
  let lastRenderedEffortState = null;

  function rebuildShortcutLookupMap() {
    const map = new Map();
    for (const id of MODEL_SHORTCUT_ACTION_IDS) {
      const combo = normalizeShortcutCombo(modelShortcutsConfig.actions?.[id] || '');
      if (combo) map.set(combo, { kind: 'action', id });
    }
    for (const p of (modelShortcutsConfig.presets || [])) {
      const combo = normalizeShortcutCombo(p?.shortcut || '');
      if (combo && !map.has(combo)) map.set(combo, { kind: 'preset', preset: p });
    }
    shortcutLookupMap = map;
  }

  function ensureShortcutsHostMounted() {
    if (state.disposed || typeof document === 'undefined') return false;
    const parent = document.body || document.documentElement;
    if (!parent) return false;
    if (shortcutsHost.parentElement !== parent) parent.appendChild(shortcutsHost);
    return true;
  }

  function hydrateModelQuotaPrefs(uiPrefs) {
    if (!uiPrefs || typeof uiPrefs !== 'object') return false;
    let changed = false;
    if (typeof uiPrefs.quotaShow5h === 'boolean' && uiPrefs.quotaShow5h !== show5hQuota) {
      show5hQuota = uiPrefs.quotaShow5h;
      changed = true;
    }
    if (['used', 'remaining'].includes(uiPrefs.quotaDisplayMode) && uiPrefs.quotaDisplayMode !== quotaDisplayMode) {
      quotaDisplayMode = uiPrefs.quotaDisplayMode;
      changed = true;
    }
    if (typeof uiPrefs.quotaMinimized === 'boolean' && uiPrefs.quotaMinimized !== userMinimized) {
      userMinimized = uiPrefs.quotaMinimized;
      changed = true;
    }
    if (uiPrefs.modelShortcuts && typeof uiPrefs.modelShortcuts === 'object') {
      const sanitized = sanitizeModelShortcutsConfig(uiPrefs.modelShortcuts);
      if (JSON.stringify(sanitized) !== JSON.stringify(modelShortcutsConfig)) {
        modelShortcutsConfig = sanitized;
        rebuildShortcutLookupMap();
        changed = true;
      }
    }
    return changed;
  }

  function persistModelQuotaPrefs(patch = {}) {
    userActionSeq++;
    try {
      if (typeof patch.quotaShow5h === 'boolean') localStorage?.setItem('ag_quota_show_5h', patch.quotaShow5h ? '1' : '0');
      if (patch.quotaDisplayMode) localStorage?.setItem('ag_quota_display_mode', patch.quotaDisplayMode);
      if (typeof patch.quotaMinimized === 'boolean') localStorage?.setItem('ag_quota_minimized', patch.quotaMinimized ? '1' : '0');
      if (patch.modelShortcuts !== undefined) {
        localStorage?.setItem('ag_model_shortcuts_v1', JSON.stringify(patch.modelShortcuts));
      }
    } catch {}
    try {
      if (typeof window !== 'undefined' && window.__AGContextMeterSettings && typeof window.__AGContextMeterSettings === 'object') {
        window.__AGContextMeterSettings.uiPreferences = {
          ...(window.__AGContextMeterSettings.uiPreferences || {}),
          ...patch
        };
      }
    } catch {}
    if (typeof saveSettingsPayloadBridge === 'function') {
      void saveSettingsPayloadBridge({ uiPreferences: patch });
    }
  }

  function saveModelShortcutsConfig(nextCfg) {
    modelShortcutsConfig = sanitizeModelShortcutsConfig(nextCfg);
    rebuildShortcutLookupMap();
    persistModelQuotaPrefs({ modelShortcuts: modelShortcutsConfig });
    renderModelQuota(true);
    if (shortcutsPopoverOpen) renderModelShortcutsPopover();
    return modelShortcutsConfig;
  }

  function setModelQuotaMinimizedState(nextMinimized) {
    const target = Boolean(nextMinimized);
    if (target && shortcutsPopoverOpen) closeModelShortcutsPopover();
    if (findVisibleSidebarNav()) {
      userMinimized = target;
      persistModelQuotaPrefs({ quotaMinimized: target });
    } else {
      collapsedTempExpanded = !target;
    }
    renderModelQuota(true);
    return target;
  }

  function toggleModelQuota5hState() {
    show5hQuota = !show5hQuota;
    persistModelQuotaPrefs({ quotaShow5h: show5hQuota });
    renderModelQuota(true);
    return show5hQuota;
  }

  // 启动时优先从宿主持久化配置快照恢复（Antigravity 每次重启随机分配 localhost 端口，不能只靠 localStorage）
  (() => {
    const bootUi = (typeof window !== 'undefined' && window.__AGContextMeterSettings?.uiPreferences) || null;
    hydrateModelQuotaPrefs(bootUi);
    try {
      if (typeof bootUi?.quotaShow5h !== 'boolean') {
        const saved5h = localStorage?.getItem('ag_quota_show_5h');
        if (saved5h === '0' || saved5h === 'false') show5hQuota = false;
        else if (saved5h === '1' || saved5h === 'true') show5hQuota = true;
      }
      if (bootUi?.quotaDisplayMode !== 'used' && bootUi?.quotaDisplayMode !== 'remaining') {
        if (localStorage?.getItem('ag_quota_display_mode') === 'remaining') quotaDisplayMode = 'remaining';
      }
      if (typeof bootUi?.quotaMinimized !== 'boolean') {
        const savedMin = localStorage?.getItem('ag_quota_minimized');
        if (savedMin === '1' || savedMin === 'true') userMinimized = true;
        else if (savedMin === '0' || savedMin === 'false') userMinimized = false;
      }
      if (!bootUi?.modelShortcuts) {
        const savedSc = localStorage?.getItem('ag_model_shortcuts_v1');
        if (savedSc) {
          modelShortcutsConfig = sanitizeModelShortcutsConfig(JSON.parse(savedSc));
          rebuildShortcutLookupMap();
        }
      }
    } catch {}
  })();

  // ---- 快捷切换提示 Toast 与二级快捷键面板 ----
  function showModelSwitchToast(text) {
    if (!text || !msDom.toast || state.disposed) return;
    if (!ensureShortcutsHostMounted()) return;
    qSetText(msDom.toast, text);
    msDom.toast.hidden = false;
    try {
      const anchor = (!qDom.card?.hidden ? qDom.card : qDom.dotBtn);
      const rect = anchor && typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : null;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      if (rect && rect.width > 0 && rect.height > 0) {
        const left = Math.max(10, Math.min(vw - 240, Math.round(rect.left)));
        const bottom = Math.max(12, Math.min(vh - 40, Math.round(vh - rect.top + 8)));
        msDom.toast.style.left = `${left}px`;
        msDom.toast.style.bottom = `${bottom}px`;
      } else {
        msDom.toast.style.left = '14px';
        msDom.toast.style.bottom = '48px';
      }
    } catch {}
    if (switchToastTimer) clearTimeout(switchToastTimer);
    switchToastTimer = setTimeout(() => {
      switchToastTimer = null;
      if (msDom.toast) msDom.toast.hidden = true;
    }, 1500);
  }

  function showShortcutStatus(message, tone = 'info', autoHideMs = 0) {
    if (!msDom.statusNote) return;
    if (shortcutStatusTimer) {
      clearTimeout(shortcutStatusTimer);
      shortcutStatusTimer = null;
    }
    if (!message) {
      msDom.statusNote.hidden = true;
      qSetText(msDom.statusNote, '');
      return;
    }
    qSetText(msDom.statusNote, message);
    qSetAttr(msDom.statusNote, 'data-tone', tone);
    msDom.statusNote.hidden = false;
    if (autoHideMs > 0) {
      shortcutStatusTimer = setTimeout(() => {
        shortcutStatusTimer = null;
        if (!shortcutRecordingTarget && msDom.statusNote) msDom.statusNote.hidden = true;
      }, autoHideMs);
    }
  }

  function getShortcutActionLabel(actionId) {
    const map = {
      effortUp: 'quota.shortcuts.action.effortUp',
      effortDown: 'quota.shortcuts.action.effortDown',
      effortCycle: 'quota.shortcuts.action.effortCycle',
      modelNext: 'quota.shortcuts.action.modelNext',
      modelPrev: 'quota.shortcuts.action.modelPrev'
    };
    return t(map[actionId] || 'quota.shortcuts.title');
  }

  function formatSwitchResultFeedback(res) {
    if (!res) return '';
    if (res.ok) {
      return res.effortLabel ? `${res.modelLabel} · ${res.effortLabel}` : (res.modelLabel || '');
    }
    if (res.reason === 'at_max') return t('quota.effort.atMax', { effort: res.effortLabel || '' });
    if (res.reason === 'at_min') return t('quota.effort.atMin', { effort: res.effortLabel || '' });
    if (res.reason === 'no_efforts') return t('quota.effort.none');
    if (res.reason === 'no_models') return t('quota.shortcuts.noOtherModels');
    if (res.reason === 'model_not_found') return t('quota.shortcuts.modelNotFound', { model: res.modelLabel || '' });
    if (res.reason === 'unsupported') return t('quota.shortcuts.unavailable');
    return '';
  }

  function executeModelSwitchAction(actionId, opts = {}) {
    let res = null;
    if (actionId === 'effortUp') res = switchHostEffortStep(1);
    else if (actionId === 'effortDown') res = switchHostEffortStep(-1);
    else if (actionId === 'effortCycle') res = cycleHostEffort();
    else if (actionId === 'modelNext') res = switchHostModelStep(1);
    else if (actionId === 'modelPrev') res = switchHostModelStep(-1);
    if (opts.toast !== false) {
      const msg = formatSwitchResultFeedback(res);
      if (msg) showModelSwitchToast(msg);
    }
    return res;
  }

  function executeModelPresetSwitch(preset, opts = {}) {
    const res = switchHostModelPreset(preset);
    if (opts.toast !== false) {
      const msg = formatSwitchResultFeedback(res);
      if (msg) showModelSwitchToast(msg);
    }
    return res;
  }

  function getAvailableModelsForPresetCreator() {
    const live = inspectHostModelSwitcherState();
    if (live.models && live.models.length > 0) return live.models;
    const known = typeof getKnownModelProducts === 'function' ? getKnownModelProducts() : [];
    return known
      .filter(p => p && !p.unavailable && !p.isHistorical)
      .map(p => ({
        id: p.productKey,
        baseLabel: p.productLabel,
        efforts: (p.members || [])
          .filter(m => m.effort && !m.unavailable)
          .map(m => ({ key: normalizeEffortKeyToken(m.effort), label: formatEffortShortName(m.effort) }))
      }));
  }

  function syncPresetEffortSelectOptions(modelsList) {
    if (!msDom.presetModelSelect || !msDom.presetEffortSelect) return;
    const selectedId = String(msDom.presetModelSelect.value || '');
    const model = (modelsList || []).find(m => m.id === selectedId) || null;
    const efforts = Array.isArray(model?.efforts) ? model.efforts : [];
    msDom.presetEffortSelect.replaceChildren();
    if (efforts.length < 2) {
      msDom.presetEffortSelect.hidden = true;
      return;
    }
    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    autoOpt.textContent = t('quota.shortcuts.effortDefault');
    msDom.presetEffortSelect.appendChild(autoOpt);
    for (const eff of efforts) {
      const opt = document.createElement('option');
      opt.value = eff.key;
      opt.textContent = eff.label;
      msDom.presetEffortSelect.appendChild(opt);
    }
    msDom.presetEffortSelect.hidden = false;
  }

  function renderPresetAddForm() {
    if (!msDom.addForm) return;
    msDom.addForm.hidden = !addPresetOpen;
    if (!addPresetOpen) return;
    const models = getAvailableModelsForPresetCreator();
    msDom.presetModelSelect?.replaceChildren();
    if (!models.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = t('quota.shortcuts.noModels');
      msDom.presetModelSelect?.appendChild(opt);
      if (msDom.presetConfirmBtn) msDom.presetConfirmBtn.disabled = true;
      if (msDom.presetEffortSelect) msDom.presetEffortSelect.hidden = true;
      return;
    }
    const currentId = inspectHostModelSwitcherState().currentGroupId || '';
    for (const m of models) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.baseLabel;
      msDom.presetModelSelect?.appendChild(opt);
    }
    if (msDom.presetModelSelect) {
      const hasCur = models.some(m => m.id === currentId);
      msDom.presetModelSelect.value = hasCur ? currentId : models[0].id;
    }
    if (msDom.presetConfirmBtn) msDom.presetConfirmBtn.disabled = false;
    syncPresetEffortSelectOptions(models);
  }

  function isSameRecordingTarget(a, b) {
    return Boolean(a && b && a.kind === b.kind && a.id === b.id);
  }

  function startShortcutRecording(target) {
    if (isSameRecordingTarget(shortcutRecordingTarget, target)) {
      shortcutRecordingTarget = null;
      showShortcutStatus('');
      renderModelShortcutsPopover();
      return;
    }
    shortcutRecordingTarget = target;
    showShortcutStatus(t('quota.shortcuts.recordingHint'), 'info');
    renderModelShortcutsPopover();
  }

  function assignShortcutComboToTarget(target, combo) {
    const norm = normalizeShortcutCombo(combo);
    if (!target || !norm) return null;
    const next = sanitizeModelShortcutsConfig(modelShortcutsConfig);
    let replacedLabel = '';

    // 自动移除冲突旧绑定
    for (const id of MODEL_SHORTCUT_ACTION_IDS) {
      if (target.kind === 'action' && target.id === id) continue;
      if (next.actions[id] === norm) {
        next.actions[id] = '';
        replacedLabel = getShortcutActionLabel(id);
      }
    }
    for (const p of next.presets) {
      if (target.kind === 'preset' && target.id === p.id) continue;
      if (p.shortcut === norm) {
        p.shortcut = '';
        replacedLabel = p.effortLabel ? `${p.modelLabel} · ${p.effortLabel}` : p.modelLabel;
      }
    }

    if (target.kind === 'action') {
      next.actions[target.id] = norm;
    } else if (target.kind === 'preset') {
      const hit = next.presets.find(p => p.id === target.id);
      if (hit) hit.shortcut = norm;
    }
    shortcutRecordingTarget = null;
    saveModelShortcutsConfig(next);
    if (replacedLabel) {
      showShortcutStatus(t('quota.shortcuts.conflictReplaced', { prev: replacedLabel }), 'warn', 2600);
    } else {
      showShortcutStatus('');
    }
    return norm;
  }

  function clearShortcutForTarget(target) {
    if (!target) return;
    const next = sanitizeModelShortcutsConfig(modelShortcutsConfig);
    if (target.kind === 'action') {
      next.actions[target.id] = '';
    } else if (target.kind === 'preset') {
      const hit = next.presets.find(p => p.id === target.id);
      if (hit) hit.shortcut = '';
    }
    if (isSameRecordingTarget(shortcutRecordingTarget, target)) {
      shortcutRecordingTarget = null;
    }
    saveModelShortcutsConfig(next);
    showShortcutStatus('');
  }

  function removeShortcutPreset(presetId) {
    const next = sanitizeModelShortcutsConfig(modelShortcutsConfig);
    next.presets = next.presets.filter(p => p.id !== presetId);
    if (shortcutRecordingTarget?.kind === 'preset' && shortcutRecordingTarget.id === presetId) {
      shortcutRecordingTarget = null;
    }
    saveModelShortcutsConfig(next);
    showShortcutStatus('');
  }

  function renderModelShortcutsPopover() {
    if (!msDom.popover) return;
    if (typeof applyStaticPanelTranslations === 'function') {
      applyStaticPanelTranslations(shortcutsShadow);
    }
    qSetAttr(msDom.popover, 'aria-label', t('quota.shortcuts.title'));
    qSetAttr(msDom.closeBtn, 'aria-label', t('header.close.aria'));

    // 1. 常用切换动作行
    if (msDom.actionsList) {
      msDom.actionsList.replaceChildren();
      for (const actionId of MODEL_SHORTCUT_ACTION_IDS) {
        const combo = modelShortcutsConfig.actions?.[actionId] || '';
        const isRec = isSameRecordingTarget(shortcutRecordingTarget, { kind: 'action', id: actionId });
        const row = document.createElement('div');
        row.className = `ms-row${isRec ? ' is-recording' : ''}`;
        row.setAttribute('data-ms-action', actionId);

        const lbl = document.createElement('span');
        lbl.className = 'ms-row-label';
        lbl.textContent = getShortcutActionLabel(actionId);
        row.appendChild(lbl);

        const ctrls = document.createElement('span');
        ctrls.className = 'ms-row-controls';

        const keyBtn = document.createElement('button');
        keyBtn.type = 'button';
        keyBtn.className = `ms-key-btn${isRec ? ' is-recording' : (combo ? ' is-bound' : '')}`;
        keyBtn.setAttribute('data-ms-record-action', actionId);
        keyBtn.textContent = isRec
          ? t('quota.shortcuts.pressKeys')
          : (combo ? formatShortcutForDisplay(combo) : t('quota.shortcuts.unset'));
        keyBtn.title = t('quota.shortcuts.clickToRecord');
        keyBtn.addEventListener('click', (e) => {
          e?.stopPropagation?.();
          startShortcutRecording({ kind: 'action', id: actionId });
        });
        ctrls.appendChild(keyBtn);

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'ms-mini-btn';
        clearBtn.textContent = '×';
        clearBtn.hidden = !combo;
        clearBtn.title = t('quota.shortcuts.clearOne');
        clearBtn.setAttribute('aria-label', t('quota.shortcuts.clearOne'));
        clearBtn.addEventListener('click', (e) => {
          e?.stopPropagation?.();
          clearShortcutForTarget({ kind: 'action', id: actionId });
        });
        ctrls.appendChild(clearBtn);

        row.appendChild(ctrls);
        msDom.actionsList.appendChild(row);
      }
    }

    // 2. 直达模型 / 档位预设行
    renderPresetAddForm();
    if (msDom.presetsList) {
      msDom.presetsList.replaceChildren();
      const presets = modelShortcutsConfig.presets || [];
      if (!presets.length) {
        const empty = document.createElement('div');
        empty.className = 'ms-empty';
        empty.textContent = t('quota.shortcuts.presetsEmpty');
        msDom.presetsList.appendChild(empty);
      } else {
        for (const preset of presets) {
          const isRec = isSameRecordingTarget(shortcutRecordingTarget, { kind: 'preset', id: preset.id });
          const row = document.createElement('div');
          row.className = `ms-row${isRec ? ' is-recording' : ''}`;
          row.setAttribute('data-ms-preset', preset.id);

          const lbl = document.createElement('span');
          lbl.className = 'ms-row-label';
          lbl.textContent = preset.modelLabel;
          if (preset.effortLabel) {
            const sub = document.createElement('span');
            sub.className = 'ms-row-sub';
            sub.textContent = `· ${preset.effortLabel}`;
            lbl.appendChild(sub);
          }
          lbl.title = preset.effortLabel ? `${preset.modelLabel} · ${preset.effortLabel}` : preset.modelLabel;
          row.appendChild(lbl);

          const ctrls = document.createElement('span');
          ctrls.className = 'ms-row-controls';

          const keyBtn = document.createElement('button');
          keyBtn.type = 'button';
          keyBtn.className = `ms-key-btn${isRec ? ' is-recording' : (preset.shortcut ? ' is-bound' : '')}`;
          keyBtn.setAttribute('data-ms-record-preset', preset.id);
          keyBtn.textContent = isRec
            ? t('quota.shortcuts.pressKeys')
            : (preset.shortcut ? formatShortcutForDisplay(preset.shortcut) : t('quota.shortcuts.unset'));
          keyBtn.title = t('quota.shortcuts.clickToRecord');
          keyBtn.addEventListener('click', (e) => {
            e?.stopPropagation?.();
            startShortcutRecording({ kind: 'preset', id: preset.id });
          });
          ctrls.appendChild(keyBtn);

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'ms-mini-btn';
          delBtn.textContent = '×';
          delBtn.title = t('quota.shortcuts.deletePreset');
          delBtn.setAttribute('aria-label', t('quota.shortcuts.deletePreset'));
          delBtn.addEventListener('click', (e) => {
            e?.stopPropagation?.();
            removeShortcutPreset(preset.id);
          });
          ctrls.appendChild(delBtn);

          row.appendChild(ctrls);
          msDom.presetsList.appendChild(row);
        }
      }
    }

    const hasAnything = countConfiguredModelShortcuts(modelShortcutsConfig) > 0 || (modelShortcutsConfig.presets?.length || 0) > 0;
    if (msDom.clearAllBtn) msDom.clearAllBtn.hidden = !hasAnything;
  }

  function positionModelShortcutsPopover() {
    if (!msDom.popover || !shortcutsPopoverOpen) return;
    try {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const popWidth = Math.min(296, vw - 24);
      const anchor = (!qDom.card?.hidden ? qDom.card : qDom.shortcutsBtn);
      const rect = anchor && typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : null;
      if (rect && rect.width > 0 && rect.height > 0) {
        let left = rect.right + 8;
        let bottom = Math.max(12, Math.round(vh - rect.bottom));
        if (left + popWidth > vw - 12) {
          left = Math.max(10, Math.min(vw - popWidth - 10, Math.round(rect.left)));
          bottom = Math.max(12, Math.round(vh - rect.top + 8));
        }
        msDom.popover.style.left = `${Math.round(left)}px`;
        msDom.popover.style.bottom = `${Math.max(10, Math.min(vh - 140, bottom))}px`;
      } else {
        msDom.popover.style.left = '12px';
        msDom.popover.style.bottom = '48px';
      }
    } catch {}
  }

  function closeModelShortcutsPopover() {
    shortcutsPopoverOpen = false;
    shortcutRecordingTarget = null;
    addPresetOpen = false;
    if (msDom.popover) {
      msDom.popover.hidden = true;
      hideTopLayerPopover(msDom.popover);
    }
    showShortcutStatus('');
    qSetAttr(qDom.shortcutsBtn, 'aria-expanded', 'false');
  }

  function openModelShortcutsPopover() {
    if (state.disposed) return false;
    if (typeof closeAccountsPopover === 'function') closeAccountsPopover();
    if (!ensureShortcutsHostMounted()) return false;
    syncModelQuotaTheme();
    shortcutsPopoverOpen = true;
    shortcutRecordingTarget = null;
    addPresetOpen = false;
    showShortcutStatus('');
    renderModelShortcutsPopover();
    if (msDom.popover) {
      msDom.popover.hidden = false;
      if (isTopLayerPopoverOpen(msDom.popover)) {
        hideTopLayerPopover(msDom.popover);
      }
      showTopLayerPopover(msDom.popover);
    }
    qSetAttr(qDom.shortcutsBtn, 'aria-expanded', 'true');
    positionModelShortcutsPopover();
    return true;
  }

  function toggleModelShortcutsPopover() {
    if (shortcutsPopoverOpen) {
      closeModelShortcutsPopover();
      return false;
    }
    return openModelShortcutsPopover();
  }

  function onModelShortcutsKeydown(e) {
    if (state.disposed || !e) return;
    if (shortcutRecordingTarget) {
      e.preventDefault?.();
      e.stopPropagation?.();
      const parsed = eventToShortcutCombo(e);
      if (parsed.reason === 'modifier_only') return;
      if (parsed.isCancel) {
        shortcutRecordingTarget = null;
        showShortcutStatus('');
        renderModelShortcutsPopover();
        return;
      }
      if (parsed.isClear) {
        clearShortcutForTarget(shortcutRecordingTarget);
        return;
      }
      if (!parsed.valid) {
        const msgKey = parsed.reason === 'reserved'
          ? 'quota.shortcuts.errReserved'
          : 'quota.shortcuts.errNeedModifier';
        showShortcutStatus(t(msgKey), 'warn');
        return;
      }
      assignShortcutComboToTarget(shortcutRecordingTarget, parsed.combo);
      return;
    }

    if (shortcutsPopoverOpen && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === 'Escape' || e.code === 'Escape')) {
      e.preventDefault?.();
      e.stopPropagation?.();
      closeModelShortcutsPopover();
      return;
    }

    if (shortcutLookupMap.size === 0 || e.isComposing) return;
    const parsed = eventToShortcutCombo(e);
    if (!parsed.valid) return;
    const binding = shortcutLookupMap.get(parsed.combo);
    if (!binding) return;
    if (!peekHostSelectedTrigger()) return;

    e.preventDefault?.();
    e.stopPropagation?.();
    if (binding.kind === 'action') {
      executeModelSwitchAction(binding.id);
    } else if (binding.kind === 'preset' && binding.preset) {
      executeModelPresetSwitch(binding.preset);
    }
  }

  function onShortcutsOutsideMouseDown(e) {
    if (!shortcutsPopoverOpen || state.disposed) return;
    const path = typeof e?.composedPath === 'function' ? e.composedPath() : null;
    if (path) {
      if (path.includes(shortcutsHost) || path.includes(quotaHost)) return;
    } else if (e?.target) {
      if (shortcutsHost.contains?.(e.target) || quotaHost.contains?.(e.target)) return;
    }
    closeModelShortcutsPopover();
  }

  try {
    window.addEventListener?.('keydown', onModelShortcutsKeydown, true);
    window.addEventListener?.('resize', positionModelShortcutsPopover);
    document.addEventListener?.('mousedown', onShortcutsOutsideMouseDown, true);
  } catch {}

  qDom.displayModeBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    quotaDisplayMode = quotaDisplayMode === 'used' ? 'remaining' : 'used';
    persistModelQuotaPrefs({ quotaDisplayMode });
    renderModelQuota(true);
  });
  qDom.accountsBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    if (typeof toggleAccountsPopover === 'function') toggleAccountsPopover(qDom.accountsBtn);
  });
  qDom.shortcutsBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    toggleModelShortcutsPopover();
  });
  qDom.toggle5hBtn?.addEventListener('click', (e) => { e?.stopPropagation?.(); toggleModelQuota5hState(); });
  qDom.minimizeBtn?.addEventListener('click', (e) => { e?.stopPropagation?.(); setModelQuotaMinimizedState(true); });
  qDom.dotBtn?.addEventListener('click', (e) => { e?.stopPropagation?.(); setModelQuotaMinimizedState(false); });

  const preventFocusSteal = (e) => { e?.preventDefault?.(); };
  qDom.effortPill?.addEventListener('mousedown', preventFocusSteal);
  qDom.effortDownBtn?.addEventListener('mousedown', preventFocusSteal);
  qDom.effortUpBtn?.addEventListener('mousedown', preventFocusSteal);
  qDom.effortPill?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    executeModelSwitchAction('effortCycle');
  });
  qDom.effortDownBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    executeModelSwitchAction('effortDown');
  });
  qDom.effortUpBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    executeModelSwitchAction('effortUp');
  });

  msDom.closeBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    closeModelShortcutsPopover();
  });
  msDom.addPresetBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    addPresetOpen = !addPresetOpen;
    renderPresetAddForm();
  });
  msDom.presetModelSelect?.addEventListener('change', () => {
    syncPresetEffortSelectOptions(getAvailableModelsForPresetCreator());
  });
  msDom.presetCancelBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    addPresetOpen = false;
    renderPresetAddForm();
  });
  msDom.presetConfirmBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    const models = getAvailableModelsForPresetCreator();
    const selId = String(msDom.presetModelSelect?.value || '');
    const model = models.find(m => m.id === selId);
    if (!model) return;
    const effKey = (!msDom.presetEffortSelect?.hidden && msDom.presetEffortSelect?.value)
      ? String(msDom.presetEffortSelect.value)
      : '';
    const effEntry = effKey ? (model.efforts || []).find(ef => ef.key === effKey) : null;
    const newId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const next = sanitizeModelShortcutsConfig(modelShortcutsConfig);
    next.presets.push({
      id: newId,
      modelKey: model.id,
      modelLabel: model.baseLabel,
      effortKey: effEntry ? effEntry.key : '',
      effortLabel: effEntry ? effEntry.label : '',
      shortcut: ''
    });
    addPresetOpen = false;
    saveModelShortcutsConfig(next);
    startShortcutRecording({ kind: 'preset', id: newId });
  });
  msDom.clearAllBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    shortcutRecordingTarget = null;
    addPresetOpen = false;
    saveModelShortcutsConfig(createEmptyModelShortcutsConfig());
    showShortcutStatus('');
  });

  // ---- 侧栏可见性与流式停靠 ----
  const isHiddenCss = (cs) => Boolean(
    cs && (cs.display === 'none' || cs.visibility === 'hidden' || (cs.opacity !== '' && cs.opacity != null && Number(cs.opacity) === 0))
  );
  const isClippingCss = (cs) => Boolean(
    cs && (cs.overflow === 'hidden' || cs.overflow === 'clip' || cs.overflowX === 'hidden' || cs.overflowX === 'clip')
  );

  function readComputedStyleSafe(el) {
    if (typeof getComputedStyle !== 'function') return null;
    try { return getComputedStyle(el); } catch { return null; }
  }

  function isSidebarElementVisible(nav) {
    if (!nav || !nav.isConnected) return false;
    if (nav.getAttribute?.('aria-hidden') === 'true' || nav.hasAttribute?.('inert')) return false;
    if (isHiddenCss(readComputedStyleSafe(nav))) return false;
    if (typeof nav.getBoundingClientRect === 'function') {
      const r = nav.getBoundingClientRect();
      if (!r || r.width < 60 || r.height < 80 || r.right < 60 || r.bottom < 80) return false;
      let p = nav.parentElement;
      for (let depth = 0; p && p !== document.body && p !== document.documentElement && depth < 6; depth++, p = p.parentElement) {
        if (p.getAttribute?.('aria-hidden') === 'true' || p.hasAttribute?.('inert')) return false;
        const pcs = readComputedStyleSafe(p);
        if (isHiddenCss(pcs)) return false;
        // display: contents 无自身布局盒，getBoundingClientRect() 恒为 0x0，绝不能误判为侧栏已收起
        if (pcs && pcs.display === 'contents') continue;
        if (typeof p.getBoundingClientRect === 'function') {
          const pr = p.getBoundingClientRect();
          if (pr && (!pcs || isClippingCss(pcs) || (pr.height >= 80 && pr.width < 60)) && (pr.width < 60 || pr.right < 60)) {
            return false;
          }
        }
      }
    }
    return true;
  }

  function findVisibleSidebarNav() {
    if (typeof document === 'undefined') return null;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const isLeftSidebarGeometry = (el) => {
      if (typeof el.getBoundingClientRect !== 'function') return true;
      const r = el.getBoundingClientRect();
      return Boolean(r && r.left <= 24 && r.width >= 100 && r.width <= Math.max(520, vw * 0.5) && r.height >= 160);
    };
    const nodes = typeof document.querySelectorAll === 'function'
      ? document.querySelectorAll('div[role="navigation"], nav, aside')
      : [document.querySelector?.('div[role="navigation"], nav')].filter(Boolean);
    for (const nav of nodes) {
      if (isSidebarElementVisible(nav) && isLeftSidebarGeometry(nav)) return nav;
    }
    return null;
  }

  function observeSidebarNavForQuota(nav) {
    if (observedQuotaNav === nav) return;
    observedQuotaNav = nav;
    try {
      if (quotaNavResizeObserver) quotaNavResizeObserver.disconnect();
      else if (typeof ResizeObserver !== 'undefined') {
        quotaNavResizeObserver = new ResizeObserver(() => { if (!state.disposed) renderModelQuota(true); });
      }
      if (quotaNavResizeObserver && nav) {
        quotaNavResizeObserver.observe(nav);
        if (nav.parentElement && nav.parentElement !== document.body) quotaNavResizeObserver.observe(nav.parentElement);
      }
    } catch {}
  }

  function findSidebarQuotaInsertion() {
    if (typeof document === 'undefined') return { mode: 'hidden' };
    const fallbackParent = document.body || document.documentElement;
    const nav = findVisibleSidebarNav();
    if (!nav) {
      return fallbackParent ? { mode: 'fixed', parent: fallbackParent, before: null } : { mode: 'hidden' };
    }
    observeSidebarNavForQuota(nav);
    const navRect = typeof nav.getBoundingClientRect === 'function' ? nav.getBoundingClientRect() : null;
    let settingsAnchor = null;
    if (typeof nav.querySelectorAll === 'function') {
      let bestTop = -1;
      for (const item of nav.querySelectorAll('button, a, [role="button"]')) {
        if (!item || quotaHost.contains?.(item)) continue;
        const label = String(item.getAttribute?.('aria-label') || item.getAttribute?.('title') || item.textContent || '').trim();
        const testId = String(item.getAttribute?.('data-testid') || '');
        const href = String(item.getAttribute?.('href') || '');
        if (!(/^(?:settings|设置|設定)(?:\s|$)/i.test(label) || /settings/i.test(testId) || /\/settings\b/i.test(href))) continue;
        const r = typeof item.getBoundingClientRect === 'function' ? item.getBoundingClientRect() : null;
        if (r && r.width === 0 && r.height === 0) continue;
        const topVal = r ? r.top : 1;
        if ((!navRect || !r || r.top >= navRect.top + navRect.height * 0.45) && topVal >= bestTop) {
          bestTop = topVal;
          settingsAnchor = item;
        }
      }
    }
    if (settingsAnchor) {
      let footerChild = settingsAnchor;
      while (footerChild.parentElement && footerChild.parentElement !== nav) {
        const parent = footerChild.parentElement;
        const parentRect = typeof parent.getBoundingClientRect === 'function' ? parent.getBoundingClientRect() : null;
        if (navRect && parentRect && parentRect.height > Math.min(200, navRect.height * 0.45)) break;
        footerChild = parent;
      }
      if (footerChild && footerChild.parentElement && footerChild !== quotaHost) {
        return { mode: 'sidebar', parent: footerChild.parentElement, before: footerChild, nav };
      }
    }
    const children = Array.from(nav.children || []).filter(c => c !== quotaHost);
    const lastChild = children[children.length - 1] || null;
    if (children.length >= 2 && lastChild) {
      const lastRect = typeof lastChild.getBoundingClientRect === 'function' ? lastChild.getBoundingClientRect() : null;
      if (!lastRect || (lastRect.height > 0 && lastRect.height <= 160)) {
        return { mode: 'sidebar', parent: nav, before: lastChild, nav };
      }
    }
    return { mode: 'sidebar', parent: nav, before: null, nav };
  }

  function ensureModelQuotaDocked() {
    if (state.disposed) return false;
    const plan = findSidebarQuotaInsertion();
    if (plan.mode === 'hidden' || !plan.parent) {
      quotaHost.hidden = true;
      return false;
    }
    if (plan.before && plan.before.parentElement === plan.parent) {
      if (quotaHost.parentElement !== plan.parent || quotaHost.nextSibling !== plan.before) {
        plan.parent.insertBefore(quotaHost, plan.before);
      }
    } else if (quotaHost.parentElement !== plan.parent) {
      plan.parent.appendChild(quotaHost);
    }
    qSetAttr(quotaHost, 'data-dock', plan.mode);
    return true;
  }

  // ---- 窗口分类、格式化与渲染纯辅助函数 ----
  function resolveQuotaWindowLabel(bucket) {
    const rawWindow = String(bucket?.window || '').trim().toLowerCase();
    if (QUOTA_WINDOW_I18N_MAP[rawWindow]) return t(QUOTA_WINDOW_I18N_MAP[rawWindow]);
    return String(bucket?.displayName || bucket?.window || '').trim();
  }

  function classifyQuotaBucketKind(bucket) {
    const w = String(bucket?.window || '').trim().toLowerCase();
    const d = String(bucket?.displayName || '').trim().toLowerCase();
    if (w === '5h' || w === '5_hour' || w === '5 hours' || /\b5\s*h(?:our)?s?\b/.test(w) || /\b5\s*h(?:our)?s?\b/.test(d)) return '5h';
    if (w === 'weekly' || w === 'week' || w === '7d' || /\bweek(?:ly)?\b/.test(w) || /\bweek(?:ly)?\b/.test(d)) return 'weekly';
    if (w === 'daily' || w === 'day' || w === '24h' || /\bdaily\b/.test(w)) return 'daily';
    return 'other';
  }

  function formatQuotaResetCountdown(isoStr) {
    if (!isoStr) return '';
    try {
      const targetMs = new Date(isoStr).getTime();
      if (!Number.isFinite(targetMs)) return '';
      const diffMs = targetMs - Date.now();
      if (diffMs <= 60000) return t('quota.resetIn.soon');
      const totalMins = Math.ceil(diffMs / 60000);
      const days = Math.floor(totalMins / (60 * 24));
      const hours = Math.floor((totalMins % (60 * 24)) / 60);
      const mins = totalMins % 60;
      if (days > 0) return hours > 0 ? t('quota.resetIn.dh', { d: days, h: hours }) : t('quota.resetIn.d', { d: days });
      if (hours > 0) return mins > 0 ? t('quota.resetIn.hm', { h: hours, m: mins }) : t('quota.resetIn.h', { h: hours });
      return t('quota.resetIn.m', { m: Math.max(1, mins) });
    } catch {
      return '';
    }
  }

  function formatQuotaResetTime(isoStr) {
    if (!isoStr) return '';
    if (currentPanelLanguage === 'en') {
      try {
        const d = new Date(isoStr);
        if (!Number.isNaN(d.getTime())) {
          return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        }
      } catch {}
    }
    return typeof formatResetTimeZh === 'function' ? formatResetTimeZh(isoStr) : String(isoStr);
  }

  function isValidQuotaFraction(frac) {
    return Number.isFinite(frac) && frac >= 0 && frac <= 1;
  }
  function calcQuotaUsedPct(frac) {
    return frac <= 0 ? 100 : Math.min(99, Math.max(0, Math.round((1 - frac) * 100)));
  }
  function calcQuotaRowState(frac, used) {
    if (!Number.isFinite(frac)) return 'unknown';
    if (frac <= 0.05 || used >= 95) return 'danger';
    if (used >= 80) return 'warn';
    return 'normal';
  }
  function pickTightestQuotaBucket(list) {
    return list.reduce((best, b) => (!best || b.remainingFraction < best.remainingFraction ? b : best), null);
  }

  function formatQuotaTooltipEntry(bucket, percent) {
    const p = resolveQuotaWindowLabel(bucket);
    const pDisp = (p && currentPanelLanguage !== 'en' && /[a-z0-9]$/i.test(p)) ? `${p} ` : p;
    const remaining = quotaDisplayMode === 'remaining';
    const base = pDisp
      ? t(remaining ? 'quota.windowRemaining' : 'quota.windowUsed', { window: pDisp, percent })
      : t(remaining ? 'quota.remaining' : 'quota.used', { percent });
    if (!bucket?.resetTime) return base;
    return `${base} (${t('quota.resetAt', { time: formatQuotaResetTime(bucket.resetTime) })})`;
  }

  function renderQuotaRow(refs, opts) {
    qSetHidden(refs.row, !opts.visible);
    if (!opts.visible) return;
    qSetAttr(refs.row, 'data-state', opts.state);
    qSetText(refs.title, opts.title);
    qSetHidden(refs.reset, !opts.resetText);
    qSetText(refs.reset, opts.resetText);
    qSetText(refs.amount, opts.amountText);
    qSetAttr(refs.progress, 'aria-valuenow', opts.hasValue ? String(opts.percent) : null);
    if (refs.fill) {
      const widthStr = opts.hasValue ? `${opts.percent}%` : '0%';
      if (refs.fill.style.width !== widthStr) refs.fill.style.width = widthStr;
    }
  }

  function syncQuotaDotRing(ringEl, circ, hasData, percent, ringState) {
    if (!ringEl) return;
    const showArc = Boolean(hasData && Number.isFinite(percent) && percent > 0);
    const filled = showArc ? Math.max(0, Math.min(circ, (percent / 100) * circ)) : 0;
    qSetAttr(ringEl, 'stroke-dasharray', `${filled.toFixed(2)} ${circ.toFixed(2)}`);
    qSetAttr(ringEl, 'stroke-opacity', showArc ? '1' : '0');
    qSetAttr(ringEl, 'data-state', hasData ? ringState : 'unknown');
  }

  function peekHostSelectedTrigger() {
    if (typeof document === 'undefined') return null;
    if (typeof document.querySelectorAll === 'function') {
      const triggers = document.querySelectorAll('[data-testid="model-selector-trigger"]');
      const multiple = triggers.length > 1;
      for (const candidate of triggers) {
        if (!candidate) continue;
        if (host?.contains?.(candidate) || candidate.closest?.('#ag-context-meter')) continue;
        if (multiple && typeof candidate.getBoundingClientRect === 'function') {
          const rect = candidate.getBoundingClientRect();
          if (rect && rect.width === 0 && rect.height === 0) continue;
        }
        return candidate;
      }
      return null;
    }
    return document.querySelector?.('[data-testid="model-selector-trigger"]') || null;
  }

  let lastEffortDotsSig = '';
  function renderEffortDots(total, activeIndex) {
    if (!qDom.effortDots) return;
    if (!Number.isFinite(total) || total < 2 || activeIndex < 0) {
      qSetHidden(qDom.effortDots, true);
      lastEffortDotsSig = '';
      return;
    }
    qSetHidden(qDom.effortDots, false);
    const sig = `${total}:${activeIndex}`;
    if (sig === lastEffortDotsSig) return;
    lastEffortDotsSig = sig;
    qDom.effortDots.replaceChildren();
    const minH = 4;
    const maxH = 9;
    for (let i = 0; i < total; i++) {
      const bar = document.createElement('span');
      bar.className = `quota-effort-dot-bar${i <= activeIndex ? ' is-on' : ''}`;
      const h = total === 1 ? maxH : Math.round(minH + ((maxH - minH) * i) / (total - 1));
      bar.style.height = `${h}px`;
      qDom.effortDots.appendChild(bar);
    }
  }

  function renderEffortControls(switcherInfo) {
    if (!qDom.effortBar) return;
    const efforts = Array.isArray(switcherInfo?.efforts) ? switcherInfo.efforts : [];
    const effortIdx = typeof switcherInfo?.effortIndex === 'number' ? switcherInfo.effortIndex : -1;
    const effortLabel = String(switcherInfo?.effortLabel || '').trim();
    const canSwitch = Boolean(switcherInfo?.supported && efforts.length >= 2 && effortIdx >= 0);
    const showBar = Boolean(effortLabel || canSwitch);

    qSetHidden(qDom.effortBar, !showBar);
    qSetHidden(qDom.effortStepper, !canSwitch);
    if (!showBar) return;

    qSetText(qDom.effortPrefix, t('quota.effort.prefix'));
    qSetText(qDom.effortValue, effortLabel || '—');
    renderEffortDots(canSwitch ? efforts.length : 0, effortIdx);

    if (qDom.effortPill) {
      qDom.effortPill.disabled = !canSwitch;
      const nextWrap = canSwitch ? efforts[(effortIdx + 1) % efforts.length] : null;
      const pillTip = canSwitch && nextWrap
        ? t('quota.effort.cycleTip', { next: nextWrap.label })
        : t('quota.effort.currentOnly', { effort: effortLabel || '—' });
      qSetAttr(qDom.effortPill, 'title', pillTip);
      qSetAttr(qDom.effortPill, 'aria-label', pillTip);
    }

    qSetHidden(qDom.effortStepper, !canSwitch);
    if (canSwitch) {
      const canDown = effortIdx > 0;
      const canUp = effortIdx < efforts.length - 1;
      const prevEff = canDown ? efforts[effortIdx - 1] : null;
      const nextEff = canUp ? efforts[effortIdx + 1] : null;
      if (qDom.effortDownBtn) {
        qDom.effortDownBtn.disabled = !canDown;
        const downTip = canDown && prevEff
          ? t('quota.effort.downTip', { next: prevEff.label })
          : t('quota.effort.atMin', { effort: effortLabel });
        qSetAttr(qDom.effortDownBtn, 'title', downTip);
        qSetAttr(qDom.effortDownBtn, 'aria-label', downTip);
      }
      if (qDom.effortUpBtn) {
        qDom.effortUpBtn.disabled = !canUp;
        const upTip = canUp && nextEff
          ? t('quota.effort.upTip', { next: nextEff.label })
          : t('quota.effort.atMax', { effort: effortLabel });
        qSetAttr(qDom.effortUpBtn, 'title', upTip);
        qSetAttr(qDom.effortUpBtn, 'aria-label', upTip);
      }
    }
  }

  function renderModelQuota(force = false) {
    if (!qDom.card || state.disposed) return;

    const configs = (Array.isArray(state.modelQuotaConfigs) && state.modelQuotaConfigs.length)
      ? state.modelQuotaConfigs
      : (state.cascadeModelConfigs || []);

    const peekTrigger = peekHostSelectedTrigger();
    const peekText = peekTrigger ? String(peekTrigger.textContent || '') : '';
    const switcherInfo = inspectHostModelSwitcherState(peekTrigger);
    lastRenderedEffortState = switcherInfo;
    const configuredShortcutCount = countConfiguredModelShortcuts(modelShortcutsConfig);
    const sidebarOpen = Boolean(findVisibleSidebarNav());
    if (lastQuotaSidebarOpen !== null && lastQuotaSidebarOpen !== sidebarOpen) {
      collapsedTempExpanded = false;
    }
    lastQuotaSidebarOpen = sidebarOpen;
    const effectiveMinimized = sidebarOpen ? userMinimized : !collapsedTempExpanded;
    const qcEnabledFlag = typeof isQuotaLocalShareEnabled === 'function' && isQuotaLocalShareEnabled();
    const qcSig = qcEnabledFlag && typeof currentQuotaCycleSummary !== 'undefined' && currentQuotaCycleSummary?.ready
      ? `on:${currentQuotaCycleSummary.generatedAt || 0}:${(currentQuotaCycleSummary.groups || []).map(g => `${g.groupKey}:${g.localPct ?? ''}:${g.pctSource || ''}:${g.warnThresholdPct ?? ''}:${g.alertLevel || ''}`).join(',')}`
      : 'qc0';
    const sig = [
      peekText,
      switcherInfo.baseLabel,
      switcherInfo.effortKey || '',
      switcherInfo.effortLabel || '',
      switcherInfo.efforts.length,
      switcherInfo.effortIndex,
      switcherInfo.supported ? 'sw1' : 'sw0',
      configuredShortcutCount,
      shortcutsPopoverOpen ? 'pop1' : 'pop0',
      state.quotaSynced ? '1' : '0',
      show5hQuota ? '5h1' : '5h0',
      quotaDisplayMode,
      effectiveMinimized ? 'min1' : 'min0',
      currentPanelLanguage,
      sidebarOpen ? 'nav1' : 'nav0',
      quotaHost.isConnected ? 'conn1' : 'conn0',
      state.modelQuotaGroups.length,
      configs.length,
      qcSig,
      Math.floor(Date.now() / 60000)
    ].join('|');

    if (
      !force &&
      peekTrigger === lastQuotaTriggerEl &&
      peekText === lastQuotaTriggerRawText &&
      configs === lastQuotaConfigsRef &&
      state.modelQuotaGroups === lastQuotaGroupsRef &&
      sig === lastQuotaRenderSig
    ) {
      return;
    }
    lastQuotaTriggerEl = peekTrigger;
    lastQuotaTriggerRawText = peekText;
    lastQuotaConfigsRef = configs;
    lastQuotaGroupsRef = state.modelQuotaGroups;
    lastQuotaRenderSig = sig;

    const selected = extractHostSelectedModel();
    if (!selected) {
      quotaHost.hidden = true;
      if (shortcutsPopoverOpen) closeModelShortcutsPopover();
      if (typeof syncQuotaCardAccountsButton === 'function') syncQuotaCardAccountsButton();
      return;
    }

    const modelCandidates = [
      selected.rawText,
      switcherInfo.baseLabel,
      switcherInfo.selectedModel?.label,
      switcherInfo.selectedModel?.modelId,
      selected.productLabel,
      selected.modelId
    ].filter(Boolean);
    const groupBuckets = typeof resolveModelQuotaGroupBuckets === 'function'
      ? resolveModelQuotaGroupBuckets(modelCandidates, state.modelQuotaGroups)
      : [];
    const pickValid = (q) => (q && isValidQuotaFraction(q.remainingFraction) ? q : null);
    const modelQuota = typeof resolveModelQuota === 'function'
      ? (pickValid(resolveModelQuota(switcherInfo.selectedModel?.modelId || selected.modelId, configs)) || pickValid(resolveModelQuota(selected.rawText, configs)))
      : null;

    const weeklyBucket = pickTightestQuotaBucket(groupBuckets.filter(b => classifyQuotaBucketKind(b) === 'weekly'));
    const fiveHourBucket = pickTightestQuotaBucket(groupBuckets.filter(b => classifyQuotaBucketKind(b) === '5h'));
    const otherBucket = pickTightestQuotaBucket(groupBuckets.filter(b => {
      const k = classifyQuotaBucketKind(b);
      return k !== 'weekly' && k !== '5h';
    }));

    // 主行优先周额度 → 其他非 5h 窗口 → 唯一 5h → 逐模型回退
    const primaryBucket = weeklyBucket || otherBucket || fiveHourBucket || modelQuota;
    const secondary5hBucket = (weeklyBucket || otherBucket) ? fiveHourBucket : null;
    const hasPrimary = Boolean(primaryBucket && isValidQuotaFraction(primaryBucket.remainingFraction));
    const has5hToggle = Boolean(secondary5hBucket);
    const show5h = Boolean(secondary5hBucket && show5hQuota);

    if (!hasPrimary && !state.quotaSynced) {
      quotaHost.hidden = true;
      if (shortcutsPopoverOpen) closeModelShortcutsPopover();
      if (typeof syncQuotaCardAccountsButton === 'function') syncQuotaCardAccountsButton();
      return;
    }
    if (!ensureModelQuotaDocked()) return;

    const model = switcherInfo.baseLabel || selected.productLabel || selected.rawText || t('quota.label');
    const primaryUsed = hasPrimary ? calcQuotaUsedPct(primaryBucket.remainingFraction) : null;
    const primaryState = hasPrimary ? calcQuotaRowState(primaryBucket.remainingFraction, primaryUsed) : 'unknown';
    const primaryTitle = hasPrimary ? resolveQuotaWindowLabel(primaryBucket) : '';
    const primaryCountdown = (hasPrimary && primaryBucket.resetTime) ? formatQuotaResetCountdown(primaryBucket.resetTime) : '';
    const used5h = secondary5hBucket ? calcQuotaUsedPct(secondary5hBucket.remainingFraction) : null;
    const state5h = secondary5hBucket ? calcQuotaRowState(secondary5hBucket.remainingFraction, used5h) : 'unknown';

    const showRemaining = quotaDisplayMode === 'remaining';
    const primaryPercent = hasPrimary && showRemaining ? 100 - primaryUsed : primaryUsed;
    const percent5h = secondary5hBucket && showRemaining ? 100 - used5h : used5h;
    const amountKey = showRemaining ? 'quota.remaining' : 'quota.used';
    const displayModeTip = t(showRemaining ? 'quota.mode.showUsed' : 'quota.mode.showRemaining');

    quotaHost.hidden = false;
    qSetText(qDom.displayModeBtn, t(showRemaining ? 'quota.mode.remaining' : 'quota.mode.used'));
    qSetAttr(qDom.displayModeBtn, 'aria-label', displayModeTip);
    qSetAttr(qDom.displayModeBtn, 'title', displayModeTip);
    qSetAttr(quotaHost, 'data-minimized', effectiveMinimized ? 'true' : 'false');
    qSetHidden(qDom.dotBtn, !effectiveMinimized);
    qSetHidden(qDom.card, effectiveMinimized);
    if (effectiveMinimized && shortcutsPopoverOpen) closeModelShortcutsPopover();
    if (effectiveMinimized && typeof closeAccountsPopover === 'function') closeAccountsPopover();
    if (typeof syncQuotaCardAccountsButton === 'function') syncQuotaCardAccountsButton();
    qSetText(qDom.label, model);

    // 快捷切换设置按钮与已配置指示点
    if (qDom.shortcutsBtn) {
      const scTip = configuredShortcutCount > 0
        ? t('quota.shortcuts.btnTitleCount', { n: configuredShortcutCount })
        : t('quota.shortcuts.btnTitle');
      qSetAttr(qDom.shortcutsBtn, 'aria-label', scTip);
      qSetAttr(qDom.shortcutsBtn, 'title', scTip);
      qSetAttr(qDom.shortcutsBtn, 'aria-expanded', String(shortcutsPopoverOpen));
      qSetAttr(qDom.shortcutsBtn, 'data-has-shortcuts', configuredShortcutCount > 0 ? 'true' : 'false');
    }
    qSetHidden(qDom.shortcutsDot, configuredShortcutCount === 0);

    // Header 内的 Effort 展示与上下速切控件
    renderEffortControls(switcherInfo);

    // 顶部操作按钮（展开/收起 5h 与最小化）
    qSetHidden(qDom.toggle5hBtn, !has5hToggle);
    if (has5hToggle && qDom.toggle5hBtn) {
      const tip5h = show5hQuota ? t('quota.toggle5h.hide') : t('quota.toggle5h.show');
      qSetAttr(qDom.toggle5hBtn, 'aria-pressed', String(show5hQuota));
      qSetAttr(qDom.toggle5hBtn, 'aria-label', tip5h);
      qDom.toggle5hBtn.title = tip5h;
    }
    const showAlert5h = Boolean(has5hToggle && !show5hQuota && (state5h === 'warn' || state5h === 'danger'));
    qSetHidden(qDom.alertDot5h, !showAlert5h);
    if (showAlert5h) qSetAttr(qDom.alertDot5h, 'data-level', state5h);
    if (qDom.minimizeBtn) {
      const minTip = t('quota.minimize');
      qSetAttr(qDom.minimizeBtn, 'aria-label', minTip);
      qDom.minimizeBtn.title = minTip;
    }

    // 渲染主行与 5h 次行
    renderQuotaRow(qDom.primary, {
      visible: true,
      hasValue: hasPrimary,
      percent: primaryPercent,
      state: primaryState,
      title: primaryTitle,
      resetText: primaryCountdown ? (primaryTitle ? `· ${primaryCountdown}` : primaryCountdown) : '',
      amountText: hasPrimary ? t(amountKey, { percent: primaryPercent }) : t('quota.unavailable')
    });
    const countdown5h = (show5h && secondary5hBucket.resetTime) ? formatQuotaResetCountdown(secondary5hBucket.resetTime) : '';
    renderQuotaRow(qDom.fiveHour, {
      visible: show5h,
      hasValue: true,
      percent: percent5h,
      state: state5h,
      title: show5h ? (resolveQuotaWindowLabel(secondary5hBucket) || t('quota.window.5h')) : '',
      resetText: countdown5h ? `· ${countdown5h}` : '',
      amountText: show5h ? t(amountKey, { percent: percent5h }) : ''
    });

    // 渲染本机本轮周期占比（仅开启拼车本机占比开关且本机窗口匹配到配额组时显示）
    const matchedCycleGroup = (
      typeof isQuotaLocalShareEnabled === 'function' &&
      isQuotaLocalShareEnabled() &&
      typeof findQuotaCycleGroupForModel === 'function' &&
      !getRemoteSshMeta()
    )
      ? findQuotaCycleGroupForModel(modelCandidates)
      : null;
    if (qDom.localShareBtn) {
      if (matchedCycleGroup) {
        const localPctVal = typeof getGroupLocalPct === 'function' ? getGroupLocalPct(matchedCycleGroup) : (Number(matchedCycleGroup.localPct ?? matchedCycleGroup.estimatedPct ?? 0) || 0);
        const pctDisplay = typeof formatQcPct === 'function' ? formatQcPct(localPctVal) : `${Math.round(localPctVal)}%`;
        const alertState = matchedCycleGroup.alertLevel || 'none';
        qSetHidden(qDom.localShareBtn, false);
        qSetAttr(qDom.localShareBtn, 'data-alert', alertState);
        qSetText(qDom.localShareLabel, t(alertState === 'danger' ? 'qc.card.labelOver' : 'qc.card.label'));
        qSetText(qDom.localShareText, t('qc.card.pctText', { pct: pctDisplay }));
        if (qDom.localShareFill) {
          const wStr = `${Math.min(100, Math.max(0, localPctVal))}%`;
          if (qDom.localShareFill.style.width !== wStr) qDom.localShareFill.style.width = wStr;
        }
        if (qDom.localShareMark) {
          const warnLine = matchedCycleGroup.warnThresholdPct;
          const showMark = Boolean(warnLine != null && warnLine > 0 && warnLine < 100);
          qSetHidden(qDom.localShareMark, !showMark);
          if (showMark) qDom.localShareMark.style.left = `${warnLine}%`;
        }
        const totalStr = matchedCycleGroup.accountUsedPct != null ? `${matchedCycleGroup.accountUsedPct}%` : '--';
        const srcStr = t(matchedCycleGroup.pctSource === 'calibrated' ? 'qc.source.calibrated' : 'qc.source.observed');
        const startStr = typeof formatQcTimeShort === 'function' ? formatQcTimeShort(matchedCycleGroup.startedAt) : '—';
        const shareTip = t('qc.card.tip', { local: pctDisplay, total: totalStr, source: srcStr, start: startStr });
        qSetAttr(qDom.localShareBtn, 'title', shareTip);
        qSetAttr(qDom.localShareBtn, 'aria-label', shareTip);
      } else {
        qSetHidden(qDom.localShareBtn, true);
        qSetAttr(qDom.localShareBtn, 'data-alert', 'none');
        qSetText(qDom.localShareLabel, '');
        qSetText(qDom.localShareText, '');
      }
    }

    // 宿主预警状态与收起态同心环（仅当存在 5h 且未收起 5h 时展示内环，否则单环）
    const worstState = (show5h && state5h === 'danger') || primaryState === 'danger'
      ? 'danger'
      : ((show5h && state5h === 'warn') || primaryState === 'warn') ? 'warn' : primaryState;
    qSetAttr(quotaHost, 'data-quota-state', worstState);

    syncQuotaDotRing(qDom.dotOuterRing, QUOTA_DOT_OUTER_CIRC, hasPrimary, primaryPercent, primaryState);
    qSetHidden(qDom.dotInnerTrack, !show5h, true);
    qSetHidden(qDom.dotInnerRing, !show5h, true);
    syncQuotaDotRing(qDom.dotInnerRing, QUOTA_DOT_INNER_CIRC, show5h, show5h ? percent5h : null, show5h ? state5h : 'unknown');

    // 悬停完整信息
    const modelDispForTip = switcherInfo.effortLabel
      ? `${model} (${switcherInfo.effortLabel})`
      : (selected.rawText || model);
    const tooltipParts = [
      modelDispForTip,
      hasPrimary ? formatQuotaTooltipEntry(primaryBucket, primaryPercent) : t('quota.unavailable')
    ];
    if (secondary5hBucket) tooltipParts.push(formatQuotaTooltipEntry(secondary5hBucket, percent5h));
    const tooltip = tooltipParts.filter(Boolean).join(' · ');
    if (qDom.card.title !== tooltip) qDom.card.title = tooltip;
    if (qDom.dotBtn) {
      const dotTip = `${tooltip} · ${t('quota.expand')}`;
      if (qDom.dotBtn.title !== dotTip) qDom.dotBtn.title = dotTip;
      qSetAttr(qDom.dotBtn, 'aria-label', t('quota.expand'));
    }

    if (shortcutsPopoverOpen) {
      positionModelShortcutsPopover();
    }
  }

  function getModelQuotaStateSnapshot() {
    const info = lastRenderedEffortState || inspectHostModelSwitcherState();
    return {
      hidden: quotaHost.hidden,
      dock: quotaHost.getAttribute('data-dock'),
      minimized: quotaHost.getAttribute('data-minimized') === 'true',
      dotVisible: !qDom.dotBtn?.hidden,
      dotOuterState: qDom.dotOuterRing?.getAttribute('data-state') || '',
      dotOuterDash: qDom.dotOuterRing?.getAttribute('stroke-dasharray') || '',
      dotOuterOpacity: qDom.dotOuterRing?.getAttribute('stroke-opacity') || '',
      dotInnerVisible: !qDom.dotInnerTrack?.hidden && !qDom.dotInnerRing?.hidden,
      dotInnerState: qDom.dotInnerRing?.getAttribute('data-state') || '',
      dotInnerDash: qDom.dotInnerRing?.getAttribute('stroke-dasharray') || '',
      dotInnerOpacity: qDom.dotInnerRing?.getAttribute('stroke-opacity') || '',
      dotTitle: qDom.dotBtn?.title || '',
      cardVisible: !qDom.card?.hidden,
      quotaState: quotaHost.getAttribute('data-quota-state'),
      label: qDom.label?.textContent || '',
      effortVisible: !qDom.effortBar?.hidden,
      effortValue: qDom.effortValue?.textContent || '',
      effortStepperVisible: !qDom.effortStepper?.hidden,
      effortCanUp: Boolean(qDom.effortUpBtn && !qDom.effortUpBtn.disabled),
      effortCanDown: Boolean(qDom.effortDownBtn && !qDom.effortDownBtn.disabled),
      effortOptions: (info?.efforts || []).map(e => e.label),
      shortcutsPopoverOpen,
      shortcutsCount: countConfiguredModelShortcuts(modelShortcutsConfig),
      shortcutsDotVisible: !qDom.shortcutsDot?.hidden,
      primaryTitle: qDom.primary.title?.textContent || '',
      primaryReset: qDom.primary.reset?.hidden ? '' : (qDom.primary.reset?.textContent || ''),
      amount: qDom.primary.amount?.textContent || '',
      progressValue: qDom.primary.progress?.hasAttribute('aria-valuenow') ? Number(qDom.primary.progress.getAttribute('aria-valuenow')) : null,
      primaryState: qDom.primary.row?.getAttribute('data-state') || '',
      toggle5hVisible: !qDom.toggle5hBtn?.hidden,
      alertDot5hVisible: !qDom.alertDot5h?.hidden,
      show5hRow: !qDom.fiveHour.row?.hidden,
      title5h: qDom.fiveHour.title?.textContent || '',
      reset5h: qDom.fiveHour.reset?.hidden ? '' : (qDom.fiveHour.reset?.textContent || ''),
      amount5h: qDom.fiveHour.amount?.textContent || '',
      progress5hValue: qDom.fiveHour.progress?.hasAttribute('aria-valuenow') ? Number(qDom.fiveHour.progress.getAttribute('aria-valuenow')) : null,
      state5h: qDom.fiveHour.row?.getAttribute('data-state') || '',
      title: qDom.card?.title || '',
      configsCount: state.modelQuotaConfigs.length,
      groupsCount: state.modelQuotaGroups.length,
      quotaSynced: state.quotaSynced,
      localShareVisible: Boolean(qDom.localShareBtn && !qDom.localShareBtn.hidden),
      localShareText: qDom.localShareText?.textContent || '',
      localShareAlert: qDom.localShareBtn?.getAttribute('data-alert') || 'none'
    };
  }

  function disposeModelQuota() {
    closeModelShortcutsPopover();
    if (shortcutStatusTimer) { clearTimeout(shortcutStatusTimer); shortcutStatusTimer = null; }
    if (switchToastTimer) { clearTimeout(switchToastTimer); switchToastTimer = null; }
    try { window.removeEventListener?.('keydown', onModelShortcutsKeydown, true); } catch {}
    try { window.removeEventListener?.('resize', positionModelShortcutsPopover); } catch {}
    try { document.removeEventListener?.('mousedown', onShortcutsOutsideMouseDown, true); } catch {}
    try { quotaNavResizeObserver?.disconnect(); } catch {}
    quotaNavResizeObserver = null;
    observedQuotaNav = null;
    try { shortcutsHost.remove(); } catch {}
    try { quotaHost.remove(); } catch {}
  }

  // =========================================================================
  // 本轮重置周期本机占比：默认关闭（拼车按需开启）、自动观测、百分比校准、预警与极简复制
  // =========================================================================
  const QC_ENABLED_STORAGE_KEY = 'ag_quota_local_share_enabled_v1';
  let quotaLocalShareEnabled = false;
  let currentQuotaCycleSummary = null;
  let qcConfigDrawerOpen = false;
  let qcConfigHydratedSig = '';
  let qcFeedbackTimer = null;
  let qcCopyBtnTimer = null;
  let qcResetConfirmKey = null;
  let qcResetConfirmTimer = null;
  let lastCopiedQuotaCycleReport = '';

  (() => {
    const bootUi = (typeof window !== 'undefined' && window.__AGContextMeterSettings?.uiPreferences) || null;
    if (bootUi && typeof bootUi.quotaLocalShareEnabled === 'boolean') {
      quotaLocalShareEnabled = bootUi.quotaLocalShareEnabled;
      return;
    }
    try {
      const saved = localStorage?.getItem(QC_ENABLED_STORAGE_KEY);
      if (saved === 'true' || saved === 'false') {
        quotaLocalShareEnabled = saved === 'true';
      }
    } catch {}
  })();

  const qcSettingsCardEl = el('quota-share-settings-card');
  const qcSettingsBadgeEl = el('quota-share-settings-badge');
  const qcSettingsToggleBtn = el('btn-toggle-quota-local-share');
  const qcCardEl = el('quota-cycle-card');
  const qcGroupsEl = el('qc-groups');
  const qcFeedbackEl = el('qc-feedback');
  const qcConfigDrawerEl = el('qc-config-drawer');
  const qcCfgGroupsEl = el('qc-cfg-groups');
  const qcBtnCopy = el('btn-qc-copy');
  const qcBtnConfig = el('btn-qc-config');
  const qcBtnResetAll = el('btn-qc-reset-all');
  const qcBtnResetWeights = el('btn-qc-reset-weights');
  const qcBtnSaveConfig = el('btn-qc-save-config');
  const qcInputWIn = el('qc-w-input');
  const qcInputWOut = el('qc-w-output');
  const qcInputWCache = el('qc-w-cache');

  function formatQcPct(pct) {
    const n = Math.max(0, Number(pct) || 0);
    if (n === 0) return '0%';
    if (n >= 10 || Math.abs(n - Math.round(n)) < 0.05) return `${Math.round(n)}%`;
    return `${Number(n.toFixed(1))}%`;
  }

  function formatQcTimeShort(tsOrIso) {
    if (!tsOrIso) return '—';
    const d = new Date(tsOrIso);
    if (Number.isNaN(d.getTime())) return '—';
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const h = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${m}/${day} ${h}:${min}`;
  }

  function formatQcReason(reason) {
    const key = `qc.reason.${reason || 'initial'}`;
    const res = t(key);
    return res !== key ? res : t('qc.reason.initial');
  }

  function showQcFeedback(text, tone = 'ok', ttlMs = 3600) {
    if (!qcFeedbackEl) return;
    if (qcFeedbackTimer) { clearTimeout(qcFeedbackTimer); qcFeedbackTimer = null; }
    if (!text) {
      qcFeedbackEl.hidden = true;
      qcFeedbackEl.textContent = '';
      return;
    }
    qcFeedbackEl.textContent = text;
    qcFeedbackEl.setAttribute('data-tone', tone);
    qcFeedbackEl.hidden = false;
    if (ttlMs > 0) {
      qcFeedbackTimer = setTimeout(() => {
        qcFeedbackTimer = null;
        if (!state.disposed && qcFeedbackEl) {
          qcFeedbackEl.hidden = true;
        }
      }, ttlMs);
    }
  }

  function clearQcResetConfirm() {
    if (qcResetConfirmTimer) { clearTimeout(qcResetConfirmTimer); qcResetConfirmTimer = null; }
    const hadConfirm = qcResetConfirmKey !== null;
    qcResetConfirmKey = null;
    if (qcBtnResetAll) {
      removeClass(qcBtnResetAll, 'is-confirm');
      qcBtnResetAll.textContent = t('qc.btn.resetAll');
    }
    if (hadConfirm && currentQuotaCycleSummary) {
      renderQuotaCycleGroupsList(currentQuotaCycleSummary);
    }
  }

  function armQcResetConfirm(key) {
    if (qcResetConfirmTimer) clearTimeout(qcResetConfirmTimer);
    qcResetConfirmKey = key;
    if (key === '__all__' && qcBtnResetAll) {
      addClass(qcBtnResetAll, 'is-confirm');
      qcBtnResetAll.textContent = t('qc.btn.resetConfirm');
    } else if (currentQuotaCycleSummary) {
      renderQuotaCycleGroupsList(currentQuotaCycleSummary);
    }
    qcResetConfirmTimer = setTimeout(() => {
      qcResetConfirmTimer = null;
      clearQcResetConfirm();
    }, 5000);
  }

  function normalizeQcGroupMatchKey(name) {
    return String(name || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'default';
  }

  function findQuotaCycleGroupForModel(modelCandidates) {
    const summary = currentQuotaCycleSummary;
    if (!summary || summary.supported === false || !Array.isArray(summary.groups) || !summary.groups.length) {
      return null;
    }
    const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
    if (core && typeof core.findMatchedQuotaGroup === 'function') {
      const pseudoGroups = summary.groups.map(g => ({ displayName: g.displayName, buckets: [] }));
      const matched = core.findMatchedQuotaGroup(modelCandidates, pseudoGroups);
      if (matched) {
        const key = normalizeQcGroupMatchKey(matched.displayName);
        const found = summary.groups.find(g => g.groupKey === key);
        if (found) return found;
      }
    }
    return summary.groups.length === 1 ? summary.groups[0] : null;
  }

  function getGroupLocalPct(g) {
    if (!g || typeof g !== 'object') return 0;
    if (g.localPct != null && Number.isFinite(Number(g.localPct))) return Number(g.localPct);
    if (g.estimatedPct != null && Number.isFinite(Number(g.estimatedPct))) return Number(g.estimatedPct);
    if (g.observedLocalPct != null && Number.isFinite(Number(g.observedLocalPct))) return Number(g.observedLocalPct);
    return 0;
  }

  function buildQuotaCycleCopyText(summary = currentQuotaCycleSummary) {
    if (!summary || !Array.isArray(summary.groups) || !summary.groups.length) return '';
    const lang = typeof getPanelLanguage === 'function' ? getPanelLanguage() : 'zh-CN';
    const isEn = lang === 'en';
    const isTw = lang === 'zh-TW';

    const formatRow = (g) => {
      const localStr = formatQcPct(getGroupLocalPct(g));
      const totalStr = g.accountUsedPct != null ? `${g.accountUsedPct}%` : '--';
      const resetStr = g.resetTime
        ? (isEn
            ? `resets ${formatQcTimeShort(g.resetTime)}`
            : `${typeof formatResetTimeZh === 'function' ? formatResetTimeZh(g.resetTime) : formatQcTimeShort(g.resetTime)} 重置`)
        : '';
      if (isEn) {
        return `${g.displayName}: Local ~${localStr} / Account ${totalStr}${resetStr ? ` (${resetStr})` : ''}`;
      }
      if (isTw) {
        return `${g.displayName}：本機約 ${localStr} / 帳號總 ${totalStr}${resetStr ? `（${resetStr}）` : ''}`;
      }
      return `${g.displayName}：本机约 ${localStr} / 账号总 ${totalStr}${resetStr ? `（${resetStr}）` : ''}`;
    };

    if (summary.groups.length === 1) {
      const prefix = isEn ? 'Local cycle share — ' : (isTw ? '本輪本機用量 — ' : '本轮本机用量 — ');
      return `${prefix}${formatRow(summary.groups[0])}`;
    }

    const header = isEn ? 'Local cycle share:' : (isTw ? '本輪本機用量：' : '本轮本机用量：');
    return [header, ...summary.groups.map(g => `- ${formatRow(g)}`)].join('\n');
  }

  async function copyQuotaCycleReport() {
    const text = buildQuotaCycleCopyText(currentQuotaCycleSummary);
    if (!text) return false;
    lastCopiedQuotaCycleReport = text;
    let copied = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {}
    if (!copied && typeof document !== 'undefined' && typeof document.execCommand === 'function') {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body?.appendChild(ta);
        ta.select?.();
        copied = Boolean(document.execCommand('copy'));
        ta.remove();
      } catch {}
    }
    if (qcBtnCopy) {
      if (qcCopyBtnTimer) clearTimeout(qcCopyBtnTimer);
      qcBtnCopy.textContent = copied ? t('qc.btn.copied') : t('qc.btn.copyFail');
      qcCopyBtnTimer = setTimeout(() => {
        qcCopyBtnTimer = null;
        if (!state.disposed && qcBtnCopy) qcBtnCopy.textContent = t('qc.btn.copy');
      }, 2200);
    }
    return copied;
  }

  function hydrateQuotaCycleConfigInputs(summary, force = false) {
    if (!summary || !qcCfgGroupsEl) return;
    const w = summary.weights || { input: 1, output: 4, cacheRead: 0.1 };
    const sig = `${currentPanelLanguage}|${summary.accountEmail || ''}|${w.input}:${w.output}:${w.cacheRead}|${(summary.groups || []).map(g => `${g.groupKey}:${g.pctSource || ''}:${g.warnThresholdPct ?? ''}`).join(',')}`;
    if (!force && sig === qcConfigHydratedSig && qcCfgGroupsEl.children.length > 0) return;
    qcConfigHydratedSig = sig;

    if (qcInputWIn) qcInputWIn.value = String(w.input ?? 1);
    if (qcInputWOut) qcInputWOut.value = String(w.output ?? 4);
    if (qcInputWCache) qcInputWCache.value = String(w.cacheRead ?? 0.1);

    qcCfgGroupsEl.replaceChildren();
    for (const g of (summary.groups || [])) {
      const row = document.createElement('div');
      row.className = 'qc-cfg-group-row';
      row.setAttribute('data-group-key', g.groupKey);

      const lbl = document.createElement('span');
      lbl.className = 'qc-cfg-group-lbl';
      lbl.textContent = g.displayName;
      lbl.title = g.displayName;

      const warnInput = document.createElement('input');
      warnInput.className = 'qc-cfg-input';
      warnInput.type = 'number';
      warnInput.min = '0';
      warnInput.max = '100';
      warnInput.step = '1';
      warnInput.setAttribute('data-qc-field', 'warnPct');
      warnInput.setAttribute('data-group-key', g.groupKey);
      warnInput.setAttribute('placeholder', t('qc.cfg.warnPlaceholder'));
      warnInput.value = g.warnThresholdPct != null ? String(g.warnThresholdPct) : '';

      const actualInput = document.createElement('input');
      actualInput.className = 'qc-cfg-input';
      actualInput.type = 'number';
      actualInput.min = '0';
      actualInput.max = '100';
      actualInput.step = '1';
      actualInput.setAttribute('data-qc-field', 'actualPct');
      actualInput.setAttribute('data-group-key', g.groupKey);
      actualInput.setAttribute('placeholder', t('qc.cfg.actualPlaceholder'));
      actualInput.value = '';

      row.appendChild(lbl);
      row.appendChild(warnInput);
      row.appendChild(actualInput);

      if (g.pctSource === 'calibrated') {
        const autoBtn = document.createElement('button');
        autoBtn.className = 'qc-mini-btn';
        autoBtn.type = 'button';
        autoBtn.textContent = t('qc.btn.clearCal');
        autoBtn.title = t('qc.btn.clearCalTip');
        autoBtn.addEventListener('click', () => { void triggerQuotaCycleCalibrate(g.groupKey, { clearReference: true }); });
        row.appendChild(autoBtn);
      } else {
        const spacer = document.createElement('span');
        row.appendChild(spacer);
      }

      qcCfgGroupsEl.appendChild(row);
    }
  }

  function applyUpdatedQuotaCycleSummary(nextSummary) {
    if (!nextSummary || typeof nextSummary !== 'object') return;
    currentQuotaCycleSummary = nextSummary;
    ANTIGRAVITY_TOKEN_DATA.quotaCycleSummary = nextSummary;
    if (ANTIGRAVITY_TOKEN_DATA.rawPayload && typeof ANTIGRAVITY_TOKEN_DATA.rawPayload === 'object') {
      ANTIGRAVITY_TOKEN_DATA.rawPayload.quotaCycleSummary = nextSummary;
    }
    renderQuotaCycleCard(nextSummary, { forceHydrateConfig: qcConfigDrawerOpen });
    if (typeof renderModelQuota === 'function') renderModelQuota(true);
  }

  async function saveQuotaCycleConfigFromUI() {
    const saveApi = typeof window !== 'undefined' ? window.contextMeterAPI?.saveQuotaCycleConfig : null;
    const calApi = typeof window !== 'undefined' ? window.contextMeterAPI?.calibrateQuotaCycle : null;
    if (typeof saveApi !== 'function') {
      showQcFeedback(t('msg.noHostBridge'), 'warn');
      return { ok: false, error: t('msg.noHostBridge') };
    }
    const weights = {
      input: Number(qcInputWIn?.value),
      output: Number(qcInputWOut?.value),
      cacheRead: Number(qcInputWCache?.value)
    };
    const groups = {};
    const pendingActualCalibrations = [];
    if (qcCfgGroupsEl) {
      for (const row of qcCfgGroupsEl.children) {
        const gk = row.getAttribute?.('data-group-key');
        if (!gk) continue;
        const warnEl = row.querySelector?.('[data-qc-field="warnPct"]');
        const actualEl = row.querySelector?.('[data-qc-field="actualPct"]');
        const rawWarn = String(warnEl?.value ?? '').trim();
        const rawActual = String(actualEl?.value ?? '').trim();
        const warnNum = rawWarn !== '' ? Number(rawWarn) : null;
        groups[gk] = {
          warnThresholdPct: Number.isFinite(warnNum) && warnNum > 0 && warnNum <= 100 ? warnNum : null
        };
        if (rawActual !== '') {
          const actualNum = Number(rawActual);
          if (Number.isFinite(actualNum) && actualNum > 0 && actualNum <= 100) {
            pendingActualCalibrations.push({ groupKey: gk, actualPct: actualNum });
          }
        }
      }
    }
    try {
      let lastRes = await saveApi({
        accountEmail: currentQuotaCycleSummary?.accountEmail || undefined,
        weights,
        groups
      });
      if (!lastRes?.ok) {
        showQcFeedback(lastRes?.error || t('msg.unknownErr'), 'warn');
        return lastRes || { ok: false };
      }
      if (pendingActualCalibrations.length && typeof calApi === 'function') {
        for (const item of pendingActualCalibrations) {
          const calRes = await calApi({
            accountEmail: currentQuotaCycleSummary?.accountEmail || undefined,
            groupKey: item.groupKey,
            actualPct: item.actualPct
          });
          if (!calRes?.ok) {
            if (lastRes.summary) applyUpdatedQuotaCycleSummary(lastRes.summary);
            showQcFeedback(calRes?.error || t('msg.unknownErr'), 'warn', 4200);
            return calRes || { ok: false };
          }
          lastRes = calRes;
        }
      }
      if (lastRes.summary) applyUpdatedQuotaCycleSummary(lastRes.summary);
      showQcFeedback(t('qc.cfg.saved'), 'ok');
      return lastRes;
    } catch (err) {
      showQcFeedback(err?.message || t('msg.unknownErr'), 'warn');
      return { ok: false, error: err?.message };
    }
  }

  async function triggerQuotaCycleReset(groupKey = null) {
    const apiFn = typeof window !== 'undefined' ? window.contextMeterAPI?.resetQuotaCycle : null;
    if (typeof apiFn !== 'function') {
      showQcFeedback(t('msg.noHostBridge'), 'warn');
      return { ok: false, error: t('msg.noHostBridge') };
    }
    try {
      const res = await apiFn({
        accountEmail: currentQuotaCycleSummary?.accountEmail || undefined,
        groupKey: groupKey || null
      });
      clearQcResetConfirm();
      if (!res?.ok) {
        showQcFeedback(res?.error || t('msg.unknownErr'), 'warn');
        return res || { ok: false };
      }
      if (res.summary) applyUpdatedQuotaCycleSummary(res.summary);
      showQcFeedback(t('qc.cfg.resetDone'), 'ok');
      return res;
    } catch (err) {
      clearQcResetConfirm();
      showQcFeedback(err?.message || t('msg.unknownErr'), 'warn');
      return { ok: false, error: err?.message };
    }
  }

  async function triggerQuotaCycleCalibrate(groupKey, extra = {}) {
    const apiFn = typeof window !== 'undefined' ? window.contextMeterAPI?.calibrateQuotaCycle : null;
    if (typeof apiFn !== 'function') {
      showQcFeedback(t('msg.noHostBridge'), 'warn');
      return { ok: false, error: t('msg.noHostBridge') };
    }
    try {
      const res = await apiFn({
        accountEmail: currentQuotaCycleSummary?.accountEmail || undefined,
        groupKey,
        ...(extra && typeof extra === 'object' ? extra : {})
      });
      if (!res?.ok) {
        showQcFeedback(res?.error || t('msg.unknownErr'), 'warn', 4200);
        return res || { ok: false };
      }
      if (res.summary) applyUpdatedQuotaCycleSummary(res.summary);
      showQcFeedback(extra?.clearReference ? t('qc.cfg.cleared') : t('qc.cfg.calibrated'), 'ok', 3600);
      return res;
    } catch (err) {
      showQcFeedback(err?.message || t('msg.unknownErr'), 'warn');
      return { ok: false, error: err?.message };
    }
  }

  function renderQuotaCycleGroupsList(summary) {
    if (!qcGroupsEl) return;
    qcGroupsEl.replaceChildren();
    if (!summary || !Array.isArray(summary.groups) || !summary.groups.length) {
      const empty = document.createElement('div');
      empty.className = 'qc-empty';
      empty.textContent = summary?.supported === false ? t('qc.sshUnsupported') : t('qc.empty');
      qcGroupsEl.appendChild(empty);
      return;
    }

    for (const g of summary.groups) {
      const localPct = getGroupLocalPct(g);
      const localPctStr = formatQcPct(localPct);
      const alertState = g.alertLevel || 'none';

      const row = document.createElement('div');
      row.className = 'qc-group-row';
      row.setAttribute('data-group-key', g.groupKey);
      row.setAttribute('data-alert', alertState);

      // Row 1: group name, countdown & reset reason, quick actions
      const top = document.createElement('div');
      top.className = 'qc-group-top';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'qc-group-name-wrap';

      const nameEl = document.createElement('span');
      nameEl.className = 'qc-group-name';
      nameEl.textContent = g.displayName;
      nameWrap.appendChild(nameEl);

      const metaParts = [];
      if (g.resetTime && typeof formatQuotaResetCountdown === 'function') {
        const cd = formatQuotaResetCountdown(g.resetTime);
        if (cd) metaParts.push(cd);
      }
      if (g.resetReason && g.resetReason !== 'initial') {
        metaParts.push(formatQcReason(g.resetReason));
      }
      metaParts.push(t(g.pctSource === 'calibrated' ? 'qc.source.calibrated' : 'qc.source.observed'));

      const metaEl = document.createElement('span');
      metaEl.className = 'qc-group-meta';
      metaEl.textContent = metaParts.join(' · ');
      nameWrap.appendChild(metaEl);

      const rightActions = document.createElement('div');
      rightActions.className = 'qc-group-right';

      if (g.canCalibrate && g.observedAccountDrop && g.pctSource !== 'calibrated') {
        const calBtn = document.createElement('button');
        calBtn.className = 'qc-mini-btn';
        calBtn.type = 'button';
        calBtn.textContent = `⚡ ${t('qc.btn.calibrate')}`;
        calBtn.title = t('qc.btn.calibrateTip', { drop: Math.round(g.observedAccountDrop * 100) });
        calBtn.addEventListener('click', () => { void triggerQuotaCycleCalibrate(g.groupKey); });
        rightActions.appendChild(calBtn);
      }

      const resetBtn = document.createElement('button');
      const isArmed = qcResetConfirmKey === g.groupKey;
      resetBtn.className = `qc-mini-btn${isArmed ? ' is-confirm' : ''}`;
      resetBtn.type = 'button';
      resetBtn.textContent = isArmed ? t('qc.btn.resetConfirm') : '↻';
      resetBtn.title = t('qc.btn.resetGroupTip');
      resetBtn.setAttribute('aria-label', t('qc.btn.resetGroupTip'));
      resetBtn.addEventListener('click', () => {
        if (qcResetConfirmKey === g.groupKey) {
          void triggerQuotaCycleReset(g.groupKey);
        } else {
          armQcResetConfirm(g.groupKey);
        }
      });
      rightActions.appendChild(resetBtn);

      top.appendChild(nameWrap);
      top.appendChild(rightActions);
      row.appendChild(top);

      // Row 2: Prominent percentage hero + account total
      const hero = document.createElement('div');
      hero.className = 'qc-group-hero';

      const heroLeft = document.createElement('div');
      heroLeft.className = 'qc-hero-left';

      const pctEl = document.createElement('span');
      pctEl.className = 'qc-local-pct';
      pctEl.textContent = t('qc.localMain', { pct: localPctStr });
      heroLeft.appendChild(pctEl);

      if ((alertState === 'danger' || alertState === 'warn') && g.warnThresholdPct != null) {
        const pill = document.createElement('span');
        pill.className = 'qc-alert-pill';
        pill.setAttribute('data-alert', alertState);
        pill.textContent = t(alertState === 'danger' ? 'qc.warnTag' : 'qc.nearTag', { warn: g.warnThresholdPct });
        heroLeft.appendChild(pill);
      }

      const heroRight = document.createElement('span');
      heroRight.className = 'qc-hero-right';
      const rightParts = [
        g.accountUsedPct != null ? t('qc.accountTotal', { pct: g.accountUsedPct }) : t('qc.accountUnknown')
      ];
      if (g.warnThresholdPct != null) {
        rightParts.push(t('qc.warnLine', { warn: g.warnThresholdPct }));
      }
      heroRight.textContent = rightParts.join(' · ');

      hero.appendChild(heroLeft);
      hero.appendChild(heroRight);
      row.appendChild(hero);

      // Row 3: Stacked comparison bar (account total underlay + prominent local share overlay + alert tick)
      const track = document.createElement('div');
      track.className = 'qc-bar-track';

      if (g.accountUsedPct != null && g.accountUsedPct > 0) {
        const accBar = document.createElement('div');
        accBar.className = 'qc-bar-account';
        accBar.style.width = `${Math.min(100, Math.max(0, g.accountUsedPct))}%`;
        track.appendChild(accBar);
      }

      const localBar = document.createElement('div');
      localBar.className = 'qc-bar-local';
      localBar.style.width = `${Math.min(100, Math.max(0, localPct))}%`;
      track.appendChild(localBar);

      if (g.warnThresholdPct != null && g.warnThresholdPct > 0 && g.warnThresholdPct < 100) {
        const mark = document.createElement('div');
        mark.className = 'qc-bar-warn-mark';
        mark.style.left = `${g.warnThresholdPct}%`;
        track.appendChild(mark);
      }
      row.appendChild(track);

      qcGroupsEl.appendChild(row);
    }
  }

  function isQuotaLocalShareEnabled() {
    return Boolean(quotaLocalShareEnabled);
  }

  function renderQuotaCycleSettingsUI() {
    if (qcSettingsCardEl) {
      qcSettingsCardEl.hidden = Boolean(getRemoteSshMeta());
    }
    const enabled = Boolean(quotaLocalShareEnabled);
    if (qcSettingsToggleBtn) {
      qcSettingsToggleBtn.setAttribute('aria-checked', String(enabled));
      qcSettingsToggleBtn.setAttribute('data-checked', String(enabled));
    }
    if (qcSettingsBadgeEl) {
      qcSettingsBadgeEl.textContent = t(enabled ? 'settings.quotaShare.badgeOn' : 'settings.quotaShare.badgeOff');
      qcSettingsBadgeEl.className = `key-pill ${enabled ? 'pill-ok' : 'pill-muted'}`;
    }
  }

  function setQuotaLocalShareEnabled(next, persist = true) {
    const val = Boolean(next);
    quotaLocalShareEnabled = val;
    if (persist) {
      userActionSeq++;
      try { localStorage?.setItem(QC_ENABLED_STORAGE_KEY, String(val)); } catch {}
      try {
        if (typeof window !== 'undefined' && window.__AGContextMeterSettings && typeof window.__AGContextMeterSettings === 'object') {
          window.__AGContextMeterSettings.uiPreferences = {
            ...(window.__AGContextMeterSettings.uiPreferences || {}),
            quotaLocalShareEnabled: val
          };
        }
      } catch {}
      if (typeof saveSettingsPayloadBridge === 'function') {
        void saveSettingsPayloadBridge({ uiPreferences: { quotaLocalShareEnabled: val } });
      }
    }
    renderQuotaCycleSettingsUI();
    renderQuotaCycleCard();
    if (typeof renderModelQuota === 'function') renderModelQuota(true);
    return val;
  }

  function hydrateQuotaLocalSharePref(uiPrefs) {
    if (!uiPrefs || typeof uiPrefs !== 'object' || typeof uiPrefs.quotaLocalShareEnabled !== 'boolean') {
      return false;
    }
    const changed = uiPrefs.quotaLocalShareEnabled !== quotaLocalShareEnabled;
    quotaLocalShareEnabled = uiPrefs.quotaLocalShareEnabled;
    try { localStorage?.setItem(QC_ENABLED_STORAGE_KEY, String(quotaLocalShareEnabled)); } catch {}
    renderQuotaCycleSettingsUI();
    if (changed) {
      renderQuotaCycleCard();
      if (typeof renderModelQuota === 'function') renderModelQuota(true);
    }
    return changed;
  }

  qcSettingsToggleBtn?.addEventListener('click', () => {
    setQuotaLocalShareEnabled(!quotaLocalShareEnabled, true);
  });

  function renderQuotaCycleCard(summary = currentQuotaCycleSummary, opts = {}) {
    if (!qcCardEl) return;
    if (summary !== undefined) currentQuotaCycleSummary = summary;
    const data = currentQuotaCycleSummary;
    const isSsh = Boolean(getRemoteSshMeta()) || data?.supported === false;
    if (!quotaLocalShareEnabled || isSsh || !data || !data.ready) {
      qcCardEl.hidden = true;
      return;
    }

    qcCardEl.hidden = false;
    renderQuotaCycleGroupsList(data);
    if (qcConfigDrawerEl) {
      qcConfigDrawerEl.hidden = !qcConfigDrawerOpen;
    }
    if (qcBtnConfig) {
      qcBtnConfig.setAttribute('aria-expanded', String(qcConfigDrawerOpen));
    }
    if (qcConfigDrawerOpen || opts.forceHydrateConfig) {
      hydrateQuotaCycleConfigInputs(data, Boolean(opts.forceHydrateConfig));
    }
  }

  qcBtnCopy?.addEventListener('click', () => { void copyQuotaCycleReport(); });
  qcBtnConfig?.addEventListener('click', () => {
    qcConfigDrawerOpen = !qcConfigDrawerOpen;
    if (qcConfigDrawerEl) qcConfigDrawerEl.hidden = !qcConfigDrawerOpen;
    qcBtnConfig.setAttribute('aria-expanded', String(qcConfigDrawerOpen));
    if (qcConfigDrawerOpen && currentQuotaCycleSummary) {
      hydrateQuotaCycleConfigInputs(currentQuotaCycleSummary, true);
    }
  });
  qcBtnResetAll?.addEventListener('click', () => {
    if (qcResetConfirmKey === '__all__') {
      void triggerQuotaCycleReset(null);
    } else {
      armQcResetConfirm('__all__');
    }
  });
  qcBtnResetWeights?.addEventListener('click', () => {
    if (qcInputWIn) qcInputWIn.value = '1';
    if (qcInputWOut) qcInputWOut.value = '4';
    if (qcInputWCache) qcInputWCache.value = '0.1';
  });
  qcBtnSaveConfig?.addEventListener('click', () => { void saveQuotaCycleConfigFromUI(); });

  function getQuotaCycleSnapshotForTest() {
    return {
      enabled: Boolean(quotaLocalShareEnabled),
      visible: Boolean(qcCardEl && !qcCardEl.hidden),
      configOpen: qcConfigDrawerOpen,
      groupsCount: currentQuotaCycleSummary?.groups?.length || 0,
      lastCopiedReport: lastCopiedQuotaCycleReport,
      summary: currentQuotaCycleSummary
    };
  }

  function disposeQuotaCycle() {
    if (qcFeedbackTimer) { clearTimeout(qcFeedbackTimer); qcFeedbackTimer = null; }
    if (qcCopyBtnTimer) { clearTimeout(qcCopyBtnTimer); qcCopyBtnTimer = null; }
    if (qcResetConfirmTimer) { clearTimeout(qcResetConfirmTimer); qcResetConfirmTimer = null; }
    qcResetConfirmKey = null;
  }

  // =========================================================================
  // 多账号冷切换模块（macOS 系统钥匙串外部接力冷切，零明文落盘，共享历史对话）
  // - 主入口：左下角模型额度卡片标题栏人像按钮 → 独立 Shadow DOM 浮层
  // - 未登录兜底：登录页左下角快捷胶囊按钮（#acc-login-pill）+「配置」页账号卡片
  // =========================================================================
  var accountsHost = document.createElement('div');
  accountsHost.id = 'ag-accounts-host';
  var accountsShadow = accountsHost.attachShadow({ mode: 'open' });
  accountsShadow.innerHTML = `<style>
    :host{
      position:fixed;left:0;top:0;width:0;height:0;z-index:2147482510;
      -webkit-app-region:no-drag;user-select:none;
      --ag-acc-bg:var(--ag-custom-panel-bg,rgba(24,24,27,0.96));
      --ag-acc-card:rgba(255,255,255,0.045);
      --ag-acc-card-hover:rgba(255,255,255,0.08);
      --ag-acc-border:rgba(255,255,255,0.12);
      --ag-acc-border-subtle:rgba(255,255,255,0.08);
      --ag-acc-text:#ececef;
      --ag-acc-sub:#a1a1aa;
      --ag-acc-muted:#71717a;
      --ag-acc-accent:#a78bfa;
      --ag-acc-accent-bg:rgba(167,139,250,0.16);
      --ag-acc-ok:#34d399;
      --ag-acc-ok-bg:rgba(52,211,153,0.14);
      --ag-acc-warn:#f59e0b;
      --ag-acc-warn-bg:rgba(245,158,11,0.14);
      --ag-acc-danger:#f87171;
      --ag-acc-danger-bg:rgba(248,113,113,0.14);
      --ag-acc-btn-hover:rgba(255,255,255,0.09);
      --ag-acc-shadow:0 12px 32px rgba(0,0,0,0.45),0 2px 8px rgba(0,0,0,0.28);
      color-scheme:dark;
    }
    :host([data-theme="light"]),
    :host([data-panel-tone="light"]){
      --ag-acc-bg:var(--ag-custom-panel-bg,rgba(255,255,255,0.97));
      --ag-acc-card:rgba(0,0,0,0.032);
      --ag-acc-card-hover:rgba(0,0,0,0.06);
      --ag-acc-border:rgba(0,0,0,0.12);
      --ag-acc-border-subtle:rgba(0,0,0,0.07);
      --ag-acc-text:#18181b;
      --ag-acc-sub:#52525b;
      --ag-acc-muted:#71717a;
      --ag-acc-accent:#7c3aed;
      --ag-acc-accent-bg:rgba(124,58,237,0.12);
      --ag-acc-ok:#059669;
      --ag-acc-ok-bg:rgba(5,150,105,0.11);
      --ag-acc-warn:#d97706;
      --ag-acc-warn-bg:rgba(217,119,6,0.12);
      --ag-acc-danger:#dc2626;
      --ag-acc-danger-bg:rgba(220,38,38,0.11);
      --ag-acc-btn-hover:rgba(0,0,0,0.07);
      --ag-acc-shadow:0 12px 30px rgba(0,0,0,0.14),0 2px 8px rgba(0,0,0,0.08);
      color-scheme:light;
    }
    #acc-login-pill{
      position:fixed;left:14px;bottom:14px;display:inline-flex;align-items:center;gap:6px;
      padding:6px 11px;border-radius:999px;border:1px solid var(--ag-acc-border);
      background:var(--ag-acc-bg);color:var(--ag-acc-text);
      backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
      box-shadow:var(--ag-acc-shadow);cursor:pointer;
      font:500 11.5px/1.2 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;
      transition:border-color .14s ease,background-color .14s ease;
    }
    #acc-login-pill:hover{border-color:var(--ag-acc-accent)}
    #acc-login-pill[hidden]{display:none!important}
    #acc-login-pill svg{width:13px;height:13px;flex-shrink:0;color:var(--ag-acc-accent)}
    [popover]{
      inset:auto;
      margin:0;
      padding:0;
      color:inherit;
    }
    [popover]::backdrop{
      background:transparent;
      pointer-events:none;
    }
    @supports selector(:popover-open){
      #accounts-popover[popover]:not(:popover-open){
        display:none!important;
      }
    }
    #accounts-popover{
      position:fixed;left:12px;bottom:12px;width:320px;max-width:calc(100vw - 24px);
      max-height:min(490px,calc(100vh - 24px));display:flex;flex-direction:column;
      border:1px solid var(--ag-acc-border);border-radius:11px;
      background:var(--ag-acc-bg);color:var(--ag-acc-text);
      backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
      box-shadow:var(--ag-acc-shadow);overflow:hidden;
      font:11.5px/1.35 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;
    }
    #accounts-popover[hidden]{display:none!important}
    .acc-header{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:9px 11px 8px;border-bottom:1px solid var(--ag-acc-border-subtle);
    }
    .acc-title-wrap{min-width:0;display:inline-flex;align-items:center;gap:6px}
    .acc-title{font-size:12px;font-weight:600;color:var(--ag-acc-text);white-space:nowrap}
    .acc-host-pill{
      max-width:128px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
    }
    .acc-header-actions{display:inline-flex;align-items:center;gap:3px}
    .acc-icon-btn{
      display:inline-flex;align-items:center;justify-content:center;
      width:20px;height:20px;padding:0;border:0;border-radius:5px;
      background:transparent;color:var(--ag-acc-sub);font-size:14px;line-height:1;cursor:pointer;
    }
    .acc-icon-btn:hover{background:var(--ag-acc-btn-hover);color:var(--ag-acc-text)}
    .acc-icon-btn svg{width:13px;height:13px;display:block}
    .acc-body{padding:9px 11px;overflow-y:auto;display:flex;flex-direction:column;gap:9px}
    .acc-current-box{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:8px 9px;border-radius:8px;background:var(--ag-acc-card);
      border:1px solid var(--ag-acc-border-subtle);
    }
    .acc-current-info{min-width:0;flex:1 1 auto;display:flex;flex-direction:column;gap:2px}
    .acc-current-top{display:flex;align-items:center;gap:5px;min-width:0}
    .acc-current-label{font-size:10px;color:var(--ag-acc-muted)}
    .acc-current-email{
      font-size:11.5px;font-weight:600;color:var(--ag-acc-text);
      overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
    }
    .acc-pill{
      display:inline-flex;align-items:center;padding:1px 6px;border-radius:999px;
      font-size:9.5px;font-weight:600;white-space:nowrap;flex-shrink:0;
      background:var(--ag-acc-btn-hover);color:var(--ag-acc-sub);
    }
    .acc-pill.is-ok{background:var(--ag-acc-ok-bg);color:var(--ag-acc-ok)}
    .acc-pill.is-warn{background:var(--ag-acc-warn-bg);color:var(--ag-acc-warn)}
    .acc-pill.is-accent{background:var(--ag-acc-accent-bg);color:var(--ag-acc-accent)}
    .acc-agy-warn{
      padding:7px 9px;border-radius:7px;font-size:10.5px;line-height:1.4;
      background:var(--ag-acc-warn-bg);color:var(--ag-acc-warn);
      border:1px solid rgba(245,158,11,0.28);
    }
    .acc-agy-warn[hidden]{display:none!important}
    .acc-section-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
    .acc-section-title{font-size:10.5px;font-weight:600;color:var(--ag-acc-sub)}
    .acc-list{display:flex;flex-direction:column;gap:5px}
    .acc-row{
      display:flex;align-items:center;justify-content:space-between;gap:7px;
      padding:6px 8px;border-radius:8px;background:var(--ag-acc-card);
      border:1px solid transparent;transition:background-color .14s ease,border-color .14s ease;
    }
    .acc-row.is-active{border-color:var(--ag-acc-ok-bg);background:var(--ag-acc-card)}
    .acc-row.is-clickable{cursor:pointer}
    .acc-row.is-clickable:hover{background:var(--ag-acc-card-hover);border-color:var(--ag-acc-border)}
    .acc-avatar{
      width:22px;height:22px;border-radius:999px;flex-shrink:0;
      display:inline-flex;align-items:center;justify-content:center;
      font-size:10.5px;font-weight:700;text-transform:uppercase;
      background:var(--ag-acc-accent-bg);color:var(--ag-acc-accent);
    }
    .acc-row.is-active .acc-avatar{background:var(--ag-acc-ok-bg);color:var(--ag-acc-ok)}
    .acc-meta{min-width:0;flex:1 1 auto;display:flex;flex-direction:column;gap:1px}
    .acc-name{
      font-size:11.5px;font-weight:500;color:var(--ag-acc-text);
      overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
    }
    .acc-sub{
      font-size:10px;color:var(--ag-acc-muted);
      overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
    }
    .acc-rename-input{
      width:100%;box-sizing:border-box;padding:2px 6px;border-radius:4px;
      border:1px solid var(--ag-acc-accent);background:var(--ag-acc-bg);color:var(--ag-acc-text);
      font:inherit;font-size:11px;outline:none;user-select:text;
    }
    .acc-row-actions{flex-shrink:0;display:inline-flex;align-items:center;gap:4px}
    .acc-btn{
      padding:3px 8px;border:1px solid var(--ag-acc-border);border-radius:5px;
      background:transparent;color:var(--ag-acc-text);font:inherit;font-size:10.5px;
      font-weight:500;cursor:pointer;white-space:nowrap;
      transition:background-color .14s ease,border-color .14s ease,color .14s ease;
    }
    .acc-btn:hover:not(:disabled){background:var(--ag-acc-btn-hover);border-color:var(--ag-acc-accent)}
    .acc-btn:disabled{opacity:0.45;cursor:not-allowed}
    .acc-btn-primary{
      border-color:transparent;background:var(--ag-acc-accent);color:#fff;font-weight:600;
    }
    .acc-btn-primary:hover:not(:disabled){filter:brightness(1.08);background:var(--ag-acc-accent);border-color:transparent}
    .acc-btn-danger{border-color:transparent;background:var(--ag-acc-danger-bg);color:var(--ag-acc-danger);font-weight:600}
    .acc-btn-danger:hover:not(:disabled){background:var(--ag-acc-danger);color:#fff}
    .acc-mini-icon-btn{
      display:inline-flex;align-items:center;justify-content:center;
      width:20px;height:20px;padding:0;border:0;border-radius:5px;
      background:transparent;color:var(--ag-acc-muted);font-size:12px;cursor:pointer;
    }
    .acc-mini-icon-btn:hover:not(:disabled){background:var(--ag-acc-btn-hover);color:var(--ag-acc-text)}
    .acc-mini-icon-btn.is-danger:hover:not(:disabled){background:var(--ag-acc-danger-bg);color:var(--ag-acc-danger)}
    .acc-empty{
      font-size:10.5px;line-height:1.45;color:var(--ag-acc-muted);
      padding:6px 4px;
    }
    .acc-confirm-box{
      display:flex;flex-direction:column;gap:7px;padding:8px 9px;border-radius:8px;
      background:var(--ag-acc-card);border:1px solid var(--ag-acc-border);
    }
    .acc-confirm-box[hidden]{display:none!important}
    .acc-confirm-text{font-size:10.5px;line-height:1.45;color:var(--ag-acc-sub)}
    .acc-confirm-actions{display:flex;justify-content:flex-end;gap:5px}
    .acc-status{
      display:flex;flex-direction:column;gap:6px;padding:7px 9px;border-radius:7px;
      font-size:10.5px;line-height:1.4;background:var(--ag-acc-accent-bg);color:var(--ag-acc-text);
    }
    .acc-status[hidden]{display:none!important}
    .acc-status[data-tone="ok"]{background:var(--ag-acc-ok-bg);color:var(--ag-acc-ok)}
    .acc-status[data-tone="warn"]{background:var(--ag-acc-warn-bg);color:var(--ag-acc-warn)}
    .acc-status[data-tone="danger"]{background:var(--ag-acc-danger-bg);color:var(--ag-acc-danger)}
    .acc-footer{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:7px 11px 8px;border-top:1px solid var(--ag-acc-border-subtle);
    }
    .acc-footer-note{font-size:10px;color:var(--ag-acc-muted);min-width:0}
  </style>
  <button id="acc-login-pill" type="button" hidden>
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="8" cy="5.25" r="2.6"></circle>
      <path d="M2.75 13.5c.8-2.3 2.75-3.5 5.25-3.5s4.45 1.2 5.25 3.5"></path>
    </svg>
    <span id="acc-login-pill-text" data-i18n="accounts.loginPill">切换已保存账号</span>
  </button>
  <div id="accounts-popover" popover="manual" hidden role="dialog" aria-label="账号快捷切换">
    <div class="acc-header">
      <div class="acc-title-wrap">
        <span id="acc-title" class="acc-title" data-i18n="accounts.title">账号快捷切换</span>
        <span id="acc-host-pill" class="acc-pill is-accent acc-host-pill" hidden></span>
      </div>
      <div class="acc-header-actions">
        <button id="acc-btn-refresh" class="acc-icon-btn" type="button" title="刷新账号状态" aria-label="刷新账号状态">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M13.25 8a5.25 5.25 0 1 1-1.3-3.45"></path>
            <path d="M13.25 2.75v2.6h-2.6"></path>
          </svg>
        </button>
        <button id="acc-btn-close" class="acc-icon-btn" type="button" aria-label="关闭">×</button>
      </div>
    </div>
    <div class="acc-body">
      <div class="acc-current-box">
        <div class="acc-current-info">
          <div class="acc-current-top">
            <span id="acc-current-label" class="acc-current-label" data-i18n="accounts.currentLabel">当前登录</span>
            <span id="acc-current-pill" class="acc-pill" hidden></span>
            <span id="acc-current-tier" class="acc-pill is-accent" hidden></span>
          </div>
          <div id="acc-current-email" class="acc-current-email">—</div>
        </div>
        <button id="acc-btn-save-current" class="acc-btn acc-btn-primary" type="button" data-i18n="accounts.saveCurrent">保存当前</button>
      </div>

      <div id="acc-agy-warn" class="acc-agy-warn" hidden></div>

      <div class="acc-section-head">
        <span id="acc-saved-heading" class="acc-section-title" data-i18n="accounts.savedHeading">已保存账号（系统钥匙串）</span>
        <span id="acc-saved-count" class="acc-pill">0</span>
      </div>
      <div id="acc-list" class="acc-list"></div>

      <div id="acc-switch-confirm" class="acc-confirm-box" hidden>
        <div id="acc-switch-confirm-text" class="acc-confirm-text"></div>
        <div class="acc-confirm-actions">
          <button id="acc-btn-switch-cancel" class="acc-btn" type="button" data-i18n="accounts.cancel">取消</button>
          <button id="acc-btn-switch-go" class="acc-btn acc-btn-primary" type="button" data-i18n="accounts.switchConfirmGo">确认冷切换</button>
        </div>
      </div>

      <div id="acc-add-confirm" class="acc-confirm-box" hidden>
        <div id="acc-add-confirm-text" class="acc-confirm-text" data-i18n="accounts.addConfirmText">将先自动备份当前账号至系统钥匙串，再重启并清除本地活动凭据以进入官方登录页（不会吊销原账号 Token，历史对话保持共享）。</div>
        <div class="acc-confirm-actions">
          <button id="acc-btn-add-cancel" class="acc-btn" type="button" data-i18n="accounts.cancel">取消</button>
          <button id="acc-btn-add-go" class="acc-btn acc-btn-primary" type="button" data-i18n="accounts.addConfirmGo">备份并重启登录</button>
        </div>
      </div>

      <div id="acc-status" class="acc-status" hidden>
        <div id="acc-status-text"></div>
      </div>
    </div>
    <div class="acc-footer">
      <span id="acc-footer-note" class="acc-footer-note" data-i18n="accounts.footerNote">钥匙串冷切 · 共享历史对话</span>
      <button id="acc-btn-add" class="acc-btn" type="button" data-i18n="accounts.addBtn">+ 添加新账号</button>
    </div>
  </div>`;

  const accEl = id => accountsShadow.getElementById(id);
  const accDom = {
    loginPill: accEl('acc-login-pill'),
    loginPillText: accEl('acc-login-pill-text'),
    popover: accEl('accounts-popover'),
    title: accEl('acc-title'),
    hostPill: accEl('acc-host-pill'),
    refreshBtn: accEl('acc-btn-refresh'),
    closeBtn: accEl('acc-btn-close'),
    currentLabel: accEl('acc-current-label'),
    currentEmail: accEl('acc-current-email'),
    currentPill: accEl('acc-current-pill'),
    currentTier: accEl('acc-current-tier'),
    saveCurrentBtn: accEl('acc-btn-save-current'),
    agyWarn: accEl('acc-agy-warn'),
    savedHeading: accEl('acc-saved-heading'),
    savedCount: accEl('acc-saved-count'),
    list: accEl('acc-list'),
    switchConfirm: accEl('acc-switch-confirm'),
    switchConfirmText: accEl('acc-switch-confirm-text'),
    switchCancelBtn: accEl('acc-btn-switch-cancel'),
    switchGoBtn: accEl('acc-btn-switch-go'),
    addConfirm: accEl('acc-add-confirm'),
    addConfirmText: accEl('acc-add-confirm-text'),
    addCancelBtn: accEl('acc-btn-add-cancel'),
    addGoBtn: accEl('acc-btn-add-go'),
    statusBox: accEl('acc-status'),
    statusText: accEl('acc-status-text'),
    footerNote: accEl('acc-footer-note'),
    addBtn: accEl('acc-btn-add')
  };

  let accountsState = null;
  let accountsPopoverOpen = false;
  let accountsBusy = false;
  let accountsAddConfirmOpen = false;
  let accountsSettingsAddConfirmOpen = false;
  let accountsPendingSwitchId = null;
  let accountsPendingDeleteId = null;
  let accountsEditingId = null;
  let accountsEditingValue = '';
  let accountsAnchorEl = null;
  let accountsConsumedLastResultAt = '';
  let accountsShowingMismatchWarn = false;

  function getAccountRemoteMeta() {
    const winMeta = typeof getRemoteSshMeta === 'function' ? getRemoteSshMeta() : null;
    if (winMeta) {
      return {
        hostId: String(accountsState?.remoteHostId || winMeta.hostId || ''),
        label: String(accountsState?.remoteLabel || winMeta.label || winMeta.hostId || 'SSH')
      };
    }
    if (accountsState && accountsState.scope === 'ssh') {
      return {
        hostId: String(accountsState.remoteHostId || ''),
        label: String(accountsState.remoteLabel || accountsState.remoteHostId || 'SSH')
      };
    }
    return null;
  }

  function isAccountSwitcherAvailable() {
    if (accountsState && accountsState.supported === false) return false;
    return Boolean(typeof window !== 'undefined' && window.contextMeterAPI?.getAccountsStatus);
  }

  function getLiveAccountIdentityHint() {
    const ps = ANTIGRAVITY_TOKEN_DATA?.planStatus || ANTIGRAVITY_TOKEN_DATA?.rawPlanStatus || null;
    if (!ps || ps.isArchiveFallback === true) {
      return { currentEmail: '', currentTierName: '' };
    }
    return {
      currentEmail: (typeof ps.email === 'string' && ps.email.trim()) ? ps.email.trim() : '',
      currentTierName: (typeof ps.tierName === 'string' && ps.tierName.trim()) ? ps.tierName.trim() : ''
    };
  }

  async function invokeAccountsApi(action, payload = {}) {
    const api = typeof window !== 'undefined' ? window.contextMeterAPI : null;
    if (!api) return { ok: false, supported: false, error: t('accounts.err.noBridge'), unavailable: true };
    const hint = getLiveAccountIdentityHint();
    const enriched = {
      currentEmail: hint.currentEmail,
      currentTierName: hint.currentTierName,
      ...(payload && typeof payload === 'object' ? payload : {})
    };
    if (action === 'status' && typeof api.getAccountsStatus === 'function') {
      return await api.getAccountsStatus(enriched);
    }
    if (action === 'save' && typeof api.saveCurrentAccount === 'function') {
      return await api.saveCurrentAccount(enriched);
    }
    if (action === 'switch' && typeof api.switchAccount === 'function') {
      return await api.switchAccount(enriched);
    }
    if (action === 'prepare-add' && typeof api.prepareAddAccount === 'function') {
      return await api.prepareAddAccount(enriched);
    }
    if (action === 'rename' && typeof api.renameAccount === 'function') {
      return await api.renameAccount(enriched);
    }
    if (action === 'remove' && typeof api.removeAccount === 'function') {
      return await api.removeAccount(enriched);
    }
    return { ok: false, supported: false, error: t('accounts.err.noBridge'), unavailable: true };
  }

  function syncAccountsTheme() {
    if (!accountsHost) return;
    const setAttr = (name, val) => {
      if (val === null || val === undefined) {
        if (accountsHost.hasAttribute(name)) accountsHost.removeAttribute(name);
      } else if (accountsHost.getAttribute(name) !== String(val)) {
        accountsHost.setAttribute(name, String(val));
      }
    };
    setAttr('data-theme', host.getAttribute('data-theme'));
    setAttr('data-panel-tone', host.getAttribute('data-panel-tone'));
    const customBg = host.style?.getPropertyValue?.('--ag-custom-panel-bg');
    if (customBg) accountsHost.style.setProperty('--ag-custom-panel-bg', customBg);
    else if (accountsHost.style?.removeProperty) accountsHost.style.removeProperty('--ag-custom-panel-bg');
  }
  syncAccountsTheme();

  function ensureAccountsHostMounted() {
    if (state.disposed || typeof document === 'undefined') return false;
    const parent = document.body || document.documentElement;
    if (!parent) return false;
    if (accountsHost.parentElement !== parent) parent.appendChild(accountsHost);
    return true;
  }

  function showAccountsStatus(message, tone = 'info') {
    if (!accDom.statusBox || !accDom.statusText) return;
    if (!message) {
      accDom.statusBox.hidden = true;
      accDom.statusText.textContent = '';
      return;
    }
    accDom.statusBox.hidden = false;
    accDom.statusBox.setAttribute('data-tone', tone);
    accDom.statusText.textContent = message;
  }

  function formatAccountPrimaryName(profile) {
    if (!profile) return '—';
    return profile.label || profile.email || profile.id || '—';
  }

  function formatAccountInitial(profile) {
    const raw = (profile?.label || profile?.email || profile?.id || '?').trim();
    return raw ? raw.charAt(0).toUpperCase() : '?';
  }

  function syncLoginPageFallbackPill() {
    if (!accDom.loginPill) return;
    const available = isAccountSwitcherAvailable();
    const remoteMeta = getAccountRemoteMeta();
    const isRemote = Boolean(remoteMeta);
    if (accDom.loginPillText) {
      accDom.loginPillText.textContent = isRemote ? t('accounts.ssh.loginPill') : t('accounts.loginPill');
    }
    const profiles = Array.isArray(accountsState?.profiles) ? accountsState.profiles : [];
    const quotaHidden = typeof quotaHost === 'undefined' ? true : Boolean(quotaHost.hidden);
    const shouldShow = Boolean(
      available &&
      accountsState &&
      accountsState.hasActiveToken === false &&
      accountsState.remoteStatusKnown !== false &&
      profiles.length > 0 &&
      quotaHidden
    );
    if (shouldShow) {
      ensureAccountsHostMounted();
      syncAccountsTheme();
    }
    accDom.loginPill.hidden = !shouldShow;
  }

  function renderAccountsSettingsCard() {
    const card = el('accounts-settings-card');
    if (!card) return;
    const available = isAccountSwitcherAvailable();
    card.hidden = !available;
    if (!available) return;

    const remoteMeta = getAccountRemoteMeta();
    const isRemote = Boolean(remoteMeta);
    const remoteLabel = remoteMeta?.label || 'SSH';

    const titleEl = card.querySelector('.ctx-settings-card-title');
    const descEl = card.querySelector('.ctx-settings-card-desc');
    const badge = el('accounts-settings-badge');
    const summaryEl = el('accounts-settings-summary');
    const listEl = el('accounts-settings-list');
    const saveBtn = el('btn-accounts-settings-save');
    const addBtn = el('btn-accounts-settings-add');
    const addConfirmBox = el('accounts-settings-add-confirm');
    const addCancelBtn = el('btn-accounts-settings-add-cancel');
    const addGoBtn = el('btn-accounts-settings-add-go');
    const statusBox = el('accounts-settings-result');
    const statusText = el('accounts-settings-result-text');

    if (titleEl) {
      titleEl.textContent = isRemote
        ? t('accounts.ssh.settingsTitle', { host: remoteLabel })
        : t('accounts.settingsTitle');
    }
    if (descEl) {
      descEl.textContent = isRemote ? t('accounts.ssh.settingsDesc') : t('accounts.settingsDesc');
    }

    const st = accountsState;
    const profiles = Array.isArray(st?.profiles) ? st.profiles : [];
    const hint = getLiveAccountIdentityHint();
    const activeEmail = st
      ? (st.hasActiveToken ? (st.activeEmail || hint.currentEmail || '') : '')
      : (hint.currentEmail || '');
    const agyBlocked = Boolean(!isRemote && st?.agyCliRunning);
    const remoteSwitchBusy = Boolean(isRemote && st?.remoteSwitchInFlight);

    if (badge) {
      badge.textContent = t('accounts.savedCountBadge', { n: profiles.length });
      badge.className = `key-pill ${profiles.length > 0 ? 'pill-ok' : 'pill-muted'}`;
    }
    if (summaryEl) {
      if (!st) {
        summaryEl.textContent = t('accounts.loading');
      } else if (agyBlocked) {
        summaryEl.textContent = t('accounts.agyBlockedShort', { pids: (st.agyCliPids || []).join(', ') });
      } else if (isRemote && st.remoteStatusKnown === false && !st.hasActiveToken) {
        summaryEl.textContent = t('accounts.ssh.statusUnknown');
      } else if (!st.hasActiveToken) {
        summaryEl.textContent = isRemote ? t('accounts.ssh.notSignedInSummary') : t('accounts.notSignedInSummary');
      } else {
        const stateTag = st.currentUnsaved
          ? (isRemote ? t('accounts.ssh.pill.unsavedLocal') : t('accounts.pill.unsaved'))
          : t('accounts.pill.saved');
        summaryEl.textContent = `${activeEmail || t('accounts.unknownEmail')} (${stateTag})`;
      }
    }
    if (saveBtn) {
      saveBtn.hidden = isRemote;
      saveBtn.disabled = isRemote || accountsBusy || !st?.hasActiveToken;
      saveBtn.textContent = st?.currentUnsaved ? t('accounts.saveCurrent') : t('accounts.updateSnapshot');
    }
    if (addBtn) {
      addBtn.hidden = isRemote;
      addBtn.disabled = isRemote || accountsBusy || agyBlocked;
      addBtn.setAttribute?.('aria-expanded', String(!isRemote && accountsSettingsAddConfirmOpen));
    }
    if (addConfirmBox) {
      addConfirmBox.hidden = isRemote || !accountsSettingsAddConfirmOpen;
    }
    if (addCancelBtn) {
      addCancelBtn.disabled = accountsBusy;
    }
    if (addGoBtn) {
      addGoBtn.disabled = isRemote || accountsBusy || agyBlocked;
    }
    if (listEl) {
      listEl.replaceChildren();
      if (profiles.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'ctx-client-lang-note';
        empty.textContent = isRemote ? t('accounts.ssh.emptyHint') : t('accounts.emptyHint');
        listEl.appendChild(empty);
      } else {
        for (const p of profiles) {
          const row = document.createElement('div');
          row.className = 'acc-settings-row';
          const left = document.createElement('div');
          left.className = 'acc-settings-row-info';
          const name = document.createElement('strong');
          name.textContent = formatAccountPrimaryName(p);
          const sub = document.createElement('span');
          const subParts = [];
          if (p.label && p.email) subParts.push(p.email);
          if (p.tierName) subParts.push(p.tierName);
          if (p.vaultPresent === false) subParts.push(t('accounts.vaultMissing'));
          sub.textContent = subParts.join(' · ') || p.id;
          left.appendChild(name);
          left.appendChild(sub);

          const right = document.createElement('div');
          right.className = 'acc-settings-row-actions';
          if (p.isActive) {
            const cur = document.createElement('span');
            cur.className = 'key-pill pill-ok';
            cur.textContent = t('accounts.pill.current');
            right.appendChild(cur);
          } else {
            const swBtn = document.createElement('button');
            swBtn.type = 'button';
            swBtn.className = 'unlock-btn unlock-btn-primary acc-settings-mini-btn';
            swBtn.textContent = accountsPendingSwitchId === p.id
              ? (isRemote ? t('accounts.ssh.switchConfirmGo') : t('accounts.switchConfirmGo'))
              : t('accounts.switchBtn');
            swBtn.disabled = accountsBusy || agyBlocked || remoteSwitchBusy || p.vaultPresent === false;
            swBtn.addEventListener('click', () => {
              if (accountsPendingSwitchId === p.id) {
                accountsPendingSwitchId = null;
                void handleSwitchAccountAction(p.id);
              } else {
                accountsPendingSwitchId = p.id;
                accountsAddConfirmOpen = false;
                accountsSettingsAddConfirmOpen = false;
                accountsPendingDeleteId = null;
                renderAccountsUI();
              }
            });
            right.appendChild(swBtn);
          }
          if (!isRemote) {
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'unlock-btn unlock-btn-secondary acc-settings-mini-btn';
            delBtn.textContent = accountsPendingDeleteId === p.id ? t('accounts.confirmDelete') : t('accounts.deleteBtn');
            delBtn.disabled = accountsBusy;
            delBtn.addEventListener('click', () => {
              if (accountsPendingDeleteId === p.id) {
                accountsPendingDeleteId = null;
                void handleRemoveAccountAction(p.id);
              } else {
                accountsPendingDeleteId = p.id;
                accountsPendingSwitchId = null;
                accountsSettingsAddConfirmOpen = false;
                renderAccountsUI();
              }
            });
            right.appendChild(delBtn);
          }

          row.appendChild(left);
          row.appendChild(right);
          listEl.appendChild(row);
        }
      }
    }
    if (statusBox && statusText && accDom.statusBox) {
      if (accDom.statusBox.hidden) {
        statusBox.style.display = 'none';
      } else {
        const tone = accDom.statusBox.getAttribute('data-tone');
        statusBox.style.display = 'block';
        statusBox.className = `unlock-result-box ${tone === 'danger' ? 'result-error' : 'result-success'}`;
        statusText.textContent = accDom.statusText?.textContent || '';
      }
    }
  }

  function syncQuotaCardAccountsButton() {
    syncLoginPageFallbackPill();
    if (typeof qDom === 'undefined' || !qDom?.accountsBtn) return;
    const available = isAccountSwitcherAvailable();
    qDom.accountsBtn.hidden = !available;
    if (!available) return;
    const remoteMeta = getAccountRemoteMeta();
    const isRemote = Boolean(remoteMeta);
    const remoteLabel = remoteMeta?.label || 'SSH';
    const count = Array.isArray(accountsState?.profiles) ? accountsState.profiles.length : 0;
    const hint = getLiveAccountIdentityHint();
    const email = accountsState
      ? (accountsState.hasActiveToken ? (accountsState.activeEmail || hint.currentEmail || '') : '')
      : (hint.currentEmail || '');
    let tip;
    if (isRemote) {
      tip = count > 0
        ? t('accounts.ssh.btnTitleCount', { host: remoteLabel, email: email || t('accounts.ssh.notSignedIn'), n: count })
        : t('accounts.ssh.btnTitle', { host: remoteLabel });
    } else {
      tip = count > 0
        ? t('accounts.btnTitleCount', { email: email || t('accounts.unknownEmail'), n: count })
        : t('accounts.btnTitle');
    }
    qDom.accountsBtn.setAttribute('aria-label', tip);
    qDom.accountsBtn.setAttribute('title', tip);
    qDom.accountsBtn.setAttribute('aria-expanded', String(accountsPopoverOpen));
    qDom.accountsBtn.setAttribute('data-has-accounts', count > 0 ? 'true' : 'false');
  }

  function renderAccountsPopover() {
    if (!accDom.popover) return;
    const remoteMeta = getAccountRemoteMeta();
    const isRemote = Boolean(remoteMeta);
    const remoteLabel = remoteMeta?.label || 'SSH';
    const st = accountsState;
    const profiles = Array.isArray(st?.profiles) ? st.profiles : [];
    const hint = getLiveAccountIdentityHint();
    const activeEmail = st
      ? (st.hasActiveToken ? (st.activeEmail || hint.currentEmail || '') : '')
      : (hint.currentEmail || '');
    const activeTier = st?.keychainLiveMismatch
      ? (st?.activeTierName || '')
      : (st?.activeTierName || (st?.hasActiveToken !== false ? hint.currentTierName : '') || '');
    const agyBlocked = Boolean(!isRemote && st?.agyCliRunning);
    const remoteSwitchBusy = Boolean(isRemote && st?.remoteSwitchInFlight);

    if (accDom.title) {
      accDom.title.textContent = isRemote ? t('accounts.ssh.title') : t('accounts.title');
    }
    accDom.popover.setAttribute('aria-label', isRemote ? t('accounts.ssh.title') : t('accounts.title'));
    if (accDom.hostPill) {
      accDom.hostPill.hidden = !isRemote;
      accDom.hostPill.textContent = isRemote ? remoteLabel : '';
      if (isRemote) accDom.hostPill.setAttribute('title', remoteLabel);
      else accDom.hostPill.removeAttribute('title');
    }
    if (accDom.currentLabel) {
      accDom.currentLabel.textContent = isRemote ? t('accounts.ssh.currentLabel') : t('accounts.currentLabel');
    }
    if (accDom.savedHeading) {
      accDom.savedHeading.textContent = isRemote ? t('accounts.ssh.savedHeading') : t('accounts.savedHeading');
    }
    if (accDom.footerNote) {
      accDom.footerNote.textContent = isRemote
        ? t('accounts.ssh.footerNote', { host: remoteLabel })
        : t('accounts.footerNote');
    }

    if (accDom.currentEmail) {
      if (!st) accDom.currentEmail.textContent = t('accounts.loading');
      else if (isRemote && st.remoteStatusKnown === false && !st.hasActiveToken) accDom.currentEmail.textContent = t('accounts.ssh.statusUnknown');
      else if (!st.hasActiveToken) accDom.currentEmail.textContent = isRemote ? t('accounts.ssh.notSignedIn') : t('accounts.notSignedIn');
      else accDom.currentEmail.textContent = activeEmail || t('accounts.unknownEmail');
    }
    if (accDom.currentPill) {
      if (!st || !st.hasActiveToken) {
        accDom.currentPill.hidden = true;
      } else {
        accDom.currentPill.hidden = false;
        accDom.currentPill.className = `acc-pill ${st.currentUnsaved ? 'is-warn' : 'is-ok'}`;
        accDom.currentPill.textContent = st.currentUnsaved
          ? (isRemote ? t('accounts.ssh.pill.unsavedLocal') : t('accounts.pill.unsaved'))
          : t('accounts.pill.saved');
      }
    }
    if (accDom.currentTier) {
      if (st?.hasActiveToken && activeTier) {
        accDom.currentTier.hidden = false;
        accDom.currentTier.textContent = activeTier;
      } else {
        accDom.currentTier.hidden = true;
      }
    }
    if (accDom.saveCurrentBtn) {
      accDom.saveCurrentBtn.hidden = isRemote;
      accDom.saveCurrentBtn.disabled = isRemote || accountsBusy || !st?.hasActiveToken;
      accDom.saveCurrentBtn.textContent = st?.currentUnsaved ? t('accounts.saveCurrent') : t('accounts.updateSnapshot');
      accDom.saveCurrentBtn.className = st?.currentUnsaved ? 'acc-btn acc-btn-primary' : 'acc-btn';
    }
    if (accDom.agyWarn) {
      accDom.agyWarn.hidden = !agyBlocked;
      if (agyBlocked) {
        accDom.agyWarn.textContent = t('accounts.agyBlockedBanner', {
          pids: (st.agyCliPids || []).join(', ')
        });
      }
    }
    if (accDom.savedCount) {
      accDom.savedCount.textContent = String(profiles.length);
    }

    const pendingTarget = accountsPendingSwitchId
      ? profiles.find((p) => p.id === accountsPendingSwitchId)
      : null;
    if (accDom.switchConfirm) {
      accDom.switchConfirm.hidden = !pendingTarget;
      if (pendingTarget && accDom.switchConfirmText) {
        accDom.switchConfirmText.textContent = isRemote
          ? t('accounts.ssh.switchConfirmText', {
              host: remoteLabel,
              name: formatAccountPrimaryName(pendingTarget)
            })
          : t('accounts.switchConfirmText', {
              name: formatAccountPrimaryName(pendingTarget)
            });
      }
    }
    if (accDom.switchGoBtn) {
      accDom.switchGoBtn.textContent = isRemote ? t('accounts.ssh.switchConfirmGo') : t('accounts.switchConfirmGo');
      accDom.switchGoBtn.disabled = accountsBusy || agyBlocked || remoteSwitchBusy;
    }

    if (accDom.addConfirm) {
      accDom.addConfirm.hidden = isRemote || !accountsAddConfirmOpen;
    }
    if (accDom.addBtn) {
      accDom.addBtn.hidden = isRemote;
      accDom.addBtn.disabled = isRemote || accountsBusy || agyBlocked;
    }
    if (accDom.addGoBtn) {
      accDom.addGoBtn.disabled = isRemote || accountsBusy || agyBlocked;
    }

    if (accDom.list) {
      accDom.list.replaceChildren();
      if (profiles.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'acc-empty';
        empty.textContent = isRemote ? t('accounts.ssh.emptyHint') : t('accounts.emptyHint');
        accDom.list.appendChild(empty);
      } else {
        for (const p of profiles) {
          const isEditing = !isRemote && accountsEditingId === p.id;
          const canSwitch = !p.isActive && !accountsBusy && !agyBlocked && !remoteSwitchBusy && p.vaultPresent !== false && !isEditing;
          const row = document.createElement('div');
          row.className = `acc-row${p.isActive ? ' is-active' : ''}${canSwitch ? ' is-clickable' : ''}`;
          row.setAttribute('data-account-id', p.id);

          const avatar = document.createElement('span');
          avatar.className = 'acc-avatar';
          avatar.textContent = formatAccountInitial(p);

          const meta = document.createElement('div');
          meta.className = 'acc-meta';

          if (isEditing) {
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'acc-rename-input';
            input.maxLength = 64;
            input.value = accountsEditingValue;
            input.placeholder = t('accounts.renamePlaceholder');
            input.addEventListener('click', (e) => e?.stopPropagation?.());
            input.addEventListener('input', (e) => {
              accountsEditingValue = e.target.value;
            });
            input.addEventListener('keydown', (e) => {
              e?.stopPropagation?.();
              if (e.key === 'Enter') {
                e.preventDefault?.();
                void handleRenameAccountAction(p.id, accountsEditingValue);
              } else if (e.key === 'Escape') {
                e.preventDefault?.();
                accountsEditingId = null;
                accountsEditingValue = '';
                renderAccountsUI();
              }
            });
            meta.appendChild(input);
            setTimeout(() => { try { input.focus(); input.select(); } catch {} }, 0);
          } else {
            const name = document.createElement('div');
            name.className = 'acc-name';
            name.textContent = formatAccountPrimaryName(p);
            const sub = document.createElement('div');
            sub.className = 'acc-sub';
            const subParts = [];
            if (p.label && p.email) subParts.push(p.email);
            if (p.tierName) subParts.push(p.tierName);
            if (p.vaultPresent === false) subParts.push(t('accounts.vaultMissing'));
            sub.textContent = subParts.join(' · ') || p.email || p.id;
            meta.appendChild(name);
            meta.appendChild(sub);
          }

          const actions = document.createElement('div');
          actions.className = 'acc-row-actions';

          if (isEditing) {
            const okBtn = document.createElement('button');
            okBtn.type = 'button';
            okBtn.className = 'acc-btn acc-btn-primary';
            okBtn.textContent = t('accounts.renameSave');
            okBtn.disabled = accountsBusy;
            okBtn.addEventListener('click', (e) => {
              e?.stopPropagation?.();
              void handleRenameAccountAction(p.id, accountsEditingValue);
            });
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'acc-btn';
            cancelBtn.textContent = t('accounts.cancel');
            cancelBtn.addEventListener('click', (e) => {
              e?.stopPropagation?.();
              accountsEditingId = null;
              accountsEditingValue = '';
              renderAccountsUI();
            });
            actions.appendChild(okBtn);
            actions.appendChild(cancelBtn);
          } else {
            if (p.isActive) {
              const cur = document.createElement('span');
              cur.className = 'acc-pill is-ok';
              cur.textContent = t('accounts.pill.current');
              actions.appendChild(cur);
            } else {
              const swBtn = document.createElement('button');
              swBtn.type = 'button';
              swBtn.className = 'acc-btn acc-btn-primary';
              swBtn.textContent = t('accounts.switchBtn');
              swBtn.disabled = !canSwitch;
              swBtn.addEventListener('click', (e) => {
                e?.stopPropagation?.();
                accountsPendingSwitchId = p.id;
                accountsAddConfirmOpen = false;
                accountsPendingDeleteId = null;
                renderAccountsUI();
              });
              actions.appendChild(swBtn);
            }

            if (!isRemote) {
              const renameBtn = document.createElement('button');
              renameBtn.type = 'button';
              renameBtn.className = 'acc-mini-icon-btn';
              renameBtn.textContent = '✎';
              renameBtn.title = t('accounts.renameTip');
              renameBtn.setAttribute('aria-label', t('accounts.renameTip'));
              renameBtn.disabled = accountsBusy;
              renameBtn.addEventListener('click', (e) => {
                e?.stopPropagation?.();
                accountsEditingId = p.id;
                accountsEditingValue = p.label || '';
                accountsPendingSwitchId = null;
                accountsAddConfirmOpen = false;
                accountsPendingDeleteId = null;
                renderAccountsUI();
              });
              actions.appendChild(renameBtn);

              if (accountsPendingDeleteId === p.id) {
                const confirmDel = document.createElement('button');
                confirmDel.type = 'button';
                confirmDel.className = 'acc-btn acc-btn-danger';
                confirmDel.textContent = t('accounts.confirmDelete');
                confirmDel.disabled = accountsBusy;
                confirmDel.addEventListener('click', (e) => {
                  e?.stopPropagation?.();
                  accountsPendingDeleteId = null;
                  void handleRemoveAccountAction(p.id);
                });
                actions.appendChild(confirmDel);
              } else {
                const delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.className = 'acc-mini-icon-btn is-danger';
                delBtn.textContent = '×';
                delBtn.title = t('accounts.deleteTip');
                delBtn.setAttribute('aria-label', t('accounts.deleteTip'));
                delBtn.disabled = accountsBusy;
                delBtn.addEventListener('click', (e) => {
                  e?.stopPropagation?.();
                  accountsPendingDeleteId = p.id;
                  accountsPendingSwitchId = null;
                  accountsAddConfirmOpen = false;
                  renderAccountsUI();
                });
                actions.appendChild(delBtn);
              }
            }
          }

          if (canSwitch) {
            row.addEventListener('click', () => {
              accountsPendingSwitchId = p.id;
              accountsAddConfirmOpen = false;
              accountsPendingDeleteId = null;
              renderAccountsUI();
            });
          }

          row.appendChild(avatar);
          row.appendChild(meta);
          row.appendChild(actions);
          accDom.list.appendChild(row);
        }
      }
    }
  }

  function renderAccountsUI() {
    syncQuotaCardAccountsButton();
    renderAccountsPopover();
    renderAccountsSettingsCard();
    if (accountsPopoverOpen) positionAccountsPopover();
  }

  function positionAccountsPopover() {
    if (!accountsPopoverOpen || !accDom.popover) return;
    const anchor = accountsAnchorEl || (typeof qDom !== 'undefined' ? (qDom.accountsBtn || qDom.card) : null);
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const popW = Math.min(320, Math.max(248, vw - 24));
    const popH = accDom.popover.offsetHeight || 340;
    let left = 12;
    let top = Math.max(12, vh - popH - 12);
    if (anchor && typeof anchor.getBoundingClientRect === 'function') {
      const rect = anchor.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        left = Math.min(Math.max(12, rect.left), Math.max(12, vw - popW - 12));
        if (rect.top - popH - 8 >= 12) {
          top = rect.top - popH - 8;
        } else {
          top = Math.min(Math.max(12, rect.bottom + 8), Math.max(12, vh - popH - 12));
        }
      }
    }
    accDom.popover.style.width = `${popW}px`;
    accDom.popover.style.left = `${Math.round(left)}px`;
    accDom.popover.style.top = `${Math.round(top)}px`;
    accDom.popover.style.bottom = 'auto';
  }

  function resetAccountsSettingsConfirm() {
    if (!accountsSettingsAddConfirmOpen) return;
    accountsSettingsAddConfirmOpen = false;
    renderAccountsSettingsCard();
  }

  function closeAccountsPopover() {
    if (!accountsPopoverOpen) return;
    accountsPopoverOpen = false;
    accountsAddConfirmOpen = false;
    accountsPendingSwitchId = null;
    accountsPendingDeleteId = null;
    accountsEditingId = null;
    accountsEditingValue = '';
    if (accDom.popover) {
      accDom.popover.hidden = true;
      hideTopLayerPopover(accDom.popover);
    }
    syncQuotaCardAccountsButton();
  }

  function openAccountsPopover(anchorEl = null) {
    if (!isAccountSwitcherAvailable()) return;
    if (typeof closeModelShortcutsPopover === 'function') closeModelShortcutsPopover();
    if (!ensureAccountsHostMounted()) return;
    syncAccountsTheme();
    accountsAnchorEl = anchorEl || (typeof qDom !== 'undefined' ? qDom.accountsBtn : null);
    accountsPopoverOpen = true;
    accountsAddConfirmOpen = false;
    accountsPendingSwitchId = null;
    accountsPendingDeleteId = null;
    accountsEditingId = null;
    if (accDom.popover) {
      accDom.popover.hidden = false;
      if (isTopLayerPopoverOpen(accDom.popover)) {
        hideTopLayerPopover(accDom.popover);
      }
      showTopLayerPopover(accDom.popover);
    }
    renderAccountsUI();
    positionAccountsPopover();
    const hint = getLiveAccountIdentityHint();
    const shouldRefreshLive = Boolean(
      !hint.currentEmail ||
      !accountsState ||
      accountsState.hasActiveToken === false ||
      accountsState.keychainLiveMismatch === true ||
      (typeof lastHistorySync === 'number' && Date.now() - lastHistorySync >= 15000)
    );
    void refreshAccountsStatus({ silent: true, refreshLiveIdentity: shouldRefreshLive });
  }

  function toggleAccountsPopover(anchorEl = null) {
    if (accountsPopoverOpen) closeAccountsPopover();
    else openAccountsPopover(anchorEl);
  }

  function surfaceLastColdSwitchFeedback(lastRes) {
    if (!lastRes || typeof lastRes !== 'object' || !lastRes.completedAt) return;
    if (accountsConsumedLastResultAt === lastRes.completedAt) return;
    const completedMs = Date.parse(lastRes.completedAt);
    if (!Number.isFinite(completedMs) || Math.abs(Date.now() - completedMs) > 120000) return;
    accountsConsumedLastResultAt = lastRes.completedAt;
    if (lastRes.action === 'ssh-switch') {
      const host = lastRes.label || getAccountRemoteMeta()?.label || 'SSH';
      if (lastRes.ok === false && lastRes.error) {
        const msg = t('accounts.ssh.coldFailed', { err: lastRes.error });
        showAccountsStatus(msg, 'danger');
        if (typeof showModelSwitchToast === 'function') {
          showModelSwitchToast(msg);
        }
      } else if (lastRes.ok === true && lastRes.switchedTo) {
        const name = formatAccountPrimaryName(lastRes.switchedTo);
        showAccountsStatus(t('accounts.ssh.switched', { host, name }), 'ok');
        if (typeof showModelSwitchToast === 'function') {
          showModelSwitchToast(t('accounts.ssh.toastSwitched', { host, name }));
        }
      }
      return;
    }
    if (lastRes.ok === false && lastRes.error) {
      showAccountsStatus(t('accounts.msg.coldFailed', { err: lastRes.error }), 'danger');
      if (typeof showModelSwitchToast === 'function') {
        showModelSwitchToast(t('accounts.msg.coldFailed', { err: lastRes.error }));
      }
    } else if (lastRes.ok === true && lastRes.action === 'switch' && lastRes.switchedTo) {
      const name = formatAccountPrimaryName(lastRes.switchedTo);
      const msg = lastRes.autoSavedPrevious
        ? t('accounts.msg.switchedAutoSaved', { name })
        : t('accounts.msg.switched', { name });
      showAccountsStatus(msg, 'ok');
      if (typeof showModelSwitchToast === 'function') {
        showModelSwitchToast(t('accounts.toast.switched', { name }));
      }
    }
  }

  async function refreshAccountsStatus(opts = {}) {
    if (!isAccountSwitcherAvailable()) {
      accountsState = { ok: false, supported: false, profiles: [] };
      renderAccountsUI();
      return accountsState;
    }
    try {
      if (opts.refreshLiveIdentity === true && typeof syncTokenHistoryFromHost === 'function') {
        try { await syncTokenHistoryFromHost(true); } catch {}
      }
      const res = await invokeAccountsApi('status', {
        consumeLastResult: opts.consumeLastResult === true
      });
      accountsState = res;
      if (res && res.lastColdResult) {
        surfaceLastColdSwitchFeedback(res.lastColdResult);
      }
      if (res && res.ok && res.keychainLiveMismatch && res.liveSessionEmail && res.activeEmail) {
        accountsShowingMismatchWarn = true;
        showAccountsStatus(
          t('accounts.msg.identityMismatch', { live: res.liveSessionEmail, keychain: res.activeEmail }),
          'warn'
        );
      } else if (accountsShowingMismatchWarn) {
        accountsShowingMismatchWarn = false;
        showAccountsStatus('');
      }
      if (!opts.silent && res && !res.ok && res.error) {
        accountsShowingMismatchWarn = false;
        showAccountsStatus(res.error, 'danger');
      }
      renderAccountsUI();
      return res;
    } catch (err) {
      const fallback = { ok: false, supported: true, error: err?.message || t('msg.unknownErr'), profiles: [] };
      accountsState = fallback;
      if (!opts.silent) showAccountsStatus(fallback.error, 'danger');
      renderAccountsUI();
      return fallback;
    }
  }

  async function handleSaveCurrentAccountAction() {
    if (accountsBusy || getAccountRemoteMeta()) return;
    accountsBusy = true;
    accountsSettingsAddConfirmOpen = false;
    accountsPendingDeleteId = null;
    accountsPendingSwitchId = null;
    renderAccountsUI();
    try {
      const hint = getLiveAccountIdentityHint();
      const res = await invokeAccountsApi('save', {
        email: hint.currentEmail,
        tierName: hint.currentTierName
      });
      if (res && res.ok) {
        if (res.status) accountsState = res.status;
        const name = formatAccountPrimaryName(res.profile);
        showAccountsStatus(t('accounts.msg.saved', { name }), 'ok');
        if (typeof showModelSwitchToast === 'function') {
          showModelSwitchToast(t('accounts.msg.saved', { name }));
        }
      } else {
        showAccountsStatus(res?.error || t('accounts.err.saveFail'), 'danger');
      }
    } catch (err) {
      showAccountsStatus(err?.message || t('accounts.err.saveFail'), 'danger');
    } finally {
      accountsBusy = false;
      renderAccountsUI();
    }
  }

  async function handleSwitchAccountAction(targetId) {
    if (accountsBusy || !targetId) return;
    accountsBusy = true;
    accountsAddConfirmOpen = false;
    accountsSettingsAddConfirmOpen = false;
    accountsPendingSwitchId = null;
    accountsPendingDeleteId = null;
    renderAccountsUI();
    try {
      const hint = getLiveAccountIdentityHint();
      const res = await invokeAccountsApi('switch', {
        targetId,
        currentEmail: hint.currentEmail,
        currentTierName: hint.currentTierName
      });
      if (res && res.ok && res.remoteSwitching) {
        const name = formatAccountPrimaryName(res.targetProfile);
        const host = res.hostLabel || getAccountRemoteMeta()?.label || 'SSH';
        showAccountsStatus(t('accounts.ssh.switching', { host, name }), 'ok');
        renderAccountsUI();
        return;
      }
      if (res && res.ok && res.coldSwitching) {
        const name = formatAccountPrimaryName(res.targetProfile);
        showAccountsStatus(t('accounts.msg.coldSwitching', { name }), 'ok');
        renderAccountsUI();
        return;
      }
      showAccountsStatus(res?.error || t('accounts.err.switchFail'), 'danger');
      accountsBusy = false;
      renderAccountsUI();
    } catch (err) {
      showAccountsStatus(err?.message || t('accounts.err.switchFail'), 'danger');
      accountsBusy = false;
      renderAccountsUI();
    }
  }

  async function handlePrepareAddAccountAction() {
    if (accountsBusy || getAccountRemoteMeta()) return;
    accountsBusy = true;
    accountsAddConfirmOpen = false;
    accountsSettingsAddConfirmOpen = false;
    accountsPendingSwitchId = null;
    accountsPendingDeleteId = null;
    renderAccountsUI();
    try {
      const hint = getLiveAccountIdentityHint();
      const res = await invokeAccountsApi('prepare-add', {
        currentEmail: hint.currentEmail,
        currentTierName: hint.currentTierName
      });
      if (res && res.ok && res.coldSwitching) {
        showAccountsStatus(t('accounts.msg.coldPreparingAdd'), 'warn');
        renderAccountsUI();
        return;
      }
      showAccountsStatus(res?.error || t('accounts.err.addFail'), 'danger');
      accountsBusy = false;
      renderAccountsUI();
    } catch (err) {
      showAccountsStatus(err?.message || t('accounts.err.addFail'), 'danger');
      accountsBusy = false;
      renderAccountsUI();
    }
  }

  async function handleRenameAccountAction(targetId, nextLabel) {
    if (accountsBusy || !targetId || getAccountRemoteMeta()) return;
    accountsBusy = true;
    renderAccountsUI();
    try {
      const res = await invokeAccountsApi('rename', { targetId, label: String(nextLabel || '').trim() });
      if (res && res.ok) {
        if (res.status) accountsState = res.status;
        accountsEditingId = null;
        accountsEditingValue = '';
        showAccountsStatus(t('accounts.msg.renamed'), 'ok');
      } else {
        showAccountsStatus(res?.error || t('accounts.err.renameFail'), 'danger');
      }
    } catch (err) {
      showAccountsStatus(err?.message || t('accounts.err.renameFail'), 'danger');
    } finally {
      accountsBusy = false;
      renderAccountsUI();
    }
  }

  async function handleRemoveAccountAction(targetId) {
    if (accountsBusy || !targetId || getAccountRemoteMeta()) return;
    accountsBusy = true;
    accountsSettingsAddConfirmOpen = false;
    renderAccountsUI();
    try {
      const res = await invokeAccountsApi('remove', { targetId });
      if (res && res.ok) {
        if (res.status) accountsState = res.status;
        showAccountsStatus(t('accounts.msg.removed'), 'ok');
      } else {
        showAccountsStatus(res?.error || t('accounts.err.removeFail'), 'danger');
      }
    } catch (err) {
      showAccountsStatus(err?.message || t('accounts.err.removeFail'), 'danger');
    } finally {
      accountsBusy = false;
      renderAccountsUI();
    }
  }

  function onAccountsOutsideMouseDown(e) {
    if (!accountsPopoverOpen) return;
    const path = typeof e?.composedPath === 'function' ? e.composedPath() : [];
    if (path.includes(accountsHost) || (typeof qDom !== 'undefined' && qDom.accountsBtn && path.includes(qDom.accountsBtn))) {
      return;
    }
    closeAccountsPopover();
  }

  function onAccountsKeydown(e) {
    if (accountsPopoverOpen && e?.key === 'Escape') {
      if (accountsEditingId) {
        e.preventDefault?.();
        e.stopPropagation?.();
        accountsEditingId = null;
        accountsEditingValue = '';
        renderAccountsUI();
        return;
      }
      e.preventDefault?.();
      e.stopPropagation?.();
      closeAccountsPopover();
    }
  }

  try {
    document.addEventListener?.('mousedown', onAccountsOutsideMouseDown, true);
    window.addEventListener?.('keydown', onAccountsKeydown, true);
    window.addEventListener?.('resize', positionAccountsPopover);
  } catch {}

  accDom.loginPill?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    toggleAccountsPopover(accDom.loginPill);
  });
  accDom.closeBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    closeAccountsPopover();
  });
  accDom.refreshBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    void refreshAccountsStatus({ refreshLiveIdentity: true });
  });
  accDom.saveCurrentBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    void handleSaveCurrentAccountAction();
  });
  accDom.switchCancelBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    accountsPendingSwitchId = null;
    renderAccountsUI();
  });
  accDom.switchGoBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    if (accountsPendingSwitchId) {
      void handleSwitchAccountAction(accountsPendingSwitchId);
    }
  });
  accDom.addBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    if (getAccountRemoteMeta()) return;
    accountsAddConfirmOpen = !accountsAddConfirmOpen;
    accountsPendingSwitchId = null;
    accountsPendingDeleteId = null;
    accountsEditingId = null;
    renderAccountsUI();
  });
  accDom.addCancelBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    accountsAddConfirmOpen = false;
    renderAccountsUI();
  });
  accDom.addGoBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    void handlePrepareAddAccountAction();
  });

  // 绑定「配置」页兜底账号卡片按钮
  el('btn-accounts-settings-save')?.addEventListener('click', () => {
    void handleSaveCurrentAccountAction();
  });
  el('btn-accounts-settings-add')?.addEventListener('click', () => {
    if (getAccountRemoteMeta() || accountsBusy || accountsState?.agyCliRunning) return;
    accountsSettingsAddConfirmOpen = !accountsSettingsAddConfirmOpen;
    accountsPendingSwitchId = null;
    accountsPendingDeleteId = null;
    renderAccountsUI();
    if (accountsSettingsAddConfirmOpen) {
      try { el('accounts-settings-add-confirm')?.scrollIntoView?.({ block: 'nearest' }); } catch {}
    }
  });
  el('btn-accounts-settings-add-cancel')?.addEventListener('click', () => {
    accountsSettingsAddConfirmOpen = false;
    renderAccountsUI();
  });
  el('btn-accounts-settings-add-go')?.addEventListener('click', () => {
    void handlePrepareAddAccountAction();
  });
  el('btn-accounts-settings-refresh')?.addEventListener('click', () => {
    void refreshAccountsStatus({ refreshLiveIdentity: true });
  });

  function getAccountsUiSnapshotForTest() {
    const remoteMeta = getAccountRemoteMeta();
    const listRows = accDom.list?.querySelectorAll ? accDom.list.querySelectorAll('.acc-row') : [];
    const miniBtns = accDom.list?.querySelectorAll ? accDom.list.querySelectorAll('.acc-mini-icon-btn') : [];
    const settingsSaveBtn = el('btn-accounts-settings-save');
    const settingsAddBtn = el('btn-accounts-settings-add');
    const settingsAddConfirm = el('accounts-settings-add-confirm');
    return {
      available: isAccountSwitcherAvailable(),
      isRemote: Boolean(remoteMeta),
      hostLabel: remoteMeta?.label || '',
      titleText: accDom.title?.textContent || '',
      hostPillText: accDom.hostPill?.hidden ? '' : (accDom.hostPill?.textContent || ''),
      popoverOpen: accountsPopoverOpen,
      loginPillVisible: Boolean(accDom.loginPill && !accDom.loginPill.hidden),
      loginPillText: accDom.loginPillText?.textContent || '',
      saveBtnHidden: Boolean(accDom.saveCurrentBtn?.hidden),
      addBtnHidden: Boolean(accDom.addBtn?.hidden),
      settingsSaveBtnHidden: Boolean(settingsSaveBtn?.hidden),
      settingsAddBtnHidden: Boolean(settingsAddBtn?.hidden),
      settingsAddConfirmOpen: accountsSettingsAddConfirmOpen,
      settingsAddConfirmHidden: Boolean(settingsAddConfirm?.hidden),
      rowCount: listRows.length || 0,
      miniActionBtnCount: miniBtns.length || 0,
      addConfirmOpen: accountsAddConfirmOpen,
      pendingSwitchId: accountsPendingSwitchId,
      pendingDeleteId: accountsPendingDeleteId,
      editingId: accountsEditingId,
      busy: accountsBusy,
      state: accountsState,
      currentEmailText: accDom.currentEmail?.textContent || '',
      savedCountText: accDom.savedCount?.textContent || '',
      agyWarnVisible: Boolean(accDom.agyWarn && !accDom.agyWarn.hidden),
      statusHidden: Boolean(accDom.statusBox?.hidden),
      statusText: accDom.statusText?.textContent || ''
    };
  }

  function disposeAccountSwitcher() {
    accountsSettingsAddConfirmOpen = false;
    closeAccountsPopover();
    hideTopLayerPopover(accDom.popover);
    try { document.removeEventListener?.('mousedown', onAccountsOutsideMouseDown, true); } catch {}
    try { window.removeEventListener?.('keydown', onAccountsKeydown, true); } catch {}
    try { window.removeEventListener?.('resize', positionAccountsPopover); } catch {}
    try { accountsHost.remove(); } catch {}
  }
  // =========================================================================
  // 聊天区 Shell 代码块一键「▶ 运行」按钮与内嵌流式输出抽屉
  // 适配 Antigravity 2.0 真实 Markdown 代码块结构（div.code-block + Hqc 头部）与标准 <pre>；
  // 单击立即直接执行（无二次确认），Shift+点击 / 右键菜单可在独立终端窗口运行。
  // Remote SSH 窗口自动隐藏，防止把远端 Linux 命令误跑在本机 Mac 上。
  // =========================================================================
  const CODE_RUN_BTN_ATTR = 'data-hakimi-code-run';
  const CODE_RUN_OUT_ATTR = 'data-hakimi-code-output';
  const CODE_RUN_WRAP_ATTR = 'data-hakimi-code-wrap';
  const CODE_RUN_STYLE_ID = 'ag-code-block-runner-style';
  const CODE_RUN_MENU_ID = 'ag-code-block-runner-menu';
  const CODE_RUN_SHELL_LANGS = new Set([
    'bash', 'sh', 'zsh', 'shell', 'shellscript', 'shell-session', 'console', 'terminal'
  ]);
  const CODE_RUN_NON_SHELL_LANGS = new Set([
    'json', 'jsonc', 'json5', 'js', 'jsx', 'javascript', 'ts', 'tsx', 'typescript',
    'py', 'python', 'html', 'htm', 'xml', 'svg', 'css', 'scss', 'sass', 'less',
    'yaml', 'yml', 'toml', 'ini', 'conf', 'cfg', 'env', 'md', 'markdown', 'mdx',
    'text', 'txt', 'plain', 'plaintext', 'diff', 'patch', 'sql', 'graphql',
    'go', 'golang', 'rs', 'rust', 'java', 'kt', 'kotlin', 'swift', 'objc', 'objective-c',
    'c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'cs', 'csharp', 'rb', 'ruby', 'php', 'perl',
    'lua', 'r', 'dart', 'scala', 'elixir', 'erlang', 'haskell', 'zig', 'proto', 'protobuf',
    'dockerfile', 'docker', 'makefile', 'cmake', 'gradle', 'groovy', 'mermaid', 'csv', 'tsv',
    'powershell', 'ps1', 'pwsh', 'bat', 'cmd', 'dos'
  ]);
  const CODE_RUN_EXCLUDED_SEL = [
    '#ag-context-meter',
    '#ag-model-quota-host',
    '#ag-accounts-host',
    `[${CODE_RUN_OUT_ATTR}]`,
    '.xterm',
    '.terminal',
    '[class*="terminal-card"]',
    '[data-testid*="terminal"]',
    '[data-testid*="command-output"]',
    '.monaco-editor',
    '.monaco-diff-editor',
    '.cm-editor',
    '[contenteditable="true"]',
    '[data-testid="conversation-row-sidebar"]',
    'aside',
    'nav'
  ].join(',');
  const CODE_RUN_PLAY_SVG =
    '<svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" aria-hidden="true">' +
    '<path d="M4.2 2.8a.6.6 0 0 1 .9-.52l8.1 4.7a.6.6 0 0 1 0 1.04l-8.1 4.7A.6.6 0 0 1 4.2 12.2V2.8z"/></svg>';
  const CODE_RUN_STOP_SVG =
    '<svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor" aria-hidden="true">' +
    '<rect x="3" y="3" width="10" height="10" rx="1.8"/></svg>';

  const cr = {
    observer: null,
    scanTimer: null,
    unsubEvent: null,
    docBound: false,
    menuEl: null,
    menuAnchor: null,
    cwdCache: new Map(), // cascadeId|'' -> { cwd, cwdSource, ts }
    cwdInFlight: new Map(),
    blocks: new WeakMap(), // codeTargetEl -> record
    runs: new Map() // runId -> record
  };

  function ensureCodeBlockRunnerStyles() {
    if (typeof document === 'undefined' || !document.head || document.getElementById(CODE_RUN_STYLE_ID)) return;
    const s = document.createElement('style');
    s.id = CODE_RUN_STYLE_ID;
    s.textContent =
      `@keyframes agCrPulse{0%,100%{opacity:1}50%{opacity:.38}}` +
      `button[${CODE_RUN_BTN_ATTR}="true"]{display:inline-flex;align-items:center;justify-content:center;gap:3.5px;height:20px;padding:0 7px;margin:0;border:1px solid var(--border,rgba(128,128,128,.28));border-radius:5px;background:var(--background,rgba(128,128,128,.1));color:var(--foreground,inherit);font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:11px;font-weight:500;line-height:1;cursor:pointer;white-space:nowrap;flex-shrink:0;vertical-align:middle;transition:background .12s ease,border-color .12s ease,color .12s ease}` +
      `button[${CODE_RUN_BTN_ATTR}="true"] > *{pointer-events:none}` +
      `button[${CODE_RUN_BTN_ATTR}="true"]:hover{background:var(--accent,rgba(128,128,128,.2));border-color:var(--border,rgba(128,128,128,.45))}` +
      `button[${CODE_RUN_BTN_ATTR}="true"][data-running="true"]{background:rgba(239,68,68,.14);border-color:rgba(239,68,68,.42);color:#ef4444}` +
      `button[${CODE_RUN_BTN_ATTR}="true"][data-running="true"]:hover{background:rgba(239,68,68,.24)}` +
      `button[${CODE_RUN_BTN_ATTR}="true"][data-floating="true"]{position:absolute;top:8px;right:42px;z-index:6;backdrop-filter:blur(8px)}` +
      `button[${CODE_RUN_BTN_ATTR}="true"][data-floating="bare"]{position:absolute;top:8px;right:8px;z-index:6;backdrop-filter:blur(8px)}` +
      `[${CODE_RUN_OUT_ATTR}="true"]{margin-top:0;border-top:1px solid var(--border,rgba(128,128,128,.24));background:var(--card,rgba(20,22,26,.72));color:var(--foreground,inherit);font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12px;line-height:1.48;border-bottom-left-radius:inherit;border-bottom-right-radius:inherit;overflow:hidden}` +
      `[${CODE_RUN_OUT_ATTR}="true"][data-standalone="true"]{margin-top:6px;border:1px solid var(--border,rgba(128,128,128,.24));border-radius:8px}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 10px;background:var(--secondary,rgba(128,128,128,.1));border-bottom:1px solid var(--border,rgba(128,128,128,.18));font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:11.5px;white-space:normal;word-break:normal;user-select:none}` +
      `[${CODE_RUN_OUT_ATTR}="true"][data-collapsed="true"] .ag-cr-bar{border-bottom:0}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-meta{display:flex;align-items:center;gap:7px;min-width:0;flex:1;overflow:hidden}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-dot{width:7px;height:7px;border-radius:999px;flex-shrink:0;background:#9ca3af}` +
      `[${CODE_RUN_OUT_ATTR}="true"][data-state="running"] .ag-cr-dot{background:#f59e0b;animation:agCrPulse 1.1s ease-in-out infinite}` +
      `[${CODE_RUN_OUT_ATTR}="true"][data-state="ok"] .ag-cr-dot{background:#22c55e}` +
      `[${CODE_RUN_OUT_ATTR}="true"][data-state="fail"] .ag-cr-dot{background:#ef4444}` +
      `[${CODE_RUN_OUT_ATTR}="true"][data-state="terminal"] .ag-cr-dot{background:#3b82f6}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-status{font-weight:600;flex-shrink:0}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-cwd{color:var(--muted-foreground,rgba(160,160,160,.9));overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-act{padding:2px 6px;border:1px solid transparent;border-radius:5px;background:transparent;color:var(--muted-foreground,rgba(160,160,160,.95));font-size:11px;cursor:pointer;line-height:1.3}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-act:hover{background:var(--accent,rgba(128,128,128,.2));color:var(--foreground,inherit)}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-body{margin:0;padding:8px 10px;max-height:280px;overflow:auto;white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:11.8px;line-height:1.5;tab-size:2}` +
      `[${CODE_RUN_OUT_ATTR}="true"][data-collapsed="true"] .ag-cr-body{display:none}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-stderr{color:#ef4444}` +
      `[${CODE_RUN_OUT_ATTR}="true"] .ag-cr-note{color:var(--muted-foreground,rgba(160,160,160,.9));font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:11.5px}` +
      `#${CODE_RUN_MENU_ID}{position:fixed;left:0;top:0;z-index:2147482615;min-width:220px;max-width:290px;padding:4px;border-radius:10px;border:1px solid var(--border,rgba(128,128,128,.28));background:var(--popover,var(--card,#1e1f22));color:var(--foreground,#e6e6e6);box-shadow:0 8px 24px rgba(0,0,0,.28);backdrop-filter:blur(12px);user-select:none}` +
      `#${CODE_RUN_MENU_ID} .ag-cr-mitem{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;padding:7px 9px;border:0;border-radius:7px;background:transparent;color:inherit;text-align:left;cursor:pointer}` +
      `#${CODE_RUN_MENU_ID} .ag-cr-mitem:hover{background:var(--secondary,rgba(128,128,128,.18))}` +
      `#${CODE_RUN_MENU_ID} .ag-cr-mt{font-size:12.5px;font-weight:500;line-height:1.35}` +
      `#${CODE_RUN_MENU_ID} .ag-cr-md{font-size:11px;line-height:1.35;color:var(--muted-foreground,rgba(160,160,160,.88))}`;
    document.head.appendChild(s);
  }

  function formatDisplayCwd(cwd) {
    const raw = String(cwd || '').trim();
    if (!raw) return '';
    return raw.replace(/^\/Users\/[^/]+(?=\/|$)/, '~');
  }

  function formatDurationShort(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n < 1000) return `${Math.round(n)}ms`;
    if (n < 60000) return `${(n / 1000).toFixed(1)}s`;
    const mins = Math.floor(n / 60000);
    const secs = Math.round((n % 60000) / 1000);
    return `${mins}m${secs}s`;
  }

  function readWorkspaceUriHintFromLocation() {
    try {
      const sp = new URLSearchParams(location.search || '');
      return String(sp.get('workspaceUri') || sp.get('workspace') || '').trim();
    } catch {
      return '';
    }
  }

  function normalizeCodeLangToken(raw) {
    if (typeof raw !== 'string') return '';
    const cleaned = raw.trim().toLowerCase().replace(/^language-|^lang-/, '').trim();
    if (!cleaned || cleaned.length > 24) return '';
    return cleaned;
  }

  function extractLangFromClassName(cls) {
    if (typeof cls !== 'string' || !cls) return '';
    const m = cls.match(/(?:^|\s)(?:language|lang)-([a-z0-9_+-]+)(?:\s|$)/i);
    return m ? normalizeCodeLangToken(m[1]) : '';
  }

  /**
   * Read `{ language, code }` directly from React Fiber props when available.
   * Covers Antigravity 2.0's `Hqc` header (`language`, `codeSnippet`) and `Eqc` (`languageId`, `code`),
   * ensuring 100% full snippet accuracy even for virtualized long code blocks.
   */
  function readCodeMetaFromReactFiber(node) {
    if (!node || typeof node !== 'object') return { language: '', code: null };
    let key = null;
    try {
      key = Object.keys(node).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
    } catch {}
    if (!key) return { language: '', code: null };
    let fiber = node[key];
    let language = '';
    let code = null;
    for (let depth = 0; fiber && depth < 14; depth += 1, fiber = fiber.return) {
      const p = fiber.memoizedProps;
      if (!p || typeof p !== 'object') continue;
      if (!language) {
        for (const cand of [p.language, p.languageId, p.lang, p.codeLanguage]) {
          const norm = normalizeCodeLangToken(cand);
          if (norm) { language = norm; break; }
        }
      }
      if (!language) {
        const fromCls = extractLangFromClassName(p.className);
        if (fromCls) language = fromCls;
      }
      if (!language && Array.isArray(p.node?.properties?.className)) {
        for (const item of p.node.properties.className) {
          const norm = extractLangFromClassName(String(item || ''));
          if (norm) { language = norm; break; }
        }
      }
      if (code === null) {
        if (typeof p.codeSnippet === 'string') code = p.codeSnippet;
        else if (typeof p.code === 'string') code = p.code;
      }
      if (language && code !== null) break;
    }
    return { language, code };
  }

  function isCopyButtonElement(btn) {
    if (!btn || btn.nodeType !== 1 || btn.tagName !== 'BUTTON') return false;
    if (btn.getAttribute?.(CODE_RUN_BTN_ATTR) === 'true') return false;
    if (btn.closest?.('[data-testid="cascade-system-message-toolbar"]')) return false;
    const aria = String(btn.getAttribute?.('aria-label') || '').trim();
    const title = String(btn.getAttribute?.('title') || '').trim();
    const txt = String(btn.textContent || '').trim();
    const labelRe = /^(?:copy(?:\s+(?:code|command|to\s+clipboard))?|copied!?|复制(?:代码|命令|到剪贴板)?|已复制!?)$/i;
    return labelRe.test(aria) || labelRe.test(title) || labelRe.test(txt);
  }

  function isHostCodeBlockTarget(elNode) {
    if (!elNode || elNode.nodeType !== 1) return false;
    if (elNode.tagName === 'PRE') return true;
    return elNode.classList ? elNode.classList.contains('code-block') : /\bcode-block\b/.test(String(elNode.className || ''));
  }

  function countCodeBlockTargetsInside(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return 0;
    const all = Array.from(container.querySelectorAll('pre, .code-block'));
    let count = 0;
    for (const n of all) {
      if (n.closest?.(`[${CODE_RUN_OUT_ATTR}]`)) continue;
      // Do not double-count nested <pre> inside .code-block or vice versa
      const anc = n.parentElement?.closest?.('pre, .code-block');
      if (anc && container.contains?.(anc)) continue;
      count += 1;
    }
    return count;
  }

  function findCodeBlockWrapper(targetEl) {
    if (!targetEl || !targetEl.parentElement) return targetEl;
    // Check if targetEl itself already wraps header + copy button (e.g. <div class="code-block">card</div>)
    const selfButtons = Array.from(targetEl.querySelectorAll?.('button') || []);
    if (selfButtons.some((b) => isCopyButtonElement(b))) {
      return targetEl;
    }
    let cur = targetEl.parentElement;
    let fallbackWrapper = null;
    for (let depth = 0; cur && depth < 4; depth += 1, cur = cur.parentElement) {
      const tag = cur.tagName;
      if (!tag || tag === 'BODY' || tag === 'HTML' || tag === 'MAIN' || tag === 'SECTION' || tag === 'ARTICLE') break;
      if (cur.matches?.('[data-testid="cascade-system-message-toolbar"]')) break;
      if (cur.querySelector?.('[data-testid="cascade-system-message-toolbar"]')) break;
      if (countCodeBlockTargetsInside(cur) > 1) break;
      const buttons = Array.from(cur.querySelectorAll?.('button') || []);
      const hasCopy = buttons.some((b) => !targetEl.contains?.(b) && isCopyButtonElement(b));
      if (hasCopy) return cur;
      const cls = String(cur.className || '');
      if (/\b(?:code-block|codeblock|not-prose|rounded-xl)\b/i.test(cls) || cur.getAttribute?.('data-language') || cur.getAttribute?.('data-lang')) {
        fallbackWrapper = fallbackWrapper || cur;
      }
    }
    if (fallbackWrapper) return fallbackWrapper;
    return targetEl.parentElement && countCodeBlockTargetsInside(targetEl.parentElement) === 1
      ? targetEl.parentElement
      : targetEl;
  }

  function findCopyButtonInWrapper(wrapperEl, targetEl) {
    if (!wrapperEl || typeof wrapperEl.querySelectorAll !== 'function') return null;
    const buttons = wrapperEl.querySelectorAll('button');
    for (const btn of buttons) {
      if (!btn || btn.closest?.(`[${CODE_RUN_OUT_ATTR}]`)) continue;
      if (targetEl && targetEl !== wrapperEl && targetEl.contains?.(btn)) continue;
      if (isCopyButtonElement(btn)) return btn;
    }
    return null;
  }

  function detectCodeBlockLanguage(targetEl, wrapperEl) {
    const codeEl = targetEl.querySelector?.('code') || null;
    const copyBtn = findCopyButtonInWrapper(wrapperEl, targetEl);

    // 1. Explicit data attributes
    for (const elNode of [codeEl, targetEl, wrapperEl]) {
      if (!elNode || typeof elNode.getAttribute !== 'function') continue;
      for (const attr of ['data-language', 'data-lang', 'data-code-language']) {
        const norm = normalizeCodeLangToken(elNode.getAttribute(attr));
        if (norm) return norm;
      }
    }
    // 2. Class name `language-xxx` / `lang-xxx`
    for (const elNode of [codeEl, targetEl, wrapperEl]) {
      if (!elNode) continue;
      const norm = extractLangFromClassName(String(elNode.className || ''));
      if (norm) return norm;
    }
    // 3. React Fiber props on copyBtn (inside Hqc header), targetEl (Eqc CodeBlock), codeEl, wrapperEl
    for (const elNode of [copyBtn, targetEl, codeEl, wrapperEl]) {
      const meta = readCodeMetaFromReactFiber(elNode);
      if (meta.language) return meta.language;
    }
    // 4. Short header label sibling inside the code-block wrapper (outside targetEl)
    if (wrapperEl && typeof wrapperEl.querySelectorAll === 'function') {
      const candidates = wrapperEl.querySelectorAll('span, div, p, label');
      for (const node of candidates) {
        if (!node) continue;
        if (targetEl && targetEl !== wrapperEl && (targetEl.contains?.(node) || node.contains?.(targetEl))) continue;
        if (node.closest?.(`[${CODE_RUN_OUT_ATTR}]`) || node.closest?.('button') || node.closest?.('pre')) continue;
        if (node.children && node.children.length > 0) continue;
        const norm = normalizeCodeLangToken(node.textContent || '');
        if (!norm) continue;
        if (CODE_RUN_SHELL_LANGS.has(norm) || CODE_RUN_NON_SHELL_LANGS.has(norm)) {
          return norm;
        }
      }
    }
    return '';
  }

  function isShellLanguage(lang) {
    const norm = normalizeCodeLangToken(lang);
    return Boolean(norm && CODE_RUN_SHELL_LANGS.has(norm));
  }

  function extractCodeBlockText(targetEl, wrapperEl) {
    if (!targetEl) return '';
    // 1. Prefer exact snippet from React Fiber (`Hqc.codeSnippet` / `Eqc.code`) so virtualized
    //    or syntax-highlighted multi-div blocks always yield 100% lossless script text
    const copyBtn = findCopyButtonInWrapper(wrapperEl || findCodeBlockWrapper(targetEl), targetEl);
    for (const elNode of [copyBtn, targetEl, wrapperEl]) {
      const meta = readCodeMetaFromReactFiber(elNode);
      if (typeof meta.code === 'string' && meta.code.trim()) {
        return meta.code.replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
      }
    }

    // 2. Fallback DOM text extraction (supports both <pre><code> and div.code-block line rows)
    const root = targetEl.querySelector?.('code') || targetEl;
    const isIgnoredNode = (elNode) => {
      if (!elNode || elNode.nodeType !== 1) return false;
      if (elNode.getAttribute?.(CODE_RUN_BTN_ATTR) === 'true' || elNode.getAttribute?.(CODE_RUN_OUT_ATTR) === 'true') {
        return true;
      }
      if (elNode.tagName === 'BUTTON') return true;
      const cls = String(elNode.className || '');
      if (/\b(?:linenumber|line-number|react-syntax-highlighter-line-number|gutter)\b/i.test(cls)) return true;
      if (elNode.getAttribute?.('aria-hidden') === 'true' && /^\s*\d+\s*$/.test(String(elNode.textContent || ''))) {
        return true;
      }
      return false;
    };

    const parts = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        parts.push(node.nodeValue || '');
        return;
      }
      if (node.nodeType !== 1) return;
      if (isIgnoredNode(node)) return;
      const children = node.childNodes || [];
      for (let i = 0; i < children.length; i += 1) {
        walk(children[i]);
      }
      // Preserve line breaks between flex/block line rows inside div.code-block
      if (node !== root && node.tagName === 'DIV' && children.length > 0 && node.nextSibling) {
        const last = parts[parts.length - 1] || '';
        if (!last.endsWith('\n')) parts.push('\n');
      }
    };
    walk(root);
    return parts.join('').replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
  }

  function closeCodeRunMenu() {
    cr.menuAnchor = null;
    if (cr.menuEl) cr.menuEl.hidden = true;
  }

  function ensureCodeRunMenuEl() {
    if (cr.menuEl && cr.menuEl.isConnected !== false) return cr.menuEl;
    const root = document.body || document.documentElement;
    if (!root) return null;
    const elNode = document.getElementById?.(CODE_RUN_MENU_ID) || document.createElement('div');
    elNode.id = CODE_RUN_MENU_ID;
    elNode.setAttribute('role', 'menu');
    elNode.setAttribute('translate', 'no');
    elNode.hidden = true;
    if (!elNode.parentNode) root.appendChild(elNode);
    cr.menuEl = elNode;
    return elNode;
  }

  function placeCodeRunMenu(anchor, box) {
    const r = anchor?.getBoundingClientRect?.();
    if (!r || (!r.width && !r.height)) return;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    const w = 248;
    const h = 104;
    const left = Math.max(8, Math.min(vw - 8 - w, r.right - w));
    const top = r.bottom + 6 + h <= vh ? r.bottom + 6 : Math.max(8, r.top - h - 6);
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
  }

  function openCodeRunMenu(record) {
    if (state.disposed || !record || !record.btn) return;
    const menu = ensureCodeRunMenuEl();
    if (!menu) return;
    const items = [
      { mode: 'inline', title: t('codeRun.menuInlineTitle'), desc: t('codeRun.menuInlineDesc') },
      { mode: 'terminal', title: t('codeRun.menuTerminalTitle'), desc: t('codeRun.menuTerminalDesc') }
    ];
    menu.replaceChildren();
    for (const item of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ag-cr-mitem';
      b.setAttribute('role', 'menuitem');
      b.setAttribute('data-run-mode', item.mode);
      b.setAttribute('translate', 'no');
      const mt = document.createElement('span');
      mt.className = 'ag-cr-mt';
      mt.textContent = item.title;
      const md = document.createElement('span');
      md.className = 'ag-cr-md';
      md.textContent = item.desc;
      b.appendChild(mt);
      b.appendChild(md);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeCodeRunMenu();
        void executeCodeBlockRecord(record, item.mode);
      });
      menu.appendChild(b);
    }
    cr.menuAnchor = record.btn;
    menu.hidden = false;
    placeCodeRunMenu(record.btn, menu);
  }

  async function prefetchConversationCwd(cascadeId) {
    if (state.disposed || typeof window?.contextMeterAPI?.resolveCodeBlockCwd !== 'function') return null;
    const key = cascadeId || '';
    const cached = cr.cwdCache.get(key);
    if (cached && Date.now() - cached.ts < 15000) return cached;
    if (cr.cwdInFlight.has(key)) return cr.cwdInFlight.get(key);
    const promise = (async () => {
      try {
        const res = await window.contextMeterAPI.resolveCodeBlockCwd({
          cascadeId: cascadeId || null,
          workspaceUriHint: readWorkspaceUriHintFromLocation()
        });
        if (res && res.ok && res.cwd) {
          const val = { cwd: res.cwd, cwdSource: res.cwdSource || 'home', ts: Date.now() };
          cr.cwdCache.set(key, val);
          return val;
        }
      } catch {} finally {
        cr.cwdInFlight.delete(key);
      }
      return null;
    })();
    cr.cwdInFlight.set(key, promise);
    return promise;
  }

  function updateCodeRunButtonVisual(record) {
    if (!record || !record.btn) return;
    const running = record.status === 'running';
    const labelText = running ? t('codeRun.stop') : t('codeRun.run');
    const visualKey = `${running ? '1' : '0'}|${labelText}`;
    if (record.renderedVisualKey !== visualKey) {
      record.renderedVisualKey = visualKey;
      record.btn.setAttribute('data-running', running ? 'true' : 'false');
      record.btn.innerHTML = `${running ? CODE_RUN_STOP_SVG : CODE_RUN_PLAY_SVG}<span>${labelText}</span>`;
    }
    const cachedCwd = cr.cwdCache.get(route() || '')?.cwd || record.cwd || '';
    const cwdHint = cachedCwd ? formatDisplayCwd(cachedCwd) : '';
    const tip = running
      ? t('codeRun.tipStop')
      : (cwdHint ? t('codeRun.tipRunWithCwd', { cwd: cwdHint }) : t('codeRun.tipRun'));
    if (record.renderedTip !== tip) {
      record.renderedTip = tip;
      record.btn.setAttribute('title', tip);
      record.btn.setAttribute('aria-label', tip);
    }
  }

  function ensureOutputDrawer(record) {
    if (record.outEl && record.outEl.isConnected !== false) return record.outEl;
    const out = document.createElement('div');
    out.setAttribute(CODE_RUN_OUT_ATTR, 'true');
    out.setAttribute('translate', 'no');
    out.setAttribute('data-state', 'idle');
    out.setAttribute('data-collapsed', 'false');

    const bar = document.createElement('div');
    bar.className = 'ag-cr-bar';

    const meta = document.createElement('div');
    meta.className = 'ag-cr-meta';
    const dot = document.createElement('span');
    dot.className = 'ag-cr-dot';
    const statusEl = document.createElement('span');
    statusEl.className = 'ag-cr-status';
    const cwdEl = document.createElement('span');
    cwdEl.className = 'ag-cr-cwd';
    meta.appendChild(dot);
    meta.appendChild(statusEl);
    meta.appendChild(cwdEl);

    const actions = document.createElement('div');
    actions.className = 'ag-cr-actions';

    const mkAct = (label, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ag-cr-act';
      b.setAttribute('translate', 'no');
      b.textContent = label;
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick(b);
      });
      return b;
    };

    const btnRerun = mkAct(t('codeRun.rerun'), () => {
      if (record.status === 'running') {
        void stopCodeBlockRecord(record);
      } else {
        void executeCodeBlockRecord(record, 'auto');
      }
    });
    const btnCopyOut = mkAct(t('codeRun.copyOutput'), (b) => {
      const text = record.outputText || '';
      if (!text) return;
      try {
        navigator?.clipboard?.writeText?.(text);
        b.textContent = t('codeRun.copiedOutput');
        setTimeout(() => {
          if (b.isConnected !== false) b.textContent = t('codeRun.copyOutput');
        }, 1200);
      } catch {}
    });
    const btnToggle = mkAct(t('codeRun.collapse'), (b) => {
      const next = out.getAttribute('data-collapsed') !== 'true';
      out.setAttribute('data-collapsed', next ? 'true' : 'false');
      b.textContent = next ? t('codeRun.expand') : t('codeRun.collapse');
    });
    const btnClose = mkAct('✕', () => {
      if (record.status === 'running') void stopCodeBlockRecord(record);
      out.remove();
      record.outEl = null;
      record.bodyEl = null;
      record.statusEl = null;
      record.cwdEl = null;
      record.btnRerun = null;
      record.btnToggle = null;
    });

    actions.appendChild(btnRerun);
    actions.appendChild(btnCopyOut);
    actions.appendChild(btnToggle);
    actions.appendChild(btnClose);

    bar.appendChild(meta);
    bar.appendChild(actions);

    const body = document.createElement('pre');
    body.className = 'ag-cr-body';
    body.setAttribute('translate', 'no');

    out.appendChild(bar);
    out.appendChild(body);

    const anchorWrapper = record.wrapperEl && record.wrapperEl.tagName !== 'PRE' ? record.wrapperEl : null;
    if (anchorWrapper) {
      anchorWrapper.appendChild(out);
    } else {
      out.setAttribute('data-standalone', 'true');
      record.targetEl.parentElement?.insertBefore?.(out, record.targetEl.nextSibling || null);
    }

    record.outEl = out;
    record.bodyEl = body;
    record.statusEl = statusEl;
    record.cwdEl = cwdEl;
    record.btnRerun = btnRerun;
    record.btnToggle = btnToggle;
    return out;
  }

  function setOutputDrawerStatus(record, stateName, statusText, cwd) {
    const out = ensureOutputDrawer(record);
    out.setAttribute('data-state', stateName);
    if (record.statusEl) record.statusEl.textContent = statusText;
    if (record.cwdEl && cwd) {
      record.cwdEl.textContent = formatDisplayCwd(cwd);
      record.cwdEl.setAttribute('title', cwd);
    }
    if (record.btnRerun) {
      record.btnRerun.textContent = stateName === 'running' ? t('codeRun.stop') : t('codeRun.rerun');
    }
  }

  function appendOutputChunk(record, stream, text, isNote = false) {
    if (!text) return;
    ensureOutputDrawer(record);
    const body = record.bodyEl;
    if (!body) return;
    const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 28;
    const span = document.createElement('span');
    if (isNote) span.className = 'ag-cr-note';
    else if (stream === 'stderr') span.className = 'ag-cr-stderr';
    span.textContent = text;
    body.appendChild(span);
    if (!isNote) record.outputText = (record.outputText || '') + text;
    if (atBottom) {
      try { body.scrollTop = body.scrollHeight; } catch {}
    }
  }

  async function stopCodeBlockRecord(record) {
    if (!record || !record.runId) return { ok: true };
    if (typeof window?.contextMeterAPI?.stopCodeBlockRun !== 'function') return { ok: false };
    try {
      return await window.contextMeterAPI.stopCodeBlockRun(record.runId);
    } catch {
      return { ok: false };
    }
  }

  async function executeCodeBlockRecord(record, mode = 'auto') {
    if (state.disposed || !record || !record.targetEl) return { ok: false, error: 'disposed' };
    if (typeof window?.contextMeterAPI?.runCodeBlock !== 'function') {
      return { ok: false, error: 'runCodeBlock API unavailable' };
    }

    if (record.status === 'running' && record.runId) {
      await stopCodeBlockRecord(record);
    }

    const command = extractCodeBlockText(record.targetEl, record.wrapperEl);
    if (!command.trim()) {
      return { ok: false, error: t('codeRun.emptyCommand') };
    }

    const cascadeId = route() || null;
    const out = ensureOutputDrawer(record);
    out.setAttribute('data-collapsed', 'false');
    if (record.btnToggle) record.btnToggle.textContent = t('codeRun.collapse');
    if (record.bodyEl) record.bodyEl.replaceChildren();
    record.outputText = '';
    record.status = 'running';
    updateCodeRunButtonVisual(record);
    setOutputDrawerStatus(record, 'running', t('codeRun.running'), record.cwd || cr.cwdCache.get(cascadeId || '')?.cwd || '');

    try {
      const res = await window.contextMeterAPI.runCodeBlock({
        command,
        cascadeId,
        workspaceUriHint: readWorkspaceUriHintFromLocation(),
        mode
      });
      if (!res || !res.ok) {
        record.status = 'fail';
        record.runId = null;
        updateCodeRunButtonVisual(record);
        setOutputDrawerStatus(record, 'fail', t('codeRun.failedStart'), res?.cwd || record.cwd || '');
        appendOutputChunk(record, 'stderr', String(res?.error || t('msg.unknownErr')));
        return res || { ok: false };
      }

      record.cwd = res.cwd || record.cwd || '';
      if (record.cwd) {
        cr.cwdCache.set(cascadeId || '', { cwd: record.cwd, cwdSource: res.cwdSource || 'home', ts: Date.now() });
      }

      if (res.mode === 'terminal') {
        record.status = 'terminal';
        record.runId = null;
        updateCodeRunButtonVisual(record);
        setOutputDrawerStatus(record, 'terminal', t('codeRun.launchedTerminal'), record.cwd);
        const note = res.autoTerminalReason || t('codeRun.launchedTerminalNote');
        appendOutputChunk(record, 'stdout', note, true);
        return res;
      }

      record.runId = res.runId;
      cr.runs.set(res.runId, record);
      setOutputDrawerStatus(record, 'running', t('codeRun.running'), record.cwd);
      updateCodeRunButtonVisual(record);
      return res;
    } catch (err) {
      record.status = 'fail';
      record.runId = null;
      updateCodeRunButtonVisual(record);
      setOutputDrawerStatus(record, 'fail', t('codeRun.failedStart'), record.cwd || '');
      appendOutputChunk(record, 'stderr', String(err?.message || err || t('msg.unknownErr')));
      return { ok: false, error: err?.message || String(err) };
    }
  }

  function handleCodeBlockRunEvent(evData) {
    if (state.disposed || !evData || !evData.runId) return;
    const record = cr.runs.get(evData.runId);
    if (!record) return;
    if (evData.type === 'chunk') {
      appendOutputChunk(record, evData.stream === 'stderr' ? 'stderr' : 'stdout', evData.text || '');
      return;
    }
    if (evData.type === 'exit') {
      cr.runs.delete(evData.runId);
      if (record.runId === evData.runId) record.runId = null;
      const dur = formatDurationShort(evData.durationMs);
      const durSuffix = dur ? ` · ${dur}` : '';
      if (evData.error) {
        record.status = 'fail';
        setOutputDrawerStatus(record, 'fail', `${t('codeRun.failedStart')}${durSuffix}`, record.cwd);
        appendOutputChunk(record, 'stderr', `\n${evData.error}`);
      } else if (evData.stopped) {
        record.status = 'stopped';
        setOutputDrawerStatus(record, 'stopped', `${t('codeRun.stopped')}${durSuffix}`, record.cwd);
      } else if (evData.timedOut) {
        record.status = 'fail';
        setOutputDrawerStatus(record, 'fail', `${t('codeRun.timedOut')}${durSuffix}`, record.cwd);
      } else if (evData.exitCode === 0) {
        record.status = 'ok';
        setOutputDrawerStatus(record, 'ok', `${t('codeRun.exitOk')}${durSuffix}`, record.cwd);
        if (!record.outputText) {
          appendOutputChunk(record, 'stdout', t('codeRun.noOutput'), true);
        }
      } else {
        record.status = 'fail';
        setOutputDrawerStatus(
          record,
          'fail',
          `${t('codeRun.exitFail', { code: evData.exitCode ?? evData.signal ?? '?' })}${durSuffix}`,
          record.cwd
        );
      }
      updateCodeRunButtonVisual(record);
    }
  }

  function mountRunButtonForCodeBlock(targetEl, wrapperEl) {
    const copyBtn = findCopyButtonInWrapper(wrapperEl, targetEl);

    const existingRecord = cr.blocks.get(targetEl);
    if (existingRecord && existingRecord.btn && existingRecord.btn.isConnected !== false) {
      existingRecord.wrapperEl = wrapperEl;
      updateCodeRunButtonVisual(existingRecord);
      return existingRecord;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute(CODE_RUN_BTN_ATTR, 'true');
    btn.setAttribute('translate', 'no');

    const record = existingRecord || {
      targetEl,
      wrapperEl,
      btn,
      outEl: null,
      bodyEl: null,
      statusEl: null,
      cwdEl: null,
      btnRerun: null,
      btnToggle: null,
      status: 'idle',
      runId: null,
      cwd: '',
      outputText: ''
    };
    record.wrapperEl = wrapperEl;
    record.btn = btn;
    record.renderedVisualKey = '';
    record.renderedTip = '';

    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('mousedown', (e) => e.stopPropagation());
    btn.addEventListener('mouseenter', () => {
      void prefetchConversationCwd(route()).then((info) => {
        if (info && info.cwd && !state.disposed) {
          updateCodeRunButtonVisual(record);
        }
      });
    });
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openCodeRunMenu(record);
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeCodeRunMenu();
      if (record.status === 'running') {
        void stopCodeBlockRecord(record);
      } else {
        void executeCodeBlockRecord(record, e?.shiftKey ? 'terminal' : 'auto');
      }
    });

    const copyIsAbsolute = Boolean(copyBtn && /\babsolute\b/.test(String(copyBtn.className || '')));
    if (copyBtn && copyBtn.parentElement && !copyIsAbsolute) {
      // Mount as the first item in the header right-side action group (before @ / Copy icons)
      const actionGroup = copyBtn.parentElement;
      const firstAction = actionGroup.firstChild || copyBtn;
      actionGroup.insertBefore(btn, firstAction);
    } else if (copyBtn && copyBtn.parentElement && copyIsAbsolute) {
      btn.setAttribute('data-floating', 'true');
      copyBtn.parentElement.insertBefore(btn, copyBtn);
    } else {
      const hostBox = wrapperEl || targetEl;
      if (hostBox && hostBox.style && (!hostBox.style.position || hostBox.style.position === 'static')) {
        hostBox.style.position = 'relative';
      }
      btn.setAttribute('data-floating', 'bare');
      hostBox.insertBefore(btn, hostBox.firstChild || null);
    }

    if (wrapperEl && typeof wrapperEl.setAttribute === 'function') {
      wrapperEl.setAttribute(CODE_RUN_WRAP_ATTR, 'true');
    }
    cr.blocks.set(targetEl, record);
    updateCodeRunButtonVisual(record);
    return record;
  }

  function syncCodeBlockRunButtons() {
    if (state.disposed || typeof document?.querySelectorAll !== 'function') return 0;
    const isRemote = typeof getRemoteSshMeta === 'function' && Boolean(getRemoteSshMeta());
    if (isRemote || typeof window?.contextMeterAPI?.runCodeBlock !== 'function') {
      for (const btn of document.querySelectorAll(`button[${CODE_RUN_BTN_ATTR}="true"]`)) btn.remove?.();
      for (const out of document.querySelectorAll(`[${CODE_RUN_OUT_ATTR}="true"]`)) out.remove?.();
      closeCodeRunMenu();
      return 0;
    }

    ensureCodeBlockRunnerStyles();
    const targets = Array.from(document.querySelectorAll('.code-block, pre'));
    const seenWrappers = new Set();
    let mounted = 0;

    for (const targetEl of targets) {
      if (!targetEl || !isHostCodeBlockTarget(targetEl)) continue;
      if (targetEl.closest?.(CODE_RUN_EXCLUDED_SEL)) continue;
      // Skip nested <pre> inside .code-block or nested .code-block inside another target
      const nestedAnc = targetEl.parentElement?.closest?.('.code-block, pre');
      if (nestedAnc) continue;

      const wrapperEl = findCodeBlockWrapper(targetEl);
      if (wrapperEl && seenWrappers.has(wrapperEl)) continue;

      const lang = detectCodeBlockLanguage(targetEl, wrapperEl);
      if (!isShellLanguage(lang)) {
        const prev = cr.blocks.get(targetEl);
        if (prev?.btn) prev.btn.remove?.();
        continue;
      }
      const cmdText = extractCodeBlockText(targetEl, wrapperEl);
      if (!cmdText.trim()) continue;

      if (wrapperEl) seenWrappers.add(wrapperEl);
      mountRunButtonForCodeBlock(targetEl, wrapperEl);
      mounted += 1;
    }

    return mounted;
  }

  function scheduleCodeBlockRunSync(delay = 80) {
    if (state.disposed || cr.scanTimer) return;
    cr.scanTimer = setTimeout(() => {
      cr.scanTimer = null;
      syncCodeBlockRunButtons();
    }, delay);
  }

  function onCodeRunDocEvent(e) {
    if (e?.type === 'keydown' && e.key !== 'Escape') return;
    if (e?.type === 'keydown' || e?.type === 'scroll') {
      closeCodeRunMenu();
      return;
    }
    if (cr.menuEl && !cr.menuEl.hidden && !cr.menuEl.contains?.(e?.target) && !cr.menuAnchor?.contains?.(e?.target)) {
      closeCodeRunMenu();
    }
  }

  function initCodeBlockRunner() {
    if (state.disposed || typeof document === 'undefined') return;
    if (!cr.docBound) {
      cr.docBound = true;
      document.addEventListener?.('click', onCodeRunDocEvent, true);
      document.addEventListener?.('keydown', onCodeRunDocEvent, true);
      window.addEventListener?.('scroll', onCodeRunDocEvent, true);
    }
    if (!cr.unsubEvent && typeof window?.contextMeterAPI?.onCodeBlockRunEvent === 'function') {
      cr.unsubEvent = window.contextMeterAPI.onCodeBlockRunEvent(handleCodeBlockRunEvent);
    }
    if (!cr.observer && typeof MutationObserver === 'function' && (document.body || document.documentElement)) {
      cr.observer = new MutationObserver((mutations) => {
        if (Array.isArray(mutations) && mutations.length > 0) {
          let hasRelevant = false;
          for (let i = 0; i < mutations.length; i += 1) {
            const target = mutations[i]?.target;
            if (!target || target.nodeType !== 1) {
              hasRelevant = true;
              break;
            }
            if (
              target.closest?.(
                `[${CODE_RUN_BTN_ATTR}],[${CODE_RUN_OUT_ATTR}],#${CODE_RUN_MENU_ID},[data-hakimi-file-menu="true"],#ag-context-meter,#ag-model-quota-host,#ag-accounts-host`
              )
            ) {
              continue;
            }
            hasRelevant = true;
            break;
          }
          if (!hasRelevant) return;
        }
        scheduleCodeBlockRunSync(90);
      });
      cr.observer.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true
      });
    }
    syncCodeBlockRunButtons();
  }

  function disposeCodeBlockRunner() {
    if (cr.scanTimer) { clearTimeout(cr.scanTimer); cr.scanTimer = null; }
    try { cr.observer?.disconnect?.(); } catch {}
    cr.observer = null;
    try { if (typeof cr.unsubEvent === 'function') cr.unsubEvent(); } catch {}
    cr.unsubEvent = null;
    if (cr.docBound) {
      cr.docBound = false;
      try {
        document.removeEventListener?.('click', onCodeRunDocEvent, true);
        document.removeEventListener?.('keydown', onCodeRunDocEvent, true);
        window.removeEventListener?.('scroll', onCodeRunDocEvent, true);
      } catch {}
    }
    for (const runId of Array.from(cr.runs.keys())) {
      try { void window?.contextMeterAPI?.stopCodeBlockRun?.(runId); } catch {}
    }
    cr.runs.clear();
    cr.cwdCache.clear();
    cr.cwdInFlight.clear();
    closeCodeRunMenu();
    try { cr.menuEl?.remove?.(); } catch {}
    cr.menuEl = null;
    try { document.getElementById?.(CODE_RUN_STYLE_ID)?.remove?.(); } catch {}
    try {
      for (const b of document.querySelectorAll?.(`button[${CODE_RUN_BTN_ATTR}="true"]`) || []) b.remove?.();
      for (const o of document.querySelectorAll?.(`[${CODE_RUN_OUT_ATTR}="true"]`) || []) o.remove?.();
    } catch {}
  }

  // =========================================================================
  // 文件路径右键定位与打开菜单（在 Finder 中显示 / 打开方式 > / 复制路径 / 复制文件）
  // 适配对话区 file:// 链接、data-uri 芯片、绝对路径提示以及行内 <code> 文件路径；
  // 零全局 MutationObserver，仅通过事件委托监听 contextmenu，严格排除网页链接、
  // 代码块、媒体与编辑器，Remote SSH 窗口自动禁用。
  // =========================================================================
  const FILE_MENU_ID = 'ag-file-context-menu';
  const FILE_SUBMENU_ID = 'ag-file-open-with-submenu';
  const FILE_TOAST_ID = 'ag-file-action-toast';
  const FILE_MENU_STYLE_ID = 'ag-file-context-menu-style';
  const FILE_MENU_OWNED_ATTR = 'data-hakimi-file-menu';

  const FILE_MENU_EXCLUDED_SEL = [
    '#ag-context-meter',
    '#ag-model-quota-host',
    '#ag-accounts-host',
    `#${FILE_MENU_ID}`,
    `#${FILE_SUBMENU_ID}`,
    `#${FILE_TOAST_ID}`,
    `#${CODE_RUN_MENU_ID}`,
    `[${CODE_RUN_OUT_ATTR}]`,
    '[data-lexical-editor="true"]',
    '[contenteditable="true"]',
    '.monaco-editor',
    '.monaco-diff-editor',
    '.cm-editor',
    '.xterm',
    'input',
    'textarea',
    'img',
    'video',
    'audio',
    'canvas',
    'pre',
    '.code-block'
  ].join(',');

  const FILE_CONVERSATION_SCOPE_SEL = [
    '[data-testid="agent-response"]',
    '[data-testid="user-input-step"]',
    '[data-testid="conversation-view"]',
    '[data-testid="message-list"]',
    '[data-testid="cascade-message"]',
    '[data-testid="overview-panel-host"]',
    'main'
  ].join(',');

  const FILE_EXPLICIT_LINK_SEL = '[data-uri^="file://"], a[href^="file://"], [data-file-path], [data-local-path]';

  const FILE_ABS_PATH_RE = /^(?:file:\/\/|\/(?:Users|Applications|System|Library|Volumes|opt|var|etc|tmp|private|home|mnt|srv|usr)\/|~\/)/i;
  const FILE_KNOWN_BARE_EXT_RE = /^[A-Za-z0-9._-]+\.(?:js|mjs|cjs|ts|tsx|jsx|json|jsonc|md|mdx|sh|zsh|bash|py|go|rs|java|kt|swift|c|h|cc|cpp|hpp|css|scss|sass|less|html|htm|xml|svg|yml|yaml|toml|ini|conf|cfg|txt|sql|graphql|proto|plist|icns|png|jpg|jpeg|webp|gif|pdf|csv|tsv|lock|rb|php|lua|dart|gradle|cmake|dockerfile|gitignore|editorconfig)(?:(?::\d+(?::\d+)?(?:-\d+(?::\d+)?)?)|(?:#L?\d+(?:(?:C|:)\d+)?(?:-L?\d+(?:(?:C|:)\d+)?)?))?$/i;
  const FILE_KNOWN_BARE_NAMES = new Set([
    'Makefile', 'Dockerfile', 'LICENSE', 'README', 'CHANGELOG', 'Gemfile', 'Podfile', 'Procfile', 'Brewfile'
  ]);
  const FILE_JS_EXPR_FALSE_POSITIVES = new Set([
    'console.log', 'process.env', 'module.exports', 'import.meta', 'window.location', 'document.body', 'object.keys', 'array.from'
  ]);

  const fcm = {
    bound: false,
    menuEl: null,
    submenuEl: null,
    toastEl: null,
    toastTimer: null,
    subCloseTimer: null,
    appsCache: null,
    appsPromise: null,
    activeTarget: null
  };

  function ensureFileContextMenuStyles() {
    if (typeof document === 'undefined' || !document.head || document.getElementById(FILE_MENU_STYLE_ID)) return;
    const s = document.createElement('style');
    s.id = FILE_MENU_STYLE_ID;
    s.textContent =
      `#${FILE_MENU_ID},#${FILE_SUBMENU_ID}{position:fixed;left:0;top:0;z-index:2147482620;min-width:210px;max-width:276px;padding:4px;border-radius:10px;border:1px solid var(--border,rgba(128,128,128,.28));background:var(--popover,var(--card,#1e1f22));color:var(--foreground,#e6e6e6);box-shadow:0 10px 28px rgba(0,0,0,.32);backdrop-filter:blur(14px);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",sans-serif;font-size:12.5px;line-height:1.35;user-select:none;box-sizing:border-box}` +
      `#${FILE_SUBMENU_ID}{z-index:2147482625;min-width:192px;max-width:248px;max-height:340px;overflow-y:auto}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 9px 6px;border-bottom:1px solid var(--border,rgba(128,128,128,.2));margin-bottom:4px;color:var(--muted-foreground,rgba(160,160,160,.92));font-size:11px}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-loc{flex-shrink:0;padding:1px 5px;border-radius:4px;background:var(--secondary,rgba(128,128,128,.18));font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;color:var(--foreground,inherit)}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-item{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:6px 9px;border:0;border-radius:7px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;box-sizing:border-box;transition:background .1s ease}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-item:hover,[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-item[data-active="true"]{background:var(--secondary,rgba(128,128,128,.2))}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-item:disabled{opacity:.5;cursor:default;background:transparent}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-left{display:flex;align-items:center;gap:8px;min-width:0;flex:1}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-subhint{flex-shrink:0;font-size:10.5px;color:var(--muted-foreground,rgba(160,160,160,.85))}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-icon{width:15px;height:15px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;color:var(--muted-foreground,currentColor)}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-chev{width:13px;height:13px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;color:var(--muted-foreground,rgba(160,160,160,.85))}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-sep{height:1px;margin:4px 6px;background:var(--border,rgba(128,128,128,.22))}` +
      `[${FILE_MENU_OWNED_ATTR}="true"] .ag-fm-empty{padding:7px 10px;font-size:11.5px;color:var(--muted-foreground,rgba(160,160,160,.88))}` +
      `#${FILE_TOAST_ID}{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147482630;max-width:min(460px,calc(100vw - 32px));padding:7px 13px;border-radius:9px;border:1px solid var(--border,rgba(128,128,128,.3));background:var(--popover,var(--card,#1e1f22));color:var(--foreground,#e6e6e6);box-shadow:0 8px 24px rgba(0,0,0,.3);backdrop-filter:blur(12px);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",sans-serif;font-size:12px;line-height:1.4;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}` +
      `#${FILE_TOAST_ID}[data-tone="error"]{border-color:rgba(239,68,68,.48);color:#f87171}`;
    document.head.appendChild(s);
  }

  function getFileMenuIconSvg(icon) {
    switch (icon) {
      case 'vscode':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M17.5 2.5L9 10.6 4.4 7.1 2.5 8.1v7.8l1.9 1L9 13.4l8.5 8.1 4-1.9V4.4l-4-1.9zm0 4.5v10l-5.6-5 5.6-5z" fill="#007ACC"/></svg>';
      case 'cursor':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M12 2L20.5 7v10L12 22 3.5 17V7L12 2z" stroke="currentColor" stroke-width="1.7" fill="rgba(128,128,128,.14)"/><path d="M9 8.5l7.5 3.5-4.2 1.2L11 17.5 9 8.5z" fill="currentColor"/></svg>';
      case 'windsurf':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M4 17c3.5-8 8.5-11 16-12-2.5 4.5-4 8-4 12-4-.5-8 0-12 0z" fill="#09B6A2"/></svg>';
      case 'zed':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M5 6h14L5 18h14" stroke="#3B82F6" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      case 'sublime':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><path d="M18 5L6 9.2v3.6l12-4.2V5zm0 6.2L6 15.4V19l12-4.2v-3.6z" fill="#FF9800"/></svg>';
      case 'jetbrains':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3.5" fill="#27282C" stroke="currentColor" stroke-width="1.2"/><line x1="7.5" y1="16.5" x2="14.5" y2="16.5" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>';
      case 'terminal':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7.5 9.5l3 2.5-3 2.5"/><line x1="12.5" y1="14.5" x2="16.5" y2="14.5"/></svg>';
      case 'finder':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H9l2 2.5h7.5A2.5 2.5 0 0 1 21 9v8.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-11z"/></svg>';
      case 'open':
      case 'default':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M10 14L20 4"/><path d="M19 14v4.5A1.5 1.5 0 0 1 17.5 20h-12A1.5 1.5 0 0 1 4 18.5v-12A1.5 1.5 0 0 1 5.5 5H10"/></svg>';
      case 'path':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 1 0-7.07-7.07L10.5 5.43"/><path d="M14 11a5 5 0 0 0-7.07 0l-2.12 2.12a5 5 0 1 0 7.07 7.07L13.5 18.57"/></svg>';
      case 'copy':
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';
      case 'chevron':
        return '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg>';
      default:
        return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>';
    }
  }

  function parseRendererFilePreview(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw || /[\x00-\x1f\x7f]/.test(raw)) return null;
    if (/^(?:https?|javascript|vbscript|data|mailto|tel):/i.test(raw)) return null;

    let text = raw;
    let line = null;
    let column = null;
    const hadFile = /^file:\/\//i.test(text);
    if (hadFile) {
      text = text.replace(/^file:\/\/(?:localhost|127\.0\.0\.1)?/i, '');
    }

    const hashIdx = text.indexOf('#');
    if (hashIdx >= 0) {
      const h = text.slice(hashIdx + 1).trim();
      const hm = h.match(/^L?(\d+)(?:(?:C|:)(\d+))?(?:-L?\d+(?:(?:C|:)\d+)?)?$/i);
      if (hm) {
        const ln = Number(hm[1]);
        const cl = hm[2] ? Number(hm[2]) : null;
        if (Number.isInteger(ln) && ln > 0) line = ln;
        if (Number.isInteger(cl) && cl > 0) column = cl;
      }
      text = text.slice(0, hashIdx);
    }

    const qIdx = text.indexOf('?');
    if (qIdx >= 0) text = text.slice(0, qIdx);

    if (hadFile || /%[0-9a-fA-F]{2}/.test(text)) {
      try { text = decodeURIComponent(text); } catch { text = text.replace(/%20/g, ' '); }
    }

    if (line === null) {
      const cm = text.match(/^(.*?):(\d+)(?::(\d+))?(?:-\d+(?::\d+)?)?$/);
      if (cm && cm[1]) {
        const ln = Number(cm[2]);
        const cl = cm[3] ? Number(cm[3]) : null;
        if (Number.isInteger(ln) && ln > 0) {
          text = cm[1];
          line = ln;
          if (Number.isInteger(cl) && cl > 0) column = cl;
        }
      }
    }

    const clean = text.replace(/\/+$/, '') || text;
    const parts = clean.split('/').filter(Boolean);
    const displayName = parts.length ? parts[parts.length - 1] : clean;
    const isRelative = !hadFile && !clean.startsWith('/') && !clean.startsWith('~/') && clean !== '~';
    return {
      rawUri: raw,
      cleanPath: text,
      displayName: displayName || raw,
      line,
      column,
      isRelative
    };
  }

  function looksLikeAbsoluteLocalPath(raw) {
    const s = String(raw || '').trim();
    if (!s || s.length > 1024 || /[\r\n\x00]/.test(s)) return false;
    if (!FILE_ABS_PATH_RE.test(s)) return false;
    if (!/^file:\/\//i.test(s) && /(?:\s-[A-Za-z-]|\s[|&;><])/.test(s)) return false;
    return true;
  }

  function looksLikeInlineFilePath(raw) {
    const s = String(raw || '').trim();
    if (!s || s.length < 3 || s.length > 520 || /[\r\n\x00]/.test(s)) return false;
    if (/^(?:https?|mailto|tel|javascript|data|ws|wss|ftp):/i.test(s)) return false;
    if (looksLikeAbsoluteLocalPath(s)) return true;
    // Reject obvious CLI flags, commands, or prose containing spaces for relative paths
    if (/\s/.test(s)) return false;
    if (/^[<>|&$!*?`'"();=]/.test(s) || /^--?[A-Za-z]/.test(s)) return false;
    if (FILE_JS_EXPR_FALSE_POSITIVES.has(s.toLowerCase())) return false;

    const preview = parseRendererFilePreview(s);
    if (!preview || !preview.cleanPath) return false;
    const clean = preview.cleanPath;

    // Relative path containing a directory separator, e.g. src/renderer/main.js or ./build-hakimi.sh
    if (clean.includes('/')) {
      if (clean.includes('//') || clean.startsWith('http:') || clean.startsWith('https:')) return false;
      if (!/^[A-Za-z0-9._~/@+-]+$/.test(clean)) return false;
      const segs = clean.split('/').filter(Boolean);
      if (segs.length < 2) return false;
      const last = segs[segs.length - 1];
      if (!last || last === '.' || last === '..') return false;
      return last.includes('.') || clean.endsWith('/') || FILE_KNOWN_BARE_NAMES.has(last);
    }

    // Bare filename in workspace root (e.g. AGENTS.md, package.json, build-hakimi.sh:12)
    if (FILE_KNOWN_BARE_NAMES.has(clean)) return true;
    return FILE_KNOWN_BARE_EXT_RE.test(s);
  }

  function extractLocalFileTargetFromEvent(target) {
    if (!target || typeof target !== 'object') return null;
    const isRemote = typeof getRemoteSshMeta === 'function' && Boolean(getRemoteSshMeta());
    if (isRemote || typeof window?.contextMeterAPI?.revealLocalFile !== 'function') return null;

    const elNode = target.nodeType === 1 ? target : target.parentElement;
    if (!elNode || typeof elNode.closest !== 'function') return null;
    if (elNode.closest(FILE_MENU_EXCLUDED_SEL)) return null;

    // Respect normal web links (http/https/mailto/tel)
    const anyAnchor = elNode.closest('a[href]');
    if (anyAnchor) {
      const hrefVal = String(anyAnchor.getAttribute('href') || '').trim();
      if (/^(?:https?|mailto|tel|javascript):/i.test(hrefVal)) {
        return null;
      }
    }

    // 1. Explicit file:// links or data-uri / data-file-path attributes
    const explicit = elNode.closest(FILE_EXPLICIT_LINK_SEL);
    if (explicit && !explicit.closest(FILE_MENU_EXCLUDED_SEL)) {
      const rawUri = String(
        explicit.getAttribute('data-uri') ||
        explicit.getAttribute('href') ||
        explicit.getAttribute('data-file-path') ||
        explicit.getAttribute('data-local-path') ||
        ''
      ).trim();
      if (looksLikeAbsoluteLocalPath(rawUri)) {
        const info = parseRendererFilePreview(rawUri);
        if (info) {
          if (info.line === null) {
            const attrLine = Number(explicit.getAttribute('data-line') || explicit.getAttribute('data-start-line') || '');
            if (Number.isInteger(attrLine) && attrLine > 0) info.line = attrLine;
          }
          return { ...info, element: explicit };
        }
      }
    }

    // Remaining heuristics apply inside conversation/main areas only
    if (!elNode.closest(FILE_CONVERSATION_SCOPE_SEL)) return null;

    // 2. File chips / buttons / spans exposing an absolute local path in `title`
    const chip = elNode.closest('button, a, [role="link"], [role="button"], span[title]');
    if (chip && !chip.closest(FILE_MENU_EXCLUDED_SEL)) {
      const titleAttr = String(chip.getAttribute?.('title') || '').trim();
      if (looksLikeAbsoluteLocalPath(titleAttr)) {
        const info = parseRendererFilePreview(titleAttr);
        if (info) return { ...info, element: chip };
      }
      const chipTxt = String(chip.textContent || '').trim();
      if (looksLikeAbsoluteLocalPath(chipTxt)) {
        const info = parseRendererFilePreview(chipTxt);
        if (info) return { ...info, element: chip };
      }
    }

    // 3. Inline <code> containing a file path (strictly outside <pre> / .code-block)
    const codeEl = elNode.closest('code');
    if (codeEl && !codeEl.closest(FILE_MENU_EXCLUDED_SEL)) {
      const codeText = String(codeEl.textContent || '').trim();
      // If user explicitly selected a different span of text, preserve native Copy menu
      let selected = '';
      try { selected = String(window.getSelection?.()?.toString?.() || '').trim(); } catch {}
      if (selected && selected !== codeText) return null;
      if (looksLikeInlineFilePath(codeText)) {
        const info = parseRendererFilePreview(codeText);
        if (info) return { ...info, element: codeEl };
      }
    }

    return null;
  }

  function showFileActionToast(message, tone = 'info') {
    if (typeof document === 'undefined' || !document.body) return;
    const text = String(message || '').trim();
    if (!text) return;
    ensureFileContextMenuStyles();
    if (!fcm.toastEl || !fcm.toastEl.isConnected) {
      fcm.toastEl = document.createElement('div');
      fcm.toastEl.id = FILE_TOAST_ID;
      fcm.toastEl.setAttribute('translate', 'no');
      fcm.toastEl.setAttribute(FILE_MENU_OWNED_ATTR, 'true');
      fcm.toastEl.setAttribute('role', 'status');
      document.body.appendChild(fcm.toastEl);
    }
    fcm.toastEl.setAttribute('data-tone', tone);
    fcm.toastEl.textContent = text;
    fcm.toastEl.hidden = false;
    if (fcm.toastTimer) clearTimeout(fcm.toastTimer);
    fcm.toastTimer = setTimeout(() => {
      fcm.toastTimer = null;
      if (fcm.toastEl) fcm.toastEl.hidden = true;
    }, tone === 'error' ? 3200 : 2200);
  }

  function clearFileSubmenuTimer() {
    if (fcm.subCloseTimer) {
      clearTimeout(fcm.subCloseTimer);
      fcm.subCloseTimer = null;
    }
  }

  function closeFileSubmenu() {
    clearFileSubmenuTimer();
    if (fcm.submenuEl) {
      fcm.submenuEl.hidden = true;
    }
    const trigger = fcm.menuEl?.querySelector?.('[data-action="open-with-trigger"]');
    if (trigger) trigger.removeAttribute('data-active');
  }

  function closeFileContextMenu() {
    closeFileSubmenu();
    if (fcm.menuEl) {
      fcm.menuEl.hidden = true;
    }
    fcm.activeTarget = null;
  }

  function buildFileActionPayload(target, extra = {}) {
    const cascadeId = typeof route === 'function' ? route() : null;
    const workspaceUriHint = typeof readWorkspaceUriHintFromLocation === 'function'
      ? readWorkspaceUriHintFromLocation()
      : '';
    return {
      uri: target?.rawUri || '',
      cascadeId: cascadeId || '',
      workspaceUriHint: workspaceUriHint || '',
      line: target?.line ?? null,
      column: target?.column ?? null,
      ...extra
    };
  }

  function loadOpenWithApps() {
    if (Array.isArray(fcm.appsCache)) {
      return Promise.resolve(fcm.appsCache);
    }
    if (fcm.appsPromise) return fcm.appsPromise;
    if (typeof window?.contextMeterAPI?.getFileOpenWithApps !== 'function') {
      return Promise.resolve([]);
    }
    fcm.appsPromise = Promise.resolve(window.contextMeterAPI.getFileOpenWithApps())
      .then((res) => {
        fcm.appsPromise = null;
        if (res && res.ok && Array.isArray(res.apps)) {
          fcm.appsCache = res.apps;
          return res.apps;
        }
        return [];
      })
      .catch(() => {
        fcm.appsPromise = null;
        return [];
      });
    return fcm.appsPromise;
  }

  function formatFileAppLabel(app) {
    if (!app) return '';
    if (app.id === 'default') return t('fileMenu.defaultApp');
    if (app.id === 'finder') return t('fileMenu.finder');
    return app.label || app.id;
  }

  function copyTextToClipboardSafe(text) {
    const value = String(text || '');
    if (!value) return Promise.resolve(false);
    if (navigator?.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return Promise.resolve(navigator.clipboard.writeText(value)).then(() => true).catch(() => false);
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select?.();
      const ok = Boolean(document.execCommand?.('copy'));
      ta.remove?.();
      return Promise.resolve(ok);
    } catch {
      return Promise.resolve(false);
    }
  }

  async function runFileMenuReveal(target) {
    closeFileContextMenu();
    if (!target || typeof window?.contextMeterAPI?.revealLocalFile !== 'function') return;
    try {
      const res = await window.contextMeterAPI.revealLocalFile(buildFileActionPayload(target));
      if (!res || !res.ok) {
        showFileActionToast(res?.error || t('fileMenu.revealFailed'), 'error');
        return;
      }
      if (res.missingTarget) {
        showFileActionToast(t('fileMenu.parentOpened'), 'info');
      }
    } catch (err) {
      showFileActionToast(err?.message || t('fileMenu.revealFailed'), 'error');
    }
  }

  async function runFileMenuOpenWith(target, appId) {
    closeFileContextMenu();
    if (!target || typeof window?.contextMeterAPI?.openFileWithApp !== 'function') return;
    try {
      const res = await window.contextMeterAPI.openFileWithApp(buildFileActionPayload(target, { appId }));
      if (!res || !res.ok) {
        showFileActionToast(res?.error || t('fileMenu.openFailed'), 'error');
        return;
      }
      if (res.missingTarget) {
        showFileActionToast(t('fileMenu.parentOpened'), 'info');
      }
    } catch (err) {
      showFileActionToast(err?.message || t('fileMenu.openFailed'), 'error');
    }
  }

  async function runFileMenuCopyPath(target) {
    closeFileContextMenu();
    if (!target) return;
    let copyVal = target.cleanPath || target.rawUri;
    if (target.isRelative && typeof window?.contextMeterAPI?.resolveLocalFile === 'function') {
      try {
        const res = await window.contextMeterAPI.resolveLocalFile(buildFileActionPayload(target));
        if (res && res.ok && res.targetPath) {
          copyVal = res.targetPath;
        }
      } catch {}
    }
    const ok = await copyTextToClipboardSafe(copyVal);
    showFileActionToast(ok ? t('fileMenu.copiedPath') : t('fileMenu.copyPathFailed'), ok ? 'info' : 'error');
  }

  async function runFileMenuCopyFile(target) {
    closeFileContextMenu();
    if (!target || typeof window?.contextMeterAPI?.copyLocalFile !== 'function') return;
    try {
      const res = await window.contextMeterAPI.copyLocalFile(buildFileActionPayload(target));
      if (!res || !res.ok) {
        showFileActionToast(res?.error || t('fileMenu.copyFileFailed'), 'error');
        return;
      }
      showFileActionToast(t('fileMenu.copiedFile'), 'info');
    } catch (err) {
      showFileActionToast(err?.message || t('fileMenu.copyFileFailed'), 'error');
    }
  }

  function positionMenuWithinViewport(elNode, rawLeft, rawTop) {
    if (!elNode || !elNode.style) return;
    const rect = elNode.getBoundingClientRect ? elNode.getBoundingClientRect() : { width: 224, height: 180 };
    const w = rect.width || 224;
    const h = rect.height || 180;
    const vw = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 800;
    const left = Math.max(8, Math.min(rawLeft, vw - w - 8));
    const top = Math.max(8, Math.min(rawTop, vh - h - 8));
    elNode.style.left = `${Math.round(left)}px`;
    elNode.style.top = `${Math.round(top)}px`;
  }

  function renderFileOpenWithSubmenu(apps, target, triggerEl) {
    if (!document.body) return;
    if (!fcm.submenuEl || !fcm.submenuEl.isConnected) {
      fcm.submenuEl = document.createElement('div');
      fcm.submenuEl.id = FILE_SUBMENU_ID;
      fcm.submenuEl.setAttribute('role', 'menu');
      fcm.submenuEl.setAttribute('translate', 'no');
      fcm.submenuEl.setAttribute(FILE_MENU_OWNED_ATTR, 'true');
      fcm.submenuEl.addEventListener?.('mouseenter', clearFileSubmenuTimer);
      fcm.submenuEl.addEventListener?.('mouseleave', () => {
        clearFileSubmenuTimer();
        fcm.subCloseTimer = setTimeout(closeFileSubmenu, 160);
      });
      document.body.appendChild(fcm.submenuEl);
    }

    const sub = fcm.submenuEl;
    sub.innerHTML = '';

    if (apps === null) {
      const loading = document.createElement('div');
      loading.className = 'ag-fm-empty';
      loading.textContent = t('fileMenu.detectingApps');
      sub.appendChild(loading);
    } else if (!Array.isArray(apps) || apps.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ag-fm-empty';
      empty.textContent = t('fileMenu.noApps');
      sub.appendChild(empty);
    } else {
      const editors = apps.filter((a) => a.kind === 'editor');
      const system = apps.filter((a) => a.kind === 'system');
      const terminals = apps.filter((a) => a.kind === 'terminal');
      const groups = [editors, system, terminals].filter((g) => g.length > 0);

      groups.forEach((group, groupIdx) => {
        if (groupIdx > 0) {
          const sep = document.createElement('div');
          sep.className = 'ag-fm-sep';
          sub.appendChild(sep);
        }
        for (const app of group) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'ag-fm-item';
          btn.setAttribute('role', 'menuitem');
          btn.setAttribute('data-app-id', app.id);
          if (app.kind === 'terminal') {
            btn.title = t('fileMenu.openInTerminalTip');
          }
          const left = document.createElement('span');
          left.className = 'ag-fm-left';
          const ico = document.createElement('span');
          ico.className = 'ag-fm-icon';
          ico.innerHTML = getFileMenuIconSvg(app.icon);
          const lbl = document.createElement('span');
          lbl.className = 'ag-fm-label';
          lbl.textContent = formatFileAppLabel(app);
          left.appendChild(ico);
          left.appendChild(lbl);
          btn.appendChild(left);

          if (target?.line && app.supportsLineJump) {
            const loc = document.createElement('span');
            loc.className = 'ag-fm-subhint';
            loc.textContent = `:${target.line}`;
            btn.appendChild(loc);
          }

          btn.addEventListener?.('click', (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            void runFileMenuOpenWith(target, app.id);
          });
          sub.appendChild(btn);
        }
      });
    }

    sub.hidden = false;
    const menuRect = fcm.menuEl?.getBoundingClientRect ? fcm.menuEl.getBoundingClientRect() : { left: 100, right: 320, top: 100 };
    const trigRect = triggerEl?.getBoundingClientRect ? triggerEl.getBoundingClientRect() : menuRect;
    const subRect = sub.getBoundingClientRect ? sub.getBoundingClientRect() : { width: 204, height: 220 };
    const vw = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1280;
    const subW = subRect.width || 204;
    const openLeft = (menuRect.right + 4 + subW > vw - 8) && (menuRect.left - 4 - subW >= 8);
    const desiredLeft = openLeft ? (menuRect.left - subW - 4) : (menuRect.right + 4);
    positionMenuWithinViewport(sub, desiredLeft, trigRect.top - 4);
  }

  function openFileSubmenuForTrigger(target, triggerEl) {
    clearFileSubmenuTimer();
    if (triggerEl) triggerEl.setAttribute('data-active', 'true');
    if (Array.isArray(fcm.appsCache)) {
      renderFileOpenWithSubmenu(fcm.appsCache, target, triggerEl);
      return;
    }
    renderFileOpenWithSubmenu(null, target, triggerEl);
    void loadOpenWithApps().then((apps) => {
      if (fcm.activeTarget === target && fcm.menuEl && !fcm.menuEl.hidden) {
        renderFileOpenWithSubmenu(apps, target, triggerEl);
      }
    });
  }

  function createMenuRow({ action, icon, label, hasChevron = false, onClick }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ag-fm-item';
    btn.setAttribute('role', 'menuitem');
    btn.setAttribute('data-action', action);

    const left = document.createElement('span');
    left.className = 'ag-fm-left';
    const ico = document.createElement('span');
    ico.className = 'ag-fm-icon';
    ico.innerHTML = getFileMenuIconSvg(icon);
    const lbl = document.createElement('span');
    lbl.className = 'ag-fm-label';
    lbl.textContent = label;
    left.appendChild(ico);
    left.appendChild(lbl);
    btn.appendChild(left);

    if (hasChevron) {
      const chev = document.createElement('span');
      chev.className = 'ag-fm-chev';
      chev.innerHTML = getFileMenuIconSvg('chevron');
      btn.appendChild(chev);
    }
    if (typeof onClick === 'function') {
      btn.addEventListener?.('click', (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        onClick(ev);
      });
    }
    return btn;
  }

  function showFileContextMenu(target, clientX, clientY) {
    if (typeof document === 'undefined' || !document.body || !target) return;
    if (typeof closeCodeRunMenu === 'function') closeCodeRunMenu();
    closeFileContextMenu();
    ensureFileContextMenuStyles();
    fcm.activeTarget = target;

    // Pre-warm installed apps list in the background while user reads the menu
    void loadOpenWithApps();

    if (!fcm.menuEl || !fcm.menuEl.isConnected) {
      fcm.menuEl = document.createElement('div');
      fcm.menuEl.id = FILE_MENU_ID;
      fcm.menuEl.setAttribute('role', 'menu');
      fcm.menuEl.setAttribute('translate', 'no');
      fcm.menuEl.setAttribute(FILE_MENU_OWNED_ATTR, 'true');
      document.body.appendChild(fcm.menuEl);
    }

    const menu = fcm.menuEl;
    menu.innerHTML = '';

    // Header showing filename + optional line/col badge
    const head = document.createElement('div');
    head.className = 'ag-fm-head';
    head.title = target.cleanPath || target.rawUri;
    const nameSpan = document.createElement('span');
    nameSpan.className = 'ag-fm-name';
    nameSpan.textContent = target.displayName;
    head.appendChild(nameSpan);
    if (target.line) {
      const locSpan = document.createElement('span');
      locSpan.className = 'ag-fm-loc';
      locSpan.textContent = target.column ? `L${target.line}:${target.column}` : `L${target.line}`;
      head.appendChild(locSpan);
    }
    menu.appendChild(head);

    const revealBtn = createMenuRow({
      action: 'reveal',
      icon: 'finder',
      label: t('fileMenu.revealInFinder'),
      onClick: () => { void runFileMenuReveal(target); }
    });
    revealBtn.addEventListener?.('mouseenter', () => closeFileSubmenu());
    menu.appendChild(revealBtn);

    const openWithBtn = createMenuRow({
      action: 'open-with-trigger',
      icon: 'open',
      label: t('fileMenu.openWith'),
      hasChevron: true,
      onClick: () => openFileSubmenuForTrigger(target, openWithBtn)
    });
    openWithBtn.addEventListener?.('mouseenter', () => openFileSubmenuForTrigger(target, openWithBtn));
    openWithBtn.addEventListener?.('mouseleave', () => {
      clearFileSubmenuTimer();
      fcm.subCloseTimer = setTimeout(closeFileSubmenu, 160);
    });
    menu.appendChild(openWithBtn);

    const sep = document.createElement('div');
    sep.className = 'ag-fm-sep';
    menu.appendChild(sep);

    const copyPathBtn = createMenuRow({
      action: 'copy-path',
      icon: 'path',
      label: t('fileMenu.copyPath'),
      onClick: () => { void runFileMenuCopyPath(target); }
    });
    copyPathBtn.addEventListener?.('mouseenter', () => closeFileSubmenu());
    menu.appendChild(copyPathBtn);

    const copyFileBtn = createMenuRow({
      action: 'copy-file',
      icon: 'copy',
      label: t('fileMenu.copyFile'),
      onClick: () => { void runFileMenuCopyFile(target); }
    });
    copyFileBtn.addEventListener?.('mouseenter', () => closeFileSubmenu());
    menu.appendChild(copyFileBtn);

    menu.hidden = false;
    positionMenuWithinViewport(menu, Number(clientX) || 120, Number(clientY) || 120);
  }

  function onFileContextMenuTrigger(e) {
    if (state.disposed) return;
    const hit = extractLocalFileTargetFromEvent(e?.target);
    if (!hit) {
      if (fcm.menuEl && !fcm.menuEl.hidden) closeFileContextMenu();
      return;
    }
    e.preventDefault?.();
    e.stopPropagation?.();
    showFileContextMenu(hit, e.clientX, e.clientY);
  }

  function onFileContextMenuDocEvent(e) {
    if (!fcm.menuEl || fcm.menuEl.hidden) return;
    if (e?.type === 'keydown') {
      if (e.key === 'Escape') {
        e.preventDefault?.();
        closeFileContextMenu();
      }
      return;
    }
    if (e?.type === 'scroll' || e?.type === 'resize' || e?.type === 'blur') {
      closeFileContextMenu();
      return;
    }
    const target = e?.target;
    if (fcm.menuEl.contains?.(target) || fcm.submenuEl?.contains?.(target)) {
      return;
    }
    closeFileContextMenu();
  }

  function initFileContextMenu() {
    if (state.disposed || typeof document === 'undefined' || fcm.bound) return;
    fcm.bound = true;
    document.addEventListener?.('contextmenu', onFileContextMenuTrigger, true);
    document.addEventListener?.('mousedown', onFileContextMenuDocEvent, true);
    document.addEventListener?.('keydown', onFileContextMenuDocEvent, true);
    window.addEventListener?.('scroll', onFileContextMenuDocEvent, true);
    window.addEventListener?.('resize', onFileContextMenuDocEvent);
    window.addEventListener?.('blur', onFileContextMenuDocEvent);
  }

  function disposeFileContextMenu() {
    if (fcm.bound) {
      fcm.bound = false;
      try {
        document.removeEventListener?.('contextmenu', onFileContextMenuTrigger, true);
        document.removeEventListener?.('mousedown', onFileContextMenuDocEvent, true);
        document.removeEventListener?.('keydown', onFileContextMenuDocEvent, true);
        window.removeEventListener?.('scroll', onFileContextMenuDocEvent, true);
        window.removeEventListener?.('resize', onFileContextMenuDocEvent);
        window.removeEventListener?.('blur', onFileContextMenuDocEvent);
      } catch {}
    }
    clearFileSubmenuTimer();
    if (fcm.toastTimer) {
      clearTimeout(fcm.toastTimer);
      fcm.toastTimer = null;
    }
    closeFileContextMenu();
    fcm.appsCache = null;
    fcm.appsPromise = null;
    try { fcm.menuEl?.remove?.(); } catch {}
    try { fcm.submenuEl?.remove?.(); } catch {}
    try { fcm.toastEl?.remove?.(); } catch {}
    try { document.getElementById?.(FILE_MENU_STYLE_ID)?.remove?.(); } catch {}
    fcm.menuEl = null;
    fcm.submenuEl = null;
    fcm.toastEl = null;
  }

  // =========================================================================
  // 原生模型下拉列表显示 / 隐藏管理模块
  // - 纯本地 Electron DOM 增强，不触碰提示词、外发请求或官方原版包
  // - 在 [data-testid="model-selector-panel"] 标题栏注入齿轮按钮进入编辑态，
  //   隐藏后的模型同步从下拉列表与 modelNext / modelPrev 快捷键循环中过滤，
  //   当前使用中的模型自动显示 Active 锁定不可隐藏，直达模型预设仍保留可用。
  // =========================================================================
  const MODEL_VIS_STYLE_ID = 'ag-model-visibility-style';
  const MODEL_VIS_LOCAL_STORAGE_KEY = 'ag_hidden_models_v1';
  const MODEL_VIS_MAX_HIDDEN = 200;
  const MODEL_VIS_GEAR_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="3"></circle>' +
    '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>' +
    '</svg>';

  let hiddenModelsList = [];
  let hiddenModelsSet = new Set();
  let modelVisibilityEditMode = false;
  let modelVisibilityObserver = null;
  let isSyncingModelVisibility = false;
  let modelVisibilityRowMeta = new WeakMap();
  const boundModelVisibilityPanels = new WeakSet();

  function sanitizeHiddenModelsList(raw) {
    const src = raw instanceof Set ? Array.from(raw) : (Array.isArray(raw) ? raw : []);
    const out = [];
    const seen = new Set();
    for (const item of src) {
      if (typeof item !== 'string') continue;
      const key = normalizeModelVisibilityKey(item);
      if (!key || key.length > 160 || seen.has(key)) continue;
      seen.add(key);
      out.push(key);
      if (out.length >= MODEL_VIS_MAX_HIDDEN) break;
    }
    return out;
  }

  function applyHiddenModelsState(nextList) {
    const clean = sanitizeHiddenModelsList(nextList);
    const changed = clean.length !== hiddenModelsList.length || clean.some((k, i) => k !== hiddenModelsList[i]);
    hiddenModelsList = clean;
    hiddenModelsSet = new Set(clean);
    return changed;
  }

  function getHiddenModelsList() {
    return [...hiddenModelsList];
  }

  function getHiddenModelsSet() {
    return hiddenModelsSet;
  }

  function hydrateHiddenModelsPrefs(uiPrefs) {
    if (!uiPrefs || typeof uiPrefs !== 'object' || !Array.isArray(uiPrefs.hiddenModels)) return false;
    const changed = applyHiddenModelsState(uiPrefs.hiddenModels);
    try {
      localStorage?.setItem(MODEL_VIS_LOCAL_STORAGE_KEY, JSON.stringify(hiddenModelsList));
    } catch {}
    if (changed) syncModelVisibilityPanels();
    return changed;
  }

  function persistHiddenModels(nextList) {
    applyHiddenModelsState(nextList);
    userActionSeq++;
    const snapshot = [...hiddenModelsList];
    try {
      localStorage?.setItem(MODEL_VIS_LOCAL_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {}
    try {
      if (typeof window !== 'undefined' && window.__AGContextMeterSettings && typeof window.__AGContextMeterSettings === 'object') {
        window.__AGContextMeterSettings.uiPreferences = {
          ...(window.__AGContextMeterSettings.uiPreferences || {}),
          hiddenModels: snapshot
        };
      }
    } catch {}
    if (typeof saveSettingsPayloadBridge === 'function') {
      void saveSettingsPayloadBridge({ uiPreferences: { hiddenModels: snapshot } });
    }
    syncModelVisibilityPanels();
    return snapshot;
  }

  function setHiddenModelsList(nextList) {
    return persistHiddenModels(nextList);
  }

  function toggleHiddenModel(rawKey, extraMatchKeys = null) {
    const key = normalizeModelVisibilityKey(rawKey);
    if (!key) return getHiddenModelsList();
    const keysToCheck = new Set([key]);
    if (Array.isArray(extraMatchKeys)) {
      for (const k of extraMatchKeys) {
        const nk = normalizeModelVisibilityKey(k);
        if (nk) keysToCheck.add(nk);
      }
    }
    const currentlyHidden = Array.from(keysToCheck).some(k => hiddenModelsSet.has(k));
    const next = currentlyHidden
      ? hiddenModelsList.filter(k => !keysToCheck.has(k))
      : [...hiddenModelsList, key];
    return persistHiddenModels(next);
  }

  function showAllHiddenModels() {
    if (!hiddenModelsList.length) return [];
    return persistHiddenModels([]);
  }

  // 启动时优先从宿主持久化快照恢复，无快照时回退 localStorage
  (() => {
    const bootUi = (typeof window !== 'undefined' && window.__AGContextMeterSettings?.uiPreferences) || null;
    if (Array.isArray(bootUi?.hiddenModels)) {
      applyHiddenModelsState(bootUi.hiddenModels);
      return;
    }
    try {
      const saved = localStorage?.getItem(MODEL_VIS_LOCAL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) applyHiddenModelsState(parsed);
      }
    } catch {}
  })();

  function ensureModelVisibilityStyles() {
    try {
      if (typeof document === 'undefined' || !document.head) return;
      if (document.getElementById(MODEL_VIS_STYLE_ID)) return;
      const styleEl = document.createElement('style');
      styleEl.id = MODEL_VIS_STYLE_ID;
      styleEl.textContent =
        '[data-testid="model-selector-header"][data-hakimi-vis-header="true"]{' +
        'display:flex!important;align-items:center!important;gap:6px!important;' +
        '}' +
        '[data-hakimi-vis-el="badge"]{' +
        'display:inline-flex;align-items:center;padding:1px 6px;border-radius:5px;' +
        'font-size:11px;line-height:1.3;font-weight:500;letter-spacing:0;' +
        'background:color-mix(in srgb,currentColor 12%,transparent);' +
        'color:var(--muted-foreground,inherit);white-space:nowrap;user-select:none;' +
        '}' +
        '[data-hakimi-vis-el="badge"][hidden]{display:none!important}' +
        '[data-hakimi-vis-el="actions"]{' +
        'margin-left:auto;display:inline-flex;align-items:center;gap:6px;flex-shrink:0;' +
        '}' +
        '[data-hakimi-vis-el="hidden-count"],[data-hakimi-vis-el="show-all"]{' +
        'border:0;margin:0;padding:1px 5px;border-radius:5px;background:transparent;' +
        'color:var(--muted-foreground,inherit);font:inherit;font-size:11.5px;font-weight:500;' +
        'line-height:1.3;cursor:pointer;white-space:nowrap;opacity:0.78;' +
        'transition:opacity .14s ease,background-color .14s ease,color .14s ease;' +
        '}' +
        '[data-hakimi-vis-el="hidden-count"]:hover,[data-hakimi-vis-el="show-all"]:hover{' +
        'opacity:1;color:var(--foreground,inherit);background:var(--secondary,rgba(128,128,128,0.16));' +
        '}' +
        '[data-hakimi-vis-el="hidden-count"][hidden],[data-hakimi-vis-el="show-all"][hidden]{display:none!important}' +
        '[data-hakimi-vis-el="gear"]{' +
        'display:inline-flex;align-items:center;justify-content:center;' +
        'width:22px;height:22px;padding:0;margin:0;border:0;border-radius:6px;' +
        'background:transparent;color:var(--muted-foreground,inherit);cursor:pointer;flex-shrink:0;' +
        'opacity:0.72;transition:opacity .14s ease,background-color .14s ease,color .14s ease;' +
        '}' +
        '[data-hakimi-vis-el="gear"]:hover{' +
        'opacity:1;color:var(--foreground,inherit);background:var(--secondary,rgba(128,128,128,0.16));' +
        '}' +
        '[data-hakimi-vis-el="gear"][data-active="true"]{' +
        'opacity:1;color:var(--foreground,inherit);background:var(--secondary,rgba(128,128,128,0.22));' +
        '}' +
        '[data-hakimi-model-hidden="true"],[data-hakimi-group-hidden="true"],[data-hakimi-sep-hidden="true"]{' +
        'display:none!important;' +
        '}' +
        '[data-testid="model-selector-panel"][data-hakimi-edit-mode="true"] [data-hakimi-model-row="true"]{' +
        'cursor:pointer!important;' +
        '}' +
        '[data-testid="model-selector-panel"][data-hakimi-edit-mode="true"] [data-hakimi-model-row="true"]:hover{' +
        'background:color-mix(in srgb,var(--secondary,rgba(128,128,128,0.16)) 75%,transparent);' +
        '}' +
        '[data-testid="model-selector-panel"][data-hakimi-edit-mode="true"] [data-hakimi-model-row="true"][data-hakimi-model-active="true"]{' +
        'cursor:default!important;' +
        '}' +
        '[data-testid="model-selector-panel"][data-hakimi-edit-mode="true"] [data-hakimi-model-row="true"][data-hakimi-model-active="true"]:hover{' +
        'background:transparent;' +
        '}' +
        '[data-testid="model-selector-panel"][data-hakimi-edit-mode="true"] [data-hakimi-model-row="true"] > [data-hakimi-native-trailing="true"]{' +
        'display:none!important;' +
        '}' +
        '[data-testid="model-selector-panel"][data-hakimi-edit-mode="true"] [data-hakimi-custom-wrap="true"] > button:not([data-hakimi-model-row="true"]){' +
        'display:none!important;' +
        '}' +
        '[data-testid="model-selector-panel"][data-hakimi-edit-mode="true"] [data-hakimi-model-row="true"][data-hakimi-row-dimmed="true"] > :not([data-hakimi-model-ctrl="true"]){' +
        'opacity:0.4!important;transition:opacity .15s ease;' +
        '}' +
        '[data-hakimi-model-ctrl="true"]{' +
        'margin-left:auto;display:inline-flex;align-items:center;justify-content:flex-end;' +
        'flex-shrink:0;padding-left:8px;' +
        '}' +
        '.ag-mv-active-tag{' +
        'font-size:11.5px;line-height:1.2;font-weight:500;' +
        'color:var(--muted-foreground,#8a8a94);user-select:none;padding:0 2px;' +
        '}' +
        '.ag-mv-switch{' +
        'position:relative;display:inline-flex;align-items:center;box-sizing:border-box;' +
        'width:28px;height:16px;padding:2px;margin:0;border:0;border-radius:999px;cursor:pointer;' +
        'background:color-mix(in srgb,var(--foreground,#a1a1aa) 14%,transparent);' +
        'box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--foreground,#a1a1aa) 20%,transparent);' +
        'transition:background-color .16s ease,box-shadow .16s ease;' +
        '}' +
        '.ag-mv-switch[data-checked="true"]{' +
        'background:color-mix(in srgb,var(--foreground,#e4e4e7) 34%,transparent);' +
        'box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--foreground,#e4e4e7) 28%,transparent);' +
        '}' +
        '.ag-mv-switch-thumb{' +
        'display:block;width:12px;height:12px;border-radius:999px;' +
        'background:color-mix(in srgb,var(--foreground,#a1a1aa) 48%,transparent);' +
        'transform:translateX(0);transition:transform .16s cubic-bezier(0.22,1,0.36,1),background-color .16s ease;' +
        '}' +
        '.ag-mv-switch[data-checked="true"] .ag-mv-switch-thumb{' +
        'background:#ffffff;box-shadow:0 1px 2px rgba(0,0,0,0.32);transform:translateX(12px);' +
        '}';
      document.head.appendChild(styleEl);
    } catch {}
  }

  function isBestOfNSelectorPanel(panel, header) {
    if (!panel) return false;
    if (panel.querySelector?.('[role="menuitemcheckbox"]')) return true;
    const hdrText = String(header?.firstChild?.nodeType === 3 ? header.firstChild.nodeValue : (header?.textContent || '')).trim();
    return /best[\s-]*of[\s-]*n/i.test(hdrText);
  }

  function isNativeTrailingChild(ch, idx) {
    if (!ch || ch.nodeType !== 1) return false;
    if (ch.getAttribute?.('data-hakimi-model-ctrl') === 'true') return false;
    if (ch.hasAttribute?.('data-icon')) return false;
    if (ch.querySelector?.('[data-testid="model-selector-effort-group"], [data-testid="model-selector-orchestrator-model"]')) {
      return false;
    }
    if (ch.querySelector?.('[data-testid="menu-item-check"]')) return true;
    const cls = typeof ch.className === 'string' ? ch.className : '';
    if (cls.includes('ml-auto') && cls.includes('shrink-0')) return true;
    if (idx > 0 && cls.includes('shrink-0') && cls.includes('pl-1')) {
      const txt = String(ch.textContent || '').trim();
      if (!txt || txt === 'chevron_right' || txt === 'check') return true;
    }
    return false;
  }

  function inspectRowFiberSelected(row) {
    if (!row || typeof row !== 'object') return null;
    try {
      const fiberKey = Object.keys(row).find(
        k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')
      );
      if (!fiberKey) return null;
      let fiber = row[fiberKey];
      for (let depth = 0; fiber && depth < 6; depth++, fiber = fiber.return) {
        if (typeof fiber.memoizedProps?.selected === 'boolean') {
          return fiber.memoizedProps.selected;
        }
      }
    } catch {}
    return null;
  }

  function collectPanelModelRows(panel, switcherState) {
    if (!panel || typeof panel.querySelectorAll !== 'function') return [];
    const selector =
      '[data-testid="model-selector-effort-group"], ' +
      '[data-testid="model-selector-orchestrator"], ' +
      '[data-testid="model-selector-item"], ' +
      '[data-testid="model-selector-custom-item"]';
    const matches = panel.querySelectorAll(selector);
    const liveModels = Array.isArray(switcherState?.models) ? switcherState.models : [];
    const activeModel = (switcherState?.supported && switcherState.modelIndex >= 0)
      ? liveModels[switcherState.modelIndex] || null
      : null;
    const activeKeys = activeModel ? getModelGroupVisibilityKeys(activeModel) : null;
    const fallbackSelected = !activeKeys && typeof extractHostSelectedModel === 'function'
      ? extractHostSelectedModel()
      : null;
    const fallbackSelectedKey = fallbackSelected
      ? normalizeModelVisibilityKey(fallbackSelected.productLabel || fallbackSelected.rawText || '')
      : '';

    const seenRows = new Set();
    const entries = [];

    for (const node of matches) {
      if (!node) continue;
      const testId = node.getAttribute?.('data-testid') || '';
      const row = testId === 'model-selector-effort-group'
        ? (node.closest?.('[role="menuitem"], .agy-overlay-item, button') || node.parentElement)
        : node;
      if (!row || seenRows.has(row)) continue;
      if (row.closest?.('[data-testid="model-selector-plan-locked-group"]')) continue;
      if (row.getAttribute?.('role') === 'menuitemcheckbox') continue;
      seenRows.add(row);

      let canonicalKey = '';
      let displayLabel = '';
      if (testId === 'model-selector-orchestrator') {
        canonicalKey = 'orchestrator';
        displayLabel = 'Orchestrator';
      } else if (testId === 'model-selector-effort-group') {
        displayLabel = String(node.getAttribute?.('data-model-base') || node.textContent || '').trim();
        canonicalKey = normalizeModelVisibilityKey(displayLabel);
      } else {
        displayLabel = String(row.getAttribute?.('data-model-label') || '').trim();
        canonicalKey = normalizeModelVisibilityKey(displayLabel);
        if (canonicalKey === 'orchestrator') displayLabel = 'Orchestrator';
      }
      if (!canonicalKey) continue;

      const matchKeySet = new Set([canonicalKey]);
      const matchedModel = liveModels.find(m => getModelGroupVisibilityKeys(m).has(canonicalKey)) || null;
      if (matchedModel) {
        for (const k of getModelGroupVisibilityKeys(matchedModel)) matchKeySet.add(k);
      }
      const matchKeys = Array.from(matchKeySet);

      let isActive = false;
      if (activeKeys && activeKeys.size > 0) {
        isActive = matchKeys.some(k => activeKeys.has(k));
      } else {
        const fiberSelected = inspectRowFiberSelected(row);
        if (typeof fiberSelected === 'boolean') {
          isActive = fiberSelected;
        } else if (
          row.querySelector?.('[data-testid="menu-item-check"]') ||
          row.getAttribute?.('aria-checked') === 'true' ||
          row.getAttribute?.('data-selected') === 'true'
        ) {
          isActive = true;
        } else {
          const children = Array.from(row.children || []);
          const hasCheckSpan = children.some(ch => {
            const cls = typeof ch.className === 'string' ? ch.className : '';
            if (!cls.includes('ml-auto') || !cls.includes('shrink-0')) return false;
            const txt = String(ch.textContent || '').trim();
            return txt === 'check' || Boolean(ch.querySelector?.('svg'));
          });
          if (hasCheckSpan) {
            isActive = true;
          } else if (fallbackSelectedKey && matchKeys.includes(fallbackSelectedKey)) {
            isActive = true;
          }
        }
      }

      const isCustom = testId === 'model-selector-custom-item';
      const parentCls = typeof row.parentElement?.className === 'string' ? row.parentElement.className : '';
      const customWrap = isCustom && row.parentElement && parentCls.includes('relative') ? row.parentElement : null;
      const hideTarget = customWrap || row;
      const isHiddenPref = matchKeys.some(k => hiddenModelsSet.has(k));

      entries.push({
        row,
        hideTarget,
        customWrap,
        canonicalKey,
        displayLabel: displayLabel || canonicalKey,
        matchKeys,
        isActive,
        isHiddenPref
      });
    }

    return entries;
  }

  function ensureHeaderControls(header) {
    if (!header) return null;
    header.setAttribute('data-hakimi-vis-header', 'true');

    let badge = header.querySelector?.('[data-hakimi-vis-el="badge"]') || null;
    if (!badge) {
      badge = document.createElement('span');
      badge.setAttribute('data-hakimi-vis-el', 'badge');
      badge.setAttribute('translate', 'no');
      badge.hidden = true;
      header.appendChild(badge);
    }

    let actions = header.querySelector?.('[data-hakimi-vis-el="actions"]') || null;
    if (!actions) {
      actions = document.createElement('span');
      actions.setAttribute('data-hakimi-vis-el', 'actions');
      actions.setAttribute('translate', 'no');
      header.appendChild(actions);
    }

    const stopPointerDown = (e) => {
      e?.stopPropagation?.();
    };
    const stopMouseDown = (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
    };
    const stopPress = (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
    };

    let hiddenCountBtn = actions.querySelector?.('[data-hakimi-vis-el="hidden-count"]') || null;
    if (!hiddenCountBtn) {
      hiddenCountBtn = document.createElement('button');
      hiddenCountBtn.type = 'button';
      hiddenCountBtn.setAttribute('data-hakimi-vis-el', 'hidden-count');
      hiddenCountBtn.setAttribute('translate', 'no');
      hiddenCountBtn.hidden = true;
      hiddenCountBtn.addEventListener('pointerdown', stopPointerDown);
      hiddenCountBtn.addEventListener('mousedown', stopMouseDown);
      hiddenCountBtn.addEventListener('click', (e) => {
        stopPress(e);
        setModelVisibilityEditMode(true);
      });
      actions.appendChild(hiddenCountBtn);
    }

    let showAllBtn = actions.querySelector?.('[data-hakimi-vis-el="show-all"]') || null;
    if (!showAllBtn) {
      showAllBtn = document.createElement('button');
      showAllBtn.type = 'button';
      showAllBtn.setAttribute('data-hakimi-vis-el', 'show-all');
      showAllBtn.setAttribute('translate', 'no');
      showAllBtn.hidden = true;
      showAllBtn.addEventListener('pointerdown', stopPointerDown);
      showAllBtn.addEventListener('mousedown', stopMouseDown);
      showAllBtn.addEventListener('click', (e) => {
        stopPress(e);
        showAllHiddenModels();
      });
      actions.appendChild(showAllBtn);
    }

    let gearBtn = actions.querySelector?.('[data-hakimi-vis-el="gear"]') || null;
    if (!gearBtn) {
      gearBtn = document.createElement('button');
      gearBtn.type = 'button';
      gearBtn.setAttribute('data-hakimi-vis-el', 'gear');
      gearBtn.setAttribute('translate', 'no');
      gearBtn.innerHTML = MODEL_VIS_GEAR_SVG;
      gearBtn.addEventListener('pointerdown', stopPointerDown);
      gearBtn.addEventListener('mousedown', stopMouseDown);
      gearBtn.addEventListener('click', (e) => {
        stopPress(e);
        const nextEdit = !modelVisibilityEditMode;
        setModelVisibilityEditMode(nextEdit);
        if (nextEdit) {
          try { gearBtn.focus?.({ preventScroll: true }); } catch {}
        }
      });
      actions.appendChild(gearBtn);
    }

    return { badge, actions, hiddenCountBtn, showAllBtn, gearBtn };
  }

  function removeRowEditControl(row) {
    const ctrl = row?.querySelector?.('[data-hakimi-model-ctrl="true"]');
    if (ctrl) ctrl.remove();
  }

  function syncRowEditControl(entry) {
    const { row, displayLabel, isActive, isHiddenPref } = entry;
    let ctrl = row.querySelector?.('[data-hakimi-model-ctrl="true"]') || null;
    if (!ctrl) {
      ctrl = document.createElement('span');
      ctrl.setAttribute('data-hakimi-model-ctrl', 'true');
      ctrl.setAttribute('translate', 'no');
      row.appendChild(ctrl);
    }
    if (isActive) {
      let tag = ctrl.querySelector?.('[data-hakimi-vis-active="true"]') || null;
      if (!tag) {
        ctrl.replaceChildren();
        tag = document.createElement('span');
        tag.className = 'ag-mv-active-tag';
        tag.setAttribute('data-hakimi-vis-active', 'true');
        tag.setAttribute('translate', 'no');
        ctrl.appendChild(tag);
      }
      const activeText = t('modelVis.active');
      if (tag.textContent !== activeText) tag.textContent = activeText;
      return;
    }

    const visible = !isHiddenPref;
    let sw = ctrl.querySelector?.('[data-hakimi-vis-toggle="true"]') || null;
    if (!sw) {
      ctrl.replaceChildren();
      sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'ag-mv-switch';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('data-hakimi-vis-toggle', 'true');
      sw.setAttribute('translate', 'no');
      const thumb = document.createElement('span');
      thumb.className = 'ag-mv-switch-thumb';
      sw.appendChild(thumb);
      ctrl.appendChild(sw);
    }
    sw.setAttribute('aria-checked', String(visible));
    sw.setAttribute('data-checked', String(visible));
    sw.setAttribute('aria-label', t('modelVis.toggleAria', { model: displayLabel }));
  }

  function toggleRowEntryVisibility(row) {
    const meta = modelVisibilityRowMeta.get(row);
    if (!meta || meta.isActive) return false;
    toggleHiddenModel(meta.canonicalKey, meta.matchKeys);
    return true;
  }

  function bindPanelEditListeners(panel) {
    if (!panel || boundModelVisibilityPanels.has(panel) || typeof panel.addEventListener !== 'function') return;
    boundModelVisibilityPanels.add(panel);

    const isEdit = () => panel.getAttribute?.('data-hakimi-edit-mode') === 'true';

    const suppressHover = (e) => {
      if (!isEdit()) return;
      if (e.target?.closest?.('[data-hakimi-model-row="true"]')) {
        e.stopPropagation?.();
      }
    };
    const suppressPointerOnly = (e) => {
      if (!isEdit()) return;
      if (e.target?.closest?.('[data-hakimi-model-row="true"]')) {
        e.stopPropagation?.();
      }
    };
    const suppressMouseDown = (e) => {
      if (!isEdit()) return;
      if (e.target?.closest?.('[data-hakimi-model-row="true"]')) {
        e.preventDefault?.();
        e.stopPropagation?.();
      }
    };
    const handleEditClick = (e) => {
      if (!isEdit()) return;
      const row = e.target?.closest?.('[data-hakimi-model-row="true"]');
      if (!row) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      toggleRowEntryVisibility(row);
    };
    const handleEditKeydown = (e) => {
      if (!isEdit()) return;
      if (e.key === 'Escape' || e.code === 'Escape') {
        e.preventDefault?.();
        e.stopPropagation?.();
        setModelVisibilityEditMode(false);
        return;
      }
      if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
        const row = e.target?.closest?.('[data-hakimi-model-row="true"]');
        if (row) {
          e.preventDefault?.();
          e.stopPropagation?.();
          toggleRowEntryVisibility(row);
        }
      }
    };

    panel.addEventListener('pointerenter', suppressHover, true);
    panel.addEventListener('mouseenter', suppressHover, true);
    panel.addEventListener('pointerover', suppressHover, true);
    panel.addEventListener('mouseover', suppressHover, true);
    panel.addEventListener('pointermove', suppressHover, true);
    panel.addEventListener('mousemove', suppressHover, true);
    panel.addEventListener('pointerdown', suppressPointerOnly, true);
    panel.addEventListener('mousedown', suppressMouseDown, true);
    panel.addEventListener('mouseup', suppressPointerOnly, true);
    panel.addEventListener('click', handleEditClick, true);
    panel.addEventListener('keydown', handleEditKeydown, true);
  }

  function syncGroupAndSeparatorVisibility(panel, entries, editMode) {
    // 清理旧的分组/分隔线隐藏标记
    if (typeof panel.querySelectorAll === 'function') {
      for (const el of panel.querySelectorAll('[data-hakimi-group-hidden="true"]')) {
        el.removeAttribute('data-hakimi-group-hidden');
      }
      for (const el of panel.querySelectorAll('[data-hakimi-sep-hidden="true"]')) {
        el.removeAttribute('data-hakimi-sep-hidden');
      }
    }
    if (editMode) return;

    const groupContainers = new Map();
    for (const entry of entries) {
      const container = entry.hideTarget?.parentElement;
      if (!container || container === panel) continue;
      if (container.querySelector?.('[data-testid="model-selector-header"]')) continue;
      let stats = groupContainers.get(container);
      if (!stats) {
        stats = { total: 0, hidden: 0 };
        groupContainers.set(container, stats);
      }
      stats.total++;
      if (entry.isHiddenPref && !entry.isActive) stats.hidden++;
    }

    for (const [container, stats] of groupContainers.entries()) {
      if (stats.total > 0 && stats.hidden === stats.total) {
        const hasUnmanagedChild = Array.from(container.children || []).some(
          ch => ch && ch.getAttribute?.('data-hakimi-model-hidden') !== 'true' && !ch.hidden
        );
        if (!hasUnmanagedChild) {
          container.setAttribute('data-hakimi-group-hidden', 'true');
        }
      }
    }

    // 清理被隐藏分组相邻的孤立分隔线与连续重复分隔线
    const scrollBox = panel.querySelector?.('[data-testid="model-selector-header"]')?.parentElement;
    if (!scrollBox) return;
    const kids = Array.from(scrollBox.children || []);
    const isVisibleNode = (node) => {
      if (!node || node.hidden) return false;
      if (node.getAttribute?.('data-hakimi-group-hidden') === 'true') return false;
      if (node.getAttribute?.('data-hakimi-model-hidden') === 'true') return false;
      if (node.getAttribute?.('data-hakimi-sep-hidden') === 'true') return false;
      if (node.getAttribute?.('data-testid') === 'model-selector-header') return false;
      return true;
    };
    let seenVisibleContent = false;
    let lastVisibleSep = null;
    for (const node of kids) {
      if (!isVisibleNode(node)) continue;
      if (node.getAttribute?.('role') === 'separator') {
        if (!seenVisibleContent || lastVisibleSep) {
          node.setAttribute('data-hakimi-sep-hidden', 'true');
        } else {
          lastVisibleSep = node;
        }
      } else {
        seenVisibleContent = true;
        lastVisibleSep = null;
      }
    }
    if (lastVisibleSep) {
      lastVisibleSep.setAttribute('data-hakimi-sep-hidden', 'true');
    }
  }

  function syncSingleModelVisibilityPanel(panel) {
    const header = panel?.querySelector?.('[data-testid="model-selector-header"]') || null;
    if (!header || isBestOfNSelectorPanel(panel, header) || panel.querySelector?.('[data-testid="model-selector-loading"]')) {
      return { handled: false, totalRows: 0, hiddenRows: 0 };
    }

    const switcherState = typeof inspectHostModelSwitcherState === 'function'
      ? inspectHostModelSwitcherState()
      : null;
    const entries = collectPanelModelRows(panel, switcherState);
    if (!entries.length) {
      return { handled: false, totalRows: 0, hiddenRows: 0 };
    }

    ensureModelVisibilityStyles();
    bindPanelEditListeners(panel);

    const editMode = Boolean(modelVisibilityEditMode);
    if (editMode) panel.setAttribute('data-hakimi-edit-mode', 'true');
    else panel.removeAttribute('data-hakimi-edit-mode');

    let hiddenInPanel = 0;
    for (const entry of entries) {
      const { row, hideTarget, customWrap, canonicalKey, isActive, isHiddenPref } = entry;
      const effectivelyHidden = isHiddenPref && !isActive;
      if (effectivelyHidden) hiddenInPanel++;

      modelVisibilityRowMeta.set(row, entry);
      row.setAttribute('data-hakimi-model-row', 'true');
      row.setAttribute('data-hakimi-model-key', canonicalKey);
      if (isActive) row.setAttribute('data-hakimi-model-active', 'true');
      else row.removeAttribute('data-hakimi-model-active');

      if (customWrap) customWrap.setAttribute('data-hakimi-custom-wrap', 'true');

      if (editMode) {
        hideTarget.removeAttribute('data-hakimi-model-hidden');
        hideTarget.removeAttribute('aria-hidden');
        if (effectivelyHidden) row.setAttribute('data-hakimi-row-dimmed', 'true');
        else row.removeAttribute('data-hakimi-row-dimmed');

        const children = Array.from(row.children || []);
        children.forEach((ch, idx) => {
          if (isNativeTrailingChild(ch, idx)) {
            ch.setAttribute('data-hakimi-native-trailing', 'true');
          } else {
            ch.removeAttribute?.('data-hakimi-native-trailing');
          }
        });
        syncRowEditControl(entry);
      } else {
        row.removeAttribute('data-hakimi-row-dimmed');
        removeRowEditControl(row);
        for (const ch of Array.from(row.children || [])) {
          ch.removeAttribute?.('data-hakimi-native-trailing');
        }
        if (effectivelyHidden) {
          hideTarget.setAttribute('data-hakimi-model-hidden', 'true');
          hideTarget.setAttribute('aria-hidden', 'true');
        } else {
          hideTarget.removeAttribute('data-hakimi-model-hidden');
          hideTarget.removeAttribute('aria-hidden');
        }
      }
    }

    syncGroupAndSeparatorVisibility(panel, entries, editMode);

    const ctrls = ensureHeaderControls(header);
    if (ctrls) {
      ctrls.badge.textContent = t('modelVis.editBadge');
      ctrls.badge.hidden = !editMode;

      const countText = t('modelVis.hiddenCount', { n: hiddenInPanel });
      if (ctrls.hiddenCountBtn.textContent !== countText) ctrls.hiddenCountBtn.textContent = countText;
      ctrls.hiddenCountBtn.hidden = editMode || hiddenInPanel === 0;

      const showAllText = t('modelVis.showAll');
      if (ctrls.showAllBtn.textContent !== showAllText) ctrls.showAllBtn.textContent = showAllText;
      ctrls.showAllBtn.hidden = !editMode || hiddenInPanel === 0;

      const gearTitle = editMode ? t('modelVis.gearDoneTitle') : t('modelVis.gearTitle');
      ctrls.gearBtn.setAttribute('aria-label', gearTitle);
      ctrls.gearBtn.setAttribute('aria-pressed', String(editMode));
      ctrls.gearBtn.setAttribute('data-active', String(editMode));
      ctrls.gearBtn.title = gearTitle;
    }

    return { handled: true, totalRows: entries.length, hiddenRows: hiddenInPanel };
  }

  function syncModelVisibilityPanels() {
    if (state.disposed || isSyncingModelVisibility || typeof document === 'undefined') {
      return { panelCount: 0, totalRows: 0, hiddenRows: 0 };
    }
    isSyncingModelVisibility = true;
    try {
      const panels = typeof document.querySelectorAll === 'function'
        ? Array.from(document.querySelectorAll('[data-testid="model-selector-panel"]'))
        : [];
      if (!panels.length) {
        modelVisibilityEditMode = false;
        return { panelCount: 0, totalRows: 0, hiddenRows: 0 };
      }
      let panelCount = 0;
      let totalRows = 0;
      let hiddenRows = 0;
      for (const panel of panels) {
        const res = syncSingleModelVisibilityPanel(panel);
        if (res.handled) {
          panelCount++;
          totalRows += res.totalRows;
          hiddenRows += res.hiddenRows;
        }
      }
      if (panelCount === 0) modelVisibilityEditMode = false;
      return { panelCount, totalRows, hiddenRows };
    } finally {
      isSyncingModelVisibility = false;
    }
  }

  function setModelVisibilityEditMode(enabled) {
    const next = Boolean(enabled);
    if (next === modelVisibilityEditMode) return modelVisibilityEditMode;
    modelVisibilityEditMode = next;
    syncModelVisibilityPanels();
    return modelVisibilityEditMode;
  }

  function getModelVisibilityStateSnapshot() {
    const panels = typeof document !== 'undefined' && typeof document.querySelectorAll === 'function'
      ? Array.from(document.querySelectorAll('[data-testid="model-selector-panel"]'))
      : [];
    const panel = panels[0] || null;
    const header = panel?.querySelector?.('[data-testid="model-selector-header"]') || null;
    return {
      hiddenModels: getHiddenModelsList(),
      editMode: modelVisibilityEditMode,
      panelOpen: Boolean(panel),
      badgeVisible: Boolean(header?.querySelector?.('[data-hakimi-vis-el="badge"]') && !header.querySelector('[data-hakimi-vis-el="badge"]').hidden),
      showAllVisible: Boolean(header?.querySelector?.('[data-hakimi-vis-el="show-all"]') && !header.querySelector('[data-hakimi-vis-el="show-all"]').hidden),
      hiddenCountText: header?.querySelector?.('[data-hakimi-vis-el="hidden-count"]')?.hidden === false
        ? (header.querySelector('[data-hakimi-vis-el="hidden-count"]').textContent || '')
        : ''
    };
  }

  function isOwnModelVisibilityNode(node) {
    if (!node || node.nodeType !== 1) return false;
    return Boolean(
      node.hasAttribute?.('data-hakimi-vis-el') ||
      node.getAttribute?.('data-hakimi-model-ctrl') === 'true' ||
      node.id === MODEL_VIS_STYLE_ID
    );
  }

  function containsModelSelectorPanel(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.getAttribute?.('data-testid') === 'model-selector-panel') return true;
    return Boolean(node.querySelector?.('[data-testid="model-selector-panel"]'));
  }

  function initModelVisibility() {
    if (state.disposed) return;
    syncModelVisibilityPanels();
    if (modelVisibilityObserver || typeof MutationObserver !== 'function') return;
    const root = document.body || document.documentElement;
    if (!root) return;
    modelVisibilityObserver = new MutationObserver((mutations) => {
      if (state.disposed || isSyncingModelVisibility) return;
      let shouldSync = false;
      for (const m of mutations) {
        if (m.type !== 'childList') continue;
        const target = m.target;
        if (target?.closest?.('[data-hakimi-vis-el], [data-hakimi-model-ctrl="true"]')) continue;
        if (target?.closest?.('[data-testid="model-selector-panel"]')) {
          const allOwn = [...(m.addedNodes || []), ...(m.removedNodes || [])].every(isOwnModelVisibilityNode);
          if (!allOwn) {
            shouldSync = true;
            break;
          }
          continue;
        }
        for (const n of m.addedNodes || []) {
          if (containsModelSelectorPanel(n)) {
            shouldSync = true;
            break;
          }
        }
        if (shouldSync) break;
        for (const n of m.removedNodes || []) {
          if (containsModelSelectorPanel(n)) {
            shouldSync = true;
            break;
          }
        }
        if (shouldSync) break;
      }
      if (shouldSync) {
        // 同步在微任务内执行（首帧绘制前完成），避免打开下拉菜单时隐藏模型闪烁
        syncModelVisibilityPanels();
      }
    });
    try {
      modelVisibilityObserver.observe(root, { childList: true, subtree: true });
    } catch {}
  }

  function disposeModelVisibility() {
    try { modelVisibilityObserver?.disconnect(); } catch {}
    modelVisibilityObserver = null;
    modelVisibilityEditMode = false;
    modelVisibilityRowMeta = new WeakMap();
    try { document.getElementById(MODEL_VIS_STYLE_ID)?.remove?.(); } catch {}
    try {
      if (typeof document.querySelectorAll === 'function') {
        for (const panel of document.querySelectorAll('[data-testid="model-selector-panel"]')) {
          panel.removeAttribute('data-hakimi-edit-mode');
        }
        for (const el of document.querySelectorAll('[data-hakimi-vis-el], [data-hakimi-model-ctrl="true"]')) {
          el.remove?.();
        }
        for (const el of document.querySelectorAll('[data-hakimi-vis-header="true"]')) {
          el.removeAttribute('data-hakimi-vis-header');
        }
        for (const el of document.querySelectorAll('[data-hakimi-model-hidden="true"]')) {
          el.removeAttribute('data-hakimi-model-hidden');
          el.removeAttribute('aria-hidden');
        }
        for (const el of document.querySelectorAll('[data-hakimi-group-hidden="true"]')) {
          el.removeAttribute('data-hakimi-group-hidden');
        }
        for (const el of document.querySelectorAll('[data-hakimi-sep-hidden="true"]')) {
          el.removeAttribute('data-hakimi-sep-hidden');
        }
        for (const el of document.querySelectorAll('[data-hakimi-model-row="true"]')) {
          el.removeAttribute('data-hakimi-model-row');
          el.removeAttribute('data-hakimi-model-key');
          el.removeAttribute('data-hakimi-model-active');
          el.removeAttribute('data-hakimi-row-dimmed');
        }
        for (const el of document.querySelectorAll('[data-hakimi-native-trailing="true"]')) {
          el.removeAttribute('data-hakimi-native-trailing');
        }
        for (const el of document.querySelectorAll('[data-hakimi-custom-wrap="true"]')) {
          el.removeAttribute('data-hakimi-custom-wrap');
        }
      }
    } catch {}
  }

  // =========================================================================
  // 侧边栏会话快捷按钮（归档 / 置顶）显示控制模块
  // - 纯 CSS 方案：在 <html> 切换 data-hakimi-hide-archive-btn /
  //   data-hakimi-hide-pin-btn 属性，精确匹配宿主原生
  //   [data-testid="conversation-archive-button"] 与
  //   [data-testid="conversation-pin-button"]，不扫描宿主 DOM 树。
  // - 开关状态持久化至 uiPreferences（showArchiveButton / showPinButton）与
  //   localStorage，实时生效无需重启。
  // =========================================================================
  const CONV_ACT_STYLE_ID = 'ag-conv-actions-style';
  const CONV_ACT_LOCAL_STORAGE_KEY = 'ag_conv_action_buttons_v1';
  const CONV_ACT_HIDE_ARCHIVE_ATTR = 'data-hakimi-hide-archive-btn';
  const CONV_ACT_HIDE_PIN_ATTR = 'data-hakimi-hide-pin-btn';

  let convActionPrefs = {
    showArchiveButton: true,
    showPinButton: true
  };

  function normalizeConvActionPrefs(raw, fallback = convActionPrefs) {
    const base = {
      showArchiveButton: fallback?.showArchiveButton !== false,
      showPinButton: fallback?.showPinButton !== false
    };
    if (!raw || typeof raw !== 'object') return base;
    return {
      showArchiveButton: typeof raw.showArchiveButton === 'boolean' ? raw.showArchiveButton : base.showArchiveButton,
      showPinButton: typeof raw.showPinButton === 'boolean' ? raw.showPinButton : base.showPinButton
    };
  }

  function getConvActionPrefs() {
    return {
      showArchiveButton: convActionPrefs.showArchiveButton,
      showPinButton: convActionPrefs.showPinButton
    };
  }

  function applyConvActionPrefsState(nextRaw) {
    const next = normalizeConvActionPrefs(nextRaw, convActionPrefs);
    const changed =
      next.showArchiveButton !== convActionPrefs.showArchiveButton ||
      next.showPinButton !== convActionPrefs.showPinButton;
    convActionPrefs = next;
    return changed;
  }

  // 启动时优先从宿主持久化快照恢复，无快照时回退 localStorage
  (() => {
    const bootUi = (typeof window !== 'undefined' && window.__AGContextMeterSettings?.uiPreferences) || null;
    if (bootUi && (typeof bootUi.showArchiveButton === 'boolean' || typeof bootUi.showPinButton === 'boolean')) {
      applyConvActionPrefsState(bootUi);
      return;
    }
    try {
      const saved = localStorage?.getItem(CONV_ACT_LOCAL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') applyConvActionPrefsState(parsed);
      }
    } catch {}
  })();

  function ensureConvActionsStyle() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById?.(CONV_ACT_STYLE_ID)) return;
    const styleEl = document.createElement('style');
    styleEl.id = CONV_ACT_STYLE_ID;
    styleEl.textContent =
      `html[${CONV_ACT_HIDE_ARCHIVE_ATTR}="true"] [data-testid="conversation-archive-button"]:not([role="menuitem"]){display:none!important;}\n` +
      `html[${CONV_ACT_HIDE_PIN_ATTR}="true"] [data-testid="conversation-pin-button"]:not([role="menuitem"]){display:none!important;}`;
    document.head.appendChild(styleEl);
  }

  function syncConversationActionButtons() {
    if (state.disposed || typeof document === 'undefined') {
      return { hideArchive: false, hidePin: false };
    }
    const hideArchive = !convActionPrefs.showArchiveButton;
    const hidePin = !convActionPrefs.showPinButton;
    const rootEl = document.documentElement;

    if (hideArchive || hidePin) {
      ensureConvActionsStyle();
    }
    if (rootEl) {
      if (hideArchive) rootEl.setAttribute(CONV_ACT_HIDE_ARCHIVE_ATTR, 'true');
      else rootEl.removeAttribute(CONV_ACT_HIDE_ARCHIVE_ATTR);
      if (hidePin) rootEl.setAttribute(CONV_ACT_HIDE_PIN_ATTR, 'true');
      else rootEl.removeAttribute(CONV_ACT_HIDE_PIN_ATTR);
    }
    return { hideArchive, hidePin };
  }

  function renderConvActionSettingsUI() {
    const btnArchive = el('btn-toggle-archive-visibility');
    const btnPin = el('btn-toggle-pin-visibility');
    const badge = el('conv-actions-badge');

    if (btnArchive) {
      const shown = Boolean(convActionPrefs.showArchiveButton);
      btnArchive.setAttribute('aria-checked', String(shown));
      btnArchive.setAttribute('data-checked', String(shown));
    }
    if (btnPin) {
      const shown = Boolean(convActionPrefs.showPinButton);
      btnPin.setAttribute('aria-checked', String(shown));
      btnPin.setAttribute('data-checked', String(shown));
    }
    if (badge) {
      const showArchive = Boolean(convActionPrefs.showArchiveButton);
      const showPin = Boolean(convActionPrefs.showPinButton);
      if (showArchive && showPin) {
        badge.textContent = t('settings.convActions.badgeAllShown');
        badge.className = 'key-pill pill-muted';
      } else if (!showArchive && !showPin) {
        badge.textContent = t('settings.convActions.badgeBothHidden');
        badge.className = 'key-pill pill-ok';
      } else if (!showArchive) {
        badge.textContent = t('settings.convActions.badgeArchiveHidden');
        badge.className = 'key-pill pill-ok';
      } else {
        badge.textContent = t('settings.convActions.badgePinHidden');
        badge.className = 'key-pill pill-ok';
      }
    }
  }

  function persistConvActionPrefs(patch = {}) {
    applyConvActionPrefsState(patch);
    userActionSeq++;
    const snapshot = getConvActionPrefs();
    try {
      localStorage?.setItem(CONV_ACT_LOCAL_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {}
    try {
      if (typeof window !== 'undefined' && window.__AGContextMeterSettings && typeof window.__AGContextMeterSettings === 'object') {
        window.__AGContextMeterSettings.uiPreferences = {
          ...(window.__AGContextMeterSettings.uiPreferences || {}),
          ...snapshot
        };
      }
    } catch {}
    if (typeof saveSettingsPayloadBridge === 'function') {
      void saveSettingsPayloadBridge({ uiPreferences: snapshot });
    }
    renderConvActionSettingsUI();
    syncConversationActionButtons();
    return snapshot;
  }

  function setConvActionPrefs(patch = {}) {
    return persistConvActionPrefs(patch);
  }

  function hydrateConvActionPrefs(uiPrefs) {
    if (!uiPrefs || typeof uiPrefs !== 'object') return false;
    if (typeof uiPrefs.showArchiveButton !== 'boolean' && typeof uiPrefs.showPinButton !== 'boolean') {
      return false;
    }
    const changed = applyConvActionPrefsState(uiPrefs);
    try {
      localStorage?.setItem(CONV_ACT_LOCAL_STORAGE_KEY, JSON.stringify(getConvActionPrefs()));
    } catch {}
    renderConvActionSettingsUI();
    if (changed) syncConversationActionButtons();
    return changed;
  }

  function initConversationActions() {
    if (state.disposed) return;

    const btnArchive = el('btn-toggle-archive-visibility');
    const btnPin = el('btn-toggle-pin-visibility');
    if (btnArchive && !btnArchive._hakimiConvActBound) {
      btnArchive._hakimiConvActBound = true;
      btnArchive.addEventListener('click', () => {
        persistConvActionPrefs({ showArchiveButton: !convActionPrefs.showArchiveButton });
      });
    }
    if (btnPin && !btnPin._hakimiConvActBound) {
      btnPin._hakimiConvActBound = true;
      btnPin.addEventListener('click', () => {
        persistConvActionPrefs({ showPinButton: !convActionPrefs.showPinButton });
      });
    }

    renderConvActionSettingsUI();
    syncConversationActionButtons();
  }

  function disposeConversationActions() {
    try {
      document.documentElement?.removeAttribute?.(CONV_ACT_HIDE_ARCHIVE_ATTR);
      document.documentElement?.removeAttribute?.(CONV_ACT_HIDE_PIN_ATTR);
    } catch {}
    try { document.getElementById?.(CONV_ACT_STYLE_ID)?.remove?.(); } catch {}
  }


  function renderPlanDetail(ps) {
    if (!ps) return;
    const sumTxt = el('plan-summary-text');
    if (sumTxt) {
      const modeTxt = ps.status === 'identified'
        ? t('plan.summary.identified')
        : t('plan.summary.unknown');
      sumTxt.textContent = `${ps.tierName || 'Pro'} · ${modeTxt} · ${t('plan.summary.justNow')}`;
    }

    const detName = el('p-det-name');
    if (detName) detName.textContent = ps.tierName || 'Google AI Pro';
    const detAcc = el('p-det-account');
    if (detAcc) detAcc.textContent = ps.email || t('plan.account.unknown');

    // 守卫：若详情处于收起状态，严禁异步返回时撑开详情面板
    const cardEl = el('plan-detail-card');
    if (cardEl && !planDetailExpanded) {
      cardEl.style.display = 'none';
      cardEl.classList?.remove?.('is-expanded');
    }

    const pPrompt = el('p-det-prompt-credits');
    const pFlow = el('p-det-flow-credits');
    if (pPrompt && ps.promptCredits) {
      const promptTxt = `Prompt Credits: ${t('plan.credits.avail', { avail: ps.promptCredits.available ?? '—', monthly: ps.promptCredits.monthly ?? '—' })}`;
      pPrompt.textContent = promptTxt;
      const pLegacy = el('p-det-credits');
      if (pLegacy) pLegacy.textContent = promptTxt;
    }
    if (pFlow && ps.flowCredits) {
      pFlow.textContent = t('plan.credits.avail', { avail: ps.flowCredits?.available ?? '—', monthly: ps.flowCredits?.monthly ?? '—' });
    }
    const detTime = el('p-det-time');
    if (detTime) {
      detTime.textContent = ps.updatedAt ? new Date(ps.updatedAt).toLocaleString() : '—';
    }
  }

  function setPillActive(node, active) {
    if (!node) return;
    node.classList?.toggle?.('active', active);
    const cur = node.getAttribute('class') || 'switch-pill-btn';
    if (active) {
      if (!cur.includes('active')) node.setAttribute('class', (cur + ' active').trim());
    } else {
      node.setAttribute('class', cur.replace(/\bactive\b/g, '').trim());
    }
  }

  // 数据源切换（全部 / 桌面 / CLI）
  let activeTokenSource = 'all';
  function switchTokenSource(src) {
    activeTokenSource = src;
    try { localStorage?.setItem('ag_token_source_v1', src); } catch {}
    setPillActive(el('src-tab-all'), src === 'all');
    setPillActive(el('src-tab-desktop'), src === 'desktop');
    setPillActive(el('src-tab-cli'), src === 'cli');

    if (ANTIGRAVITY_TOKEN_DATA.rawPayload) {
      applyTokenHistoryPayload(ANTIGRAVITY_TOKEN_DATA.rawPayload);
    } else {
      const bySrc = ANTIGRAVITY_TOKEN_DATA.dailyMapBySource || {};
      const srcMap = bySrc[src] || bySrc.all || ANTIGRAVITY_TOKEN_DATA.dailyMap;
      ANTIGRAVITY_TOKEN_DATA.dailyMap = srcMap;
      renderActiveHeatView(true);
    }
  }
  el('src-tab-all')?.addEventListener('click', () => switchTokenSource('all'));
  el('src-tab-desktop')?.addEventListener('click', () => switchTokenSource('desktop'));
  el('src-tab-cli')?.addEventListener('click', () => switchTokenSource('cli'));

  el('badge').addEventListener('click', toggleContext);
  el('badge-speed')?.addEventListener('click', toggleContext);
  el('badge-cache')?.addEventListener('click', () => {
    if (!el('panel').hidden && activeContextTab === 'session') {
      showPanel('none');
    } else {
      showPanel('context');
      switchContextTab('session');
    }
  });
  el('badge-tokens').addEventListener('click', toggleTokens);
  el('badge-overflow')?.addEventListener('click', toggleOverflowMenu);
  el('overflow-speed-btn')?.addEventListener('click', () => showPanel('context'));
  el('overflow-cache-btn')?.addEventListener('click', () => {
    showPanel('context');
    switchContextTab('session');
  });
  el('overflow-tokens-btn')?.addEventListener('click', () => showPanel('tokens'));
  el('badge-cache')?.addEventListener('mouseenter', () => {
    if (!isAnyPanelOpen()) showTopbarActionTooltip('cache', el('badge-cache'));
  });
  el('badge-cache')?.addEventListener('mouseleave', () => {
    hideTopbarActionTooltip(false);
  });
  el('badge-cache')?.addEventListener('focus', () => {
    if (!isAnyPanelOpen()) showTopbarActionTooltip('cache', el('badge-cache'));
  });
  el('badge-cache')?.addEventListener('blur', () => {
    hideTopbarActionTooltip(false);
  });
  el('close').addEventListener('click', () => showPanel('none'));
  el('close-tokens')?.addEventListener('click', () => showPanel('none'));

  // 上下文圆环悬停与键盘聚焦气泡（面板打开时不通过悬停误切，必须通过显式左键点击切换）
  el('badge').addEventListener('mouseenter', () => {
    if (!isAnyPanelOpen()) {
      showContextTooltip();
    }
  });
  el('badge').addEventListener('mouseleave', () => {
    hideContextTooltip();
  });
  el('badge').addEventListener('focus', () => {
    if (!isAnyPanelOpen()) showContextTooltip();
  });
  el('badge').addEventListener('blur', () => {
    hideContextTooltip();
  });

  // 顶部快捷操作（仅图标）：悬停/聚焦展示说明气泡，点击直接触发动作
  el('btn-topbar-compact')?.addEventListener('mouseenter', () => {
    if (!isAnyPanelOpen()) showTopbarActionTooltip('compact', el('btn-topbar-compact'));
  });
  el('btn-topbar-compact')?.addEventListener('mouseleave', () => {
    hideTopbarActionTooltip(false);
  });
  el('btn-topbar-compact')?.addEventListener('focus', () => {
    if (!isAnyPanelOpen()) showTopbarActionTooltip('compact', el('btn-topbar-compact'));
  });
  el('btn-topbar-compact')?.addEventListener('blur', () => {
    hideTopbarActionTooltip(false);
  });
  el('btn-topbar-compact')?.addEventListener('click', () => {
    void triggerSessionCompact('topbar');
  });

  el('theme-toggle')?.addEventListener('click', cycleTheme);
  el('theme-toggle-tokens')?.addEventListener('click', cycleTheme);
  el('badge').addEventListener('contextmenu', e => { e.preventDefault(); cycleTheme(); });
  el('btn-topbar-compact')?.addEventListener('contextmenu', e => { e.preventDefault(); cycleTheme(); });
  el('badge-tokens').addEventListener('contextmenu', e => { e.preventDefault(); cycleTheme(); });
  el('badge-speed')?.addEventListener('contextmenu', e => { e.preventDefault(); cycleTheme(); });
  el('badge-cache')?.addEventListener('contextmenu', e => { e.preventDefault(); cycleTheme(); });

  // =========================================================================
  // 模块 3: 上下文面板分页、配置视图、重启确认与速度对比
  // =========================================================================
  const btnTabSession = el('tab-ctx-session');
  const btnTabSpeed = el('tab-ctx-speed');
  const btnTabSettings = el('tab-ctx-settings');
  const paneSession = el('pane-ctx-session');
  const paneSpeed = el('pane-ctx-speed');
  const paneSettings = el('pane-ctx-settings');
  const ctxTabsBar = el('ctx-tabs-bar');
  const globalRestartModal = el('global-restart-modal');
  const modalRestartFeedback = el('modal-restart-feedback');
  const btnModalRestartCancel = el('btn-modal-restart-cancel');
  const btnModalRestartConfirm = el('btn-modal-restart-confirm');

  const CTX_ACTIVE_TAB_KEY = 'ag_ctx_active_tab';

  const VENDOR_ORDER = ['Google', 'Anthropic', 'OpenAI', '其他'];
  const VENDOR_DOT_COLORS = {
    Google: 'var(--ag-custom-speed, var(--ag-speed-default, #38bdf8))',
    Anthropic: 'var(--ag-ring-warn, #f59e0b)',
    OpenAI: 'var(--ag-custom-token-accent, var(--ag-token-accent-default, #a78bfa))',
    '其他': 'var(--ag-text-muted, #8a8a94)'
  };

  let activeContextTab = 'session';
  try {
    const savedTab = localStorage?.getItem(CTX_ACTIVE_TAB_KEY);
    if (savedTab === 'session' || savedTab === 'speed' || savedTab === 'settings') {
      activeContextTab = savedTab;
    }
  } catch {}
  let isContextSettingsView = activeContextTab === 'settings';
  let needsRestartAfterApply = false;
  let restartTimeoutTimer = null;
  let hostSupportsRestart = true;

  let speedRangeDays = '7';
  let speedOriginFilter = 'all';
  let speedMetric = 'tps';
  let selectedSpeedExactModelId = null;
  let speedModelDropdownCtrl = null;

  function formatMonthDayTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  }

  function formatEffortZh(effort) {
    if (!effort) return '';
    const lang = typeof getPanelLanguage === 'function' ? getPanelLanguage() : 'zh-CN';
    if (typeof formatEffortLabel === 'function') return formatEffortLabel(effort, lang);
    return String(effort);
  }

  function groupProductSafe(input) {
    if (typeof groupModelProduct === 'function') return groupModelProduct(input || {});
    const rawId = String(input?.modelId || input?.label || 'unknown').trim();
    const low = rawId.toLowerCase();
    const vendor = low.includes('claude') ? 'Anthropic' : (low.includes('gpt') || low.includes('o1') || low.includes('o3')) ? 'OpenAI' : ((low.includes('gemini') || low.includes('hydrogen') || low.includes('argon') || low.includes('carbon')) ? 'Google' : '其他');
    return { productKey: low, productLabel: input?.label || rawId, vendor, effort: input?.effort || null };
  }

  function resolveStableModelKeyClient(rawOrLatest) {
    if (!rawOrLatest) return null;
    if (typeof resolveStableModelId === 'function') {
      const resolved = resolveStableModelId(rawOrLatest, state.cascadeModelConfigs || []);
      if (resolved) return resolved;
    }
    if (typeof rawOrLatest === 'string') {
      const s = rawOrLatest.trim().toLowerCase();
      return s || null;
    }
    const str = String(rawOrLatest.modelId || rawOrLatest.modelRaw || rawOrLatest.model || '').trim().toLowerCase();
    return str || null;
  }

  /** 读取宿主输入框模型选择器中的当前模型（只读 DOM 查询，排除插件自身 DOM） */
  function extractHostSelectedModel() {
    if (typeof document === 'undefined') return null;
    const triggers = typeof document.querySelectorAll === 'function'
      ? Array.from(document.querySelectorAll('[data-testid="model-selector-trigger"]'))
      : (typeof document.querySelector === 'function' ? [document.querySelector('[data-testid="model-selector-trigger"]')].filter(Boolean) : []);
    if (!triggers.length) return null;

    let trigger = null;
    for (const candidate of triggers) {
      if (!candidate) continue;
      if (host && typeof host.contains === 'function' && host.contains(candidate)) continue;
      if (typeof candidate.closest === 'function' && candidate.closest('#ag-context-meter')) continue;
      if (typeof candidate.getBoundingClientRect === 'function') {
        const rect = candidate.getBoundingClientRect();
        if (rect && rect.width === 0 && rect.height === 0) continue;
      }
      trigger = candidate;
      break;
    }
    if (!trigger) return null;

    let effort = null;
    const effortEl = trigger.querySelector?.('[data-testid="model-selector-effort-option"]')
      || trigger.querySelector?.('[data-effort]');
    if (effortEl) {
      effort = effortEl.getAttribute?.('data-effort') || effortEl.textContent?.trim() || null;
    }

    const clone = trigger.cloneNode ? trigger.cloneNode(true) : trigger;
    const svgs = clone.querySelectorAll ? clone.querySelectorAll('svg, [aria-hidden="true"]') : [];
    if (svgs && svgs.forEach) svgs.forEach(s => s.remove());
    const rawText = (clone.textContent || '').trim();
    if (!rawText) return null;

    if (!effort) {
      const mEffort = rawText.match(/\((Extra High|XHigh|Low|Medium|High|Extra|Minimal|Max)\)/i);
      if (mEffort) effort = mEffort[1];
    }

    const configs = state.cascadeModelConfigs || [];
    const stableId = resolveStableModelKeyClient(rawText) || (typeof resolveStableModelId === 'function' ? resolveStableModelId(rawText, configs) : null);
    const g = groupProductSafe({
      modelId: stableId || rawText,
      label: rawText,
      effort
    });

    return {
      rawText,
      modelId: stableId || rawText,
      productKey: g.productKey,
      productLabel: g.productLabel || rawText,
      effort: effort || g.effort || null,
      source: 'dom_trigger'
    };
  }

  /** 将已知模型目录、当前会话和历史调用按产品维度分组（只读） */
  function getKnownModelProducts() {
    const productMap = new Map();
    const configs = state.cascadeModelConfigs || [];
    const slugToKey = new Map();
    const ensureProduct = (meta, fromAccountCatalog = false) => {
      const g = groupProductSafe(meta);
      if (!g.productKey) return null;
      const keyParts = g.productKey.split(':');
      const keySlug = keyParts.length >= 3 ? keyParts.slice(2).join(':') : '';
      let targetKey = g.productKey;
      if (keySlug && !productMap.has(targetKey) && slugToKey.has(keySlug)) {
        const existingKey = slugToKey.get(keySlug);
        const existingProd = productMap.get(existingKey);
        if (existingProd && (g.vendor === '其他' || existingProd.vendor === '其他')) {
          if (existingProd.vendor === '其他' && g.vendor !== '其他') {
            productMap.delete(existingKey);
            existingProd.productKey = targetKey;
            existingProd.vendor = g.vendor;
            productMap.set(targetKey, existingProd);
            slugToKey.set(keySlug, targetKey);
          } else {
            targetKey = existingKey;
          }
        }
      }
      let prod = productMap.get(targetKey);
      if (!prod) {
        prod = {
          productKey: targetKey,
          productLabel: g.productLabel,
          vendor: g.vendor || '其他',
          inAccountCatalog: Boolean(fromAccountCatalog),
          unavailable: Boolean(meta.unavailable),
          unavailabilityReason: meta.unavailabilityReason || null,
          notice: meta.notice || null,
          isHistorical: Boolean(meta.isHistorical),
          members: new Map()
        };
        productMap.set(targetKey, prod);
        if (keySlug && (!slugToKey.has(keySlug) || g.vendor !== '其他')) {
          slugToKey.set(keySlug, targetKey);
        }
      } else if (fromAccountCatalog) {
        prod.inAccountCatalog = true;
        if (meta.notice && !prod.notice) prod.notice = meta.notice;
        if (meta.isHistorical !== undefined) prod.isHistorical = prod.isHistorical && Boolean(meta.isHistorical);
      }
      if (meta.modelId) {
        const mid = String(meta.modelId).trim().toLowerCase();
        const prev = prod.members.get(mid);
        prod.members.set(mid, {
          modelId: mid,
          label: meta.label || prev?.label || mid,
          effort: g.effort || prev?.effort || null,
          unavailable: meta.unavailable !== undefined ? Boolean(meta.unavailable) : (prev?.unavailable || false),
          unavailabilityReason: meta.unavailabilityReason || prev?.unavailabilityReason || null,
          notice: meta.notice || prev?.notice || null,
          isHistorical: meta.isHistorical !== undefined ? Boolean(meta.isHistorical) : (prev?.isHistorical || false)
        });
      }
      return prod;
    };

    if (Array.isArray(configs)) {
      for (const c of configs) {
        const stableId = resolveStableModelKeyClient(c) || c?.modelId || c?.modelOrAlias?.model;
        ensureProduct({
          modelId: stableId,
          label: c?.label || c?.modelId || stableId,
          modelOrAlias: c?.modelOrAlias,
          effort: c?.effort,
          unavailable: c?.unavailable,
          unavailabilityReason: c?.unavailabilityReason,
          notice: c?.notice,
          isHistorical: c?.isHistorical
        }, true);
      }
    }

    if (state.latest?.modelId || state.latest?.modelRaw || state.latest?.model) {
      const stableId = resolveStableModelKeyClient(state.latest);
      ensureProduct({
        modelId: stableId,
        label: state.latest.model || stableId,
        modelOrAlias: state.latest.modelOrAlias,
        effort: state.latest.effort
      }, false);
    }

    const calls = [...(ANTIGRAVITY_TOKEN_DATA.speedRecords || []), ...(state.sessionCalls || [])];
    for (const c of calls) {
      if (!c) continue;
      const mid = c.modelExactId || c.modelId || c.model;
      if (!mid) continue;
      ensureProduct({
        modelId: mid,
        label: c.modelLabel || c.model || mid,
        effort: c.effort
      }, false);
    }

    const rankEffort = { Minimal: 1, Low: 2, Medium: 3, High: 4, XHigh: 5, Extra: 6, 'Extra High': 7, Max: 8 };
    const result = Array.from(productMap.values()).map(p => {
      const members = Array.from(p.members.values()).sort((a, b) => (rankEffort[a.effort] || 99) - (rankEffort[b.effort] || 99));
      const allUnavailable = members.length > 0 && members.every(m => m.unavailable);
      const partialUnavailable = members.length > 0 && !allUnavailable && members.some(m => m.unavailable);
      const isUnavailable = members.length > 0 ? allUnavailable : Boolean(p.unavailable);
      const isHistorical = members.length > 0 ? (members.every(m => m.isHistorical) || !p.inAccountCatalog) : (p.isHistorical || (!p.inAccountCatalog));
      const notice = p.notice || members.find(m => m.notice)?.notice || null;
      const reason = isUnavailable
        ? (p.unavailabilityReason || members.find(m => m.unavailable && m.unavailabilityReason)?.unavailabilityReason || null)
        : (partialUnavailable ? (members.find(m => m.unavailable && m.unavailabilityReason)?.unavailabilityReason || null) : null);
      return {
        productKey: p.productKey,
        productLabel: p.productLabel,
        vendor: p.vendor,
        inAccountCatalog: p.inAccountCatalog,
        unavailable: isUnavailable,
        partialUnavailable,
        unavailabilityReason: reason,
        notice,
        isHistorical,
        members
      };
    });
    result.sort((a, b) => {
      const va = VENDOR_ORDER.indexOf(a.vendor);
      const vb = VENDOR_ORDER.indexOf(b.vendor);
      if (va !== vb) return (va === -1 ? 99 : va) - (vb === -1 ? 99 : vb);
      return a.productLabel.localeCompare(b.productLabel);
    });
    return result;
  }

  function buildFriendlyWriteError(rawErr) {
    const msg = String(rawErr || '');
    if (/EBUSY|EPERM|EACCES|占用|lock|locked|in use/i.test(msg)) {
      return t('msg.writeBusy');
    }
    return t('msg.writeFail', { err: translateBackendText(msg) || t('msg.unknownErr') });
  }

  function getRemoteSshMeta() {
    const meta = typeof window !== 'undefined' ? window.__AGContextMeterRemote : null;
    if (meta && meta.kind === 'ssh') {
      return {
        hostId: String(meta.hostId || ''),
        label: String(meta.label || meta.hostId || 'SSH')
      };
    }
    return null;
  }

  function renderSshRemoteContextBanners() {
    const remote = getRemoteSshMeta();
    const box = el('enhance-ssh-remote-banner');
    const textEl = el('enhance-ssh-remote-banner-text');
    if (!box || !textEl) return;
    if (remote) {
      textEl.textContent = t('ssh.remote.contextBanner', { host: remote.label });
      box.hidden = false;
    } else {
      box.hidden = true;
    }
  }

  function applyContextViewVisibility() {
    if (ctxTabsBar) ctxTabsBar.hidden = false;
    if (paneSettings) paneSettings.hidden = activeContextTab !== 'settings';
    if (paneSession) paneSession.hidden = activeContextTab !== 'session';
    if (paneSpeed) paneSpeed.hidden = activeContextTab !== 'speed';

    setPillActive(btnTabSession, activeContextTab === 'session');
    setPillActive(btnTabSpeed, activeContextTab === 'speed');
    setPillActive(btnTabSettings, activeContextTab === 'settings');
    btnTabSession?.setAttribute('aria-selected', String(activeContextTab === 'session'));
    btnTabSpeed?.setAttribute('aria-selected', String(activeContextTab === 'speed'));
    btnTabSettings?.setAttribute('aria-selected', String(activeContextTab === 'settings'));
    if (!el('panel')?.hidden) {
      el('badge-cache')?.setAttribute('aria-expanded', String(activeContextTab === 'session'));
    }
  }

  let prevTabBeforeSettings = 'session';

  function switchContextTab(tabName) {
    if (tabName !== 'session' && tabName !== 'speed' && tabName !== 'settings') return;
    if (activeContextTab !== 'settings') {
      prevTabBeforeSettings = activeContextTab;
    }
    activeContextTab = tabName;
    isContextSettingsView = tabName === 'settings';
    try { localStorage?.setItem(CTX_ACTIVE_TAB_KEY, tabName); } catch {}
    applyContextViewVisibility();
    if (tabName === 'speed') {
      renderSpeedComparisonTab();
    } else if (tabName === 'settings') {
      renderSshRemoteContextBanners();
      void refreshModulesDisplay();
      void refreshCliUnlockDisplay();
      if (typeof refreshHakimiUpgradeStatus === 'function') void refreshHakimiUpgradeStatus();
      if (typeof refreshHakimiIconStatus === 'function') void refreshHakimiIconStatus();
      if (typeof refreshSleepBlockerSettings === 'function') void refreshSleepBlockerSettings();
      if (typeof refreshAccountsStatus === 'function') void refreshAccountsStatus({ silent: true });
    }
    positionFloatingPanels();
  }

  function openContextSettings(opts = {}) {
    if (el('panel')?.hidden) showPanel('context');
    switchContextTab('settings');
    if (opts.openColors) {
      toggleColorsDrawer(true);
    }
    positionFloatingPanels();
  }

  btnTabSession?.addEventListener('click', () => switchContextTab('session'));
  btnTabSpeed?.addEventListener('click', () => switchContextTab('speed'));
  btnTabSettings?.addEventListener('click', () => switchContextTab('settings'));

  async function saveSettingsPayloadBridge(payload = {}) {
    if (window.contextMeterAPI?.saveSettings) {
      return await window.contextMeterAPI.saveSettings(payload);
    }
    if (typeof window !== 'undefined' && window.__AGContextMeterLive?.port) {
      const live = window.__AGContextMeterLive;
      const r = await fetch(`http://127.0.0.1:${live.port}/save-settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AG-Context-Token': live.token },
        body: JSON.stringify(payload)
      });
      return await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
    }
    return { ok: false, error: t('msg.noHostBridge') };
  }

  async function invokeModulesApi(action, name, enable, opts = {}) {
    if (action === 'status' && window.contextMeterAPI?.getModulesStatus) {
      return await window.contextMeterAPI.getModulesStatus();
    }
    if (action === 'toggle' && window.contextMeterAPI?.toggleModule) {
      return await window.contextMeterAPI.toggleModule(name, enable, opts);
    }
    if (typeof window !== 'undefined' && window.__AGContextMeterLive?.port) {
      const live = window.__AGContextMeterLive;
      const route = action === 'status' ? '/modules-status' : '/toggle-module';
      const body = action === 'status' ? {} : { name, enable, opts };
      const r = await fetch(`http://127.0.0.1:${live.port}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AG-Context-Token': live.token },
        body: JSON.stringify(body)
      });
      return await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
    }
    return { ok: false, error: t('msg.noHostBridge'), unavailable: true };
  }

  async function invokeRestartHostApi() {
    if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.restartHost === 'function') {
      return await window.contextMeterAPI.restartHost();
    }
    if (typeof window !== 'undefined' && window.__AGContextMeterLive?.port) {
      const live = window.__AGContextMeterLive;
      const r = await fetch(`http://127.0.0.1:${live.port}/restart-host`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AG-Context-Token': live.token },
        body: '{}'
      });
      return await r.json().catch(() => ({ ok: true, supported: false }));
    }
    return { ok: true, supported: false };
  }

  let isRestartInProgress = false;

  async function executeClientRestart() {
    if (isRestartInProgress) return;
    isRestartInProgress = true;
    if (btnModalRestartConfirm) btnModalRestartConfirm.disabled = true;

    if (modalRestartFeedback) {
      modalRestartFeedback.textContent = t('client.restart.triggering');
      modalRestartFeedback.hidden = false;
    }

    const res = await invokeRestartHostApi();
    if (!res || res.supported === false) {
      hostSupportsRestart = false;
      if (modalRestartFeedback) {
        modalRestartFeedback.textContent = t('client.restart.hostNotSupported');
        modalRestartFeedback.hidden = false;
      }
      isRestartInProgress = false;
      if (btnModalRestartConfirm) btnModalRestartConfirm.disabled = false;
      return;
    }
    if (res.ok === false) {
      if (modalRestartFeedback) {
        modalRestartFeedback.textContent = t('client.restart.failed', { err: translateBackendText(res.error) || t('msg.unknownErr') });
        modalRestartFeedback.hidden = false;
      }
      isRestartInProgress = false;
      if (btnModalRestartConfirm) btnModalRestartConfirm.disabled = false;
      return;
    }

    if (modalRestartFeedback) {
      modalRestartFeedback.textContent = t('models.restart.restarting');
      modalRestartFeedback.hidden = false;
    }
    if (restartTimeoutTimer) clearTimeout(restartTimeoutTimer);
    restartTimeoutTimer = setTimeout(() => {
      if (!state.disposed && modalRestartFeedback) {
        modalRestartFeedback.textContent = t('models.restart.notExited');
        modalRestartFeedback.hidden = false;
      }
      isRestartInProgress = false;
      if (btnModalRestartConfirm) btnModalRestartConfirm.disabled = false;
    }, 15000);
  }

  function openClientRestartConfirmFlow() {
    if (globalRestartModal) {
      if (modalRestartFeedback) {
        modalRestartFeedback.textContent = hostSupportsRestart ? '' : t('client.restart.hostNotSupported');
        modalRestartFeedback.hidden = hostSupportsRestart;
      }
      if (btnModalRestartConfirm) btnModalRestartConfirm.disabled = !hostSupportsRestart;
      isRestartInProgress = false;
      globalRestartModal.hidden = false;
    }
  }

  btnModalRestartCancel?.addEventListener('click', () => {
    if (globalRestartModal) globalRestartModal.hidden = true;
  });
  globalRestartModal?.addEventListener('click', (e) => {
    if (e.target === globalRestartModal) {
      globalRestartModal.hidden = true;
    }
  });
  btnModalRestartConfirm?.addEventListener('click', () => executeClientRestart());

  // -----------------------------------------------------------------------
  // 速度对比分页与纯 SVG 图表渲染
  // -----------------------------------------------------------------------
  function isValidSpeedSampleSafe(c) {
    if (typeof isValidSpeedSample === 'function') return isValidSpeedSample(c);
    return Boolean(c && c.status === 'final' && !c.estimated && Number(c.outputTokens) > 0 && Number(c.durationSec) > 0 && Number(c.tps) > 0);
  }

  function mergeAvailableSpeedCalls() {
    const byId = new Map();
    const hist = Array.isArray(ANTIGRAVITY_TOKEN_DATA.speedRecords) ? ANTIGRAVITY_TOKEN_DATA.speedRecords : [];
    for (const r of hist) {
      if (r && r.callId) byId.set(r.callId, r);
    }
    const cur = Array.isArray(state.sessionCalls) ? state.sessionCalls : [];
    for (const r of cur) {
      if (!r || !r.callId) continue;
      const prev = byId.get(r.callId);
      if (!prev || (!isValidSpeedSampleSafe(prev) && isValidSpeedSampleSafe(r)) || Number(r.outputTokens || 0) > Number(prev.outputTokens || 0)) {
        byId.set(r.callId, r);
      }
    }
    return Array.from(byId.values());
  }

  function createSvgEl(tag, attrs = {}) {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc) return null;
    const node = typeof doc.createElementNS === 'function'
      ? doc.createElementNS('http://www.w3.org/2000/svg', tag)
      : (typeof doc.createElement === 'function' ? doc.createElement(tag) : null);
    if (!node) return null;
    for (const [k, v] of Object.entries(attrs)) {
      if (v != null && typeof node.setAttribute === 'function') node.setAttribute(k, String(v));
    }
    return node;
  }

  function renderSpeedBarChart(groups) {
    const svg = el('speed-bar-svg');
    const wrap = el('speed-bar-chart-wrap');
    const emptyEl = el('speed-bar-empty');
    const tooltip = el('speed-bar-tooltip');
    const titleEl = el('speed-bar-title');

    const metricTitleMap = { tps: t('speed.barTitle.tps'), ttft: t('speed.barTitle.ttft'), duration: t('speed.barTitle.duration') };
    if (titleEl) titleEl.textContent = metricTitleMap[speedMetric] || t('speed.barTitle.tps');

    if (!groups.length) {
      if (emptyEl) emptyEl.hidden = false;
      if (wrap) wrap.hidden = true;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;
    if (wrap) wrap.hidden = false;
    if (!svg || typeof svg.replaceChildren !== 'function') return;

    const width = 420;
    const rowH = 34;
    const padTop = 8;
    const padBottom = 10;
    const labelW = 148;
    const valW = 86;
    const barAreaW = width - labelW - valW - 12;
    const height = padTop + padBottom + groups.length * rowH;

    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));

    const getVal = g => speedMetric === 'ttft' ? g.medianTtft : speedMetric === 'duration' ? g.medianDuration : g.medianTps;
    const maxVal = Math.max(...groups.map(g => getVal(g) || 0), 0.1);

    const nodes = [];
    groups.forEach((g, idx) => {
      const y = padTop + idx * rowH;
      const val = getVal(g) || 0;
      const w = Math.max(4, (val / maxVal) * barAreaW);
      const effText = g.effort ? ` (${formatEffortZh(g.effort)})` : '';
      const displayLabel = `${g.productLabel}${effText}`;
      const unitStr = speedMetric === 'tps' ? `${val} tok/s` : t('speed.unitSec', { val });

      const rowGrp = createSvgEl('g', { style: 'cursor:pointer' });
      const bgHit = createSvgEl('rect', { x: 0, y, width, height: rowH - 4, rx: 4, fill: 'transparent' });
      const dot = createSvgEl('circle', {
        cx: 7,
        cy: y + 14,
        r: 3.5,
        fill: VENDOR_DOT_COLORS[g.vendor] || '#8a8a94'
      });
      const lbl = createSvgEl('text', {
        x: 15,
        y: y + 18,
        fill: 'var(--ag-text-primary, #ececef)',
        'font-size': '10.5'
      });
      if (lbl) lbl.textContent = displayLabel.length > 20 ? displayLabel.slice(0, 19) + '…' : displayLabel;

      const track = createSvgEl('rect', {
        x: labelW,
        y: y + 7,
        width: barAreaW,
        height: 14,
        rx: 3,
        fill: 'var(--ag-track-bg, rgba(255,255,255,0.08))'
      });
      const bar = createSvgEl('rect', {
        x: labelW,
        y: y + 7,
        width: w.toFixed(1),
        height: 14,
        rx: 3,
        fill: VENDOR_DOT_COLORS[g.vendor] || 'var(--ag-custom-speed, #38bdf8)',
        opacity: g.lowSample ? '0.45' : '0.92'
      });
      const valTxt = createSvgEl('text', {
        x: labelW + barAreaW + 6,
        y: y + 18,
        fill: g.lowSample ? 'var(--ag-text-muted, #8a8a94)' : 'var(--ag-text-secondary, #c8c8d0)',
        'font-size': '10'
      });
      if (valTxt) valTxt.textContent = `${unitStr}${g.lowSample ? ` ${t('speed.lowSample')}` : ''}`;

      if (rowGrp) {
        if (bgHit) rowGrp.appendChild(bgHit);
        if (dot) rowGrp.appendChild(dot);
        if (lbl) rowGrp.appendChild(lbl);
        if (track) rowGrp.appendChild(track);
        if (bar) rowGrp.appendChild(bar);
        if (valTxt) rowGrp.appendChild(valTxt);
        rowGrp.addEventListener?.('mouseenter', () => {
          if (!tooltip) return;
          const rangeTxt = g.minTs && g.maxTs
            ? `${formatMonthDayTime(g.minTs)} ~ ${formatMonthDayTime(g.maxTs)}`
            : '—';
          tooltip.innerHTML =
            `<strong>${displayLabel}</strong><br>` +
            `${t('speed.tip.samples', { n: g.count, low: g.lowSample ? t('models.card.lowSampleParen') : '' })}<br>` +
            `${t('speed.tip.timeRange', { range: rangeTxt })}<br>` +
            `${t('speed.tip.medOut', { val: fmt(g.medianOutputTokens) })}<br>` +
            `${t('speed.tip.medIn', { val: fmt(g.medianInputTokens) })}`;
          tooltip.hidden = false;
          if (tooltip.style) {
            tooltip.style.top = `${Math.max(4, y - 4)}px`;
            tooltip.style.right = '8px';
          }
        });
        rowGrp.addEventListener?.('mouseleave', () => {
          if (tooltip) tooltip.hidden = true;
        });
        rowGrp.addEventListener?.('click', () => {
          selectedSpeedExactModelId = g.modelExactId;
          renderSpeedComparisonTab();
        });
        nodes.push(rowGrp);
      }
    });
    svg.replaceChildren(...nodes);
  }

  function renderSpeedLineChart(selectedGroup) {
    const svg = el('speed-line-svg');
    const wrap = el('speed-line-chart-wrap');
    const emptyEl = el('speed-line-empty');
    const tooltip = el('speed-line-tooltip');

    const samples = (selectedGroup?.samples || []).filter(s => s && s.tps > 0);
    if (!samples.length) {
      if (emptyEl) emptyEl.hidden = false;
      if (wrap) wrap.hidden = true;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;
    if (wrap) wrap.hidden = false;
    if (!svg || typeof svg.replaceChildren !== 'function') return;

    const width = 420;
    const height = 148;
    const padL = 38;
    const padR = 14;
    const padT = 14;
    const padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));

    const maxTps = Math.max(...samples.map(s => Number(s.tps) || 0), 10);
    const minTps = Math.max(0, Math.min(...samples.map(s => Number(s.tps) || 0)) * 0.8);
    const spanTps = Math.max(1, maxTps - minTps);

    const nodes = [];
    // Y 轴参考线与刻度
    [0, 0.5, 1].forEach(ratio => {
      const y = padT + plotH * (1 - ratio);
      const val = Math.round(minTps + spanTps * ratio);
      const grid = createSvgEl('line', {
        x1: padL, y1: y.toFixed(1), x2: width - padR, y2: y.toFixed(1),
        stroke: 'var(--ag-border-subtle, rgba(255,255,255,0.08))', 'stroke-width': 1
      });
      const txt = createSvgEl('text', {
        x: padL - 5, y: (y + 3).toFixed(1), 'text-anchor': 'end',
        fill: 'var(--ag-text-muted, #8a8a94)', 'font-size': '9.5'
      });
      if (txt) txt.textContent = String(val);
      if (grid) nodes.push(grid);
      if (txt) nodes.push(txt);
    });

    const pts = samples.map((s, idx) => {
      const x = samples.length === 1 ? padL + plotW / 2 : padL + (idx / (samples.length - 1)) * plotW;
      const y = padT + plotH * (1 - ((Number(s.tps) - minTps) / spanTps));
      return { x, y, sample: s };
    });

    if (pts.length >= 2) {
      const dAttr = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
      const path = createSvgEl('path', {
        d: dAttr, fill: 'none',
        stroke: VENDOR_DOT_COLORS[selectedGroup.vendor] || 'var(--ag-custom-speed, #38bdf8)',
        'stroke-width': 1.8
      });
      if (path) nodes.push(path);
    }

    pts.forEach((pt, idx) => {
      const circle = createSvgEl('circle', {
        cx: pt.x.toFixed(1),
        cy: pt.y.toFixed(1),
        r: 3.5,
        fill: VENDOR_DOT_COLORS[selectedGroup.vendor] || 'var(--ag-custom-speed, #38bdf8)',
        stroke: 'var(--ag-bg-panel, #181818)',
        'stroke-width': 1.2,
        style: 'cursor:pointer'
      });
      if (circle) {
        circle.addEventListener?.('mouseenter', () => {
          if (!tooltip) return;
          const s = pt.sample;
          const originTxt = s.origin === 'speed-test' ? t('speed.originProbe') : t('speed.origin.chat');
          const ttftTxt = s.ttftSec != null ? t('speed.unitSec', { val: s.ttftSec }) : t('speed.unknown');
          tooltip.innerHTML =
            `<strong>${t('speed.tip.tpsLine', { idx: idx + 1, tps: s.tps })}</strong><br>` +
            `${t('speed.tip.time', { val: formatMonthDayTime(s.ts || s.createdAt) || '—' })}<br>` +
            `${t('speed.tip.output', { val: fmt(s.outputTokens) })}<br>` +
            `${t('speed.tip.ttft', { val: ttftTxt })}<br>` +
            `${t('speed.tip.origin', { val: originTxt })}`;
          tooltip.hidden = false;
          if (tooltip.style) {
            tooltip.style.top = '6px';
            tooltip.style.right = '8px';
          }
        });
        circle.addEventListener?.('mouseleave', () => {
          if (tooltip) tooltip.hidden = true;
        });
        nodes.push(circle);
      }
    });

    const firstLbl = createSvgEl('text', { x: padL, y: height - 6, fill: 'var(--ag-text-muted, #8a8a94)', 'font-size': '9.5' });
    if (firstLbl) firstLbl.textContent = formatMonthDayTime(samples[0].ts || samples[0].createdAt) || '#1';
    const lastLbl = createSvgEl('text', { x: width - padR, y: height - 6, 'text-anchor': 'end', fill: 'var(--ag-text-muted, #8a8a94)', 'font-size': '9.5' });
    if (lastLbl && samples.length > 1) lastLbl.textContent = formatMonthDayTime(samples[samples.length - 1].ts || samples[samples.length - 1].createdAt) || `#${samples.length}`;
    if (firstLbl) nodes.push(firstLbl);
    if (lastLbl) nodes.push(lastLbl);

    svg.replaceChildren(...nodes);
  }

  let lastSpeedGroups = [];

  function renderSpeedComparisonTab() {
    const mergedCalls = mergeAvailableSpeedCalls();
    const daysArg = speedRangeDays === 'all' ? 'all' : Number(speedRangeDays);
    const groups = typeof summarizeSpeedByModel === 'function'
      ? summarizeSpeedByModel(mergedCalls, {
        days: daysArg,
        origin: speedOriginFilter,
        metric: speedMetric,
        cascadeModelConfigs: state.cascadeModelConfigs || []
      })
      : [];
    lastSpeedGroups = groups;

    renderSpeedBarChart(groups);

    if (!selectedSpeedExactModelId || !groups.some(g => g.modelExactId === selectedSpeedExactModelId)) {
      selectedSpeedExactModelId = groups[0]?.modelExactId || null;
    }
    const chosenGroup = groups.find(g => g.modelExactId === selectedSpeedExactModelId) || null;
    const speedDropLabel = el('speed-model-dropdown-label');
    if (speedDropLabel) {
      if (chosenGroup) {
        const effStr = chosenGroup.effort ? ` (${formatEffortZh(chosenGroup.effort)})` : '';
        speedDropLabel.textContent = `${chosenGroup.productLabel}${effStr}`;
      } else {
        speedDropLabel.textContent = t('speed.lineNoModel');
      }
    }

    if (!speedModelDropdownCtrl && typeof initDropdownController === 'function' && el('speed-model-dropdown-wrap')) {
      speedModelDropdownCtrl = initDropdownController({
        wrapId: 'speed-model-dropdown-wrap',
        triggerId: 'speed-model-dropdown-trigger',
        labelId: 'speed-model-dropdown-label',
        menuId: 'speed-model-dropdown-menu',
        emptyLabel: () => t('speed.lineNoModel'),
        searchPlaceholder: () => t('dropdown.speedSearch'),
        emptyText: () => t('dropdown.speedEmpty'),
        getSelectedValue: () => selectedSpeedExactModelId || '',
        onSelect: (opt) => {
          const val = opt?.value || '';
          if (!val) return;
          selectedSpeedExactModelId = val;
          renderSpeedComparisonTab();
        },
        getOptions: () => lastSpeedGroups.map(g => {
          const effStr = g.effort ? ` (${formatEffortZh(g.effort)})` : '';
          return {
            value: g.modelExactId,
            label: `${g.productLabel}${effStr}`,
            displayRight: t('speed.samples', { n: g.count })
          };
        })
      });
    } else if (speedModelDropdownCtrl && typeof speedModelDropdownCtrl.refresh === 'function') {
      speedModelDropdownCtrl.refresh();
    }

    renderSpeedLineChart(chosenGroup);
  }

  const SPEED_RANGE_MAP = { 'speed-range-7d': '7', 'speed-range-30d': '30', 'speed-range-all': 'all' };
  const SPEED_ORIGIN_MAP = { 'speed-origin-all': 'all', 'speed-origin-chat': 'chat' };
  const SPEED_METRIC_MAP = { 'speed-metric-tps': 'tps', 'speed-metric-ttft': 'ttft', 'speed-metric-duration': 'duration' };

  function bindSpeedFilterGroup(map, onPick) {
    const ids = Object.keys(map);
    ids.forEach(id => {
      el(id)?.addEventListener('click', () => {
        const val = map[id];
        onPick(val);
        ids.forEach(k => setPillActive(el(k), map[k] === val));
        renderSpeedComparisonTab();
      });
    });
  }

  bindSpeedFilterGroup(SPEED_RANGE_MAP, v => { speedRangeDays = v; });
  bindSpeedFilterGroup(SPEED_ORIGIN_MAP, v => { speedOriginFilter = v; });
  bindSpeedFilterGroup(SPEED_METRIC_MAP, v => { speedMetric = v; });

  const networkCard = el('network-settings-card');
  const networkEnabled = el('network-enabled');
  const networkAddress = el('network-address');
  const networkBadge = el('network-settings-badge');
  const networkSave = el('network-save');
  const networkRestart = el('network-restart');
  const networkResult = el('network-result');
  let savedNetworkSettings = null;
  let networkSaving = false;
  let networkRestarting = false;

  function renderNetworkSettings() {
    if (!networkCard) return;
    networkCard.hidden = Boolean(getRemoteSshMeta());
    if (!savedNetworkSettings) return;
    const enabled = networkEnabled.getAttribute('aria-checked') === 'true';
    const dirty = enabled !== savedNetworkSettings.enabled || networkAddress.value.trim() !== savedNetworkSettings.url;
    const pending = savedNetworkSettings.restartRequired;
    networkEnabled.disabled = networkSaving || networkRestarting;
    networkAddress.disabled = networkSaving || networkRestarting || !enabled;
    networkSave.disabled = networkSaving || networkRestarting || !dirty;
    networkRestart.hidden = dirty || !pending;
    networkRestart.disabled = networkSaving || networkRestarting || dirty || !pending;
    let status = savedNetworkSettings.enabled ? 'on' : 'off';
    if (pending) status = 'pending';
    if (dirty) status = 'unsaved';
    networkBadge.textContent = t(`network.${status}`);
    networkBadge.className = `key-pill ${dirty || pending ? 'pill-warn' : savedNetworkSettings.enabled ? 'pill-ok' : 'pill-muted'}`;
  }

  function showNetworkResult(text) {
    networkResult.textContent = text;
    networkResult.hidden = false;
  }

  async function refreshNetworkSettings() {
    if (!networkCard || getRemoteSshMeta()) return;
    const apiFn = typeof window !== 'undefined' ? window.contextMeterAPI?.networkSettings : null;
    if (typeof apiFn !== 'function') {
      if (networkBadge) networkBadge.textContent = t('mod.readFail');
      showNetworkResult(t('msg.noHostBridge'));
      return;
    }
    try {
      const res = await apiFn();
      if (!res?.ok) throw new Error(res?.error || t('mod.readFail'));
      savedNetworkSettings = res.data;
      networkEnabled.setAttribute('aria-checked', String(res.data.enabled));
      networkEnabled.dataset.checked = String(res.data.enabled);
      networkAddress.value = res.data.url;
      renderNetworkSettings();
    } catch (error) {
      networkBadge.textContent = t('mod.readFail');
      showNetworkResult(error?.message || t('mod.readFail'));
    }
  }

  networkEnabled?.addEventListener('click', () => {
    const enabled = networkEnabled.getAttribute('aria-checked') !== 'true';
    networkEnabled.setAttribute('aria-checked', String(enabled));
    networkEnabled.dataset.checked = String(enabled);
    renderNetworkSettings();
  });
  networkAddress?.addEventListener('input', renderNetworkSettings);
  networkSave?.addEventListener('click', async () => {
    const apiFn = typeof window !== 'undefined' ? window.contextMeterAPI?.networkSettings : null;
    if (typeof apiFn !== 'function') {
      showNetworkResult(t('msg.noHostBridge'));
      return;
    }
    networkSaving = true;
    renderNetworkSettings();
    try {
      const res = await apiFn({
        enabled: networkEnabled.getAttribute('aria-checked') === 'true',
        url: networkAddress.value
      });
      if (!res?.ok) throw new Error(res?.error || t('msg.saveFail'));
      savedNetworkSettings = res.data;
      networkAddress.value = res.data.url;
      showNetworkResult(t(res.data.restartRequired ? 'network.savedPending' : 'network.saved'));
    } catch (error) {
      showNetworkResult(error?.message || t('msg.saveFail'));
    } finally {
      networkSaving = false;
      renderNetworkSettings();
    }
  });
  networkRestart?.addEventListener('click', async () => {
    if (networkRestarting) return;
    networkRestarting = true;
    renderNetworkSettings();
    try {
      const res = await invokeRestartHostApi();
      if (!res?.ok || res.supported === false) {
        networkRestarting = false;
        renderNetworkSettings();
        showNetworkResult(res?.error || t('msg.noHostBridge'));
      }
    } catch (error) {
      networkRestarting = false;
      renderNetworkSettings();
      showNetworkResult(error?.message || t('msg.noHostBridge'));
    }
  });
  renderNetworkSettings();
  void refreshNetworkSettings();

  // -------------------------------------------------------------
  // 模块 1.2: 防休眠与熄屏策略（即时生效，无需重启）
  // -------------------------------------------------------------
  const sleepBlockerCard = el('sleep-blocker-card');
  const sleepBlockerToggle = el('btn-toggle-keep-display-awake');
  const sleepBlockerBadge = el('sleep-blocker-badge');
  const sleepBlockerStatusNote = el('sleep-blocker-status-note');
  let sleepBlockerState = {
    keepDisplayAwake: false,
    mode: 'prevent-app-suspension',
    nativeKeepAwakeActive: false,
    activeBlockerType: null,
    patched: true,
  };
  let sleepBlockerLoaded = false;
  let sleepBlockerSaving = false;
  let sleepBlockerErrorText = '';

  function renderSleepBlockerSettings() {
    if (!sleepBlockerCard) return;
    const isRemote = Boolean(getRemoteSshMeta());
    sleepBlockerCard.hidden = isRemote;
    if (isRemote) return;

    const keepDisplayAwake = Boolean(sleepBlockerState.keepDisplayAwake);
    if (sleepBlockerToggle) {
      sleepBlockerToggle.setAttribute('aria-checked', String(keepDisplayAwake));
      sleepBlockerToggle.setAttribute('data-checked', String(keepDisplayAwake));
      if (sleepBlockerToggle.dataset) sleepBlockerToggle.dataset.checked = String(keepDisplayAwake);
      sleepBlockerToggle.disabled = sleepBlockerSaving || !sleepBlockerLoaded;
    }
    if (sleepBlockerBadge) {
      if (sleepBlockerErrorText && !sleepBlockerLoaded) {
        sleepBlockerBadge.textContent = t('mod.readFail');
        sleepBlockerBadge.className = 'key-pill pill-muted';
      } else if (keepDisplayAwake) {
        sleepBlockerBadge.textContent = t('sleepBlocker.badgeKeepAwake');
        sleepBlockerBadge.className = 'key-pill pill-warn';
      } else {
        sleepBlockerBadge.textContent = t('sleepBlocker.badgeAllowSleep');
        sleepBlockerBadge.className = 'key-pill pill-ok';
      }
    }
    if (sleepBlockerStatusNote) {
      if (sleepBlockerErrorText) {
        sleepBlockerStatusNote.textContent = sleepBlockerErrorText;
      } else if (!sleepBlockerLoaded) {
        sleepBlockerStatusNote.textContent = t('settings.common.reading');
      } else if (sleepBlockerState.patched === false) {
        sleepBlockerStatusNote.textContent = t('sleepBlocker.statusUnpatched');
      } else if (sleepBlockerState.nativeKeepAwakeActive) {
        sleepBlockerStatusNote.textContent = keepDisplayAwake
          ? t('sleepBlocker.statusActiveKeep')
          : t('sleepBlocker.statusActiveAllow');
      } else {
        sleepBlockerStatusNote.textContent = t('sleepBlocker.statusNativeOff');
      }
    }
  }

  async function refreshSleepBlockerSettings() {
    if (!sleepBlockerCard) return;
    if (getRemoteSshMeta()) {
      renderSleepBlockerSettings();
      return;
    }
    const apiFn = typeof window !== 'undefined' ? window.contextMeterAPI?.sleepBlockerSettings : null;
    if (typeof apiFn !== 'function') {
      sleepBlockerLoaded = false;
      sleepBlockerErrorText = t('msg.noHostBridge');
      renderSleepBlockerSettings();
      return;
    }
    try {
      const res = await apiFn();
      if (!res?.ok || !res.data) throw new Error(res?.error || t('mod.readFail'));
      sleepBlockerState = {
        keepDisplayAwake: res.data.keepDisplayAwake === true,
        mode: res.data.mode || (res.data.keepDisplayAwake ? 'prevent-display-sleep' : 'prevent-app-suspension'),
        nativeKeepAwakeActive: res.data.nativeKeepAwakeActive === true,
        activeBlockerType: res.data.activeBlockerType || null,
        patched: res.data.patched !== false,
      };
      sleepBlockerLoaded = true;
      sleepBlockerErrorText = '';
      renderSleepBlockerSettings();
    } catch (error) {
      sleepBlockerErrorText = error?.message || t('mod.readFail');
      renderSleepBlockerSettings();
    }
  }

  sleepBlockerToggle?.addEventListener('click', async () => {
    if (sleepBlockerSaving || !sleepBlockerLoaded) return;
    const apiFn = typeof window !== 'undefined' ? window.contextMeterAPI?.sleepBlockerSettings : null;
    if (typeof apiFn !== 'function') {
      sleepBlockerErrorText = t('msg.noHostBridge');
      renderSleepBlockerSettings();
      return;
    }
    const nextKeepDisplayAwake = !sleepBlockerState.keepDisplayAwake;
    sleepBlockerSaving = true;
    sleepBlockerErrorText = '';
    renderSleepBlockerSettings();
    try {
      const res = await apiFn({ keepDisplayAwake: nextKeepDisplayAwake });
      if (!res?.ok || !res.data) throw new Error(res?.error || t('msg.saveFail'));
      sleepBlockerState = {
        keepDisplayAwake: res.data.keepDisplayAwake === true,
        mode: res.data.mode || (res.data.keepDisplayAwake ? 'prevent-display-sleep' : 'prevent-app-suspension'),
        nativeKeepAwakeActive: res.data.nativeKeepAwakeActive === true,
        activeBlockerType: res.data.activeBlockerType || null,
        patched: res.data.patched !== false,
      };
      sleepBlockerLoaded = true;
    } catch (error) {
      sleepBlockerErrorText = error?.message || t('msg.saveFail');
    } finally {
      sleepBlockerSaving = false;
      renderSleepBlockerSettings();
    }
  });
  renderSleepBlockerSettings();
  void refreshSleepBlockerSettings();

  // -------------------------------------------------------------
  // 模块 1.5: 插件面板语言 (Context Meter) 与客户端语言 (Antigravity)
  // -------------------------------------------------------------
  const panelLangBtns = {
    'zh-CN': el('btn-panel-lang-zh-CN'),
    'zh-TW': el('btn-panel-lang-zh-TW'),
    en: el('btn-panel-lang-en')
  };
  const panelTopLangBtns = {
    'zh-CN': el('btn-top-lang-zh-CN'),
    'zh-TW': el('btn-top-lang-zh-TW'),
    en: el('btn-top-lang-en')
  };
  const panelLangSaveBadge = el('panel-lang-save-badge');
  const btnClientLangZhCn = el('btn-client-lang-zh-CN');
  const btnClientLangEn = el('btn-client-lang-en');

  function syncPanelLanguageButtons(lang) {
    const normalized = normalizePanelLanguage(lang);
    for (const [k, btn] of Object.entries(panelLangBtns)) {
      if (!btn) continue;
      const active = k === normalized;
      if (active) addClass(btn, 'active');
      else removeClass(btn, 'active');
      btn.setAttribute?.('aria-pressed', String(active));
    }
    for (const [k, btn] of Object.entries(panelTopLangBtns)) {
      if (!btn) continue;
      const active = k === normalized;
      if (active) addClass(btn, 'active');
      else removeClass(btn, 'active');
      btn.setAttribute?.('aria-pressed', String(active));
      btn.setAttribute?.('aria-selected', String(active));
    }
  }

  function syncClientLanguageButtons() {
    if (btnClientLangZhCn) {
      if (currentChineseEnabled) addClass(btnClientLangZhCn, 'active');
      else removeClass(btnClientLangZhCn, 'active');
      btnClientLangZhCn.setAttribute?.('aria-pressed', String(currentChineseEnabled));
    }
    if (btnClientLangEn) {
      if (!currentChineseEnabled) addClass(btnClientLangEn, 'active');
      else removeClass(btnClientLangEn, 'active');
      btnClientLangEn.setAttribute?.('aria-pressed', String(!currentChineseEnabled));
    }
  }

  async function applyPanelLanguage(lang, opts = {}) {
    const nextLang = normalizePanelLanguage(lang);
    const persist = opts.persist !== false;
    setPanelLanguageInternal(nextLang);
    syncPanelLanguageButtons(nextLang);
    applyStaticPanelTranslations(shadow);
    renderNetworkSettings();
    try { renderSleepBlockerSettings(); } catch {}

    try {
      if (colorDrawerArrow && colorDrawerBody) {
        const open = colorDrawerBody.style.display === 'block';
        colorDrawerArrow.textContent = open ? t('drawer.colors.collapse') : t('drawer.colors.expand');
      }
      if (tokenColorDrawerArrow && tokenColorDrawerBody) {
        const open = tokenColorDrawerBody.style.display === 'block';
        tokenColorDrawerArrow.textContent = open ? t('drawer.colors.collapse') : t('drawer.colors.expand');
      }
      const btnPlanDet = el('btn-plan-detail-toggle');
      if (btnPlanDet) {
        btnPlanDet.textContent = planDetailExpanded ? t('plan.detail.toggleClose') : t('plan.detail.toggleOpen');
      }
    } catch {}
    try { if (typeof applyTheme === 'function') applyTheme(); } catch {}
    try { renderVersionSyncBanner(); } catch {}
    try { renderSshRemoteContextBanners(); } catch {}
    try { render(); } catch {}
    try { renderSpeedComparisonTab(); } catch {}
    try { renderCliUnlockState(currentCliUnlockStatus); } catch {}
    try { renderHakimiUpgradeState(currentHakimiUpgradeState); } catch {}
    try { renderHakimiIconState(currentHakimiIconState); } catch {}
    try { if (typeof syncCodeBlockRunButtons === 'function') syncCodeBlockRunButtons(); } catch {}
    try { if (typeof syncModelVisibilityPanels === 'function') syncModelVisibilityPanels(); } catch {}
    try { if (typeof renderConvActionSettingsUI === 'function') renderConvActionSettingsUI(); } catch {}
    try { if (typeof renderQuotaCycleSettingsUI === 'function') renderQuotaCycleSettingsUI(); } catch {}
    try { if (typeof renderQuotaCycleCard === 'function') renderQuotaCycleCard(); } catch {}
    try {
      if (typeof renderPlanDetail === 'function' && ANTIGRAVITY_TOKEN_DATA?.planStatus) {
        renderPlanDetail(ANTIGRAVITY_TOKEN_DATA.planStatus);
      }
    } catch {}
    try {
      if (isChineseExpanded || isContextSettingsView) {
        void refreshModulesDisplay();
      }
      if (isContextSettingsView) {
        void refreshCliUnlockDisplay();
        void refreshHakimiUpgradeStatus();
        void refreshHakimiIconStatus();
        void refreshSleepBlockerSettings();
        if (typeof refreshAccountsStatus === 'function') void refreshAccountsStatus({ silent: true });
      }
    } catch {}
    try {
      if (typeof applyTokenHistoryPayload === 'function' && ANTIGRAVITY_TOKEN_DATA) {
        applyTokenHistoryPayload(ANTIGRAVITY_TOKEN_DATA);
      }
    } catch {}
    try {
      if (typeof quotaShadow !== 'undefined' && quotaShadow) {
        applyStaticPanelTranslations(quotaShadow);
      }
      if (typeof shortcutsShadow !== 'undefined' && shortcutsShadow) {
        applyStaticPanelTranslations(shortcutsShadow);
      }
      if (typeof accountsShadow !== 'undefined' && accountsShadow) {
        applyStaticPanelTranslations(accountsShadow);
      }
      if (typeof renderModelQuota === 'function') {
        renderModelQuota(true);
      }
      if (typeof renderAccountsUI === 'function') {
        renderAccountsUI();
      }
      if (typeof renderModelShortcutsPopover === 'function' && typeof shortcutsPopoverOpen !== 'undefined' && shortcutsPopoverOpen) {
        renderModelShortcutsPopover();
      }
    } catch {}

    if (persist) {
      userActionSeq++;
      try { localStorage?.setItem('ag_panel_language', nextLang); } catch {}
      const res = await saveSettingsPayloadBridge({
        panelLanguage: nextLang,
        uiPreferences: { panelLanguage: nextLang }
      });
      if (panelLangSaveBadge) {
        panelLangSaveBadge.textContent = res?.ok ? t('settings.panelLang.saved') : t('settings.panelLang.saveLocal');
        panelLangSaveBadge.className = `key-pill ${res?.ok ? 'pill-ok' : 'pill-warn'}`;
        panelLangSaveBadge.hidden = false;
      }
    }
  }

  function setPanelLanguageInternal(lang) {
    currentPanelLanguage = normalizePanelLanguage(lang);
  }

  for (const [langCode, btn] of Object.entries(panelLangBtns)) {
    btn?.addEventListener('click', () => {
      void applyPanelLanguage(langCode, { persist: true });
    });
  }

  for (const [langCode, btn] of Object.entries(panelTopLangBtns)) {
    btn?.addEventListener('click', () => {
      void applyPanelLanguage(langCode, { persist: true });
    });
  }

  // 模块 2: 客户端界面汉化 (AntigravityChinese)
  // -------------------------------------------------------------
  const btnToggleChinese = el('btn-toggle-chinese');
  const chineseDrawerBody = el('chinese-drawer-body');
  const chineseDrawerArrow = el('chinese-drawer-arrow');
  const chineseBadge = el('chinese-badge');
  const chineseStatusDesc = el('chinese-status-desc');
  const btnToggleChineseModule = el('btn-toggle-chinese-module');

  let isChineseExpanded = false;
  let currentChineseEnabled = false;

  btnToggleChinese?.addEventListener('click', () => {
    isChineseExpanded = !isChineseExpanded;
    if (chineseDrawerBody) chineseDrawerBody.style.display = isChineseExpanded ? 'block' : 'none';
    if (chineseDrawerArrow) chineseDrawerArrow.textContent = isChineseExpanded ? t('drawer.collapse') : t('drawer.expand');
    btnToggleChinese?.setAttribute('aria-expanded', String(isChineseExpanded));
    if (isChineseExpanded) {
      void refreshModulesDisplay();
    }
  });

  const btnClientLangRestart = el('btn-client-lang-restart');
  const clientLangResultBox = el('client-lang-result');
  const clientLangResultText = el('client-lang-result-text');

  function showClientLangResult(ok, message) {
    if (!clientLangResultBox || !clientLangResultText) return;
    clientLangResultBox.style.display = 'block';
    clientLangResultBox.className = `unlock-result-box ${ok ? 'result-success' : 'result-error'}`;
    clientLangResultText.textContent = message;
  }

  btnClientLangRestart?.addEventListener('click', openClientRestartConfirmFlow);

  let lastVersionSyncState = null;

  function renderVersionSyncBanner(vs = lastVersionSyncState) {
    const banner = el('version-sync-banner');
    const textEl = el('version-sync-text');
    if (!banner || !textEl) return;
    if (vs && vs.outdated && !vs.hakimiAhead && vs.officialVersion && vs.hakimiVersion) {
      textEl.textContent = t('versionSync.mismatch', {
        officialVer: vs.officialVersion,
        hakimiVer: vs.hakimiVersion
      });
      banner.hidden = false;
    } else {
      textEl.textContent = '';
      banner.hidden = true;
    }
  }

  async function refreshModulesDisplay() {
    try {
      const res = await invokeModulesApi('status');
      if (!res || !res.ok || !res.data) {
        const errMsg = (res && res.error) ? translateBackendText(res.error) : t('msg.unknownErr');
        if (chineseBadge) {
          chineseBadge.textContent = t('mod.readFail');
          chineseBadge.className = 'key-pill pill-danger';
        }
        if (chineseStatusDesc) {
          chineseStatusDesc.textContent = t('mod.zh.failDetect', { err: errMsg });
        }
        return;
      }
      lastVersionSyncState = res.versionSync || null;
      renderVersionSyncBanner(lastVersionSyncState);
      const cfg = res.data;

      currentChineseEnabled = Boolean(cfg.modules?.chinese?.enabled);
      // 判定宿主界面是否已翻译：定向检查系统导航、活动栏、菜单及操作按钮等固有系统壳层（排除用户消息内容区域）
      const isDomTranslated = (() => {
        if (typeof window.__AGY_I18N_DATA__ !== 'undefined' || typeof window.__AGY_TRANSLATE_EL__ !== 'undefined') {
          return true;
        }
        try {
          const systemContainers = document.querySelectorAll(
            "div[role='navigation'], nav, header, [role='banner'], aside, [data-testid*='sidebar'], [data-testid*='navigation'], [class*='@container/titlebar'], .monaco-workbench, .activitybar"
          );
          const systemKeywords = ['新建对话', '新建会话', '新建', '设置', '账户', '项目', '关于', '帮助', '工作区', '管理', '自定义扩展', '资源管理器', '活动栏'];
          for (let i = 0; i < systemContainers.length; i++) {
            const container = systemContainers[i];
            if (container.closest && container.closest('.chat-session, .conversation-view, .monaco-list-row, .markdown, [data-testid*="chat"], [data-testid*="message"]')) {
              continue; // 严格排除用户聊天内容区
            }
            const labeledNodes = container.querySelectorAll ? container.querySelectorAll('button, a, [role="button"], [aria-label], [title], span') : [];
            for (let j = 0; j < Math.min(labeledNodes.length, 40); j++) {
              const node = labeledNodes[j];
              const label = (node.getAttribute && (node.getAttribute('aria-label') || node.getAttribute('title'))) || '';
              if (label && systemKeywords.some(kw => label.includes(kw))) return true;
              const text = (node.textContent || '').trim();
              if (text && systemKeywords.some(kw => text.includes(kw))) return true;
            }
            const txt = container.innerText || '';
            if (systemKeywords.some(kw => txt.includes(kw))) return true;
          }
          const nav = document.querySelector("div[role='navigation'], nav");
          if (nav && nav.innerText && systemKeywords.some(kw => nav.innerText.includes(kw))) {
            return true;
          }
        } catch {}
        return false;
      })();
      const disk = res.disk || {};

      if (chineseBadge) {
        if (!currentChineseEnabled) {
          if (isDomTranslated) {
            chineseBadge.textContent = t('mod.zh.badgeRestartEn');
            chineseBadge.className = 'key-pill pill-warn';
          } else {
            chineseBadge.textContent = disk.chinese ? t('mod.zh.badgeOffReady') : t('mod.zh.badgeNotInstalled');
            chineseBadge.className = 'key-pill pill-muted';
          }
        } else if (isDomTranslated) {
          chineseBadge.textContent = t('mod.zh.badgeActive');
          chineseBadge.className = 'key-pill pill-ok';
        } else if (!disk.chinese) {
          chineseBadge.textContent = t('mod.zh.badgeNotInjected');
          chineseBadge.className = 'key-pill pill-danger';
        } else {
          chineseBadge.textContent = t('mod.zh.badgePendingRestart');
          chineseBadge.className = 'key-pill pill-warn';
        }
      }
      if (chineseStatusDesc) {
        if (!currentChineseEnabled) {
          if (isDomTranslated) {
            chineseStatusDesc.textContent = t('mod.zh.descRestartEn');
          } else {
            chineseStatusDesc.textContent = disk.chinese
              ? t('mod.zh.descOffReady')
              : t('mod.zh.descOffNotInstalled');
          }
        } else if (isDomTranslated) {
          chineseStatusDesc.textContent = t('mod.zh.descActive');
        } else if (!disk.chinese) {
          chineseStatusDesc.textContent = t('mod.zh.descNeedInject');
        } else {
          chineseStatusDesc.textContent = t('mod.zh.descPendingRestart');
        }
      }
      if (btnToggleChineseModule) {
        btnToggleChineseModule.textContent = currentChineseEnabled ? t('mod.zh.btnDisable') : t('mod.zh.btnEnable');
      }
      syncClientLanguageButtons();
    } catch (err) {
      const errMsg = err?.message || String(err);
      if (chineseBadge) {
        chineseBadge.textContent = t('mod.readErr');
        chineseBadge.className = 'key-pill pill-danger';
      }
      if (chineseStatusDesc) {
        chineseStatusDesc.textContent = t('mod.zh.errDetect', { err: errMsg });
      }
    }
  }

  async function setClientLanguageTarget(wantChinese) {
    if (Boolean(wantChinese) === Boolean(currentChineseEnabled)) return;
    if (btnToggleChineseModule) {
      btnToggleChineseModule.disabled = true;
      btnToggleChineseModule.textContent = t('mod.processing');
    }
    try {
      const res = await invokeModulesApi('toggle', 'chinese', Boolean(wantChinese), {
        language: wantChinese ? 'zh-CN' : 'en'
      });
      if (!res || !res.ok) {
        showClientLangResult(false, translateBackendText(res?.error) || t('mod.zh.toggleFail'));
      } else {
        needsRestartAfterApply = true;
        if (btnClientLangRestart) btnClientLangRestart.hidden = false;
        showClientLangResult(true, t('msg.appliedRestart'));
      }
      await refreshModulesDisplay();
    } catch (e) {
      showClientLangResult(false, `${t('mod.zh.toggleFail')}: ${e.message}`);
    } finally {
      if (btnToggleChineseModule) {
        btnToggleChineseModule.disabled = false;
        btnToggleChineseModule.textContent = currentChineseEnabled ? t('mod.zh.btnDisable') : t('mod.zh.btnEnable');
      }
    }
  }

  btnClientLangZhCn?.addEventListener('click', () => {
    void setClientLanguageTarget(true);
  });
  btnClientLangEn?.addEventListener('click', () => {
    void setClientLanguageTarget(false);
  });

  btnToggleChineseModule?.addEventListener('click', () => {
    void setClientLanguageTarget(!currentChineseEnabled);
  });

  const cliUnlockBadge = el('cli-unlock-badge');
  const cliUnlockMeta = el('cli-unlock-meta');
  const btnCliUnlockApply = el('btn-cli-unlock-apply');
  const btnCliUnlockRefresh = el('btn-cli-unlock-refresh');
  const cliUnlockResultBox = el('cli-unlock-result');
  const cliUnlockResultText = el('cli-unlock-result-text');

  let currentCliUnlockStatus = null;
  let isCliUnlockBusy = false;

  async function invokeCliUnlockApi(action, opts = {}) {
    if (action === 'status' && window.contextMeterAPI?.getCliUnlockStatus) {
      return await window.contextMeterAPI.getCliUnlockStatus(opts);
    }
    if (action === 'apply' && window.contextMeterAPI?.applyCliUnlock) {
      return await window.contextMeterAPI.applyCliUnlock(opts);
    }
    return { ok: false, error: t('models.err.noApplyBridge'), unavailable: true };
  }

  function renderCliUnlockState(res = currentCliUnlockStatus) {
    if (!cliUnlockBadge || !cliUnlockMeta) return;
    if (!res || !res.ok || !res.data) {
      cliUnlockBadge.textContent = t('status.badge.unavailable');
      cliUnlockBadge.className = 'key-pill pill-muted';
      cliUnlockMeta.textContent = res?.error ? translateBackendText(res.error) : '—';
      if (btnCliUnlockApply) btnCliUnlockApply.disabled = true;
      return;
    }

    const d = res.data;
    const region = d.regionUnlock && d.regionUnlock.status && d.regionUnlock.status !== 'missing'
      ? d.regionUnlock
      : null;
    const patchedCount = region && region.status === 'patched' ? 1 : 0;
    const totalCount = region ? 1 : 0;

    if (d.status === 'patched') {
      cliUnlockBadge.textContent = t('settings.cliUnlock.patched', { ok: patchedCount || 1, total: totalCount || 1 });
      cliUnlockBadge.className = 'key-pill pill-ok';
    } else if (d.status === 'partial') {
      cliUnlockBadge.textContent = t('settings.cliUnlock.partial');
      cliUnlockBadge.className = 'key-pill pill-warn';
    } else if (d.status === 'not_found') {
      cliUnlockBadge.textContent = t('settings.cliUnlock.notFound');
      cliUnlockBadge.className = 'key-pill pill-muted';
    } else if (d.status === 'unsupported') {
      cliUnlockBadge.textContent = t('settings.cliUnlock.unsupported');
      cliUnlockBadge.className = 'key-pill pill-danger';
    } else {
      cliUnlockBadge.textContent = t('settings.cliUnlock.unpatched');
      cliUnlockBadge.className = 'key-pill pill-muted';
    }

    const metaParts = [];
    if (d.realPath || d.binaryPath) {
      metaParts.push(t('settings.cliUnlock.metaPath', { path: d.realPath || d.binaryPath }));
    } else if (d.message) {
      metaParts.push(translateBackendText(d.message));
    }
    if (Array.isArray(d.brokenSymlinks) && d.brokenSymlinks.length > 0) {
      metaParts.push(t('settings.cliUnlock.brokenLinks', {
        paths: d.brokenSymlinks.map(s => s.path).join(', ')
      }));
    }
    cliUnlockMeta.textContent = metaParts.join(' · ') || '—';

    if (btnCliUnlockApply) {
      const blocked = d.status === 'not_found' || d.status === 'unsupported' || d.status === 'partial';
      btnCliUnlockApply.disabled = isCliUnlockBusy || blocked;
      btnCliUnlockApply.textContent = isCliUnlockBusy ? t('settings.cliUnlock.busy') : t('settings.cliUnlock.applyBtn');
    }
  }

  async function refreshCliUnlockDisplay(opts = {}) {
    try {
      const res = await invokeCliUnlockApi('status', opts);
      currentCliUnlockStatus = res;
      renderCliUnlockState(res);
      return res;
    } catch (err) {
      const fallback = { ok: false, error: err?.message || t('msg.unknownErr') };
      currentCliUnlockStatus = fallback;
      renderCliUnlockState(fallback);
      return fallback;
    }
  }

  btnCliUnlockRefresh?.addEventListener('click', () => {
    void refreshCliUnlockDisplay();
  });

  btnCliUnlockApply?.addEventListener('click', async () => {
    if (isCliUnlockBusy) return;
    isCliUnlockBusy = true;
    renderCliUnlockState(currentCliUnlockStatus);
    if (cliUnlockResultBox) cliUnlockResultBox.style.display = 'none';
    try {
      const res = await invokeCliUnlockApi('apply', {});
      if (!res || !res.ok) {
        if (cliUnlockResultBox && cliUnlockResultText) {
          cliUnlockResultBox.className = 'unlock-result-box result-error';
          cliUnlockResultBox.style.display = 'block';
          cliUnlockResultText.textContent = buildFriendlyWriteError(res?.error);
        }
      } else {
        if (cliUnlockResultBox && cliUnlockResultText) {
          cliUnlockResultBox.className = 'unlock-result-box result-success';
          cliUnlockResultBox.style.display = 'block';
          cliUnlockResultText.textContent = res.message || t('msg.applied');
        }
      }
      await refreshCliUnlockDisplay();
    } catch (err) {
      if (cliUnlockResultBox && cliUnlockResultText) {
        cliUnlockResultBox.className = 'unlock-result-box result-error';
        cliUnlockResultBox.style.display = 'block';
        cliUnlockResultText.textContent = buildFriendlyWriteError(err?.message);
      }
    } finally {
      isCliUnlockBusy = false;
      renderCliUnlockState(currentCliUnlockStatus);
    }
  });

  // -------------------------------------------------------------
  // 模块 2.5: 哈基米双源自更新（官方反重力 + GitHub main）
  // -------------------------------------------------------------
  const btnTopbarUpgrade = el('btn-topbar-upgrade');
  const hakimiUpgradeCard = el('hakimi-upgrade-card');
  const hakimiUpgradeBadge = el('hakimi-upgrade-badge');
  const hakimiUpgradeMeta = el('hakimi-upgrade-meta');
  const hakimiUpgradeDiag = el('hakimi-upgrade-diag');
  const hakimiUpgradeDiagTitle = el('hakimi-upgrade-diag-title');
  const hakimiUpgradeDiagBody = el('hakimi-upgrade-diag-body');
  const btnHakimiUpgradeOfficialOnly = el('btn-hakimi-upgrade-official-only');
  const btnHakimiUpgradeInstall = el('btn-hakimi-upgrade-install');
  const btnHakimiUpgradeSync = el('btn-hakimi-upgrade-sync');
  const btnHakimiUpgradeForceMain = el('btn-hakimi-upgrade-force-main');
  const btnHakimiUpgradeCopyDiag = el('btn-hakimi-upgrade-copy-diag');
  const hakimiUpgradeResultBox = el('hakimi-upgrade-result');
  const hakimiUpgradeResultText = el('hakimi-upgrade-result-text');
  const hakimiUpgradeModal = el('hakimi-upgrade-modal');
  const modalUpgradeBody = el('modal-upgrade-body');
  const modalUpgradeFeedback = el('modal-upgrade-feedback');
  const btnModalUpgradeCancel = el('btn-modal-upgrade-cancel');
  const btnModalUpgradeConfirm = el('btn-modal-upgrade-confirm');

  let officialOnlyUpgradeNotice = window.__AGContextMeterSettings?.uiPreferences?.officialOnlyUpgradeNotice === true;
  let currentHakimiUpgradeState = null;
  let isHakimiUpgradeSyncBusy = false;
  let isHakimiUpgradeInstallBusy = false;
  let unsubscribeHakimiUpgradeChanged = null;

  function formatHakimiUpgradeSummary(st = currentHakimiUpgradeState) {
    const staged = st?.staged;
    if (!staged) return t('upgrade.topbarTipFallback');
    const agFrom = st?.installed?.antigravityVersion || '?';
    const agTo = staged.targetAntigravityVersion || agFrom;
    const cFrom = st?.installed?.hakimiCommitShort || 'local';
    const cTo = staged.targetHakimiCommitShort || (staged.targetHakimiCommit ? staged.targetHakimiCommit.slice(0, 7) : 'latest');
    if (staged.antigravityChanged && staged.hakimiChanged) {
      return t('upgrade.readySummary.both', { agFrom, agTo, cFrom, cTo });
    }
    if (staged.antigravityChanged) {
      return t('upgrade.readySummary.agOnly', { agFrom, agTo });
    }
    return t('upgrade.readySummary.hakimiOnly', { cFrom, cTo, agTo });
  }

  function showHakimiUpgradeResult(ok, msg) {
    if (!hakimiUpgradeResultBox || !hakimiUpgradeResultText) return;
    if (!msg) {
      hakimiUpgradeResultBox.style.display = 'none';
      return;
    }
    hakimiUpgradeResultBox.className = `unlock-result-box ${ok ? 'result-success' : 'result-error'}`;
    hakimiUpgradeResultBox.style.display = 'block';
    hakimiUpgradeResultText.textContent = msg;
  }

  function renderHakimiUpgradeState(st = currentHakimiUpgradeState) {
    const isRemote = Boolean(typeof getRemoteSshMeta === 'function' && getRemoteSshMeta());
    const hasUpgradeBridge = Boolean(
      typeof window !== 'undefined' && typeof window.contextMeterAPI?.getHakimiUpgradeStatus === 'function'
    );
    const prevTopbarHidden = btnTopbarUpgrade ? btnTopbarUpgrade.hidden : true;

    if (isRemote || !hasUpgradeBridge) {
      if (hakimiUpgradeCard) hakimiUpgradeCard.hidden = true;
      if (btnTopbarUpgrade) btnTopbarUpgrade.hidden = true;
      if (btnTopbarUpgrade && prevTopbarHidden !== btnTopbarUpgrade.hidden) {
        updateResponsiveLayout();
      }
      return;
    }

    if (hakimiUpgradeCard) hakimiUpgradeCard.hidden = false;

    const status = st?.status || 'idle';
    const isReady = Boolean(st && st.ok && st.supported !== false && status === 'ready' && st.staged);

    if (btnHakimiUpgradeOfficialOnly) {
      const checked = String(officialOnlyUpgradeNotice);
      btnHakimiUpgradeOfficialOnly.setAttribute('aria-checked', checked);
      btnHakimiUpgradeOfficialOnly.setAttribute('data-checked', checked);
    }

    if (btnTopbarUpgrade) {
      const showNotice = isReady && (!officialOnlyUpgradeNotice || st.staged.antigravityChanged === true);
      btnTopbarUpgrade.hidden = !showNotice;
      if (prevTopbarHidden !== btnTopbarUpgrade.hidden) {
        updateResponsiveLayout();
      }
    }

    if (hakimiUpgradeBadge) {
      if (!st || !st.ok) {
        hakimiUpgradeBadge.textContent = t('upgrade.badge.error');
        hakimiUpgradeBadge.className = 'key-pill pill-danger';
      } else if (status === 'unsupported') {
        hakimiUpgradeBadge.textContent = t('upgrade.badge.unsupported');
        hakimiUpgradeBadge.className = 'key-pill pill-muted';
      } else if (status === 'ready') {
        hakimiUpgradeBadge.textContent = t('upgrade.badge.ready');
        hakimiUpgradeBadge.className = 'key-pill pill-ok';
      } else if (status === 'checking') {
        hakimiUpgradeBadge.textContent = t('upgrade.badge.checking');
        hakimiUpgradeBadge.className = 'key-pill pill-warn';
      } else if (status === 'staging') {
        hakimiUpgradeBadge.textContent = t('upgrade.badge.staging');
        hakimiUpgradeBadge.className = 'key-pill pill-warn';
      } else if (status === 'incompatible') {
        hakimiUpgradeBadge.textContent = t('upgrade.badge.incompatible');
        hakimiUpgradeBadge.className = 'key-pill pill-warn';
      } else if (status === 'local_dev') {
        hakimiUpgradeBadge.textContent = t('upgrade.badge.localDev');
        hakimiUpgradeBadge.className = 'key-pill pill-muted';
      } else if (status === 'error') {
        hakimiUpgradeBadge.textContent = t('upgrade.badge.error');
        hakimiUpgradeBadge.className = 'key-pill pill-danger';
      } else {
        hakimiUpgradeBadge.textContent = t('upgrade.badge.idle');
        hakimiUpgradeBadge.className = 'key-pill pill-muted';
      }
    }

    if (hakimiUpgradeMeta) {
      if (!st || !st.ok) {
        hakimiUpgradeMeta.textContent = st?.error || '—';
      } else {
        const lines = [];
        const agVer = st.installed?.antigravityVersion || '?';
        const commitShort = st.installed?.hakimiCommitShort || 'local';
        lines.push(t('upgrade.meta.installed', { ag: agVer, commit: commitShort }));
        if (isReady) {
          lines.push(`✔ ${formatHakimiUpgradeSummary(st)}`);
        }
        const extras = [];
        if (st.cleanBaseCache?.version) {
          extras.push(t('upgrade.meta.cache', { ver: st.cleanBaseCache.version }));
        }
        if (st.lastCheckedAt) {
          const ts = typeof formatMonthDayTime === 'function' ? formatMonthDayTime(st.lastCheckedAt) : st.lastCheckedAt;
          if (ts) extras.push(t('upgrade.meta.checked', { time: ts }));
        }
        if (extras.length) lines.push(extras.join(' · '));
        if (status === 'local_dev') {
          lines.push(t('upgrade.meta.localDevNote'));
        }
        if (status === 'error' && st.lastError) {
          lines.push(st.lastError);
        }
        hakimiUpgradeMeta.textContent = lines.join('\n');
      }
    }

    const inc = st?.incompatible || null;
    if (hakimiUpgradeDiag && hakimiUpgradeDiagTitle && hakimiUpgradeDiagBody) {
      if (inc && inc.antigravityVersion) {
        hakimiUpgradeDiagTitle.textContent = t('upgrade.diag.title', { ver: inc.antigravityVersion });
        hakimiUpgradeDiagBody.textContent = t('upgrade.diag.body', {
          stage: inc.failedStage || 'unknown',
          err: inc.error || t('msg.unknownErr'),
          commit: inc.testedHakimiCommitShort || String(inc.testedHakimiCommit || 'local').slice(0, 7),
        });
        hakimiUpgradeDiag.hidden = false;
      } else {
        hakimiUpgradeDiag.hidden = true;
      }
    }

    const busy = isHakimiUpgradeSyncBusy || Boolean(st?.busy);
    const unsupported = st?.supported === false;
    if (btnHakimiUpgradeInstall) {
      btnHakimiUpgradeInstall.hidden = !isReady;
      btnHakimiUpgradeInstall.disabled = isHakimiUpgradeInstallBusy || !isReady;
    }
    if (btnHakimiUpgradeSync) {
      btnHakimiUpgradeSync.disabled = busy || unsupported || isHakimiUpgradeInstallBusy;
      btnHakimiUpgradeSync.textContent = busy ? t('upgrade.btn.syncBusy') : t('upgrade.btn.sync');
    }
    if (btnHakimiUpgradeForceMain) {
      btnHakimiUpgradeForceMain.hidden = status !== 'local_dev';
      btnHakimiUpgradeForceMain.disabled = busy || unsupported || isHakimiUpgradeInstallBusy;
    }
    if (btnHakimiUpgradeCopyDiag) {
      btnHakimiUpgradeCopyDiag.hidden = !inc;
    }
  }

  function closeHakimiUpgradeModal() {
    if (hakimiUpgradeModal) hakimiUpgradeModal.hidden = true;
    if (modalUpgradeFeedback) {
      modalUpgradeFeedback.hidden = true;
      modalUpgradeFeedback.textContent = '';
    }
  }

  function openHakimiUpgradeModal() {
    if (!currentHakimiUpgradeState?.staged || currentHakimiUpgradeState?.status !== 'ready') return;
    if (el('panel')?.hidden) showPanel('context');
    if (modalUpgradeBody) {
      modalUpgradeBody.textContent = t('upgrade.modal.body', {
        summary: formatHakimiUpgradeSummary(currentHakimiUpgradeState),
      });
    }
    if (modalUpgradeFeedback) {
      modalUpgradeFeedback.hidden = true;
      modalUpgradeFeedback.textContent = '';
    }
    if (btnModalUpgradeConfirm) btnModalUpgradeConfirm.disabled = isHakimiUpgradeInstallBusy;
    if (hakimiUpgradeModal) hakimiUpgradeModal.hidden = false;
  }

  async function refreshHakimiUpgradeStatus() {
    if (typeof getRemoteSshMeta === 'function' && getRemoteSshMeta()) {
      renderHakimiUpgradeState(null);
      return null;
    }
    if (typeof window === 'undefined' || typeof window.contextMeterAPI?.getHakimiUpgradeStatus !== 'function') {
      return null;
    }
    try {
      const res = await window.contextMeterAPI.getHakimiUpgradeStatus();
      currentHakimiUpgradeState = res;
      renderHakimiUpgradeState(res);
      return res;
    } catch (err) {
      const fallback = { ok: false, error: err?.message || t('msg.unknownErr') };
      currentHakimiUpgradeState = fallback;
      renderHakimiUpgradeState(fallback);
      return fallback;
    }
  }

  async function triggerHakimiUpgradeSync(opts = {}) {
    if (isHakimiUpgradeSyncBusy) return null;
    if (typeof window === 'undefined' || typeof window.contextMeterAPI?.syncHakimiUpgrade !== 'function') {
      showHakimiUpgradeResult(false, t('msg.noHostBridge'));
      return null;
    }
    isHakimiUpgradeSyncBusy = true;
    showHakimiUpgradeResult(true, '');
    renderHakimiUpgradeState(currentHakimiUpgradeState);
    try {
      const res = await window.contextMeterAPI.syncHakimiUpgrade(opts);
      currentHakimiUpgradeState = res;
      renderHakimiUpgradeState(res);
      if (!res || !res.ok) {
        showHakimiUpgradeResult(false, res?.error || t('msg.unknownErr'));
      } else if (res.status === 'ready') {
        showHakimiUpgradeResult(true, t('upgrade.sync.readyNow'));
      } else if (res.status === 'idle' || res.status === 'local_dev') {
        showHakimiUpgradeResult(true, t('upgrade.sync.upToDate'));
      } else if (res.status === 'error' && res.lastError) {
        showHakimiUpgradeResult(false, res.lastError);
      }
      return res;
    } catch (err) {
      showHakimiUpgradeResult(false, err?.message || t('msg.unknownErr'));
      return null;
    } finally {
      isHakimiUpgradeSyncBusy = false;
      renderHakimiUpgradeState(currentHakimiUpgradeState);
    }
  }

  async function confirmInstallHakimiUpgrade() {
    if (isHakimiUpgradeInstallBusy) return;
    if (typeof window === 'undefined' || typeof window.contextMeterAPI?.installHakimiUpgrade !== 'function') {
      if (modalUpgradeFeedback) {
        modalUpgradeFeedback.textContent = t('msg.noHostBridge');
        modalUpgradeFeedback.hidden = false;
      }
      return;
    }
    isHakimiUpgradeInstallBusy = true;
    if (btnModalUpgradeConfirm) btnModalUpgradeConfirm.disabled = true;
    if (modalUpgradeFeedback) {
      modalUpgradeFeedback.textContent = t('upgrade.modal.starting');
      modalUpgradeFeedback.hidden = false;
    }
    try {
      const res = await window.contextMeterAPI.installHakimiUpgrade();
      if (!res || !res.ok) {
        isHakimiUpgradeInstallBusy = false;
        if (btnModalUpgradeConfirm) btnModalUpgradeConfirm.disabled = false;
        if (modalUpgradeFeedback) {
          modalUpgradeFeedback.textContent = t('upgrade.modal.failed', { err: res?.error || t('msg.unknownErr') });
          modalUpgradeFeedback.hidden = false;
        }
      }
    } catch (err) {
      isHakimiUpgradeInstallBusy = false;
      if (btnModalUpgradeConfirm) btnModalUpgradeConfirm.disabled = false;
      if (modalUpgradeFeedback) {
        modalUpgradeFeedback.textContent = t('upgrade.modal.failed', { err: err?.message || t('msg.unknownErr') });
        modalUpgradeFeedback.hidden = false;
      }
    }
  }

  btnTopbarUpgrade?.addEventListener('click', () => {
    hideTopbarActionTooltip(true);
    openHakimiUpgradeModal();
  });
  btnTopbarUpgrade?.addEventListener('mouseenter', () => {
    if (!isAnyPanelOpen()) showTopbarActionTooltip('upgrade', btnTopbarUpgrade);
  });
  btnTopbarUpgrade?.addEventListener('mouseleave', () => {
    hideTopbarActionTooltip(false);
  });
  btnTopbarUpgrade?.addEventListener('focus', () => {
    if (!isAnyPanelOpen()) showTopbarActionTooltip('upgrade', btnTopbarUpgrade);
  });
  btnTopbarUpgrade?.addEventListener('blur', () => {
    hideTopbarActionTooltip(false);
  });
  btnHakimiUpgradeOfficialOnly?.addEventListener('click', async () => {
    const previous = officialOnlyUpgradeNotice;
    officialOnlyUpgradeNotice = !previous;
    userActionSeq++;
    btnHakimiUpgradeOfficialOnly.disabled = true;
    renderHakimiUpgradeState();

    const res = await saveSettingsPayloadBridge({ uiPreferences: { officialOnlyUpgradeNotice } })
      .catch((err) => ({ ok: false, error: err?.message }));
    if (!res?.ok) {
      officialOnlyUpgradeNotice = previous;
      renderHakimiUpgradeState();
      showHakimiUpgradeResult(false, res?.error || t('msg.saveFail'));
    }
    btnHakimiUpgradeOfficialOnly.disabled = false;
  });
  btnHakimiUpgradeInstall?.addEventListener('click', openHakimiUpgradeModal);
  btnHakimiUpgradeSync?.addEventListener('click', () => {
    void triggerHakimiUpgradeSync({ forceMainSync: false });
  });
  btnHakimiUpgradeForceMain?.addEventListener('click', () => {
    void triggerHakimiUpgradeSync({ forceMainSync: true });
  });
  btnHakimiUpgradeCopyDiag?.addEventListener('click', () => {
    const inc = currentHakimiUpgradeState?.incompatible;
    if (!inc) return;
    const text = [
      `Antigravity target: v${inc.antigravityVersion || '?'}`,
      `Installed: Antigravity v${currentHakimiUpgradeState?.installed?.antigravityVersion || '?'} / Hakimi ${currentHakimiUpgradeState?.installed?.hakimiCommit || 'unknown'}`,
      `Tested Hakimi commit: ${inc.testedHakimiCommit || 'unknown'}`,
      `Failed stage: ${inc.failedStage || 'unknown'}`,
      `Error: ${inc.error || 'unknown'}`,
      `Tested at: ${inc.testedAt || ''}`,
    ].join('\n');
    try {
      navigator?.clipboard?.writeText?.(text);
      showHakimiUpgradeResult(true, t('upgrade.diag.copied'));
    } catch {
      showHakimiUpgradeResult(false, text);
    }
  });
  btnModalUpgradeCancel?.addEventListener('click', closeHakimiUpgradeModal);
  btnModalUpgradeConfirm?.addEventListener('click', () => {
    void confirmInstallHakimiUpgrade();
  });
  hakimiUpgradeModal?.addEventListener('click', (e) => {
    if (e.target === hakimiUpgradeModal && !isHakimiUpgradeInstallBusy) {
      closeHakimiUpgradeModal();
    }
  });

  if (
    typeof window !== 'undefined' &&
    typeof window.contextMeterAPI?.onHakimiUpgradeChanged === 'function' &&
    !(typeof getRemoteSshMeta === 'function' && getRemoteSshMeta())
  ) {
    try {
      unsubscribeHakimiUpgradeChanged = window.contextMeterAPI.onHakimiUpgradeChanged((snap) => {
        if (state.disposed) return;
        currentHakimiUpgradeState = snap;
        renderHakimiUpgradeState(snap);
      });
    } catch {}
  }

  // -------------------------------------------------------------
  // 模块 2.6: 哈基米应用内换图标（实时预览 + 沙盒验签 + 原子冷替换）
  // -------------------------------------------------------------
  const hakimiIconCard = el('hakimi-icon-card');
  const hakimiIconBadge = el('hakimi-icon-badge');
  const hakimiIconDropzone = el('hakimi-icon-dropzone');
  const btnHakimiIconTilePick = el('btn-hakimi-icon-tile-pick');
  const hakimiIconCurImg = el('hakimi-icon-cur-img');
  const hakimiIconCurEmpty = el('hakimi-icon-cur-empty');
  const hakimiIconArrow = el('hakimi-icon-arrow');
  const hakimiIconNextWrap = el('hakimi-icon-next-wrap');
  const hakimiIconNextImg = el('hakimi-icon-next-img');
  const hakimiIconNextEmpty = el('hakimi-icon-next-empty');
  const hakimiIconMeta = el('hakimi-icon-meta');
  const hakimiIconMaskWrap = el('hakimi-icon-mask-wrap');
  const chkHakimiIconMask = el('chk-hakimi-icon-mask');
  const btnHakimiIconPick = el('btn-hakimi-icon-pick');
  const btnHakimiIconApply = el('btn-hakimi-icon-apply');
  const btnHakimiIconClear = el('btn-hakimi-icon-clear');
  const btnHakimiIconRestore = el('btn-hakimi-icon-restore');
  const hakimiIconResultBox = el('hakimi-icon-result');
  const hakimiIconResultText = el('hakimi-icon-result-text');
  const hakimiIconModal = el('hakimi-icon-modal');
  const modalIconTitle = el('modal-icon-title');
  const modalIconPreviewBox = el('modal-icon-preview-box');
  const modalIconPreviewImg = el('modal-icon-preview-img');
  const modalIconBody = el('modal-icon-body');
  const modalIconFeedback = el('modal-icon-feedback');
  const btnModalIconCancel = el('btn-modal-icon-cancel');
  const btnModalIconConfirm = el('btn-modal-icon-confirm');

  let currentHakimiIconState = null;
  let pendingIconFilePath = null;
  let pendingIconPreview = null;
  let pendingIconRawMode = false;
  let pendingIconModalMode = null; // 'custom' | 'restore'
  let isHakimiIconPreviewBusy = false;
  let isHakimiIconApplyBusy = false;
  let iconPreviewSeq = 0;

  function showHakimiIconResult(ok, msg) {
    if (!hakimiIconResultBox || !hakimiIconResultText) return;
    if (!msg) {
      hakimiIconResultBox.style.display = 'none';
      return;
    }
    hakimiIconResultBox.className = `unlock-result-box ${ok ? 'result-success' : 'result-error'}`;
    hakimiIconResultBox.style.display = 'block';
    hakimiIconResultText.textContent = msg;
  }

  function renderHakimiIconState(st = currentHakimiIconState) {
    const isRemote = Boolean(typeof getRemoteSshMeta === 'function' && getRemoteSshMeta());
    const hasBridge = Boolean(
      typeof window !== 'undefined' && typeof window.contextMeterAPI?.getHakimiIconStatus === 'function'
    );
    if (isRemote || !hasBridge) {
      if (hakimiIconCard) hakimiIconCard.hidden = true;
      return;
    }

    if (st && st.supported === false) {
      if (hakimiIconCard) hakimiIconCard.hidden = true;
      return;
    }

    if (hakimiIconCard) hakimiIconCard.hidden = false;

    const busy = isHakimiIconPreviewBusy || isHakimiIconApplyBusy || Boolean(st?.busy);
    const hasPendingFile = Boolean(pendingIconFilePath);
    const hasValidPreview = Boolean(pendingIconPreview && pendingIconPreview.ok && pendingIconPreview.dataUrl);

    if (hakimiIconBadge) {
      if (busy) {
        hakimiIconBadge.textContent = t('icon.badge.busy');
        hakimiIconBadge.className = 'key-pill pill-warn';
      } else if (!st) {
        hakimiIconBadge.textContent = t('settings.common.reading');
        hakimiIconBadge.className = 'key-pill pill-muted';
      } else if (!st.ok) {
        hakimiIconBadge.textContent = t('icon.badge.error');
        hakimiIconBadge.className = 'key-pill pill-danger';
      } else if (st.isCustomIcon === true) {
        hakimiIconBadge.textContent = t('icon.badge.custom');
        hakimiIconBadge.className = 'key-pill pill-ok';
      } else {
        hakimiIconBadge.textContent = t('icon.badge.default');
        hakimiIconBadge.className = 'key-pill pill-muted';
      }
    }

    if (hakimiIconCurImg && hakimiIconCurEmpty) {
      if (st?.currentIconDataUrl) {
        if (hakimiIconCurImg.getAttribute('src') !== st.currentIconDataUrl) {
          hakimiIconCurImg.setAttribute('src', st.currentIconDataUrl);
        }
        hakimiIconCurImg.hidden = false;
        hakimiIconCurEmpty.hidden = true;
      } else {
        hakimiIconCurImg.hidden = true;
        hakimiIconCurEmpty.hidden = false;
      }
    }

    if (hakimiIconArrow) hakimiIconArrow.hidden = !hasPendingFile;
    if (hakimiIconNextWrap) hakimiIconNextWrap.hidden = !hasPendingFile;
    if (hakimiIconNextImg && hakimiIconNextEmpty) {
      if (hasValidPreview) {
        if (hakimiIconNextImg.getAttribute('src') !== pendingIconPreview.dataUrl) {
          hakimiIconNextImg.setAttribute('src', pendingIconPreview.dataUrl);
        }
        hakimiIconNextImg.hidden = false;
        hakimiIconNextEmpty.hidden = true;
      } else {
        hakimiIconNextImg.hidden = true;
        hakimiIconNextEmpty.hidden = false;
      }
    }

    if (hakimiIconMaskWrap && chkHakimiIconMask) {
      const showMaskToggle = hasPendingFile && pendingIconPreview?.mode !== 'icns';
      hakimiIconMaskWrap.hidden = !showMaskToggle;
      chkHakimiIconMask.checked = !pendingIconRawMode;
      chkHakimiIconMask.disabled = busy;
    }

    if (hakimiIconMeta) {
      if (isHakimiIconPreviewBusy && pendingIconFilePath) {
        const baseName = pendingIconFilePath.split(/[\\/]/).pop() || pendingIconFilePath;
        hakimiIconMeta.textContent = t('icon.meta.previewBusy', { name: baseName });
      } else if (hasValidPreview) {
        const p = pendingIconPreview;
        const name = p.fileName || (pendingIconFilePath || '').split(/[\\/]/).pop() || '';
        if (p.mode === 'icns') {
          hakimiIconMeta.textContent = t('icon.meta.previewIcns', { name });
        } else if (p.masked) {
          hakimiIconMeta.textContent = t('icon.meta.previewMasked', { name, w: p.w || '?', h: p.h || '?' });
        } else if (p.hasTransparentCorners && !pendingIconRawMode) {
          hakimiIconMeta.textContent = t('icon.meta.previewTransparent', { name, w: p.w || '?', h: p.h || '?' });
        } else {
          hakimiIconMeta.textContent = t('icon.meta.previewRaw', { name, w: p.w || '?', h: p.h || '?' });
        }
      } else if (!st || !st.ok) {
        hakimiIconMeta.textContent = st?.error || '—';
      } else if (st.isCustomIcon === true) {
        hakimiIconMeta.textContent = t('icon.meta.custom');
      } else {
        hakimiIconMeta.textContent = t('icon.meta.default');
      }
    }

    if (btnHakimiIconPick) {
      btnHakimiIconPick.disabled = busy;
      btnHakimiIconPick.textContent = hasPendingFile ? t('icon.btn.pickAnother') : t('icon.btn.pick');
      btnHakimiIconPick.className = hasPendingFile
        ? 'unlock-btn unlock-btn-secondary'
        : 'unlock-btn unlock-btn-primary';
    }
    if (btnHakimiIconTilePick) {
      btnHakimiIconTilePick.disabled = busy;
    }
    if (btnHakimiIconApply) {
      btnHakimiIconApply.hidden = !hasValidPreview;
      btnHakimiIconApply.disabled = busy || !hasValidPreview;
    }
    if (btnHakimiIconClear) {
      btnHakimiIconClear.hidden = !hasPendingFile;
      btnHakimiIconClear.disabled = busy;
    }
    if (btnHakimiIconRestore) {
      const canShowRestore = Boolean(st?.ok && st.canRestoreDefault && st.isCustomIcon !== false);
      btnHakimiIconRestore.hidden = !canShowRestore;
      btnHakimiIconRestore.disabled = busy || !canShowRestore;
    }
  }

  async function requestHakimiIconPreview(filePath, rawMode = pendingIconRawMode) {
    if (!filePath || typeof window === 'undefined' || typeof window.contextMeterAPI?.previewHakimiIcon !== 'function') {
      return null;
    }
    const seq = ++iconPreviewSeq;
    pendingIconFilePath = filePath;
    pendingIconRawMode = Boolean(rawMode);
    isHakimiIconPreviewBusy = true;
    showHakimiIconResult(true, '');
    renderHakimiIconState(currentHakimiIconState);
    try {
      const res = await window.contextMeterAPI.previewHakimiIcon({
        inputPath: filePath,
        rawIcon: pendingIconRawMode,
      });
      if (seq !== iconPreviewSeq) return null;
      if (res && res.ok && res.dataUrl) {
        pendingIconPreview = res;
        showHakimiIconResult(true, '');
      } else {
        pendingIconPreview = null;
        showHakimiIconResult(false, res?.error || t('msg.unknownErr'));
      }
      return res;
    } catch (err) {
      if (seq !== iconPreviewSeq) return null;
      pendingIconPreview = null;
      showHakimiIconResult(false, err?.message || t('msg.unknownErr'));
      return null;
    } finally {
      if (seq === iconPreviewSeq) {
        isHakimiIconPreviewBusy = false;
        renderHakimiIconState(currentHakimiIconState);
      }
    }
  }

  async function handlePickHakimiIconFile() {
    if (isHakimiIconPreviewBusy || isHakimiIconApplyBusy) return;
    if (typeof window === 'undefined' || typeof window.contextMeterAPI?.pickHakimiIconFile !== 'function') {
      showHakimiIconResult(false, t('msg.noHostBridge'));
      return;
    }
    try {
      const pick = await window.contextMeterAPI.pickHakimiIconFile();
      if (!pick || pick.canceled || !pick.filePath) return;
      if (pick.ok === false) {
        showHakimiIconResult(false, pick.error || t('msg.unknownErr'));
        return;
      }
      await requestHakimiIconPreview(pick.filePath, pendingIconRawMode);
    } catch (err) {
      showHakimiIconResult(false, err?.message || t('msg.unknownErr'));
    }
  }

  function clearPendingHakimiIcon() {
    iconPreviewSeq++;
    pendingIconFilePath = null;
    pendingIconPreview = null;
    isHakimiIconPreviewBusy = false;
    showHakimiIconResult(true, '');
    renderHakimiIconState(currentHakimiIconState);
  }

  function closeHakimiIconModal() {
    if (isHakimiIconApplyBusy) return;
    pendingIconModalMode = null;
    if (hakimiIconModal) hakimiIconModal.hidden = true;
    if (modalIconFeedback) {
      modalIconFeedback.hidden = true;
      modalIconFeedback.textContent = '';
    }
  }

  function openHakimiIconModal(mode) {
    if (isHakimiIconApplyBusy) return;
    if (mode === 'custom' && (!pendingIconFilePath || !pendingIconPreview?.ok)) return;
    if (mode === 'restore' && !currentHakimiIconState?.canRestoreDefault) return;
    pendingIconModalMode = mode;
    if (modalIconTitle) {
      modalIconTitle.textContent =
        mode === 'restore' ? t('icon.modal.restoreTitle') : t('icon.modal.applyTitle');
    }
    if (modalIconBody) {
      if (mode === 'restore') {
        modalIconBody.textContent = t('icon.modal.restoreBody');
      } else {
        const name = pendingIconPreview?.fileName || pendingIconFilePath.split(/[\\/]/).pop() || '';
        modalIconBody.textContent = t('icon.modal.applyBody', { name });
      }
    }
    if (modalIconPreviewBox && modalIconPreviewImg) {
      if (mode === 'custom' && pendingIconPreview?.dataUrl) {
        modalIconPreviewImg.setAttribute('src', pendingIconPreview.dataUrl);
        modalIconPreviewBox.hidden = false;
      } else {
        modalIconPreviewBox.hidden = true;
      }
    }
    if (btnModalIconConfirm) {
      btnModalIconConfirm.textContent =
        mode === 'restore' ? t('icon.btn.restore') : t('icon.btn.apply');
      btnModalIconConfirm.disabled = false;
    }
    if (btnModalIconCancel) btnModalIconCancel.disabled = false;
    if (modalIconFeedback) {
      modalIconFeedback.hidden = true;
      modalIconFeedback.textContent = '';
    }
    if (hakimiIconModal) hakimiIconModal.hidden = false;
  }

  async function confirmHakimiIconAction() {
    if (isHakimiIconApplyBusy || !pendingIconModalMode) return;
    const mode = pendingIconModalMode;
    const api = typeof window !== 'undefined' ? window.contextMeterAPI : null;
    const invokeFn = mode === 'restore' ? api?.restoreHakimiIcon : api?.applyHakimiIcon;
    if (typeof invokeFn !== 'function') {
      if (modalIconFeedback) {
        modalIconFeedback.textContent = t('msg.noHostBridge');
        modalIconFeedback.hidden = false;
      }
      return;
    }

    isHakimiIconApplyBusy = true;
    renderHakimiIconState(currentHakimiIconState);
    if (btnModalIconConfirm) btnModalIconConfirm.disabled = true;
    if (btnModalIconCancel) btnModalIconCancel.disabled = true;
    if (modalIconFeedback) {
      modalIconFeedback.textContent = t('icon.modal.staging');
      modalIconFeedback.hidden = false;
    }

    try {
      const payload =
        mode === 'custom'
          ? { inputPath: pendingIconFilePath, rawIcon: pendingIconRawMode }
          : {};
      const res = await invokeFn(payload);
      if (res && res.ok && res.coldSwapping) {
        if (modalIconFeedback) {
          modalIconFeedback.textContent = t('icon.modal.swapping');
          modalIconFeedback.hidden = false;
        }
        return;
      }
      isHakimiIconApplyBusy = false;
      renderHakimiIconState(currentHakimiIconState);
      if (btnModalIconConfirm) btnModalIconConfirm.disabled = false;
      if (btnModalIconCancel) btnModalIconCancel.disabled = false;
      if (modalIconFeedback) {
        modalIconFeedback.textContent = t('icon.modal.failed', { err: res?.error || t('msg.unknownErr') });
        modalIconFeedback.hidden = false;
      }
    } catch (err) {
      isHakimiIconApplyBusy = false;
      renderHakimiIconState(currentHakimiIconState);
      if (btnModalIconConfirm) btnModalIconConfirm.disabled = false;
      if (btnModalIconCancel) btnModalIconCancel.disabled = false;
      if (modalIconFeedback) {
        modalIconFeedback.textContent = t('icon.modal.failed', { err: err?.message || t('msg.unknownErr') });
        modalIconFeedback.hidden = false;
      }
    }
  }

  async function refreshHakimiIconStatus(opts = {}) {
    if (typeof getRemoteSshMeta === 'function' && getRemoteSshMeta()) {
      renderHakimiIconState(null);
      return null;
    }
    if (typeof window === 'undefined' || typeof window.contextMeterAPI?.getHakimiIconStatus !== 'function') {
      renderHakimiIconState(null);
      return null;
    }
    try {
      const res = await window.contextMeterAPI.getHakimiIconStatus({
        consumeLastResult: opts.consumeLastResult === true,
      });
      currentHakimiIconState = res;
      renderHakimiIconState(res);
      if (res?.lastResult) {
        if (res.lastResult.ok) {
          showHakimiIconResult(
            true,
            res.lastResult.iconMode === 'restore' ? t('icon.lastResult.okRestore') : t('icon.lastResult.okCustom')
          );
        } else if (res.lastResult.error) {
          showHakimiIconResult(false, t('icon.lastResult.fail', { err: res.lastResult.error }));
        }
      }
      return res;
    } catch (err) {
      const fallback = { ok: false, error: err?.message || t('msg.unknownErr') };
      currentHakimiIconState = fallback;
      renderHakimiIconState(fallback);
      return fallback;
    }
  }

  btnHakimiIconPick?.addEventListener('click', () => {
    void handlePickHakimiIconFile();
  });
  btnHakimiIconTilePick?.addEventListener('click', () => {
    void handlePickHakimiIconFile();
  });
  btnHakimiIconApply?.addEventListener('click', () => openHakimiIconModal('custom'));
  btnHakimiIconClear?.addEventListener('click', clearPendingHakimiIcon);
  btnHakimiIconRestore?.addEventListener('click', () => openHakimiIconModal('restore'));
  chkHakimiIconMask?.addEventListener('change', () => {
    const nextRaw = !chkHakimiIconMask.checked;
    pendingIconRawMode = nextRaw;
    if (pendingIconFilePath) {
      void requestHakimiIconPreview(pendingIconFilePath, nextRaw);
    }
  });
  btnModalIconCancel?.addEventListener('click', closeHakimiIconModal);
  btnModalIconConfirm?.addEventListener('click', () => {
    void confirmHakimiIconAction();
  });
  hakimiIconModal?.addEventListener('click', (e) => {
    if (e.target === hakimiIconModal && !isHakimiIconApplyBusy) {
      closeHakimiIconModal();
    }
  });

  if (hakimiIconDropzone) {
    const clearDragState = () => hakimiIconDropzone.classList?.remove('is-dragover');
    hakimiIconDropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (!isHakimiIconApplyBusy) hakimiIconDropzone.classList?.add('is-dragover');
    });
    hakimiIconDropzone.addEventListener('dragleave', clearDragState);
    hakimiIconDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      clearDragState();
      if (isHakimiIconApplyBusy || isHakimiIconPreviewBusy) return;
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      let droppedPath = '';
      try {
        if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.getFilePathForDrop === 'function') {
          droppedPath = String(window.contextMeterAPI.getFilePathForDrop(file) || '').trim();
        }
      } catch {}
      if (!droppedPath && typeof file.path === 'string') {
        droppedPath = file.path.trim();
      }
      if (!droppedPath) {
        showHakimiIconResult(false, t('icon.dropUnsupported'));
        return;
      }
      void requestHakimiIconPreview(droppedPath, pendingIconRawMode);
    });
  }

  // 紧凑配置卡片折叠展开管理（默认全部折叠为单行标题+徽章，点击展开）
  const SETTINGS_COLLAPSIBLE_CARDS = [
    { cardId: 'hakimi-upgrade-card', toggleId: 'btn-collapse-hakimi-upgrade', bodyId: 'hakimi-upgrade-body' },
    { cardId: 'sleep-blocker-card', toggleId: 'btn-collapse-sleep-blocker', bodyId: 'sleep-blocker-body' },
    { cardId: 'network-settings-card', toggleId: 'btn-collapse-network-settings', bodyId: 'network-settings-body' },
    { cardId: 'client-lang-card', toggleId: 'btn-collapse-client-lang', bodyId: 'client-lang-body' },
    { cardId: 'cli-unlock-card', toggleId: 'btn-collapse-cli-unlock', bodyId: 'cli-unlock-body' },
    { cardId: 'accounts-settings-card', toggleId: 'btn-collapse-accounts-settings', bodyId: 'accounts-settings-body' },
    { cardId: 'hakimi-icon-card', toggleId: 'btn-collapse-hakimi-icon', bodyId: 'hakimi-icon-body' },
    { cardId: 'conv-actions-card', toggleId: 'btn-collapse-conv-actions', bodyId: 'conv-actions-body' },
    { cardId: 'quota-share-settings-card', toggleId: 'btn-collapse-quota-share', bodyId: 'quota-share-settings-body' },
  ];

  function setSettingsCardCollapsed(cardId, collapsed) {
    const entry = SETTINGS_COLLAPSIBLE_CARDS.find((c) => c.cardId === cardId);
    if (!entry) return false;
    const cardEl = el(entry.cardId);
    const toggleEl = el(entry.toggleId);
    const bodyEl = el(entry.bodyId);
    const nextCollapsed = Boolean(collapsed);
    if (cardEl) {
      cardEl.setAttribute('data-collapsed', String(nextCollapsed));
      if (cardEl.dataset) cardEl.dataset.collapsed = String(nextCollapsed);
    }
    if (toggleEl) {
      toggleEl.setAttribute('aria-expanded', String(!nextCollapsed));
    }
    if (bodyEl) {
      bodyEl.hidden = nextCollapsed;
    }
    if (cardId === 'accounts-settings-card' && nextCollapsed && typeof resetAccountsSettingsConfirm === 'function') {
      resetAccountsSettingsConfirm();
    }
    return !nextCollapsed;
  }

  function toggleSettingsCard(cardId, forceExpanded) {
    const entry = SETTINGS_COLLAPSIBLE_CARDS.find((c) => c.cardId === cardId);
    if (!entry) return false;
    const bodyEl = el(entry.bodyId);
    const curCollapsed = bodyEl ? Boolean(bodyEl.hidden) : true;
    const nextCollapsed = typeof forceExpanded === 'boolean' ? !forceExpanded : !curCollapsed;
    return setSettingsCardCollapsed(cardId, nextCollapsed);
  }

  function getSettingsCardsCollapsedState() {
    const out = {};
    for (const entry of SETTINGS_COLLAPSIBLE_CARDS) {
      const bodyEl = el(entry.bodyId);
      out[entry.cardId] = bodyEl ? Boolean(bodyEl.hidden) : true;
    }
    return out;
  }

  for (const entry of SETTINGS_COLLAPSIBLE_CARDS) {
    setSettingsCardCollapsed(entry.cardId, true);
    const toggleEl = el(entry.toggleId);
    toggleEl?.addEventListener('click', () => {
      toggleSettingsCard(entry.cardId);
    });
  }

  // 静默初始化检测各模块状态
  setTimeout(() => {
    void refreshModulesDisplay();
    void refreshCliUnlockDisplay();
    void refreshHakimiUpgradeStatus();
    void refreshHakimiIconStatus({ consumeLastResult: true });
    void refreshSleepBlockerSettings();
  }, 500);
  setTimeout(() => {
    if (currentChineseEnabled) {
      void refreshModulesDisplay();
    }
  }, 2000);

  // 二级抽屉 1（面板 B 内）: 指标与背景颜色自定义抽屉折叠展开
  const btnColors = el('btn-toggle-colors');
  const colorDrawerBody = el('color-drawer-body');
  const colorDrawerArrow = el('color-drawer-arrow');
  function toggleColorsDrawer(forceOpen) {
    if (!colorDrawerBody) return;
    const isHidden = colorDrawerBody.style.display === 'none' || !colorDrawerBody.style.display;
    const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : isHidden;
    colorDrawerBody.style.display = nextOpen ? 'block' : 'none';
    if (colorDrawerArrow) colorDrawerArrow.textContent = nextOpen ? t('drawer.colors.collapse') : t('drawer.colors.expand');
    btnColors?.setAttribute('aria-expanded', String(nextOpen));
    if (!nextOpen) {
      closeColorPicker();
    }
  }
  btnColors?.addEventListener('click', () => toggleColorsDrawer());

  // 二级抽屉 2（面板 A 内就近设置）: 热力图色阶与面板外观自定义抽屉折叠展开
  const btnTokenColors = el('btn-toggle-token-colors');
  const tokenColorDrawerBody = el('token-color-drawer-body');
  const tokenColorDrawerArrow = el('token-color-drawer-arrow');
  function toggleTokenColorsDrawer(forceOpen) {
    if (!tokenColorDrawerBody) return;
    const curHidden = tokenColorDrawerBody.style.display === 'none' || !tokenColorDrawerBody.style.display;
    const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : curHidden;
    tokenColorDrawerBody.style.display = nextOpen ? 'block' : 'none';
    tokenColorDrawerBody.classList?.toggle?.('is-expanded', nextOpen);
    if (tokenColorDrawerArrow) tokenColorDrawerArrow.textContent = nextOpen ? t('drawer.colors.collapse') : t('drawer.colors.expand');
    btnTokenColors?.setAttribute('aria-expanded', String(nextOpen));
    if (!nextOpen) {
      closeColorPicker(false);
    }
  }
  btnTokenColors?.addEventListener('click', () => toggleTokenColorsDrawer());
  el('heat-legend-scale')?.addEventListener('click', () => toggleTokenColorsDrawer(true));

  // 热力图视图切换（每天 / 每周 / 累计总量）

  const heatPop = el('heat-pop');
  const heatPopDate = el('heat-pop-date');
  const heatPopVal = el('heat-pop-val');
  const heatPopDet = el('heat-pop-det');

  function showHeatPopover() {
    if (!heatPop) return;
    showTopLayerPopover(heatPop);
    heatPop.style.opacity = '1';
  }

  function hidePopover() {
    if (heatPop) {
      heatPop.style.opacity = '0';
      hideTopLayerPopover(heatPop);
    }
  }

  function updateHeatTabThumb() {
    const thumb = el('heat-tab-thumb');
    const tabsBar = el('heat-tabs-bar');
    const activeBtn = el(`h-tab-${activeHeatView}`);
    if (!thumb || !tabsBar || !activeBtn) return;

    const offsetLeft = activeBtn.offsetLeft || 0;
    const offsetWidth = activeBtn.offsetWidth || 0;
    thumb.style.transform = `translateX(${offsetLeft}px)`;
    thumb.style.width = `${offsetWidth}px`;

    const thumbColor = customColors.tokenAccent || (typeof getEffectiveHeatmapScale === 'function' ? getEffectiveHeatmapScale()[4] : '#a78bfa');
    thumb.style.setProperty('--ag-tab-thumb-bg', thumbColor);
  }

  function renderActiveHeatView(forceRebuild = false) {
    if (activeHeatView === 'weekly') {
      renderHeatmapWeekly();
    } else if (activeHeatView === 'monthly') {
      renderHeatmapMonthly();
    } else if (activeHeatView === 'yearly') {
      renderHeatmapYearly();
    } else if (activeHeatView === 'cum') {
      renderHeatmapCum();
    } else {
      renderHeatmapGrid(forceRebuild);
    }
    computeTimelineWindow();
    updateHeatTabThumb();
    heatViewDirty = false;
  }

  function switchHeatView(view, save = true, opts = {}) {
    if (!['daily', 'weekly', 'monthly', 'yearly', 'cum'].includes(view)) view = 'daily';
    activeHeatView = view;

    const views = ['daily', 'weekly', 'monthly', 'yearly', 'cum'];
    views.forEach(v => {
      const tabBtn = el(`h-tab-${v}`);
      const box = el(`h-${v}-box`);
      const isActive = (v === view);
      if (tabBtn) {
        if (tabBtn.classList) {
          if (isActive) tabBtn.classList.add('active');
          else tabBtn.classList.remove('active');
        } else {
          const cls = (tabBtn.className || '').split(/\s+/).filter(c => c && c !== 'active');
          if (isActive) cls.push('active');
          tabBtn.className = cls.join(' ');
        }
        tabBtn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        tabBtn.setAttribute('tabindex', isActive ? '0' : '-1');
      }
      if (box) {
        if (isActive) {
          box.style.display = (v === 'weekly' || v === 'monthly' || v === 'yearly') ? 'flex' : 'block';
        } else {
          box.style.display = 'none';
        }
      }
    });

    hidePopover();
    if (opts.forceRender || isTokensPanelVisible()) {
      renderActiveHeatView(true);
    } else {
      heatViewDirty = true;
    }

    if (save && typeof window !== 'undefined' && typeof window.contextMeterAPI?.saveSettings === 'function') {
      window.contextMeterAPI.saveSettings({ savedHeatView: view });
    }
  }

  ['daily', 'weekly', 'monthly', 'yearly', 'cum'].forEach(v => {
    el(`h-tab-${v}`)?.addEventListener('click', () => switchHeatView(v));
  });

  const tabsBarEl = el('heat-tabs-bar');
  tabsBarEl?.addEventListener('keydown', e => {
    const views = ['daily', 'weekly', 'monthly', 'yearly', 'cum'];
    const curIdx = views.indexOf(activeHeatView);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = (curIdx + 1) % views.length;
      switchHeatView(views[nextIdx]);
      el(`h-tab-${views[nextIdx]}`)?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = (curIdx - 1 + views.length) % views.length;
      switchHeatView(views[prevIdx]);
      el(`h-tab-${views[prevIdx]}`)?.focus();
    }
  });

  // 初始化默认热力图视图状态与药丸滑块
  switchHeatView('daily', false);

  el('h-page-prev')?.addEventListener('click', () => {
    if (activeHeatView === 'monthly') {
      heatMonthOffset -= 1;
    } else if (activeHeatView === 'yearly') {
      heatYearOffset -= 1;
    } else {
      heatPageOffset -= 1;
    }
    renderActiveHeatView(true);
  });
  el('h-page-next')?.addEventListener('click', () => {
    if (activeHeatView === 'monthly') {
      if (heatMonthOffset < 0) heatMonthOffset += 1;
    } else if (activeHeatView === 'yearly') {
      if (heatYearOffset < 0) heatYearOffset += 1;
    } else {
      if (heatPageOffset < 0) heatPageOffset += 1;
    }
    renderActiveHeatView(true);
  });

  const outside = e => {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const pop = el('color-picker-popover');
    if (
      (typeof accountsHost !== 'undefined' && accountsHost && path.includes(accountsHost)) ||
      (typeof shortcutsHost !== 'undefined' && shortcutsHost && path.includes(shortcutsHost))
    ) {
      return;
    }
    if (!path.includes(host)) {
      closeColorPicker(true);
      toggle(false);
      hideContextTooltip();
      hideTopbarActionTooltip(true);
      const om = el('overflow-menu');
      if (om) {
        om.hidden = true;
        hideTopLayerPopover(om);
      }
      syncHostStackingElevation(false);
      return;
    }
    const isClosingNow = pop?.classList ? pop.classList.contains('is-closing') : pop?.getAttribute('data-closing') === 'true';
    if (pop && !pop.hidden && !isClosingNow) {
      const isInsidePicker = path.includes(pop);
      const isSwatchBtn = path.some(n => n?.classList?.contains?.('color-swatch-btn') || n?.classList?.contains?.('heat-leg-swatch') || n?.id?.startsWith?.('swatch-') || n?.id?.startsWith?.('heat-leg-'));
      if (!isInsidePicker && !isSwatchBtn) {
        closeColorPicker();
      }
    }
  };
  const escape = e => {
    if (e.key === 'Escape') {
      if (hakimiIconModal && !hakimiIconModal.hidden && !isHakimiIconApplyBusy) {
        closeHakimiIconModal();
        return;
      }
      if (hakimiUpgradeModal && !hakimiUpgradeModal.hidden && !isHakimiUpgradeInstallBusy) {
        closeHakimiUpgradeModal();
        return;
      }
      const pop = el('color-picker-popover');
      const isEscClosing = pop?.classList ? pop.classList.contains('is-closing') : pop?.getAttribute('data-closing') === 'true';
      if (pop && !pop.hidden && !isEscClosing) {
        const returnFocus = activePickerAnchor;
        closeColorPicker();
        returnFocus?.focus?.();
        return;
      }
      const tokenDrawer = el('token-color-drawer-body');
      if (tokenDrawer && tokenDrawer.style.display !== 'none') {
        toggleTokenColorsDrawer(false);
        btnTokenColors?.focus?.();
        return;
      }
      const colorDrawer = el('color-drawer-body');
      if (colorDrawer && colorDrawer.style.display !== 'none') {
        toggleColorsDrawer(false);
        btnColors?.focus?.();
        return;
      }
      toggle(false);
      hideContextTooltip();
      hideTopbarActionTooltip(true);
      const om = el('overflow-menu');
      if (om) {
        om.hidden = true;
        hideTopLayerPopover(om);
      }
      syncHostStackingElevation(false);
      el('badge')?.focus?.();
    }
  };
  document.addEventListener('click', outside);
  document.addEventListener('keydown', escape);


  // =========================================================================
  // 模块 4: 数据渲染、完整本地 Token 历史读取与首次使用日起算时间轴
  // =========================================================================
  function setHoverExtra(text) {
    const extra = el('hover-extra');
    if (extra && extra.textContent !== text) {
      extra.textContent = text;
    }
  }

  function fmtYi(n) {
    if (!n || n <= 0) return '0';
    if (n >= 1e9) return `${parseFloat((n / 1e9).toFixed(2))}B`;
    if (n >= 1e6) return `${parseFloat((n / 1e6).toFixed(2))}M`;
    if (n >= 1e3) return `${parseFloat((n / 1e3).toFixed(1))}K`;
    return n.toLocaleString('en-US');
  }

  function getLvl(t) {
    if (!t || t <= 0) return 0;
    if (t < 3e6) return 1;
    if (t < 15e6) return 2;
    if (t < 60e6) return 3;
    return 4;
  }

  function parseLocalYmd(ymd) {
    if (!ymd || typeof ymd !== 'string') return null;
    const m = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function formatLocalYmd(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatDotYmd(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}.${m}.${day}`;
  }

  function formatZhYmd(ymd) {
    const d = parseLocalYmd(ymd);
    if (!d) return ymd || '—';
    if (currentPanelLanguage === 'en') {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function addDays(baseDate, deltaDays) {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
    d.setDate(d.getDate() + deltaDays);
    return d;
  }

  function getFirstUseDateStr() {
    const map = ANTIGRAVITY_TOKEN_DATA.dailyMap || {};
    const keys = Object.keys(map).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k) && (map[k]?.total > 0)).sort();
    const declared = ANTIGRAVITY_TOKEN_DATA.firstUseDate;
    if (declared && /^\d{4}-\d{2}-\d{2}$/.test(declared)) {
      if (keys.length && keys[0] < declared) return keys[0];
      return declared;
    }
    if (keys.length) return keys[0];
    return formatLocalYmd(new Date());
  }

  // 计算从「实际首次使用日」起算的 12 个月（52 周 = 364 天）展示窗口，绝不展示首次使用日之前的日期
  function computeTimelineWindow() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const firstStr = getFirstUseDateStr();
    const firstDate = parseLocalYmd(firstStr) || today;
    const totalDays = 52 * 7; // 364 天（12 个月 / 52 周）
    const elapsedDays = Math.max(0, Math.floor((today.getTime() - firstDate.getTime()) / 86400000)) + 1;

    let winStart;
    let winEnd;
    let canPrev = false;
    let canNext = false;

    if (elapsedDays <= totalDays) {
      // 使用未满一年：起点固定为实际首次使用日，向后铺满 12 个月（前置空白为 0）
      heatPageOffset = 0;
      winStart = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate());
      winEnd = addDays(winStart, totalDays - 1);
    } else {
      // 使用满一年后：默认窗口滚动为「以今天结尾的最近 12 个月」，且起点永不早于首次使用日；支持 ‹ / › 翻页回看更早归档
      const latestStart = addDays(today, -(totalDays - 1));
      const stepDays = 26 * 7; // 每次翻页半年度（26 周）
      let candidateStart = addDays(latestStart, heatPageOffset * stepDays);
      if (candidateStart.getTime() <= firstDate.getTime()) {
        candidateStart = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate());
        const maxBackSteps = -Math.ceil((latestStart.getTime() - firstDate.getTime()) / (stepDays * 86400000));
        if (heatPageOffset < maxBackSteps) heatPageOffset = maxBackSteps;
      }
      winStart = candidateStart;
      winEnd = addDays(winStart, totalDays - 1);
      canPrev = winStart.getTime() > firstDate.getTime();
      canNext = heatPageOffset < 0;
    }

    const firstBadge = el('first-use-badge');
    if (firstBadge) firstBadge.textContent = t('tokens.firstUse', { date: formatZhYmd(firstStr) });
    const rangeEl = el('h-win-range');
    const prevBtn = el('h-page-prev');
    const nextBtn = el('h-page-next');

    if (activeHeatView === 'monthly') {
      const targetMonthDate = new Date(today.getFullYear(), today.getMonth() + heatMonthOffset, 1);
      const targetY = targetMonthDate.getFullYear();
      const targetM = targetMonthDate.getMonth();
      const firstY = firstDate.getFullYear();
      const firstM = firstDate.getMonth();
      const targetMonthKey = targetY * 12 + targetM;
      const firstMonthKey = firstY * 12 + firstM;
      canPrev = targetMonthKey > firstMonthKey;
      canNext = heatMonthOffset < 0;
      if (rangeEl) rangeEl.textContent = t('tokens.range.month', { y: targetY, m: currentPanelLanguage === 'en' ? String(targetM + 1).padStart(2, '0') : (targetM + 1) });
    } else if (activeHeatView === 'yearly') {
      const thisY = today.getFullYear();
      const targetY = thisY + heatYearOffset;
      const firstY = firstDate.getFullYear();
      canPrev = targetY > firstY;
      canNext = heatYearOffset < 0;
      if (rangeEl) {
        rangeEl.textContent = (targetY === thisY) ? t('tokens.range.yearToToday', { y: targetY }) : t('tokens.range.year', { y: targetY });
      }
    } else {
      if (rangeEl) rangeEl.textContent = `${formatDotYmd(winStart)} – ${formatDotYmd(winEnd)}`;
    }

    if (prevBtn) prevBtn.disabled = !canPrev;
    if (nextBtn) nextBtn.disabled = !canNext;

    return { firstStr, firstDate, today, winStart, winEnd, totalDays, canPrev, canNext };
  }

  function applyTokenHistoryPayload(payload, opts = {}) {
    if (!payload || typeof payload !== 'object') return false;
    if (payload.loading) {
      if (Number(ANTIGRAVITY_TOKEN_DATA.summary?.grandTotalTokens) > 0) return false;
    }

    if (Array.isArray(payload.speedRecords)) {
      ANTIGRAVITY_TOKEN_DATA.speedRecords = payload.speedRecords;
      if (!el('panel')?.hidden && !isContextSettingsView && activeContextTab === 'speed') {
        renderSpeedComparisonTab();
      }
    }
    if (Array.isArray(payload.cascadeModelConfigs) && payload.cascadeModelConfigs.length > 0) {
      const hasExisting = Array.isArray(state.cascadeModelConfigs) && state.cascadeModelConfigs.length > 0;
      const incomingHasCaps = payload.cascadeModelConfigs.some(c => Number.isFinite(c?.maxTokens) && c.maxTokens > 0);
      const existingHasCaps = hasExisting && state.cascadeModelConfigs.some(c => Number.isFinite(c?.maxTokens) && c.maxTokens > 0);
      if (!hasExisting || (incomingHasCaps && !existingHasCaps)) {
        state.cascadeModelConfigs = payload.cascadeModelConfigs;
      }
    }

    if (!payload.loading) {
      let quotaUpdated = false;
      if (Array.isArray(payload.cascadeModelConfigs) && payload.cascadeModelConfigs.length > 0) {
        state.modelQuotaConfigs = payload.cascadeModelConfigs;
        quotaUpdated = true;
      }
      if (Array.isArray(payload.rawPlanStatus?.modelQuotaGroups)) {
        state.modelQuotaGroups = payload.rawPlanStatus.modelQuotaGroups;
        quotaUpdated = true;
      }
      if (payload.rawPlanStatus || Array.isArray(payload.cascadeModelConfigs)) {
        state.quotaSynced = true;
        quotaUpdated = true;
      }
      if (payload.quotaCycleSummary !== undefined) {
        ANTIGRAVITY_TOKEN_DATA.quotaCycleSummary = payload.quotaCycleSummary;
        if (typeof renderQuotaCycleCard === 'function') {
          renderQuotaCycleCard(payload.quotaCycleSummary);
        }
        quotaUpdated = true;
      }
      if (quotaUpdated) renderModelQuota(true);
    }

    const hasExistingData = Number(ANTIGRAVITY_TOKEN_DATA.summary?.grandTotalTokens) > 0;
    const incomingKeys = Object.keys(payload.dailyMap || {});
    const incomingTotal = Number(payload.summary?.grandTotalTokens) || incomingKeys.reduce((acc, k) => acc + (Number(payload.dailyMap[k]?.total) || 0), 0);
    const hasIncomingPayloadContent = incomingKeys.length > 0 || incomingTotal > 0;
    if (hasExistingData && !hasIncomingPayloadContent && !payload.isAccountSwitched && !payload.forceReset) {
      return false;
    }

    ANTIGRAVITY_TOKEN_DATA.rawPayload = payload;

    const core = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : null;
    const todayStr = formatLocalYmd(new Date());
    const normalized = core && typeof core.normalizeTokenHistoryPayload === 'function'
      ? core.normalizeTokenHistoryPayload(payload, { source: activeTokenSource, todayStr })
      : null;

    if (normalized) {
      ANTIGRAVITY_TOKEN_DATA.dailyMap = normalized.dailyMap;
      ANTIGRAVITY_TOKEN_DATA.dailyMapBySource = normalized.dailyMapBySource;
      ANTIGRAVITY_TOKEN_DATA.summary = normalized.summary;
      ANTIGRAVITY_TOKEN_DATA.currentPeriod = normalized.currentPeriod;
      if (normalized.firstUseDate) ANTIGRAVITY_TOKEN_DATA.firstUseDate = normalized.firstUseDate;
      if (normalized.updatedAt) ANTIGRAVITY_TOKEN_DATA.updatedAt = normalized.updatedAt;
    } else {
      const newMap = {};
      if (payload.dailyMap && typeof payload.dailyMap === 'object') {
        for (const [dKey, rec] of Object.entries(payload.dailyMap)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dKey) || !rec) continue;
          newMap[dKey] = {
            total: Number(rec.total) || 0,
            input: Number(rec.input) || 0,
            output: Number(rec.output) || 0,
            cache: Number(rec.cache) || 0,
            steps: Number(rec.steps) || 0
          };
        }
      }
      ANTIGRAVITY_TOKEN_DATA.dailyMap = newMap;
      if (payload.dailyMapBySource) ANTIGRAVITY_TOKEN_DATA.dailyMapBySource = payload.dailyMapBySource;
      if (payload.firstUseDate) ANTIGRAVITY_TOKEN_DATA.firstUseDate = payload.firstUseDate;
      if (payload.updatedAt) ANTIGRAVITY_TOKEN_DATA.updatedAt = payload.updatedAt;
      if (payload.currentPeriod) ANTIGRAVITY_TOKEN_DATA.currentPeriod = payload.currentPeriod;

      const keys = Object.keys(newMap).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k) && newMap[k]?.total > 0).sort();
      const monthPrefix = todayStr.slice(0, 7);
      const yearPrefix = todayStr.slice(0, 4);
      let totalTokens = 0, todayTokens = 0, monthTokens = 0, yearTokens = 0;
      let totalInput = 0, totalOutput = 0, totalCache = 0;
      let curMonthInput = 0, curMonthOutput = 0, curMonthCache = 0;
      for (const k of keys) {
        const r = newMap[k];
        const tok = Number(r.total) || 0;
        totalTokens += tok;
        totalInput += Number(r.input) || 0;
        totalOutput += Number(r.output) || 0;
        totalCache += Number(r.cache) || 0;
        if (k === todayStr) todayTokens += tok;
        if (k.startsWith(monthPrefix)) {
          monthTokens += tok;
          curMonthInput += Number(r.input) || 0;
          curMonthOutput += Number(r.output) || 0;
          curMonthCache += Number(r.cache) || 0;
        }
        if (k.startsWith(yearPrefix)) yearTokens += tok;
      }
      const rawSum = payload.summary || {};
      ANTIGRAVITY_TOKEN_DATA.summary = {
        grandTotalTokens: Math.max(totalTokens, Number(rawSum.grandTotalTokens) || 0),
        totalTokens: Math.max(totalTokens, Number(rawSum.grandTotalTokens) || 0),
        todayTokens: todayTokens > 0 ? todayTokens : (Number(rawSum.todayTokens) || 0),
        monthTokens: Math.max(monthTokens, Number(rawSum.monthTokens) || 0),
        yearTokens: Math.max(yearTokens, Number(rawSum.yearTokens) || 0),
        totalInputTokens: Math.max(totalInput, Number(rawSum.totalInputTokens) || 0),
        totalOutputTokens: Math.max(totalOutput, Number(rawSum.totalOutputTokens) || 0),
        totalCacheTokens: Math.max(totalCache, Number(rawSum.totalCacheTokens) || 0),
        currentMonthInput: Math.max(curMonthInput, Number(rawSum.currentMonthInput) || 0),
        currentMonthOutput: Math.max(curMonthOutput, Number(rawSum.currentMonthOutput) || 0),
        currentMonthCache: Math.max(curMonthCache, Number(rawSum.currentMonthCache) || 0),
        totalDays: keys.length,
        totalConversations: Number(rawSum.totalConversations) || keys.length,
        firstUseDate: payload.firstUseDate || rawSum.firstUseDate || null
      };
    }

    if (payload.planStatus) {
      const prevPlanEmail = ANTIGRAVITY_TOKEN_DATA.planStatus?.email || '';
      const prevPlanTier = ANTIGRAVITY_TOKEN_DATA.planStatus?.tierName || '';
      const prevPlanFallback = Boolean(ANTIGRAVITY_TOKEN_DATA.planStatus?.isArchiveFallback);
      ANTIGRAVITY_TOKEN_DATA.planStatus = payload.planStatus;
      ANTIGRAVITY_TOKEN_DATA.rawPlanStatus = payload.rawPlanStatus || payload.planStatus;
      renderPlanDetail(payload.planStatus);
      const nextPlanEmail = payload.planStatus?.email || '';
      const nextPlanTier = payload.planStatus?.tierName || '';
      const nextPlanFallback = Boolean(payload.planStatus?.isArchiveFallback);
      if (
        !nextPlanFallback &&
        (nextPlanEmail !== prevPlanEmail || nextPlanTier !== prevPlanTier || prevPlanFallback) &&
        typeof refreshAccountsStatus === 'function' &&
        typeof accountsState !== 'undefined' &&
        accountsState &&
        accountsState.supported !== false
      ) {
        const activeEmailNorm = String(accountsState.activeEmail || '').trim().toLowerCase();
        const nextEmailNorm = String(nextPlanEmail || '').trim().toLowerCase();
        if (
          (nextEmailNorm && nextEmailNorm !== activeEmailNorm) ||
          (accountsState.scope === 'ssh' && (nextEmailNorm !== activeEmailNorm || accountsState.remoteStatusKnown === false)) ||
          accountsState.keychainLiveMismatch === true ||
          (typeof accountsPopoverOpen !== 'undefined' && accountsPopoverOpen)
        ) {
          void refreshAccountsStatus({ silent: true });
        }
      }
    }

    // 重新汇总卡片统计与顶栏
    const sum = ANTIGRAVITY_TOKEN_DATA.summary;
    const totalTokens = sum.grandTotalTokens;
    const shownToday = sum.todayTokens;
    const monthTokens = sum.monthTokens;
    const yearTokens = sum.yearTokens;
    const convCount = sum.totalConversations;
    const totalDays = sum.totalDays || Object.keys(ANTIGRAVITY_TOKEN_DATA.dailyMap).length;
    const avgMonth = Math.round(monthTokens / Math.max(1, totalDays));

    const fmtCardM = v => {
      const n = Number(v) || 0;
      if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
      if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
      if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
      return String(n);
    };
    const badgeAmt = el('token-amount');
    const badgeExtra = el('token-hover-extra');
    const overAmt = el('overflow-tokens-val');
    if (badgeAmt) badgeAmt.textContent = fmtCardM(totalTokens);
    if (badgeExtra) badgeExtra.textContent = t('tokens.badge.today', { val: fmtCardM(shownToday) });
    if (overAmt) overAmt.textContent = fmtCardM(totalTokens);

    const tTotalVal = el('t-total-val');
    const tTotalSub = el('t-total-sub');
    const tTodayVal = el('t-today-val');
    const tTodaySub = el('t-today-sub');
    const tMonthVal = el('t-month-val');
    const tMonthSub = el('t-month-sub');
    const tYearVal = el('t-year-val');
    const tYearSub = el('t-year-sub');

    if (tTotalVal) tTotalVal.textContent = fmtCardM(totalTokens);
    if (tTotalSub) tTotalSub.textContent = `${totalTokens.toLocaleString('en-US')} Tokens`;
    if (tTodayVal) tTodayVal.textContent = fmtCardM(shownToday);
    if (tTodaySub) tTodaySub.textContent = t('tokens.card.todaySub', { n: convCount });
    if (tMonthVal) tMonthVal.textContent = fmtCardM(monthTokens);
    if (tMonthSub) tMonthSub.textContent = t('tokens.card.monthSub', { val: fmtCardM(avgMonth) });
    if (tYearVal) tYearVal.textContent = fmtCardM(yearTokens);
    if (tYearSub) tYearSub.textContent = t('tokens.card.yearSub', { n: totalDays });

    if (opts.forceRenderHeatmap || isTokensPanelVisible()) {
      renderActiveHeatView(true);
    } else {
      heatViewDirty = true;
    }
    return true;
  }


  async function recordModelCallsRemote(calls) {
    if (!calls || !calls.length) return;
    let changed = false;
    const hasFinalCall = calls.some(c => c?.status === 'final');
    try {
      if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.recordCalls === 'function') {
        const res = await window.contextMeterAPI.recordCalls(calls);
        if (res && res.ok === false) {
          console.warn('Context Meter: 记录调用入账失败', res.error);
        } else if (res?.changed) {
          changed = true;
        }
      } else if (typeof window !== 'undefined' && window.__AGContextMeterLive?.port) {
        const live = window.__AGContextMeterLive;
        const resp = await fetch(`http://127.0.0.1:${live.port}/record-calls`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-AG-Context-Token': live.token },
          body: JSON.stringify({ calls })
        });
        if (!resp.ok) {
          console.warn(`Context Meter: 实时通道 record-calls 响应异常 HTTP ${resp.status}`);
        } else {
          const res = await resp.json().catch(() => null);
          if (res && res.ok === false) {
            console.warn('Context Meter: 实时通道 record-calls 失败', res.error);
          } else if (res?.changed) {
            changed = true;
          }
        }
      }
      if (changed || hasFinalCall) {
        void syncTokenHistoryFromHost(false, { followUp: changed && hasFinalCall });
      }
    } catch (err) {
      console.warn('Context Meter: 调用入账发生异常', err);
    }
  }

  async function restoreSettingsFromHost() {
    if (state.disposed) return;
    const thisSeq = ++restoreRequestSeq;
    const startActionSeq = userActionSeq;
    try {
      let settingsRes = null;
      const currentEmail = ANTIGRAVITY_TOKEN_DATA.planStatus?.email || 'default';

      // 权威配置同步：宿主通信桥接可用时，以宿主最新持久化配置为准，避免启动快照覆盖最新状态
      if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.getSettings === 'function') {
        settingsRes = await window.contextMeterAPI.getSettings({ email: currentEmail });
      } else if (typeof window !== 'undefined' && window.__AGContextMeterLive?.port) {
        const live = window.__AGContextMeterLive;
        const r = await fetch(`http://127.0.0.1:${live.port}/get-settings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-AG-Context-Token': live.token },
          body: JSON.stringify({ email: currentEmail })
        });
        if (r.ok) settingsRes = await r.json().catch(() => null);
      } else if (typeof window !== 'undefined' && window.__AGContextMeterSettings?.ok) {
        settingsRes = window.__AGContextMeterSettings;
      }

      // 若在网络等待期间有更新的恢复请求完成或用户发生了最新主动修改，丢弃旧回包！
      if (thisSeq < restoreRequestSeq || userActionSeq > startActionSeq) {
        return;
      }

      if (settingsRes?.ok) {
        const savedView = settingsRes.savedHeatView || settingsRes.uiPreferences?.savedHeatView;
        if (savedView && ['daily', 'weekly', 'monthly', 'yearly', 'cum'].includes(savedView)) {
          switchHeatView(savedView, false);
        }
        const savedLang = settingsRes.panelLanguage || settingsRes.uiPreferences?.panelLanguage;
        if (savedLang && ['zh-CN', 'zh-TW', 'en'].includes(savedLang) && savedLang !== currentPanelLanguage) {
          await applyPanelLanguage(savedLang, { persist: false });
        }
        const savedUpgradeNotice = settingsRes.uiPreferences?.officialOnlyUpgradeNotice;
        if (typeof savedUpgradeNotice === 'boolean' && savedUpgradeNotice !== officialOnlyUpgradeNotice &&
            !btnHakimiUpgradeOfficialOnly?.disabled) {
          officialOnlyUpgradeNotice = savedUpgradeNotice;
          renderHakimiUpgradeState();
        }
        if (hydrateModelQuotaPrefs(settingsRes.uiPreferences)) {
          renderModelQuota(true);
        }
        if (typeof hydrateHiddenModelsPrefs === 'function') {
          hydrateHiddenModelsPrefs(settingsRes.uiPreferences);
        }
        if (typeof hydrateConvActionPrefs === 'function') {
          hydrateConvActionPrefs(settingsRes.uiPreferences);
        }
        if (typeof hydrateQuotaLocalSharePref === 'function') {
          hydrateQuotaLocalSharePref(settingsRes.uiPreferences);
        }
      } else {
        try {
          const localLang = localStorage?.getItem('ag_panel_language');
          if (localLang && ['zh-CN', 'zh-TW', 'en'].includes(localLang) && localLang !== currentPanelLanguage) {
            await applyPanelLanguage(localLang, { persist: false });
          }
        } catch {}
      }

      if (settingsRes?.ok && typeof window !== 'undefined') {
        window.__AGContextMeterSettings = {
          ok: true,
          uiPreferences: {
            ...(settingsRes.uiPreferences || {}),
            quotaShow5h: show5hQuota,
            quotaMinimized: userMinimized,
            quotaDisplayMode,
            hiddenModels: typeof getHiddenModelsList === 'function' ? getHiddenModelsList() : [],
            ...(typeof getConvActionPrefs === 'function' ? getConvActionPrefs() : {}),
            quotaLocalShareEnabled: typeof isQuotaLocalShareEnabled === 'function' ? isQuotaLocalShareEnabled() : false
          }
        };
      }
    } catch {}
  }

  let historySyncBusy = false;
  let pendingHistoryForce = false;
  let pendingHistorySync = false;
  async function syncTokenHistoryFromHost(force = false, opts = {}) {
    if (state.disposed) return;
    if (historySyncBusy) {
      if (force) {
        pendingHistoryForce = true;
      } else if (opts?.followUp) {
        pendingHistorySync = true;
      }
      return;
    }
    historySyncBusy = true;
    lastHistorySync = Date.now();
    try {
      if (typeof window !== 'undefined' && window.__AGContextMeterHistory) {
        if (!ANTIGRAVITY_TOKEN_DATA.updatedAt && !ANTIGRAVITY_TOKEN_DATA.summary?.grandTotalTokens) {
          applyTokenHistoryPayload(window.__AGContextMeterHistory);
        }
      }
      if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.getTokenHistory === 'function') {
        const res = await window.contextMeterAPI.getTokenHistory(Boolean(force));
        if (res?.ok && res.data) {
          if (typeof window !== 'undefined') window.__AGContextMeterHistory = res.data;
          applyTokenHistoryPayload(res.data);
        }
      } else if (typeof window !== 'undefined' && window.__AGContextMeterLive?.port) {
        const live = window.__AGContextMeterLive;
        const r = await fetch(`http://127.0.0.1:${live.port}/token-history`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-AG-Context-Token': live.token },
          body: JSON.stringify({ force: Boolean(force) })
        });
        if (r.ok) {
          const j = await r.json();
          if (j?.ok && j.data) {
            if (typeof window !== 'undefined') window.__AGContextMeterHistory = j.data;
            applyTokenHistoryPayload(j.data);
          }
        }
      }
    } catch {}
    finally {
      historySyncBusy = false;
      if (!state.disposed && !state.quotaSynced) {
        state.quotaSynced = true;
        renderModelQuota(true);
      }
      if (pendingHistoryForce) {
        pendingHistoryForce = false;
        pendingHistorySync = false;
        void syncTokenHistoryFromHost(true);
      } else if (pendingHistorySync) {
        pendingHistorySync = false;
        void syncTokenHistoryFromHost(false);
      }
    }
  }

  function openGithubRepo(pathSuffix = '') {
    const url = 'https://github.com/cli117/antigravity-hakimi' + pathSuffix;
    if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.openExternal === 'function') {
      window.contextMeterAPI.openExternal(url);
    } else {
      window.open?.(url, '_blank');
    }
  }

  el('btn-github-repo')?.addEventListener('click', () => openGithubRepo());
  el('btn-github-repo-ctx')?.addEventListener('click', () => openGithubRepo());

  function renderHeatmapGrid(forceRebuild = false) {
    const colsBox = el('h-grid-cols');
    const monthsBox = el('h-months');
    if (!colsBox || !monthsBox) return;
    const win = computeTimelineWindow();
    const sig = `${win.firstStr}:${formatLocalYmd(win.winStart)}:${Object.keys(ANTIGRAVITY_TOKEN_DATA.dailyMap).length}`;
    if (!forceRebuild && colsBox.children.length > 0 && colsBox.getAttribute('data-sig') === sig) return;

    colsBox.replaceChildren();
    monthsBox.replaceChildren();
    colsBox.setAttribute('data-sig', sig);

    const todayKey = formatLocalYmd(win.today);
    const list = [];
    for (let i = 0; i < win.totalDays; i++) {
      const d = addDays(win.winStart, i);
      const key = formatLocalYmd(d);
      const isFuture = d.getTime() > win.today.getTime();
      const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[key];
      list.push({ date: d, key, tokens: rec ? rec.total : 0, rec, isFuture, isToday: key === todayKey });
    }

    const monthMarkers = [];
    let lastM = -1;
    let lastCol = -10;

    for (let c = 0; c < 52; c++) {
      const col = document.createElement('div');
      col.className = 'heat-week-col';
      const slice = list.slice(c * 7, (c + 1) * 7);
      const mNum = slice[0].date.getMonth() + 1;
      if (mNum !== lastM) {
        if (c - lastCol >= 3 && 52 - c >= 2) {
          monthMarkers.push({ month: mNum, colIdx: c });
          lastCol = c;
        }
        lastM = mNum;
      }

      slice.forEach(item => {
        const cell = document.createElement('div');
        const lvl = getLvl(item.tokens);
        cell.className = `heat-cell lvl-${lvl}${item.isFuture ? ' is-future' : ''}${item.isToday ? ' is-today' : ''}`;
        cell.setAttribute('data-date', item.key);
        cell.setAttribute('data-tokens', String(item.tokens));

        const showPop = () => {
          const d = item.date;
          const dateLabel = currentPanelLanguage === 'en'
            ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
            : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
          heatPopDate.textContent = `${dateLabel}${item.isToday ? t('heat.today') : (item.key === win.firstStr ? t('heat.firstUse') : '')}`;
          heatPopVal.textContent = item.tokens > 0 ? `${fmtYi(item.tokens)} Tokens` : (item.isFuture ? t('heat.future') : '0 Tokens');
          if (item.rec) {
            const dayCacheTotal = (Number(item.rec.input) || 0) + (Number(item.rec.cache) || 0);
            const dayCachePct = dayCacheTotal > 0 ? ` (${((Number(item.rec.cache) / dayCacheTotal) * 100).toFixed(1)}%)` : '';
            heatPopDet.innerHTML = `
              <div class="pop-det-col"><span class="pop-det-val">Prompt: ${fmtYi(item.rec.input)}</span><span class="pop-det-trans">${t('heat.prompt')}</span></div>
              <div class="pop-det-col"><span class="pop-det-val">Output: ${fmtYi(item.rec.output)}</span><span class="pop-det-trans">${t('heat.output')}</span></div>
              <div class="pop-det-col"><span class="pop-det-val">Cache: ${fmtYi(item.rec.cache)}${dayCachePct}</span><span class="pop-det-trans">${t('heat.cache')}</span></div>
            `.trim();
            heatPopDet.style.display = 'flex';
          } else {
            heatPopDet.style.display = 'none';
          }
          const r = cell.getBoundingClientRect();
          heatPop.style.left = `${r.left + r.width / 2}px`;
          heatPop.style.top = `${r.top - 6}px`;
          showHeatPopover();
        };

        cell.addEventListener('mouseenter', showPop);
        cell.addEventListener('mouseleave', hidePopover);
        cell.addEventListener('click', showPop);

        col.appendChild(cell);
      });
      colsBox.appendChild(col);
    }

    const shortMonthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    monthMarkers.forEach(mm => {
      const lbl = document.createElement('span');
      lbl.className = 'heat-month-item';
      lbl.style.left = `${mm.colIdx * 13}px`;
      lbl.textContent = currentPanelLanguage === 'en' ? (shortMonthsEn[mm.month - 1] || `${mm.month}`) : `${mm.month}月`;
      monthsBox.appendChild(lbl);
    });

    updateSummaryBar('daily', list.map(x => x.key));
  }

  function renderHeatmapWeekly() {
    const box = el('h-weekly-box');
    if (!box) return;
    box.replaceChildren();

    const scale = getEffectiveHeatmapScale();
    const [cEmpty, c1, c2, c3, c4] = scale;
    const win = computeTimelineWindow();
    const totalWeeks = 52;
    const weeksData = [];
    let max = 1;

    for (let c = 0; c < totalWeeks; c++) {
      let sum = 0;
      let sDate = null, eDate = null;
      for (let r = 0; r < 7; r++) {
        const d = addDays(win.winStart, c * 7 + r);
        const k = formatLocalYmd(d);
        if (!sDate) sDate = d;
        eDate = d;
        const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[k];
        if (rec) sum += rec.total;
      }
      if (sum > max) max = sum;
      weeksData.push({ sum, sDate, eDate, startKey: formatLocalYmd(sDate) });
    }

    weeksData.forEach(w => {
      const col = document.createElement('div');
      col.className = 'w-bar-col';
      col.setAttribute('data-week-start', w.startKey);
      const fill = document.createElement('div');
      fill.className = 'w-bar-fill';
      const pct = Math.max(3, (w.sum / max) * 100);
      fill.style.height = `${pct}%`;
      const lvl = getLvlForRange(w.sum, 'week', max);
      fill.style.backgroundColor = w.sum === 0 ? cEmpty : (scale[lvl] || c4);
      col.appendChild(fill);

      const showPop = () => {
        const weekDates = [];
        for (let r = 0; r < 7; r++) weekDates.push(formatLocalYmd(addDays(w.sDate, r)));
        const tokAgg = calculateIntervalTokens(ANTIGRAVITY_TOKEN_DATA.dailyMap, weekDates, {
          todayStr: formatLocalYmd(win.today)
        });
        heatPopDate.textContent = `${w.sDate.getFullYear()}.${w.sDate.getMonth() + 1}.${w.sDate.getDate()} - ${w.eDate.getMonth() + 1}.${w.eDate.getDate()}`;
        heatPopVal.textContent = w.sum > 0 ? `${fmtYi(w.sum)} Tokens` : '0 Tokens';
        heatPopDet.innerHTML = `<span>${t('heat.weeklyTotal', { avg: fmtYi(tokAgg.dailyAverageTokens) })}</span>`;
        heatPopDet.style.display = 'block';
        const r = col.getBoundingClientRect();
        heatPop.style.left = `${r.left + r.width / 2}px`;
        heatPop.style.top = `${r.top - 6}px`;
        showHeatPopover();
      };

      col.addEventListener('mouseenter', showPop);
      col.addEventListener('mouseleave', hidePopover);
      col.addEventListener('click', showPop);

      box.appendChild(col);
    });

    const allWinDates = [];
    for (let i = 0; i < win.totalDays; i++) allWinDates.push(formatLocalYmd(addDays(win.winStart, i)));
    updateSummaryBar('weekly', allWinDates);
  }

  function renderHeatmapCum() {
    const cvs = el('h-cum-canvas');
    if (!cvs || !cvs.getContext) return;
    const ctx = cvs.getContext('2d');
    const rect = cvs.getBoundingClientRect ? cvs.getBoundingClientRect() : { width: 670 };
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const width = (rect.width || 670);
    const height = 100;
    cvs.width = width * dpr;
    cvs.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    const win = computeTimelineWindow();
    const map = ANTIGRAVITY_TOKEN_DATA.dailyMap || {};
    const winStartKey = formatLocalYmd(win.winStart);
    // 计算窗口起点之前的历史滚存基数（支持跨年翻页时累计曲线连续）
    let running = 0;
    for (const [k, rec] of Object.entries(map)) {
      if (k < winStartKey && rec?.total > 0) running += rec.total;
    }

    const activeEnd = win.winEnd.getTime() > win.today.getTime() ? win.today : win.winEnd;
    const plotDays = Math.max(1, Math.floor((activeEnd.getTime() - win.winStart.getTime()) / 86400000) + 1);
    const points = [];

    for (let i = 0; i < plotDays; i++) {
      const d = addDays(win.winStart, i);
      const k = formatLocalYmd(d);
      const rec = map[k];
      if (rec) running += rec.total;
      points.push({ date: d, key: k, val: running });
    }

    const max = running || 1;
    const denom = Math.max(1, points.length - 1);
    const step = points.length === 1 ? width : (width / denom);

    const scale = getEffectiveHeatmapScale();
    const strokeColor = customColors.tokenAccent || scale[4];
    const strokeRgb = hexToRgb(normalizeHex(strokeColor)) || { r: 192, g: 132, b: 252 };
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, `rgba(${strokeRgb.r}, ${strokeRgb.g}, ${strokeRgb.b}, 0.36)`);
    grad.addColorStop(1, `rgba(${strokeRgb.r}, ${strokeRgb.g}, ${strokeRgb.b}, 0.02)`);

    ctx.beginPath();
    ctx.moveTo(0, height);
    points.forEach((pt, idx) => {
      const x = points.length === 1 ? width / 2 : idx * step;
      const y = height - (pt.val / max) * (height - 12);
      ctx.lineTo(x, y);
    });
    if (points.length === 1) {
      const y = height - (points[0].val / max) * (height - 12);
      ctx.lineTo(width, y);
    }
    ctx.lineTo(width, height);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    points.forEach((pt, idx) => {
      const x = points.length === 1 ? 0 : idx * step;
      const y = height - (pt.val / max) * (height - 12);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    if (points.length === 1) {
      const y = height - (points[0].val / max) * (height - 12);
      ctx.lineTo(width, y);
    }
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    cvs.onmousemove = e => {
      const r = cvs.getBoundingClientRect();
      const mouseX = e.clientX - r.left;
      const idx = points.length === 1 ? 0 : Math.min(points.length - 1, Math.max(0, Math.round(mouseX / step)));
      const pt = points[idx];
      const cumDates = [];
      for (const k of Object.keys(map)) {
        if (k <= pt.key) cumDates.push(k);
      }
      const tokAgg = calculateIntervalTokens(map, cumDates, {
        todayStr: formatLocalYmd(win.today)
      });
      const cumDateLabel = currentPanelLanguage === 'en'
        ? `${pt.date.getFullYear()}-${String(pt.date.getMonth() + 1).padStart(2, '0')}-${String(pt.date.getDate()).padStart(2, '0')}`
        : `${pt.date.getFullYear()}年${pt.date.getMonth() + 1}月${pt.date.getDate()}日`;
      heatPopDate.textContent = `${cumDateLabel}${t('heat.cumSuffix')}`;
      heatPopVal.textContent = `${fmtYi(pt.val)} Tokens`;
      heatPopDet.innerHTML = `<span>${t('heat.cumTotal', { avg: fmtYi(tokAgg.dailyAverageTokens) })}</span>`;
      heatPopDet.style.display = 'block';
      heatPop.style.left = `${e.clientX}px`;
      heatPop.style.top = `${r.top + (height - (pt.val / max) * (height - 12)) - 6}px`;
      showHeatPopover();
    };
    cvs.onmouseleave = hidePopover;

    const allWinDates = [];
    for (let i = 0; i < win.totalDays; i++) allWinDates.push(formatLocalYmd(addDays(win.winStart, i)));
    updateSummaryBar('cum', allWinDates);
  }

  function updateSummaryBar(viewType, dateKeys = []) {
    const sumTokensEl = el('h-sum-tokens');
    const sumDailyAvgEl = el('h-sum-daily-avg');
    const sumActiveAvgEl = el('h-sum-active-avg');
    if (!sumTokensEl) return;

    const win = computeTimelineWindow();
    const todayStr = formatLocalYmd(win.today);
    const tokAgg = calculateIntervalTokens(ANTIGRAVITY_TOKEN_DATA.dailyMap, dateKeys, { todayStr });

    sumTokensEl.textContent = `${fmtYi(tokAgg.totalTokens)} Tokens`;
    if (sumDailyAvgEl) sumDailyAvgEl.textContent = `${fmtYi(tokAgg.dailyAverageTokens)} Tokens`;
    if (sumActiveAvgEl) sumActiveAvgEl.textContent = t('heat.activeDays', { avg: fmtYi(tokAgg.activeDailyAverageTokens), days: tokAgg.activeDays });
    const sumCacheRateEl = el('h-sum-cache-rate');
    if (sumCacheRateEl) {
      sumCacheRateEl.textContent = tokAgg.cacheHitRate != null ? `${tokAgg.cacheHitRate.toFixed(1)}%` : '--%';
    }
  }

  function renderHeatmapMonthly() {
    const box = el('h-monthly-box');
    if (!box) return;
    box.replaceChildren();

    const scrollBox = el('h-scroll-box') || box.parentElement;
    const rect = scrollBox && typeof scrollBox.getBoundingClientRect === 'function' ? scrollBox.getBoundingClientRect() : null;
    const W = (rect && rect.width > 200) ? Math.floor(rect.width - 16) : 670;
    const H = 95;

    const scale = getEffectiveHeatmapScale();
    const win = computeTimelineWindow();
    const today = win.today;
    const todayKey = formatLocalYmd(today);

    // 计算当前所选月 (按 heatMonthOffset 自然月偏移)
    const targetDate = new Date(today.getFullYear(), today.getMonth() + heatMonthOffset, 1);
    const targetYear = targetDate.getFullYear();
    const targetMonth = targetDate.getMonth();
    const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();

    const gap = 5;
    let bestR = 1, bestC = daysInMonth, bestS = 0;
    for (let r = 1; r <= 7; r++) {
      const c = Math.ceil(daysInMonth / r);
      const s = Math.min((W - (c - 1) * gap) / c, (H - (r - 1) * gap) / r);
      if (s > bestS) {
        bestS = s;
        bestR = r;
        bestC = c;
      }
    }
    bestS = Math.floor(bestS);
    const showDayNum = bestS >= 22;

    const grid = document.createElement('div');
    grid.className = 'heat-month-grid';
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = `repeat(${bestC}, ${bestS}px)`;
    grid.style.gridAutoRows = `${bestS}px`;
    grid.style.gap = `${gap}px`;
    grid.style.justifyContent = 'center';
    grid.style.alignContent = 'center';
    grid.style.height = `${H}px`;

    const dateKeys = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(targetYear, targetMonth, day);
      const k = formatLocalYmd(d);
      dateKeys.push(k);
      const isFuture = d.getTime() > today.getTime();
      const isToday = k === todayKey;
      const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[k];
      const tokens = rec ? rec.total : 0;
      const lvl = getLvl(tokens);

      const cell = document.createElement('div');
      cell.className = `heat-month-cell heat-cell lvl-${lvl}${isFuture ? ' is-future' : ''}${isToday ? ' is-today' : ''}`;
      cell.style.width = `${bestS}px`;
      cell.style.height = `${bestS}px`;
      cell.style.backgroundColor = scale[lvl];
      cell.setAttribute('data-date', k);
      cell.setAttribute('data-tokens', String(tokens));

      if (showDayNum) {
        const numSpan = document.createElement('span');
        numSpan.className = 'heat-month-cell-num';
        numSpan.textContent = String(day);
        cell.appendChild(numSpan);
      }

      const showPop = () => {
        const mDateLabel = currentPanelLanguage === 'en'
          ? `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          : `${targetYear}年${targetMonth + 1}月${day}日`;
        heatPopDate.textContent = `${mDateLabel}${isToday ? t('heat.today') : ''}`;
        heatPopVal.textContent = tokens > 0 ? `${fmtYi(tokens)} Tokens` : (isFuture ? t('heat.future') : '0 Tokens');
        if (rec) {
          const mCacheTotal = (Number(rec.input) || 0) + (Number(rec.cache) || 0);
          const mCachePct = mCacheTotal > 0 ? ` (${((Number(rec.cache) / mCacheTotal) * 100).toFixed(1)}%)` : '';
          heatPopDet.innerHTML = `
            <div class="pop-det-col"><span class="pop-det-val">Prompt: ${fmtYi(rec.input)}</span><span class="pop-det-trans">${t('heat.prompt')}</span></div>
            <div class="pop-det-col"><span class="pop-det-val">Output: ${fmtYi(rec.output)}</span><span class="pop-det-trans">${t('heat.output')}</span></div>
            <div class="pop-det-col"><span class="pop-det-val">Cache: ${fmtYi(rec.cache)}${mCachePct}</span><span class="pop-det-trans">${t('heat.cache')}</span></div>
          `.trim();
          heatPopDet.style.display = 'flex';
        } else {
          heatPopDet.style.display = 'none';
        }
        const r = cell.getBoundingClientRect();
        heatPop.style.left = `${r.left + r.width / 2}px`;
        heatPop.style.top = `${r.top - 6}px`;
        showHeatPopover();
      };

      cell.addEventListener('mouseenter', showPop);
      cell.addEventListener('mouseleave', hidePopover);
      cell.addEventListener('click', showPop);

      grid.appendChild(cell);
    }

    box.appendChild(grid);
    updateSummaryBar('monthly', dateKeys);
  }

  function renderHeatmapYearly() {
    const box = el('h-yearly-box');
    if (!box) return;
    box.replaceChildren();

    const scrollBox = el('h-scroll-box') || box.parentElement;
    const rect = scrollBox && typeof scrollBox.getBoundingClientRect === 'function' ? scrollBox.getBoundingClientRect() : null;
    const W = (rect && rect.width > 200) ? Math.floor(rect.width - 16) : 670;
    const H = 95;

    const scale = getEffectiveHeatmapScale();
    const win = computeTimelineWindow();
    const today = win.today;
    const thisYear = today.getFullYear();
    const thisMonth = today.getMonth();
    const targetYear = thisYear + heatYearOffset;

    const monthsData = [];
    const allYearDates = [];
    let maxMonthTokens = 1;

    for (let m = 0; m < 12; m++) {
      const daysCount = new Date(targetYear, m + 1, 0).getDate();
      let mTokens = 0;
      const mDates = [];
      for (let d = 1; d <= daysCount; d++) {
        const dateObj = new Date(targetYear, m, d);
        const k = formatLocalYmd(dateObj);
        mDates.push(k);
        allYearDates.push(k);
        const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[k];
        if (rec) mTokens += rec.total;
      }
      const isCurrent = (targetYear === thisYear && m === thisMonth);
      const isFuture = (targetYear > thisYear || (targetYear === thisYear && m > thisMonth));
      if (!isFuture && mTokens > maxMonthTokens) {
        maxMonthTokens = mTokens;
      }
      const shortMonthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      monthsData.push({
        monthIndex: m,
        monthName: currentPanelLanguage === 'en' ? (shortMonthsEn[m] || `${m + 1}`) : `${m + 1}月`,
        tokens: mTokens,
        dates: mDates,
        isCurrent,
        isFuture
      });
    }

    const createSvgNode = tag => {
      if (typeof document !== 'undefined' && typeof document.createElementNS === 'function') {
        return document.createElementNS('http://www.w3.org/2000/svg', tag);
      }
      return document.createElement(tag);
    };

    const svg = createSvgNode('svg');
    svg.setAttribute('class', 'heat-yearly-svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));

    const Rmin = 6;
    const Rmax = 24;
    const colW = W / 12;
    const cy = 42;

    let peakMonthIndex = -1;
    let peakTokens = 0;
    monthsData.forEach(item => {
      if (!item.isFuture && item.tokens > peakTokens) {
        peakTokens = item.tokens;
        peakMonthIndex = item.monthIndex;
      }
    });

    monthsData.forEach((item, idx) => {
      const cx = colW * idx + colW / 2;
      const g = createSvgNode('g');
      g.setAttribute('class', 'heat-yearly-bubble-group');
      g.style.animationDelay = `${idx * 20}ms`;

      let radius = Rmin;
      if (!item.isFuture && item.tokens > 0) {
        const ratio = Math.sqrt(item.tokens / maxMonthTokens);
        radius = Rmin + ratio * (Rmax - Rmin);
      }

      const lvl = item.isFuture ? 0 : getLvlForRange(item.tokens, 'month', maxMonthTokens);
      const fillCol = item.isFuture ? 'transparent' : (scale[lvl] || scale[0]);

      const circle = createSvgNode('circle');
      circle.setAttribute('class', 'bubble-main');
      circle.setAttribute('cx', String(cx));
      circle.setAttribute('cy', String(cy));
      circle.setAttribute('r', String(radius));
      circle.setAttribute('fill', fillCol);
      circle.setAttribute('stroke', item.isFuture ? 'rgba(255,255,255,0.18)' : (item.monthIndex === peakMonthIndex ? 'var(--ag-text-primary)' : 'rgba(255,255,255,0.08)'));
      circle.setAttribute('stroke-width', item.monthIndex === peakMonthIndex ? '2' : '1');

      if (item.isFuture) {
        circle.setAttribute('stroke-dasharray', '2,2');
      }

      g.appendChild(circle);

      if (item.isCurrent) {
        const activeRing = createSvgNode('circle');
        activeRing.setAttribute('cx', String(cx));
        activeRing.setAttribute('cy', String(cy));
        activeRing.setAttribute('r', String(radius + 4));
        activeRing.setAttribute('fill', 'none');
        activeRing.setAttribute('stroke', 'var(--ag-custom-token-accent,var(--ag-token-accent-default,#a78bfa))');
        activeRing.setAttribute('stroke-width', '1.5');
        activeRing.setAttribute('stroke-dasharray', '3,3');
        g.appendChild(activeRing);
      }

      if (item.monthIndex === peakMonthIndex && item.tokens > 0) {
        const peakBadge = createSvgNode('text');
        peakBadge.setAttribute('x', String(cx));
        peakBadge.setAttribute('y', String(cy - radius - 5));
        peakBadge.setAttribute('text-anchor', 'middle');
        peakBadge.setAttribute('font-size', '8.5');
        peakBadge.setAttribute('font-weight', '600');
        peakBadge.setAttribute('fill', 'var(--ag-custom-token-accent,var(--ag-token-accent-default,#a78bfa))');
        peakBadge.textContent = t('heat.peak');
        g.appendChild(peakBadge);
      }

      const text = createSvgNode('text');
      text.setAttribute('x', String(cx));
      text.setAttribute('y', String(H - 12));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-size', '10');
      text.setAttribute('fill', item.isCurrent ? 'var(--ag-text-primary)' : 'var(--ag-text-muted)');
      text.setAttribute('font-weight', item.isCurrent ? '600' : '400');
      text.textContent = item.monthName;
      g.appendChild(text);

      const showPop = () => {
        const tokAgg = calculateIntervalTokens(ANTIGRAVITY_TOKEN_DATA.dailyMap, item.dates, {
          todayStr: formatLocalYmd(win.today)
        });
        const yearMonthLabel = currentPanelLanguage === 'en' ? `${item.monthName} ${targetYear}` : `${targetYear}年${item.monthName}`;
        heatPopDate.textContent = `${yearMonthLabel}${item.isCurrent ? t('heatmap.pop.inProgress') : (item.monthIndex === peakMonthIndex ? t('heatmap.pop.peak') : '')}`;
        heatPopVal.textContent = item.tokens > 0 ? `${fmtYi(item.tokens)} Tokens` : (item.isFuture ? t('heatmap.pop.future') : '0 Tokens');
        heatPopDet.innerHTML = `<span>${t('heatmap.pop.monthlyDet', { avg: fmtYi(tokAgg.dailyAverageTokens), days: tokAgg.activeDays })}</span>`;
        heatPopDet.style.display = 'block';

        const r = g.getBoundingClientRect ? g.getBoundingClientRect() : { left: cx, top: cy, width: radius * 2 };
        heatPop.style.left = `${r.left + (r.width || 0) / 2}px`;
        heatPop.style.top = `${r.top - 6}px`;
        showHeatPopover();
      };

      g.addEventListener('mouseenter', showPop);
      g.addEventListener('mouseleave', hidePopover);
      g.addEventListener('click', showPop);

      svg.appendChild(g);
    });

    box.appendChild(svg);
    updateSummaryBar('yearly', allYearDates);
  }

  // 统一生成徽章、悬浮提示与速览卡片的状态数据
  function resolveDisplayStatus(d) {
    const ec = d?.errorClassification;
    let kind = ec?.kind || (d?.exceeded ? 'context_overflow' : d?.network ? 'network_error' : d?.error ? 'unknown' : 'none');

    // 如果没有显示分类但存在明确标志
    if (d?.exceeded) kind = 'context_overflow';

    if (kind === 'context_overflow' || d?.exceeded) {
      const sLimit = d?.serviceLimit || ec?.serviceLimit;
      const limStatus = sLimit ? t('diag.ctx.statusLim', { lim: short(sLimit) }) : '';
      const limTakeaway = sLimit ? t('diag.ctx.statusLim', { lim: fmt(sLimit) }) : '';
      return {
        kind: 'context_overflow',
        badgeText: t('diag.ctx.badge'),
        amountText: t('diag.ctx.amount'),
        keyBadgeText: t('diag.ctx.keyBadge'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.ctx.hover'),
        tipTitle: t('diag.ctx.tipTitle'),
        tipPct: t('diag.ctx.tipPct'),
        tipDetail: sLimit ? t('diag.ctx.tipDetailLim', { lim: fmtBubbleToken(sLimit) }) : t('diag.ctx.tipDetailDef'),
        statusText: t('diag.ctx.status', { lim: limStatus }),
        keyTakeaway: t('diag.ctx.takeaway', { lim: limTakeaway }),
        isError: true,
        isOverflow: true
      };
    }

    if (kind === 'quota_exhausted') {
      const pool = ec?.modelOrPool || d?.model || t('diag.quota.defPool');
      const resetStr = ec?.resetTimeZh ? t('diag.quota.reset', { time: ec.resetTimeZh }) : '';
      return {
        kind: 'quota_exhausted',
        badgeText: t('diag.quota.badge'),
        amountText: t('diag.quota.amount'),
        keyBadgeText: t('diag.quota.badge'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.quota.hover'),
        tipTitle: t('diag.quota.tipTitle'),
        tipPct: t('diag.quota.tipPct'),
        tipDetail: t('diag.quota.tipDetail', { pool, reset: resetStr }),
        statusText: t('diag.quota.status', { pool, reset: resetStr }),
        keyTakeaway: t('diag.quota.takeaway', { pool, reset: resetStr }),
        isError: true,
        isOverflow: false
      };
    }

    if (kind === 'rate_limited') {
      const retryStr = ec?.retryAfterSec ? t('diag.rate.retry', { sec: ec.retryAfterSec }) : '';
      return {
        kind: 'rate_limited',
        badgeText: t('diag.rate.badge'),
        amountText: t('diag.rate.amount'),
        keyBadgeText: t('diag.rate.amount'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.rate.hover'),
        tipTitle: t('diag.rate.tipTitle'),
        tipPct: t('diag.rate.tipPct'),
        tipDetail: t('diag.rate.tipDetail', { retry: retryStr }),
        statusText: t('diag.rate.status', { retry: retryStr }),
        keyTakeaway: t('diag.rate.takeaway', { retry: retryStr }),
        isError: true,
        isOverflow: false
      };
    }

    if (kind === 'network_error' || d?.network) {
      const cleanDiag = ec?.diagnostic || t('diag.net.defDiag');
      return {
        kind: 'network_error',
        badgeText: t('diag.net.badge'),
        amountText: t('diag.net.amount'),
        keyBadgeText: t('diag.net.amount'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.net.hover'),
        tipTitle: t('diag.net.tipTitle'),
        tipPct: t('diag.net.tipPct'),
        tipDetail: t('diag.net.tipDetail', { diag: cleanDiag }),
        statusText: t('diag.net.status', { diag: cleanDiag }),
        keyTakeaway: t('diag.net.takeaway', { diag: cleanDiag }),
        isError: true,
        isOverflow: false
      };
    }

    if (kind === 'auth_error') {
      return {
        kind: 'auth_error',
        badgeText: t('diag.auth.badge'),
        amountText: t('diag.auth.amount'),
        keyBadgeText: t('diag.auth.keyBadge'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.auth.hover'),
        tipTitle: t('diag.auth.tipTitle'),
        tipPct: t('diag.auth.tipPct'),
        tipDetail: t('diag.auth.tipDetail'),
        statusText: t('diag.auth.status'),
        keyTakeaway: t('diag.auth.takeaway'),
        isError: true,
        isOverflow: false
      };
    }

    if (kind === 'service_unavailable') {
      return {
        kind: 'service_unavailable',
        badgeText: t('diag.svc.badge'),
        amountText: t('diag.svc.amount'),
        keyBadgeText: t('diag.svc.amount'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.svc.hover'),
        tipTitle: t('diag.svc.tipTitle'),
        tipPct: t('diag.svc.tipPct'),
        tipDetail: t('diag.svc.tipDetail'),
        statusText: t('diag.svc.status'),
        keyTakeaway: t('diag.svc.takeaway'),
        isError: true,
        isOverflow: false
      };
    }

    if (kind === 'canceled') {
      return {
        kind: 'canceled',
        badgeText: t('diag.cancel.badge'),
        amountText: t('diag.cancel.amount'),
        keyBadgeText: t('diag.cancel.badge'),
        pillClass: 'key-pill pill-muted',
        hoverExtra: t('diag.cancel.hover'),
        tipTitle: t('diag.cancel.tipTitle'),
        tipPct: t('diag.cancel.tipPct'),
        tipDetail: t('diag.cancel.tipDetail'),
        statusText: t('diag.cancel.status'),
        keyTakeaway: t('diag.cancel.takeaway'),
        isError: false,
        isOverflow: false
      };
    }

    if (d?.error) {
      const diag = ec?.diagnostic || d.error;
      return {
        kind: 'unknown',
        badgeText: t('diag.unknown.badge'),
        amountText: t('diag.unknown.amount'),
        keyBadgeText: t('diag.unknown.keyBadge'),
        pillClass: 'key-pill pill-danger',
        hoverExtra: t('diag.unknown.hover'),
        tipTitle: t('diag.unknown.tipTitle'),
        tipPct: t('diag.unknown.tipPct'),
        tipDetail: t('diag.unknown.tipDetail', { diag }),
        statusText: t('diag.unknown.status', { diag }),
        keyTakeaway: t('diag.unknown.takeaway', { diag }),
        isError: true,
        isOverflow: false
      };
    }

    return {
      kind: 'none',
      badgeText: '',
      amountText: '',
      keyBadgeText: '',
      pillClass: 'key-pill pill-good',
      hoverExtra: '',
      tipTitle: '',
      tipPct: '',
      tipDetail: '',
      statusText: '',
      keyTakeaway: '',
      isError: false,
      isOverflow: false
    };
  }


  function updateRingAndBubble(d, pct, danger, stale) {
    const ringFill = el('ring-fill');
    const tipTitle = el('ctx-tip-title');
    const tipPct = el('ctx-tip-pct');
    const tipDetail = el('ctx-tip-detail');

    // 区分常态颜色与高占用告警状态
    let occupancy = 'normal';
    if (danger || (pct != null && pct >= 90)) {
      occupancy = 'danger';
    } else if ((pct != null && pct >= 75) || stale) {
      occupancy = 'warn';
    }
    host.setAttribute('data-occupancy', occupancy);

    // 1. 圆环进度与未知容量状态表达（未知容量绝不画成 0% 或 100%）
    if (ringFill) {
      if (d?.exceeded) {
        ringFill.setAttribute('data-ring-state', 'exceeded');
        ringFill.setAttribute('stroke-dasharray', `${RING_CIRCUMFERENCE.toFixed(2)} ${RING_CIRCUMFERENCE.toFixed(2)}`);
        ringFill.style.opacity = '1';
      } else if (pct != null) {
        ringFill.setAttribute('data-ring-state', 'determinate');
        if (pct <= 0) {
          ringFill.setAttribute('stroke-dasharray', `0 ${RING_CIRCUMFERENCE.toFixed(2)}`);
          ringFill.style.opacity = '0';
        } else {
          const arcLen = Math.max(1.8, (Math.min(100, pct) / 100) * RING_CIRCUMFERENCE);
          ringFill.setAttribute('stroke-dasharray', `${arcLen.toFixed(2)} ${RING_CIRCUMFERENCE.toFixed(2)}`);
          ringFill.style.opacity = '1';
        }
      } else {
        // 容量未知 / 仅估算 / 尚未就绪：使用均匀虚线环段表示非确定比例，不画成 0% 空环或 100% 满环
        ringFill.setAttribute('data-ring-state', d?.estimated ? 'estimated' : 'unknown');
        ringFill.setAttribute('stroke-dasharray', '3.2 4.97');
        ringFill.style.opacity = '0.55';
      }
    }

    // 2. 悬停信息气泡三层文案（标题 — 使用比例 — 用量与容量）
    if (!tipTitle || !tipPct || !tipDetail) return;

    const disp = resolveDisplayStatus(d);
    if (disp.isError || disp.kind === 'canceled') {
      tipTitle.textContent = disp.tipTitle;
      tipPct.textContent = disp.tipPct;
      tipDetail.textContent = disp.tipDetail;
    } else if (stale && d?.actual != null && d?.budget) {
      const usedRound = Math.min(100, Math.max(0, Math.round((d.actual / d.budget) * 100)));
      const remRound = Math.max(0, 100 - usedRound);
      tipTitle.textContent = t('tip.title.stale');
      tipPct.textContent = t('tip.pct.staleVal', { used: usedRound, rem: remRound });
      tipDetail.textContent = t('tip.detail.usedOfBudget', { used: fmtBubbleToken(d.actual), budget: fmtBubbleToken(d.budget), inc: '' });
    } else if (stale) {
      tipTitle.textContent = t('tip.title.stale');
      tipPct.textContent = t('tip.pct.staleUnknown');
      tipDetail.textContent = t('tip.detail.waitBg');
    } else if (d?.actual != null && d?.budget) {
      const rawPct = pct != null ? pct : (d.actual / d.budget) * 100;
      const usedRound = rawPct > 0 && rawPct < 1 ? 1 : Math.min(100, Math.max(0, Math.round(rawPct)));
      const remRound = Math.max(0, 100 - usedRound);
      if (rawPct >= 90) {
        tipTitle.textContent = t('tip.title.high90');
        tipPct.textContent = t('tip.pct.high90', { used: usedRound, rem: remRound });
      } else if (rawPct >= 75) {
        tipTitle.textContent = t('tip.title.high75');
        tipPct.textContent = t('tip.pct.high75', { used: usedRound, rem: remRound });
      } else {
        tipTitle.textContent = t('tip.title.normal');
        tipPct.textContent = t('tip.pct.normal', { used: usedRound, rem: remRound });
      }
      tipDetail.textContent = t('tip.detail.usedOfBudget', {
        used: fmtBubbleToken(d.actual),
        budget: fmtBubbleToken(d.budget),
        inc: ''
      });
    } else if (d?.actual != null && !d?.budget) {
      tipTitle.textContent = t('tip.title.normal');
      tipPct.textContent = t('tip.pct.noBudget');
      tipDetail.textContent = t('tip.detail.usedNoBudget', { used: fmtBubbleToken(d.actual) });
    } else if (d?.estimated || d?.estimate != null) {
      tipTitle.textContent = t('tip.title.est');
      tipPct.textContent = t('tip.pct.estOnly');
      const budgetPart = d.budget ? t('tip.detail.estBudgetPart', { budget: fmtBubbleToken(d.budget) }) : t('tip.detail.estNoBudgetPart');
      tipDetail.textContent = t('tip.detail.estUsed', { used: fmtBubbleToken(d.estimate), budget: budgetPart });
    } else {
      tipTitle.textContent = t('tip.title.normal');
      tipPct.textContent = t('tip.pct.notReady');
      tipDetail.textContent = t('tip.detail.readingSession');
    }

    if (state.tooltipOpen) positionContextTooltip();
  }

  function getEffectiveCacheMetrics(d) {
    if (!d) return null;
    if (d.cache && typeof d.cache === 'object') return d.cache;
    if (typeof computeCacheMetrics === 'function' && d.input != null && d.input > 0) {
      const cached = Number(d.cached || 0);
      const uncached = d.uncachedInput != null ? Number(d.uncachedInput) : Math.max(0, Number(d.input) - cached);
      return computeCacheMetrics(uncached, cached);
    }
    return null;
  }

  function syncCacheBadgeText() {
    const cacheBadge = el('badge-cache');
    const cacheAmount = el('cache-amount');
    const overflowCacheVal = el('overflow-cache-val');
    if (!cacheAmount) return;
    const isCompact = state.layoutMode === 'compact';
    const cm = state.route ? getEffectiveCacheMetrics(state.latest) : null;
    if (cm) {
      const pctStr = (cm.hitRate > 0 && cm.hitRate < 1) ? '<1' : String(Math.round(cm.hitRate));
      cacheAmount.textContent = isCompact ? `${pctStr}%` : t('badge.cacheWide', { pct: pctStr });
      cacheBadge?.setAttribute('data-cache-state', cm.level || 'good');
      if (cacheBadge) {
        const titleTxt = `${cm.level === 'low' ? t('cache.tip.titleLow', { pct: cm.hitRate.toFixed(1) }) : (cm.level === 'warn' ? t('cache.tip.titleWarn', { pct: cm.hitRate.toFixed(1) }) : t('cache.tip.title', { pct: cm.hitRate.toFixed(1) }))} · ${t('cache.tip.breakdown', { cached: fmtBubbleToken(cm.cachedTokens), uncached: fmtBubbleToken(cm.uncachedTokens), total: fmtBubbleToken(cm.totalInputTokens) })}`;
        cacheBadge.title = titleTxt;
        cacheBadge.setAttribute('aria-label', titleTxt);
      }
      if (overflowCacheVal) {
        overflowCacheVal.textContent = `${cm.hitRate.toFixed(1)}%`;
        overflowCacheVal.className = `overflow-item-val${cm.level === 'low' ? ' is-low' : (cm.level === 'warn' ? ' is-warn' : '')}`;
      }
    } else if (state.route && state.requestBusy) {
      cacheAmount.textContent = isCompact ? '…' : t('badge.cacheCalcWide');
      cacheBadge?.setAttribute('data-cache-state', 'idle');
      if (cacheBadge) {
        cacheBadge.title = t('badge.cacheTitleIdle');
        cacheBadge.setAttribute('aria-label', t('badge.cache.aria'));
      }
      if (overflowCacheVal) {
        overflowCacheVal.textContent = '…';
        overflowCacheVal.className = 'overflow-item-val';
      }
    } else {
      cacheAmount.textContent = isCompact ? '--%' : t('badge.cacheIdleWide');
      cacheBadge?.setAttribute('data-cache-state', 'idle');
      if (cacheBadge) {
        cacheBadge.title = t('badge.cacheTitleIdle');
        cacheBadge.setAttribute('aria-label', t('badge.cache.aria'));
      }
      if (overflowCacheVal) {
        overflowCacheVal.textContent = '--%';
        overflowCacheVal.className = 'overflow-item-val';
      }
    }
    if (activeTopbarTipKind === 'cache' && !isTopbarTipFeedback && el('topbar-action-tooltip')?.getAttribute('data-visible') === 'true') {
      syncTopbarActionTooltipContent('cache');
      positionTopbarActionTooltip(cacheBadge);
    }
  }

  function renderCacheSummarySection(d) {
    const cm = state.route ? getEffectiveCacheMetrics(d) : null;
    const sessCache = state.route && typeof summarizeSessionCache === 'function' ? summarizeSessionCache(state.sessionCalls) : null;
    const summaryEl = el('cache-summary');
    if (summaryEl) {
      summaryEl.setAttribute('data-cache-state', cm ? (cm.level || 'good') : 'idle');
      const cBadge = el('cache-badge');
      const cVal = el('cache-val');
      const cRead = el('cache-read');
      const cFresh = el('cache-fresh');
      const cSess = el('cache-session-rate');
      const cTakeaway = el('cache-takeaway');
      if (cm) {
        const pctFixed = cm.hitRate.toFixed(1);
        if (cBadge) {
          if (cm.level === 'high') { cBadge.textContent = t('cache.pill.high'); cBadge.className = 'key-pill pill-good'; }
          else if (cm.level === 'good') { cBadge.textContent = t('cache.pill.good'); cBadge.className = 'key-pill pill-good'; }
          else if (cm.level === 'cold') { cBadge.textContent = t('cache.pill.cold'); cBadge.className = 'key-pill pill-info'; }
          else if (cm.level === 'warn') { cBadge.textContent = t('cache.pill.warn'); cBadge.className = 'key-pill pill-warn'; }
          else if (cm.level === 'low') { cBadge.textContent = t('cache.pill.low'); cBadge.className = 'key-pill pill-danger'; }
          else { cBadge.textContent = t('cache.pill.idle'); cBadge.className = 'key-pill pill-muted'; }
        }
        if (cVal) cVal.textContent = `${pctFixed}%`;
        if (cRead) cRead.textContent = short(cm.cachedTokens);
        if (cFresh) cFresh.textContent = short(cm.uncachedTokens);
        if (cSess) cSess.textContent = sessCache ? `${sessCache.hitRate.toFixed(1)}%` : `${pctFixed}%`;
        if (cTakeaway) {
          if (cm.level === 'cold') {
            cTakeaway.textContent = t('cache.takeaway.cold', { total: fmt(cm.totalInputTokens), cached: fmt(cm.cachedTokens) });
          } else if (cm.level === 'low') {
            cTakeaway.textContent = t('cache.takeaway.low', { pct: pctFixed, uncached: fmt(cm.uncachedTokens) });
          } else if (cm.level === 'warn') {
            cTakeaway.textContent = t('cache.takeaway.warn', { pct: pctFixed, uncached: fmt(cm.uncachedTokens), cached: fmt(cm.cachedTokens) });
          } else if (cm.level === 'high') {
            cTakeaway.textContent = t('cache.takeaway.high', { pct: pctFixed, total: fmt(cm.totalInputTokens), cached: fmt(cm.cachedTokens), uncached: fmt(cm.uncachedTokens) });
          } else {
            cTakeaway.textContent = t('cache.takeaway.good', { pct: pctFixed, cached: fmt(cm.cachedTokens), uncached: fmt(cm.uncachedTokens) });
          }
        }
      } else {
        if (cBadge) { cBadge.textContent = t('cache.pill.idle'); cBadge.className = 'key-pill pill-muted'; }
        if (cVal) cVal.textContent = '—';
        if (cRead) cRead.textContent = '—';
        if (cFresh) cFresh.textContent = '—';
        if (cSess) cSess.textContent = '—';
        if (cTakeaway) cTakeaway.textContent = t('cache.takeaway.idle');
      }
    }
  }

  function syncSpeedBadgeText() {
    const sp = state.latest?.speed;
    const speedAmount = el('speed-amount');
    const overflowSpeedVal = el('overflow-speed-val');
    if (!speedAmount) return;
    const isCompact = state.layoutMode === 'compact';
    if (sp?.tps != null) {
      speedAmount.textContent = isCompact ? `${sp.tps}` : `${sp.tps} tok/s`;
      if (overflowSpeedVal) overflowSpeedVal.textContent = `${sp.tps} tok/s`;
    } else if (state.requestBusy) {
      const calcText = t('badge.speedCalc');
      speedAmount.textContent = isCompact ? '…' : calcText;
      if (overflowSpeedVal) overflowSpeedVal.textContent = calcText;
    } else {
      speedAmount.textContent = isCompact ? '--' : '-- tok/s';
      if (overflowSpeedVal) overflowSpeedVal.textContent = '-- tok/s';
    }
  }

  let isQuickCompactBusy = false;

  function formatKeyLimitDisplay(elLimit, budgetVal) {
    if (!elLimit) return;
    const val = Number(budgetVal || 0);
    if (!val || val <= 0) {
      elLimit.textContent = '—';
      elLimit.title = '';
      return;
    }
    elLimit.textContent = short(val);
    elLimit.title = '';
  }

  function renderQuickContextControls() {
    const btnTopCompact = el('btn-topbar-compact');
    const prevTopCompactHidden = btnTopCompact ? btnTopCompact.hidden : true;
    const hasSession = Boolean(state.route);

    if (btnTopCompact) {
      btnTopCompact.hidden = !hasSession;
      btnTopCompact.disabled = !hasSession || isQuickCompactBusy;
      btnTopCompact.setAttribute('aria-label', isQuickCompactBusy ? t('session.quick.compactBusy') : t('topbar.quick.compactTitle'));
    }

    if (activeTopbarTipKind === 'compact' && !isTopbarTipFeedback) {
      if (btnTopCompact?.hidden) {
        hideTopbarActionTooltip(true);
      } else {
        syncTopbarActionTooltipContent('compact');
        positionTopbarActionTooltip(btnTopCompact);
      }
    }

    if (prevTopCompactHidden !== (btnTopCompact ? btnTopCompact.hidden : true)) {
      scheduleLayoutSync();
    }
  }

  function getHostCsrfToken() {
    try {
      const fromConfig = typeof window !== 'undefined' ? window.__APP_CONFIG__?.csrfToken : null;
      if (fromConfig && typeof fromConfig === 'string') return fromConfig;
    } catch {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const fromStorage = window.localStorage.getItem('agy_session_csrf_token');
        if (fromStorage && typeof fromStorage === 'string') return fromStorage;
      }
    } catch {}
    return null;
  }

  async function triggerSessionCompact(source = 'topbar') {
    const cascadeId = state.route;
    const hasIpcCompact = typeof window !== 'undefined' && typeof window.contextMeterAPI?.compactSession === 'function';
    const csrf = getHostCsrfToken();
    if (!cascadeId || (!hasIpcCompact && !csrf)) {
      const noSessMsg = t('session.quick.compactNoSession');
      if (source === 'topbar') showTopbarTransientFeedback(false, noSessMsg, el('btn-topbar-compact'));
      return { ok: false, error: noSessMsg };
    }
    if (isQuickCompactBusy) return { ok: false, busy: true };
    isQuickCompactBusy = true;
    renderQuickContextControls();
    try {
      if (hasIpcCompact) {
        const ipcRes = await window.contextMeterAPI.compactSession(cascadeId);
        if (!ipcRes || !ipcRes.ok) {
          throw new Error(ipcRes?.error || t('msg.unknownErr'));
        }
      } else {
        let compactInfo = { name: 'compact' };
        try {
          const cmdRes = await fetch('/exa.language_server_pb.LanguageServerService/GetSlashCommands', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Connect-Protocol-Version': '1',
              'x-codeium-csrf-token': csrf
            },
            body: JSON.stringify({ cascadeId })
          });
          if (cmdRes.ok) {
            const cmdData = await cmdRes.json().catch(() => null);
            const list = cmdData?.commands || cmdData?.slashCommands || [];
            const found = Array.isArray(list)
              ? list.find(c => c?.name === 'compact' || c?.info?.name === 'compact')
              : null;
            if (found) {
              compactInfo = found.info || found;
            }
          }
        } catch {}

        const sendRes = await fetch('/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
            'x-codeium-csrf-token': csrf
          },
          body: JSON.stringify({
            cascadeId,
            items: [{ item: { slashCommand: { info: compactInfo } } }]
          })
        });
        if (!sendRes.ok) {
          const errTxt = await sendRes.text().catch(() => '');
          throw new Error(errTxt || `HTTP ${sendRes.status}`);
        }
      }
      const doneMsg = t('session.quick.compactDone');
      if (source === 'topbar') showTopbarTransientFeedback(true, doneMsg, el('btn-topbar-compact'));
      void requestPoll(state.generation, cascadeId);
      return { ok: true };
    } catch (err) {
      const msg = t('session.quick.compactFail', { err: translateBackendText(err?.message) || err?.message || t('msg.unknownErr') });
      if (source === 'topbar') showTopbarTransientFeedback(false, msg, el('btn-topbar-compact'));
      return { ok: false, error: msg };
    } finally {
      isQuickCompactBusy = false;
      renderQuickContextControls();
    }
  }

  // 渲染上下文与全局状态（无论在主页 / 还是会话页 /c/<id>，始终保持插件栏挂载与可用）
  function render() {
    host.hidden = false;
    host.setAttribute('data-has-session', state.route ? 'true' : 'false');
    ensureHostDocked();
    if (!state.route) {
      hideContextTooltip();
      if (activeTopbarTipKind === 'compact') hideTopbarActionTooltip(true);
      const barFill = el('bar-fill');
      if (barFill) barFill.style.width = '0%';
      const badgePctVal = el('badge-pct-val');
      if (badgePctVal) badgePctVal.textContent = '--%';
      el('amount').textContent = t('badge.noSession');
      setHoverExtra(t('badge.clickOpen'));
      syncSpeedBadgeText();
      syncCacheBadgeText();
      renderCacheSummarySection(null);
      el('badge-tokens').title = t('badge.tokensTitle');
      renderQuickContextControls();
      return;
    }

    const d = state.latest;
    const disp = resolveDisplayStatus(d);
    const stale = state.requestError || state.requestAt && Date.now() - state.requestAt > 45000;
    const danger = disp.isError || d?.exceeded;

    let pct = null;
    if (d?.exceeded) {
      pct = 100;
    } else if (d?.percent != null && !danger && !stale) {
      pct = Math.min(100, Math.max(0, d.percent));
    } else if (d?.actual != null && d?.budget && !danger && !stale) {
      pct = Math.min(100, Math.max(0, (d.actual / d.budget) * 100));
    }

    const barColor = danger ? '#ff4d4f' : pct != null && pct >= 90 ? '#ff4d4f' : pct != null && pct >= 75 || stale ? '#faad14' : '#69c0ff';
    const tone = danger ? '#ff9292' : stale || d?.estimated ? '#f2c46d' : '#b7c1ff';
    host.style.setProperty('--tone', tone);
    host.style.setProperty('--bar-color', barColor);

    const barFill = el('bar-fill');
    if (barFill) barFill.style.width = pct != null ? `${pct}%` : (d?.exceeded ? '100%' : '0%');

    updateRingAndBubble(d, pct, danger, stale);

    const badgePctVal = el('badge-pct-val');
    if (disp.isError || disp.kind === 'canceled') {
      el('amount').textContent = disp.amountText;
      if (badgePctVal) badgePctVal.textContent = disp.badgeText;
      setHoverExtra(disp.hoverExtra);
    } else if (stale) {
      el('amount').textContent = t('badge.delayed');
      if (badgePctVal) badgePctVal.textContent = pct != null ? `${pct.toFixed(0)}%` : '--%';
      setHoverExtra('');
    } else if (d?.actual != null) {
      const pctStr = pct != null ? ` (${pct.toFixed(0)}%)` : '';
      el('amount').textContent = `${short(d.actual)}${pctStr}`;
      if (badgePctVal) badgePctVal.textContent = pct != null ? `${pct.toFixed(0)}%` : '--%';
      const budgetStr = d?.budget ? ` / ${short(d.budget)}` : '';
      setHoverExtra(budgetStr);
    } else {
      el('amount').textContent = t('badge.actualUnknown');
      if (badgePctVal) badgePctVal.textContent = '--%';
      setHoverExtra('');
    }

    el('badge-tokens').title = t('badge.tokensTitle');

    // 渲染输出速度 (统一使用 tok/s) 与上下文缓存命中率
    const sp = d?.speed;
    const speedBadge = el('badge-speed');
    const speedHoverExtra = el('speed-hover-extra');
    syncSpeedBadgeText();
    syncCacheBadgeText();
    if (speedBadge) {
      if (sp?.tps != null) {
        if (speedHoverExtra) {
          speedHoverExtra.textContent = `${sp.duration ? ` · ${sp.duration}s` : ''}${sp.outputTokens ? ` · ${short(sp.outputTokens)} tok` : ''}`;
        }
        speedBadge.title = t('badge.speedTitleDetail', {
          tps: sp.tps,
          streaming: sp.streamingTps ? t('badge.speedStreamingPart', { tps: sp.streamingTps }) : '',
          duration: sp.duration || '—',
          ttft: sp.ttft || '—',
          streamSec: sp.streamingSec || '—',
          output: fmt(sp.outputTokens)
        });
      } else if (state.requestBusy) {
        if (speedHoverExtra) speedHoverExtra.textContent = '';
        speedBadge.title = t('badge.speedTitleWait');
      } else {
        if (speedHoverExtra) speedHoverExtra.textContent = t('badge.speedHoverIdle');
        speedBadge.title = t('badge.speedTitleIdle');
      }
    }

    if (el('key-summary')) {
      const keyBar = el('key-bar-fill');
      const keyBadge = el('key-badge');
      const keyUsed = el('key-used');
      const keyLimit = el('key-limit');
      const keyRemaining = el('key-remaining');
      const keyTakeaway = el('key-takeaway');

      if (keyBar) keyBar.style.width = pct != null ? `${pct}%` : (d?.exceeded ? '100%' : '0%');

      if (disp.isError || disp.kind === 'canceled') {
        if (keyBadge) {
          keyBadge.textContent = disp.keyBadgeText;
          keyBadge.className = disp.pillClass;
        }

        const usedTokenCount = d?.actual != null ? d.actual : (d?.used != null ? d.used : (d?.estimate != null ? d.estimate : null));
        const budgetTokenCount = d?.budget || (d?.serviceLimit ? d.serviceLimit : 983040);

        if (disp.isOverflow) {
          if (keyUsed) keyUsed.textContent = d.serviceLimit ? `>${short(d.serviceLimit)}` : t('key.overflowUsed');
          formatKeyLimitDisplay(keyLimit, d.serviceLimit || budgetTokenCount);
          if (keyRemaining) keyRemaining.textContent = t('key.overflowRem');
        } else {
          // 非超限错误：保留已有上下文用量，标明其状态，不归零、不清空
          if (keyUsed) {
            keyUsed.textContent = usedTokenCount != null ? (d?.actual != null ? `${short(usedTokenCount)}${pct != null ? ` (${pct.toFixed(1)}%)` : ''}` : t('key.estShort', { val: short(usedTokenCount) })) : '—';
          }
          formatKeyLimitDisplay(keyLimit, budgetTokenCount);
          if (keyRemaining) {
            if (usedTokenCount != null && budgetTokenCount) {
              const rem = Math.max(0, budgetTokenCount - usedTokenCount);
              const remP = Math.max(0, 100 - (pct || ((usedTokenCount / budgetTokenCount) * 100)));
              keyRemaining.textContent = `${short(rem)} (${remP.toFixed(1)}%)`;
            } else {
              keyRemaining.textContent = t('key.pending');
            }
          }
        }
        if (keyTakeaway) keyTakeaway.textContent = disp.keyTakeaway;
      } else if (d?.actual != null && pct != null) {
        const limitVal = d.budget || 256000;
        const remainVal = Math.max(0, limitVal - d.actual);
        const remainPct = Math.max(0, 100 - pct);

        if (keyBadge) {
          if (pct >= 90) { keyBadge.textContent = t('key.pill.tight'); keyBadge.className = 'key-pill pill-danger'; }
          else if (pct >= 75) { keyBadge.textContent = t('key.pill.elevated'); keyBadge.className = 'key-pill pill-warn'; }
          else { keyBadge.textContent = t('key.pill.normal'); keyBadge.className = 'key-pill pill-good'; }
        }
        if (keyUsed) keyUsed.textContent = `${short(d.actual)} (${pct.toFixed(1)}%)`;
        formatKeyLimitDisplay(keyLimit, limitVal);
        if (keyRemaining) keyRemaining.textContent = `${short(remainVal)} (${remainPct.toFixed(1)}%)`;
        if (keyTakeaway) {
          if (pct >= 90) {
            keyTakeaway.textContent = t('key.takeaway.90', { pct: pct.toFixed(1), rem: short(remainVal) });
          } else if (pct >= 75) {
            keyTakeaway.textContent = t('key.takeaway.75', { pct: pct.toFixed(1), rem: short(remainVal) });
          } else {
            keyTakeaway.textContent = t('key.takeaway.ok', { pct: pct.toFixed(1), rem: short(remainVal) });
          }
        }
      } else {
        if (keyBadge) { keyBadge.textContent = d?.estimated ? t('key.pill.est') : t('key.pill.reading'); keyBadge.className = 'key-pill pill-muted'; }
        if (keyUsed) keyUsed.textContent = d?.estimate ? t('key.estPrefix', { val: short(d.estimate) }) : '—';
        formatKeyLimitDisplay(keyLimit, d?.budget);
        if (keyRemaining) keyRemaining.textContent = t('key.pending');
        if (keyTakeaway) keyTakeaway.textContent = t('key.takeaway.est');
      }
    }

    renderQuickContextControls();

    if (el('speed-summary')) {
      const spBadge = el('speed-badge');
      const spVal = el('speed-val');
      const spDur = el('speed-duration');
      const spTtft = el('speed-ttft');
      const spTokens = el('speed-tokens');
      const spTakeaway = el('speed-takeaway');

      if (sp?.tps != null) {
        if (spBadge) {
          if (sp.tps >= 80) { spBadge.textContent = t('speed.pill.fast'); spBadge.className = 'key-pill pill-good'; }
          else if (sp.tps >= 35) { spBadge.textContent = t('speed.pill.smooth'); spBadge.className = 'key-pill pill-good'; }
          else if (sp.tps >= 15) { spBadge.textContent = t('speed.pill.good'); spBadge.className = 'key-pill pill-warn'; }
          else { spBadge.textContent = t('speed.pill.slow'); spBadge.className = 'key-pill pill-danger'; }
        }
        if (spVal) spVal.textContent = `${sp.tps} tok/s`;
        if (spDur) spDur.textContent = sp.duration ? `${sp.duration}s` : '—';
        if (spTtft) spTtft.textContent = sp.ttft ? `${sp.ttft}s` : '—';
        if (spTokens) spTokens.textContent = `${fmt(sp.outputTokens)} tok`;
        if (spTakeaway) {
          const modelStr = d?.model ? `（${d.model}）` : '';
          const streamInfo = sp.streamingTps ? t('speed.streamPart', { tps: sp.streamingTps }) : '';
          spTakeaway.textContent = t('speed.takeaway.ok', {
            tone: sp.tps >= 35 ? t('speed.tone.smooth') : t('speed.tone.steady'),
            tps: sp.tps,
            stream: streamInfo,
            dur: sp.duration,
            tok: fmt(sp.outputTokens),
            model: modelStr
          });
        }
      } else {
        if (spBadge) { spBadge.textContent = state.requestBusy ? t('speed.pill.calc') : t('speed.pill.idle'); spBadge.className = 'key-pill pill-muted'; }
        if (spVal) spVal.textContent = '—';
        if (spDur) spDur.textContent = '—';
        if (spTtft) spTtft.textContent = '—';
        if (spTokens) spTokens.textContent = '—';
        if (spTakeaway) spTakeaway.textContent = t('speed.takeaway.idle');
      }
    }

    renderCacheSummarySection(d);
  }

  async function requestPoll(generation, id) {
    state.requestBusy = true;
    const controller = new AbortController(); state.controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const csrf = getHostCsrfToken(); if (!csrf) throw new Error('后台尚未就绪');
      const offset = Math.max(0, state.count - 3);
      const response = await fetch('/exa.language_server_pb.LanguageServerService/GetCascadeTrajectoryGeneratorMetadata', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': csrf }, body: JSON.stringify({ cascadeId: id, generatorMetadataOffset: offset, includeMessages: false }), signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json(); if (generation !== state.generation || state.disposed) return;
      const rows = data.generatorMetadata || [];
      state.count = rows.length ? offset + rows.length : 0;
      if (!state.sessionCallsMap) state.sessionCallsMap = new Map();
      const parsedCalls = [];
      const modelConfigsList = state.cascadeModelConfigs || [];
      for (let i = 0; i < rows.length; i++) {
        const call = parseGeneratorCall ? parseGeneratorCall(rows[i], id, 'desktop', { cascadeModelConfigs: modelConfigsList }) : null;
        if (call && call.callId) {
          state.sessionCallsMap.set(call.callId, call);
          parsedCalls.push(call);
        }
      }
      state.sessionCalls = Array.from(state.sessionCallsMap.values());
      if (parsedCalls.length) {
        if (!state.reportedFinalCallIds) state.reportedFinalCallIds = new Set();
        if (!state.reportedFinalCallOutputs) state.reportedFinalCallOutputs = new Map();
        const callsToReport = [];
        for (const call of parsedCalls) {
          if (call && call.status === 'final' && call.callId) {
            const lastOutput = state.reportedFinalCallOutputs.get(call.callId);
            const currentOutput = call.outputTokens || 0;
            if (!state.reportedFinalCallIds.has(call.callId) || (lastOutput != null && currentOutput > lastOutput)) {
              callsToReport.push(call);
            }
          }
        }
        if (callsToReport.length) {
          for (const call of callsToReport) {
            state.reportedFinalCallIds.add(call.callId);
            state.reportedFinalCallOutputs.set(call.callId, call.outputTokens || 0);
          }
          void recordModelCallsRemote(callsToReport);
        }
      }
      for (let i = rows.length - 1; i >= 0; i--) {
        const value = summarize(rows[i], {
          cascadeModelConfigs: state.cascadeModelConfigs || [],
          turnCount: offset + i + 1
        });
        if (value) {
          state.latest = value;
          break;
        }
      }
      state.requestAt = Date.now(); state.requestError = '';
    } catch (e) { if (generation === state.generation && !state.disposed) state.requestError = e.name === 'AbortError' ? '读取超时' : e.message; }
    finally { clearTimeout(timeout); state.controllers.delete(controller); if (generation === state.generation && !state.disposed) { state.requestBusy = false; state.requestNext = Date.now() + (document.hidden ? REQUEST_POLL_HIDDEN_MS : REQUEST_POLL_VISIBLE_MS); render(); } }
  }

  let lastHistorySync = 0;

  function tick() {
    if (!state.disposed && !host.isConnected) {
      ensureHostDocked();
    }
    const isHidden = typeof document !== 'undefined' && Boolean(document.hidden);
    if (!isHidden) {
      renderModelQuota();
    }
    const id = route();
    if (id !== state.route) {
      for (const controller of state.controllers) controller.abort(); state.controllers.clear(); state.generation++;
      if (state.sessionCallsMap) state.sessionCallsMap.clear();
      if (state.reportedFinalCallIds) state.reportedFinalCallIds.clear();
      if (state.reportedFinalCallOutputs) state.reportedFinalCallOutputs.clear();
      Object.assign(state, {
        route: id, count: 0, latest: null, sessionCalls: [],
        requestAt: 0, requestError: '', requestBusy: false, requestNext: 0,
        reportedFinalCallIds: state.reportedFinalCallIds || new Set(),
        reportedFinalCallOutputs: state.reportedFinalCallOutputs || new Map()
      });
      toggle(false); hideContextTooltip(); hideTopbarActionTooltip(true); render();
      if (!state.quotaSynced || Date.now() - lastHistorySync >= HISTORY_RESUME_STALE_MS) {
        void syncTokenHistoryFromHost(false);
      }
    }
    if (id && !state.requestBusy && Date.now() >= state.requestNext) void requestPoll(state.generation, id);
    if (lastHistorySync === 0 || (!isHidden && Date.now() - lastHistorySync >= HISTORY_IDLE_SYNC_INTERVAL_MS)) {
      lastHistorySync = Date.now();
      void syncTokenHistoryFromHost(false);
    }
  }

  const onVisibilityChange = () => {
    if (state.disposed || typeof document === 'undefined' || document.hidden) return;
    state.requestNext = 0;
    if (!state.quotaSynced || Date.now() - lastHistorySync >= HISTORY_RESUME_STALE_MS) {
      void syncTokenHistoryFromHost(false);
    }
    renderModelQuota();
  };
  try { document.addEventListener?.('visibilitychange', onVisibilityChange); } catch {}

  const timer = setInterval(tick, 500);
  globalThis.__AGContextMeter = {
    version: typeof METER_VERSION !== 'undefined' ? METER_VERSION : '0.8.3',
    ensureAlive: () => {
      if (state.disposed) return false;
      ensureHostDocked();
      render();
      return true;
    },
    theme: () => resolveTheme(),
    setTheme: mode => { currentThemeMode = mode; try { localStorage.setItem('ag_theme_mode', mode); } catch {}; applyTheme(); },
    getCustomColors: () => ({ ...customColors }),
    setCustomColor,
    resetCustomColors,
    resetHeatmapLevels,
    getHeatPreset: () => heatPreset,
    setHeatPreset,
    getHeatPalette: () => getEffectiveHeatmapScale(),
    getActivePickerSlot: () => activePickerSlot,
    openColorPicker,
    closeColorPicker,
    applyTokenHistoryPayload,
    applyPickerHex,
    setTokenHistoryForTest: (payload, opts) => applyTokenHistoryPayload(payload, opts),
    getPlanDetailExpanded: () => planDetailExpanded,
    setPlanDetailExpanded,
    switchHeatView: view => switchHeatView(view, true, { forceRender: true }),
    getActiveHeatView: () => activeHeatView,
    isHeatViewDirtyForTest: () => heatViewDirty,
    showPanelForTest: target => showPanel(target),
    tickForTest: () => tick(),
    setLastHistorySyncForTest: ts => { lastHistorySync = Number(ts) || 0; },
    getLastHistorySyncForTest: () => lastHistorySync,
    renderHeatmapMonthly: () => renderHeatmapMonthly(),
    renderHeatmapYearly: () => renderHeatmapYearly(),
    openGithubRepo: path => openGithubRepo(path),
    updateHeatTabThumb: () => updateHeatTabThumb(),
    restoreSettingsFromHost,
    getTimelineWindow: () => {
      const w = computeTimelineWindow();
      return {
        firstUseDate: w.firstStr,
        winStart: formatLocalYmd(w.winStart),
        winEnd: formatLocalYmd(w.winEnd),
        totalDays: w.totalDays,
        canPrev: w.canPrev,
        canNext: w.canNext
      };
    },
    repositionPanelsForTest: () => positionFloatingPanels(),
    getLayoutMode: () => state.layoutMode,
    setAvailableWidthForTest: width => {
      const next = computeNextLayoutMode(width, state.layoutMode);
      applyLayoutMode(next);
      return state.layoutMode;
    },
    findTopRightClusterForTest: () => findTopRightCluster(),
    syncWindowControlsOverlayForTest: () => syncWindowControlsOverlay(),
    computeWindowControlsWidthForTest: el => computeWindowControlsWidth(el),
    setContextLatestForTest: (latestObj, configs = []) => {
      if (Array.isArray(configs) && configs.length) state.cascadeModelConfigs = configs;
      state.latest = latestObj;
      render();
    },
    switchContextTabForTest: (tab) => switchContextTab(tab),
    openContextSettingsForTest: (opts) => openContextSettings(opts),
    setSpeedRecordsForTest: (records, calls = []) => {
      ANTIGRAVITY_TOKEN_DATA.speedRecords = Array.isArray(records) ? records : [];
      if (Array.isArray(calls)) state.sessionCalls = calls;
      if (!isContextSettingsView && activeContextTab === 'speed') renderSpeedComparisonTab();
    },
    getKnownModelProductsForTest: () => getKnownModelProducts(),
    refreshCliUnlockForTest: () => refreshCliUnlockDisplay(),
    refreshModulesForTest: () => refreshModulesDisplay(),
    refreshHakimiUpgradeForTest: () => refreshHakimiUpgradeStatus(),
    setHakimiUpgradeStateForTest: (st) => {
      currentHakimiUpgradeState = st;
      renderHakimiUpgradeState(st);
    },
    refreshHakimiIconForTest: (opts) => refreshHakimiIconStatus(opts),
    setHakimiIconStateForTest: (st) => {
      currentHakimiIconState = st;
      renderHakimiIconState(st);
    },
    triggerSessionCompactForTest: (src) => triggerSessionCompact(src),
    syncCodeBlockRunButtonsForTest: () => syncCodeBlockRunButtons(),
    detectCodeBlockLanguageForTest: (preEl, wrapperEl) => detectCodeBlockLanguage(preEl, wrapperEl),
    extractCodeBlockTextForTest: (preEl) => extractCodeBlockText(preEl),
    extractFileTargetForTest: (targetEl) => extractLocalFileTargetFromEvent(targetEl),
    closeFileContextMenuForTest: () => closeFileContextMenu(),
    getHiddenModelsForTest: () => getHiddenModelsList(),
    setHiddenModelsForTest: (list) => setHiddenModelsList(list),
    toggleHiddenModelForTest: (key) => toggleHiddenModel(key),
    showAllHiddenModelsForTest: () => showAllHiddenModels(),
    syncModelVisibilityForTest: () => syncModelVisibilityPanels(),
    getModelVisibilityStateForTest: () => getModelVisibilityStateSnapshot(),
    setModelVisibilityEditModeForTest: (enabled) => setModelVisibilityEditMode(enabled),
    getConvActionPrefsForTest: () => getConvActionPrefs(),
    setConvActionPrefsForTest: (patch) => setConvActionPrefs(patch),
    syncConvActionButtonsForTest: () => syncConversationActionButtons(),
    refreshSleepBlockerForTest: () => refreshSleepBlockerSettings(),
    toggleSettingsCardForTest: (cardId, forceExpanded) => toggleSettingsCard(cardId, forceExpanded),
    getSettingsCardsCollapsedStateForTest: () => getSettingsCardsCollapsedState(),
    getPanelLanguage: () => getPanelLanguage(),
    setPanelLanguage: (lang, opts) => applyPanelLanguage(lang, opts),
    renderModelQuotaForTest: (force = true) => renderModelQuota(force),
    toggleModelQuota5hForTest: () => toggleModelQuota5hState(),
    setModelQuotaMinimizedForTest: (val) => setModelQuotaMinimizedState(val),
    getModelQuotaStateForTest: () => getModelQuotaStateSnapshot(),
    getQuotaCycleSnapshotForTest: () => getQuotaCycleSnapshotForTest(),
    setQuotaLocalShareEnabledForTest: (enabled) => setQuotaLocalShareEnabled(enabled, true),
    buildQuotaCycleReportForTest: () => buildQuotaCycleCopyText(),
    copyQuotaCycleReportForTest: () => copyQuotaCycleReport(),
    saveQuotaCycleConfigForTest: () => saveQuotaCycleConfigFromUI(),
    resetQuotaCycleForTest: (groupKey = null) => triggerQuotaCycleReset(groupKey),
    calibrateQuotaCycleForTest: (groupKey, extra) => triggerQuotaCycleCalibrate(groupKey, extra),
    inspectModelSwitcherForTest: () => inspectHostModelSwitcherState(),
    executeModelSwitchActionForTest: (actionId, opts) => executeModelSwitchAction(actionId, opts),
    getModelShortcutsForTest: () => sanitizeModelShortcutsConfig(modelShortcutsConfig),
    setModelShortcutsForTest: (cfg) => saveModelShortcutsConfig(cfg),
    toggleModelShortcutsPopoverForTest: () => toggleModelShortcutsPopover(),
    getAccountsUiSnapshotForTest: () => getAccountsUiSnapshotForTest(),
    refreshAccountsStatusForTest: (opts) => refreshAccountsStatus(opts),
    openAccountsPopoverForTest: () => openAccountsPopover(),
    closeAccountsPopoverForTest: () => closeAccountsPopover(),
    formatShortcutForDisplayForTest: (combo, isMac) => formatShortcutForDisplay(combo, isMac),
    eventToShortcutComboForTest: (e) => eventToShortcutCombo(e),
    restoreSettingsForTest: () => restoreSettingsFromHost(),
    translateForTest: (key, vars) => t(key, vars),
    applyStaticTranslationsForTest: (rootNode) => applyStaticPanelTranslations(rootNode),
    snapshot: () => ({ route: state.route, count: state.count, latest: state.latest, requestError: state.requestError, layoutMode: state.layoutMode, sessionCalls: state.sessionCalls }),
    dispose() {
      state.disposed = true;
      for (const controller of state.controllers) controller.abort();
      clearInterval(timer);
      if (topbarTipFeedbackTimer) {
        clearTimeout(topbarTipFeedbackTimer);
        topbarTipFeedbackTimer = null;
      }
      if (layoutRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(layoutRaf);
      hideAllTopLayerPopovers();
      syncHostStackingElevation(false);
      try { themeObserver?.disconnect(); } catch {}
      try { resizeObserver?.disconnect(); } catch {}
      try { hostDomObserver?.disconnect(); } catch {}
      try {
        window.removeEventListener?.('resize', onWindowResize);
        window.removeEventListener?.('focus', onWindowFocus);
        window.removeEventListener?.('blur', onWindowBlur);
        window.removeEventListener?.('mousemove', onPointerMove);
        window.removeEventListener?.('mouseup', onPointerUp);
        navigator?.windowControlsOverlay?.removeEventListener?.('geometrychange', onWindowResize);
      } catch {}
      try { document.removeEventListener?.('visibilitychange', onVisibilityChange); } catch {}
      document.removeEventListener('click', outside);
      document.removeEventListener('keydown', escape);
      try { document.getElementById('ag-wco-spacer')?.remove?.(); } catch {}
      try { document.getElementById('ag-topbar-host-fix')?.remove?.(); } catch {}
      disposeModelQuota();
      if (typeof disposeQuotaCycle === 'function') disposeQuotaCycle();
      if (typeof disposeAccountSwitcher === 'function') disposeAccountSwitcher();
      if (typeof disposeCodeBlockRunner === 'function') disposeCodeBlockRunner();
      if (typeof disposeFileContextMenu === 'function') disposeFileContextMenu();
      if (typeof disposeModelVisibility === 'function') disposeModelVisibility();
      if (typeof disposeConversationActions === 'function') disposeConversationActions();
      try { if (typeof unsubscribeHakimiUpgradeChanged === 'function') unsubscribeHakimiUpgradeChanged(); } catch {}
      host.remove();
    }
  };
  syncPanelLanguageButtons(currentPanelLanguage);
  applyStaticPanelTranslations(shadow);
  applyStaticPanelTranslations(quotaShadow);
  if (typeof shortcutsShadow !== 'undefined' && shortcutsShadow) applyStaticPanelTranslations(shortcutsShadow);
  if (typeof accountsShadow !== 'undefined' && accountsShadow) applyStaticPanelTranslations(accountsShadow);
  applyContextViewVisibility();
  renderSshRemoteContextBanners();
  void restoreSettingsFromHost();
  if (typeof refreshAccountsStatus === 'function') void refreshAccountsStatus({ silent: true, consumeLastResult: true });
  render();
  if (typeof initCodeBlockRunner === 'function') initCodeBlockRunner();
  if (typeof initFileContextMenu === 'function') initFileContextMenu();
  if (typeof initModelVisibility === 'function') initModelVisibility();
  if (typeof initConversationActions === 'function') initConversationActions();
  if (typeof renderQuotaCycleSettingsUI === 'function') renderQuotaCycleSettingsUI();
  tick();
})();


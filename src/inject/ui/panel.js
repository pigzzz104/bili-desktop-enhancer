(function initPanelUI() {
  const BDE = window.__BDE__;
  if (!BDE) return;

  let hostEl = null;
  let shadow = null;
  let isOpen = false;
  let isDraggingRange = false;
  let activeTab = BDE.getConfig().ui?.activeTab || 'speed';
  const subTabs = {
    filter: 'rules',
    elements: 'presets',
  };
  let launcherBusy = false;

  const I = () => BDE.icons || {};

  window.addEventListener('pointerup', () => { isDraggingRange = false; });
  window.addEventListener('mouseup', () => { isDraggingRange = false; });

  const STYLES = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Segoe UI", sans-serif;
      --bg: #16181d;
      --bg-rail: #121419;
      --surface: #1e2128;
      --surface-hover: #262a33;
      --input-bg: #13151a;
      --border: rgba(255, 255, 255, 0.08);
      --border-strong: rgba(255, 255, 255, 0.14);
      --text-1: #f2f4f7;
      --text-2: #9aa0ab;
      --text-3: #6c727f;
      --accent: #fb7299;
      --accent-soft: rgba(251, 114, 153, 0.14);
      --danger: #ef4444;
      --danger-soft: rgba(239, 68, 68, 0.14);
      --ok: #22c55e;
      --ok-soft: rgba(34, 197, 94, 0.14);
      --shadow: 0 24px 64px rgba(0, 0, 0, 0.52);
    }
    :host([data-theme="light"]) {
      --bg: #f6f7f9;
      --bg-rail: #eef0f4;
      --surface: #ffffff;
      --surface-hover: #f2f4f7;
      --input-bg: #f4f5f7;
      --border: rgba(0, 0, 0, 0.08);
      --border-strong: rgba(0, 0, 0, 0.15);
      --text-1: #18191c;
      --text-2: #61666d;
      --text-3: #9499a0;
      --accent: #fb7299;
      --accent-soft: rgba(251, 114, 153, 0.12);
      --shadow: 0 20px 56px rgba(0, 0, 0, 0.18);
    }
    * { box-sizing: border-box; }
    svg { display: block; flex-shrink: 0; }

    .fab {
      position: fixed;
      left: 14px;
      bottom: 18px;
      z-index: 2147483642;
      width: 34px;
      height: 34px;
      border-radius: 10px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text-2);
      cursor: pointer;
      display: none;
      align-items: center;
      justify-content: center;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.24);
      transition: color 0.15s, border-color 0.15s;
    }
    .fab:hover { color: var(--accent); border-color: var(--accent); }

    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 2147483643;
      background: rgba(0, 0, 0, 0.42);
      backdrop-filter: blur(4px);
      display: none;
      align-items: center;
      justify-content: center;
    }
    .backdrop.open { display: flex; }

    .dialog {
      width: min(700px, 90vw);
      height: min(560px, 84vh);
      background: var(--bg);
      color: var(--text-1);
      border-radius: 14px;
      border: 1px solid var(--border-strong);
      box-shadow: var(--shadow);
      display: flex;
      overflow: hidden;
      font-size: 13px;
      -webkit-font-smoothing: antialiased;
    }

    .rail {
      width: 158px;
      background: var(--bg-rail);
      border-right: 1px solid var(--border);
      padding: 0 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex-shrink: 0;
    }
    .rail-brand {
      height: 48px;
      padding: 0 8px;
      margin-bottom: 6px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .rail-brand-name {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--text-1);
      letter-spacing: -0.1px;
    }
    .nav-btn {
      border: none;
      background: transparent;
      color: var(--text-2);
      height: 34px;
      padding: 0 10px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 9px;
      transition: background 0.14s, color 0.14s;
    }
    .nav-btn:hover { background: var(--surface-hover); color: var(--text-1); }
    .nav-btn.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
    .rail-foot {
      margin-top: auto;
      padding: 8px 8px 0;
      font-size: 11px;
      color: var(--text-3);
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-variant-numeric: tabular-nums;
    }
    .dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--ok);
      display: inline-block;
      margin-right: 5px;
      vertical-align: middle;
    }
    .dot.offline { background: var(--text-3); }

    .main {
      flex: 1;
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    .topbar {
      height: 48px;
      padding: 0 18px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
    }
    .topbar-left { display: flex; align-items: center; gap: 12px; }
    .topbar-title { font-size: 14.5px; font-weight: 600; color: var(--text-1); }
    .topbar-right { display: flex; align-items: center; gap: 10px; }
    .icon-btn {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      border: none;
      background: transparent;
      color: var(--text-2);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .icon-btn:hover { background: var(--surface-hover); color: var(--text-1); }

    .scroll {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 16px 18px 22px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .scroll > * { flex-shrink: 0; }

    .section-label {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--text-3);
      margin: 0 0 6px 4px;
    }
    .group {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow: hidden;
    }
    .cell {
      padding: 11px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .cell + .cell { border-top: 1px solid var(--border); }
    .cell-stack {
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .cell-stack + .cell, .cell + .cell-stack, .cell-stack + .cell-stack {
      border-top: 1px solid var(--border);
    }
    .cell-title {
      font-size: 13px;
      font-weight: 500;
      color: var(--text-1);
      display: inline-flex;
      align-items: center;
      gap: 7px;
    }
    .cell-sub { font-size: 11.5px; color: var(--text-3); margin-top: 2px; word-break: break-all; }
    .cell-info { min-width: 0; flex: 1; }

    .switch {
      position: relative;
      width: 34px;
      height: 19px;
      flex-shrink: 0;
      display: inline-block;
    }
    .switch input { opacity: 0; width: 0; height: 0; position: absolute; }
    .switch-track {
      position: absolute;
      inset: 0;
      border-radius: 999px;
      background: var(--border-strong);
      cursor: pointer;
      transition: background 0.16s ease;
    }
    .switch-track::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 15px;
      height: 15px;
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
      transition: transform 0.16s ease;
    }
    .switch input:checked + .switch-track { background: var(--accent); }
    .switch input:checked + .switch-track::after { transform: translateX(15px); }

    .segment {
      display: inline-flex;
      background: var(--input-bg);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }
    .seg-btn {
      border: none;
      background: transparent;
      color: var(--text-2);
      padding: 5px 12px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.14s;
    }
    .seg-btn.active {
      background: var(--surface);
      color: var(--text-1);
      font-weight: 600;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);
    }

    .row { display: flex; align-items: center; gap: 8px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }

    input[type="range"] {
      width: 100%;
      accent-color: var(--accent);
      cursor: pointer;
      margin: 0;
      touch-action: none;
    }
    input[type="text"], input[type="number"], select, textarea {
      background: var(--input-bg);
      border: 1px solid var(--border);
      border-radius: 7px;
      color: var(--text-1);
      padding: 6px 9px;
      font-size: 12.5px;
      font-family: inherit;
      outline: none;
    }
    input[type="text"]:focus, input[type="number"]:focus, select:focus, textarea:focus {
      border-color: var(--accent);
    }
    textarea { width: 100%; min-height: 68px; resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; }

    .btn {
      height: 30px;
      padding: 0 11px;
      border-radius: 7px;
      border: 1px solid var(--border-strong);
      background: var(--surface-hover);
      color: var(--text-1);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
      transition: opacity 0.14s, background 0.14s;
    }
    .btn:hover { opacity: 0.9; }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
    .btn-danger { background: var(--danger-soft); border-color: transparent; color: var(--danger); }

    .chips { display: flex; flex-wrap: wrap; gap: 5px; }
    .chip {
      height: 26px;
      padding: 0 9px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--input-bg);
      color: var(--text-2);
      font-size: 11.5px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    .chip.active { background: var(--accent); border-color: var(--accent); color: #fff; }
    .chip:hover:not(.active) { color: var(--text-1); border-color: var(--border-strong); }

    .tag {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 24px;
      padding: 0 8px;
      border-radius: 6px;
      background: var(--accent-soft);
      color: var(--accent);
      font-size: 12px;
    }
    .tag button {
      border: none;
      background: none;
      color: inherit;
      cursor: pointer;
      padding: 0;
      display: inline-flex;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      height: 20px;
      padding: 0 7px;
      border-radius: 5px;
      font-size: 11px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .badge-ok { background: var(--ok-soft); color: var(--ok); }
    .badge-muted { background: var(--input-bg); color: var(--text-3); }

    .rate-val {
      font-size: 20px;
      font-weight: 700;
      color: var(--accent);
      font-variant-numeric: tabular-nums;
    }
    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: var(--text-2);
      word-break: break-all;
    }
    .kbd {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      padding: 2px 6px;
      border-radius: 5px;
      background: var(--input-bg);
      border: 1px solid var(--border);
      color: var(--text-2);
    }

    details.disclosure {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      flex-shrink: 0;
    }
    details.disclosure summary {
      list-style: none;
      padding: 11px 14px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      color: var(--text-1);
    }
    details.disclosure summary::-webkit-details-marker { display: none; }
    details.disclosure[open] summary { border-bottom: 1px solid var(--border); }
    .disclosure-body { padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
  `;

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function sw(attr, checked) {
    return `<label class="switch"><input type="checkbox" ${attr} ${checked ? 'checked' : ''} /><span class="switch-track"></span></label>`;
  }

  function renderSpeedTab(cfg) {
    const sp = cfg.speed;
    const curRate = BDE.modules.speed?.getRate?.() ?? sp.currentRate ?? 1.0;
    const previewRate = sp.homePreviewRate ?? 1.0;
    const presets = sp.presets || [1, 1.25, 1.5, 2, 2.5, 3, 4, 6, 8, 12, 16];
    const previewPresets = [1, 1.5, 2, 3, 4];

    return `
      <div>
        <div class="section-label">当前倍速</div>
        <div class="group">
          <div class="cell-stack">
            <div class="row" style="justify-content:space-between">
              <span class="cell-title">1.0x – 16.0x 无极调节</span>
              <span class="rate-val" id="bde-ui-rate-readout">${BDE.formatRate(curRate)}</span>
            </div>
            <div class="row">
              <input type="range" id="bde-ui-rate-slider" min="1" max="16" step="0.05" value="${Math.max(1, curRate)}" />
              <input type="number" id="bde-ui-rate-input" min="0.25" max="16" step="0.05" value="${curRate}" style="width:72px" />
            </div>
            <div class="chips">
              ${presets
                .map(
                  (r) =>
                    `<button class="chip ${Math.abs(curRate - r) < 0.01 ? 'active' : ''}" data-action="set-rate" data-rate="${r}">${r}x</button>`
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>

      <div>
        <div class="section-label">长按高倍速</div>
        <div class="grid-2">
          <div class="group">
            <div class="cell">
              <span class="cell-title">${I().arrowRight?.(14) || ''}<span>右箭头</span></span>
              ${sw('data-bind="speed.arrowRight.enabled"', sp.arrowRight.enabled)}
            </div>
            <div class="cell-stack">
              <div class="row" style="justify-content:space-between">
                <span class="cell-sub" style="margin:0">目标倍速</span>
                <strong style="color:var(--accent);font-variant-numeric:tabular-nums" id="bde-ar-val">${BDE.formatRate(sp.arrowRight.rate)}</strong>
              </div>
              <div class="row">
                <input type="range" id="bde-ar-slider" min="1" max="16" step="0.1" value="${sp.arrowRight.rate}" />
                <input type="number" id="bde-ar-input" min="1" max="16" step="0.1" value="${sp.arrowRight.rate}" style="width:62px" />
              </div>
              <div class="row" style="justify-content:space-between">
                <span class="cell-sub" style="margin:0">触发延迟 (ms)</span>
                <input type="number" data-bind-num="speed.arrowRight.holdDelayMs" min="80" max="1000" step="20" value="${sp.arrowRight.holdDelayMs}" style="width:70px" />
              </div>
            </div>
          </div>

          <div class="group">
            <div class="cell">
              <span class="cell-title">${I().spacebar?.(15) || ''}<span>空格键</span></span>
              ${sw('data-bind="speed.spaceHold.enabled"', sp.spaceHold.enabled)}
            </div>
            <div class="cell-stack">
              <div class="row" style="justify-content:space-between">
                <span class="cell-sub" style="margin:0">目标倍速</span>
                <strong style="color:var(--accent);font-variant-numeric:tabular-nums" id="bde-sp-val">${BDE.formatRate(sp.spaceHold.rate)}</strong>
              </div>
              <div class="row">
                <input type="range" id="bde-sp-slider" min="1" max="16" step="0.1" value="${sp.spaceHold.rate}" />
                <input type="number" id="bde-sp-input" min="1" max="16" step="0.1" value="${sp.spaceHold.rate}" style="width:62px" />
              </div>
              <div class="row" style="justify-content:space-between">
                <span class="cell-sub" style="margin:0">触发延迟 (ms)</span>
                <input type="number" data-bind-num="speed.spaceHold.holdDelayMs" min="80" max="1000" step="20" value="${sp.spaceHold.holdDelayMs}" style="width:70px" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div>
        <div class="section-label">主页预览倍速</div>
        <div class="group">
          <div class="cell-stack">
            <div class="row" style="justify-content:space-between">
              <span class="cell-title">鼠标悬停预览倍速</span>
              <strong style="color:var(--accent);font-variant-numeric:tabular-nums" id="bde-preview-rate-val">${BDE.formatRate(previewRate)}</strong>
            </div>
            <div class="row">
              <input type="range" id="bde-preview-rate-slider" min="0.5" max="16" step="0.1" value="${Math.max(0.5, previewRate)}" />
              <input type="number" id="bde-preview-rate-input" min="0.25" max="16" step="0.1" value="${previewRate}" style="width:72px" />
            </div>
            <div class="chips">
              ${previewPresets
                .map(
                  (r) =>
                    `<button class="chip ${Math.abs(previewRate - r) < 0.01 ? 'active' : ''}" data-action="set-preview-rate" data-rate="${r}">${r === 1 ? '默认 1x' : `${r}x`}</button>`
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>

      <div>
        <div class="section-label">播放选项</div>
        <div class="group">
          <div class="cell"><span class="cell-title">记忆当前倍速</span>${sw('data-bind="speed.rememberRate"', sp.rememberRate)}</div>
          <div class="cell"><span class="cell-title">保持原声调</span>${sw('data-bind="speed.preservesPitch"', sp.preservesPitch)}</div>
          <div class="cell"><span class="cell-title">倍速提示</span>${sw('data-bind="speed.showHud"', sp.showHud)}</div>
          <div class="cell">
            <div class="cell-info"><div class="cell-title">步进快捷键</div></div>
            <div class="row">
              <span class="kbd">[</span><span class="kbd">]</span><span class="kbd">\\</span>
              ${sw('data-bind="speed.enableStepHotkeys"', sp.enableStepHotkeys)}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderFilterTab(cfg) {
    const hf = cfg.homeFilter;
    const sub = subTabs.filter;
    const logs = BDE.stats.recentFiltered || [];

    const seg = `
      <div class="row" style="justify-content:space-between">
        <div class="segment">
          <button class="seg-btn ${sub === 'rules' ? 'active' : ''}" data-sub="filter:rules">过滤规则</button>
          <button class="seg-btn ${sub === 'lists' ? 'active' : ''}" data-sub="filter:lists">关键词与 UP 主</button>
          <button class="seg-btn ${sub === 'logs' ? 'active' : ''}" data-sub="filter:logs">拦截记录 (${BDE.stats.filteredTotal})</button>
        </div>
        <button class="btn" data-action="rescan-home">${I().refresh?.(13) || ''}<span>重新扫描</span></button>
      </div>
    `;

    if (sub === 'rules') {
      return `${seg}
        <div>
          <div class="section-label">布局</div>
          <div class="group">
            <div class="cell">
              <span class="cell-title">屏蔽后自动填充空位</span>
              ${sw('data-bind="homeFilter.autoFillSlots"', hf.autoFillSlots !== false)}
            </div>
          </div>
        </div>

        <div>
          <div class="section-label">过滤类型</div>
          <div class="group">
            <div class="cell"><span class="cell-title">商业广告与推广</span>${sw('data-bind="homeFilter.removeAds"', hf.removeAds)}</div>
            <div class="cell"><span class="cell-title">游戏推广</span>${sw('data-bind="homeFilter.removeGame"', hf.removeGame)}</div>
            <div class="cell"><span class="cell-title">直播推荐</span>${sw('data-bind="homeFilter.removeLive"', hf.removeLive)}</div>
            <div class="cell"><span class="cell-title">番剧 / 影视 / 课堂</span>${sw('data-bind="homeFilter.removeBangumi"', hf.removeBangumi)}</div>
            <div class="cell"><span class="cell-title">首页轮播横幅</span>${sw('data-bind="homeFilter.removeBanner"', hf.removeBanner)}</div>
            <div class="cell"><span class="cell-title">竖屏短视频</span>${sw('data-bind="homeFilter.removeVertical"', hf.removeVertical)}</div>
            <div class="cell"><span class="cell-title">充电 / 付费专属</span>${sw('data-bind="homeFilter.removeChargingOnly"', hf.removeChargingOnly)}</div>
          </div>
        </div>

        <div>
          <div class="section-label">时长与播放量</div>
          <div class="group">
            <div class="cell"><span class="cell-title">最短时长 (秒)</span><input type="number" data-bind-num="homeFilter.minDurationSec" min="0" step="10" value="${hf.minDurationSec}" style="width:96px" /></div>
            <div class="cell"><span class="cell-title">最长时长 (秒)</span><input type="number" data-bind-num="homeFilter.maxDurationSec" min="0" step="60" value="${hf.maxDurationSec}" style="width:96px" /></div>
            <div class="cell"><span class="cell-title">最低播放量</span><input type="number" data-bind-num="homeFilter.minViews" min="0" step="1000" value="${hf.minViews}" style="width:96px" /></div>
          </div>
        </div>
      `;
    }

    if (sub === 'lists') {
      return `${seg}
        <div>
          <div class="section-label">标题关键词 / 正则</div>
          <div class="group">
            <div class="cell-stack">
              <div class="row">
                <input type="text" id="bde-kw-input" placeholder="关键词或 /regex/i" style="flex:1" />
                <button class="btn btn-primary" data-action="add-kw">${I().plus?.(13) || ''}<span>添加</span></button>
              </div>
              <div class="chips">
                ${(hf.blockedKeywords || [])
                  .map(
                    (kw, idx) =>
                      `<span class="tag">${esc(kw)}<button data-action="del-kw" data-idx="${idx}">${I().close?.(11) || '×'}</button></span>`
                  )
                  .join('') || '<span class="cell-sub">暂无规则</span>'}
              </div>
            </div>
          </div>
        </div>

        <div>
          <div class="section-label">屏蔽 UP 主 / UID</div>
          <div class="group">
            <div class="cell-stack">
              <div class="row">
                <input type="text" id="bde-author-input" placeholder="UP 主名称或 UID" style="flex:1" />
                <button class="btn btn-primary" data-action="add-author">${I().plus?.(13) || ''}<span>添加</span></button>
              </div>
              <div class="chips">
                ${(hf.blockedAuthors || [])
                  .map(
                    (a, idx) =>
                      `<span class="tag">${esc(a)}<button data-action="del-author" data-idx="${idx}">${I().close?.(11) || '×'}</button></span>`
                  )
                  .join('') || '<span class="cell-sub">暂无规则</span>'}
              </div>
            </div>
          </div>
        </div>
      `;
    }

    return `${seg}
      <div class="group">
        ${
          logs.length
            ? logs
                .slice(0, 20)
                .map(
                  (l) =>
                    `<div class="cell"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${esc(l.title)}</span><span class="mono" style="flex-shrink:0">${esc(l.reason)} · ${esc(l.time)}</span></div>`
                )
                .join('')
            : '<div class="cell"><span class="cell-sub">暂无记录</span></div>'
        }
      </div>
    `;
  }

  function renderElementsTab(cfg) {
    const elCfg = cfg.elements;
    const sub = subTabs.elements;
    const presets = BDE.modules.elements?.PRESET_DEFINITIONS || [];
    const mainPresets = presets.filter((p) => p.scope === 'main');
    const playerPresets = presets.filter((p) => p.scope === 'player');

    const seg = `
      <div class="row" style="justify-content:space-between">
        <div class="segment">
          <button class="seg-btn ${sub === 'presets' ? 'active' : ''}" data-sub="elements:presets">隐藏预设</button>
          <button class="seg-btn ${sub === 'custom' ? 'active' : ''}" data-sub="elements:custom">自定义规则</button>
          <button class="seg-btn ${sub === 'widgets' ? 'active' : ''}" data-sub="elements:widgets">新增元素</button>
        </div>
        <button class="btn btn-primary" data-action="start-picker">${I().crosshair?.(14) || ''}<span>点选隐藏</span></button>
      </div>
    `;

    if (sub === 'presets') {
      return `${seg}
        <div>
          <div class="section-label">客户端主窗口</div>
          <div class="group">
            ${mainPresets
              .map(
                (p) =>
                  `<div class="cell"><span class="cell-title">${esc(p.label)}</span>${sw(`data-preset="${p.key}"`, !!elCfg.presets?.[p.key])}</div>`
              )
              .join('')}
          </div>
        </div>

        <div>
          <div class="section-label">播放器页面</div>
          <div class="group">
            ${playerPresets
              .map(
                (p) =>
                  `<div class="cell"><span class="cell-title">${esc(p.label)}</span>${sw(`data-preset="${p.key}"`, !!elCfg.presets?.[p.key])}</div>`
              )
              .join('')}
          </div>
        </div>
      `;
    }

    if (sub === 'custom') {
      return `${seg}
        <div>
          <div class="section-label">隐藏选择器 (${(elCfg.customHide || []).length})</div>
          <div class="group">
            <div class="cell-stack">
              <div class="row">
                <input type="text" id="bde-hide-sel" placeholder="CSS 选择器" style="flex:1" />
                <select id="bde-hide-scope">
                  <option value="all">全部页面</option>
                  <option value="main">主窗口</option>
                  <option value="player">播放器</option>
                </select>
                <button class="btn btn-primary" data-action="add-hide">添加</button>
              </div>
            </div>
            ${(elCfg.customHide || [])
              .map(
                (r, idx) => `
              <div class="cell">
                <div class="cell-info">
                  <div class="mono">${esc(r.selector)}</div>
                  <div class="cell-sub">${esc(r.scope || 'all')}</div>
                </div>
                <div class="row">
                  ${sw(`data-action="toggle-hide" data-idx="${idx}"`, r.enabled !== false)}
                  <button class="icon-btn" data-action="del-hide" data-idx="${idx}" title="删除">${I().trash?.(14) || '×'}</button>
                </div>
              </div>`
              )
              .join('')}
          </div>
        </div>

        <details class="disclosure">
          <summary><span>自定义 CSS</span>${I().chevronDown?.(14) || ''}</summary>
          <div class="disclosure-body">
            <textarea id="bde-custom-css" placeholder="CSS 样式...">${esc(elCfg.customCss || '')}</textarea>
            <div class="row" style="justify-content:flex-end">
              <button class="btn btn-primary" data-action="save-css">应用</button>
            </div>
          </div>
        </details>
      `;
    }

    return `${seg}
      <div>
        <div class="section-label">内置组件</div>
        <div class="group">
          <div class="cell"><span class="cell-title">播放器顶栏倍速胶囊</span>${sw('data-bind="elements.builtInWidgets.playerSpeedPill"', !!elCfg.builtInWidgets?.playerSpeedPill)}</div>
          <div class="cell"><span class="cell-title">播放器顶栏复制链接按钮</span>${sw('data-bind="elements.builtInWidgets.playerCopyBvid"', !!elCfg.builtInWidgets?.playerCopyBvid)}</div>
          <div class="cell"><span class="cell-title">左侧栏推荐刷新按钮</span>${sw('data-bind="elements.builtInWidgets.homeQuickRefresh"', !!elCfg.builtInWidgets?.homeQuickRefresh)}</div>
        </div>
      </div>

      <div>
        <div class="section-label">自定义元素 (${(elCfg.customAdd || []).length})</div>
        <div class="group">
          ${(elCfg.customAdd || [])
            .map(
              (r, idx) => `
            <div class="cell">
              <div class="cell-info">
                <div class="cell-title">${esc(r.name)}</div>
                <div class="mono">${esc(r.targetSelector || 'body')} · ${esc(r.position)}</div>
              </div>
              <div class="row">
                ${sw(`data-action="toggle-add" data-idx="${idx}"`, r.enabled !== false)}
                <button class="icon-btn" data-action="del-add" data-idx="${idx}" title="删除">${I().trash?.(14) || '×'}</button>
              </div>
            </div>`
            )
            .join('') || '<div class="cell"><span class="cell-sub">暂无自定义元素</span></div>'}
        </div>
      </div>

      <details class="disclosure">
        <summary><span>新建自定义元素</span>${I().chevronDown?.(14) || ''}</summary>
        <div class="disclosure-body">
          <div class="grid-2">
            <input type="text" id="bde-add-name" placeholder="名称" />
            <input type="text" id="bde-add-target" placeholder="目标选择器" />
          </div>
          <div class="row">
            <select id="bde-add-scope">
              <option value="all">全部页面</option>
              <option value="main">主窗口</option>
              <option value="player" selected>播放器</option>
            </select>
            <select id="bde-add-pos" style="flex:1">
              <option value="prepend">容器内最前</option>
              <option value="append">容器内末尾</option>
              <option value="before">目标之前</option>
              <option value="after">目标之后</option>
            </select>
          </div>
          <textarea id="bde-add-html" placeholder="HTML 代码..."></textarea>
          <input type="text" id="bde-add-js" placeholder="点击执行脚本（可选）" />
          <div class="row" style="justify-content:flex-end">
            <button class="btn btn-primary" data-action="add-custom-el">${I().plus?.(13) || ''}<span>添加</span></button>
          </div>
        </div>
      </details>
    `;
  }

  function renderSettingsTab(cfg) {
    const info = BDE.getHostInfo() || {};
    const bridgeReady = typeof window.__biliEnhancerBridge === 'function';
    const isMac = info.platform === 'darwin';
    const isWin = info.platform === 'win32';
    const installedList = info.launchers || [];
    const installed = installedList.length > 0;
    const defaultPort = info.port || 9222;
    const defaultName = installedList[0]?.appName || info.defaultName || '哔哩哔哩 (增强)';
    const updateMode = cfg.updater?.mode || 'no_check';

    return `
      <div>
        <div class="section-label">客户端更新</div>
        <div class="group">
          <div class="cell">
            <span class="cell-title">自动更新</span>
            <select id="bde-updater-mode" style="min-width:184px">
              <option value="no_check" ${updateMode === 'no_check' ? 'selected' : ''}>不检查更新</option>
              <option value="check_only" ${updateMode === 'check_only' ? 'selected' : ''}>检查但不下载</option>
              <option value="download_no_install" ${updateMode === 'download_no_install' ? 'selected' : ''}>自动下载更新不安装</option>
              <option value="default" ${updateMode === 'default' ? 'selected' : ''}>保持默认行为</option>
            </select>
          </div>
        </div>
      </div>

      <div>
        <div class="section-label">独立启动器</div>
        <div class="group">
          <div class="cell">
            <div class="cell-info">
              <div class="cell-title">
                ${I().appWindow?.(15) || ''}
                <span>${isWin ? '桌面快捷方式' : 'macOS .app 启动器'}</span>
              </div>
              ${installed ? `<div class="cell-sub">${esc(installedList.map((l) => l.path).join(' ; '))}</div>` : ''}
            </div>
            <span class="badge ${installed ? 'badge-ok' : 'badge-muted'}">${installed ? '已创建' : '未创建'}</span>
          </div>

          <div class="cell-stack">
            <div class="grid-2">
              <input type="text" id="bde-launcher-name" value="${esc(defaultName)}" placeholder="启动器名称" />
              <div class="row">
                <input type="number" id="bde-launcher-port" value="${defaultPort}" min="1024" max="65535" style="width:92px" title="调试端口" />
                ${
                  isMac
                    ? `<select id="bde-launcher-scope" style="flex:1">
                        <option value="user" selected>~/Applications</option>
                        <option value="system">/Applications</option>
                      </select>`
                    : ''
                }
              </div>
            </div>
            <div class="row" style="justify-content:flex-end">
              ${
                installed
                  ? `<button class="btn btn-danger" data-action="remove-launcher" ${launcherBusy ? 'disabled' : ''}>${I().trash?.(13) || ''}<span>移除启动器</span></button>`
                  : ''
              }
              <button class="btn btn-primary" data-action="create-launcher" ${!bridgeReady || launcherBusy ? 'disabled' : ''}>
                ${I().plus?.(13) || ''}<span>${launcherBusy ? '处理中...' : installed ? '重新创建' : isWin ? '创建快捷方式' : '创建 .app 启动器'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div>
        <div class="section-label">面板入口</div>
        <div class="group">
          <div class="cell"><span class="cell-title">设置页右上角入口</span>${sw('data-bind="ui.dockSettingsEntry"', cfg.ui.dockSettingsEntry !== false)}</div>
          <div class="cell"><span class="cell-title">播放器顶栏入口</span>${sw('data-bind="ui.dockPlayerEntry"', cfg.ui.dockPlayerEntry !== false)}</div>
          <div class="cell"><span class="cell-title">左侧栏底部入口</span>${sw('data-bind="ui.dockSidebarEntry"', !!cfg.ui.dockSidebarEntry)}</div>
          <div class="cell"><span class="cell-title">左下角悬浮按钮</span>${sw('data-bind="ui.showFloatingFab"', !!cfg.ui.showFloatingFab)}</div>
          <div class="cell"><span class="cell-title">快捷键</span><span class="kbd">${isMac ? 'Cmd + Shift + B' : 'Ctrl + Shift + B'}</span></div>
        </div>
      </div>

      <details class="disclosure">
        <summary><span>配置备份与重置</span>${I().chevronDown?.(14) || ''}</summary>
        <div class="disclosure-body">
          <textarea id="bde-cfg-json" placeholder="配置 JSON..."></textarea>
          <div class="row" style="justify-content:flex-end">
            <button class="btn" data-action="export-cfg">导出</button>
            <button class="btn btn-primary" data-action="import-cfg">导入</button>
            <button class="btn btn-danger" data-action="reset-cfg">重置</button>
          </div>
        </div>
      </details>
    `;
  }

  function setNestedValue(obj, path, value) {
    const keys = path.split('.');
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!cur[keys[i]] || typeof cur[keys[i]] !== 'object') cur[keys[i]] = {};
      cur = cur[keys[i]];
    }
    cur[keys[keys.length - 1]] = value;
  }

  function syncNativeDockEntry() {
    const cfg = BDE.getConfig();
    const scope = BDE.detectScope();

    const settingsBtnId = 'bde-settings-page-trigger';
    const existingSetBtn = document.getElementById(settingsBtnId);
    const loginAnchor = document.querySelector('.app_settings .settings_content--item.login-item');
    const settingsAnchor = loginAnchor || document.querySelector('.app_settings .settings_content--wrapper');

    if (cfg.ui.dockSettingsEntry !== false && scope === 'main' && settingsAnchor) {
      if (getComputedStyle(settingsAnchor).position === 'static') {
        settingsAnchor.style.position = 'relative';
      }
      if (!existingSetBtn) {
        const btn = document.createElement('button');
        btn.id = settingsBtnId;
        btn.type = 'button';
        btn.title = '客户端增强设置';
        btn.innerHTML = I().sliders?.(17) || '';
        Object.assign(btn.style, {
          position: 'absolute',
          top: loginAnchor ? '50%' : '20px',
          transform: loginAnchor ? 'translateY(-50%)' : 'none',
          right: '0px',
          zIndex: '20',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '34px',
          height: '34px',
          borderRadius: '8px',
          border: '1px solid var(--line_regular, rgba(128, 128, 128, 0.22))',
          background: 'var(--bg1, transparent)',
          color: 'var(--text2, #61666d)',
          cursor: 'pointer',
          transition: 'all 0.15s ease',
        });
        btn.addEventListener('mouseenter', () => {
          btn.style.color = 'var(--brand_pink, #fb7299)';
          btn.style.borderColor = 'var(--brand_pink, #fb7299)';
          btn.style.background = 'rgba(251, 114, 153, 0.08)';
        });
        btn.addEventListener('mouseleave', () => {
          btn.style.color = 'var(--text2, #61666d)';
          btn.style.borderColor = 'var(--line_regular, rgba(128, 128, 128, 0.22))';
          btn.style.background = 'var(--bg1, transparent)';
        });
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          setOpen(!isOpen);
        });
        settingsAnchor.appendChild(btn);
      }
    } else if (existingSetBtn) {
      existingSetBtn.remove();
    }

    const sidebarId = 'bde-native-sidebar-trigger';
    const existingSide = document.getElementById(sidebarId);
    const sidebarContainer = document.querySelector('.app_sidebar--settings');
    if (cfg.ui.dockSidebarEntry && scope === 'main' && sidebarContainer) {
      if (!existingSide) {
        const li = document.createElement('li');
        li.id = sidebarId;
        li.className = 'settings-item bde-native-entry';
        li.title = '客户端增强';
        Object.assign(li.style, {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '32px',
          cursor: 'pointer',
          color: 'var(--text2, #9499a0)',
          listStyle: 'none',
        });
        li.innerHTML = I().sliders?.(18) || '';
        li.addEventListener('mouseenter', () => { li.style.color = 'var(--brand_pink, #fb7299)'; });
        li.addEventListener('mouseleave', () => { li.style.color = 'var(--text2, #9499a0)'; });
        li.addEventListener('click', (ev) => {
          ev.stopPropagation();
          setOpen(!isOpen);
        });
        sidebarContainer.appendChild(li);
      }
    } else if (existingSide) {
      existingSide.remove();
    }

    const playerBtnId = 'bde-native-player-trigger';
    const existingPlayerBtn = document.getElementById(playerBtnId);
    const headerRight = document.querySelector('.app_player--header-right');
    if (cfg.ui.dockPlayerEntry !== false && scope === 'player' && headerRight) {
      let slot = headerRight.querySelector('#bde-player-header-slot');
      if (!slot) {
        slot = document.createElement('div');
        slot.id = 'bde-player-header-slot';
        Object.assign(slot.style, {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          marginRight: '6px',
          flexShrink: '0',
          WebkitAppRegion: 'no-drag',
        });
        headerRight.prepend(slot);
      }
      if (!existingPlayerBtn) {
        const btn = document.createElement('button');
        btn.id = playerBtnId;
        btn.title = '客户端增强';
        btn.innerHTML = I().sliders?.(16) || '';
        Object.assign(btn.style, {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '28px',
          height: '28px',
          borderRadius: '6px',
          border: 'none',
          background: 'transparent',
          color: 'var(--text2, #9ca3af)',
          cursor: 'pointer',
          WebkitAppRegion: 'no-drag',
        });
        btn.addEventListener('mouseenter', () => {
          btn.style.background = 'rgba(255,255,255,0.08)';
          btn.style.color = 'var(--brand_pink, #fb7299)';
        });
        btn.addEventListener('mouseleave', () => {
          btn.style.background = 'transparent';
          btn.style.color = 'var(--text2, #9ca3af)';
        });
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          setOpen(!isOpen);
        });
        slot.appendChild(btn);
      }
    } else if (existingPlayerBtn) {
      existingPlayerBtn.remove();
    }

    const fab = shadow?.querySelector('.fab');
    if (fab) {
      fab.style.display = cfg.ui.showFloatingFab ? 'flex' : 'none';
    }
  }

  function renderTopbar(cfg) {
    const titleMap = {
      speed: ['倍速增强', 'speed.enabled', cfg.speed.enabled],
      filter: ['主页过滤', 'homeFilter.enabled', cfg.homeFilter.enabled],
      elements: ['页面元素', 'elements.enabled', cfg.elements.enabled],
      settings: ['设置', null, false],
    };
    const [title, bindPath, checked] = titleMap[activeTab] || titleMap.speed;
    const titleEl = shadow.querySelector('.topbar-title');
    const masterWrap = shadow.querySelector('.topbar-master');
    if (titleEl) titleEl.textContent = title;
    if (masterWrap) {
      masterWrap.innerHTML = bindPath ? sw(`data-bind="${bindPath}"`, checked) : '';
      const inp = masterWrap.querySelector('input[data-bind]');
      if (inp) {
        inp.addEventListener('change', () => {
          BDE.updateConfig((draft) => setNestedValue(draft, bindPath, !!inp.checked));
        });
      }
    }
  }

  function render() {
    if (!shadow || !hostEl) return;
    hostEl.setAttribute('data-theme', BDE.isDarkTheme() ? 'dark' : 'light');
    syncNativeDockEntry();

    const backdrop = shadow.querySelector('.backdrop');
    if (backdrop) backdrop.classList.toggle('open', isOpen);
    if (!isOpen) return;

    const cfg = BDE.getConfig();
    const bridgeReady = typeof window.__biliEnhancerBridge === 'function';
    const footStatus = shadow.querySelector('.rail-status');
    if (footStatus) {
      footStatus.innerHTML = `<span class="dot ${bridgeReady ? '' : 'offline'}"></span>${bridgeReady ? '已连接' : '离线'}`;
    }

    shadow.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === activeTab);
    });

    renderTopbar(cfg);

    const content = shadow.querySelector('.scroll');
    if (!content) return;
    if (activeTab === 'speed') content.innerHTML = renderSpeedTab(cfg);
    else if (activeTab === 'filter') content.innerHTML = renderFilterTab(cfg);
    else if (activeTab === 'elements') content.innerHTML = renderElementsTab(cfg);
    else content.innerHTML = renderSettingsTab(cfg);

    bindTabEvents(content);
  }

  function bindTabEvents(root) {
    root.querySelectorAll('input[type="range"]').forEach((sl) => {
      sl.addEventListener('pointerdown', () => { isDraggingRange = true; });
      sl.addEventListener('mousedown', () => { isDraggingRange = true; });
    });

    root.querySelectorAll('details.disclosure').forEach((det) => {
      det.addEventListener('toggle', () => {
        if (det.open) det.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      });
    });

    root.querySelectorAll('[data-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [tab, sub] = btn.dataset.sub.split(':');
        subTabs[tab] = sub;
        render();
      });
    });

    root.querySelectorAll('input[data-bind]').forEach((el) => {
      el.addEventListener('change', () => {
        BDE.updateConfig((draft) => setNestedValue(draft, el.dataset.bind, !!el.checked));
      });
    });

    root.querySelectorAll('input[data-bind-num]').forEach((el) => {
      el.addEventListener('change', () => {
        const val = Math.max(0, Number(el.value) || 0);
        BDE.updateConfig((draft) => setNestedValue(draft, el.dataset.bindNum, val));
      });
    });

    root.querySelectorAll('input[data-preset]').forEach((el) => {
      el.addEventListener('change', () => {
        BDE.updateConfig((draft) => {
          draft.elements.presets[el.dataset.preset] = !!el.checked;
        });
      });
    });

    const updSelect = root.querySelector('#bde-updater-mode');
    if (updSelect) {
      updSelect.addEventListener('change', () => {
        const mode = updSelect.value;
        BDE.updateConfig((draft) => {
          if (!draft.updater) draft.updater = {};
          draft.updater.mode = mode;
        });
        const labels = {
          no_check: '不检查更新',
          check_only: '检查但不下载',
          download_no_install: '自动下载更新不安装',
          default: '保持默认行为',
        };
        BDE.showToast(`已切换：${labels[mode] || mode}`);
      });
    }

    const rateSlider = root.querySelector('#bde-ui-rate-slider');
    const rateInput = root.querySelector('#bde-ui-rate-input');
    const rateReadout = root.querySelector('#bde-ui-rate-readout');
    if (rateSlider && rateInput) {
      const updateRateUI = (val, persist) => {
        const actual = BDE.modules.speed?.setRate?.(val, { persist, showTip: false }) ?? Number(val);
        if (!isDraggingRange) rateSlider.value = String(Math.max(1, actual));
        rateInput.value = String(actual);
        if (rateReadout) rateReadout.textContent = BDE.formatRate(actual);
        root.querySelectorAll('.chip[data-rate]').forEach((c) => {
          c.classList.toggle('active', Math.abs(Number(c.dataset.rate) - actual) < 0.01);
        });
      };
      rateSlider.addEventListener('input', () => updateRateUI(Number(rateSlider.value), false));
      rateSlider.addEventListener('change', () => {
        isDraggingRange = false;
        updateRateUI(Number(rateSlider.value), true);
      });
      rateInput.addEventListener('change', () => updateRateUI(Number(rateInput.value), true));
    }

    const bindHold = (sliderSel, inputSel, valSel, key) => {
      const sl = root.querySelector(sliderSel);
      const inp = root.querySelector(inputSel);
      const out = root.querySelector(valSel);
      if (!sl || !inp) return;
      const syncDisplay = (v) => {
        const clamped = Math.min(16, Math.max(1, Math.round(Number(v) * 10) / 10));
        if (!isDraggingRange) sl.value = String(clamped);
        inp.value = String(clamped);
        if (out) out.textContent = BDE.formatRate(clamped);
        return clamped;
      };
      sl.addEventListener('input', () => syncDisplay(sl.value));
      sl.addEventListener('change', () => {
        isDraggingRange = false;
        const clamped = syncDisplay(sl.value);
        BDE.updateConfig((draft) => {
          draft.speed[key].rate = clamped;
        });
      });
      inp.addEventListener('change', () => {
        const clamped = syncDisplay(inp.value);
        BDE.updateConfig((draft) => {
          draft.speed[key].rate = clamped;
        });
      });
    };
    bindHold('#bde-ar-slider', '#bde-ar-input', '#bde-ar-val', 'arrowRight');
    bindHold('#bde-sp-slider', '#bde-sp-input', '#bde-sp-val', 'spaceHold');

    const previewSlider = root.querySelector('#bde-preview-rate-slider');
    const previewInput = root.querySelector('#bde-preview-rate-input');
    const previewReadout = root.querySelector('#bde-preview-rate-val');
    if (previewSlider && previewInput) {
      const updatePreviewUI = (val, persist) => {
        const clamped = BDE.modules.speed?.setHomePreviewRate?.(val, { persist }) ?? Math.min(16, Math.max(0.25, Math.round(Number(val) * 100) / 100));
        if (!isDraggingRange) previewSlider.value = String(Math.max(0.5, clamped));
        previewInput.value = String(clamped);
        if (previewReadout) previewReadout.textContent = BDE.formatRate(clamped);
        root.querySelectorAll('.chip[data-action="set-preview-rate"]').forEach((c) => {
          c.classList.toggle('active', Math.abs(Number(c.dataset.rate) - clamped) < 0.01);
        });
      };
      previewSlider.addEventListener('input', () => updatePreviewUI(Number(previewSlider.value), false));
      previewSlider.addEventListener('change', () => {
        isDraggingRange = false;
        updatePreviewUI(Number(previewSlider.value), true);
      });
      previewInput.addEventListener('change', () => updatePreviewUI(Number(previewInput.value), true));
    }

    root.querySelectorAll('[data-action]').forEach((el) => {
      const act = el.dataset.action;
      const evType = el.tagName === 'INPUT' ? 'change' : 'click';
      el.addEventListener(evType, async () => {
        if (act === 'set-rate') {
          BDE.modules.speed?.setRate?.(Number(el.dataset.rate), { persist: true, showTip: false });
          render();
        } else if (act === 'set-preview-rate') {
          BDE.modules.speed?.setHomePreviewRate?.(Number(el.dataset.rate), { persist: true });
          render();
        } else if (act === 'add-kw') {
          const v = root.querySelector('#bde-kw-input')?.value.trim();
          if (!v) return;
          BDE.updateConfig((d) => {
            if (!d.homeFilter.blockedKeywords.includes(v)) d.homeFilter.blockedKeywords.push(v);
          });
        } else if (act === 'del-kw') {
          BDE.updateConfig((d) => d.homeFilter.blockedKeywords.splice(Number(el.dataset.idx), 1));
        } else if (act === 'add-author') {
          const v = root.querySelector('#bde-author-input')?.value.trim();
          if (!v) return;
          BDE.updateConfig((d) => {
            if (!d.homeFilter.blockedAuthors.includes(v)) d.homeFilter.blockedAuthors.push(v);
          });
        } else if (act === 'del-author') {
          BDE.updateConfig((d) => d.homeFilter.blockedAuthors.splice(Number(el.dataset.idx), 1));
        } else if (act === 'rescan-home') {
          BDE.modules.homeFilter?.rescan?.();
          BDE.showToast('已重新扫描');
          render();
        } else if (act === 'start-picker') {
          setOpen(false);
          BDE.modules.elements?.startPicker?.();
        } else if (act === 'add-hide') {
          const sel = root.querySelector('#bde-hide-sel')?.value.trim();
          const scope = root.querySelector('#bde-hide-scope')?.value || 'all';
          if (!sel) return BDE.showToast('请输入选择器');
          BDE.updateConfig((d) => {
            d.elements.customHide.push({
              id: `h_${Date.now().toString(36)}`,
              name: sel,
              selector: sel,
              scope,
              enabled: true,
            });
          });
        } else if (act === 'toggle-hide') {
          const idx = Number(el.dataset.idx);
          BDE.updateConfig((d) => {
            if (d.elements.customHide[idx]) d.elements.customHide[idx].enabled = !!el.checked;
          });
        } else if (act === 'del-hide') {
          BDE.updateConfig((d) => d.elements.customHide.splice(Number(el.dataset.idx), 1));
        } else if (act === 'add-custom-el') {
          const name = root.querySelector('#bde-add-name')?.value.trim() || '自定义元素';
          const targetSelector = root.querySelector('#bde-add-target')?.value.trim() || 'body';
          const scope = root.querySelector('#bde-add-scope')?.value || 'all';
          const position = root.querySelector('#bde-add-pos')?.value || 'prepend';
          const html = root.querySelector('#bde-add-html')?.value.trim();
          const onClickJs = root.querySelector('#bde-add-js')?.value.trim() || '';
          if (!html) return BDE.showToast('请输入 HTML');
          BDE.updateConfig((d) => {
            d.elements.customAdd.push({
              id: `a_${Date.now().toString(36)}`,
              name,
              scope,
              targetSelector,
              position,
              html,
              css: '',
              onClickJs,
              enabled: true,
            });
          });
          BDE.showToast(`已添加 ${name}`);
        } else if (act === 'toggle-add') {
          const idx = Number(el.dataset.idx);
          BDE.updateConfig((d) => {
            if (d.elements.customAdd[idx]) d.elements.customAdd[idx].enabled = !!el.checked;
          });
        } else if (act === 'del-add') {
          BDE.updateConfig((d) => d.elements.customAdd.splice(Number(el.dataset.idx), 1));
        } else if (act === 'save-css') {
          const css = root.querySelector('#bde-custom-css')?.value || '';
          BDE.updateConfig((d) => { d.elements.customCss = css; });
          BDE.showToast('已应用');
        } else if (act === 'create-launcher') {
          const appName = root.querySelector('#bde-launcher-name')?.value.trim() || '哔哩哔哩 (增强)';
          const port = Number(root.querySelector('#bde-launcher-port')?.value) || 9222;
          const installScope = root.querySelector('#bde-launcher-scope')?.value || 'user';
          launcherBusy = true;
          render();
          try {
            const res = await BDE.callHost('launcher:create', { appName, port, installScope });
            BDE.showToast(`已创建: ${res.path}`, 2600);
          } catch (err) {
            BDE.showToast(`创建失败: ${err.message}`, 3000);
          } finally {
            launcherBusy = false;
            render();
          }
        } else if (act === 'remove-launcher') {
          launcherBusy = true;
          render();
          try {
            const res = await BDE.callHost('launcher:remove', {});
            BDE.showToast(res.removed?.length ? '启动器已移除' : '无可移除项');
          } catch (err) {
            BDE.showToast(`移除失败: ${err.message}`, 3000);
          } finally {
            launcherBusy = false;
            render();
          }
        } else if (act === 'export-cfg') {
          const txt = JSON.stringify(BDE.getConfig(), null, 2);
          const ta = root.querySelector('#bde-cfg-json');
          if (ta) ta.value = txt;
          navigator.clipboard?.writeText(txt).then(
            () => BDE.showToast('已复制'),
            () => BDE.showToast('已生成至文本框')
          );
        } else if (act === 'import-cfg') {
          const raw = root.querySelector('#bde-cfg-json')?.value.trim();
          if (!raw) return BDE.showToast('请先粘贴 JSON');
          try {
            BDE.setConfig(JSON.parse(raw));
            BDE.showToast('已导入');
          } catch (err) {
            BDE.showToast(`格式错误: ${err.message}`);
          }
        } else if (act === 'reset-cfg') {
          BDE.resetConfig();
          BDE.showToast('已重置');
        }
      });
    });
  }

  function isHostMounted() {
    if (!hostEl || !hostEl.isConnected) return false;
    if (hostEl.ownerDocument && hostEl.ownerDocument !== document) return false;
    if (document.body?.contains && !document.body.contains(hostEl)) return false;
    return true;
  }

  function setOpen(next, tab) {
    if (!isHostMounted()) mount();
    isOpen = !!next;
    if (tab) activeTab = tab;
    if (isOpen && activeTab === 'settings') {
      BDE.callHost('launcher:status').then((s) => {
        window.__BDE_RECEIVE_HOST_INFO__?.(s);
      }).catch(() => {});
    }
    render();
  }

  function mount() {
    if (!document.body || document.getElementById('bde-root-host')) return;
    hostEl = document.createElement('div');
    hostEl.id = 'bde-root-host';
    shadow = hostEl.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>${STYLES}</style>
      <button class="fab" title="客户端增强">${I().sliders?.(16) || ''}</button>
      <div class="backdrop">
        <div class="dialog" role="dialog" aria-label="Bili Enhancer">
          <aside class="rail">
            <div class="rail-brand">
              <span class="rail-brand-name">Bili Enhancer</span>
            </div>
            <button class="nav-btn" data-tab="speed">${I().gauge?.(15) || ''}<span>倍速</span></button>
            <button class="nav-btn" data-tab="filter">${I().filter?.(15) || ''}<span>主页过滤</span></button>
            <button class="nav-btn" data-tab="elements">${I().layout?.(15) || ''}<span>页面元素</span></button>
            <button class="nav-btn" data-tab="settings">${I().settings?.(15) || ''}<span>设置</span></button>
            <div class="rail-foot">
              <span class="rail-status"></span>
              <span>v${BDE.version}</span>
            </div>
          </aside>
          <section class="main">
            <header class="topbar">
              <div class="topbar-left">
                <span class="topbar-title"></span>
              </div>
              <div class="topbar-right">
                <span class="topbar-master"></span>
                <button class="icon-btn close-btn" title="关闭">${I().close?.(15) || ''}</button>
              </div>
            </header>
            <div class="scroll"></div>
          </section>
        </div>
      </div>
    `;

    shadow.querySelector('.fab')?.addEventListener('click', () => setOpen(!isOpen));
    shadow.querySelector('.close-btn')?.addEventListener('click', () => setOpen(false));
    shadow.querySelector('.backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) setOpen(false);
    });
    shadow.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        if (activeTab === 'settings') {
          BDE.callHost('launcher:status').then((s) => window.__BDE_RECEIVE_HOST_INFO__?.(s)).catch(() => {});
        }
        render();
      });
    });

    document.body.appendChild(hostEl);
    render();
  }

  const dockMo = new MutationObserver(() => {
    if (document.body && !isHostMounted()) mount();
    syncNativeDockEntry();
  });
  const startDockWatch = () => {
    if (!document.documentElement) return;
    dockMo.observe(document.documentElement, { childList: true, subtree: true });
    if (document.body && !isHostMounted()) mount();
    syncNativeDockEntry();
  };

  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.code === 'KeyB' || e.key?.toLowerCase() === 'b')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpen(!isOpen);
      } else if (isOpen && e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    },
    true
  );

  BDE.on('config', () => {
    if (isDraggingRange) {
      syncNativeDockEntry();
      return;
    }
    if (isOpen) {
      const activeEl = shadow?.activeElement;
      if (
        activeEl &&
        ['INPUT', 'TEXTAREA'].includes(activeEl.tagName) &&
        activeEl.type !== 'checkbox'
      ) {
        syncNativeDockEntry();
        return;
      }
    }
    render();
  });
  BDE.on('hostInfo', () => {
    if (isOpen && activeTab === 'settings' && !isDraggingRange) render();
  });
  BDE.on('filter:stats', () => {
    if (isOpen && activeTab === 'filter' && subTabs.filter === 'logs') render();
  });
  BDE.on('ui:toggle', (tab) => setOpen(!isOpen, tab));
  BDE.on('ui:open', (tab) => setOpen(true, tab));

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        mount();
        startDockWatch();
      },
      { once: true }
    );
  } else {
    mount();
    startDockWatch();
  }
})();


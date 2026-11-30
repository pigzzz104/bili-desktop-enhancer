(function initCore() {
  const STORAGE_KEY = '__bili_desktop_enhancer_cfg_v2__';
  const listeners = new Map();
  const rpcPending = new Map();
  let rpcSeq = 1;

  function deepMerge(base, override) {
    if (!override || typeof override !== 'object') return JSON.parse(JSON.stringify(base));
    const out = Array.isArray(base) ? [...base] : { ...base };
    for (const [k, v] of Object.entries(override)) {
      if (
        v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        base &&
        typeof base[k] === 'object' &&
        !Array.isArray(base[k])
      ) {
        out[k] = deepMerge(base[k], v);
      } else if (v !== undefined) {
        out[k] = v;
      }
    }
    return out;
  }

  function detectScope() {
    const href = String(location.href || '').toLowerCase();
    const title = String(document.title || '');
    if (
      href.includes('player.html') ||
      href.includes('/video/') ||
      href.includes('/bangumi/play/') ||
      title.startsWith('播放-') ||
      !!document.querySelector('.app_player--header')
    ) {
      return 'player';
    }
    if (
      document.querySelector('.bpx-player-container') &&
      !document.querySelector('.app_sidebar, .app_home, .app_settings, .v-inline-player, .bili-video-card')
    ) {
      return 'player';
    }
    return 'main';
  }

  function isDarkTheme() {
    if (document.documentElement?.classList?.contains('bili_dark')) return true;
    if (document.body?.classList?.contains('bili_dark')) return true;
    const bg = document.body ? getComputedStyle(document.body).backgroundColor : '';
    const m = bg.match(/\d+/g);
    if (m && m.length >= 3) {
      const lum = 0.299 * Number(m[0]) + 0.587 * Number(m[1]) + 0.114 * Number(m[2]);
      return lum < 128;
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  }

  const defaultCfg = window.__BDE_DEFAULT_CONFIG__ || {};
  const initialHostCfg = window.__BDE_INITIAL_CONFIG__ || null;
  let hostInfo = window.__BDE_HOST_INFO__ || null;

  let localCfg = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) localCfg = JSON.parse(raw);
  } catch {}

  let stateConfig = deepMerge(defaultCfg, initialHostCfg || localCfg || {});

  function emit(event, payload) {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch (err) {
        console.error('[BDE]', event, err);
      }
    }
  }

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  }

  function persistConfig(nextCfg, fromHost = false) {
    stateConfig = deepMerge(defaultCfg, nextCfg);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateConfig));
    } catch {}
    if (!fromHost && typeof window.__biliEnhancerBridge === 'function') {
      try {
        window.__biliEnhancerBridge(
          JSON.stringify({ type: 'saveConfig', config: stateConfig })
        );
      } catch {}
    }
    emit('config', stateConfig);
  }

  function updateConfig(mutator) {
    const draft = JSON.parse(JSON.stringify(stateConfig));
    const res = mutator(draft);
    persistConfig(res && typeof res === 'object' ? res : draft, false);
  }

  function callHost(method, params = {}) {
    if (typeof window.__biliEnhancerBridge !== 'function') {
      return Promise.reject(new Error('未连接远程调试宿主桥接'));
    }
    const id = `rpc_${Date.now()}_${rpcSeq++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        rpcPending.delete(id);
        reject(new Error('宿主响应超时'));
      }, 30000);
      rpcPending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      try {
        window.__biliEnhancerBridge(JSON.stringify({ type: 'rpc', id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        rpcPending.delete(id);
        reject(err);
      }
    });
  }

  window.__BDE_RPC_RESOLVE__ = function (rpcId, ok, data) {
    const entry = rpcPending.get(rpcId);
    if (!entry) return;
    rpcPending.delete(rpcId);
    if (ok) entry.resolve(data);
    else entry.reject(new Error(typeof data === 'string' ? data : '操作失败'));
  };

  window.__BDE_RECEIVE_HOST_CONFIG__ = function (nextCfg) {
    persistConfig(nextCfg, true);
  };

  window.__BDE_RECEIVE_HOST_INFO__ = function (nextInfo) {
    hostInfo = nextInfo;
    emit('hostInfo', hostInfo);
  };

  function isEditableTarget(target) {
    if (!target) return false;
    if (target.id === 'bde-root-host' || target.closest?.('#bde-root-host')) {
      return true;
    }
    const tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    if (
      [
        'BILI-COMMENTS',
        'BILI-COMMENT-BOX',
        'BILI-COMMENTS-REPLY-DETAIL',
        'BILI-COMMENTS-REPLY-DIALOG',
        'BILI-COMMENT-REPORT-FORM',
      ].includes(tag)
    ) {
      const active = target.shadowRoot?.activeElement;
      if (active) return isEditableTarget(active);
      return true;
    }
    return false;
  }

  function formatRate(rate) {
    const num = Number(rate);
    if (!Number.isFinite(num)) return '1.0x';
    const rounded = Math.round(num * 100) / 100;
    if (Number.isInteger(rounded)) return `${rounded.toFixed(1)}x`;
    return `${rounded}x`;
  }

  let toastEl = null;
  let toastTimer = null;
  function showToast(text, duration = 1800) {
    if (!document.body) return;
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'bde-toast';
      Object.assign(toastEl.style, {
        position: 'fixed',
        bottom: '28px',
        left: '50%',
        transform: 'translateX(-50%) translateY(6px)',
        zIndex: '2147483646',
        background: 'rgba(24, 25, 28, 0.92)',
        color: '#f3f4f6',
        padding: '7px 14px',
        borderRadius: '8px',
        fontSize: '12.5px',
        fontWeight: '500',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.32)',
        border: '1px solid rgba(255, 255, 255, 0.1)',
        backdropFilter: 'blur(12px)',
        pointerEvents: 'none',
        opacity: '0',
        transition: 'opacity 0.16s ease, transform 0.16s ease',
      });
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.style.opacity = '1';
    toastEl.style.transform = 'translateX(-50%) translateY(0)';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastEl) {
        toastEl.style.opacity = '0';
        toastEl.style.transform = 'translateX(-50%) translateY(6px)';
      }
    }, duration);
  }

  window.__BDE__ = {
    version: '1.2.0',
    getConfig: () => stateConfig,
    setConfig: (cfg) => persistConfig(cfg, false),
    updateConfig,
    resetConfig: () => persistConfig(defaultCfg, false),
    getHostInfo: () => hostInfo,
    callHost,
    on,
    emit,
    detectScope,
    isDarkTheme,
    isEditableTarget,
    formatRate,
    showToast,
    stats: {
      filteredTotal: 0,
      recentFiltered: [],
    },
    modules: {},
  };
})();


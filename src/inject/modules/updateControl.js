(function initUpdateControlModule() {
  const BDE = window.__BDE__;
  if (!BDE) return;

  const UPDATE_META_PATTERNS = [
    '/x/elec-frontend/update',
    '/x/v2/version',
    'latest-mac.yml',
    'latest.yml',
  ];

  function getMode() {
    return BDE.getConfig().updater?.mode || 'no_check';
  }

  function hookBiliBridge() {
    const bridge = window.biliBridgePc;
    if (!bridge || bridge.__bdeUpdateHooked) return;
    bridge.__bdeUpdateHooked = true;

    if (typeof bridge.callNative === 'function') {
      const origCallNative = bridge.callNative.bind(bridge);
      bridge.callNative = function (channel, ...args) {
        const mode = getMode();
        const ch = String(channel || '');
        if (mode !== 'default' && ch.startsWith('update/')) {
          if (mode === 'no_check') {
            if (
              ch === 'update/checkForUpdate' ||
              ch === 'update/downloadUpdate' ||
              ch === 'update/quitAndInstall' ||
              ch === 'update/updatePatchNow'
            ) {
              if (ch === 'update/checkForUpdate') {
                BDE.showToast('已拦截更新检查（不检查更新模式）');
              }
              return Promise.resolve({ blocked: true, mode });
            }
          } else if (mode === 'check_only') {
            if (
              ch === 'update/downloadUpdate' ||
              ch === 'update/quitAndInstall' ||
              ch === 'update/updatePatchNow'
            ) {
              BDE.showToast('已拦截更新下载（检查但不下载模式）');
              return Promise.resolve({ blocked: true, mode });
            }
          } else if (mode === 'download_no_install') {
            if (ch === 'update/quitAndInstall' || ch === 'update/updatePatchNow') {
              BDE.showToast('已拦截安装重启（自动下载不安装模式）');
              return Promise.resolve({ blocked: true, mode });
            }
          }
        }
        return origCallNative(channel, ...args);
      };
    }

    if (typeof bridge.addEventListener === 'function') {
      const origAddListener = bridge.addEventListener.bind(bridge);
      bridge.addEventListener = function (eventName, cb, ...rest) {
        const ev = String(eventName || '');
        if (
          ev === 'update/updateInfo' ||
          ev === 'update/downloadProgress' ||
          ev === 'update/incrementPatchReady' ||
          ev === 'update/newVersionUpdated'
        ) {
          const wrapped = function (payload, ...other) {
            const mode = getMode();
            if (mode === 'no_check') {
              return;
            }
            if (mode === 'check_only' && (ev === 'update/downloadProgress' || ev === 'update/incrementPatchReady')) {
              return;
            }
            if (mode === 'download_no_install' && ev === 'update/incrementPatchReady') {
              return;
            }
            return cb.call(this, payload, ...other);
          };
          return origAddListener(eventName, wrapped, ...rest);
        }
        return origAddListener(eventName, cb, ...rest);
      };
    }
  }

  if (typeof window.fetch === 'function' && !window.fetch.__bdeUpdateHooked) {
    const prevFetch = window.fetch;
    const wrappedFetch = function (input, init) {
      const url = typeof input === 'string' ? input : input?.url || '';
      const mode = getMode();
      if (mode === 'no_check' && UPDATE_META_PATTERNS.some((p) => url.includes(p))) {
        return Promise.resolve(
          new Response(JSON.stringify({ code: 0, data: { isAvailable: false } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
      return prevFetch.apply(this, arguments);
    };
    wrappedFetch.__bdeUpdateHooked = true;
    window.fetch = wrappedFetch;
  }

  function syncUpdateDialogStyle() {
    let st = document.getElementById('bde-update-suppress-style');
    if (!st) {
      st = document.createElement('style');
      st.id = 'bde-update-suppress-style';
      (document.head || document.documentElement).appendChild(st);
    }
    const mode = getMode();
    st.textContent =
      mode === 'no_check'
        ? '.update_cancellation_dialog, .update-dialog, .bili-update-modal { display: none !important; }'
        : '';
  }

  hookBiliBridge();
  let tries = 0;
  const poll = setInterval(() => {
    hookBiliBridge();
    if (window.biliBridgePc?.__bdeUpdateHooked || ++tries > 20) {
      clearInterval(poll);
    }
  }, 150);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncUpdateDialogStyle, { once: true });
  } else {
    syncUpdateDialogStyle();
  }

  BDE.on('config', () => {
    syncUpdateDialogStyle();
  });

  BDE.modules.updater = {
    getMode,
  };
})();


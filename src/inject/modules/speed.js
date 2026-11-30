(function initSpeedModule() {
  const BDE = window.__BDE__;
  if (!BDE) return;

  const MIN_BROWSER_RATE = 0.25;
  const MAX_BROWSER_RATE = 16.0;
  const HOME_PREVIEW_SELECTOR = [
    '.v-inline-player',
    '.v-inline-live-player',
    '.v-inline-live-player__media',
    '.v-inline-banner-player',
    '.bili-video-card',
    '.bili-live-card',
    '.app_home--video-item',
    '.feed-card',
  ].join(', ');

  const rateDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
  const defRateDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'defaultPlaybackRate');

  let managedRate = clampRate(BDE.getConfig().speed.currentRate || 1.0);
  let holdingKey = null;
  let holdPrevRate = 1.0;
  let internalWrite = false;
  let hudEl = null;
  let hudFadeTimer = null;

  function clampRate(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 1.0;
    const clamped = Math.min(MAX_BROWSER_RATE, Math.max(MIN_BROWSER_RATE, n));
    return Math.round(clamped * 100) / 100;
  }

  function isHomePreviewVideo(video) {
    if (!video || typeof video.closest !== 'function') return false;
    if (video.matches?.('.v-inline-live-player__media')) return true;
    if (video.closest(HOME_PREVIEW_SELECTOR)) return true;
    if (BDE.detectScope() === 'main' && !video.closest('.app_selected, .app_player')) {
      return true;
    }
    return false;
  }

  function getPreviewRate() {
    const cfg = BDE.getConfig().speed;
    if (!cfg.enabled) return 1.0;
    const raw = cfg.homePreviewRate;
    return raw === undefined || raw === null ? 1.0 : clampRate(raw);
  }

  function getAllVideos() {
    const list = [];
    document.querySelectorAll('video, bwp-video').forEach((el) => list.push(el));
    return list;
  }

  function getPlayerVideos() {
    return getAllVideos().filter((v) => !isHomePreviewVideo(v));
  }

  function getPreviewVideos() {
    return getAllVideos().filter((v) => isHomePreviewVideo(v));
  }

  function getActiveVideo() {
    const videos = getPlayerVideos();
    if (!videos.length) return null;
    return (
      videos.find((v) => !v.paused && (v.readyState > 0 || v.videoWidth > 0)) ||
      videos.find((v) => v.closest?.('.bpx-player-video-wrap')) ||
      videos[0]
    );
  }

  function writeNativeRate(video, rate, { isPreview = false } = {}) {
    if (!video) return;
    const cfg = BDE.getConfig().speed;
    internalWrite = true;
    try {
      if (rateDesc?.set && video instanceof HTMLMediaElement) {
        rateDesc.set.call(video, rate);
      } else {
        video.playbackRate = rate;
      }
      if (defRateDesc?.set && video instanceof HTMLMediaElement) {
        defRateDesc.set.call(video, rate);
      } else if ('defaultPlaybackRate' in video) {
        video.defaultPlaybackRate = rate;
      }
      if (!isPreview && 'preservesPitch' in video) {
        video.preservesPitch = !!cfg.preservesPitch;
      }
    } catch {} finally {
      internalWrite = false;
    }
  }

  if (rateDesc?.set && rateDesc?.get && !HTMLMediaElement.prototype.__bdeRateHooked) {
    Object.defineProperty(HTMLMediaElement.prototype, '__bdeRateHooked', { value: true });
    Object.defineProperty(HTMLMediaElement.prototype, 'playbackRate', {
      configurable: true,
      enumerable: rateDesc.enumerable,
      get() {
        return rateDesc.get.call(this);
      },
      set(val) {
        const cfg = BDE.getConfig().speed;
        if (!cfg.enabled || internalWrite) {
          return rateDesc.set.call(this, val);
        }
        const numVal = Number(val);
        if (numVal === 0) {
          return rateDesc.set.call(this, 0);
        }
        if (isHomePreviewVideo(this)) {
          return rateDesc.set.call(this, getPreviewRate());
        }
        if (holdingKey) return;
        if (managedRate > 4 && numVal === 4) {
          return rateDesc.set.call(this, managedRate);
        }
        const safe = clampRate(val);
        managedRate = safe;
        rateDesc.set.call(this, safe);
        syncNativeRateLabel(safe);
        BDE.emit('speed:change', safe);
      },
    });
  }

  function setRate(rate, { persist = true, showTip = false, tipLabel = '' } = {}) {
    const cfg = BDE.getConfig().speed;
    const target = clampRate(rate);
    managedRate = target;
    for (const v of getPlayerVideos()) {
      writeNativeRate(v, target);
    }
    syncNativeRateLabel(target);
    syncInjectedMenuValue(target);
    BDE.emit('speed:change', target);
    if (persist && cfg.rememberRate && !holdingKey) {
      BDE.updateConfig((draft) => {
        draft.speed.currentRate = target;
      });
    }
    if (showTip && cfg.showHud) {
      showHud(tipLabel || BDE.formatRate(target), 900);
    }
    return target;
  }

  function setHomePreviewRate(rate, { persist = true } = {}) {
    const target = clampRate(rate);
    for (const v of getPreviewVideos()) {
      writeNativeRate(v, target, { isPreview: true });
    }
    if (persist) {
      BDE.updateConfig((draft) => {
        draft.speed.homePreviewRate = target;
      });
    }
    return target;
  }

  function applyCurrentRateToVideo(video) {
    const cfg = BDE.getConfig().speed;
    if (!cfg.enabled || !video) return;
    if (isHomePreviewVideo(video)) {
      writeNativeRate(video, getPreviewRate(), { isPreview: true });
      return;
    }
    const target = holdingKey
      ? clampRate(cfg[holdingKey]?.rate || managedRate)
      : clampRate(cfg.rememberRate ? managedRate : video.playbackRate || 1.0);
    writeNativeRate(video, target);
    syncNativeRateLabel(target);
  }

  function syncNativeRateLabel(rate) {
    const label = document.querySelector('.bpx-player-ctrl-playbackrate-result');
    if (!label) return;
    const rounded = Math.round(rate * 100) / 100;
    label.textContent = rounded === 1 ? '倍速' : `${rounded}x`;
  }

  function ensureHud() {
    if (hudEl && hudEl.isConnected) return hudEl;
    const container =
      document.querySelector('.bpx-player-video-area') ||
      document.querySelector('.bpx-player-container') ||
      document.body;
    if (!container) return null;
    hudEl = document.createElement('div');
    hudEl.id = 'bde-speed-hud';
    Object.assign(hudEl.style, {
      position: container === document.body ? 'fixed' : 'absolute',
      top: '56px',
      left: '50%',
      transform: 'translateX(-50%) scale(0.96)',
      zIndex: '2147483640',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      padding: '6px 14px',
      borderRadius: '999px',
      background: 'rgba(20, 22, 26, 0.84)',
      color: '#f5f6f8',
      fontSize: '13px',
      fontWeight: '600',
      boxShadow: '0 6px 20px rgba(0, 0, 0, 0.3)',
      border: '1px solid rgba(255, 255, 255, 0.12)',
      backdropFilter: 'blur(10px)',
      pointerEvents: 'none',
      opacity: '0',
      transition: 'opacity 0.12s ease, transform 0.12s ease',
      userSelect: 'none',
    });
    container.appendChild(hudEl);
    return hudEl;
  }

  function showHud(text, autoHideMs = 0) {
    if (!BDE.getConfig().speed.showHud) return;
    const el = ensureHud();
    if (!el) return;
    const nativeHint = document.querySelector('.bpx-player-three-playrate-hint');
    if (nativeHint) nativeHint.style.display = 'none';

    clearTimeout(hudFadeTimer);
    const ffIcon = BDE.icons?.fastForward ? BDE.icons.fastForward(13) : '';
    el.innerHTML = `<span style="display:inline-flex;color:#fb7299">${ffIcon}</span><span>${text}</span>`;
    el.style.opacity = '1';
    el.style.transform = 'translateX(-50%) scale(1)';
    if (autoHideMs > 0) {
      hudFadeTimer = setTimeout(hideHud, autoHideMs);
    }
  }

  function hideHud() {
    clearTimeout(hudFadeTimer);
    if (!hudEl) return;
    hudEl.style.opacity = '0';
    hudEl.style.transform = 'translateX(-50%) scale(0.96)';
  }

  const holdStates = {
    arrowRight: { down: false, triggered: false, timer: null },
    spaceHold: { down: false, triggered: false, timer: null, wasPaused: false },
  };

  function beginHoldBoost(keyName, label) {
    const cfg = BDE.getConfig().speed;
    const keyCfg = cfg[keyName];
    const video = getActiveVideo();
    if (!video || !keyCfg) return;
    const boostRate = clampRate(keyCfg.rate);
    if (!holdingKey) {
      holdPrevRate = clampRate(managedRate || video.playbackRate || 1.0);
    }
    holdingKey = keyName;
    if (video.paused) {
      video.play?.().catch(() => {});
    }
    writeNativeRate(video, boostRate);
    syncNativeRateLabel(boostRate);
    syncInjectedMenuValue(boostRate);
    BDE.emit('speed:change', boostRate);
    showHud(`${BDE.formatRate(boostRate)}  ${label}`, 0);
  }

  function endHoldBoost(keyName) {
    if (holdingKey !== keyName) return;
    holdingKey = null;
    setRate(clampRate(holdPrevRate), { persist: false, showTip: false });
    hideHud();
  }

  function cancelAllHolds() {
    for (const k of ['arrowRight', 'spaceHold']) {
      clearTimeout(holdStates[k].timer);
      holdStates[k].timer = null;
      holdStates[k].down = false;
      if (holdStates[k].triggered) {
        holdStates[k].triggered = false;
        endHoldBoost(k);
      }
    }
  }

  function onKeyDownCapture(e) {
    const cfg = BDE.getConfig().speed;
    if (!cfg.enabled) return;
    if (BDE.isEditableTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const video = getActiveVideo();
    if (!video) return;

    if ((e.code === 'ArrowRight' || e.keyCode === 39) && !e.shiftKey && cfg.arrowRight.enabled) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const st = holdStates.arrowRight;
      if (!e.repeat && !st.down) {
        st.down = true;
        st.triggered = false;
        const delay = Math.max(80, Number(cfg.arrowRight.holdDelayMs) || 250);
        st.timer = setTimeout(() => {
          st.triggered = true;
          beginHoldBoost('arrowRight', '右箭头');
        }, delay);
      }
      return;
    }

    if ((e.code === 'Space' || e.keyCode === 32) && !e.shiftKey && cfg.spaceHold.enabled) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const st = holdStates.spaceHold;
      if (!e.repeat && !st.down) {
        st.down = true;
        st.triggered = false;
        st.wasPaused = !!video.paused;
        const delay = Math.max(80, Number(cfg.spaceHold.holdDelayMs) || 280);
        st.timer = setTimeout(() => {
          st.triggered = true;
          beginHoldBoost('spaceHold', '空格');
        }, delay);
      }
      return;
    }

    if (cfg.enableStepHotkeys && !e.shiftKey) {
      const step = Math.max(0.05, Number(cfg.stepAmount) || 0.25);
      if (e.code === 'BracketLeft') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(Math.max(cfg.minRate || 1.0, managedRate - step), { showTip: true });
      } else if (e.code === 'BracketRight') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(Math.min(cfg.maxRate || 16.0, managedRate + step), { showTip: true });
      } else if (e.code === 'Backslash') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(1.0, { showTip: true, tipLabel: '1.0x' });
      }
    }
  }

  function onKeyUpCapture(e) {
    const cfg = BDE.getConfig().speed;
    if (!cfg.enabled) return;

    if ((e.code === 'ArrowRight' || e.keyCode === 39) && holdStates.arrowRight.down) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const st = holdStates.arrowRight;
      clearTimeout(st.timer);
      st.timer = null;
      st.down = false;
      if (st.triggered) {
        st.triggered = false;
        endHoldBoost('arrowRight');
      } else {
        const video = getActiveVideo();
        if (video && Number.isFinite(video.currentTime)) {
          const maxT = Number.isFinite(video.duration) ? video.duration : video.currentTime + 5;
          video.currentTime = Math.min(maxT, video.currentTime + 5);
          showHud('+5s', 650);
        }
      }
      return;
    }

    if ((e.code === 'Space' || e.keyCode === 32) && holdStates.spaceHold.down) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const st = holdStates.spaceHold;
      clearTimeout(st.timer);
      st.timer = null;
      st.down = false;
      if (st.triggered) {
        st.triggered = false;
        endHoldBoost('spaceHold');
      } else {
        const video = getActiveVideo();
        if (video) {
          if (video.paused) {
            video.play?.().catch(() => {});
          } else {
            video.pause?.();
          }
        }
      }
    }
  }

  window.addEventListener('keydown', onKeyDownCapture, true);
  window.addEventListener('keyup', onKeyUpCapture, true);
  window.addEventListener('blur', cancelAllHolds);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAllHolds();
  });

  function syncInjectedMenuValue(rate) {
    const slider = document.querySelector('#bde-native-speed-slider');
    const valEl = document.querySelector('#bde-native-speed-val');
    if (slider && document.activeElement !== slider) {
      slider.value = String(rate);
    }
    if (valEl) valEl.textContent = BDE.formatRate(rate);
    document.querySelectorAll('.bde-speed-chip').forEach((btn) => {
      const r = Number(btn.dataset.rate);
      const active = Math.abs(r - rate) < 0.01;
      btn.style.background = active ? '#fb7299' : 'rgba(255,255,255,0.07)';
      btn.style.color = active ? '#fff' : '#d1d5db';
    });
    const cfg = BDE.getConfig().speed;
    const arHint = document.querySelector('#bde-native-ar-hint');
    const spHint = document.querySelector('#bde-native-sp-hint');
    if (arHint) arHint.textContent = `右箭头 ${cfg.arrowRight.enabled ? cfg.arrowRight.rate + 'x' : '关'}`;
    if (spHint) spHint.textContent = `空格 ${cfg.spaceHold.enabled ? cfg.spaceHold.rate + 'x' : '关'}`;
  }

  function enhanceNativeSpeedMenu() {
    const cfg = BDE.getConfig().speed;
    if (!cfg.enabled) return;
    const menu = document.querySelector('.bpx-player-ctrl-playbackrate-menu');
    if (!menu || menu.closest?.(HOME_PREVIEW_SELECTOR) || menu.querySelector('.bde-native-speed-box')) return;

    menu.style.width = '196px';
    menu.style.padding = '10px';
    menu.style.borderRadius = '8px';
    menu.style.left = 'auto';
    menu.style.right = '-18px';
    menu.style.transform = 'none';

    menu.querySelectorAll('.bpx-player-ctrl-playbackrate-menu-item').forEach((li) => {
      li.style.display = 'none';
    });

    const box = document.createElement('div');
    box.className = 'bde-native-speed-box';
    Object.assign(box.style, {
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      color: '#e5e7eb',
      fontSize: '12px',
      textAlign: 'left',
      userSelect: 'none',
    });

    const presets = cfg.presets && cfg.presets.length ? cfg.presets : [1, 1.25, 1.5, 2, 3, 4, 8, 16];
    const compactPresets = presets.slice(0, 8);

    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <span style="font-weight:600;color:#d1d5db;">倍速</span>
        <span id="bde-native-speed-val" style="font-weight:700;color:#fb7299;font-variant-numeric:tabular-nums;">${BDE.formatRate(managedRate)}</span>
      </div>
      <input id="bde-native-speed-slider" type="range" min="1" max="16" step="0.05" value="${Math.max(1, managedRate)}"
        style="width:100%;accent-color:#fb7299;cursor:pointer;margin:0;" />
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;">
        ${compactPresets
          .map(
            (r) =>
              `<button class="bde-speed-chip" data-rate="${r}" style="border:none;border-radius:5px;height:24px;font-size:11px;font-weight:600;cursor:pointer;background:rgba(255,255,255,0.07);color:#d1d5db;">${r}x</button>`
          )
          .join('')}
      </div>
      <div style="display:flex;justify-content:space-between;font-size:11px;color:#8e94a0;border-top:1px solid rgba(255,255,255,0.08);padding-top:6px;">
        <span id="bde-native-ar-hint">右箭头 ${cfg.arrowRight.enabled ? cfg.arrowRight.rate + 'x' : '关'}</span>
        <span id="bde-native-sp-hint">空格 ${cfg.spaceHold.enabled ? cfg.spaceHold.rate + 'x' : '关'}</span>
      </div>
    `;

    box.addEventListener('click', (ev) => ev.stopPropagation());

    const slider = box.querySelector('#bde-native-speed-slider');
    slider.addEventListener('input', (ev) => {
      ev.stopPropagation();
      setRate(Number(ev.target.value), { persist: false, showTip: false });
    });
    slider.addEventListener('change', (ev) => {
      ev.stopPropagation();
      setRate(Number(ev.target.value), { persist: true, showTip: false });
    });

    box.querySelectorAll('.bde-speed-chip').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setRate(Number(btn.dataset.rate), { persist: true, showTip: false });
      });
    });

    menu.prepend(box);
    syncInjectedMenuValue(managedRate);
  }

  function bindVideoEvents(video) {
    if (!video || video.__bdeBound) return;
    video.__bdeBound = true;
    const reapply = () => applyCurrentRateToVideo(video);
    video.addEventListener('loadedmetadata', reapply);
    video.addEventListener('play', reapply);
    video.addEventListener('playing', reapply);
    reapply();
  }

  function scanPlayerDom() {
    getAllVideos().forEach(bindVideoEvents);
    enhanceNativeSpeedMenu();
    syncNativeRateLabel(holdingKey ? clampRate(BDE.getConfig().speed[holdingKey]?.rate) : managedRate);
  }

  const mo = new MutationObserver(scanPlayerDom);
  const startObserve = () => {
    if (!document.documentElement) return;
    mo.observe(document.documentElement, { childList: true, subtree: true });
    scanPlayerDom();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserve, { once: true });
  } else {
    startObserve();
  }

  BDE.on('config', (cfg) => {
    if (!cfg.speed.enabled) {
      cancelAllHolds();
      getPreviewVideos().forEach((v) => writeNativeRate(v, 1.0, { isPreview: true }));
      return;
    }
    const target = clampRate(cfg.speed.currentRate || 1.0);
    if (!holdingKey && Math.abs(target - managedRate) > 0.005) {
      setRate(target, { persist: false, showTip: false });
    } else {
      getPlayerVideos().forEach((v) => {
        if ('preservesPitch' in v) v.preservesPitch = !!cfg.speed.preservesPitch;
      });
    }
    const previewTarget = getPreviewRate();
    getPreviewVideos().forEach((v) => writeNativeRate(v, previewTarget, { isPreview: true }));
    syncInjectedMenuValue(holdingKey ? clampRate(cfg.speed[holdingKey]?.rate) : managedRate);
  });

  BDE.modules.speed = {
    getRate: () => managedRate,
    setRate,
    getHomePreviewRate: getPreviewRate,
    setHomePreviewRate,
    isHomePreviewVideo,
    getActiveVideo,
    isHolding: () => holdingKey,
  };
})();


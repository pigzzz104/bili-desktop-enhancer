(function initElementCustomModule() {
  const BDE = window.__BDE__;
  if (!BDE) return;

  const PRESET_DEFINITIONS = [
    { key: 'sidebar_featured', label: '左侧栏「精选」', scope: 'main', selectors: ['[data-bde-tag="sidebar_featured"]'] },
    { key: 'sidebar_dynamic', label: '左侧栏「动态」', scope: 'main', selectors: ['[data-bde-tag="sidebar_dynamic"]'] },
    { key: 'sidebar_game', label: '左侧栏「游戏中心」', scope: 'main', selectors: ['.sidebar-game', '.sidebar-game-icon', '[data-bde-tag="sidebar_game"]'] },
    { key: 'sidebar_upload', label: '左侧栏「投稿」', scope: 'main', selectors: ['[data-bde-tag="sidebar_upload"]', '.sidebar_upload_hide_r'] },
    { key: 'sidebar_msg_dot', label: '侧栏未读红点', scope: 'main', selectors: ['.app_sidebar .msg-dot', '.sidebar-game-dot'] },
    { key: 'fixed_bilipet', label: '右下角桌宠按钮', scope: 'main', selectors: ['.fixed_buttons button:has(.icon-bilipet)', '[data-bde-tag="fixed_bilipet"]'] },
    { key: 'fixed_service', label: '右下角客服按钮', scope: 'main', selectors: ['.fixed_buttons button:has(.icon-customer-service)', '[data-bde-tag="fixed_service"]'] },
    { key: 'fixed_buttons_all', label: '右下角全部悬浮按钮', scope: 'main', selectors: ['.fixed_buttons'] },
    { key: 'home_ad_cards', label: '主页广告卡片', scope: 'main', selectors: ['.app_home--video-item:has(.picture-ad-card)', '.picture-ad-card', '.ad-feedback-modal'] },
    { key: 'player_danmaku_bar', label: '弹幕发送栏', scope: 'player', selectors: ['.bpx-player-sending-bar', '.bpx-player-dm-root'] },
    { key: 'player_endpage', label: '播完推荐遮罩', scope: 'player', selectors: ['.player_endpage', '.bpx-player-ending-wrap'] },
    { key: 'player_header', label: '播放器顶部标题栏', scope: 'player', selectors: ['.app_player--header'] },
    { key: 'player_toolbar', label: '点赞投币收藏栏', scope: 'player', selectors: ['.app_toolbar', '.app_toolbar--ogv'] },
    { key: 'player_vip_badge', label: '大会员角标与提示', scope: 'player', selectors: ['.badge-vip', '.upgrade-btn', '.ogv_pay--vip', '.small-vip'] },
    { key: 'player_comments', label: '右侧评论区', scope: 'player', selectors: ['bili-comments', '.pc-comment-tab-header', '[data-bde-tag="player_comments"]'] },
    { key: 'player_recommend', label: '右侧相关推荐', scope: 'player', selectors: ['[data-bde-tag="player_recommend"]', '.recommend-list', '.rec-list'] },
  ];

  function scopeMatches(ruleScope) {
    if (!ruleScope || ruleScope === 'all') return true;
    return ruleScope === BDE.detectScope();
  }

  function tagSemanticNodes() {
    document.querySelectorAll('.app_sidebar--pages-wrap > *, .app_sidebar--settings > *').forEach((el) => {
      if (el.classList.contains('bde-native-entry')) return;
      const txt = (el.textContent || '').trim();
      const title = (el.getAttribute('title') || '').trim();
      if (txt === '精选') el.dataset.bdeTag = 'sidebar_featured';
      else if (txt === '动态') el.dataset.bdeTag = 'sidebar_dynamic';
      else if (txt === '投稿' || title === '投稿') el.dataset.bdeTag = 'sidebar_upload';
      else if (txt.includes('游戏') || title.includes('游戏')) el.dataset.bdeTag = 'sidebar_game';
    });

    document.querySelectorAll('.fixed_buttons button').forEach((btn) => {
      if (btn.querySelector('.icon-bilipet')) btn.dataset.bdeTag = 'fixed_bilipet';
      if (btn.querySelector('.icon-customer-service')) btn.dataset.bdeTag = 'fixed_service';
    });
  }

  function applyHideStyles() {
    const cfg = BDE.getConfig().elements;
    let hideStyle = document.getElementById('bde-element-hide-style');
    if (!hideStyle) {
      hideStyle = document.createElement('style');
      hideStyle.id = 'bde-element-hide-style';
      (document.head || document.documentElement).appendChild(hideStyle);
    }

    let userStyle = document.getElementById('bde-custom-user-css');
    if (!userStyle) {
      userStyle = document.createElement('style');
      userStyle.id = 'bde-custom-user-css';
      (document.head || document.documentElement).appendChild(userStyle);
    }

    if (!cfg.enabled) {
      hideStyle.textContent = '';
      userStyle.textContent = '';
      return;
    }

    const selectors = [];
    for (const def of PRESET_DEFINITIONS) {
      if (cfg.presets?.[def.key] && scopeMatches(def.scope)) {
        selectors.push(...def.selectors);
      }
    }

    if (Array.isArray(cfg.customHide)) {
      for (const rule of cfg.customHide) {
        if (rule && rule.enabled !== false && rule.selector && scopeMatches(rule.scope)) {
          selectors.push(String(rule.selector).trim());
        }
      }
    }

    const validSelectors = selectors.filter(Boolean);
    hideStyle.textContent = validSelectors.length
      ? `${validSelectors.join(',\n')} { display: none !important; }`
      : '';

    const addCssParts = [];
    if (Array.isArray(cfg.customAdd)) {
      for (const item of cfg.customAdd) {
        if (item && item.enabled !== false && item.css && scopeMatches(item.scope)) {
          addCssParts.push(item.css);
        }
      }
    }
    if (cfg.customCss) addCssParts.push(cfg.customCss);
    userStyle.textContent = addCssParts.join('\n');
  }

  function ensurePlayerHeaderSlot() {
    const headerRight = document.querySelector('.app_player--header-right');
    if (!headerRight) return null;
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
    return slot;
  }

  function syncBuiltInWidgets() {
    const cfg = BDE.getConfig().elements;
    const widgets = cfg.builtInWidgets || {};
    const scope = BDE.detectScope();
    const slot = scope === 'player' ? ensurePlayerHeaderSlot() : null;

    const speedPillId = 'bde-widget-speed-pill';
    const existingPill = document.getElementById(speedPillId);
    if (cfg.enabled && widgets.playerSpeedPill && slot) {
      if (!existingPill) {
        const pill = document.createElement('button');
        pill.id = speedPillId;
        pill.title = '滚轮调节倍速 (1-16x)，左键切换 1x/2x';
        Object.assign(pill.style, {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '24px',
          minWidth: '42px',
          padding: '0 8px',
          borderRadius: '6px',
          border: '1px solid rgba(251, 114, 153, 0.35)',
          background: 'rgba(251, 114, 153, 0.12)',
          color: '#fb7299',
          fontSize: '11.5px',
          fontWeight: '600',
          fontVariantNumeric: 'tabular-nums',
          cursor: 'pointer',
          WebkitAppRegion: 'no-drag',
        });
        const cur = BDE.modules.speed?.getRate?.() || BDE.getConfig().speed.currentRate || 1;
        pill.textContent = BDE.formatRate(cur);

        pill.addEventListener(
          'wheel',
          (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const speedMod = BDE.modules.speed;
            if (!speedMod) return;
            const delta = ev.deltaY < 0 ? 0.25 : -0.25;
            const next = Math.min(16, Math.max(1, Math.round((speedMod.getRate() + delta) * 100) / 100));
            speedMod.setRate(next, { persist: true, showTip: true });
          },
          { passive: false }
        );

        pill.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const speedMod = BDE.modules.speed;
          if (!speedMod) return;
          const next = Math.abs(speedMod.getRate() - 1) < 0.05 ? 2.0 : 1.0;
          speedMod.setRate(next, { persist: true, showTip: true });
        });

        slot.prepend(pill);
      }
    } else if (existingPill) {
      existingPill.remove();
    }

    const copyBtnId = 'bde-widget-copy-bvid';
    const existingCopy = document.getElementById(copyBtnId);
    if (cfg.enabled && widgets.playerCopyBvid && slot) {
      if (!existingCopy) {
        const btn = document.createElement('button');
        btn.id = copyBtnId;
        btn.title = '复制当前视频链接';
        btn.innerHTML = BDE.icons?.copy ? BDE.icons.copy(15) : '复制';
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
          const href = location.href;
          const bvidMatch =
            href.match(/BV[0-9A-Za-z]{10}/) ||
            document.body.innerHTML.match(/BV[0-9A-Za-z]{10}/);
          const bvid = bvidMatch ? bvidMatch[0] : '';
          const title = (
            document.querySelector('.header-title, .video-title, h1')?.textContent ||
            document.title ||
            ''
          ).trim();
          const copyText = bvid
            ? `${title} https://www.bilibili.com/video/${bvid}`
            : `${title} ${href}`;
          navigator.clipboard?.writeText(copyText).then(
            () => BDE.showToast(`已复制 ${bvid || '视频链接'}`),
            () => BDE.showToast('复制失败')
          );
        });
        slot.appendChild(btn);
      }
    } else if (existingCopy) {
      existingCopy.remove();
    }

    const refreshId = 'bde-widget-home-refresh';
    const existingRefresh = document.getElementById(refreshId);
    if (cfg.enabled && widgets.homeQuickRefresh && scope === 'main') {
      const target = document.querySelector('.app_sidebar--settings');
      if (target && !existingRefresh) {
        const li = document.createElement('li');
        li.id = refreshId;
        li.className = 'settings-item bde-native-entry';
        li.title = '刷新当前推荐';
        Object.assign(li.style, {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '32px',
          cursor: 'pointer',
          color: 'var(--text2, #9499a0)',
          listStyle: 'none',
        });
        li.innerHTML = BDE.icons?.refresh ? BDE.icons.refresh(18) : '刷新';
        li.addEventListener('mouseenter', () => {
          li.style.color = 'var(--brand_pink, #fb7299)';
        });
        li.addEventListener('mouseleave', () => {
          li.style.color = 'var(--text2, #9499a0)';
        });
        li.addEventListener('click', () => {
          const nativeRefresh = document.querySelector('.fixed_buttons button[title*="刷新"], .refresh-btn');
          if (nativeRefresh) nativeRefresh.click();
          else location.reload();
        });
        target.prepend(li);
      }
    } else if (existingRefresh) {
      existingRefresh.remove();
    }
  }

  BDE.on('speed:change', (rate) => {
    const pill = document.getElementById('bde-widget-speed-pill');
    if (pill) pill.textContent = BDE.formatRate(rate);
  });

  function syncCustomAddedElements() {
    const cfg = BDE.getConfig().elements;
    const activeIds = new Set();

    if (cfg.enabled && Array.isArray(cfg.customAdd)) {
      for (const rule of cfg.customAdd) {
        if (!rule || rule.enabled === false || !rule.id || !rule.html || !scopeMatches(rule.scope)) {
          continue;
        }
        activeIds.add(rule.id);
        const existing = document.querySelector(`[data-bde-custom-add-id="${CSS.escape(rule.id)}"]`);
        const sig = `${rule.targetSelector}|${rule.position}|${rule.html}|${rule.onClickJs || ''}`;
        if (existing && existing.dataset.bdeSig === sig) continue;
        if (existing) existing.remove();

        let target = null;
        try {
          target = rule.targetSelector ? document.querySelector(rule.targetSelector) : document.body;
        } catch {
          continue;
        }
        if (!target) continue;

        const wrapper = document.createElement('span');
        wrapper.dataset.bdeCustomAddId = rule.id;
        wrapper.dataset.bdeSig = sig;
        wrapper.style.display = 'contents';
        wrapper.innerHTML = rule.html;

        if (rule.onClickJs && rule.onClickJs.trim()) {
          wrapper.addEventListener('click', (event) => {
            try {
              const fn = new Function('event', 'BDE', 'document', 'window', rule.onClickJs);
              fn(event, BDE, document, window);
            } catch (err) {
              console.error('[BDE customAdd error]', err);
              BDE.showToast(`脚本错误: ${err.message}`);
            }
          });
        }

        const pos = rule.position || 'append';
        if (pos === 'prepend') target.prepend(wrapper);
        else if (pos === 'before') target.before(wrapper);
        else if (pos === 'after') target.after(wrapper);
        else target.append(wrapper);
      }
    }

    document.querySelectorAll('[data-bde-custom-add-id]').forEach((el) => {
      if (!activeIds.has(el.dataset.bdeCustomAddId)) {
        el.remove();
      }
    });
  }

  let pickerActive = false;
  let pickerOverlay = null;
  let pickerLabel = null;
  let hoveredEl = null;

  function buildStableSelector(el) {
    if (!el || el === document.body || el === document.documentElement) return '';
    if (el.id && !/^\d/.test(el.id) && !el.id.startsWith('bde-')) {
      return `#${CSS.escape(el.id)}`;
    }
    const classes = [...el.classList]
      .filter((c) => c && !c.startsWith('bde-') && !/^data-v-/.test(c) && !/active|hover|focus|selected/.test(c))
      .slice(0, 2);

    const tag = el.tagName.toLowerCase();
    if (classes.length) {
      const sel = `${tag}.${classes.map((c) => CSS.escape(c)).join('.')}`;
      try {
        if (document.querySelectorAll(sel).length <= 3) return sel;
      } catch {}
    }

    const parts = [];
    let cur = el;
    for (let depth = 0; cur && cur !== document.body && depth < 3; depth++) {
      let part = cur.tagName.toLowerCase();
      if (cur.id && !cur.id.startsWith('bde-')) {
        parts.unshift(`#${CSS.escape(cur.id)}`);
        break;
      }
      const cls = [...cur.classList]
        .filter((c) => c && !c.startsWith('bde-') && !/active|hover|focus/.test(c))
        .slice(0, 2);
      if (cls.length) {
        part += '.' + cls.map((c) => CSS.escape(c)).join('.');
      } else if (cur.parentElement) {
        const siblings = [...cur.parentElement.children].filter((s) => s.tagName === cur.tagName);
        if (siblings.length > 1) {
          part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
        }
      }
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }

  function updatePickerHighlight(el) {
    if (!pickerOverlay || !pickerLabel) return;
    if (!el || el.closest?.('#bde-root-host') || el.id?.startsWith('bde-picker')) {
      pickerOverlay.style.display = 'none';
      pickerLabel.style.display = 'none';
      hoveredEl = null;
      return;
    }
    hoveredEl = el;
    const rect = el.getBoundingClientRect();
    pickerOverlay.style.display = 'block';
    pickerOverlay.style.left = `${rect.left}px`;
    pickerOverlay.style.top = `${rect.top}px`;
    pickerOverlay.style.width = `${rect.width}px`;
    pickerOverlay.style.height = `${rect.height}px`;

    const sel = buildStableSelector(el);
    pickerLabel.style.display = 'block';
    pickerLabel.textContent = `${sel}  (${Math.round(rect.width)}×${Math.round(rect.height)})  左键隐藏 · ESC 取消`;
    pickerLabel.style.left = `${Math.max(8, Math.min(window.innerWidth - 360, rect.left))}px`;
    pickerLabel.style.top = `${Math.max(8, rect.top > 34 ? rect.top - 30 : rect.bottom + 6)}px`;
  }

  function onPickerMove(e) {
    if (pickerActive) updatePickerHighlight(e.target);
  }

  function onPickerClick(e) {
    if (!pickerActive || e.target.closest?.('#bde-root-host')) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    const target = hoveredEl || e.target;
    const selector = buildStableSelector(target);
    stopPicker();
    if (!selector) {
      BDE.showToast('无法为该节点生成选择器');
      return;
    }
    const scope = BDE.detectScope();
    BDE.updateConfig((draft) => {
      draft.elements.customHide.push({
        id: `h_${Date.now().toString(36)}`,
        name: selector.slice(0, 32),
        selector,
        scope,
        enabled: true,
      });
    });
    BDE.showToast(`已隐藏 ${selector}`);
    BDE.emit('ui:open', 'elements');
  }

  function onPickerKey(e) {
    if (pickerActive && e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      stopPicker();
      BDE.showToast('已退出元素拾取');
    }
  }

  function onPickerContextMenu(e) {
    if (!pickerActive) return;
    e.preventDefault();
    stopPicker();
    BDE.showToast('已退出元素拾取');
  }

  function startPicker() {
    if (pickerActive) return;
    pickerActive = true;
    pickerOverlay = document.createElement('div');
    pickerOverlay.id = 'bde-picker-overlay';
    Object.assign(pickerOverlay.style, {
      position: 'fixed',
      zIndex: '2147483644',
      pointerEvents: 'none',
      border: '1.5px solid #fb7299',
      background: 'rgba(251, 114, 153, 0.14)',
      borderRadius: '4px',
      display: 'none',
      boxSizing: 'border-box',
    });

    pickerLabel = document.createElement('div');
    pickerLabel.id = 'bde-picker-label';
    Object.assign(pickerLabel.style, {
      position: 'fixed',
      zIndex: '2147483645',
      pointerEvents: 'none',
      background: 'rgba(20, 22, 26, 0.94)',
      color: '#f3f4f6',
      fontSize: '11.5px',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      padding: '4px 10px',
      borderRadius: '6px',
      border: '1px solid rgba(251, 114, 153, 0.6)',
      maxWidth: '460px',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      display: 'none',
    });

    document.body.append(pickerOverlay, pickerLabel);
    window.addEventListener('mousemove', onPickerMove, true);
    window.addEventListener('click', onPickerClick, true);
    window.addEventListener('keydown', onPickerKey, true);
    window.addEventListener('contextmenu', onPickerContextMenu, true);
    BDE.showToast('悬停元素左键隐藏，ESC 取消', 2400);
  }

  function stopPicker() {
    pickerActive = false;
    hoveredEl = null;
    pickerOverlay?.remove();
    pickerLabel?.remove();
    pickerOverlay = null;
    pickerLabel = null;
    window.removeEventListener('mousemove', onPickerMove, true);
    window.removeEventListener('click', onPickerClick, true);
    window.removeEventListener('keydown', onPickerKey, true);
    window.removeEventListener('contextmenu', onPickerContextMenu, true);
  }

  let syncScheduled = false;
  function applyAll() {
    syncScheduled = false;
    tagSemanticNodes();
    applyHideStyles();
    syncBuiltInWidgets();
    syncCustomAddedElements();
  }

  function scheduleApply() {
    if (syncScheduled) return;
    syncScheduled = true;
    requestAnimationFrame(applyAll);
  }

  const mo = new MutationObserver(scheduleApply);
  const startObserve = () => {
    if (!document.documentElement) return;
    mo.observe(document.documentElement, { childList: true, subtree: true });
    scheduleApply();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserve, { once: true });
  } else {
    startObserve();
  }

  BDE.on('config', scheduleApply);

  BDE.modules.elements = {
    PRESET_DEFINITIONS,
    startPicker,
    stopPicker,
    applyAll,
  };
})();


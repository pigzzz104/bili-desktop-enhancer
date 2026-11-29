(function initHomeFilterModule() {
  const BDE = window.__BDE__;
  if (!BDE) return;

  const REFILLABLE_FEED_PATTERNS = [
    '/x/web-interface/wbi/index/top/feed/rcmd',
    '/x/web-interface/index/top/rcmd',
  ];
  const FEED_URL_PATTERNS = [
    ...REFILLABLE_FEED_PATTERNS,
    '/x/web-interface/popular',
    '/x/web-interface/ranking/v2',
    '/x/v2/feed/index',
  ];
  const AD_LOC_URL_PATTERNS = [
    '/x/web-show/res/locs',
    '/x/web-show/res/loc',
    'cm.bilibili.com',
  ];

  const MAX_REFILL_ROUNDS = 3;
  const origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;

  function matchesAny(url, patterns) {
    if (!url) return false;
    const s = String(url);
    return patterns.some((p) => s.includes(p));
  }

  function compileKeywordMatcher(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;
    if (text.startsWith('/') && text.lastIndexOf('/') > 0) {
      const lastSlash = text.lastIndexOf('/');
      const body = text.slice(1, lastSlash);
      const flags = text.slice(lastSlash + 1) || 'i';
      try {
        const re = new RegExp(body, flags);
        return (str) => re.test(str);
      } catch {}
    }
    const lower = text.toLowerCase();
    return (str) => String(str || '').toLowerCase().includes(lower);
  }

  function recordFiltered(title, reason, author = '') {
    BDE.stats.filteredTotal += 1;
    BDE.stats.recentFiltered.unshift({
      title: String(title || '广告卡片').slice(0, 60),
      author: String(author || ''),
      reason,
      time: new Date().toLocaleTimeString(),
    });
    if (BDE.stats.recentFiltered.length > 50) {
      BDE.stats.recentFiltered.length = 50;
    }
    BDE.emit('filter:stats', BDE.stats);
  }

  function getItemKey(entry) {
    return String(entry?.bvid || entry?.id || entry?.aid || entry?.uri || '');
  }

  function evaluateFeedItem(item, cfg) {
    if (!item || typeof item !== 'object') return null;

    const goto = String(item.goto || '').toLowerCase();
    const title = String(item.title || '');
    const author = String(item.owner?.name || item.author || '');
    const mid = String(item.owner?.mid || item.mid || '');
    const duration = Number(item.duration || 0);
    const views = Number(item.stat?.view ?? item.play ?? -1);
    const rcmdReason = String(item.rcmd_reason?.content || item.rcmd_reason || '');

    if (cfg.removeAds) {
      if (
        item.is_ad ||
        item.ad_info ||
        item.business_info ||
        item.cm_info ||
        goto === 'ad' ||
        goto === 'picture' ||
        goto === 'banner' ||
        goto === 'cm' ||
        String(item.uri || '').includes('cm.bilibili.com') ||
        item.rcmd_reason?.reason_type === 3 ||
        /广告|推广|商业/.test(rcmdReason)
      ) {
        return '广告/推广';
      }
    }

    if (cfg.removeLive && (goto === 'live' || item.room_info || item.live_info)) {
      return '直播推荐';
    }

    if (cfg.removeBangumi && ['ogv', 'bangumi', 'cheese', 'pgc', 'cinema'].includes(goto)) {
      return '番剧/影视';
    }

    if (cfg.removeGame && (goto === 'game' || item.business_info?.is_game)) {
      return '游戏推广';
    }

    if (
      cfg.removeVertical &&
      item.dimension &&
      Number(item.dimension.height) > Number(item.dimension.width)
    ) {
      return '竖屏视频';
    }

    if (
      cfg.removeChargingOnly &&
      (item.is_upower_exclusive ||
        item.rights?.arc_pay === 1 ||
        /充电专属|付费/.test(rcmdReason))
    ) {
      return '充电/付费专属';
    }

    if (duration > 0) {
      if (cfg.minDurationSec > 0 && duration < Number(cfg.minDurationSec)) {
        return `时长 <${cfg.minDurationSec}s`;
      }
      if (cfg.maxDurationSec > 0 && duration > Number(cfg.maxDurationSec)) {
        return `时长 >${cfg.maxDurationSec}s`;
      }
    }

    if (cfg.minViews > 0 && views >= 0 && views < Number(cfg.minViews)) {
      return `播放 <${cfg.minViews}`;
    }

    if (Array.isArray(cfg.blockedKeywords) && cfg.blockedKeywords.length) {
      for (const kw of cfg.blockedKeywords) {
        const match = compileKeywordMatcher(kw);
        if (match && match(title)) {
          return `关键词: ${kw}`;
        }
      }
    }

    if (Array.isArray(cfg.blockedAuthors) && cfg.blockedAuthors.length) {
      for (const blocked of cfg.blockedAuthors) {
        const b = String(blocked || '').trim().toLowerCase();
        if (!b) continue;
        if (author.toLowerCase().includes(b) || (mid && mid === b)) {
          return `屏蔽UP主: ${blocked}`;
        }
      }
    }

    return null;
  }

  function filterApiPayload(url, text) {
    const cfg = BDE.getConfig().homeFilter;
    if (!cfg.enabled) return text;

    let json;
    try {
      json = JSON.parse(text);
    } catch {
      return text;
    }

    if (cfg.removeAds && matchesAny(url, AD_LOC_URL_PATTERNS)) {
      if (json && json.data && typeof json.data === 'object') {
        for (const k of Object.keys(json.data)) {
          if (Array.isArray(json.data[k]) && json.data[k].length > 0) {
            const count = json.data[k].length;
            json.data[k] = [];
            recordFiltered(`广告位 #${k} (${count}条)`, '广告位接口');
          }
        }
        return JSON.stringify(json);
      }
      return text;
    }

    if (!matchesAny(url, FEED_URL_PATTERNS)) return text;

    const data = json?.data;
    if (!data || typeof data !== 'object') return text;

    let changed = false;
    for (const key of ['item', 'items', 'list']) {
      if (Array.isArray(data[key])) {
        const before = data[key].length;
        data[key] = data[key].filter((entry) => {
          const reason = evaluateFeedItem(entry, cfg);
          if (reason) {
            recordFiltered(entry.title || entry.name, reason, entry.owner?.name);
            return false;
          }
          return true;
        });
        if (data[key].length !== before) changed = true;
      }
    }

    if (cfg.removeAds && Array.isArray(data.business_card)) {
      data.business_card = [];
      changed = true;
    }

    return changed ? JSON.stringify(json) : text;
  }

  async function filterAndRefillFeed(url, rawText, fetchExtraJson) {
    const cfg = BDE.getConfig().homeFilter;
    if (!cfg.enabled) return rawText;
    if (!cfg.autoFillSlots || !matchesAny(url, REFILLABLE_FEED_PATTERNS) || typeof fetchExtraJson !== 'function') {
      return filterApiPayload(url, rawText);
    }

    let json;
    try {
      json = JSON.parse(rawText);
    } catch {
      return rawText;
    }
    const data = json?.data;
    if (!data || !Array.isArray(data.item)) return filterApiPayload(url, rawText);

    let targetCount = data.item.length;
    try {
      const parsedUrl = new URL(url, location.href);
      const ps = Number(parsedUrl.searchParams.get('ps'));
      if (Number.isFinite(ps) && ps > 0) targetCount = Math.min(30, ps);
    } catch {}

    const seen = new Set();
    const kept = [];
    const ingest = (items) => {
      for (const entry of items || []) {
        const key = getItemKey(entry);
        if (key && seen.has(key)) continue;
        const reason = evaluateFeedItem(entry, cfg);
        if (reason) {
          recordFiltered(entry.title || entry.name, reason, entry.owner?.name);
          continue;
        }
        if (key) seen.add(key);
        kept.push(entry);
        if (kept.length >= targetCount) break;
      }
    };

    ingest(data.item);

    if (kept.length < targetCount) {
      for (let round = 0; round < MAX_REFILL_ROUNDS && kept.length < targetCount; round++) {
        try {
          const extra = await fetchExtraJson();
          const extraItems = extra?.data?.item;
          if (!Array.isArray(extraItems) || !extraItems.length) break;
          ingest(extraItems);
        } catch {
          break;
        }
      }
    }

    data.item = kept;
    if (cfg.removeAds && Array.isArray(data.business_card)) {
      data.business_card = [];
    }
    return JSON.stringify(json);
  }

  if (origFetch && !window.fetch.__bdeHomeHooked) {
    const prevFetch = window.fetch;
    const hookedFetch = async function (input, init) {
      const url = typeof input === 'string' ? input : input?.url || '';
      const res = await prevFetch.apply(this, arguments);
      if (
        !BDE.getConfig().homeFilter.enabled ||
        (!matchesAny(url, FEED_URL_PATTERNS) && !matchesAny(url, AD_LOC_URL_PATTERNS))
      ) {
        return res;
      }
      try {
        const text = await res.clone().text();
        const filteredText = await filterAndRefillFeed(url, text, async () => {
          const extraRes = await origFetch(url, {
            ...(init || {}),
            credentials: init?.credentials || 'include',
            cache: 'no-store',
          });
          return await extraRes.json();
        });
        if (filteredText === text) return res;
        return new Response(filteredText, {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
        });
      } catch {
        return res;
      }
    };
    hookedFetch.__bdeHomeHooked = true;
    window.fetch = hookedFetch;
  }

  if (typeof XMLHttpRequest !== 'undefined' && !XMLHttpRequest.prototype.__bdeHomeHooked) {
    XMLHttpRequest.prototype.__bdeHomeHooked = true;
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
    const origRespText = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');
    const origResp = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response');
    const origStatus = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'status');
    const origReadyState = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'readyState');

    XMLHttpRequest.prototype.open = function (method, url) {
      this.__bdeMethod = String(method || 'GET').toUpperCase();
      this.__bdeUrl = String(url || '');
      this.__bdeHeaders = {};
      this.__bdeSynthetic = null;
      this.__bdeFilteredCache = undefined;
      return origOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
      if (this.__bdeHeaders) this.__bdeHeaders[k] = v;
      return origSetHeader.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function (body) {
      const cfg = BDE.getConfig().homeFilter;
      if (
        cfg.enabled &&
        cfg.autoFillSlots &&
        origFetch &&
        this.__bdeMethod === 'GET' &&
        matchesAny(this.__bdeUrl, REFILLABLE_FEED_PATTERNS)
      ) {
        const xhr = this;
        const url = this.__bdeUrl;
        const headers = { ...(this.__bdeHeaders || {}) };

        (async () => {
          try {
            const firstRes = await origFetch(url, { credentials: 'include', headers, cache: 'no-store' });
            const rawText = await firstRes.text();
            const finalText = await filterAndRefillFeed(url, rawText, async () => {
              const extraRes = await origFetch(url, { credentials: 'include', headers, cache: 'no-store' });
              return await extraRes.json();
            });
            xhr.__bdeSynthetic = {
              readyState: 4,
              status: firstRes.status,
              responseText: finalText,
              response: xhr.responseType === 'json' ? JSON.parse(finalText) : finalText,
            };
            xhr.dispatchEvent(new Event('readystatechange'));
            if (typeof xhr.onreadystatechange === 'function') xhr.onreadystatechange(new Event('readystatechange'));
            xhr.dispatchEvent(new ProgressEvent('load'));
            if (typeof xhr.onload === 'function') xhr.onload(new ProgressEvent('load'));
            xhr.dispatchEvent(new ProgressEvent('loadend'));
            if (typeof xhr.onloadend === 'function') xhr.onloadend(new ProgressEvent('loadend'));
          } catch {
            xhr.__bdeSynthetic = null;
            origSend.call(xhr, body);
          }
        })();
        return;
      }
      return origSend.apply(this, arguments);
    };

    if (origReadyState?.get) {
      Object.defineProperty(XMLHttpRequest.prototype, 'readyState', {
        configurable: true,
        get() {
          return this.__bdeSynthetic ? this.__bdeSynthetic.readyState : origReadyState.get.call(this);
        },
      });
    }

    if (origStatus?.get) {
      Object.defineProperty(XMLHttpRequest.prototype, 'status', {
        configurable: true,
        get() {
          return this.__bdeSynthetic ? this.__bdeSynthetic.status : origStatus.get.call(this);
        },
      });
    }

    function getFilteredText(xhr) {
      if (xhr.__bdeSynthetic) return xhr.__bdeSynthetic.responseText;
      const raw = origRespText.get.call(xhr);
      if (
        !BDE.getConfig().homeFilter.enabled ||
        xhr.readyState !== 4 ||
        (!matchesAny(xhr.__bdeUrl, FEED_URL_PATTERNS) &&
          !matchesAny(xhr.__bdeUrl, AD_LOC_URL_PATTERNS))
      ) {
        return raw;
      }
      if (xhr.__bdeFilteredCache === undefined) {
        xhr.__bdeFilteredCache = filterApiPayload(xhr.__bdeUrl, raw);
      }
      return xhr.__bdeFilteredCache;
    }

    if (origRespText?.get) {
      Object.defineProperty(XMLHttpRequest.prototype, 'responseText', {
        configurable: true,
        get() {
          return getFilteredText(this);
        },
      });
    }

    if (origResp?.get) {
      Object.defineProperty(XMLHttpRequest.prototype, 'response', {
        configurable: true,
        get() {
          if (this.__bdeSynthetic) return this.__bdeSynthetic.response;
          const raw = origResp.get.call(this);
          if (
            !BDE.getConfig().homeFilter.enabled ||
            this.readyState !== 4 ||
            (!matchesAny(this.__bdeUrl, FEED_URL_PATTERNS) &&
              !matchesAny(this.__bdeUrl, AD_LOC_URL_PATTERNS))
          ) {
            return raw;
          }
          if (typeof raw === 'string') return getFilteredText(this);
          if (raw && typeof raw === 'object' && this.responseType === 'json') {
            if (this.__bdeFilteredJson === undefined) {
              try {
                const txt = filterApiPayload(this.__bdeUrl, JSON.stringify(raw));
                this.__bdeFilteredJson = JSON.parse(txt);
              } catch {
                this.__bdeFilteredJson = raw;
              }
            }
            return this.__bdeFilteredJson;
          }
          return raw;
        },
      });
    }
  }

  let domScanScheduled = false;
  function scanDomCards() {
    domScanScheduled = false;
    const cfg = BDE.getConfig().homeFilter;
    const cards = document.querySelectorAll(
      '.app_home--video-item, .picture-ad-card, bili-video-card, .bili-video-card, .video_card, .feed-card, [class*="ad-card"]'
    );
    const kwMatchers = (cfg.blockedKeywords || []).map(compileKeywordMatcher).filter(Boolean);
    const authorBlocks = (cfg.blockedAuthors || [])
      .map((s) => String(s || '').trim().toLowerCase())
      .filter(Boolean);

    const processedCells = new Set();

    cards.forEach((card) => {
      const cell = card.closest?.('.app_home--video-item') || card;
      if (processedCells.has(cell)) return;
      processedCells.add(cell);

      if (cell.querySelector?.('[skeleton="true"], .skeleton')) return;

      if (!cfg.enabled) {
        if (cell.dataset.bdeFiltered) {
          cell.style.removeProperty('display');
          delete cell.dataset.bdeFiltered;
        }
        return;
      }

      let reason = null;
      const text = (cell.textContent || '').trim();

      if (cfg.removeAds) {
        if (
          cell.classList.contains('picture-ad-card') ||
          cell.querySelector('.picture-ad-card, .picture-ad-card-cover-text, .ad-tag, [class*="ad_tag"], [class*="ad-badge"]') ||
          cell.querySelector('a[href*="cm.bilibili.com"]')
        ) {
          reason = '广告卡片';
        }
      }

      if (!reason && cfg.removeLive) {
        if (cell.querySelector('.living-badge, [class*="live_badge"], .dynamic_card_live_rcmd')) {
          reason = '直播卡片';
        }
      }

      if (!reason && kwMatchers.length) {
        const titleEl = cell.querySelector('.video_card--title, .bili-video-card__info--tit, [title], h3, a');
        const titleText = titleEl?.getAttribute('title') || titleEl?.textContent || text;
        for (let i = 0; i < kwMatchers.length; i++) {
          if (kwMatchers[i](titleText)) {
            reason = `关键词: ${cfg.blockedKeywords[i]}`;
            break;
          }
        }
      }

      if (!reason && authorBlocks.length) {
        const authorEl = cell.querySelector('.bili-video-card__info--author, .up-name, .video_card--author, [class*="author"]');
        const authorText = (authorEl?.textContent || text).toLowerCase();
        for (const a of authorBlocks) {
          if (authorText.includes(a)) {
            reason = `屏蔽UP主: ${a}`;
            break;
          }
        }
      }

      if (reason) {
        if (!cell.dataset.bdeFiltered) {
          cell.dataset.bdeFiltered = reason;
          recordFiltered(text.slice(0, 40), reason);
        }
        cell.style.setProperty('display', 'none', 'important');
      } else if (cell.dataset.bdeFiltered) {
        cell.style.removeProperty('display');
        delete cell.dataset.bdeFiltered;
      }
    });

    document.querySelectorAll('.home-banner, .carousel-area, .recommended-swipe').forEach((el) => {
      if (cfg.enabled && cfg.removeBanner) {
        el.style.setProperty('display', 'none', 'important');
      } else {
        el.style.removeProperty('display');
      }
    });
  }

  function scheduleDomScan() {
    if (domScanScheduled) return;
    domScanScheduled = true;
    requestAnimationFrame(scanDomCards);
  }

  const mo = new MutationObserver(scheduleDomScan);
  const startObserve = () => {
    if (!document.documentElement) return;
    mo.observe(document.documentElement, { childList: true, subtree: true });
    scheduleDomScan();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserve, { once: true });
  } else {
    startObserve();
  }

  BDE.on('config', scheduleDomScan);

  BDE.modules.homeFilter = {
    rescan: scanDomCards,
    evaluateFeedItem,
    filterApiPayload,
    filterAndRefillFeed,
  };
})();


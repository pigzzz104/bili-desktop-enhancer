import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { buildInjectBundle } from '../src/bundle.mjs';
import { buildMainUpdaterPatchScript } from '../src/host/main-updater.mjs';
import { DEFAULT_CONFIG } from '../src/shared/default-config.mjs';
import {
  getLauncherStatus,
  createAppLauncher,
  removeAppLauncher,
} from '../src/host/app-launcher.mjs';

function createMockBrowserEnv({ href = 'app://./player.html', title = '播放-测试视频' } = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const storage = new Map();

  function addListener(map, type, fn) {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push(fn);
  }
  function removeListener(map, type, fn) {
    const arr = map.get(type);
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  function dispatch(map, type, ev) {
    for (const fn of [...(map.get(type) || [])]) fn(ev);
  }

  class MockElement {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.id = '';
      this.className = '';
      this.children = [];
      this.parentElement = null;
      this.dataset = {};
      this.style = {
        setProperty: (k, v) => { this.style[k] = v; },
        removeProperty: (k) => { delete this.style[k]; },
      };
      this.textContent = '';
      this._innerHTML = '';
      this._attrs = {};
      this._listeners = new Map();
      this.isConnected = true;
      this.classList = {
        contains: (c) => this.className.split(/\s+/).includes(c),
        toggle: () => {},
        add: (c) => { this.className = `${this.className} ${c}`.trim(); },
        remove: () => {},
        [Symbol.iterator]: () => this.className.split(/\s+/).filter(Boolean)[Symbol.iterator](),
      };
    }
    set innerHTML(v) { this._innerHTML = String(v); }
    get innerHTML() { return this._innerHTML; }
    getAttribute(k) { return this._attrs[k] ?? null; }
    setAttribute(k, v) { this._attrs[k] = String(v); }
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    prepend(child) {
      child.parentElement = this;
      this.children.unshift(child);
      return child;
    }
    before(child) { this.parentElement?.appendChild(child); }
    after(child) { this.parentElement?.appendChild(child); }
    remove() {
      this.isConnected = false;
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      }
    }
    addEventListener(t, fn) { addListener(this._listeners, t, fn); }
    removeEventListener(t, fn) { removeListener(this._listeners, t, fn); }
    matches(sel) { return matchesSimpleSelector(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (matchesSimpleSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    attachShadow() {
      const root = new MockElement('shadow-root');
      const fab = new MockElement('button'); fab.className = 'fab';
      const backdrop = new MockElement('div'); backdrop.className = 'backdrop';
      const closeBtn = new MockElement('button'); closeBtn.className = 'close-btn';
      const scroll = new MockElement('div'); scroll.className = 'scroll';
      const topbarTitle = new MockElement('span'); topbarTitle.className = 'topbar-title';
      const topbarMaster = new MockElement('span'); topbarMaster.className = 'topbar-master';
      const railStatus = new MockElement('span'); railStatus.className = 'rail-status';
      root.append(fab, backdrop, closeBtn, scroll, topbarTitle, topbarMaster, railStatus);
      this.shadowRoot = root;
      return root;
    }
  }

  function matchesSingleToken(el, token) {
    if (!token) return false;
    if (token.startsWith('#')) return el.id === token.slice(1);
    if (token.startsWith('.')) {
      const parts = token.slice(1).split('.');
      return parts.every((c) => el.classList.contains(c));
    }
    if (token.startsWith('[data-bde-custom-add-id=')) {
      const m = token.match(/"([^"]+)"/);
      return m && el.dataset.bdeCustomAddId === m[1];
    }
    if (token === '[data-bde-custom-add-id]') return !!el.dataset.bdeCustomAddId;
    return el.tagName.toLowerCase() === token.toLowerCase();
  }

  function matchesSimpleSelector(el, sel) {
    return sel.split(',').some((part) => {
      const tokens = part.trim().split(/\s+/);
      if (tokens.length === 1) return matchesSingleToken(el, tokens[0]);
      if (!matchesSingleToken(el, tokens[tokens.length - 1])) return false;
      let ancestor = el.parentElement;
      for (let i = tokens.length - 2; i >= 0; i--) {
        let hit = false;
        while (ancestor) {
          if (matchesSingleToken(ancestor, tokens[i])) {
            hit = true;
            ancestor = ancestor.parentElement;
            break;
          }
          ancestor = ancestor.parentElement;
        }
        if (!hit) return false;
      }
      return true;
    });
  }

  class MockHTMLMediaElement extends MockElement {
    constructor() {
      super('video');
      this._playbackRate = 1.0;
      this._defaultPlaybackRate = 1.0;
      this.preservesPitch = true;
      this.paused = false;
      this.currentTime = 10;
      this.duration = 600;
      this.readyState = 4;
      this.videoWidth = 1920;
    }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  Object.defineProperty(MockHTMLMediaElement.prototype, 'playbackRate', {
    configurable: true,
    enumerable: true,
    get() { return this._playbackRate; },
    set(v) { this._playbackRate = Number(v); },
  });
  Object.defineProperty(MockHTMLMediaElement.prototype, 'defaultPlaybackRate', {
    configurable: true,
    enumerable: true,
    get() { return this._defaultPlaybackRate; },
    set(v) { this._defaultPlaybackRate = Number(v); },
  });

  const head = new MockElement('head');
  const body = new MockElement('body');
  const docEl = new MockElement('html');
  docEl.className = 'bili_dark';
  docEl.append(head, body);

  const video = new MockHTMLMediaElement();
  const headerRight = new MockElement('div');
  headerRight.className = 'app_player--header-right';
  const sidebarSettings = new MockElement('ul');
  sidebarSettings.className = 'app_sidebar--settings';
  const appSettings = new MockElement('div');
  appSettings.className = 'app_settings';
  const loginItem = new MockElement('div');
  loginItem.className = 'settings_content--item login-item';
  appSettings.appendChild(loginItem);
  const rateLabel = new MockElement('div');
  rateLabel.className = 'bpx-player-ctrl-playbackrate-result';

  if (href.includes('player.html')) {
    body.append(video, headerRight, rateLabel);
  } else {
    body.append(sidebarSettings, appSettings);
  }

  const document = {
    title,
    readyState: 'complete',
    hidden: false,
    head,
    body,
    documentElement: docEl,
    createElement: (tag) => (tag === 'video' ? new MockHTMLMediaElement() : new MockElement(tag)),
    getElementById: (id) => docEl.querySelector(`#${id}`),
    querySelector: (sel) => docEl.querySelector(sel),
    querySelectorAll: (sel) => docEl.querySelectorAll(sel),
    addEventListener: (t, fn) => addListener(docListeners, t, fn),
    removeEventListener: (t, fn) => removeListener(docListeners, t, fn),
  };

  class MockMutationObserver {
    observe() {}
    disconnect() {}
  }

  class MockXHR {
    open(m, url) { this._url = url; }
    setRequestHeader() {}
    send() {}
  }
  Object.defineProperty(MockXHR.prototype, 'responseText', { configurable: true, get() { return this._resp || ''; } });
  Object.defineProperty(MockXHR.prototype, 'response', { configurable: true, get() { return this._resp || ''; } });
  Object.defineProperty(MockXHR.prototype, 'status', { configurable: true, get() { return 200; } });
  Object.defineProperty(MockXHR.prototype, 'readyState', { configurable: true, get() { return 4; } });

  const nativeCalls = [];
  const updateEventListeners = new Map();
  const mockBiliBridgePc = {
    callNative: async (ch, ...args) => {
      nativeCalls.push(ch);
      return { ok: true, ch, args };
    },
    addEventListener: (ev, cb) => {
      updateEventListeners.set(ev, cb);
    },
  };

  const bridgeCalls = [];
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    requestAnimationFrame: (fn) => fn(),
    getComputedStyle: () => ({ backgroundColor: 'rgb(22, 24, 29)', position: 'static' }),
    CSS: { escape: (s) => String(s) },
    location: { href },
    document,
    HTMLMediaElement: MockHTMLMediaElement,
    MutationObserver: MockMutationObserver,
    XMLHttpRequest: MockXHR,
    Response: globalThis.Response,
    fetch: async () => new Response('{}'),
    biliBridgePc: mockBiliBridgePc,
    localStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
    },
    __biliEnhancerBridge: (payload) => bridgeCalls.push(JSON.parse(payload)),
    addEventListener: (t, fn) => addListener(winListeners, t, fn),
    removeEventListener: (t, fn) => removeListener(winListeners, t, fn),
    innerWidth: 1280,
    innerHeight: 800,
  };
  sandbox.window = sandbox;

  const bundle = buildInjectBundle(DEFAULT_CONFIG, getLauncherStatus(9222));
  vm.runInNewContext(bundle, sandbox);

  return {
    sandbox,
    video,
    rateLabel,
    head,
    body,
    headerRight,
    sidebarSettings,
    loginItem,
    bridgeCalls,
    nativeCalls,
    updateEventListeners,
    fireWinKey: (type, props) => {
      const ev = {
        preventDefault() {},
        stopImmediatePropagation() {},
        stopPropagation() {},
        target: body,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        repeat: false,
        ...props,
      };
      dispatch(winListeners, type, ev);
      return ev;
    },
  };
}

async function runTests() {
  const bundle = buildInjectBundle(DEFAULT_CONFIG, getLauncherStatus(9222));
  new vm.Script(bundle);
  new vm.Script(buildMainUpdaterPatchScript('no_check'));
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  assert.equal(emojiRe.test(bundle), false, '注入包不得包含 Emoji');
  console.log('✓ 1. 注入脚本 & 主进程补丁语法与零 Emoji 校验通过');

  const playerEnv = createMockBrowserEnv({ href: 'app://./player.html' });
  const { __BDE__: BDE } = playerEnv.sandbox;
  assert.ok(playerEnv.headerRight.querySelector('#bde-native-player-trigger'), '播放器顶栏入口已挂载');
  BDE.modules.speed.setRate(8.75, { persist: true });
  assert.equal(playerEnv.video.playbackRate, 8.75);
  playerEnv.video.playbackRate = 4;
  assert.equal(playerEnv.video.playbackRate, 8.75, '突破 4x 截断');
  console.log('✓ 2. 播放器 1-16x 倍速与顶栏停靠通过');

  const mainEnv = createMockBrowserEnv({ href: 'app://./index.html', title: '哔哩哔哩' });
  assert.equal(mainEnv.sidebarSettings.querySelector('#bde-native-sidebar-trigger'), null, '默认不再占用左侧栏底部');
  assert.ok(mainEnv.loginItem.querySelector('#bde-settings-page-trigger'), '入口已挂载至设置页账号行右上角');
  console.log('✓ 3. 设置页右上角入口挂载与侧栏释放校验通过');

  BDE.updateConfig((d) => {
    d.speed.arrowRight = { enabled: true, rate: 5.5, holdDelayMs: 90 };
    d.speed.spaceHold = { enabled: true, rate: 9.2, holdDelayMs: 90 };
  });
  BDE.modules.speed.setRate(1.5, { persist: false });
  playerEnv.fireWinKey('keydown', { code: 'ArrowRight', keyCode: 39 });
  await new Promise((r) => setTimeout(r, 130));
  assert.equal(playerEnv.video.playbackRate, 5.5);
  playerEnv.fireWinKey('keyup', { code: 'ArrowRight', keyCode: 39 });
  assert.equal(playerEnv.video.playbackRate, 1.5);

  playerEnv.fireWinKey('keydown', { code: 'Space', keyCode: 32 });
  await new Promise((r) => setTimeout(r, 130));
  assert.equal(playerEnv.video.playbackRate, 9.2);
  playerEnv.fireWinKey('keyup', { code: 'Space', keyCode: 32 });
  assert.equal(playerEnv.video.playbackRate, 1.5);
  console.log('✓ 4. 右箭头与空格键独立高倍速通过');

  const homeCard = mainEnv.sandbox.document.createElement('div');
  homeCard.className = 'app_home--video-item bili-video-card';
  const inlineWrap = mainEnv.sandbox.document.createElement('div');
  inlineWrap.className = 'v-inline-player';
  const bpxBox = mainEnv.sandbox.document.createElement('div');
  bpxBox.className = 'bpx-player-container';
  const previewVideo = mainEnv.sandbox.document.createElement('video');
  bpxBox.appendChild(previewVideo);
  inlineWrap.appendChild(bpxBox);
  homeCard.appendChild(inlineWrap);
  mainEnv.body.appendChild(homeCard);

  const mainSpeed = mainEnv.sandbox.__BDE__.modules.speed;
  assert.equal(mainEnv.sandbox.__BDE__.detectScope(), 'main', '主页悬停预览不误切换为 player 作用域');
  assert.equal(mainSpeed.isHomePreviewVideo(previewVideo), true, '准确识别主页悬停预览视频');
  mainSpeed.setRate(16, { persist: true });
  previewVideo.playbackRate = 1;
  assert.equal(previewVideo.playbackRate, 1, '播放器 16x 时主页悬停预览仍保持默认 1.0x');
  assert.equal(mainSpeed.getRate(), 16, '预览视频写入不污染播放器倍速');

  mainSpeed.setHomePreviewRate(2.5, { persist: true });
  assert.equal(previewVideo.playbackRate, 2.5, '自定义主页预览倍速实时生效');
  assert.equal(mainEnv.sandbox.__BDE__.getConfig().speed.homePreviewRate, 2.5);
  assert.equal(mainSpeed.getRate(), 16, '修改主页预览倍速不影响播放器倍速');

  previewVideo.playbackRate = 0;
  assert.equal(previewVideo.playbackRate, 0, '缓冲 stall 时放行 0 倍速');
  assert.equal(mainSpeed.getRate(), 16, '0 倍速放行不污染播放器倍速');

  mainSpeed.setHomePreviewRate(1.0, { persist: true });
  assert.equal(previewVideo.playbackRate, 1.0, '主页预览倍速可恢复默认 1.0x');
  console.log('✓ 5. 主页悬停预览倍速隔离与独立调节通过');

  BDE.updateConfig((d) => {
    d.homeFilter.autoFillSlots = true;
    d.homeFilter.removeAds = true;
  });
  const firstPayload = JSON.stringify({
    code: 0,
    data: {
      item: [
        { bvid: 'BV1', goto: 'av', title: '视频1' },
        { bvid: 'BVad1', goto: 'ad', title: '广告1', is_ad: true },
        { bvid: 'BV2', goto: 'av', title: '视频2' },
        { bvid: 'BVad2', goto: 'ad', title: '广告2', is_ad: true },
      ],
    },
  });
  let refillCalls = 0;
  const filledRaw = await BDE.modules.homeFilter.filterAndRefillFeed(
    'https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd?ps=4',
    firstPayload,
    async () => {
      refillCalls += 1;
      return {
        code: 0,
        data: {
          item: [
            { bvid: 'BV1', goto: 'av', title: '重复视频1' },
            { bvid: 'BV3', goto: 'av', title: '补位视频3' },
            { bvid: 'BV4', goto: 'av', title: '补位视频4' },
          ],
        },
      };
    }
  );
  const filled = JSON.parse(filledRaw);
  assert.equal(refillCalls, 1, '触发静默补位拉取');
  assert.deepEqual(filled.data.item.map((x) => x.bvid), ['BV1', 'BV2', 'BV3', 'BV4'], '屏蔽2条广告后自动补满4个无重复视频');
  console.log('✓ 6. 主页过滤自动补位（去重补满 ps 条）通过');

  const mainBDE = mainEnv.sandbox.__BDE__;
  mainEnv.nativeCalls.length = 0;
  let popupCount = 0;
  mainEnv.sandbox.biliBridgePc.addEventListener('update/updateInfo', () => { popupCount += 1; });

  mainBDE.updateConfig((d) => { d.updater.mode = 'no_check'; });
  await mainEnv.sandbox.biliBridgePc.callNative('update/checkForUpdate');
  await mainEnv.sandbox.biliBridgePc.callNative('update/downloadUpdate');
  await mainEnv.sandbox.biliBridgePc.callNative('update/quitAndInstall');
  mainEnv.updateEventListeners.get('update/updateInfo')?.({ data: { isAvailable: true } });
  assert.equal(mainEnv.nativeCalls.length, 0, 'no_check 拦截全部更新调用');
  assert.equal(popupCount, 0, 'no_check 静默拦截启动更新弹窗');

  mainBDE.updateConfig((d) => { d.updater.mode = 'check_only'; });
  await mainEnv.sandbox.biliBridgePc.callNative('update/checkForUpdate');
  await mainEnv.sandbox.biliBridgePc.callNative('update/downloadUpdate');
  await mainEnv.sandbox.biliBridgePc.callNative('update/quitAndInstall');
  mainEnv.updateEventListeners.get('update/updateInfo')?.({ data: { isAvailable: true } });
  assert.deepEqual(mainEnv.nativeCalls, ['update/checkForUpdate'], 'check_only 仅放行检查');
  assert.equal(popupCount, 1, 'check_only 允许版本通知');

  mainEnv.nativeCalls.length = 0;
  mainBDE.updateConfig((d) => { d.updater.mode = 'download_no_install'; });
  await mainEnv.sandbox.biliBridgePc.callNative('update/checkForUpdate');
  await mainEnv.sandbox.biliBridgePc.callNative('update/downloadUpdate');
  await mainEnv.sandbox.biliBridgePc.callNative('update/quitAndInstall');
  assert.deepEqual(mainEnv.nativeCalls, ['update/checkForUpdate', 'update/downloadUpdate'], 'download_no_install 禁止安装重启');

  mainEnv.nativeCalls.length = 0;
  mainBDE.updateConfig((d) => { d.updater.mode = 'default'; });
  await mainEnv.sandbox.biliBridgePc.callNative('update/quitAndInstall');
  assert.deepEqual(mainEnv.nativeCalls, ['update/quitAndInstall'], 'default 恢复默认行为');

  const mockAutoUpdater = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    calls: [],
    checkForUpdates() { this.calls.push('check'); return Promise.resolve('ok'); },
    downloadUpdate() { this.calls.push('download'); return Promise.resolve(['pkg']); },
    quitAndInstall() { this.calls.push('install'); },
  };
  let webReqHandler = null;
  const mockMainCtx = {
    process: {},
    require: (id) => {
      if (id === 'electron-updater') return { autoUpdater: mockAutoUpdater };
      if (id === 'electron') {
        return {
          session: {
            defaultSession: {
              webRequest: { onBeforeRequest: (_f, cb) => { webReqHandler = cb; } },
            },
          },
        };
      }
      throw new Error('not found');
    },
  };
  mockMainCtx.globalThis = mockMainCtx;
  vm.runInNewContext(buildMainUpdaterPatchScript('no_check'), mockMainCtx);
  assert.equal(mockAutoUpdater.autoDownload, false);
  assert.equal(mockAutoUpdater.autoInstallOnAppQuit, false);
  await mockAutoUpdater.checkForUpdates();
  assert.equal(mockAutoUpdater.calls.length, 0, '主进程 no_check 拦截 checkForUpdates');

  let reqDecision = null;
  webReqHandler({ url: 'http://api.bilibili.com/x/elec-frontend/update/latest-mac.yml' }, (r) => { reqDecision = r; });
  assert.equal(reqDecision.cancel, true, '主进程 no_check 拦截更新元数据请求');

  vm.runInNewContext(buildMainUpdaterPatchScript('check_only'), mockMainCtx);
  webReqHandler({ url: 'http://api.bilibili.com/x/elec-frontend/update/latest-mac.yml' }, (r) => { reqDecision = r; });
  assert.equal(reqDecision.cancel, false, '主进程 check_only 放行 latest-mac.yml');
  webReqHandler({ url: 'https://dl.hdslb.com/bilibili-1.18.0.zip' }, (r) => { reqDecision = r; });
  assert.equal(reqDecision.cancel, true, '主进程 check_only 拦截安装包下载');

  vm.runInNewContext(buildMainUpdaterPatchScript('download_no_install'), mockMainCtx);
  assert.equal(mockAutoUpdater.autoDownload, true);
  assert.equal(mockAutoUpdater.autoInstallOnAppQuit, false);
  mockAutoUpdater.quitAndInstall();
  assert.equal(mockAutoUpdater.calls.includes('install'), false, '主进程 download_no_install 禁止安装');
  console.log('✓ 7. 客户端自动更新 4 模式（主进程 + 渲染层双层）校验通过');

  if (process.platform === 'darwin' && fs.existsSync('/Applications/哔哩哔哩.app')) {
    const testName = '__BDE_SmokeTest_Launcher__';
    const created = createAppLauncher({ appName: testName, port: 9222, installScope: 'user' });
    try {
      const scriptTxt = fs.readFileSync(`${created.path}/Contents/MacOS/launcher`, 'utf8');
      assert.ok(scriptTxt.includes('--remote-debugging-port='), '启动器启用 CDP 端口');
      assert.ok(scriptTxt.includes('--inspect='), '启动器启用主进程 Inspect 端口');
      execFileSync('codesign', ['--verify', '--deep', '--strict', created.path], { stdio: 'pipe' });
    } finally {
      removeAppLauncher(created.path);
    }
    console.log('✓ 8. macOS 外挂 .app（CDP + 主进程 Inspect）验签与移除通过');
  }

  console.log('\n全部 8 项测试通过。');
}

runTests().catch((err) => {
  console.error('测试失败:', err);
  process.exit(1);
});


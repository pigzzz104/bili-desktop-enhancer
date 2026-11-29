#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execSync, execFileSync } from 'node:child_process';
import { DEFAULT_CONFIG, deepMerge } from './src/shared/default-config.mjs';
import { buildInjectBundle } from './src/bundle.mjs';
import { buildMainUpdaterPatchScript } from './src/host/main-updater.mjs';
import {
  detectBiliBinary,
  getLauncherStatus,
  createAppLauncher,
  removeAppLauncher,
} from './src/host/app-launcher.mjs';

const CONFIG_DIR = path.join(os.homedir(), '.bili-desktop-enhancer');
const CONFIG_PATH = path.join(CONFIG_DIR, 'config.json');

function parseArgs(argv) {
  const opts = {
    port: Number(process.env.BILI_DEBUG_PORT || 9222),
    inspectPort: null,
    appPath: process.env.BILI_APP_PATH || '',
    attachOnly: false,
    restart: false,
    pollMs: 1200,
    verbose: false,
    createLauncher: false,
    removeLauncher: false,
    launcherName: '哔哩哔哩 (增强)',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port' && argv[i + 1]) opts.port = Number(argv[++i]);
    else if (a === '--inspect-port' && argv[i + 1]) opts.inspectPort = Number(argv[++i]);
    else if (a === '--app' && argv[i + 1]) opts.appPath = argv[++i];
    else if (a === '--attach-only') opts.attachOnly = true;
    else if (a === '--restart') opts.restart = true;
    else if (a === '--verbose' || a === '-v') opts.verbose = true;
    else if (a === '--create-launcher') {
      opts.createLauncher = true;
      if (argv[i + 1] && !argv[i + 1].startsWith('--')) opts.launcherName = argv[++i];
    } else if (a === '--remove-launcher') opts.removeLauncher = true;
    else if (a === '--help' || a === '-h') {
      console.log(`用法: node launcher.mjs [选项]
  --port <数字>           渲染进程远程调试端口（默认 9222）
  --inspect-port <数字>   主进程 Node Inspect 端口（默认 port + 7，用于控制自动更新）
  --app <路径>            哔哩哔哩可执行文件路径
  --attach-only           仅附加到已开启调试端口的客户端，不自动拉起
  --restart               若客户端已在无调试模式下运行，先关闭再以调试模式重启
  --create-launcher [名]  创建外挂启动器（macOS .app / Windows 桌面快捷方式）
  --remove-launcher       移除由本插件创建的启动器
  --verbose, -v           输出详细调试日志`);
      process.exit(0);
    }
  }
  if (!opts.inspectPort) opts.inspectPort = opts.port + 7;
  return opts;
}

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return deepMerge(DEFAULT_CONFIG, parsed);
    }
  } catch (err) {
    console.warn('[BDE] 读取本地配置失败，回退默认配置:', err.message);
  }
  return deepMerge(DEFAULT_CONFIG, {});
}

function saveConfig(cfg) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
}

function runHiddenPS(script) {
  const encoded = Buffer.from(
    `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n${script}`,
    'utf16le'
  ).toString('base64');
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
    { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim();
}

function isBiliRunningWithoutDebug(binPath = '') {
  try {
    if (process.platform === 'darwin') {
      const out = execSync('pgrep -f "哔哩哔哩.app/Contents/MacOS/哔哩哔哩" || true', {
        encoding: 'utf8',
      }).trim();
      return out.length > 0;
    }
    if (process.platform === 'win32') {
      const names = ['哔哩哔哩', 'bilibili'];
      if (binPath) {
        const base = path.basename(binPath, path.extname(binPath));
        if (base && !names.includes(base)) names.push(base);
      }
      const listExpr = names.map((n) => `'${n.replace(/'/g, "''")}'`).join(',');
      const out = runHiddenPS(
        `@(Get-Process -ErrorAction SilentlyContinue | Where-Object { @(${listExpr}) -contains $_.ProcessName }).Count`
      );
      return Number(out) > 0;
    }
  } catch {}
  return false;
}

function quitExistingBili(binPath = '') {
  try {
    if (process.platform === 'darwin') {
      execSync(
        'osascript -e \'quit app "哔哩哔哩"\' 2>/dev/null || pkill -f "哔哩哔哩.app/Contents/MacOS/哔哩哔哩" || true'
      );
    } else if (process.platform === 'win32') {
      const names = ['哔哩哔哩', 'bilibili'];
      if (binPath) {
        const base = path.basename(binPath, path.extname(binPath));
        if (base && !names.includes(base)) names.push(base);
      }
      const listExpr = names.map((n) => `'${n.replace(/'/g, "''")}'`).join(',');
      runHiddenPS(
        `Get-Process -ErrorAction SilentlyContinue | Where-Object { @(${listExpr}) -contains $_.ProcessName } | Stop-Process -Force -ErrorAction SilentlyContinue`
      );
    }
  } catch {}
}

async function fetchJson(url, timeoutMs = 1500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

function shouldInjectTarget(target) {
  if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
  const url = String(target.url || '');
  if (!url || url === 'about:blank' || url.startsWith('devtools://')) return false;
  if (/applog\.html|tracker\.html|bilipet\.html|license\.html/i.test(url)) return false;
  return true;
}

class CDPSession {
  constructor(target, handlers, verbose) {
    this.target = target;
    this.id = target.id;
    this.handlers = handlers;
    this.verbose = verbose;
    this.ws = null;
    this.nextMsgId = 1;
    this.pending = new Map();
    this.preloadScriptId = null;
    this.closed = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.target.webSocketDebuggerUrl);
      this.ws = ws;

      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (err) => {
        if (this.pending.size === 0) reject(err);
      });
      ws.addEventListener('close', () => {
        this.closed = true;
        for (const { reject: rej } of this.pending.values()) {
          rej(new Error('CDP WebSocket closed'));
        }
        this.pending.clear();
      });
      ws.addEventListener('message', (ev) => {
        let msg;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
          else res(msg.result);
        } else if (msg.method === 'Runtime.bindingCalled') {
          this.handleBinding(msg.params);
        }
      });
    });
  }

  send(method, params = {}) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP session not open'));
    }
    const id = this.nextMsgId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async handleBinding(params) {
    if (!params || params.name !== '__biliEnhancerBridge') return;
    let payload;
    try {
      payload = JSON.parse(params.payload);
    } catch {
      return;
    }

    if (payload?.type === 'saveConfig' && payload.config) {
      this.handlers.onSaveConfig(payload.config, this.id);
      return;
    }

    if (payload?.type === 'rpc' && payload.id) {
      try {
        const result = await this.handlers.onRpc(payload.method, payload.params || {});
        await this.resolveRpc(payload.id, true, result);
      } catch (err) {
        await this.resolveRpc(payload.id, false, err?.message || String(err));
      }
    }
  }

  async resolveRpc(rpcId, ok, data) {
    if (this.closed) return;
    try {
      await this.send('Runtime.evaluate', {
        expression: `window.__BDE_RPC_RESOLVE__ && window.__BDE_RPC_RESOLVE__(${JSON.stringify(rpcId)}, ${Boolean(ok)}, ${JSON.stringify(data)})`,
      });
    } catch {}
  }

  async inject(bundleSource) {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Runtime.addBinding', { name: '__biliEnhancerBridge' });
    const res = await this.send('Page.addScriptToEvaluateOnNewDocument', {
      source: bundleSource,
    });
    this.preloadScriptId = res?.identifier || null;
    await this.send('Runtime.evaluate', {
      expression: bundleSource,
      includeCommandLineAPI: false,
      silent: false,
      returnByValue: false,
    });
  }

  async syncConfig(cfg, hostInfo, bundleSource) {
    if (this.closed) return;
    try {
      if (this.preloadScriptId) {
        await this.send('Page.removeScriptToEvaluateOnNewDocument', {
          identifier: this.preloadScriptId,
        }).catch(() => {});
      }
      const res = await this.send('Page.addScriptToEvaluateOnNewDocument', {
        source: bundleSource,
      });
      this.preloadScriptId = res?.identifier || null;
      await this.send('Runtime.evaluate', {
        expression: `window.__BDE_RECEIVE_HOST_CONFIG__ && window.__BDE_RECEIVE_HOST_CONFIG__(${JSON.stringify(cfg)}); window.__BDE_RECEIVE_HOST_INFO__ && window.__BDE_RECEIVE_HOST_INFO__(${JSON.stringify(hostInfo)});`,
      });
    } catch {}
  }

  async syncHostInfo(hostInfo) {
    if (this.closed) return;
    try {
      await this.send('Runtime.evaluate', {
        expression: `window.__BDE_RECEIVE_HOST_INFO__ && window.__BDE_RECEIVE_HOST_INFO__(${JSON.stringify(hostInfo)})`,
      });
    } catch {}
  }

  close() {
    this.closed = true;
    try {
      this.ws?.close();
    } catch {}
  }
}

class MainProcessInspector {
  constructor(inspectPort, verbose) {
    this.inspectPort = inspectPort;
    this.verbose = verbose;
    this.connected = false;
    this.lastTargetId = null;
    this.lastAppliedMode = null;
  }

  async ensureConnectedAndApply(mode) {
    try {
      const list = await fetchJson(`http://127.0.0.1:${this.inspectPort}/json/list`, 800);
      const nodeTarget = Array.isArray(list) ? list.find((t) => t.webSocketDebuggerUrl) : null;
      if (!nodeTarget) {
        this.connected = false;
        this.lastTargetId = null;
        this.lastAppliedMode = null;
        return false;
      }
      if (this.connected && this.lastTargetId === nodeTarget.id && this.lastAppliedMode === mode) {
        return true;
      }

      const res = await new Promise((resolve, reject) => {
        const ws = new WebSocket(nodeTarget.webSocketDebuggerUrl);
        let settled = false;
        const finish = (err, val) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { ws.close(); } catch {}
          if (err) reject(err);
          else resolve(val);
        };
        const timer = setTimeout(() => finish(new Error('Main inspector timeout')), 5000);
        ws.addEventListener('open', () => {
          ws.send(
            JSON.stringify({
              id: 1,
              method: 'Runtime.evaluate',
              params: { expression: buildMainUpdaterPatchScript(mode), returnByValue: true },
            })
          );
        });
        ws.addEventListener('error', (err) => finish(err));
        ws.addEventListener('close', () => finish(new Error('closed')));
        ws.addEventListener('message', (ev) => {
          try {
            const msg = JSON.parse(String(ev.data));
            if (msg.id === 1) {
              if (msg.error) finish(new Error(msg.error.message));
              else finish(null, msg.result);
            }
          } catch {}
        });
      });

      this.connected = true;
      this.lastTargetId = nodeTarget.id;
      this.lastAppliedMode = mode;
      if (this.verbose) {
        console.log('[BDE] 主进程更新策略已应用:', res?.result?.value || mode);
      }
      return true;
    } catch {
      this.connected = false;
      return false;
    }
  }

  close() {
    this.connected = false;
    this.lastTargetId = null;
    this.lastAppliedMode = null;
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.createLauncher) {
    const res = createAppLauncher({ appName: opts.launcherName, port: opts.port });
    console.log(`[BDE] 已创建启动器: ${res.path}`);
    process.exit(0);
  }
  if (opts.removeLauncher) {
    const res = removeAppLauncher();
    console.log(`[BDE] 已移除启动器: ${res.removed.length ? res.removed.join(', ') : '无已安装项'}`);
    process.exit(0);
  }

  let currentConfig = loadConfig();
  saveConfig(currentConfig);

  const cdpBase = `http://127.0.0.1:${opts.port}`;
  const sessions = new Map();
  const mainInspector = new MainProcessInspector(opts.inspectPort, opts.verbose);

  const buildHostInfo = () => ({
    ...getLauncherStatus(opts.port),
    inspectPort: opts.inspectPort,
    mainInspectorConnected: mainInspector.connected,
  });

  const broadcastHostInfo = () => {
    const info = buildHostInfo();
    for (const sess of sessions.values()) {
      if (!sess.closed) sess.syncHostInfo(info);
    }
    return info;
  };

  const handlers = {
    onSaveConfig: (nextCfg, sourceTargetId) => {
      const prevMode = currentConfig.updater?.mode;
      currentConfig = deepMerge(DEFAULT_CONFIG, nextCfg);
      saveConfig(currentConfig);

      const nextMode = currentConfig.updater?.mode || 'no_check';
      if (nextMode !== prevMode) {
        mainInspector.ensureConnectedAndApply(nextMode).then(() => broadcastHostInfo());
      }

      const hostInfo = buildHostInfo();
      const updatedBundle = buildInjectBundle(currentConfig, hostInfo);
      if (opts.verbose) {
        console.log(`[BDE] 已保存配置并同步至 ${sessions.size} 个窗口`);
      }
      for (const [tid, sess] of sessions.entries()) {
        if (tid !== sourceTargetId && !sess.closed) {
          sess.syncConfig(currentConfig, hostInfo, updatedBundle);
        }
      }
    },
    onRpc: async (method, params) => {
      if (method === 'launcher:status') {
        await mainInspector.ensureConnectedAndApply(currentConfig.updater?.mode || 'no_check');
        return buildHostInfo();
      }
      if (method === 'launcher:create') {
        const res = createAppLauncher({
          appName: params.appName || '哔哩哔哩 (增强)',
          port: Number(params.port) || opts.port,
          installScope: params.installScope || 'user',
        });
        const status = broadcastHostInfo();
        return { ...res, status };
      }
      if (method === 'launcher:remove') {
        const res = removeAppLauncher(params.targetPath || '');
        const status = broadcastHostInfo();
        return { ...res, status };
      }
      throw new Error(`未知宿主指令: ${method}`);
    },
  };

  let cdpAlive = false;
  try {
    await fetchJson(`${cdpBase}/json/version`, 800);
    cdpAlive = true;
  } catch {}

  if (!cdpAlive && !opts.attachOnly) {
    const bin = detectBiliBinary(opts.appPath);
    if (!bin) {
      console.error('未找到哔哩哔哩客户端，请通过 --app 指定可执行路径。');
      process.exit(1);
    }

    if (isBiliRunningWithoutDebug(bin)) {
      if (opts.restart) {
        console.log('[BDE] 检测到哔哩哔哩正在无调试模式下运行，正在重启...');
        quitExistingBili(bin);
        await new Promise((r) => setTimeout(r, 1500));
      } else {
        console.error(
          '检测到哔哩哔哩客户端已在运行且未开启远程调试端口。\n' +
            '请先退出客户端，或使用 --restart 参数自动重启：node launcher.mjs --restart'
        );
        process.exit(1);
      }
    }

    console.log(`[BDE] 正在启动哔哩哔哩客户端 (CDP ${opts.port} / Inspect ${opts.inspectPort})...`);
    const child = spawn(
      bin,
      [`--remote-debugging-port=${opts.port}`, `--inspect=${opts.inspectPort}`],
      { detached: true, stdio: 'ignore', cwd: path.dirname(bin) }
    );
    child.unref();

    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 400));
      try {
        await fetchJson(`${cdpBase}/json/version`, 600);
        cdpAlive = true;
        break;
      } catch {}
    }
    if (!cdpAlive) {
      console.error(`等待远程调试端口 ${opts.port} 超时。`);
      process.exit(1);
    }
  } else if (cdpAlive) {
    console.log(`[BDE] 已连接远程调试端口 ${opts.port}`);
  } else {
    console.log(`[BDE] 等待调试端口 ${opts.port} 就绪...`);
  }

  console.log(`[BDE] 配置文件: ${CONFIG_PATH}`);

  let everConnected = cdpAlive;
  let consecutiveMisses = 0;

  async function pollTargets() {
    const wasInspectConnected = mainInspector.connected;
    await mainInspector.ensureConnectedAndApply(currentConfig.updater?.mode || 'no_check');
    if (!wasInspectConnected && mainInspector.connected) {
      console.log(`[BDE] 已接管主进程自动更新控制 (模式: ${currentConfig.updater?.mode || 'no_check'})`);
      broadcastHostInfo();
    }

    let targets;
    try {
      targets = await fetchJson(`${cdpBase}/json/list`, 1500);
      everConnected = true;
      consecutiveMisses = 0;
    } catch {
      if (everConnected) {
        consecutiveMisses += 1;
        if (consecutiveMisses >= 4) {
          console.log('[BDE] 哔哩哔哩客户端已退出，注入守护进程随之结束。');
          process.exit(0);
        }
      }
      return;
    }

    const aliveIds = new Set();
    for (const target of targets) {
      if (!shouldInjectTarget(target)) continue;
      aliveIds.add(target.id);
      if (sessions.has(target.id) && !sessions.get(target.id).closed) continue;

      const sess = new CDPSession(target, handlers, opts.verbose);
      sessions.set(target.id, sess);
      try {
        await sess.connect();
        const bundle = buildInjectBundle(currentConfig, buildHostInfo());
        await sess.inject(bundle);
        console.log(`[BDE] 已注入: ${target.title || target.url}`);
      } catch (err) {
        sessions.delete(target.id);
        if (opts.verbose) console.warn(`[BDE] 注入失败 (${target.url}):`, err.message);
      }
    }

    for (const [id, sess] of sessions.entries()) {
      if (!aliveIds.has(id) || sess.closed) {
        sess.close();
        sessions.delete(id);
      }
    }
  }

  await pollTargets();
  const timer = setInterval(pollTargets, opts.pollMs);

  const cleanup = () => {
    clearInterval(timer);
    mainInspector.close();
    for (const sess of sessions.values()) sess.close();
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

main().catch((err) => {
  console.error('[BDE] 启动异常:', err);
  process.exit(1);
});


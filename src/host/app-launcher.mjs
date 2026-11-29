import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const LAUNCHER_ENTRY = path.join(PROJECT_ROOT, 'launcher.mjs');
const MARKER_FILENAME = '.bde-launcher.json';
const DEFAULT_LAUNCHER_NAME = '哔哩哔哩 (增强)';

const WIN_BILI_EXE_NAMES = ['哔哩哔哩.exe', 'bilibili.exe', 'Bilibili.exe'];
let cachedWinBiliPath = null;

function encodePowerShellUTF16Base64(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function runHiddenPowerShell(script) {
  const encoded = encodePowerShellUTF16Base64(
    `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n${script}`
  );
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
    { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim();
}

function findWinBiliInDir(dir) {
  if (!dir) return '';
  for (const name of WIN_BILI_EXE_NAMES) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function detectWindowsBiliPath() {
  if (cachedWinBiliPath && fs.existsSync(cachedWinBiliPath)) return cachedWinBiliPath;

  const stateFile = path.join(os.homedir(), '.bili-desktop-enhancer', 'host-state.json');
  try {
    if (fs.existsSync(stateFile)) {
      const st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (st?.lastBiliPath && fs.existsSync(st.lastBiliPath)) {
        cachedWinBiliPath = st.lastBiliPath;
        return st.lastBiliPath;
      }
    }
  } catch {}

  const dirs = [
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'bilibili'),
    path.join(process.env.LOCALAPPDATA || '', 'bilibili'),
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'bilibili'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'bilibili'),
  ];
  for (const drive of ['C', 'D', 'E', 'F']) {
    dirs.push(
      `${drive}:\\Program Files\\bilibili`,
      `${drive}:\\Program Files (x86)\\bilibili`,
      `${drive}:\\ProgramFiles\\bilibili`,
      `${drive}:\\bilibili`
    );
  }
  for (const d of dirs) {
    const hit = findWinBiliInDir(d);
    if (hit) {
      cachedWinBiliPath = hit;
      return hit;
    }
  }

  try {
    const ps = `
$exeNames = @('哔哩哔哩.exe', 'bilibili.exe', 'Bilibili.exe')
function Find-InDir($d) {
  if (-not $d) { return $null }
  $d = $d.Trim().Trim('"')
  if (Test-Path -LiteralPath $d -PathType Leaf) { $d = Split-Path -Parent $d }
  if (-not (Test-Path -LiteralPath $d -PathType Container)) { return $null }
  foreach ($n in $exeNames) {
    $c = Join-Path $d $n
    if (Test-Path -LiteralPath $c -PathType Leaf) { return $c }
  }
  return $null
}
$regRoots = @(
  'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
)
foreach ($r in $regRoots) {
  Get-ItemProperty $r -ErrorAction SilentlyContinue | Where-Object {
    ($_.PSChildName -match 'bili|哔哩') -or ($_.DisplayName -match 'bili|哔哩') -or ($_.UninstallString -match 'bili|哔哩')
  } | ForEach-Object {
    foreach ($raw in @($_.InstallLocation, $_.DisplayIcon, $_.UninstallString, $_.QuietUninstallString)) {
      if (-not $raw) { continue }
      $s = ($raw -replace ',\\s*-?\\d+$', '').Trim()
      if ($s.StartsWith('"')) { $s = ($s -split '"')[1] }
      $hit = Find-InDir $s
      if ($hit) { Write-Output $hit; exit 0 }
    }
  }
}
Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^(哔哩哔哩|bilibili)$' } | ForEach-Object {
  if ($_.Path -and (Test-Path -LiteralPath $_.Path -PathType Leaf)) { Write-Output $_.Path; exit 0 }
}
`;
    const found = runHiddenPowerShell(ps).split(/\r?\n/).find((l) => l && fs.existsSync(l));
    if (found) {
      cachedWinBiliPath = found;
      return found;
    }
  } catch {}
  return '';
}

export function detectOriginalBiliPath(customPath = '') {
  if (customPath && fs.existsSync(customPath)) {
    if (process.platform === 'win32' && fs.statSync(customPath).isDirectory()) {
      const hit = findWinBiliInDir(customPath);
      if (hit) return hit;
    }
    return customPath;
  }

  if (process.platform === 'darwin') {
    const apps = [
      '/Applications/哔哩哔哩.app',
      '/Applications/Bilibili.app',
      path.join(os.homedir(), 'Applications/哔哩哔哩.app'),
    ];
    return apps.find((p) => fs.existsSync(p)) || '';
  }

  if (process.platform === 'win32') {
    return detectWindowsBiliPath();
  }

  return ['/usr/bin/bilibili', '/opt/bilibili/bilibili'].find((p) => fs.existsSync(p)) || '';
}

export function detectBiliBinary(customPath = '') {
  if (customPath && fs.existsSync(customPath)) {
    if (process.platform === 'darwin' && customPath.endsWith('.app')) {
      return resolveMacAppExecutable(customPath);
    }
    return customPath;
  }
  const orig = detectOriginalBiliPath();
  if (!orig) return '';
  if (process.platform === 'darwin' && orig.endsWith('.app')) {
    return resolveMacAppExecutable(orig);
  }
  return orig;
}

function resolveMacAppExecutable(appBundlePath) {
  const macosDir = path.join(appBundlePath, 'Contents', 'MacOS');
  try {
    const exeName = execFileSync(
      'defaults',
      ['read', path.join(appBundlePath, 'Contents', 'Info'), 'CFBundleExecutable'],
      { encoding: 'utf8' }
    ).trim();
    const candidate = path.join(macosDir, exeName);
    if (fs.existsSync(candidate)) return candidate;
  } catch {}
  for (const name of ['哔哩哔哩', 'Bilibili']) {
    const p = path.join(macosDir, name);
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function sanitizeAppName(rawName) {
  const cleaned = String(rawName || DEFAULT_LAUNCHER_NAME)
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\.app$/i, '')
    .trim();
  return cleaned || DEFAULT_LAUNCHER_NAME;
}

function resolveMacInstallDir(installScope = 'user') {
  const userDir = path.join(os.homedir(), 'Applications');
  const sysDir = '/Applications';
  if (installScope === 'system') {
    try {
      fs.accessSync(sysDir, fs.constants.W_OK);
      return sysDir;
    } catch {}
  }
  fs.mkdirSync(userDir, { recursive: true });
  return userDir;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shellQuote(str) {
  return `'${String(str).replace(/'/g, "'\\''")}'`;
}

function findExistingManagedLaunchers() {
  const found = [];
  if (process.platform === 'darwin') {
    const dirs = [path.join(os.homedir(), 'Applications'), '/Applications'];
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      let entries = [];
      try {
        entries = fs.readdirSync(dir);
      } catch {
        continue;
      }
      for (const name of entries) {
        if (!name.endsWith('.app')) continue;
        const appPath = path.join(dir, name);
        const markerPath = path.join(appPath, 'Contents', 'Resources', MARKER_FILENAME);
        if (fs.existsSync(markerPath)) {
          try {
            const meta = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
            found.push({ path: appPath, ...meta });
          } catch {
            found.push({ path: appPath, appName: name.replace(/\.app$/, '') });
          }
        }
      }
    }
  } else if (process.platform === 'win32') {
    const stateFile = path.join(os.homedir(), '.bili-desktop-enhancer', MARKER_FILENAME);
    if (fs.existsSync(stateFile)) {
      try {
        const meta = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        if (meta.path && fs.existsSync(meta.path)) found.push(meta);
      } catch {}
    }
  }
  return found;
}

export function getLauncherStatus(port = 9222) {
  const existing = findExistingManagedLaunchers();
  return {
    platform: process.platform,
    supported: process.platform === 'darwin' || process.platform === 'win32',
    originalAppPath: detectOriginalBiliPath(),
    nodePath: process.execPath,
    projectRoot: PROJECT_ROOT,
    port,
    installed: existing.length > 0,
    launchers: existing,
    defaultName: DEFAULT_LAUNCHER_NAME,
  };
}

function createMacWrapperLauncher({
  appName = DEFAULT_LAUNCHER_NAME,
  port = 9222,
  installScope = 'user',
  sourceApp = '',
} = {}) {
  const origApp = sourceApp && fs.existsSync(sourceApp) ? sourceApp : detectOriginalBiliPath();
  if (!origApp || !origApp.endsWith('.app')) {
    throw new Error('未找到原版哔哩哔哩.app，请确认已安装至 /Applications');
  }

  const safeName = sanitizeAppName(appName);
  const targetDir = resolveMacInstallDir(installScope);
  const targetApp = path.join(targetDir, `${safeName}.app`);

  if (path.resolve(targetApp) === path.resolve(origApp)) {
    throw new Error('启动器名称不能与原版应用路径冲突');
  }

  if (fs.existsSync(targetApp)) {
    const marker = path.join(targetApp, 'Contents', 'Resources', MARKER_FILENAME);
    if (!fs.existsSync(marker)) {
      throw new Error(`目标路径已存在非插件应用: ${targetApp}`);
    }
    fs.rmSync(targetApp, { recursive: true, force: true });
  }

  const contentsDir = path.join(targetApp, 'Contents');
  const macosDir = path.join(contentsDir, 'MacOS');
  const resDir = path.join(contentsDir, 'Resources');
  fs.mkdirSync(macosDir, { recursive: true });
  fs.mkdirSync(resDir, { recursive: true });

  try {
    const origIcon = path.join(origApp, 'Contents', 'Resources', 'icon.icns');
    const hasIcon = fs.existsSync(origIcon);
    if (hasIcon) {
      fs.copyFileSync(origIcon, path.join(resDir, 'launcher.icns'));
    }

    const slug = Buffer.from(safeName).toString('hex').slice(0, 12);
    const bundleId = `com.bili.desktop.enhancer.launcher.${slug}`;
    const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>launcher</string>
  <key>CFBundleIdentifier</key>
  <string>${escapeXml(bundleId)}</string>
  <key>CFBundleName</key>
  <string>${escapeXml(safeName)}</string>
  <key>CFBundleDisplayName</key>
  <string>${escapeXml(safeName)}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.1.0</string>
  <key>LSUIElement</key>
  <true/>
${hasIcon ? '  <key>CFBundleIconFile</key>\n  <string>launcher.icns</string>\n' : ''}  <key>com.bili.desktop.enhancer.managedWrapper</key>
  <true/>
  <key>com.bili.desktop.enhancer.targetBundle</key>
  <string>${escapeXml(origApp)}</string>
</dict>
</plist>
`;
    fs.writeFileSync(path.join(contentsDir, 'Info.plist'), infoPlist, 'utf8');

    const nodeBin = process.execPath;
    const stateDir = path.join(os.homedir(), '.bili-desktop-enhancer');
    const logFile = path.join(stateDir, 'daemon.log');
    const launcherScript = `#!/bin/sh
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
PORT=${Number(port)}
INSPECT_PORT=${Number(port) + 7}
NODE_BIN=${shellQuote(nodeBin)}
LAUNCHER_JS=${shellQuote(LAUNCHER_ENTRY)}
TARGET_APP=${shellQuote(origApp)}
LOG_DIR=${shellQuote(stateDir)}
LOG_FILE=${shellQuote(logFile)}

mkdir -p "$LOG_DIR"

# 若原版客户端已在无调试端口模式下运行，先优雅关闭以便重新启用 remote-debugging-port 与主进程 inspect
if ! /usr/bin/curl -sf --max-time 1 "http://127.0.0.1:$PORT/json/version" >/dev/null 2>&1; then
  if /usr/bin/pgrep -f "哔哩哔哩.app/Contents/MacOS/哔哩哔哩" >/dev/null 2>&1; then
    /usr/bin/osascript -e 'quit app "哔哩哔哩"' >/dev/null 2>&1 || true
    /bin/sleep 1
  fi
fi

# 后台静默拉起注入守护（避免重复实例）
if [ -x "$NODE_BIN" ] && [ -f "$LAUNCHER_JS" ]; then
  if ! /usr/bin/pgrep -f "$LAUNCHER_JS" >/dev/null 2>&1; then
    /usr/bin/nohup "$NODE_BIN" "$LAUNCHER_JS" --attach-only --port "$PORT" --inspect-port "$INSPECT_PORT" > "$LOG_FILE" 2>&1 </dev/null &
  fi
fi

exec /usr/bin/open -a "$TARGET_APP" --args --remote-debugging-port="$PORT" --inspect="$INSPECT_PORT" "$@"
`;
    fs.writeFileSync(path.join(macosDir, 'launcher'), launcherScript, { mode: 0o755 });

    const meta = {
      managedBy: 'bili-desktop-enhancer',
      mode: 'wrapper',
      appName: safeName,
      port: Number(port),
      sourceApp: origApp,
      bundleId,
      createdAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(resDir, MARKER_FILENAME), JSON.stringify(meta, null, 2), 'utf8');

    try {
      execFileSync('xattr', ['-cr', targetApp], { stdio: 'pipe' });
    } catch {}
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', targetApp], { stdio: 'pipe' });
    try {
      execFileSync(
        '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister',
        ['-f', targetApp],
        { stdio: 'pipe' }
      );
    } catch {}

    return { ok: true, path: targetApp, meta };
  } catch (err) {
    try {
      fs.rmSync(targetApp, { recursive: true, force: true });
    } catch {}
    throw err;
  }
}

function createWindowsShortcutLauncher({ appName = DEFAULT_LAUNCHER_NAME, port = 9222 } = {}) {
  const safeName = sanitizeAppName(appName);
  const origExe = detectOriginalBiliPath();
  if (!origExe) {
    throw new Error('未找到哔哩哔哩客户端可执行文件（哔哩哔哩.exe / bilibili.exe）');
  }

  const configDir = path.join(os.homedir(), '.bili-desktop-enhancer');
  fs.mkdirSync(configDir, { recursive: true });

  const vbsPath = path.join(configDir, 'launch-silent.vbs');
  const vbsContent = `Set WshShell = CreateObject("WScript.Shell")\r\nWshShell.Run """${process.execPath}"" ""${LAUNCHER_ENTRY}"" --restart --port ${Number(port)}", 0, False\r\n`;
  fs.writeFileSync(vbsPath, vbsContent, 'utf8');

  let desktopDir = path.join(os.homedir(), 'Desktop');
  try {
    const detected = runHiddenPowerShell("[Environment]::GetFolderPath('Desktop')");
    if (detected && fs.existsSync(detected)) desktopDir = detected;
  } catch {}

  const lnkPath = path.join(desktopDir, `${safeName}.lnk`);
  const psScript = `
$ws = New-Object -ComObject WScript.Shell
$s = $ws.CreateShortcut('${lnkPath.replace(/'/g, "''")}')
$s.TargetPath = 'wscript.exe'
$s.Arguments = '"${vbsPath.replace(/"/g, '""')}"'
$s.WorkingDirectory = '${PROJECT_ROOT.replace(/'/g, "''")}'
$s.IconLocation = '${origExe.replace(/'/g, "''")},0'
$s.Description = '哔哩哔哩客户端增强启动器 (CDP ${Number(port)})'
$s.Save()
`;
  runHiddenPowerShell(psScript);

  const meta = {
    managedBy: 'bili-desktop-enhancer',
    mode: 'shortcut',
    appName: safeName,
    port: Number(port),
    path: lnkPath,
    vbsPath,
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(configDir, MARKER_FILENAME), JSON.stringify(meta, null, 2), 'utf8');
  return { ok: true, path: lnkPath, meta };
}

export function createAppLauncher(options = {}) {
  if (process.platform === 'darwin') return createMacWrapperLauncher(options);
  if (process.platform === 'win32') return createWindowsShortcutLauncher(options);
  throw new Error(`当前平台 (${process.platform}) 暂不支持图形启动器创建`);
}

export function removeAppLauncher(targetPath = '') {
  const installed = findExistingManagedLaunchers();
  if (!installed.length) {
    return { ok: true, removed: [] };
  }
  const toRemove = targetPath
    ? installed.filter((item) => path.resolve(item.path) === path.resolve(targetPath))
    : installed;

  if (!toRemove.length) {
    throw new Error('未找到可移除的受管启动器');
  }

  const removed = [];
  for (const item of toRemove) {
    if (process.platform === 'darwin') {
      const marker = path.join(item.path, 'Contents', 'Resources', MARKER_FILENAME);
      if (!fs.existsSync(marker)) continue;
      fs.rmSync(item.path, { recursive: true, force: true });
      removed.push(item.path);
    } else if (process.platform === 'win32') {
      if (fs.existsSync(item.path)) fs.rmSync(item.path, { force: true });
      if (item.vbsPath && fs.existsSync(item.vbsPath)) fs.rmSync(item.vbsPath, { force: true });
      const stateFile = path.join(os.homedir(), '.bili-desktop-enhancer', MARKER_FILENAME);
      if (fs.existsSync(stateFile)) fs.rmSync(stateFile, { force: true });
      removed.push(item.path);
    }
  }
  return { ok: true, removed };
}


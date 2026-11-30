package host

import (
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

const (
	markerFilename      = ".bde-launcher.json"
	hostStateFilename   = "host-state.json"
	defaultLauncherName = "哔哩哔哩 (增强)"
)

type hostState struct {
	LastBiliPath string `json:"lastBiliPath,omitempty"`
	UpdatedAt    string `json:"updatedAt,omitempty"`
}

func hostStatePath() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".bili-desktop-enhancer", hostStateFilename)
}

func LoadSavedBiliPath() string {
	raw, err := os.ReadFile(hostStatePath())
	if err != nil {
		return ""
	}
	var st hostState
	if json.Unmarshal(raw, &st) != nil {
		return ""
	}
	p := strings.TrimSpace(st.LastBiliPath)
	if p == "" || !fileExists(p) {
		return ""
	}
	return p
}

func SaveDetectedBiliPath(p string) {
	p = strings.TrimSpace(p)
	if p == "" || !fileExists(p) {
		return
	}
	statePath := hostStatePath()
	_ = os.MkdirAll(filepath.Dir(statePath), 0o755)
	st := hostState{
		LastBiliPath: p,
		UpdatedAt:    time.Now().UTC().Format(time.RFC3339),
	}
	if b, err := json.MarshalIndent(st, "", "  "); err == nil {
		_ = os.WriteFile(statePath, b, 0o644)
	}
}

type LauncherMeta struct {
	ManagedBy string `json:"managedBy"`
	Mode      string `json:"mode"`
	AppName   string `json:"appName"`
	Port      int    `json:"port"`
	Path      string `json:"path"`
	SourceApp string `json:"sourceApp,omitempty"`
	BundleID  string `json:"bundleId,omitempty"`
	CreatedAt string `json:"createdAt"`
}

func nodePlatformName() string {
	if runtime.GOOS == "windows" {
		return "win32"
	}
	return runtime.GOOS
}

func fileExists(p string) bool {
	if p == "" {
		return false
	}
	_, err := os.Stat(p)
	return err == nil
}

func DetectOriginalBiliPath(customPath string) string {
	if customPath != "" {
		if info, err := os.Stat(customPath); err == nil {
			if runtime.GOOS == "windows" && info.IsDir() {
				for _, name := range []string{"哔哩哔哩.exe", "bilibili.exe", "Bilibili.exe"} {
					cand := filepath.Join(customPath, name)
					if fileExists(cand) {
						return cand
					}
				}
			} else {
				return customPath
			}
		}
	}
	home, _ := os.UserHomeDir()
	switch runtime.GOOS {
	case "darwin":
		for _, p := range []string{
			"/Applications/哔哩哔哩.app",
			"/Applications/Bilibili.app",
			filepath.Join(home, "Applications", "哔哩哔哩.app"),
		} {
			if fileExists(p) {
				return p
			}
		}
	case "windows":
		if saved := LoadSavedBiliPath(); saved != "" {
			if info, err := os.Stat(saved); err == nil && !info.IsDir() {
				return saved
			}
		}
		if hit := detectWindowsBiliPath(); hit != "" {
			SaveDetectedBiliPath(hit)
			return hit
		}
		return ""
	default:
		for _, p := range []string{"/usr/bin/bilibili", "/opt/bilibili/bilibili"} {
			if fileExists(p) {
				return p
			}
		}
	}
	return ""
}

func DetectBiliBinary(customPath string) string {
	if customPath != "" {
		if orig := DetectOriginalBiliPath(customPath); orig != "" {
			if runtime.GOOS == "darwin" && strings.HasSuffix(orig, ".app") {
				return resolveMacExecutable(orig)
			}
			return orig
		}
	}
	orig := DetectOriginalBiliPath("")
	if orig == "" {
		return ""
	}
	if runtime.GOOS == "darwin" && strings.HasSuffix(orig, ".app") {
		return resolveMacExecutable(orig)
	}
	return orig
}

func resolveMacExecutable(appPath string) string {
	macosDir := filepath.Join(appPath, "Contents", "MacOS")
	if out, err := exec.Command("defaults", "read", filepath.Join(appPath, "Contents", "Info"), "CFBundleExecutable").Output(); err == nil {
		cand := filepath.Join(macosDir, strings.TrimSpace(string(out)))
		if fileExists(cand) {
			return cand
		}
	}
	for _, name := range []string{"哔哩哔哩", "Bilibili"} {
		cand := filepath.Join(macosDir, name)
		if fileExists(cand) {
			return cand
		}
	}
	return ""
}

func IsBiliRunning(extraExeNames ...string) bool {
	switch runtime.GOOS {
	case "darwin":
		out, _ := exec.Command("pgrep", "-f", "哔哩哔哩.app/Contents/MacOS/哔哩哔哩").Output()
		return len(strings.TrimSpace(string(out))) > 0
	case "windows":
		return isWindowsBiliRunning(extraExeNames...)
	}
	return false
}

func QuitExistingBili(extraExeNames ...string) error {
	switch runtime.GOOS {
	case "darwin":
		_ = exec.Command("osascript", "-e", `quit app "哔哩哔哩"`).Run()
		time.Sleep(800 * time.Millisecond)
		if IsBiliRunning() {
			_ = exec.Command("pkill", "-f", "哔哩哔哩.app/Contents/MacOS/哔哩哔哩").Run()
		}
		time.Sleep(400 * time.Millisecond)
		return nil
	case "windows":
		return quitWindowsBili(extraExeNames...)
	}
	return nil
}

func sanitizeName(raw string) string {
	re := regexp.MustCompile(`[\\/:*?"<>|]`)
	s := strings.TrimSpace(re.ReplaceAllString(raw, ""))
	s = strings.TrimSuffix(s, ".app")
	s = strings.TrimSuffix(s, ".APP")
	if s == "" {
		return defaultLauncherName
	}
	return s
}

func escapeXML(s string) string {
	r := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;")
	return r.Replace(s)
}

func shellQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}

func copyFile(src, dst string, mode os.FileMode) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	tmp := dst + ".tmp"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dst)
}

func installStableSelfBinary() (string, error) {
	selfPath, err := os.Executable()
	if err != nil {
		return "", err
	}
	if resolved, err := filepath.EvalSymlinks(selfPath); err == nil {
		selfPath = resolved
	}
	if runtime.GOOS == "windows" {
		// On Windows, point shortcuts directly to the current binary unless launched from Temp,
		// avoiding unnecessary self-copy into hidden dot-directories.
		tmpDir := strings.ToLower(filepath.Clean(os.TempDir()))
		cleanSelf := strings.ToLower(filepath.Clean(selfPath))
		if tmpDir == "" || !strings.HasPrefix(cleanSelf, tmpDir) {
			return selfPath, nil
		}
		localAppData := os.Getenv("LOCALAPPDATA")
		if localAppData == "" {
			return selfPath, nil
		}
		dst := filepath.Join(localAppData, "BiliDesktopEnhancer", "Bili-Enhancer-windows-amd64.exe")
		if strings.EqualFold(filepath.Clean(selfPath), filepath.Clean(dst)) {
			return dst, nil
		}
		if err := copyFile(selfPath, dst, 0o755); err != nil {
			return selfPath, nil
		}
		return dst, nil
	}
	home, _ := os.UserHomeDir()
	dst := filepath.Join(home, ".bili-desktop-enhancer", "bin", "bili-enhancer")
	if filepath.Clean(selfPath) == filepath.Clean(dst) {
		return dst, nil
	}
	if err := copyFile(selfPath, dst, 0o755); err != nil {
		return selfPath, nil
	}
	return dst, nil
}

func FindExistingLaunchers() []LauncherMeta {
	var found []LauncherMeta
	home, _ := os.UserHomeDir()
	switch runtime.GOOS {
	case "darwin":
		for _, dir := range []string{filepath.Join(home, "Applications"), "/Applications"} {
			entries, err := os.ReadDir(dir)
			if err != nil {
				continue
			}
			for _, e := range entries {
				if !strings.HasSuffix(e.Name(), ".app") {
					continue
				}
				appPath := filepath.Join(dir, e.Name())
				markerPath := filepath.Join(appPath, "Contents", "Resources", markerFilename)
				raw, err := os.ReadFile(markerPath)
				if err != nil {
					continue
				}
				var meta LauncherMeta
				if json.Unmarshal(raw, &meta) != nil {
					meta.AppName = strings.TrimSuffix(e.Name(), ".app")
				}
				meta.Path = appPath
				found = append(found, meta)
			}
		}
	case "windows":
		stateFile := filepath.Join(home, ".bili-desktop-enhancer", markerFilename)
		if raw, err := os.ReadFile(stateFile); err == nil {
			var meta LauncherMeta
			if json.Unmarshal(raw, &meta) == nil && fileExists(meta.Path) {
				found = append(found, meta)
			}
		}
	}
	return found
}

func GetLauncherStatus(port, inspectPort int, mainConnected bool) map[string]any {
	existing := FindExistingLaunchers()
	return map[string]any{
		"platform":               nodePlatformName(),
		"supported":              runtime.GOOS == "darwin" || runtime.GOOS == "windows",
		"originalAppPath":        DetectOriginalBiliPath(""),
		"port":                   port,
		"inspectPort":            inspectPort,
		"mainInspectorConnected": mainConnected,
		"installed":              len(existing) > 0,
		"launchers":              existing,
		"defaultName":            defaultLauncherName,
	}
}

func CreateAppLauncher(appName string, port int, installScope string) (map[string]any, error) {
	switch runtime.GOOS {
	case "darwin":
		return createMacWrapper(appName, port, installScope)
	case "windows":
		return createWindowsShortcut(appName, port)
	default:
		return nil, fmt.Errorf("当前平台 (%s) 不支持图形启动器", runtime.GOOS)
	}
}

func createMacWrapper(appName string, port int, installScope string) (map[string]any, error) {
	origApp := DetectOriginalBiliPath("")
	if origApp == "" || !strings.HasSuffix(origApp, ".app") {
		return nil, errors.New("未找到原版哔哩哔哩.app")
	}

	safeName := sanitizeName(appName)
	home, _ := os.UserHomeDir()
	targetDir := filepath.Join(home, "Applications")
	if installScope == "system" {
		if f, err := os.CreateTemp("/Applications", ".bde-perm-*"); err == nil {
			f.Close()
			_ = os.Remove(f.Name())
			targetDir = "/Applications"
		}
	}
	_ = os.MkdirAll(targetDir, 0o755)
	targetApp := filepath.Join(targetDir, safeName+".app")

	if filepath.Clean(targetApp) == filepath.Clean(origApp) {
		return nil, errors.New("启动器名称不能与原版冲突")
	}
	if fileExists(targetApp) {
		if !fileExists(filepath.Join(targetApp, "Contents", "Resources", markerFilename)) {
			return nil, fmt.Errorf("目标路径已存在非插件应用: %s", targetApp)
		}
		_ = os.RemoveAll(targetApp)
	}

	selfBin, err := installStableSelfBinary()
	if err != nil {
		return nil, err
	}

	contentsDir := filepath.Join(targetApp, "Contents")
	macosDir := filepath.Join(contentsDir, "MacOS")
	resDir := filepath.Join(contentsDir, "Resources")
	if err := os.MkdirAll(macosDir, 0o755); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(resDir, 0o755); err != nil {
		return nil, err
	}

	hasIcon := false
	origIcon := filepath.Join(origApp, "Contents", "Resources", "icon.icns")
	if fileExists(origIcon) {
		if copyFile(origIcon, filepath.Join(resDir, "launcher.icns"), 0o644) == nil {
			hasIcon = true
		}
	}

	slug := hex.EncodeToString([]byte(safeName))
	if len(slug) > 12 {
		slug = slug[:12]
	}
	bundleID := "com.bili.desktop.enhancer.launcher." + slug
	iconBlock := ""
	if hasIcon {
		iconBlock = "  <key>CFBundleIconFile</key>\n  <string>launcher.icns</string>\n"
	}
	plist := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>launcher</string>
  <key>CFBundleIdentifier</key>
  <string>%s</string>
  <key>CFBundleName</key>
  <string>%s</string>
  <key>CFBundleDisplayName</key>
  <string>%s</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.2.0</string>
  <key>LSUIElement</key>
  <true/>
%s  <key>com.bili.desktop.enhancer.managedWrapper</key>
  <true/>
  <key>com.bili.desktop.enhancer.targetBundle</key>
  <string>%s</string>
</dict>
</plist>
`, escapeXML(bundleID), escapeXML(safeName), escapeXML(safeName), iconBlock, escapeXML(origApp))

	if err := os.WriteFile(filepath.Join(contentsDir, "Info.plist"), []byte(plist), 0o644); err != nil {
		_ = os.RemoveAll(targetApp)
		return nil, err
	}

	stateDir := filepath.Join(home, ".bili-desktop-enhancer")
	logFile := filepath.Join(stateDir, "daemon.log")
	inspectPort := port + 7
	script := fmt.Sprintf(`#!/bin/sh
PORT=%d
INSPECT_PORT=%d
DAEMON_BIN=%s
TARGET_APP=%s
LOG_DIR=%s
LOG_FILE=%s

mkdir -p "$LOG_DIR"

if ! /usr/bin/curl -sf --max-time 1 "http://127.0.0.1:$PORT/json/version" >/dev/null 2>&1; then
  if /usr/bin/pgrep -f "哔哩哔哩.app/Contents/MacOS/哔哩哔哩" >/dev/null 2>&1; then
    /usr/bin/osascript -e 'quit app "哔哩哔哩"' >/dev/null 2>&1 || true
    /bin/sleep 1
  fi
fi

if [ -x "$DAEMON_BIN" ]; then
  if ! /usr/bin/pgrep -f "$DAEMON_BIN" >/dev/null 2>&1; then
    /usr/bin/nohup "$DAEMON_BIN" -attach-only -port "$PORT" -inspect-port "$INSPECT_PORT" > "$LOG_FILE" 2>&1 </dev/null &
  fi
fi

exec /usr/bin/open -a "$TARGET_APP" --args --remote-debugging-port="$PORT" --inspect="$INSPECT_PORT" "$@"
`, port, inspectPort, shellQuote(selfBin), shellQuote(origApp), shellQuote(stateDir), shellQuote(logFile))

	if err := os.WriteFile(filepath.Join(macosDir, "launcher"), []byte(script), 0o755); err != nil {
		_ = os.RemoveAll(targetApp)
		return nil, err
	}

	meta := LauncherMeta{
		ManagedBy: "bili-desktop-enhancer",
		Mode:      "wrapper",
		AppName:   safeName,
		Port:      port,
		Path:      targetApp,
		SourceApp: origApp,
		BundleID:  bundleID,
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
	}
	metaBytes, _ := json.MarshalIndent(meta, "", "  ")
	if err := os.WriteFile(filepath.Join(resDir, markerFilename), metaBytes, 0o644); err != nil {
		_ = os.RemoveAll(targetApp)
		return nil, err
	}

	_ = exec.Command("xattr", "-cr", targetApp).Run()
	if out, err := exec.Command("codesign", "--force", "--deep", "--sign", "-", targetApp).CombinedOutput(); err != nil {
		_ = os.RemoveAll(targetApp)
		return nil, fmt.Errorf("签名失败: %s", strings.TrimSpace(string(out)))
	}
	_ = exec.Command("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", "-f", targetApp).Run()

	return map[string]any{"ok": true, "path": targetApp, "meta": meta}, nil
}

func createWindowsShortcut(appName string, port int) (map[string]any, error) {
	origExe := DetectOriginalBiliPath("")
	if origExe == "" {
		return nil, errors.New("未找到哔哩哔哩客户端可执行文件（哔哩哔哩.exe / bilibili.exe）")
	}
	selfBin, err := installStableSelfBinary()
	if err != nil {
		return nil, err
	}
	safeName := sanitizeName(appName)
	home, _ := os.UserHomeDir()
	lnkPath := filepath.Join(windowsDesktopDir(), safeName+".lnk")

	args := fmt.Sprintf("-restart -port %d -inspect-port %d", port, port+7)
	desc := fmt.Sprintf("Bili Desktop Enhancer (CDP %d)", port)
	if err := createWindowsShortcutFile(lnkPath, selfBin, args, filepath.Dir(selfBin), origExe, desc); err != nil {
		return nil, fmt.Errorf("创建快捷方式失败: %v", err)
	}

	meta := LauncherMeta{
		ManagedBy: "bili-desktop-enhancer",
		Mode:      "shortcut",
		AppName:   safeName,
		Port:      port,
		Path:      lnkPath,
		SourceApp: origExe,
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
	}
	stateDir := filepath.Join(home, ".bili-desktop-enhancer")
	_ = os.MkdirAll(stateDir, 0o755)
	metaBytes, _ := json.MarshalIndent(meta, "", "  ")
	_ = os.WriteFile(filepath.Join(stateDir, markerFilename), metaBytes, 0o644)

	return map[string]any{"ok": true, "path": lnkPath, "meta": meta}, nil
}

func RemoveAppLauncher(targetPath string) (map[string]any, error) {
	installed := FindExistingLaunchers()
	if len(installed) == 0 {
		return map[string]any{"ok": true, "removed": []string{}}, nil
	}
	var removed []string
	home, _ := os.UserHomeDir()
	for _, item := range installed {
		if targetPath != "" && filepath.Clean(item.Path) != filepath.Clean(targetPath) {
			continue
		}
		if runtime.GOOS == "darwin" {
			if !fileExists(filepath.Join(item.Path, "Contents", "Resources", markerFilename)) {
				continue
			}
			_ = os.RemoveAll(item.Path)
			removed = append(removed, item.Path)
		} else if runtime.GOOS == "windows" {
			_ = os.Remove(item.Path)
			_ = os.Remove(filepath.Join(home, ".bili-desktop-enhancer", markerFilename))
			removed = append(removed, item.Path)
		}
	}
	return map[string]any{"ok": true, "removed": removed}, nil
}

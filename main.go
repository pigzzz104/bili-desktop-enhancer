package main

import (
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/pigzzz104/bili-desktop-enhancer/internal/host"
)

var (
	logMu   sync.Mutex
	logFile *os.File
)

func initLogger() {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return
	}
	dir := filepath.Join(home, ".bili-desktop-enhancer")
	_ = os.MkdirAll(dir, 0o755)
	p := filepath.Join(dir, "daemon.log")
	if info, err := os.Stat(p); err == nil && info.Size() > 2*1024*1024 {
		_ = os.Truncate(p, 0)
	}
	f, err := os.OpenFile(p, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err == nil {
		if outStat, err1 := os.Stdout.Stat(); err1 == nil {
			if fStat, err2 := f.Stat(); err2 == nil && os.SameFile(outStat, fStat) {
				_ = f.Close()
				return
			}
		}
		logFile = f
	}
}

func closeLogger() {
	logMu.Lock()
	defer logMu.Unlock()
	if logFile != nil {
		_ = logFile.Close()
		logFile = nil
	}
}

func logf(format string, args ...any) {
	msg := fmt.Sprintf(format, args...)
	line := fmt.Sprintf("%s %s\n", time.Now().Format("2006-01-02 15:04:05"), msg)
	logMu.Lock()
	if logFile != nil {
		_, _ = logFile.WriteString(line)
	}
	logMu.Unlock()
	if host.HasConsole() {
		fmt.Println(msg)
	}
}

func fatalf(format string, args ...any) {
	msg := fmt.Sprintf(format, args...)
	line := fmt.Sprintf("%s [ERROR] %s\n", time.Now().Format("2006-01-02 15:04:05"), msg)
	logMu.Lock()
	if logFile != nil {
		_, _ = logFile.WriteString(line)
	}
	logMu.Unlock()
	if host.HasConsole() {
		fmt.Fprintln(os.Stderr, msg)
	} else {
		logPath := filepath.Join(filepath.Dir(host.ConfigPath()), "daemon.log")
		host.ShowErrorDialog("Bili Desktop Enhancer 启动失败", msg+"\n\n日志位置: "+logPath)
	}
	closeLogger()
	os.Exit(1)
}

//go:embed src/shared/default-config.json src/inject/core.js src/inject/ui/icons.js src/inject/modules/updateControl.js src/inject/modules/speed.js src/inject/modules/homeFilter.js src/inject/modules/elementCustom.js src/inject/ui/panel.js
var embeddedFS embed.FS

var injectOrder = []string{
	"src/inject/core.js",
	"src/inject/ui/icons.js",
	"src/inject/modules/updateControl.js",
	"src/inject/modules/speed.js",
	"src/inject/modules/homeFilter.js",
	"src/inject/modules/elementCustom.js",
	"src/inject/ui/panel.js",
}

func loadDefaultConfig() map[string]any {
	raw, err := embeddedFS.ReadFile("src/shared/default-config.json")
	if err != nil {
		panic(err)
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		panic(err)
	}
	return m
}

func buildInjectBundle(defaultCfg, currentCfg, hostInfo map[string]any) string {
	defJSON, _ := json.Marshal(defaultCfg)
	curJSON, _ := json.Marshal(currentCfg)
	infoJSON, _ := json.Marshal(hostInfo)

	var sb strings.Builder
	sb.WriteString("(function __BiliDesktopEnhancerBootstrap__() {\n")
	sb.WriteString("  if (window.__BDE_BOOTSTRAPPED__ && window.__BDE_DOC__ === document) {\n")
	sb.WriteString(fmt.Sprintf("    if (typeof window.__BDE_RECEIVE_HOST_CONFIG__ === 'function') window.__BDE_RECEIVE_HOST_CONFIG__(%s);\n", curJSON))
	sb.WriteString(fmt.Sprintf("    if (typeof window.__BDE_RECEIVE_HOST_INFO__ === 'function') window.__BDE_RECEIVE_HOST_INFO__(%s);\n", infoJSON))
	sb.WriteString("    return;\n  }\n")
	sb.WriteString("  window.__BDE_BOOTSTRAPPED__ = true;\n")
	sb.WriteString("  window.__BDE_DOC__ = document;\n")
	sb.WriteString(fmt.Sprintf("  window.__BDE_DEFAULT_CONFIG__ = %s;\n", defJSON))
	sb.WriteString(fmt.Sprintf("  window.__BDE_INITIAL_CONFIG__ = %s;\n", curJSON))
	sb.WriteString(fmt.Sprintf("  window.__BDE_HOST_INFO__ = %s;\n", infoJSON))

	for _, rel := range injectOrder {
		code, err := embeddedFS.ReadFile(rel)
		if err != nil {
			panic(err)
		}
		sb.Write(code)
		sb.WriteString("\n\n")
	}
	sb.WriteString("})();\n")
	return sb.String()
}

func main() {
	port := flag.Int("port", 9222, "远程调试端口")
	inspectPortFlag := flag.Int("inspect-port", 0, "主进程 Inspect 端口（默认 port + 7）")
	appPath := flag.String("app", "", "哔哩哔哩可执行文件路径")
	attachOnly := flag.Bool("attach-only", false, "仅附加到已开启调试端口的客户端")
	restart := flag.Bool("restart", true, "若客户端已在无调试模式运行则自动重启")
	createLauncher := flag.String("create-launcher", "", "创建独立外挂启动器名称")
	removeLauncher := flag.Bool("remove-launcher", false, "移除独立外挂启动器")
	verbose := flag.Bool("verbose", false, "输出详细日志")
	flag.Parse()

	initLogger()
	defer closeLogger()

	inspectPort := *inspectPortFlag
	if inspectPort <= 0 {
		inspectPort = *port + 7
	}

	if *createLauncher != "" {
		res, err := host.CreateAppLauncher(*createLauncher, *port, "user")
		if err != nil {
			fatalf("[BDE] 创建启动器失败: %v", err)
		}
		logf("[BDE] 已创建启动器: %v", res["path"])
		return
	}
	if *removeLauncher {
		res, err := host.RemoveAppLauncher("")
		if err != nil {
			fatalf("[BDE] 移除启动器失败: %v", err)
		}
		logf("[BDE] 已移除启动器: %v", res["removed"])
		return
	}

	releaseLock, alreadyRunning := host.AcquireSingleInstance(*port)
	defer releaseLock()

	cdpBase := fmt.Sprintf("http://127.0.0.1:%d", *port)
	var verCheck map[string]any
	cdpAlive := host.FetchJSON(cdpBase+"/json/version", 800*time.Millisecond, &verCheck) == nil

	if alreadyRunning && cdpAlive {
		logf("[BDE] 检测到端口 %d 已有增强宿主在运行，激活现有客户端窗口并退出重复实例", *port)
		host.FocusRunningBiliWindow()
		return
	}

	defaultCfg := loadDefaultConfig()
	var cfgMu sync.Mutex
	currentCfg := host.LoadConfig(defaultCfg)
	_ = host.SaveConfig(currentCfg)

	var sessMu sync.Mutex
	sessions := make(map[string]*host.CDPSession)
	mainInspector := host.NewMainInspector(inspectPort, *verbose)

	getHostInfo := func() map[string]any {
		return host.GetLauncherStatus(*port, inspectPort, mainInspector.Connected())
	}

	broadcastHostInfo := func() map[string]any {
		info := getHostInfo()
		sessMu.Lock()
		defer sessMu.Unlock()
		for _, s := range sessions {
			if !s.IsClosed() {
				go s.SyncHostInfo(info)
			}
		}
		return info
	}

	handlers := host.SessionHandlers{
		OnSaveConfig: func(nextCfg map[string]any, sourceID string) {
			cfgMu.Lock()
			prevMode := host.GetUpdaterMode(currentCfg)
			currentCfg = host.DeepMerge(defaultCfg, nextCfg)
			_ = host.SaveConfig(currentCfg)
			nextMode := host.GetUpdaterMode(currentCfg)
			cfgCopy := host.DeepMerge(defaultCfg, currentCfg)
			cfgMu.Unlock()

			if nextMode != prevMode {
				go func() {
					mainInspector.EnsureAndApply(nextMode)
					broadcastHostInfo()
				}()
			}

			info := getHostInfo()
			bundle := buildInjectBundle(defaultCfg, cfgCopy, info)
			sessMu.Lock()
			for tid, s := range sessions {
				if tid != sourceID && !s.IsClosed() {
					go s.SyncConfig(cfgCopy, info, bundle)
				}
			}
			sessMu.Unlock()
		},
		OnRPC: func(method string, params map[string]any) (any, error) {
			switch method {
			case "launcher:status":
				cfgMu.Lock()
				mode := host.GetUpdaterMode(currentCfg)
				cfgMu.Unlock()
				mainInspector.EnsureAndApply(mode)
				return getHostInfo(), nil
			case "launcher:create":
				name, _ := params["appName"].(string)
				scope, _ := params["installScope"].(string)
				p := *port
				if pv, ok := params["port"].(float64); ok && pv >= 1024 {
					p = int(pv)
				}
				res, err := host.CreateAppLauncher(name, p, scope)
				if err != nil {
					return nil, err
				}
				res["status"] = broadcastHostInfo()
				return res, nil
			case "launcher:remove":
				tp, _ := params["targetPath"].(string)
				res, err := host.RemoveAppLauncher(tp)
				if err != nil {
					return nil, err
				}
				res["status"] = broadcastHostInfo()
				return res, nil
			default:
				return nil, fmt.Errorf("未知宿主指令: %s", method)
			}
		},
	}

	if !cdpAlive && !*attachOnly {
		bin := host.DetectBiliBinary(*appPath)
		if bin == "" {
			fatalf("[BDE] 未找到哔哩哔哩客户端，请确认已安装原版客户端，或通过命令行参数 -app 指定路径（例如 -app \"D:\\ProgramFiles\\bilibili\\哔哩哔哩.exe\"）")
		}
		exeName := filepath.Base(bin)

		if host.IsBiliRunning(exeName) {
			if *restart {
				logf("[BDE] 检测到客户端已在无调试模式运行，正在重启以启用调试端口...")
				host.QuitExistingBili(exeName)
			} else {
				fatalf("[BDE] 客户端已在无调试模式下运行，请先退出或启用 -restart")
			}
		}

		logf("[BDE] 启动客户端: %s (CDP %d / Inspect %d)...", bin, *port, inspectPort)
		cmd := exec.Command(bin,
			fmt.Sprintf("--remote-debugging-port=%d", *port),
			fmt.Sprintf("--inspect=%d", inspectPort),
		)
		cmd.Dir = filepath.Dir(bin)
		if err := cmd.Start(); err != nil {
			fatalf("[BDE] 启动客户端失败 (%s): %v", bin, err)
		}
		go func() { _ = cmd.Wait() }()

		for i := 0; i < 60; i++ {
			time.Sleep(400 * time.Millisecond)
			if host.FetchJSON(cdpBase+"/json/version", 600*time.Millisecond, &verCheck) == nil {
				cdpAlive = true
				break
			}
		}
		if !cdpAlive {
			fatalf("[BDE] 等待调试端口 %d 超时，请确认哔哩哔哩客户端已完全关闭后重试", *port)
		}
		logf("[BDE] 已连接客户端调试端口 %d", *port)
	} else if cdpAlive {
		logf("[BDE] 已附加到现有调试端口 %d", *port)
	}

	everConnected := cdpAlive
	misses := 0

	poll := func() {
		cfgMu.Lock()
		mode := host.GetUpdaterMode(currentCfg)
		cfgCopy := host.DeepMerge(defaultCfg, currentCfg)
		cfgMu.Unlock()

		wasConn := mainInspector.Connected()
		mainInspector.EnsureAndApply(mode)
		if !wasConn && mainInspector.Connected() {
			broadcastHostInfo()
		}

		var targets []host.CDPTarget
		if err := host.FetchJSON(cdpBase+"/json/list", 1500*time.Millisecond, &targets); err != nil {
			if everConnected {
				misses++
				if misses >= 4 {
					os.Exit(0)
				}
			}
			return
		}
		everConnected = true
		misses = 0

		alive := make(map[string]bool)
		for _, t := range targets {
			if !host.ShouldInjectTarget(t) {
				continue
			}
			alive[t.ID] = true

			sessMu.Lock()
			existing, ok := sessions[t.ID]
			sessMu.Unlock()
			if ok && !existing.IsClosed() {
				continue
			}

			s := host.NewCDPSession(t, handlers, *verbose)
			if err := s.Connect(); err != nil {
				continue
			}
			bundle := buildInjectBundle(defaultCfg, cfgCopy, getHostInfo())
			if err := s.Inject(bundle); err != nil {
				logf("[BDE] 注入失败 (%s): %v", t.URL, err)
				s.Close()
				continue
			}

			sessMu.Lock()
			sessions[t.ID] = s
			sessMu.Unlock()
			logf("[BDE] 已注入: %s (%s)", t.Title, t.URL)
		}

		sessMu.Lock()
		for id, s := range sessions {
			if !alive[id] || s.IsClosed() {
				s.Close()
				delete(sessions, id)
			}
		}
		sessMu.Unlock()
	}

	poll()
	ticker := time.NewTicker(1200 * time.Millisecond)
	defer ticker.Stop()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	for {
		select {
		case <-ticker.C:
			poll()
		case <-sigCh:
			mainInspector.Close()
			sessMu.Lock()
			for _, s := range sessions {
				s.Close()
			}
			sessMu.Unlock()
			return
		}
	}
}

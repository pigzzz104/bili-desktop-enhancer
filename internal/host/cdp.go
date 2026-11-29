package host

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type CDPTarget struct {
	ID                   string `json:"id"`
	Type                 string `json:"type"`
	Title                string `json:"title"`
	URL                  string `json:"url"`
	WebSocketDebuggerURL string `json:"webSocketDebuggerUrl"`
}

type cdpRequest struct {
	ID     int64          `json:"id"`
	Method string         `json:"method"`
	Params map[string]any `json:"params,omitempty"`
}

type cdpMessage struct {
	ID     int64           `json:"id"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Message string `json:"message"`
	} `json:"error"`
}

type bindingCalledParams struct {
	Name    string `json:"name"`
	Payload string `json:"payload"`
}

type BridgePayload struct {
	Type   string         `json:"type"`
	ID     string         `json:"id"`
	Method string         `json:"method"`
	Params map[string]any `json:"params"`
	Config map[string]any `json:"config"`
}

type SessionHandlers struct {
	OnSaveConfig func(cfg map[string]any, sourceID string)
	OnRPC        func(method string, params map[string]any) (any, error)
}

type CDPSession struct {
	Target   CDPTarget
	handlers SessionHandlers
	verbose  bool

	ws              *WSConn
	nextID          atomic.Int64
	pmu             sync.Mutex
	pending         map[int64]chan cdpMessage
	preloadScriptID string
	closed          atomic.Bool
}

func NewCDPSession(target CDPTarget, handlers SessionHandlers, verbose bool) *CDPSession {
	return &CDPSession{
		Target:   target,
		handlers: handlers,
		verbose:  verbose,
		pending:  make(map[int64]chan cdpMessage),
	}
}

func (s *CDPSession) Connect() error {
	ws, err := DialWS(s.Target.WebSocketDebuggerURL, 4*time.Second)
	if err != nil {
		return err
	}
	s.ws = ws
	go s.readLoop()
	return nil
}

func (s *CDPSession) IsClosed() bool {
	return s.closed.Load()
}

func (s *CDPSession) Close() {
	if s.closed.Swap(true) {
		return
	}
	if s.ws != nil {
		_ = s.ws.Close()
	}
	s.pmu.Lock()
	for id, ch := range s.pending {
		close(ch)
		delete(s.pending, id)
	}
	s.pmu.Unlock()
}

func (s *CDPSession) readLoop() {
	defer s.Close()
	for {
		raw, err := s.ws.ReadMessage()
		if err != nil {
			return
		}
		var msg cdpMessage
		if err := json.Unmarshal(raw, &msg); err != nil {
			continue
		}
		if msg.ID != 0 {
			s.pmu.Lock()
			ch, ok := s.pending[msg.ID]
			if ok {
				delete(s.pending, msg.ID)
			}
			s.pmu.Unlock()
			if ok {
				ch <- msg
			}
		} else if msg.Method == "Runtime.bindingCalled" {
			var bp bindingCalledParams
			if json.Unmarshal(msg.Params, &bp) == nil && bp.Name == "__biliEnhancerBridge" {
				go s.handleBinding(bp.Payload)
			}
		}
	}
}

func (s *CDPSession) Send(method string, params map[string]any) (json.RawMessage, error) {
	if s.IsClosed() {
		return nil, errors.New("cdp session closed")
	}
	id := s.nextID.Add(1)
	ch := make(chan cdpMessage, 1)
	s.pmu.Lock()
	s.pending[id] = ch
	s.pmu.Unlock()

	data, err := json.Marshal(cdpRequest{ID: id, Method: method, Params: params})
	if err != nil {
		return nil, err
	}
	if err := s.ws.WriteText(data); err != nil {
		s.pmu.Lock()
		delete(s.pending, id)
		s.pmu.Unlock()
		return nil, err
	}

	select {
	case resp, ok := <-ch:
		if !ok {
			return nil, errors.New("cdp connection closed")
		}
		if resp.Error != nil {
			return nil, errors.New(resp.Error.Message)
		}
		return resp.Result, nil
	case <-time.After(10 * time.Second):
		s.pmu.Lock()
		delete(s.pending, id)
		s.pmu.Unlock()
		return nil, errors.New("cdp timeout")
	}
}

func (s *CDPSession) handleBinding(payloadStr string) {
	var p BridgePayload
	if err := json.Unmarshal([]byte(payloadStr), &p); err != nil {
		return
	}
	if p.Type == "saveConfig" && p.Config != nil && s.handlers.OnSaveConfig != nil {
		s.handlers.OnSaveConfig(p.Config, s.Target.ID)
		return
	}
	if p.Type == "rpc" && p.ID != "" && s.handlers.OnRPC != nil {
		res, err := s.handlers.OnRPC(p.Method, p.Params)
		if err != nil {
			s.resolveRPC(p.ID, false, err.Error())
		} else {
			s.resolveRPC(p.ID, true, res)
		}
	}
}

func (s *CDPSession) resolveRPC(id string, ok bool, data any) {
	if s.IsClosed() {
		return
	}
	idJSON, _ := json.Marshal(id)
	dataJSON, _ := json.Marshal(data)
	expr := fmt.Sprintf("window.__BDE_RPC_RESOLVE__ && window.__BDE_RPC_RESOLVE__(%s, %t, %s)", idJSON, ok, dataJSON)
	_, _ = s.Send("Runtime.evaluate", map[string]any{"expression": expr})
}

func (s *CDPSession) Inject(bundleSource string) error {
	if _, err := s.Send("Page.enable", nil); err != nil {
		return err
	}
	if _, err := s.Send("Runtime.enable", nil); err != nil {
		return err
	}
	if _, err := s.Send("Runtime.addBinding", map[string]any{"name": "__biliEnhancerBridge"}); err != nil {
		return err
	}
	res, err := s.Send("Page.addScriptToEvaluateOnNewDocument", map[string]any{"source": bundleSource})
	if err != nil {
		return err
	}
	var parsed struct {
		Identifier string `json:"identifier"`
	}
	if json.Unmarshal(res, &parsed) == nil {
		s.preloadScriptID = parsed.Identifier
	}
	evalRes, err := s.Send("Runtime.evaluate", map[string]any{
		"expression":            bundleSource,
		"includeCommandLineAPI": false,
		"silent":                false,
		"returnByValue":         false,
	})
	if err != nil {
		return err
	}
	var evalParsed struct {
		ExceptionDetails *struct {
			Text      string `json:"text"`
			LineNumber int   `json:"lineNumber"`
			Exception *struct {
				Description string `json:"description"`
			} `json:"exception"`
		} `json:"exceptionDetails"`
	}
	if json.Unmarshal(evalRes, &evalParsed) == nil && evalParsed.ExceptionDetails != nil {
		desc := evalParsed.ExceptionDetails.Text
		if evalParsed.ExceptionDetails.Exception != nil && evalParsed.ExceptionDetails.Exception.Description != "" {
			desc = evalParsed.ExceptionDetails.Exception.Description
		}
		return fmt.Errorf("inject js exception at line %d: %s", evalParsed.ExceptionDetails.LineNumber, desc)
	}
	return nil
}

func (s *CDPSession) SyncConfig(cfg map[string]any, hostInfo map[string]any, bundleSource string) {
	if s.IsClosed() {
		return
	}
	if s.preloadScriptID != "" {
		_, _ = s.Send("Page.removeScriptToEvaluateOnNewDocument", map[string]any{"identifier": s.preloadScriptID})
	}
	if res, err := s.Send("Page.addScriptToEvaluateOnNewDocument", map[string]any{"source": bundleSource}); err == nil {
		var parsed struct {
			Identifier string `json:"identifier"`
		}
		if json.Unmarshal(res, &parsed) == nil {
			s.preloadScriptID = parsed.Identifier
		}
	}
	cfgJSON, _ := json.Marshal(cfg)
	infoJSON, _ := json.Marshal(hostInfo)
	expr := fmt.Sprintf(
		"window.__BDE_RECEIVE_HOST_CONFIG__ && window.__BDE_RECEIVE_HOST_CONFIG__(%s); window.__BDE_RECEIVE_HOST_INFO__ && window.__BDE_RECEIVE_HOST_INFO__(%s);",
		cfgJSON, infoJSON,
	)
	_, _ = s.Send("Runtime.evaluate", map[string]any{"expression": expr})
}

func (s *CDPSession) SyncHostInfo(hostInfo map[string]any) {
	if s.IsClosed() {
		return
	}
	infoJSON, _ := json.Marshal(hostInfo)
	expr := fmt.Sprintf("window.__BDE_RECEIVE_HOST_INFO__ && window.__BDE_RECEIVE_HOST_INFO__(%s)", infoJSON)
	_, _ = s.Send("Runtime.evaluate", map[string]any{"expression": expr})
}

type MainInspector struct {
	port            int
	verbose         bool
	mu              sync.Mutex
	connected       bool
	lastTargetID    string
	lastAppliedMode string
}

func NewMainInspector(port int, verbose bool) *MainInspector {
	return &MainInspector{port: port, verbose: verbose}
}

func (m *MainInspector) Connected() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.connected
}

// EnsureAndApply uses a short-lived inspector WebSocket connection (connect -> evaluate -> close)
// so Electron's main process never hangs waiting for a debugger to disconnect during relaunch or quit.
func (m *MainInspector) EnsureAndApply(mode string) bool {
	var targets []CDPTarget
	if err := FetchJSON(fmt.Sprintf("http://127.0.0.1:%d/json/list", m.port), 800*time.Millisecond, &targets); err != nil {
		m.mu.Lock()
		m.connected = false
		m.lastTargetID = ""
		m.lastAppliedMode = ""
		m.mu.Unlock()
		return false
	}
	var target CDPTarget
	for _, t := range targets {
		if t.WebSocketDebuggerURL != "" {
			target = t
			break
		}
	}
	if target.WebSocketDebuggerURL == "" {
		return false
	}

	m.mu.Lock()
	alreadyApplied := m.connected && m.lastTargetID == target.ID && m.lastAppliedMode == mode
	m.mu.Unlock()
	if alreadyApplied {
		return true
	}

	sess := NewCDPSession(target, SessionHandlers{}, m.verbose)
	if err := sess.Connect(); err != nil {
		return false
	}
	defer sess.Close()

	if _, err := sess.Send("Runtime.evaluate", map[string]any{
		"expression":    BuildMainUpdaterPatchScript(mode),
		"returnByValue": true,
	}); err != nil {
		return false
	}

	m.mu.Lock()
	m.connected = true
	m.lastTargetID = target.ID
	m.lastAppliedMode = mode
	m.mu.Unlock()
	return true
}

func (m *MainInspector) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.connected = false
	m.lastTargetID = ""
	m.lastAppliedMode = ""
}

var loopbackTransport = &http.Transport{
	Proxy:             nil,
	DisableKeepAlives: true,
}

func IsTCPPortInUse(port int) bool {
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 200*time.Millisecond)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func FetchJSON(rawURL string, timeout time.Duration, out any) error {
	client := &http.Client{
		Timeout:   timeout,
		Transport: loopbackTransport,
	}
	resp, err := client.Get(rawURL)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("http %d", resp.StatusCode)
	}
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return err
	}
	return json.Unmarshal(body, out)
}

func ShouldInjectTarget(t CDPTarget) bool {
	if t.Type != "page" || t.WebSocketDebuggerURL == "" {
		return false
	}
	u := strings.ToLower(t.URL)
	if u == "" || u == "about:blank" || strings.HasPrefix(u, "devtools://") {
		return false
	}
	for _, skip := range []string{"applog.html", "tracker.html", "bilipet.html", "license.html"} {
		if strings.Contains(u, skip) {
			return false
		}
	}
	return true
}

func DeepMerge(base, override map[string]any) map[string]any {
	out := make(map[string]any, len(base))
	for k, v := range base {
		out[k] = cloneValue(v)
	}
	for k, v := range override {
		if v == nil {
			continue
		}
		if om, ok := v.(map[string]any); ok {
			if bm, ok2 := out[k].(map[string]any); ok2 {
				out[k] = DeepMerge(bm, om)
				continue
			}
		}
		out[k] = cloneValue(v)
	}
	return out
}

func cloneValue(v any) any {
	switch tv := v.(type) {
	case map[string]any:
		m := make(map[string]any, len(tv))
		for k, val := range tv {
			m[k] = cloneValue(val)
		}
		return m
	case []any:
		s := make([]any, len(tv))
		for i, val := range tv {
			s[i] = cloneValue(val)
		}
		return s
	default:
		return v
	}
}

func ConfigPath() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".bili-desktop-enhancer", "config.json")
}

func LoadConfig(defaultCfg map[string]any) map[string]any {
	raw, err := os.ReadFile(ConfigPath())
	if err != nil {
		return DeepMerge(defaultCfg, nil)
	}
	var parsed map[string]any
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return DeepMerge(defaultCfg, nil)
	}
	return DeepMerge(defaultCfg, parsed)
}

func SaveConfig(cfg map[string]any) error {
	p := ConfigPath()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(p, b, 0o644)
}

func GetUpdaterMode(cfg map[string]any) string {
	if u, ok := cfg["updater"].(map[string]any); ok {
		if m, ok2 := u["mode"].(string); ok2 && m != "" {
			return m
		}
	}
	return "no_check"
}

func BuildMainUpdaterPatchScript(mode string) string {
	modeJSON, _ := json.Marshal(mode)
	return fmt.Sprintf(`(function __bdeApplyMainUpdaterPolicy__(nextMode) {
  try {
    const valid = ['no_check', 'check_only', 'download_no_install', 'default'];
    const policy = valid.includes(nextMode) ? nextMode : 'no_check';
    globalThis.__BDE_UPDATE_MODE__ = policy;

    const req =
      (typeof require === 'function' && require) ||
      (process.mainModule && process.mainModule.require && process.mainModule.require.bind(process.mainModule)) ||
      null;
    if (!req) return { ok: false, reason: 'no_require', mode: policy };

    const hooked = [];
    let electron = null;
    try { electron = req('electron'); } catch {}

    const updaters = [];
    if (electron && electron.autoUpdater) updaters.push({ name: 'electron.autoUpdater', inst: electron.autoUpdater });
    try {
      const eu = req('electron-updater');
      if (eu && eu.autoUpdater) updaters.push({ name: 'electron-updater', inst: eu.autoUpdater });
    } catch {}
    if (req.cache) {
      for (const [k, mod] of Object.entries(req.cache)) {
        if (!mod || !mod.exports) continue;
        if (/electron-updater|auto-updater/i.test(k) && mod.exports.autoUpdater) {
          if (!updaters.some((u) => u.inst === mod.exports.autoUpdater)) {
            updaters.push({ name: 'cache:updater', inst: mod.exports.autoUpdater });
          }
        }
      }
    }

    for (const { name, inst } of updaters) {
      if (!inst || typeof inst !== 'object') continue;
      if (!inst.__bdeOrig) {
        inst.__bdeOrig = {
          checkForUpdates: typeof inst.checkForUpdates === 'function' ? inst.checkForUpdates.bind(inst) : null,
          checkForUpdatesAndNotify: typeof inst.checkForUpdatesAndNotify === 'function' ? inst.checkForUpdatesAndNotify.bind(inst) : null,
          downloadUpdate: typeof inst.downloadUpdate === 'function' ? inst.downloadUpdate.bind(inst) : null,
          quitAndInstall: typeof inst.quitAndInstall === 'function' ? inst.quitAndInstall.bind(inst) : null,
          autoDownload: 'autoDownload' in inst ? inst.autoDownload : undefined,
          autoInstallOnAppQuit: 'autoInstallOnAppQuit' in inst ? inst.autoInstallOnAppQuit : undefined,
        };
        if (inst.__bdeOrig.checkForUpdates) {
          inst.checkForUpdates = function (...args) {
            if (globalThis.__BDE_UPDATE_MODE__ === 'no_check') return Promise.resolve(null);
            return inst.__bdeOrig.checkForUpdates(...args);
          };
        }
        if (inst.__bdeOrig.checkForUpdatesAndNotify) {
          inst.checkForUpdatesAndNotify = function (...args) {
            if (globalThis.__BDE_UPDATE_MODE__ === 'no_check') return Promise.resolve(null);
            return inst.__bdeOrig.checkForUpdatesAndNotify(...args);
          };
        }
        if (inst.__bdeOrig.downloadUpdate) {
          inst.downloadUpdate = function (...args) {
            const m = globalThis.__BDE_UPDATE_MODE__;
            if (m === 'no_check' || m === 'check_only') return Promise.resolve([]);
            return inst.__bdeOrig.downloadUpdate(...args);
          };
        }
        if (inst.__bdeOrig.quitAndInstall) {
          inst.quitAndInstall = function (...args) {
            const m = globalThis.__BDE_UPDATE_MODE__;
            if (m === 'no_check' || m === 'check_only' || m === 'download_no_install') return undefined;
            return inst.__bdeOrig.quitAndInstall(...args);
          };
        }
      }
      if ('autoDownload' in inst) {
        if (policy === 'no_check' || policy === 'check_only') inst.autoDownload = false;
        else if (policy === 'download_no_install') inst.autoDownload = true;
        else if (inst.__bdeOrig.autoDownload !== undefined) inst.autoDownload = inst.__bdeOrig.autoDownload;
      }
      if ('autoInstallOnAppQuit' in inst) {
        if (policy === 'no_check' || policy === 'check_only' || policy === 'download_no_install') inst.autoInstallOnAppQuit = false;
        else if (inst.__bdeOrig.autoInstallOnAppQuit !== undefined) inst.autoInstallOnAppQuit = inst.__bdeOrig.autoInstallOnAppQuit;
      }
      hooked.push(name);
    }

    if (electron && electron.session && electron.session.defaultSession && !globalThis.__BDE_WEBREQ_HOOKED__) {
      globalThis.__BDE_WEBREQ_HOOKED__ = true;
      const filter = {
        urls: [
          '*://api.bilibili.com/x/elec-frontend/update/*',
          '*://app.bilibili.com/x/v2/version*',
          '*://*.hdslb.com/*bilibili*latest*.yml*',
          '*://*.hdslb.com/*bilibili*update*',
          '*://*.hdslb.com/*electron*patch*',
        ],
      };
      electron.session.defaultSession.webRequest.onBeforeRequest(filter, (details, callback) => {
        const m = globalThis.__BDE_UPDATE_MODE__ || 'default';
        const url = String(details.url || '').toLowerCase();
        if (m === 'default') return callback({ cancel: false });
        if (m === 'no_check') return callback({ cancel: true });
        if (m === 'check_only') {
          const isPayload = /\.(dmg|zip|exe|msi|nupkg|blockmap|asar|patch|7z|tar\.gz)(\?|$)/i.test(url) || /download|patch/i.test(url);
          return callback({ cancel: isPayload });
        }
        return callback({ cancel: false });
      });
      hooked.push('session.webRequest');
    }

    return { ok: true, mode: policy, hooked };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
})(%s);`, modeJSON)
}

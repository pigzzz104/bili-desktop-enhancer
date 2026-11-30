//go:build windows

package host

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"
)

const (
	keyWOW6464Key                  = 0x0100
	keyWOW6432Key                  = 0x0200
	processTerminate               = 0x0001
	processQueryLimitedInformation = 0x1000
	errorMoreData                  = 234
	errorNoMoreItems               = 259
	errorAlreadyExists             = 183
	driveFixed                     = 3
	mbOK                           = 0x00000000
	mbIconError                    = 0x00000010
	mbSystemModal                  = 0x00001000
	wmClose                        = 0x0010
	ofnFileMustExist               = 0x00001000
	ofnPathMustExist               = 0x00000800
	ofnNoChangeDir                 = 0x00000008
	coinitApartmentThreaded        = 0x00000002
	clsctxInprocServer             = 0x00000001
	rpcEChangedMode                = 0x80010106
)

var (
	modKernel32                    = syscall.NewLazyDLL("kernel32.dll")
	modAdvapi32                    = syscall.NewLazyDLL("advapi32.dll")
	modUser32                      = syscall.NewLazyDLL("user32.dll")
	modComdlg32                    = syscall.NewLazyDLL("comdlg32.dll")
	modOle32                       = syscall.NewLazyDLL("ole32.dll")
	procGetConsoleWindow           = modKernel32.NewProc("GetConsoleWindow")
	procCreateMutexW               = modKernel32.NewProc("CreateMutexW")
	procQueryFullProcessImageNameW = modKernel32.NewProc("QueryFullProcessImageNameW")
	procExpandEnvironmentStringsW  = modKernel32.NewProc("ExpandEnvironmentStringsW")
	procGetLogicalDrives           = modKernel32.NewProc("GetLogicalDrives")
	procGetDriveTypeW              = modKernel32.NewProc("GetDriveTypeW")
	procRegEnumKeyExW              = modAdvapi32.NewProc("RegEnumKeyExW")
	procRegEnumValueW              = modAdvapi32.NewProc("RegEnumValueW")
	procMessageBoxW                = modUser32.NewProc("MessageBoxW")
	procEnumWindows                = modUser32.NewProc("EnumWindows")
	procGetWindowThreadProcessId   = modUser32.NewProc("GetWindowThreadProcessId")
	procPostMessageW               = modUser32.NewProc("PostMessageW")
	procIsWindowVisible            = modUser32.NewProc("IsWindowVisible")
	procSetForegroundWindow        = modUser32.NewProc("SetForegroundWindow")
	procShowWindow                 = modUser32.NewProc("ShowWindow")
	procGetOpenFileNameW           = modComdlg32.NewProc("GetOpenFileNameW")
	procCoInitializeEx             = modOle32.NewProc("CoInitializeEx")
	procCoUninitialize             = modOle32.NewProc("CoUninitialize")
	procCoCreateInstance           = modOle32.NewProc("CoCreateInstance")
)

type openFileNameW struct {
	lStructSize       uint32
	hwndOwner         uintptr
	hInstance         uintptr
	lpstrFilter       *uint16
	lpstrCustomFilter *uint16
	nMaxCustFilter    uint32
	nFilterIndex      uint32
	lpstrFile         *uint16
	nMaxFile          uint32
	lpstrFileTitle    *uint16
	nMaxFileTitle     uint32
	lpstrInitialDir   *uint16
	lpstrTitle        *uint16
	flags             uint32
	nFileOffset       uint16
	nFileExtension    uint16
	lpstrDefExt       *uint16
	lCustData         uintptr
	lpfnHook          uintptr
	lpTemplateName    *uint16
	pvReserved        unsafe.Pointer
	dwReserved        uint32
	flagsEx           uint32
}

var windowsBiliExeNames = []string{
	"哔哩哔哩.exe",
	"bilibili.exe",
	"Bilibili.exe",
}

// HasConsole reports whether the current Windows process is attached to a console window.
func HasConsole() bool {
	hwnd, _, _ := procGetConsoleWindow.Call()
	return hwnd != 0
}

// ShowErrorDialog displays a native Windows message box when running without a console.
func ShowErrorDialog(title, message string) {
	if HasConsole() {
		return
	}
	tPtr, err := syscall.UTF16PtrFromString(title)
	if err != nil {
		return
	}
	mPtr, err := syscall.UTF16PtrFromString(message)
	if err != nil {
		return
	}
	_, _, _ = procMessageBoxW.Call(
		0,
		uintptr(unsafe.Pointer(mPtr)),
		uintptr(unsafe.Pointer(tPtr)),
		uintptr(mbOK|mbIconError|mbSystemModal),
	)
}

// PromptForBiliBinary opens a native Windows file picker so GUI users can locate 哔哩哔哩.exe once.
func PromptForBiliBinary() string {
	if HasConsole() {
		return ""
	}
	titlePtr, err := syscall.UTF16PtrFromString("未自动检测到哔哩哔哩客户端，请选择 哔哩哔哩.exe")
	if err != nil {
		return ""
	}
	filterUTF16 := utf16.Encode([]rune("哔哩哔哩客户端 (*.exe)\x00*.exe\x00所有文件 (*.*)\x00*.*\x00\x00"))
	fileBuf := make([]uint16, 1024)

	ofn := openFileNameW{
		lStructSize:  uint32(unsafe.Sizeof(openFileNameW{})),
		lpstrFilter:  &filterUTF16[0],
		nFilterIndex: 1,
		lpstrFile:    &fileBuf[0],
		nMaxFile:     uint32(len(fileBuf)),
		lpstrTitle:   titlePtr,
		flags:        ofnFileMustExist | ofnPathMustExist | ofnNoChangeDir,
	}
	r1, _, _ := procGetOpenFileNameW.Call(uintptr(unsafe.Pointer(&ofn)))
	if r1 == 0 {
		return ""
	}
	chosen := strings.TrimSpace(syscall.UTF16ToString(fileBuf))
	if chosen == "" || !fileExists(chosen) {
		return ""
	}
	return chosen
}

// AcquireSingleInstance creates a per-port named mutex to avoid duplicate host daemons.
// Returns (releaseFunc, alreadyRunning).
func AcquireSingleInstance(port int) (func(), bool) {
	name := fmt.Sprintf("Local\\BiliDesktopEnhancer_Host_%d", port)
	namePtr, err := syscall.UTF16PtrFromString(name)
	if err != nil {
		return func() {}, false
	}
	h, _, lastErr := procCreateMutexW.Call(0, 0, uintptr(unsafe.Pointer(namePtr)))
	if h == 0 {
		return func() {}, false
	}
	already := lastErr == syscall.Errno(errorAlreadyExists)
	handle := syscall.Handle(h)
	return func() {
		_ = syscall.CloseHandle(handle)
	}, already
}

// FocusRunningBiliWindow attempts to restore and bring an existing Bilibili window to the foreground.
func FocusRunningBiliWindow(extraExeNames ...string) {
	pids := findWindowsBiliPIDs(extraExeNames...)
	if len(pids) == 0 {
		return
	}
	pidSet := make(map[uint32]bool, len(pids))
	for _, pid := range pids {
		pidSet[pid] = true
	}
	cb := syscall.NewCallback(func(hwnd uintptr, lparam uintptr) uintptr {
		var wpid uint32
		_, _, _ = procGetWindowThreadProcessId.Call(hwnd, uintptr(unsafe.Pointer(&wpid)))
		if !pidSet[wpid] {
			return 1
		}
		vis, _, _ := procIsWindowVisible.Call(hwnd)
		if vis == 0 {
			return 1
		}
		const swRestore = 9
		_, _, _ = procShowWindow.Call(hwnd, swRestore)
		_, _, _ = procSetForegroundWindow.Call(hwnd)
		return 0
	})
	_, _, _ = procEnumWindows.Call(cb, 0)
}

func isUninstallerName(name string) bool {
	lower := strings.ToLower(name)
	return strings.Contains(lower, "uninst") || strings.Contains(name, "卸载")
}

func findBiliExeInDir(dir string) string {
	dir = strings.TrimSpace(strings.Trim(dir, `"`))
	if dir == "" {
		return ""
	}
	for _, exe := range windowsBiliExeNames {
		cand := filepath.Join(dir, exe)
		if info, err := os.Stat(cand); err == nil && !info.IsDir() {
			return cand
		}
	}
	return ""
}

func resolveCandidatePath(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	// Strip icon index suffix like ",0"
	if idx := strings.LastIndex(s, ","); idx > 0 {
		suffix := strings.TrimSpace(s[idx+1:])
		isDigits := suffix != ""
		for _, r := range suffix {
			if (r < '0' || r > '9') && r != '-' {
				isDigits = false
				break
			}
		}
		if isDigits {
			s = strings.TrimSpace(s[:idx])
		}
	}

	// Extract executable/path from quoted or command-line strings like `"D:\...\app.exe" --flag`
	if strings.HasPrefix(s, `"`) {
		if end := strings.Index(s[1:], `"`); end >= 0 {
			s = s[1 : 1+end]
		} else {
			s = strings.Trim(s, `"`)
		}
	} else {
		lower := strings.ToLower(s)
		for _, ext := range []string{".exe", ".ico"} {
			if pos := strings.Index(lower, ext); pos > 0 {
				s = s[:pos+len(ext)]
				break
			}
		}
	}

	s = strings.TrimSpace(expandWindowsEnv(s))
	if s == "" {
		return ""
	}

	if info, err := os.Stat(s); err == nil {
		if info.IsDir() {
			return findBiliExeInDir(s)
		}
		base := filepath.Base(s)
		if strings.EqualFold(filepath.Ext(base), ".exe") && !isUninstallerName(base) {
			for _, known := range windowsBiliExeNames {
				if strings.EqualFold(base, known) {
					return s
				}
			}
		}
		if hit := findBiliExeInDir(filepath.Dir(s)); hit != "" {
			return hit
		}
	} else {
		if hit := findBiliExeInDir(filepath.Dir(s)); hit != "" {
			return hit
		}
	}
	return ""
}

func expandWindowsEnv(s string) string {
	if !strings.Contains(s, "%") {
		return s
	}
	src, err := syscall.UTF16PtrFromString(s)
	if err != nil {
		return s
	}
	n, _, _ := procExpandEnvironmentStringsW.Call(uintptr(unsafe.Pointer(src)), 0, 0)
	if n == 0 || n > 32768 {
		return s
	}
	buf := make([]uint16, n)
	r, _, _ := procExpandEnvironmentStringsW.Call(uintptr(unsafe.Pointer(src)), uintptr(unsafe.Pointer(&buf[0])), n)
	if r == 0 {
		return s
	}
	return syscall.UTF16ToString(buf)
}

func fixedDriveRoots() []string {
	mask, _, _ := procGetLogicalDrives.Call()
	if mask == 0 {
		return []string{`C:\`, `D:\`}
	}
	var roots []string
	for i := 0; i < 26; i++ {
		if (mask & (1 << uint(i))) == 0 {
			continue
		}
		root := fmt.Sprintf(`%c:\`, 'A'+i)
		p, err := syscall.UTF16PtrFromString(root)
		if err != nil {
			continue
		}
		dt, _, _ := procGetDriveTypeW.Call(uintptr(unsafe.Pointer(p)))
		if dt == driveFixed {
			roots = append(roots, root)
		}
	}
	return roots
}

func regReadString(root syscall.Handle, subKey, valueName string, access uint32) (string, bool) {
	subPtr, err := syscall.UTF16PtrFromString(subKey)
	if err != nil {
		return "", false
	}
	var h syscall.Handle
	if err := syscall.RegOpenKeyEx(root, subPtr, 0, access, &h); err != nil {
		return "", false
	}
	defer syscall.RegCloseKey(h)
	return regReadStringFromHandle(h, valueName)
}

func regReadStringFromHandle(h syscall.Handle, valueName string) (string, bool) {
	var valPtr *uint16
	if valueName != "" {
		var err error
		valPtr, err = syscall.UTF16PtrFromString(valueName)
		if err != nil {
			return "", false
		}
	}
	var typ uint32
	var size uint32
	if err := syscall.RegQueryValueEx(h, valPtr, nil, &typ, nil, &size); err != nil || size == 0 {
		return "", false
	}
	if typ != syscall.REG_SZ && typ != syscall.REG_EXPAND_SZ {
		return "", false
	}
	buf := make([]uint16, (size+1)/2)
	if err := syscall.RegQueryValueEx(h, valPtr, nil, &typ, (*byte)(unsafe.Pointer(&buf[0])), &size); err != nil {
		return "", false
	}
	val := syscall.UTF16ToString(buf)
	if typ == syscall.REG_EXPAND_SZ {
		val = expandWindowsEnv(val)
	}
	return val, true
}

func regEnumSubKeys(h syscall.Handle) []string {
	var keys []string
	buf := make([]uint16, 512)
	for idx := uint32(0); ; idx++ {
		nameLen := uint32(len(buf))
		r1, _, _ := procRegEnumKeyExW.Call(
			uintptr(h),
			uintptr(idx),
			uintptr(unsafe.Pointer(&buf[0])),
			uintptr(unsafe.Pointer(&nameLen)),
			0, 0, 0, 0,
		)
		if r1 == errorNoMoreItems {
			break
		}
		if r1 == errorMoreData {
			buf = make([]uint16, len(buf)*2)
			nameLen = uint32(len(buf))
			r1, _, _ = procRegEnumKeyExW.Call(
				uintptr(h),
				uintptr(idx),
				uintptr(unsafe.Pointer(&buf[0])),
				uintptr(unsafe.Pointer(&nameLen)),
				0, 0, 0, 0,
			)
		}
		if r1 != 0 {
			continue
		}
		keys = append(keys, syscall.UTF16ToString(buf[:nameLen]))
	}
	return keys
}

func searchMuiCache() string {
	subPtr, err := syscall.UTF16PtrFromString(`Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache`)
	if err != nil {
		return ""
	}
	var h syscall.Handle
	if err := syscall.RegOpenKeyEx(syscall.HKEY_CURRENT_USER, subPtr, 0, syscall.KEY_READ, &h); err != nil {
		return ""
	}
	defer syscall.RegCloseKey(h)

	buf := make([]uint16, 1024)
	for idx := uint32(0); ; idx++ {
		nameLen := uint32(len(buf))
		r1, _, _ := procRegEnumValueW.Call(
			uintptr(h),
			uintptr(idx),
			uintptr(unsafe.Pointer(&buf[0])),
			uintptr(unsafe.Pointer(&nameLen)),
			0, 0, 0, 0,
		)
		if r1 == errorNoMoreItems {
			break
		}
		if r1 != 0 {
			continue
		}
		valName := syscall.UTF16ToString(buf[:nameLen])
		lower := strings.ToLower(valName)
		if !strings.Contains(lower, "bilibili") && !strings.Contains(valName, "哔哩哔哩") {
			continue
		}
		if hit := resolveCandidatePath(valName); hit != "" {
			return hit
		}
	}
	return ""
}

func isBiliUninstallEntry(subKeyName, displayName, publisher, installLoc, displayIcon, uninstallStr string) bool {
	joined := strings.ToLower(subKeyName + " " + displayName + " " + publisher + " " + installLoc + " " + displayIcon + " " + uninstallStr)
	return strings.Contains(joined, "bilibili") || strings.Contains(subKeyName+displayName+publisher+uninstallStr, "哔哩哔哩")
}

func searchUninstallKey(root syscall.Handle, access uint32) string {
	const uninstallBase = `Software\Microsoft\Windows\CurrentVersion\Uninstall`

	// Fast path: official installer writes Uninstall\BiliBili
	for _, fastName := range []string{"BiliBili", "bilibili", "哔哩哔哩"} {
		full := uninstallBase + `\` + fastName
		subPtr, err := syscall.UTF16PtrFromString(full)
		if err != nil {
			continue
		}
		var h syscall.Handle
		if syscall.RegOpenKeyEx(root, subPtr, 0, access, &h) == nil {
			for _, field := range []string{"InstallLocation", "DisplayIcon", "UninstallString", "QuietUninstallString"} {
				if v, ok := regReadStringFromHandle(h, field); ok {
					if hit := resolveCandidatePath(v); hit != "" {
						_ = syscall.RegCloseKey(h)
						return hit
					}
				}
			}
			_ = syscall.RegCloseKey(h)
		}
	}

	basePtr, err := syscall.UTF16PtrFromString(uninstallBase)
	if err != nil {
		return ""
	}
	var baseHandle syscall.Handle
	if err := syscall.RegOpenKeyEx(root, basePtr, 0, access, &baseHandle); err != nil {
		return ""
	}
	defer syscall.RegCloseKey(baseHandle)

	for _, name := range regEnumSubKeys(baseHandle) {
		subPtr, err := syscall.UTF16PtrFromString(name)
		if err != nil {
			continue
		}
		var subHandle syscall.Handle
		if syscall.RegOpenKeyEx(baseHandle, subPtr, 0, access, &subHandle) != nil {
			continue
		}
		displayName, _ := regReadStringFromHandle(subHandle, "DisplayName")
		publisher, _ := regReadStringFromHandle(subHandle, "Publisher")
		installLoc, _ := regReadStringFromHandle(subHandle, "InstallLocation")
		displayIcon, _ := regReadStringFromHandle(subHandle, "DisplayIcon")
		uninstallStr, _ := regReadStringFromHandle(subHandle, "UninstallString")
		quietUninstall, _ := regReadStringFromHandle(subHandle, "QuietUninstallString")
		_ = syscall.RegCloseKey(subHandle)

		if !isBiliUninstallEntry(name, displayName, publisher, installLoc, displayIcon, uninstallStr) {
			continue
		}
		for _, cand := range []string{installLoc, displayIcon, uninstallStr, quietUninstall} {
			if hit := resolveCandidatePath(cand); hit != "" {
				return hit
			}
		}
	}
	return ""
}

func detectRunningWindowsBiliPath() string {
	for _, pid := range findWindowsBiliPIDs() {
		h, err := syscall.OpenProcess(processQueryLimitedInformation, false, pid)
		if err != nil {
			continue
		}
		buf := make([]uint16, 1024)
		size := uint32(len(buf))
		r1, _, _ := procQueryFullProcessImageNameW.Call(
			uintptr(h),
			0,
			uintptr(unsafe.Pointer(&buf[0])),
			uintptr(unsafe.Pointer(&size)),
		)
		_ = syscall.CloseHandle(h)
		if r1 != 0 && size > 0 {
			p := syscall.UTF16ToString(buf[:size])
			if fileExists(p) && !isUninstallerName(filepath.Base(p)) {
				return p
			}
		}
	}
	return ""
}

func detectFromWindowsShortcuts() string {
	dirs := []string{
		filepath.Join(os.Getenv("ProgramData"), "Microsoft", "Windows", "Start Menu", "Programs"),
		filepath.Join(os.Getenv("APPDATA"), "Microsoft", "Windows", "Start Menu", "Programs"),
		windowsDesktopDir(),
	}
	var lnks []string
	for _, root := range dirs {
		if root == "" || !fileExists(root) {
			continue
		}
		_ = filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			if d.IsDir() {
				rel, _ := filepath.Rel(root, p)
				if rel != "." && strings.Count(rel, string(os.PathSeparator)) >= 2 {
					return filepath.SkipDir
				}
				return nil
			}
			name := d.Name()
			if !strings.EqualFold(filepath.Ext(name), ".lnk") {
				return nil
			}
			lower := strings.ToLower(name)
			if isUninstallerName(name) || strings.Contains(name, "增强") || strings.Contains(lower, "enhancer") {
				return nil
			}
			if strings.Contains(lower, "bilibili") || strings.Contains(name, "哔哩哔哩") {
				lnks = append(lnks, p)
			}
			return nil
		})
	}
	for _, lnk := range lnks {
		if target := ParseLnkTarget(lnk); target != "" {
			if hit := resolveCandidatePath(target); hit != "" {
				return hit
			}
		}
	}
	return ""
}

func detectWindowsBiliPath() string {
	// 1. Common environment-based directories
	dirs := []string{
		filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "bilibili"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "bilibili"),
		filepath.Join(os.Getenv("PROGRAMFILES"), "bilibili"),
		filepath.Join(os.Getenv("PROGRAMFILES(X86)"), "bilibili"),
	}
	for _, dir := range dirs {
		if hit := findBiliExeInDir(dir); hit != "" {
			return hit
		}
	}

	// 2. Common directories across all fixed local drives (covers D:\Program Files\bilibili, etc.)
	subDirs := []string{
		filepath.Join("Program Files", "bilibili"),
		filepath.Join("Program Files (x86)", "bilibili"),
		filepath.Join("ProgramFiles", "bilibili"),
		"bilibili",
		"Bilibili",
		filepath.Join("Software", "bilibili"),
		filepath.Join("Apps", "bilibili"),
	}
	for _, root := range fixedDriveRoots() {
		for _, sub := range subDirs {
			if hit := findBiliExeInDir(filepath.Join(root, sub)); hit != "" {
				return hit
			}
		}
	}

	// 3. Native Win32 Registry lookup (Uninstall keys across 64-bit & 32-bit views, HKLM & HKCU)
	type regTarget struct {
		root   syscall.Handle
		access uint32
	}
	targets := []regTarget{
		{syscall.HKEY_LOCAL_MACHINE, syscall.KEY_READ | keyWOW6464Key},
		{syscall.HKEY_LOCAL_MACHINE, syscall.KEY_READ | keyWOW6432Key},
		{syscall.HKEY_CURRENT_USER, syscall.KEY_READ | keyWOW6464Key},
		{syscall.HKEY_CURRENT_USER, syscall.KEY_READ | keyWOW6432Key},
	}
	for _, t := range targets {
		if hit := searchUninstallKey(t.root, t.access); hit != "" {
			return hit
		}
	}

	// 4. App Paths, bilibili:// protocol handler & Windows MuiCache
	for _, root := range []syscall.Handle{syscall.HKEY_CURRENT_USER, syscall.HKEY_LOCAL_MACHINE} {
		for _, exe := range windowsBiliExeNames {
			if v, ok := regReadString(root, `Software\Microsoft\Windows\CurrentVersion\App Paths\`+exe, "", syscall.KEY_READ); ok {
				if hit := resolveCandidatePath(v); hit != "" {
					return hit
				}
			}
		}
		if v, ok := regReadString(root, `Software\Classes\bilibili\shell\open\command`, "", syscall.KEY_READ); ok {
			if hit := resolveCandidatePath(v); hit != "" {
				return hit
			}
		}
	}
	if v, ok := regReadString(syscall.HKEY_CLASSES_ROOT, `bilibili\shell\open\command`, "", syscall.KEY_READ); ok {
		if hit := resolveCandidatePath(v); hit != "" {
			return hit
		}
	}
	if hit := searchMuiCache(); hit != "" {
		return hit
	}

	// 5. Currently running Bilibili process path (covers portable installs)
	if hit := detectRunningWindowsBiliPath(); hit != "" {
		return hit
	}

	// 6. Start Menu & Desktop shortcuts (.lnk)
	if hit := detectFromWindowsShortcuts(); hit != "" {
		return hit
	}

	return ""
}

func matchBiliExeName(name string, extraExeNames ...string) bool {
	if name == "" || isUninstallerName(name) {
		return false
	}
	for _, known := range windowsBiliExeNames {
		if strings.EqualFold(name, known) {
			return true
		}
	}
	for _, extra := range extraExeNames {
		if extra != "" && strings.EqualFold(name, filepath.Base(extra)) {
			return true
		}
	}
	return false
}

func findWindowsBiliPIDs(extraExeNames ...string) []uint32 {
	snap, err := syscall.CreateToolhelp32Snapshot(syscall.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil
	}
	defer syscall.CloseHandle(snap)

	selfPID := uint32(os.Getpid())
	var entry syscall.ProcessEntry32
	entry.Size = uint32(unsafe.Sizeof(entry))
	if err := syscall.Process32First(snap, &entry); err != nil {
		return nil
	}

	var pids []uint32
	for {
		if entry.ProcessID != selfPID {
			exeName := syscall.UTF16ToString(entry.ExeFile[:])
			if matchBiliExeName(exeName, extraExeNames...) {
				pids = append(pids, entry.ProcessID)
			}
		}
		if err := syscall.Process32Next(snap, &entry); err != nil {
			break
		}
	}
	return pids
}

func isWindowsBiliRunning(extraExeNames ...string) bool {
	return len(findWindowsBiliPIDs(extraExeNames...)) > 0
}

func postCloseToPIDs(pids []uint32) {
	pidSet := make(map[uint32]bool, len(pids))
	for _, pid := range pids {
		pidSet[pid] = true
	}
	cb := syscall.NewCallback(func(hwnd uintptr, lparam uintptr) uintptr {
		var wpid uint32
		_, _, _ = procGetWindowThreadProcessId.Call(hwnd, uintptr(unsafe.Pointer(&wpid)))
		if pidSet[wpid] {
			_, _, _ = procPostMessageW.Call(hwnd, wmClose, 0, 0)
		}
		return 1
	})
	_, _, _ = procEnumWindows.Call(cb, 0)
}

func quitWindowsBili(extraExeNames ...string) error {
	pids := findWindowsBiliPIDs(extraExeNames...)
	if len(pids) == 0 {
		return nil
	}
	// First request graceful shutdown via WM_CLOSE
	postCloseToPIDs(pids)
	deadline := time.Now().Add(1500 * time.Millisecond)
	for time.Now().Before(deadline) {
		if !isWindowsBiliRunning(extraExeNames...) {
			// Give Electron/Windows time to release SingletonLock & pipes
			time.Sleep(500 * time.Millisecond)
			return nil
		}
		time.Sleep(150 * time.Millisecond)
	}

	// Force terminate remaining renderer/main processes (repeat up to 3 rounds in case relauncher spawns)
	var accessDenied bool
	for round := 0; round < 3; round++ {
		rem := findWindowsBiliPIDs(extraExeNames...)
		if len(rem) == 0 {
			time.Sleep(500 * time.Millisecond)
			return nil
		}
		for _, pid := range rem {
			h, err := syscall.OpenProcess(processTerminate, false, pid)
			if err != nil {
				if err == syscall.ERROR_ACCESS_DENIED {
					accessDenied = true
				}
				continue
			}
			_ = syscall.TerminateProcess(h, 0)
			_ = syscall.CloseHandle(h)
		}
		waitDeadline := time.Now().Add(1500 * time.Millisecond)
		for time.Now().Before(waitDeadline) {
			if !isWindowsBiliRunning(extraExeNames...) {
				time.Sleep(500 * time.Millisecond)
				return nil
			}
			time.Sleep(150 * time.Millisecond)
		}
	}

	if isWindowsBiliRunning(extraExeNames...) {
		if accessDenied {
			return fmt.Errorf("无法关闭已运行的哔哩哔哩进程（权限不足，客户端可能以管理员权限运行）。请先在右下角托盘完全退出哔哩哔哩后重试，或以管理员身份运行本程序")
		}
		return fmt.Errorf("无法完全结束已运行的哔哩哔哩进程，请先手动退出哔哩哔哩（含系统托盘图标）后重试")
	}
	time.Sleep(500 * time.Millisecond)
	return nil
}

func windowsDesktopDir() string {
	if v, ok := regReadString(
		syscall.HKEY_CURRENT_USER,
		`Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders`,
		"Desktop",
		syscall.KEY_READ,
	); ok {
		v = strings.TrimSpace(expandWindowsEnv(v))
		if v != "" && fileExists(v) {
			return v
		}
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Desktop")
}

var (
	clsidShellLink = [16]byte{0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46}
	iidIShellLinkW = [16]byte{0xF9, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46}
	iidPersistFile = [16]byte{0x0B, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46}
)

type comVTable struct {
	methods [24]uintptr
}

type comObject struct {
	vtbl *comVTable
}

func comRelease(obj *comObject) {
	if obj != nil && obj.vtbl != nil {
		_, _, _ = syscall.SyscallN(obj.vtbl.methods[2], uintptr(unsafe.Pointer(obj)))
	}
}

func isHRFailure(hr uintptr) bool {
	return int32(uint32(hr)) < 0
}

// createWindowsShortcutFile creates a .lnk file directly via standard Win32 COM
// IShellLinkW + IPersistFile without invoking PowerShell or WScript.
func createWindowsShortcutFile(lnkPath, targetPath, args, workDir, iconPath, desc string) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	hr, _, _ := procCoInitializeEx.Call(0, coinitApartmentThreaded)
	if !isHRFailure(hr) {
		defer procCoUninitialize.Call()
	} else if uint32(hr) != rpcEChangedMode {
		return fmt.Errorf("CoInitializeEx 失败 (0x%08x)", uint32(hr))
	}

	var shellLink *comObject
	hr, _, _ = procCoCreateInstance.Call(
		uintptr(unsafe.Pointer(&clsidShellLink[0])),
		0,
		clsctxInprocServer,
		uintptr(unsafe.Pointer(&iidIShellLinkW[0])),
		uintptr(unsafe.Pointer(&shellLink)),
	)
	if isHRFailure(hr) || shellLink == nil {
		return fmt.Errorf("CoCreateInstance(IShellLinkW) 失败 (0x%08x)", uint32(hr))
	}
	defer comRelease(shellLink)

	setStr := func(vtableIdx int, s string) error {
		ptr, err := syscall.UTF16PtrFromString(s)
		if err != nil {
			return err
		}
		r, _, _ := syscall.SyscallN(shellLink.vtbl.methods[vtableIdx], uintptr(unsafe.Pointer(shellLink)), uintptr(unsafe.Pointer(ptr)))
		if isHRFailure(r) {
			return fmt.Errorf("IShellLinkW[%d] 失败 (0x%08x)", vtableIdx, uint32(r))
		}
		return nil
	}

	if err := setStr(20, targetPath); err != nil {
		return err
	}
	if args != "" {
		if err := setStr(11, args); err != nil {
			return err
		}
	}
	if workDir != "" {
		if err := setStr(9, workDir); err != nil {
			return err
		}
	}
	if desc != "" {
		if err := setStr(7, desc); err != nil {
			return err
		}
	}
	if iconPath != "" {
		iconPtr, err := syscall.UTF16PtrFromString(iconPath)
		if err != nil {
			return err
		}
		r, _, _ := syscall.SyscallN(shellLink.vtbl.methods[17], uintptr(unsafe.Pointer(shellLink)), uintptr(unsafe.Pointer(iconPtr)), 0)
		if isHRFailure(r) {
			return fmt.Errorf("IShellLinkW.SetIconLocation 失败 (0x%08x)", uint32(r))
		}
	}

	var persistFile *comObject
	hr, _, _ = syscall.SyscallN(
		shellLink.vtbl.methods[0],
		uintptr(unsafe.Pointer(shellLink)),
		uintptr(unsafe.Pointer(&iidPersistFile[0])),
		uintptr(unsafe.Pointer(&persistFile)),
	)
	if isHRFailure(hr) || persistFile == nil {
		return fmt.Errorf("QueryInterface(IPersistFile) 失败 (0x%08x)", uint32(hr))
	}
	defer comRelease(persistFile)

	lnkPtr, err := syscall.UTF16PtrFromString(lnkPath)
	if err != nil {
		return err
	}
	hr, _, _ = syscall.SyscallN(persistFile.vtbl.methods[6], uintptr(unsafe.Pointer(persistFile)), uintptr(unsafe.Pointer(lnkPtr)), 1)
	if isHRFailure(hr) {
		return fmt.Errorf("IPersistFile.Save 失败 (0x%08x)", uint32(hr))
	}
	return nil
}

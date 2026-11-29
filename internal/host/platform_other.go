//go:build !windows

package host

import (
	"os"
	"os/exec"
	"path/filepath"
)

func hideCmdWindow(_ *exec.Cmd) {}

func HasConsole() bool {
	return true
}

func ShowErrorDialog(_, _ string) {}

func PromptForBiliBinary() string {
	return ""
}

func AcquireSingleInstance(_ int) (func(), bool) {
	return func() {}, false
}

func FocusRunningBiliWindow(_ ...string) {}

func detectWindowsBiliPath() string {
	return ""
}

func isWindowsBiliRunning(_ ...string) bool {
	return false
}

func quitWindowsBili(_ ...string) error {
	return nil
}

func windowsDesktopDir() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Desktop")
}

func encodePowerShellUTF16Base64(_ string) string {
	return ""
}

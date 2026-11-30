//go:build !windows

package host

import (
	"errors"
	"os"
	"path/filepath"
)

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

func createWindowsShortcutFile(_, _, _, _, _, _ string) error {
	return errors.New("windows shortcut creation is only supported on windows")
}

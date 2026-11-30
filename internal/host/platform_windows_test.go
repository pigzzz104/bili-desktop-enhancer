//go:build windows

package host

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unsafe"
)

func TestOpenFileNameStructSize(t *testing.T) {
	if unsafe.Sizeof(uintptr(0)) == 8 {
		if got := unsafe.Sizeof(openFileNameW{}); got != 152 {
			t.Fatalf("sizeof(openFileNameW) on amd64 = %d, want 152", got)
		}
	}
}

func TestResolveCandidatePathWithSpaces(t *testing.T) {
	tmp := filepath.Join(t.TempDir(), "Program Files", "bilibili")
	if err := os.MkdirAll(tmp, 0o755); err != nil {
		t.Fatal(err)
	}
	biliExe := filepath.Join(tmp, "哔哩哔哩.exe")
	if err := os.WriteFile(biliExe, []byte("stub"), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, raw := range []string{
		biliExe + ".FriendlyAppName",
		filepath.Join(tmp, "卸载哔哩哔哩.exe") + " /S",
		`"` + filepath.Join(tmp, "uninstallerIcon.ico") + `",0`,
	} {
		got := resolveCandidatePath(raw)
		if !strings.EqualFold(got, biliExe) {
			t.Errorf("resolveCandidatePath(%q) = %q, want %q", raw, got, biliExe)
		}
	}
}

func TestFixedDriveRoots(t *testing.T) {
	roots := fixedDriveRoots()
	if len(roots) == 0 {
		t.Fatal("expected at least one fixed drive root")
	}
}

func TestResolveCandidatePathAndDir(t *testing.T) {
	tmp := t.TempDir()
	biliExe := filepath.Join(tmp, "哔哩哔哩.exe")
	uninstExe := filepath.Join(tmp, "卸载哔哩哔哩.exe")
	iconFile := filepath.Join(tmp, "uninstallerIcon.ico")
	for _, f := range []string{biliExe, uninstExe, iconFile} {
		if err := os.WriteFile(f, []byte("stub"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	cases := []string{
		tmp,
		biliExe,
		`"` + uninstExe + `" /S`,
		iconFile,
		iconFile + ",0",
		`"` + biliExe + `" --arg`,
	}
	for _, c := range cases {
		got := resolveCandidatePath(c)
		if !strings.EqualFold(got, biliExe) {
			t.Errorf("resolveCandidatePath(%q) = %q, want %q", c, got, biliExe)
		}
	}
}

func TestMatchBiliExeName(t *testing.T) {
	if !matchBiliExeName("哔哩哔哩.exe") {
		t.Fatal("expected 哔哩哔哩.exe to match")
	}
	if !matchBiliExeName("Bilibili.exe") {
		t.Fatal("expected Bilibili.exe to match")
	}
	if matchBiliExeName("卸载哔哩哔哩.exe") {
		t.Fatal("uninstaller must not match")
	}
	if matchBiliExeName("notepad.exe") {
		t.Fatal("notepad.exe must not match")
	}
}

func TestComGUIDSizes(t *testing.T) {
	if len(clsidShellLink) != 16 || len(iidIShellLinkW) != 16 || len(iidPersistFile) != 16 {
		t.Fatal("invalid COM GUID length")
	}
}

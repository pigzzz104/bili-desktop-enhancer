//go:build windows

package host

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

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

func TestEncodePowerShellUTF16Base64(t *testing.T) {
	encoded := encodePowerShellUTF16Base64("哔哩哔哩")
	if encoded == "" {
		t.Fatal("expected non-empty base64")
	}
}

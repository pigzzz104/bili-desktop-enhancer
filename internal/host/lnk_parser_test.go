package host

import (
	"bytes"
	"encoding/binary"
	"testing"
	"unicode/utf16"
)

func buildTestLnkUnicode(target string) []byte {
	var buf bytes.Buffer
	header := make([]byte, lnkHeaderSize)
	binary.LittleEndian.PutUint32(header[0:4], lnkHeaderSize)
	copy(header[4:20], lnkCLSID)
	binary.LittleEndian.PutUint32(header[20:24], lnkFlagHasLinkInfo|lnkFlagIsUnicode)
	buf.Write(header)

	u16 := utf16.Encode([]rune(target + "\x00"))
	u16Bytes := make([]byte, len(u16)*2)
	for i, v := range u16 {
		binary.LittleEndian.PutUint16(u16Bytes[i*2:i*2+2], v)
	}
	ansiBytes := []byte("C:\\fallback.exe\x00")

	infoHeaderSize := uint32(0x24)
	ansiOff := infoHeaderSize
	suffixOff := ansiOff + uint32(len(ansiBytes))
	u16Off := suffixOff + 1
	u16SuffixOff := u16Off + uint32(len(u16Bytes))
	infoSize := u16SuffixOff + 2

	info := make([]byte, infoSize)
	binary.LittleEndian.PutUint32(info[0:4], infoSize)
	binary.LittleEndian.PutUint32(info[4:8], infoHeaderSize)
	binary.LittleEndian.PutUint32(info[8:12], lnkInfoFlagLocalBase)
	binary.LittleEndian.PutUint32(info[16:20], ansiOff)
	binary.LittleEndian.PutUint32(info[24:28], suffixOff)
	binary.LittleEndian.PutUint32(info[28:32], u16Off)
	binary.LittleEndian.PutUint32(info[32:36], u16SuffixOff)
	copy(info[ansiOff:], ansiBytes)
	copy(info[u16Off:], u16Bytes)
	buf.Write(info)
	return buf.Bytes()
}

func TestParseLnkBytesUnicode(t *testing.T) {
	want := `D:\Program Files\bilibili\哔哩哔哩.exe`
	got := parseLnkBytes(buildTestLnkUnicode(want), `C:\Users\demo\Desktop`)
	if got != want {
		t.Fatalf("parseLnkBytes = %q, want %q", got, want)
	}
}

func TestParseLnkBytesInvalid(t *testing.T) {
	if got := parseLnkBytes([]byte("not-a-lnk"), ""); got != "" {
		t.Fatalf("expected empty string for invalid lnk, got %q", got)
	}
}

package host

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf16"
)

const (
	lnkHeaderSize         = 0x4C
	lnkFlagHasIDList      = 1 << 0
	lnkFlagHasLinkInfo    = 1 << 1
	lnkFlagHasName        = 1 << 2
	lnkFlagHasRelPath     = 1 << 3
	lnkFlagHasWorkingDir  = 1 << 4
	lnkFlagIsUnicode      = 1 << 7
	lnkInfoFlagLocalBase  = 1 << 0
	lnkEnvDataBlockSig    = 0xA0000001
)

var lnkCLSID = []byte{
	0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00,
	0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46,
}

// ParseLnkTarget parses a Windows .lnk (MS-SHLLINK) file in pure Go without
// spawning PowerShell or external processes, returning the target executable path.
func ParseLnkTarget(path string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return parseLnkBytes(data, filepath.Dir(path))
}

func parseLnkBytes(data []byte, lnkDir string) string {
	if len(data) < lnkHeaderSize {
		return ""
	}
	if binary.LittleEndian.Uint32(data[0:4]) != lnkHeaderSize {
		return ""
	}
	if !bytes.Equal(data[4:20], lnkCLSID) {
		return ""
	}

	flags := binary.LittleEndian.Uint32(data[20:24])
	pos := lnkHeaderSize

	if (flags & lnkFlagHasIDList) != 0 {
		if pos+2 > len(data) {
			return ""
		}
		idListSize := int(binary.LittleEndian.Uint16(data[pos : pos+2]))
		pos += 2 + idListSize
		if pos > len(data) {
			return ""
		}
	}

	var localTarget string
	if (flags & lnkFlagHasLinkInfo) != 0 {
		if pos+4 > len(data) {
			return ""
		}
		infoSize := int(binary.LittleEndian.Uint32(data[pos : pos+4]))
		if infoSize < 28 || pos+infoSize > len(data) {
			return ""
		}
		localTarget = parseLinkInfo(data[pos : pos+infoSize])
		pos += infoSize
	}

	isUnicode := (flags & lnkFlagIsUnicode) != 0
	readCountedStr := func() string {
		if pos+2 > len(data) {
			pos = len(data)
			return ""
		}
		n := int(binary.LittleEndian.Uint16(data[pos : pos+2]))
		pos += 2
		if isUnicode {
			byteLen := n * 2
			if pos+byteLen > len(data) {
				pos = len(data)
				return ""
			}
			s := decodeUTF16LE(data[pos : pos+byteLen])
			pos += byteLen
			return s
		}
		if pos+n > len(data) {
			pos = len(data)
			return ""
		}
		s := string(data[pos : pos+n])
		pos += n
		return s
	}

	var relPath, workDir string
	if (flags & lnkFlagHasName) != 0 {
		_ = readCountedStr()
	}
	if (flags & lnkFlagHasRelPath) != 0 {
		relPath = strings.TrimSpace(readCountedStr())
	}
	if (flags & lnkFlagHasWorkingDir) != 0 {
		workDir = strings.TrimSpace(readCountedStr())
	}

	if localTarget != "" {
		return localTarget
	}

	if envTarget := parseEnvExtraBlock(data[pos:]); envTarget != "" {
		return envTarget
	}

	if relPath != "" {
		if lnkDir != "" {
			return filepath.Clean(filepath.Join(lnkDir, relPath))
		}
		if workDir != "" {
			return filepath.Clean(filepath.Join(workDir, relPath))
		}
		return relPath
	}
	return ""
}

func parseLinkInfo(block []byte) string {
	if len(block) < 28 {
		return ""
	}
	headerSize := int(binary.LittleEndian.Uint32(block[4:8]))
	infoFlags := binary.LittleEndian.Uint32(block[8:12])
	if (infoFlags & lnkInfoFlagLocalBase) == 0 {
		return ""
	}

	if headerSize >= 0x24 && len(block) >= 36 {
		baseOffU := int(binary.LittleEndian.Uint32(block[28:32]))
		suffixOffU := int(binary.LittleEndian.Uint32(block[32:36]))
		if baseOffU > 0 && baseOffU < len(block) {
			base := readNullTermUTF16LE(block[baseOffU:])
			suffix := ""
			if suffixOffU > 0 && suffixOffU < len(block) {
				suffix = readNullTermUTF16LE(block[suffixOffU:])
			}
			if res := strings.TrimSpace(base + suffix); res != "" {
				return res
			}
		}
	}

	baseOff := int(binary.LittleEndian.Uint32(block[16:20]))
	suffixOff := int(binary.LittleEndian.Uint32(block[24:28]))
	if baseOff > 0 && baseOff < len(block) {
		base := readNullTermANSI(block[baseOff:])
		suffix := ""
		if suffixOff > 0 && suffixOff < len(block) {
			suffix = readNullTermANSI(block[suffixOff:])
		}
		return strings.TrimSpace(base + suffix)
	}
	return ""
}

func parseEnvExtraBlock(extra []byte) string {
	pos := 0
	for pos+4 <= len(extra) {
		blockSize := int(binary.LittleEndian.Uint32(extra[pos : pos+4]))
		if blockSize < 4 || pos+blockSize > len(extra) {
			break
		}
		if blockSize >= 788 && binary.LittleEndian.Uint32(extra[pos+4:pos+8]) == lnkEnvDataBlockSig {
			targetU := readNullTermUTF16LE(extra[pos+268 : pos+788])
			if strings.TrimSpace(targetU) != "" {
				return strings.TrimSpace(targetU)
			}
			targetA := readNullTermANSI(extra[pos+8 : pos+268])
			if strings.TrimSpace(targetA) != "" {
				return strings.TrimSpace(targetA)
			}
		}
		pos += blockSize
	}
	return ""
}

func decodeUTF16LE(b []byte) string {
	n := len(b) / 2
	u16 := make([]uint16, n)
	for i := 0; i < n; i++ {
		u16[i] = binary.LittleEndian.Uint16(b[i*2 : i*2+2])
	}
	return string(utf16.Decode(u16))
}

func readNullTermUTF16LE(b []byte) string {
	var u16 []uint16
	for i := 0; i+1 < len(b); i += 2 {
		v := binary.LittleEndian.Uint16(b[i : i+2])
		if v == 0 {
			break
		}
		u16 = append(u16, v)
	}
	return string(utf16.Decode(u16))
}

func readNullTermANSI(b []byte) string {
	if idx := bytes.IndexByte(b, 0); idx >= 0 {
		return string(b[:idx])
	}
	return string(b)
}

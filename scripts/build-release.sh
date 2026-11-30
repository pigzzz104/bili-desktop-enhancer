#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="${1:-v1.2.0}"
OUT_DIR="dist"
STAGE_DIR="$OUT_DIR/dmg-stage"
APP_NAME="哔哩哔哩 (增强).app"
APP_PATH="$STAGE_DIR/$APP_NAME"

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

echo "Building Bili Desktop Enhancer ${VERSION}..."

# 1. 编译 macOS arm64 + amd64 并合并为 Universal 通用二进制
CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags "-s -w" -o "$OUT_DIR/.bin-arm64" .
CGO_ENABLED=0 GOOS=darwin GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o "$OUT_DIR/.bin-amd64" .

mkdir -p "$APP_PATH/Contents/MacOS" "$APP_PATH/Contents/Resources"
lipo -create "$OUT_DIR/.bin-arm64" "$OUT_DIR/.bin-amd64" -output "$APP_PATH/Contents/MacOS/bili-enhancer"
chmod +x "$APP_PATH/Contents/MacOS/bili-enhancer"
rm -f "$OUT_DIR/.bin-arm64" "$OUT_DIR/.bin-amd64"

# 2. 生成简洁原创 macOS 应用图标 (icon.icns)
ICONSET="$OUT_DIR/.AppIcon.iconset"
mkdir -p "$ICONSET"
python3 - "$ICONSET" <<'PY'
import os, sys, zlib, struct, math

iconset = sys.argv[1]

def write_png(path, size):
    w = h = size
    rows = []
    r_corner = size * 0.22
    cx = cy = (size - 1) / 2.0
    half = size / 2.0
    # 渐变粉红底 (#fb7299 -> #e0527b) + 白色居中极简滑块图标
    for y in range(h):
        row = bytearray([0])
        for x in range(w):
            dx = max(abs(x - cx) - (half - r_corner), 0.0)
            dy = max(abs(y - cy) - (half - r_corner), 0.0)
            dist = math.hypot(dx, dy) - r_corner
            if dist > 0.7:
                row.extend((0, 0, 0, 0))
                continue
            alpha = int(max(0.0, min(1.0, 0.7 - dist)) * 255)
            t = y / max(1, h - 1)
            r = int(251 + (224 - 251) * t)
            g = int(114 + (78 - 114) * t)
            b = int(153 + (123 - 153) * t)

            # 归一化坐标 [-1, 1] 绘制两条原生滑块
            nx = (x - cx) / half
            ny = (y - cy) / half
            on_icon = False
            # 顶部滑轨与圆点
            if abs(ny + 0.24) < 0.055 and abs(nx) < 0.48:
                on_icon = True
            if math.hypot(nx + 0.16, ny + 0.24) < 0.145:
                on_icon = True
            # 底部滑轨与圆点
            if abs(ny - 0.24) < 0.055 and abs(nx) < 0.48:
                on_icon = True
            if math.hypot(nx - 0.16, ny - 0.24) < 0.145:
                on_icon = True

            if on_icon:
                r, g, b = 255, 255, 255
            row.extend((r, g, b, alpha))
        rows.append(bytes(row))

    raw = b"".join(rows)
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)

for s in (16, 32, 128, 256, 512):
    write_png(os.path.join(iconset, f"icon_{s}x{s}.png"), s)
    write_png(os.path.join(iconset, f"icon_{s}x{s}@2x.png"), s * 2)
PY
iconutil -c icns "$ICONSET" -o "$APP_PATH/Contents/Resources/icon.icns"
rm -rf "$ICONSET"

# 3. 写入 Info.plist 并自签 .app
cat > "$APP_PATH/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>bili-enhancer</string>
  <key>CFBundleIdentifier</key>
  <string>com.bili.desktop.enhancer.app</string>
  <key>CFBundleName</key>
  <string>哔哩哔哩 (增强)</string>
  <key>CFBundleDisplayName</key>
  <string>哔哩哔哩 (增强)</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${VERSION#v}</string>
  <key>CFBundleIconFile</key>
  <string>icon.icns</string>
  <key>LSMinimumSystemVersion</key>
  <string>11.0</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
EOF

xattr -cr "$APP_PATH" 2>/dev/null || true
codesign --force --deep --sign - "$APP_PATH"
codesign --verify --deep --strict "$APP_PATH"

# 4. 打包拖拽式 DMG（含 Applications 快捷方式）
ln -s /Applications "$STAGE_DIR/Applications"
hdiutil create -volname "Bili Enhancer ${VERSION}" -srcfolder "$STAGE_DIR" -ov -format UDZO "$OUT_DIR/Bili-Enhancer-macos-universal.dmg" >/dev/null
rm -rf "$STAGE_DIR"

# 5. 生成标准 Windows PE 资源（图标 / 版本信息 / asInvoker Manifest）并编译 Windows x64（保留符号以降低 Defender 误报）
trap 'rm -f rsrc_windows_amd64.syso' EXIT
python3 scripts/gen-win-syso.py --version "${VERSION#v}" --output rsrc_windows_amd64.syso
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-H=windowsgui" -o "$OUT_DIR/Bili-Enhancer-windows-amd64.exe" .
rm -f rsrc_windows_amd64.syso
python3 scripts/gen-win-syso.py --verify-pe "$OUT_DIR/Bili-Enhancer-windows-amd64.exe"

(cd "$OUT_DIR" && shasum -a 256 Bili-Enhancer-* > SHA256SUMS.txt)
ls -lh "$OUT_DIR"
cat "$OUT_DIR/SHA256SUMS.txt"

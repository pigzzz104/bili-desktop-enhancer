$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

New-Item -ItemType Directory -Force -Path "dist" | Out-Null

$env:CGO_ENABLED = "0"
$env:GOOS = "windows"
$env:GOARCH = "amd64"

$py = Get-Command python3 -ErrorAction SilentlyContinue
if (-not $py) { $py = Get-Command python -ErrorAction SilentlyContinue }

try {
  if ($py) {
    & $py.Source scripts\gen-win-syso.py --version "1.2.0" --output "rsrc_windows_amd64.syso"
  }
  go build -trimpath -ldflags "-H=windowsgui" -o "dist\Bili-Enhancer-windows-amd64.exe" .
  if ($py) {
    & $py.Source scripts\gen-win-syso.py --verify-pe "dist\Bili-Enhancer-windows-amd64.exe"
  }
} finally {
  Remove-Item -Force -ErrorAction SilentlyContinue "rsrc_windows_amd64.syso"
}
Get-Item "dist\Bili-Enhancer-windows-amd64.exe" | Select-Object Name, Length, LastWriteTime

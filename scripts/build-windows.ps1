$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

New-Item -ItemType Directory -Force -Path "dist" | Out-Null

$env:CGO_ENABLED = "0"
$env:GOOS = "windows"
$env:GOARCH = "amd64"

go build -trimpath -ldflags "-s -w -H=windowsgui" -o "dist\Bili-Enhancer-windows-amd64.exe" .
Get-Item "dist\Bili-Enhancer-windows-amd64.exe" | Select-Object Name, Length, LastWriteTime

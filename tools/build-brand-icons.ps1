# Backwards-compatible entry point for the XC relief renderer.
$ErrorActionPreference = "Stop"
Push-Location (Join-Path $PSScriptRoot "..")
try {
    python tools/brand.py
    if ($LASTEXITCODE -ne 0) { throw "XC icon generation failed" }
} finally {
    Pop-Location
}

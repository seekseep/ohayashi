# Starts the app in development mode (Rust GNU toolchain + WinLibs MinGW).
# -DebugPort opens the WebView2 remote debugging port on this PC only, for automated checks.
param([int]$DebugPort = 0)
$mingw = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Directory -Filter 'BrechtSanders.WinLibs.POSIX.UCRT*' | Select-Object -First 1
$env:PATH = "$env:USERPROFILE\.cargo\bin;$($mingw.FullName)\mingw64\bin;$env:PATH"
if ($DebugPort) { $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$DebugPort" }
Set-Location "$PSScriptRoot\.."
npm.cmd run tauri dev

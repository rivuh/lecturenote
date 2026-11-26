# Lecture Notes launcher (Windows)
#   Serves the app at http://127.0.0.1:8765 on this computer only and opens it in Chrome or Edge.
#   Choose where study notes are made (Ollama, LM Studio, or a cloud provider) in the app's Settings.

$AppPort = 8765   # keep this the same: your saved lectures belong to this address

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$url  = "http://127.0.0.1:$AppPort"

function Test-Up($u) {
  try { Invoke-WebRequest $u -UseBasicParsing -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}

# Find a real Python (Windows has a "python" shortcut that only opens the Microsoft Store)
$python = $null
foreach ($name in @("python", "py", "python3")) {
  $cmd = Get-Command $name -ErrorAction SilentlyContinue
  if ($cmd) {
    try { & $cmd.Source --version *> $null; if ($LASTEXITCODE -eq 0) { $python = $cmd; break } } catch {}
  }
}

$server = $null
if (Test-Up $url) {
  Write-Host "The app is already running at $url"
} elseif (-not $python) {
  Write-Host "Python isn't installed. Install it from https://www.python.org (tick 'Add python.exe to PATH'), then run start.bat again." -ForegroundColor Red
  Read-Host "Press Enter to close"; exit 1
} else {
  Write-Host "Serving the app at $url"
  $server = Start-Process $python.Source -PassThru -WindowStyle Hidden -ArgumentList @("`"$here\serve.py`"", $AppPort)
  for ($i = 0; $i -lt 10 -and -not (Test-Up $url); $i++) { Start-Sleep -Milliseconds 300 }
  if (-not (Test-Up $url)) { Write-Host "The app server didn't start. Is another program using port $AppPort?" -ForegroundColor Red }
}

# Live transcription only works in Chrome or Edge, so use Edge if the default browser is something else
$progId = (Get-ItemProperty "HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice" -ErrorAction SilentlyContinue).ProgId
if ($progId -match "Chrome|MSEdge") { Start-Process $url }
else { try { Start-Process msedge -ArgumentList $url } catch { Start-Process $url } }

Write-Host ""
if (Test-Up "http://127.0.0.1:11434/api/version") {
  Write-Host "Ollama is running on this computer." -ForegroundColor Green
} else {
  Write-Host "Ollama isn't running. That's fine if you make notes with LM Studio or a cloud provider; otherwise start Ollama." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Lecture Notes is running. Leave this window open during class." -ForegroundColor Green
Read-Host "Press Enter here to shut it down"

if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }

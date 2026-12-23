# Configure persistent Windows environment variables and background logon startup
# so local Ollama runs automatically for Chrome extensions without Antigravity open.

$vars = @{
  OLLAMA_ORIGINS           = '*'
  OLLAMA_FLASH_ATTENTION   = '1'
  OLLAMA_KV_CACHE_TYPE     = 'q8_0'
  OLLAMA_KEEP_ALIVE        = '30m'
  OLLAMA_NUM_PARALLEL      = '1'
  OLLAMA_MAX_LOADED_MODELS = '1'
  OLLAMA_GPU_OVERHEAD      = '134217728'
  LLAMA_ARG_FIT            = 'on'
}

foreach ($entry in $vars.GetEnumerator()) {
  [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, 'User')
  Set-Item -Path "Env:$($entry.Key)" -Value $entry.Value
}

Write-Output 'Configured persistent Windows User environment variables for Ollama.'

Get-Process -Name 'ollama*' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

$ollamaCli = (Get-Command ollama -ErrorAction SilentlyContinue).Source
if (-not $ollamaCli) {
  $ollamaCli = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
}

if (-not (Test-Path $ollamaCli)) {
  Write-Error "Ollama binary not found at $ollamaCli. Install Ollama from https://ollama.com/download"
  exit 1
}

# Register user-scoped Task Scheduler logon entry so Ollama starts cleanly on reboot/login without any IDE
$taskName = 'UltronOllamaStandalone'
try {
  $action = New-ScheduledTaskAction -Execute $ollamaCli -Argument 'serve'
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
  $settings.Priority = 4
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName $taskName
  Write-Output "Registered and started Windows Scheduled Task '$taskName'."
} catch {
  Write-Warning "Scheduled Task registration skipped ($($_.Exception.Message)); launching detached ollama serve."
  Start-Process -FilePath $ollamaCli -ArgumentList 'serve' -WindowStyle Hidden
}

$ready = $false
for ($i = 0; $i -lt 20; $i++) {
  try {
    $res = Invoke-WebRequest -Uri 'http://127.0.0.1:11434/api/tags' -Headers @{ Origin = 'chrome-extension://ultron' } -UseBasicParsing -TimeoutSec 2
    if ($res.StatusCode -eq 200) { $ready = $true; break }
  } catch {}
  Start-Sleep -Milliseconds 500
}

if ($ready) {
  Write-Output 'OLLAMA_STANDALONE_READY'
} else {
  Write-Error 'Ollama did not answer on http://127.0.0.1:11434 within timeout.'
  exit 1
}

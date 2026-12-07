<#
  Runs Sarvis plan tasks back to back: one fresh Claude Code session per task
  (same effect as /clear + /next), stopping when Claude needs you.
  Shows what Claude is doing live, and logs every session to .claude/logs/run-<time>.jsonl.

  Run from the sarvis folder:
    powershell -ExecutionPolicy Bypass -File .\run-tasks.ps1
    powershell -ExecutionPolicy Bypass -File .\run-tasks.ps1 -MaxTasks 3 -MaxCost 8 -Avd Pixel_8_API_35

  Options:
    -MaxTasks  most task sessions to run before stopping (default 10)
    -MaxTurns  turn cap per session; when hit, a fresh session resumes the task (default 120)
    -MaxCost   stop starting new sessions once the sessions so far add up to this many
               list-price dollars, as Claude Code reports them (default 0 = no cap). On a
               subscription you aren't billed this; it's a gauge of how much usage went in.
    -Model     optional model override, e.g. opus
    -Avd       optional Android emulator name; started automatically if no device is running
               (list yours with: emulator -list-avds)

  Ctrl+C stops it at any time. Every finished task is already committed.
  To read a whole session afterwards: claude --resume <session id>  (just reading uses no usage)
#>
param(
  [int]$MaxTasks = 10,
  [int]$MaxTurns = 120,
  [double]$MaxCost = 0,
  [string]$Model = "",
  [string]$Avd = ""
)

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location $PSScriptRoot

# Logs live in .claude/logs and are kept out of git
$logDir = Join-Path $PSScriptRoot ".claude\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$gitignore = Join-Path $PSScriptRoot ".gitignore"
if (-not (Test-Path $gitignore) -or -not (Select-String -Path $gitignore -Pattern "^\.claude/logs/?$" -Quiet)) {
  Add-Content -Path $gitignore -Value "`n.claude/logs/"
}

$script:totalCost = 0.0

function Finish([string]$msg) {
  Write-Host ""
  Write-Host $msg -ForegroundColor Yellow
  if ($script:totalCost -gt 0) { Write-Host ('Sessions this run added up to about ${0:N2} at list price.' -f $script:totalCost) }
  Write-Host ""
  Write-Host "Recent commits:"
  git log --oneline -n 5
  [console]::Beep(880, 300)
  [console]::Beep(660, 300)
  exit
}

function Shorten([string]$s, [int]$n) {
  if (-not $s) { return "" }
  $s = ($s -replace "\s+", " ").Trim()
  if ($s.Length -gt $n) { return $s.Substring(0, $n) + "..." }
  return $s
}

function Describe-Tool($c) {
  $i = $c.input
  if (-not $i) { return "" }
  $names = $i.PSObject.Properties.Name
  foreach ($k in @("description", "command", "file_path", "path", "pattern", "query", "url", "sql", "name")) {
    if ($names -contains $k -and $i.$k) { return (Shorten ([string]$i.$k) 140) }
  }
  return ""
}

function Show-Event($ev, [datetime]$start) {
  $t = ((Get-Date) - $start).ToString("hh\:mm\:ss")
  if ($ev.type -eq "system" -and $ev.subtype -eq "init") {
    Write-Host "[$t] session $($ev.session_id) ($($ev.model))" -ForegroundColor DarkGray
  }
  elseif ($ev.type -eq "assistant" -and $ev.message -and $ev.message.content) {
    foreach ($c in $ev.message.content) {
      if ($c.type -eq "text" -and $c.text) {
        Write-Host "[$t] $(Shorten $c.text 300)"
      }
      elseif ($c.type -eq "tool_use") {
        Write-Host "[$t]   > $($c.name)  $(Describe-Tool $c)" -ForegroundColor DarkCyan
      }
    }
  }
}

function Ensure-Emulator {
  if (-not $Avd) { return }
  $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA "Android\Sdk" }
  $adb = Join-Path $sdk "platform-tools\adb.exe"
  $emu = Join-Path $sdk "emulator\emulator.exe"
  if (-not (Test-Path $adb) -or -not (Test-Path $emu)) {
    Write-Warning "Couldn't find adb/emulator under $sdk. Skipping emulator start."
    return
  }
  if (& $adb devices | Select-String "\tdevice$") { return }
  Write-Host "Starting emulator $Avd ..."
  Start-Process -FilePath $emu -ArgumentList "-avd", $Avd -WindowStyle Minimized
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 5
    $boot = (& $adb shell getprop sys.boot_completed 2>$null) -join ""
    if ($boot.Trim() -eq "1") { Write-Host "Emulator ready."; return }
  }
  Write-Warning "Emulator didn't finish booting in 5 minutes. Continuing anyway."
}

$claudeArgs = @(
  "-p", "Read .claude/commands/auto-next.md and follow it exactly.",
  "--output-format", "stream-json",
  "--verbose",
  "--max-turns", "$MaxTurns",
  "--permission-mode", "acceptEdits"
)
if ($Model) { $claudeArgs += @("--model", $Model) }

$noProgress = 0

for ($n = 1; $n -le $MaxTasks; $n++) {
  if ($MaxCost -gt 0 -and $script:totalCost -ge $MaxCost) {
    Finish ('Reached the -MaxCost cap of ${0:N2}. Not starting another session.' -f $MaxCost)
  }

  Ensure-Emulator
  $before = (git rev-parse HEAD 2>$null) -join ""
  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
  Write-Host ""
  Write-Host "=== Session $n of $MaxTasks ($stamp) ===" -ForegroundColor Cyan

  # Stream events as they arrive: show a line per message/tool call, and save every raw event
  $logPath = Join-Path $logDir "run-$stamp.jsonl"
  $writer = New-Object System.IO.StreamWriter($logPath, $false, (New-Object System.Text.UTF8Encoding($false)))
  $writer.AutoFlush = $true
  $start = Get-Date
  $script:res = $null

  & claude @claudeArgs | ForEach-Object {
    $line = [string]$_
    $writer.WriteLine($line)
    $ev = $null
    try { $ev = $line | ConvertFrom-Json } catch { }
    if (-not $ev) {
      if ($line.Trim()) { Write-Host $line }
      return
    }
    if ($ev.type -eq "result") { $script:res = $ev } else { Show-Event $ev $start }
  }
  $exitCode = $LASTEXITCODE
  $writer.Close()

  $res = $script:res
  if (-not $res) { Finish "Claude Code ended without a result (exit code $exitCode). Log: $logPath" }

  $text = [string]$res.result
  $cost = 0.0
  if ($res.total_cost_usd) { $cost = [double]$res.total_cost_usd }
  $script:totalCost += $cost

  Write-Host ""
  if ($text) { Write-Host $text }
  Write-Host ""
  Write-Host ('Session: {0} turns, {1:N1} min, about ${2:N2} at list price (${3:N2} so far this run).' -f $res.num_turns, ($res.duration_ms / 60000), $cost, $script:totalCost) -ForegroundColor DarkGray
  Write-Host "Full transcript: claude --resume $($res.session_id)" -ForegroundColor DarkGray

  if ($res.permission_denials -and $res.permission_denials.Count -gt 0) {
    Write-Warning "Claude was blocked from these tools. If they're safe, add allow rules in .claude/settings.json:"
    $res.permission_denials | ForEach-Object { Write-Host "  - $($_.tool_name)" }
  }

  $status = ""
  $detail = ""
  if ($res.subtype -eq "error_max_turns") {
    Write-Host "Session hit $MaxTurns turns. Starting a fresh one to pick up where it stopped."
    $status = "CONTINUE"
  }
  elseif ($res.is_error -or $exitCode -ne 0) {
    Finish "Claude Code stopped with an error (often the usage limit): $text"
  }
  else {
    $m = [regex]::Matches($text, "STATUS:\s*(CONTINUE|NEEDS_INPUT|BLOCKED|DONE)([^\r\n]*)")
    if ($m.Count -eq 0) { Finish "No STATUS line in Claude's reply. Stopping to be safe." }
    $last = $m[$m.Count - 1]
    $status = $last.Groups[1].Value
    $detail = $last.Groups[2].Value.Trim(" -:".ToCharArray())
  }

  $after = (git rev-parse HEAD 2>$null) -join ""
  switch ($status) {
    "CONTINUE" {
      if ($after -eq $before) { $noProgress++ } else { $noProgress = 0 }
      if ($noProgress -ge 2) { Finish "Two sessions in a row made no new commit. Stopping so it doesn't burn usage." }
    }
    "NEEDS_INPUT" { Finish "Claude needs a decision. See 'Waiting on Luka' at the top of docs/PROGRESS.md." }
    "BLOCKED"     { Finish "Blocked: $detail" }
    "DONE"        { Finish "Every task in docs/PLAN.md is ticked." }
  }
}

Finish "Reached the limit of $MaxTasks sessions."
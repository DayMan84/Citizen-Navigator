/**
 * Puts a downloaded version in place once the app has closed, then starts it. Each top-level file or folder of the
 * new version replaces the old one by renaming, so nothing is ever half copied. Anything else in the folder is left
 * alone, and if a step fails every change is undone and the old version starts again.
 */
export const SWAP_SCRIPT = String.raw`param([int]$AppId, [string]$Target, [string]$Source, [string]$Work, [string]$Exe, [string]$Report)
$ErrorActionPreference = 'Stop'
$old = Join-Path $Work 'old'
$done = @()
$problem = $null
try {
  if ($AppId) {
    $app = Get-Process -Id $AppId -ErrorAction SilentlyContinue
    if ($app -and -not $app.WaitForExit(60000)) { throw 'The app did not close.' }
  }
  if (-not (Test-Path -LiteralPath (Join-Path $Source $Exe))) { throw 'The new version is incomplete.' }
  New-Item -ItemType Directory -Force -Path $old | Out-Null
  function Move-Patiently([string]$From, [string]$To) {
    # Windows can hold on to files for a moment after a program closes.
    for ($try = 1; ; $try++) {
      try { Move-Item -LiteralPath $From -Destination $To; return } catch { if ($try -ge 20) { throw }; Start-Sleep -Milliseconds 500 }
    }
  }
  foreach ($item in Get-ChildItem -LiteralPath $Source -Force) {
    $place = Join-Path $Target $item.Name
    $step = @{ Name = $item.Name; Kept = $false; Placed = $false }
    $done += $step
    if (Test-Path -LiteralPath $place) { Move-Patiently $place (Join-Path $old $item.Name); $step.Kept = $true }
    Move-Patiently $item.FullName $place
    $step.Placed = $true
  }
} catch {
  $problem = $_.Exception.Message
  for ($i = $done.Count - 1; $i -ge 0; $i--) {
    $step = $done[$i]
    $place = Join-Path $Target $step.Name
    try {
      if ($step.Placed) { Move-Item -LiteralPath $place -Destination (Join-Path $Source $step.Name) }
      if ($step.Kept) { Move-Item -LiteralPath (Join-Path $old $step.Name) -Destination $place }
    } catch { $problem += ' ' + $_.Exception.Message }
  }
}
if ($problem) { [IO.File]::WriteAllText($Report, $problem) }
Start-Process -FilePath (Join-Path $Target $Exe) -WorkingDirectory $Target
`

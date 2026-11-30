# Installs the Zeva print agent on the counter computer.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-print-agent.ps1
#   powershell ... -File scripts/install-print-agent.ps1 -Remove
#
# It puts a shortcut in this user's Startup folder, so the agent starts at logon
# with no window. Nothing here needs administrator rights — a scheduled task
# does, and this machine refuses one without elevation ("Access is denied").
#
# The agent (deploy/print-agent.js) runs the bridge and the tunnel, restarts
# either if it stops, and tells the site the tunnel's current address; the
# launcher (deploy/print-agent.vbs) restarts the agent if it crashes.

param([switch]$Remove)

$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $PSScriptRoot
$deploy = Join-Path $repo "deploy"
$vbs = Join-Path $deploy "print-agent.vbs"
$startup = [Environment]::GetFolderPath("Startup")
$shortcutPath = Join-Path $startup "Zeva print bridge.lnk"

if ($Remove) {
  if (Test-Path $shortcutPath) { Remove-Item $shortcutPath -Force; Write-Host "Removed $shortcutPath" }
  else { Write-Host "Nothing to remove: $shortcutPath does not exist" }
  Write-Host "The agent itself may still be running; stop it with deploy\start-print.cmd's stop step or by ending wscript.exe."
  return
}

if (-not (Test-Path $vbs)) { throw "print-agent.vbs is missing from $deploy" }
if (-not (Test-Path (Join-Path $deploy ".print-token"))) {
  throw "deploy/.print-token is missing: printing cannot authenticate without it"
}
$node = Join-Path $env:ProgramFiles "nodejs\node.exe"
if (-not (Test-Path $node)) { Write-Warning "node.exe was not found in $env:ProgramFiles\nodejs — the agent needs Node 22 or newer on PATH." }
$cloudflared = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
if (-not (Test-Path $cloudflared)) { Write-Warning "cloudflared.exe was not found at $cloudflared — set CLOUDFLARED to its real path." }

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $env:WINDIR "System32\wscript.exe"
$shortcut.Arguments = '"' + $vbs + '"'
$shortcut.WorkingDirectory = $deploy
$shortcut.WindowStyle = 7
$shortcut.Description = "Keeps the Zeva print bridge and its tunnel running for the website"
$shortcut.Save()

Write-Host "Installed: $shortcutPath"
Write-Host "It starts at the next logon. Starting it now ..."

# A second copy is harmless: the bridge's port is taken, so it exits and the
# launcher leaves it alone.
Start-Process -FilePath "wscript.exe" -ArgumentList ('"' + $vbs + '"') -WindowStyle Hidden -WorkingDirectory $deploy
Start-Sleep -Seconds 12

$log = Join-Path $deploy ".print-agent.log"
if (Test-Path $log) {
  Write-Host ""
  Write-Host "Last lines of $log :"
  Get-Content $log -Tail 12 | ForEach-Object { Write-Host "  $_" }
}
Write-Host ""
Write-Host "Check the whole path:  https://www.zevamandiandgrills.in/api/print"

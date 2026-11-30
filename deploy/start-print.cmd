@echo off
REM ============================================================
REM  Zeva Mandi & Grills - counter printing, visible run
REM
REM  Printing is automatic: the "Zeva print bridge" shortcut in this
REM  user's Startup folder runs print-agent.vbs at logon, with no window
REM  (scripts/install-print-agent.ps1 puts it there). The agent keeps the
REM  bridge (port 8080) and the Cloudflare tunnel running, puts either
REM  back if it stops, and tells the site the tunnel's current address -
REM  so no secret has to be edited when that address changes.
REM
REM  Run this file only when something looks wrong and you want to watch
REM  the log. It asks the hidden agent to stop first, then runs the same
REM  agent here; closing this window stops printing until the next logon,
REM  so start the hidden one again when you are done (log off and on, or
REM  run wscript deploy\print-agent.vbs).
REM ============================================================
setlocal
cd /d "%~dp0"

if not exist ".print-token" (
  echo WARNING: .print-token is missing. A new one will be created,
  echo but the website still has the old password - printing will fail
  echo with "unauthorised" until it is updated.
  node -e "console.log(require('crypto').randomBytes(24).toString('hex'))" > .print-token
)

if not exist ".afrobilling-key" (
  echo WARNING: .afrobilling-key is missing. Accepted website orders will
  echo still print, but no bill will be created in Afrobilling.
  echo Paste the staff API key into that file ^(one line, nothing else^).
)

echo Stopping the hidden agent so this window can take over ...
echo stop> ".print-agent.stop"
timeout /t 6 /nobreak >nul
if exist ".print-agent.stop" del /q ".print-agent.stop"

node print-agent.js

endlocal

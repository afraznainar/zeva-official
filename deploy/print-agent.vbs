' Runs the Zeva print agent with no console window, and puts it back if it dies.
'
' The Startup shortcut made by scripts/install-print-agent.ps1 runs this at
' logon. The agent inside already restarts the bridge and the tunnel; this loop
' is the layer above it, so a crash of the agent process itself does not leave
' the counter unprintable until somebody notices.
'
' Stop it with deploy/start-print.cmd (which asks for a clean stop first) or by
' ending wscript.exe — not by killing node, or it simply starts again.
Option Explicit

Dim shell, fso, here, nodeExe, command, code
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

here = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = here

nodeExe = shell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe")
If Not fso.FileExists(nodeExe) Then nodeExe = "node"

command = """" & nodeExe & """ """ & here & "\print-agent.js"""

Do
  code = shell.Run(command, 0, True)
  ' 0 is a clean stop (a stop request, or a logon/logoff); anything else is a
  ' crash, and printing has to come back on its own.
  If code = 0 Then Exit Do
  WScript.Sleep 10000
Loop

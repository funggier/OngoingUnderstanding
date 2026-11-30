import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import path from "node:path";

test("PowerShell process validation tolerates unavailable paths and uses CIM fallback", {skip:process.platform!=="win32"},()=>{
  const helper=path.resolve("scripts/PluginProcessIdentity.ps1").replaceAll("'","''");
  const script=[
    "$ErrorActionPreference='Stop'",
    ". '"+helper+"'",
    "if($null -ne (Get-PluginCanonicalProcessPath -ImagePath '')){throw 'Empty path must return null'}",
    "$self=Get-Process -Id $PID",
    "$checked=Get-PluginTunnelProcessIdentity -ProcessId $PID -ExpectedPath $self.Path -SkipPrimaryPath",
    "if($checked.State -ne 'owned' -or $checked.Reason -ne 'Win32_Process'){throw ('CIM fallback failed: '+$checked.State)}",
    "$foreign=Get-PluginTunnelProcessIdentity -ProcessId $PID -ExpectedPath (Join-Path $env:SystemRoot 'System32\\notepad.exe')",
    "if($foreign.State -ne 'foreign'){throw 'Unrelated image must not be considered owned'}",
    "$stopped=Get-PluginTunnelProcessIdentity -ProcessId 2147483640 -ExpectedPath $self.Path",
    "if($stopped.State -ne 'stopped'){throw 'Nonexistent PID should be stopped'}",
    "Write-Output 'PROCESS_IDENTITY_PASS'"
  ].join("; ");
  const p=spawnSync("powershell.exe",["-NoLogo","-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-Command",script],{cwd:path.resolve("."),encoding:"utf8",timeout:12000});
  assert.equal(p.status,0,p.stdout+"\n"+p.stderr);
  assert.match(p.stdout,/PROCESS_IDENTITY_PASS/);
});

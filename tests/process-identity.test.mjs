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
    "function Get-CimInstance { throw 'CIM intentionally unavailable in test' }",
    "$native=Get-PluginTunnelProcessIdentity -ProcessId $PID -ExpectedPath $self.Path -SkipPrimaryPath",
    "if($native.State -ne 'owned' -or $native.Reason -ne 'QueryFullProcessImageName'){throw 'Native fallback failed'}",
    "$stopped=Get-PluginTunnelProcessIdentity -ProcessId 2147483640 -ExpectedPath $self.Path",
    "if($stopped.State -ne 'stopped'){throw 'Nonexistent PID should be stopped'}",
    "Write-Output 'PROCESS_IDENTITY_PASS'"
  ].join("; ");
  const p=spawnSync("powershell.exe",["-NoLogo","-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-Command",script],{cwd:path.resolve("."),encoding:"utf8",timeout:12000});
  assert.equal(p.status,0,p.stdout+"\n"+p.stderr);
  assert.match(p.stdout,/PROCESS_IDENTITY_PASS/);
});

test("verified process ancestry rejects stale system PIDs and unknown fresh descendants", {skip:process.platform!=="win32"},()=>{
  const helper=path.resolve("scripts/PluginProcessIdentity.ps1").replaceAll("'","''");
  const script=[
    "$ErrorActionPreference='Stop'",
    ". '"+helper+"'",
    "$now=Get-Date",
    "$old=$now.AddDays(-2)",
    "$f=@(",
    "[pscustomobject]@{ProcessId=3488;ParentProcessId=900;CreationDate=$now;Name='tunnel-client.exe'},",
    "[pscustomobject]@{ProcessId=1020;ParentProcessId=3488;CreationDate=$now.AddSeconds(1);Name='node.exe'},",
    "[pscustomobject]@{ProcessId=1016;ParentProcessId=1020;CreationDate=$old;Name='csrss.exe'},",
    "[pscustomobject]@{ProcessId=1324;ParentProcessId=1020;CreationDate=$old;Name='winlogon.exe'}",
    ")",
    "$children=@(Get-PluginVerifiedDescendants -RootProcessId 3488 -ProcessSnapshot $f)",
    "if($children.Count -ne 1 -or $children[0].ProcessId -ne 1020){throw 'Stale PID chain included unrelated system processes'}",
    "$bad=@($f)+@([pscustomobject]@{ProcessId=5555;ParentProcessId=1020;CreationDate=$now.AddSeconds(2);Name='winlogon.exe'})",
    "$rejected=$false",
    "try{ $null=Get-PluginVerifiedDescendants -RootProcessId 3488 -ProcessSnapshot $bad }catch{$rejected=$true}",
    "if(-not $rejected){throw 'Unexpected newly created system process was not rejected'}",
    "Write-Output 'PROCESS_ANCESTRY_PASS'"
  ].join("\n");
  const result=spawnSync("powershell.exe",["-NoLogo","-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-Command",script],{cwd:path.resolve("."),encoding:"utf8",timeout:12000});
  assert.equal(result.status,0,result.stdout+"\n"+result.stderr);
  assert.match(result.stdout,/PROCESS_ANCESTRY_PASS/);
});

import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";

const root=path.resolve(import.meta.dirname,"..");
test("operator lifecycle preflights termination access and supports consent-based elevation",()=>{
  const stop=fs.readFileSync(path.join(root,"Stop-Plugin.ps1"),"utf8");
  const restart=fs.readFileSync(path.join(root,"Restart-Plugin.ps1"),"utf8");
  const elevation=fs.readFileSync(path.join(root,"scripts/PluginElevation.ps1"),"utf8");
  const deploy=fs.readFileSync(path.join(root,"scripts/Deploy-To-Product.ps1"),"utf8");
  assert.ok(stop.includes("Get-PluginVerifiedDescendants"));
  assert.ok(stop.indexOf("Test-PluginCanTerminateProcess")<stop.indexOf("Invoke-PluginTerminateVerifiedProcess -ProcessId $Id"),"preflight must precede any verified termination");
  assert.ok(stop.includes("Invoke-PluginElevatedOperatorScript -ScriptName 'Stop-Plugin.ps1'"));
  assert.ok(stop.includes("Test-PluginIsElevated"));
  assert.ok(restart.includes("Invoke-PluginElevatedOperatorScript -ScriptName 'Restart-Plugin.ps1'"));
  assert.ok(restart.includes("Test-PluginCanTerminateProcess"));
  assert.ok(elevation.includes("Start-Process -FilePath $Powershell -Verb RunAs"));
  assert.ok(elevation.includes("WaitForExit(120000)"));
  assert.ok(!elevation.includes("-PassThru -Wait"),"must not wait on persistent child tunnel process tree");
  assert.ok(elevation.includes("ValidateSet('Stop-Plugin.ps1','Restart-Plugin.ps1')"));
  assert.ok(elevation.includes("Get-PluginCanTerminateProcess")===false);
  assert.ok(deploy.includes("PluginElevation.ps1"));
});
test("native Windows stop-access probe never stops its subject", {skip:process.platform!=="win32"},()=>{
  const helper=path.join(root,"scripts/PluginElevation.ps1").replaceAll("'","''");
  const script=[
    "$ErrorActionPreference='Stop'",
    ". '"+helper+"'",
    "$self=Test-PluginCanTerminateProcess -ProcessId $PID",
    "if(-not $self){throw 'Access probe denied on self'}",
    "$system=Test-PluginCanTerminateProcess -ProcessId 4",
    "if($system){throw 'Protected system process incorrectly passed'}",
    "$missing=Test-PluginCanTerminateProcess -ProcessId 2147483640",
    "if(-not $missing){throw 'Missing process should not block stop'}",
    "Write-Output 'STOP_RIGHTS_PROBE_PASS'"
  ].join("\n");
  const result=spawnSync("powershell.exe",["-NoLogo","-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-Command",script],{cwd:root,encoding:"utf8",timeout:12000});
  assert.equal(result.status,0,result.stdout+"\n"+result.stderr);
  assert.match(result.stdout,/STOP_RIGHTS_PROBE_PASS/);
});

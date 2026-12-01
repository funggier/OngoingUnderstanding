import {test} from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {spawn, spawnSync} from "node:child_process";

test("native termination only closes a process whose image and creation time match", {skip:process.platform!=="win32"}, ()=>{
  const child=spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{windowsHide:true,stdio:"ignore"});
  assert.ok(child.pid>0,"Test process did not start");
  try{
    const root=path.resolve(".").replaceAll("'","''");
    const script=[
      "$ErrorActionPreference='Stop'",
      ". '"+root+"\\scripts\\PluginProcessIdentity.ps1'",
      ". '"+root+"\\scripts\\PluginElevation.ps1'",
      "$victim="+child.pid,
      "$cim=Get-CimInstance Win32_Process -Filter ('ProcessId='+$victim)",
      "if(-not $cim){throw 'Test worker is not running'}",
      "$created=[DateTime]$cim.CreationDate",
      "$path=[string]$cim.ExecutablePath",
      "if(-not(Test-PluginCanTerminateProcess -ProcessId $victim)){throw 'Restricted termination handle unavailable'}",
      "$wrongPath=Join-Path $env:WINDIR 'System32\\notepad.exe'",
      "$blocked=$false",
      "try{Invoke-PluginTerminateVerifiedProcess -ProcessId $victim -ExpectedPath $wrongPath -ExpectedCreationTime $created}catch{$blocked=$true}",
      "if(-not $blocked -or -not(Get-Process -Id $victim -ErrorAction SilentlyContinue)){throw 'Wrong image not rejected'}",
      "$blocked=$false",
      "try{Invoke-PluginTerminateVerifiedProcess -ProcessId $victim -ExpectedPath $path -ExpectedCreationTime $created.AddMinutes(-5)}catch{$blocked=$true}",
      "if(-not $blocked -or -not(Get-Process -Id $victim -ErrorAction SilentlyContinue)){throw 'Wrong creation time not rejected'}",
      "Invoke-PluginTerminateVerifiedProcess -ProcessId $victim -ExpectedPath $path -ExpectedCreationTime $created",
      "Start-Sleep -Milliseconds 200",
      "if(Get-Process -Id $victim -ErrorAction SilentlyContinue){throw 'Verified process did not stop'}",
      "Write-Output 'NATIVE_VERIFIED_TERMINATION_PASS'"
    ].join("\n");
    const result=spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-Command",script],{cwd:path.resolve("."),encoding:"utf8",timeout:12000});
    assert.equal(result.status,0,result.stdout+"\n"+result.stderr);
    assert.match(result.stdout,/NATIVE_VERIFIED_TERMINATION_PASS/);
  }finally{try{child.kill()}catch{}}
});

import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
const root=path.resolve(import.meta.dirname,"..");

test("one folder owns one launcher PID and serialized Start; other folders are distinct",()=>{
  const start=fs.readFileSync(path.join(root,"Start-Plugin.ps1"),"utf8");
  const stop=fs.readFileSync(path.join(root,"Stop-Plugin.ps1"),"utf8");
  const guard=fs.readFileSync(path.join(root,"scripts/PluginFolderGuard.ps1"),"utf8");
  assert.ok(start.includes("start.lock"));
  assert.ok(start.includes("[IO.FileShare]::None"));
  assert.ok(start.includes("PLUGIN_START_IN_PROGRESS"));
  assert.ok(start.includes("Get-PluginTunnelProcessIdentity"));
  assert.ok(start.includes("Assert-PluginFolderCoexistence"));
  assert.ok(!start.includes("-Instance"));
  assert.ok(!stop.includes("-Instance"));
  assert.ok(guard.includes("Test-LConnectPortAvailable"));
  assert.ok(guard.includes("PLUGIN_DATABASE_IN_USE"));
  assert.ok(start.includes("Assert-PluginFolderDatabaseReleased"));
  assert.ok(guard.includes("CLOUD_TUNNEL_ID_IN_USE"));
});
test("portable launchers prefer bundled Node and data lives relative to folder",()=>{
  const start=fs.readFileSync(path.join(root,"Start-Plugin.ps1"),"utf8");
  const status=fs.readFileSync(path.join(root,"Status-Plugin.ps1"),"utf8");
  const node=fs.readFileSync(path.join(root,"scripts/PluginNode.ps1"),"utf8");
  const store=fs.readFileSync(path.join(root,"src/store.mjs"),"utf8");
  assert.ok(node.includes("bin\\node\\node.exe"));
  assert.ok(start.includes("Resolve-PluginNode -Root $Root"));
  assert.ok(status.includes("Resolve-PluginNode -Root $Root"));
  assert.ok(store.includes('path.join(import.meta.dirname, "..", "data")'));
  for(const file of ["Start-MCP.cmd","Export-Data.bat","Import-Data.bat","Verify-Data.bat","Reset-Data.bat"]){
    assert.ok(fs.readFileSync(path.join(root,file),"utf8").includes("bin\\node\\node.exe"),file);
  }
});
test("Windows per-folder guard rejects port conflicts and duplicate live tunnel IDs", {skip:process.platform!=="win32"},()=>{
  const helper=path.join(root,"scripts/PluginFolderGuard.ps1").replaceAll("'","''");
  const settings=path.join(root,"scripts/ConnectionSettings.ps1").replaceAll("'","''");
  const temp=fs.mkdtempSync(path.join(process.env.TEMP||process.env.TMP||"C:\\Windows\\Temp","ou-multifolder-"));
  const file=path.join(temp,"mcp-conf.yaml");
  fs.writeFileSync(file,'control_plane:\n  tunnel_id: "tunnel-same"\n');
  try{
    const fakeRoot=temp.replaceAll("'","''");
    const script=[
      "$ErrorActionPreference='Stop'",
      ". '"+settings+"'",
      ". '"+helper+"'",
      "$dir='"+fakeRoot+"'",
      "$target=Join-Path $dir 'different-plugin'",
      "New-Item -ItemType Directory -Path $target -Force | Out-Null",
      "$listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)",
      "$listener.Start()",
      "$port=$listener.LocalEndpoint.Port",
      "$failed=$false",
      "try{Assert-PluginFolderCoexistence -Root $target -TunnelId 'new-tunnel' -HealthPort $port}catch{if($_.Exception.Message -like 'HEALTH_PORT_IN_USE:*'){$failed=$true}else{throw}}",
      "if(-not $failed){throw 'Expected occupied port refusal'}",
      "$listener.Stop()",
      "function Get-CimInstance { @([pscustomobject]@{ExecutablePath=(Join-Path $dir 'tunnel-client.exe')}) }",
      "$failed=$false",
      "try{Assert-PluginFolderCoexistence -Root $target -TunnelId 'tunnel-same' -HealthPort $port}catch{if($_.Exception.Message -like 'CLOUD_TUNNEL_ID_IN_USE:*'){$failed=$true}else{throw}}",
      "if(-not $failed){throw 'Expected duplicated cloud tunnel ID refusal'}",
      "Assert-PluginFolderCoexistence -Root $target -TunnelId 'tunnel-other' -HealthPort $port",
      "Write-Output 'TWO_FOLDER_ISOLATION_PASS'"
    ].join("\n");
    const result=spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-Command",script],{cwd:root,encoding:"utf8",timeout:12000});
    assert.equal(result.status,0,result.stdout+"\n"+result.stderr);
    assert.match(result.stdout,/TWO_FOLDER_ISOLATION_PASS/);
  }finally{fs.rmSync(temp,{recursive:true,force:true})}
});

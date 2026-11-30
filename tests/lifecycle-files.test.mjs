import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root=path.resolve(import.meta.dirname,"..");
const commands=[
  "Start-Plugin","Stop-Plugin","Restart-Plugin","Status-Plugin",
  "Setup-Plugin","Install-Plugin","Refresh-Plugin",
  "Setup-PluginCredential","Status-PluginCredential","Clear-PluginCredential",
  "Clear-PluginSettings","Install-PluginAutostart","Status-PluginAutostart",
  "Remove-PluginAutostart","Update-TunnelClient",
];
test("all operator commands have generic CMD+PowerShell paired entrypoints",()=>{
  for(const name of commands){
    const cmd=path.join(root,name+".cmd");
    const ps=path.join(root,name+".ps1");
    assert.ok(fs.existsSync(cmd),cmd);
    assert.ok(fs.existsSync(ps),ps);
    const body=fs.readFileSync(cmd,"utf8");
    assert.ok(body.includes(name+".ps1"),name+" must invoke matching script");
    assert.ok(body.includes("OU_NO_PAUSE"),name+" must be automation-safe");
  }
});
test("tunnel configuration, restart worker and autostart all invoke generic plugin entrypoints",()=>{
  const settings=fs.readFileSync(path.join(root,"scripts/ConnectionSettings.ps1"),"utf8");
  const auto=fs.readFileSync(path.join(root,"scripts/PluginAutostart.ps1"),"utf8");
  const worker=fs.readFileSync(path.join(root,"scripts/Restart-PluginWorker.ps1"),"utf8");
  assert.ok(settings.includes('plugin-mcp.mjs'));
  assert.ok(!settings.includes('node "lconnect-mcp.mjs"'));
  assert.ok(auto.includes("'Start-Plugin.ps1'"));
  assert.ok(!auto.includes("'Start-LConnect.ps1'"));
  assert.ok(worker.includes("'Stop-Plugin.ps1'"));
  assert.ok(worker.includes("'Start-Plugin.ps1'"));
  assert.ok(worker.includes("restart_complete"));
  assert.ok(worker.includes("PluginProcessIdentity.ps1"));
  assert.ok(worker.includes("Get-PluginTunnelProcessIdentity"));
  const identity=fs.readFileSync(path.join(root,"scripts/PluginProcessIdentity.ps1"),"utf8");
  for(const name of ["Start-Plugin.ps1","Stop-Plugin.ps1","Status-Plugin.ps1"]){
    const script=fs.readFileSync(path.join(root,name),"utf8");
    assert.ok(script.includes("PluginProcessIdentity.ps1"),name+" must load identity helper");
    assert.ok(script.includes("Get-PluginTunnelProcessIdentity"),name+" must validate PID ownership");
    assert.ok(!script.includes("GetFullPath($Process.Path)"),name+" must not normalize an unverified Path");
  }
  assert.ok(identity.includes("Get-CimInstance"),"must support CIM fallback");
  assert.ok(!worker.includes("-Wait -PassThru"),"must not wait on persistent process tree");
});
test("repository has a deployer and a local MCP catalog probe",()=>{
  for(const filename of ["scripts/Deploy-To-Product.ps1","scripts/Probe-PluginMcp.mjs","plugin-mcp.mjs","docs/PLUGIN_COMMANDS_TH.md"]){
    assert.ok(fs.existsSync(path.join(root,filename)),filename);
  }
  const probe=fs.readFileSync(path.join(root,"scripts/Probe-PluginMcp.mjs"),"utf8");
  const declared=new Set(probe.match(/"(?:understanding_|understandings_|revision_|revisions_)[a-z_]+"/g)??[]);
  assert.equal(declared.size,9);
});

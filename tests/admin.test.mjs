import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync, readFileSync, symlinkSync
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { UnderstandingStore, createArchiveFile } from "../src/store.mjs";

const cwd = path.resolve(".");
function temporary(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ou-reset-"));
  try { return fn(dir); }
  finally { rmSync(dir, { recursive:true, force:true }); }
}
function run(dir, args = [], answer = "y") {
  return spawnSync(process.execPath, ["src/admin.mjs","reset",...args], {
    cwd, env:{ ...process.env, OU_DATA_DIR:dir }, input:answer+"\n",
    encoding:"utf8", timeout:12000
  });
}
function makeMemory(store, id) {
  return store.save({
    project_id:id, kind:"conversation", title:id, expected_revision:0,
    change_reason:"initial observation",
    understanding:{
      goal:"Preserve scoped memory", requirements:[], decisions:[],
      current_state:"Initial state", open_questions:[],
      next_steps:[], evidence:[]
    }
  });
}
function parseResult(result) {
  const text = result.stdout.trim();
  return JSON.parse(text.slice(text.lastIndexOf("{")));
}

test("only Y/y confirm Reset; cancellation preserves all data and exported files",()=>temporary(dir=>{
  const writer=new UnderstandingStore({dataDir:dir});
  makeMemory(writer,"topic");
  const archive=createArchiveFile(writer,"topic");
  for(const answer of ["NO","PURGE ALL","yes","n","", "2"]) {
    const result=run(dir,["all","--purge"],answer);
    assert.equal(result.status,2,result.stdout+"\n"+result.stderr);
    assert.match(result.stdout,/Cancelled; no changes/);
    assert.equal(writer.listProjects().length,1);
    assert.ok(existsSync(archive.archive_file));
  }
  const result=run(dir,["all"],"Y");
  assert.equal(result.status,0,result.stdout+"\n"+result.stderr);
  assert.equal(parseResult(result).deleted_projects,1);
  assert.equal(writer.listProjects().length,0);
  assert.ok(existsSync(archive.archive_file),"Normal reset must preserve exported archives");
  writer.close();
}));

test("scoped Reset deletes only selected memory and its full revision chain",()=>temporary(dir=>{
  const store=new UnderstandingStore({dataDir:dir});
  makeMemory(store,"project-a");
  makeMemory(store,"project-b");
  const current=store.readCurrent("project-a");
  store.save({
    project_id:"project-a",kind:"conversation",title:"project-a",
    expected_revision:current.revision,change_reason:"changed",
    understanding:{...current.understanding,current_state:"Updated state"}
  });
  const before=store.readCurrent("project-b");
  const archive=createArchiveFile(store,"project-a");
  store.close();
  const reset=run(dir,["project-a"],"y");
  assert.equal(reset.status,0,reset.stdout+"\n"+reset.stderr);
  assert.deepEqual(parseResult(reset),{topic_id:"project-a",deleted:true,deleted_projects:1});
  const check=new UnderstandingStore({dataDir:dir});
  assert.equal(check.readCurrent("project-a").exists,false);
  assert.equal(check.listRevisions("project-a").total,0);
  assert.equal(check.readCurrent("project-b").hash,before.hash);
  assert.equal(check.verifyProject("project-b").valid,true);
  assert.equal(check.db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  assert.ok(existsSync(archive.archive_file));
  check.close();
}));

test("Reset all works while another MCP-style SQLite connection stays open",()=>temporary(dir=>{
  const activeServerStore=new UnderstandingStore({dataDir:dir});
  makeMemory(activeServerStore,"first");
  makeMemory(activeServerStore,"second");
  const archive=createArchiveFile(activeServerStore,"first");
  const reset=run(dir,["all"],"y");
  assert.equal(reset.status,0,reset.stdout+"\n"+reset.stderr);
  assert.equal(parseResult(reset).deleted_projects,2);
  assert.deepEqual(activeServerStore.listProjects(),[],
    "Already-open MCP store must observe the reset without restarting");
  assert.ok(existsSync(archive.archive_file));
  assert.equal(activeServerStore.db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  makeMemory(activeServerStore,"new-after-reset");
  assert.equal(activeServerStore.readCurrent("new-after-reset").revision,1);
  activeServerStore.close();
}));

test("Reset --purge works while store is open, removes JSON archives only",()=>temporary(dir=>{
  const activeServerStore=new UnderstandingStore({dataDir:dir});
  makeMemory(activeServerStore,"topic");
  const archive=createArchiveFile(activeServerStore,"topic");
  const imports=path.join(dir,"imports");
  mkdirSync(imports,{recursive:true});
  writeFileSync(path.join(imports,"imported.json"),"{}");
  writeFileSync(path.join(imports,"keep.txt"),"not a JSON archive");
  const reset=run(dir,["all","--purge"],"Y");
  assert.equal(reset.status,0,reset.stdout+"\n"+reset.stderr);
  assert.deepEqual(parseResult(reset),{deleted_projects:1,purged_archive_files:2});
  assert.deepEqual(activeServerStore.listProjects(),[]);
  assert.equal(existsSync(archive.archive_file),false);
  assert.equal(existsSync(path.join(imports,"imported.json")),false);
  assert.equal(readFileSync(path.join(imports,"keep.txt"),"utf8"),"not a JSON archive");
  assert.equal(activeServerStore.db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  activeServerStore.close();
}));

test("invalid Reset flags cannot silently delete records and cannot create an empty database",()=>temporary(dir=>{
  const missing=path.join(dir,"not-created");
  for(const args of [["all","--purge","unexpected"],["topic","--purge"],["all","--other"],["../outside"],["--purge"]]){
    const result=run(missing,args,"y");
    assert.equal(result.status,1,JSON.stringify(args)+"\n"+result.stdout+"\n"+result.stderr);
    assert.equal(existsSync(missing),false,"Invalid arguments must not create data directory");
  }
  const cancelled=run(missing,[],"n");
  assert.equal(cancelled.status,2);
  assert.equal(existsSync(missing),false,"Cancelled Reset must not create SQLite database");
}));

test("unsafe archive directory is rejected before memory is deleted",()=>temporary(dir=>{
  const db=new UnderstandingStore({dataDir:dir});
  makeMemory(db,"topic");
  db.close();
  const outside=mkdtempSync(path.join(os.tmpdir(),"ou-purge-outside-"));
  try {
    writeFileSync(path.join(outside,"keep.json"),"precious");
    try { symlinkSync(outside,path.join(dir,"exports"),"junction"); }
    catch(error) {
      if (["EPERM","EACCES","ENOSYS"].includes(error.code)) return;
      throw error;
    }
    const result=run(dir,["all","--purge"],"y");
    assert.equal(result.status,1,result.stdout+"\n"+result.stderr);
    assert.match(result.stderr,/Refusing purge/);
    assert.ok(existsSync(path.join(outside,"keep.json")));
    const check=new UnderstandingStore({dataDir:dir});
    assert.equal(check.readCurrent("topic").exists,true);
    check.close();
  } finally { rmSync(outside,{recursive:true,force:true}); }
}));
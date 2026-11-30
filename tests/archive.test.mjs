import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { UnderstandingStore } from "../src/store.mjs";
import { exportUnderstanding, importUnderstanding } from "../src/archive.mjs";

function env() {
  const dir=mkdtempSync(path.join(os.tmpdir(),"ou-import-export-"));
  const store=new UnderstandingStore({dataDir:dir});
  return {dir,store,close(){store.close();rmSync(dir,{recursive:true,force:true});}};
}
const understanding = (state)=>({
  goal:"Continuously synthesize understanding", requirements:["Keep original requirements"],
  decisions:["Use guarded imports"],current_state:state,open_questions:[],next_steps:[],evidence:[]
});
function save(store,id,state,change="New understanding") {
  const old=store.readCurrent(id);
  return store.save({project_id:id,kind:"topic",title:id,expected_revision:old.revision,
    change_reason:change,understanding:understanding(state)});
}
function intoTarget(source, target, filename) {
  const dir=path.join(target.dir,"imports");
  mkdirSync(dir,{recursive:true});
  copyFileSync(path.join(source.dir,"exports",filename),path.join(dir,filename));
}
test("AI may export one memory and import to a clean store, requiring a preview",()=>{
  const a=env(), b=env();
  try{
    save(a.store,"topic-1","Initial");
    save(a.store,"topic-1","Second revision");
    const out=exportUnderstanding(a.store,{project_id:"topic-1"});
    assert.equal(out.exported,1);
    intoTarget(a,b,out.filename);
    const preview=importUnderstanding(b.store,{filename:out.filename});
    assert.equal(preview.applied,false);
    assert.equal(preview.projects[0].action,"create");
    assert.equal(preview.total_revisions_to_import,2);
    assert.throws(()=>importUnderstanding(b.store,{filename:out.filename,apply:true}),{code:"CONFIRM_REQUIRED"});
    const applied=importUnderstanding(b.store,{filename:out.filename,apply:true,preview_token:preview.preview_token});
    assert.equal(applied.imported_revisions,2);
    assert.equal(b.store.readCurrent("topic-1").understanding.current_state,"Second revision");
    assert.equal(b.store.verifyProject("topic-1").valid,true);
  }finally{a.close();b.close();}
});
test("changes after preview invalidate import token; modified archive fails integrity",()=>{
  const a=env(), b=env();
  try{
    save(a.store,"topic-1","Original");
    const out=exportUnderstanding(a.store,{project_id:"topic-1"});
    intoTarget(a,b,out.filename);
    const preview=importUnderstanding(b.store,{filename:out.filename});
    save(b.store,"topic-1","Newer local state");
    assert.throws(()=>importUnderstanding(b.store,{filename:out.filename,apply:true,preview_token:preview.preview_token}),{code:"CONFLICT"});
    // After local changes, a valid merge preview may also reject divergent history.
    const target=env();
    try{
      intoTarget(a,target,out.filename);
      const stale=importUnderstanding(target.store,{filename:out.filename});
      const file=path.join(target.dir,"imports",out.filename);
      const data=JSON.parse(readFileSync(file,"utf8"));
      data.revisions[0].snapshot="{}";
      writeFileSync(file,JSON.stringify(data));
      assert.throws(()=>importUnderstanding(target.store,{filename:out.filename,apply:true,preview_token:stale.preview_token}),{code:"INTEGRITY"});
    }finally{target.close();}
  }finally{a.close();b.close();}
});
test("replace requires allow_replace and preserves automatically exported backup",()=>{
  const a=env(),b=env();
  try{
    save(a.store,"topic-1","Source state");
    save(b.store,"topic-1","Local state");
    const out=exportUnderstanding(a.store,{project_id:"topic-1"});
    intoTarget(a,b,out.filename);
    assert.throws(()=>importUnderstanding(b.store,{filename:out.filename}),{code:"CONFLICT"});
    const preview=importUnderstanding(b.store,{filename:out.filename,mode:"replace"});
    assert.equal(preview.will_replace,true);
    assert.throws(()=>importUnderstanding(b.store,{filename:out.filename,mode:"replace",apply:true,preview_token:preview.preview_token}),{code:"CONFIRM_REQUIRED"});
    const result=importUnderstanding(b.store,{filename:out.filename,mode:"replace",apply:true,preview_token:preview.preview_token,allow_replace:true});
    assert.equal(result.applied,true);
    assert.equal(result.backups.length,1);
    assert.equal(existsSync(result.backups[0].archive_file),true);
    assert.equal(b.store.readCurrent("topic-1").understanding.current_state,"Source state");
    const old=JSON.parse(readFileSync(result.backups[0].archive_file,"utf8"));
    assert.equal(JSON.parse(old.revisions[0].snapshot).current_state,"Local state");
  }finally{a.close();b.close();}
});
test("export all imports two records atomically; unrelated records preserved",()=>{
  const a=env(),b=env();
  try{
    save(a.store,"topic-a","A");
    save(a.store,"topic-b","B");
    save(b.store,"topic-unrelated","C");
    const out=exportUnderstanding(a.store,{});
    assert.equal(out.exported,2);
    intoTarget(a,b,out.filename);
    const preview=importUnderstanding(b.store,{filename:out.filename});
    assert.equal(preview.project_count,2);
    assert.equal(importUnderstanding(b.store,{filename:out.filename,apply:true,preview_token:preview.preview_token}).imported_revisions,2);
    assert.equal(b.store.listProjects().length,3);
    const again=importUnderstanding(b.store,{filename:out.filename});
    assert.equal(again.total_revisions_to_import,0);
  }finally{a.close();b.close();}
});
test("archive path escaping and unsupported import modes are rejected",()=>{
  const f=env();
  try{
    assert.throws(()=>importUnderstanding(f.store,{filename:"../secrets.json"}),{code:"VALIDATION"});
    assert.throws(()=>importUnderstanding(f.store,{filename:"C:\\\\secret.json"}),{code:"VALIDATION"});
    assert.throws(()=>importUnderstanding(f.store,{filename:"missing.json",mode:"wipe"}),{code:"VALIDATION"});
  }finally{f.close();}
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { UnderstandingStore, createArchiveFile, readArchiveFile, normalizeSnapshot } from "../src/store.mjs";

const example = (change={}) => ({
  goal:"Build portable understanding memory",
  requirements:["History is immutable","Projects are isolated"],
  decisions:["SQLite local store"],
  current_state:"New project",
  open_questions:["Real runtime not tested"],
  next_steps:["Verify MCP"],
  evidence:[{claim:"User defined project objective",source:"Conversation",status:"reported"}],
  ...change
});
function fixture(){
  const dir=mkdtempSync(path.join(os.tmpdir(),"ongoing-test-"));
  const store=new UnderstandingStore({dataDir:dir});
  return {store,dir,close(){store.close();rmSync(dir,{recursive:true,force:true});}};
}
const save=(s,rev=0,snapshot=example(),reason="Start",request_id)=>s.save({
  project_id:"example",title:"Example",repository:"https://github.com/example/project",
  expected_revision:rev,understanding:snapshot,change_reason:reason,
  source_refs:["Conversation"],request_id
});
test("snapshot evolution retains old revisions and compares requirements",()=>{
  const f=fixture();try {
    assert.equal(f.store.readCurrent("example").exists,false);
    assert.equal(save(f.store).revision,1);
    assert.equal(save(f.store,1,example({requirements:["History is immutable","Projects are isolated","Export/Import works"]}),"Add export").revision,2);
    assert.equal(f.store.readCurrent("example").revision,2);
    assert.deepEqual(f.store.compare("example",1,2).changes.requirements.added,["Export/Import works"]);
    assert.equal(f.store.readRevision("example",1).understanding.current_state,"New project");
    assert.equal(f.store.verifyProject("example").verified_revisions,2);
    assert.equal(f.store.listProjects().length,1);
  }finally{f.close();}
});
test("CAS prevents lost updates, identical current snapshots do not create revisions, idempotent replay",()=>{
  const f=fixture();try{
    save(f.store,0,example(),"Start","req-a");
    assert.equal(save(f.store,1,example()).unchanged,true);
    assert.throws(()=>save(f.store,0,example({current_state:"Wrong"}),"Stale"),{code:"STALE"});
    assert.equal(save(f.store,0,example(),"Start","req-a").replay,true);
    assert.throws(()=>save(f.store,1,example(),"Other reason","req-a"),{code:"CONFLICT"});
    assert.equal(f.store.verifyProject("example").verified_revisions,1);
  }finally{f.close();}
});
test("searches bounded history and rejects arbitrary paths",()=>{
  const f=fixture();try{
    save(f.store);
    save(f.store,1,example({current_state:"Verified buffer negotiation"}),"Corrected system state");
    assert.equal(f.store.search("buffer").results.length,1);
    assert.equal(f.store.search("buffer",{project_id:"example"}).results[0].revision,2);
    assert.equal(f.store.listRevisions("example",{limit:1}).revisions.length,1);
    assert.throws(()=>f.store.readRevision("../private",1),{code:"VALIDATION"});
    assert.throws(()=>f.store.readRevision("example",999),{code:"NOT_FOUND"});
  }finally{f.close();}
});
test("export validates chain and imports without rewriting unrelated history",()=>{
  const from=fixture(),to=fixture(),other=fixture();try{
    save(from.store);
    const exported=createArchiveFile(from.store,"example");
    const archive=readArchiveFile(from.store,path.basename(exported.archive_file));
    assert.equal(to.store.importSnapshot(archive,{mode:"merge"}).imported,1);
    save(from.store,1,example({current_state:"Second revision"}),"Improvement");
    const archive2=from.store.snapshotExport("example");
    assert.equal(to.store.importSnapshot(archive2,{mode:"merge"}).imported,1);
    assert.equal(to.store.importSnapshot(archive,{mode:"merge"}).unchanged,true);
    const tampered=structuredClone(archive2);tampered.revisions[0].snapshot="{}";
    assert.throws(()=>to.store.importSnapshot(tampered),{code:"INTEGRITY"});
    save(other.store,0,example(),"Divergent");
    assert.throws(()=>other.store.importSnapshot(archive2,{mode:"merge"}),{code:"CONFLICT"});
    assert.equal(other.store.importSnapshot(archive2,{mode:"replace"}).replaced,true);
    assert.equal(other.store.verifyProject("example").verified_revisions,2);
  }finally{from.close();to.close();other.close();}
});
test("reset removes only memory; existing export remains available",()=>{
  const f=fixture();try{
    save(f.store);
    const saved=createArchiveFile(f.store,"example");
    const before=readFileSync(saved.archive_file,"utf8");
    assert.equal(f.store.resetProject("other").deleted,false);
    assert.equal(f.store.resetProject("example").deleted,true);
    assert.equal(readFileSync(saved.archive_file,"utf8"),before);
    assert.equal(f.store.listProjects().length,0);
  }finally{f.close();}
});
test("rejects malformed evidence and catches altered revision",()=>{
  const f=fixture();try{
    assert.throws(()=>normalizeSnapshot({goal:"Only"}),{code:"VALIDATION"});
    assert.throws(()=>save(f.store,0,example({evidence:[{claim:"Bogus",source:"",status:"verified"}]})),{code:"VALIDATION"});
    save(f.store);
    f.store.db.prepare("UPDATE revisions SET change_reason=? WHERE project_id=?").run("mutated","example");
    assert.throws(()=>f.store.verifyProject("example"),{code:"INTEGRITY"});
  }finally{f.close();}
});

test("consultation and casual topic memory works independently from project records",()=>{
  const f=fixture();try{
    const subject={goal:"Explore planting options",requirements:[],decisions:[],current_state:"Discussing shade-tolerant herbs",open_questions:["Which soil?"],next_steps:[],evidence:[{claim:"User interested in shade-tolerant plants",source:"conversation",status:"reported"}]};
    const first=f.store.save({project_id:"topic-herbs",kind:"topic",title:"Herb ideas",expected_revision:0,understanding:subject,change_reason:"New useful consulting topic"});
    assert.equal(first.revision,1);
    const updated=f.store.save({project_id:"topic-herbs",kind:"topic",expected_revision:1,understanding:{...subject,current_state:"Considering soil and low-light herbs together",open_questions:[]},change_reason:"New understanding from the conversation"});
    assert.equal(updated.revision,2);
    assert.equal(f.store.readRevision("topic-herbs",1).understanding.open_questions.length,1);
    assert.equal(f.store.listProjects()[0].kind,"topic");
    assert.throws(()=>f.store.save({project_id:"topic-herbs",kind:"project",expected_revision:2,understanding:subject,change_reason:"wrong memory kind"}),{code:"CONFLICT"});
    const chat=f.store.save({project_id:"conversation-music",kind:"conversation",title:"Music chat",expected_revision:0,understanding:{...subject,goal:"Keep track of developing musical ideas",current_state:"Idea developed in casual conversation"},change_reason:"Meaningful insight"});
    assert.equal(chat.revision,1);
    assert.equal(f.store.listProjects().length,2);
    assert.equal(f.store.verifyProject("conversation-music").valid,true);
    assert.equal(f.store.resetProject("topic-herbs").deleted,true);
    assert.equal(f.store.readCurrent("conversation-music").exists,true);
  }finally{f.close();}
});

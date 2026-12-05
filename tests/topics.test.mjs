import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {DatabaseSync} from "node:sqlite";
import {UnderstandingStore} from "../src/store.mjs";

const snapshot={goal:"Continue a ChatGPT project",requirements:["Keep 154 revisions if migrating"],
  decisions:["Scoped topic grouping"],current_state:"In progress",open_questions:[],
  next_steps:["Continue next session"],evidence:[]};
function withTemp(fn){const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ou-topics-"));try{return fn(dir)}finally{fs.rmSync(dir,{recursive:true,force:true});}}
const run=(dir,args,input="")=>spawnSync(process.execPath,["src/admin.mjs",...args],{cwd:path.resolve("."),env:{...process.env,OU_DATA_DIR:dir},encoding:"utf8",input,timeout:12000});
function add(store,id,title=id){
  return store.save({project_id:id,kind:"project",title,understanding:snapshot,expected_revision:0,change_reason:"chatGPT checkpoint"});
}
test("non-destructive migration auto-groups legacy DB and preserves original chain/timestamps",()=>withTemp(dir=>{
  const db=new DatabaseSync(path.join(dir,"understanding.sqlite"));
  db.exec(`CREATE TABLE projects(
    project_id TEXT PRIMARY KEY,kind TEXT NOT NULL,title TEXT NOT NULL,
    repository TEXT NOT NULL DEFAULT '',current_revision INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE revisions(
      project_id TEXT NOT NULL,revision INTEGER NOT NULL,created_at TEXT NOT NULL,
      snapshot TEXT NOT NULL,change_reason TEXT NOT NULL,source_refs TEXT NOT NULL,
      prev_hash TEXT NOT NULL,hash TEXT NOT NULL,request_id TEXT,
      PRIMARY KEY(project_id,revision),UNIQUE(project_id,request_id));`);
  db.prepare("INSERT INTO projects VALUES(?,?,?,?,?,?,?)").run("nori","project","Nori","",0, "2026-12-01T00:00:00.000Z","2026-12-01T00:00:00.000Z");
  db.close();
  // Old database can have no historical revisions only if current_revision is 0.
  const store=new UnderstandingStore({dataDir:dir});
  try{
    assert.equal(store.listTopics().length,1);
    assert.equal(store.listTopics()[0].created_at,"2026-12-01T00:00:00.000Z");
    assert.equal(store.projectRow("nori").topic_id,"nori");
    assert.equal(store.db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  }finally{store.close();}
}));
test("ChatGPT P-Agent-Nori grouping preserves revision hash and original creation date",()=>withTemp(dir=>{
  const s=new UnderstandingStore({dataDir:dir});
  try{
    add(s,"nori","Nori");
    s.save({project_id:"nori",expected_revision:1,change_reason:"second checkpoint",understanding:{...snapshot,current_state:"New state"}});
    add(s,"epiweave","EpiWeave");
    const nori=s.readCurrent("nori"),oldCreated=s.projectRow("nori").created_at;
    assert.equal(s.createTopic({topic_id:"p-agent-nori",title:"P-Agent-Nori"}).created,true);
    assert.equal(s.assignTopic({project_id:"nori",topic_id:"p-agent-nori"}).moved,true);
    assert.equal(s.readCurrent("nori").hash,nori.hash);
    assert.equal(s.projectRow("nori").created_at,oldCreated);
    assert.equal(s.readCurrent("nori").revision,2);
    assert.equal(s.verifyProject("nori").valid,true);
    assert.equal(s.readCurrent("epiweave").project.topic_id,"epiweave");
    assert.ok(fs.existsSync(path.join(dir,"topics","p-agent-nori","topic.json")));
    const exported=s.snapshotExport("nori");
    assert.equal(exported.topic.title,"P-Agent-Nori");
    const other=new UnderstandingStore({dataDir:fs.mkdtempSync(path.join(os.tmpdir(),"ou-import-topics-"))});
    try{
      other.importSnapshot(exported,{mode:"merge"});
      assert.equal(other.listTopics()[0].title,"P-Agent-Nori");
      assert.equal(other.readCurrent("nori").hash,nori.hash);
    }finally{const otherDir=other.dataDir;other.close();fs.rmSync(otherDir,{recursive:true,force:true});}
  }finally{s.close();}
}));
test("Reset without parameters shows topics, selects by numeric ID/title/slug and Y/y only",()=>withTemp(dir=>{
  const s=new UnderstandingStore({dataDir:dir});
  s.createTopic({topic_id:"p-agent-nori",title:"P-Agent-Nori"});
  s.save({project_id:"nori",topic_id:"p-agent-nori",title:"Nori",expected_revision:0,understanding:snapshot,change_reason:"checkpoint"});
  add(s,"other");
  const list=s.listTopics();
  const idx=list.findIndex(t=>t.topic_id==="p-agent-nori")+1;
  s.close();
  const cancelled=run(dir,["reset"],idx+"\nNO\n");
  assert.equal(cancelled.status,2,cancelled.stdout+" "+cancelled.stderr);
  assert.match(cancelled.stdout,/P-Agent-Nori/);
  assert.match(cancelled.stdout,/since:/);
  const invalid=run(dir,["reset"],"not-a-topic\ny\n");
  assert.equal(invalid.status,1);
  const deleted=run(dir,["reset"],idx+"\ny\n");
  assert.equal(deleted.status,0,deleted.stdout+" "+deleted.stderr);
  const s2=new UnderstandingStore({dataDir:dir});
  assert.equal(s2.readCurrent("nori").exists,false);
  assert.equal(s2.readCurrent("other").exists,true);
  assert.equal(s2.listTopics().some(t=>t.topic_id==="p-agent-nori"),false);
  s2.close();
}));
test("explicit topic reset retains other topics and credentials, works on active SQLite connection",()=>withTemp(dir=>{
  const store=new UnderstandingStore({dataDir:dir});
  store.createTopic({topic_id:"p-agent-nori",title:"P-Agent-Nori"});
  for(const id of ["nori","nori-notes"])
    store.save({project_id:id,topic_id:"p-agent-nori",title:id,expected_revision:0,understanding:snapshot,change_reason:"checkpoint"});
  add(store,"other");
  const result=run(dir,["reset","P-Agent-Nori"],"Y\n");
  assert.equal(result.status,0,result.stdout+" "+result.stderr);
  assert.equal(store.readCurrent("nori").exists,false);
  assert.equal(store.readCurrent("nori-notes").exists,false);
  assert.equal(store.readCurrent("other").exists,true);
  assert.equal(store.db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  store.close();
}));

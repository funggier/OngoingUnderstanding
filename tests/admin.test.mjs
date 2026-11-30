import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { UnderstandingStore, createArchiveFile } from "../src/store.mjs";

test("admin reset requires exact confirmation, purge also clears local exported archives",()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),"ou-admin-"));
  const args=["src/admin.mjs","reset","all","--purge"];
  try {
    const s=new UnderstandingStore({dataDir:dir});
    s.save({project_id:"topic",kind:"conversation",title:"Consultation",expected_revision:0,change_reason:"New advice",
      understanding:{goal:"Save new insight",requirements:[],decisions:[],current_state:"Insight captured",open_questions:[],next_steps:[],evidence:[]}});
    const archive=createArchiveFile(s,"topic");
    s.close();
    const refuse=spawnSync(process.execPath,args,{cwd:path.resolve("."),env:{...process.env,OU_DATA_DIR:dir},input:"NO\n",encoding:"utf8",timeout:10000});
    assert.equal(refuse.status,2,refuse.stdout+" "+refuse.stderr);
    assert.equal(existsSync(archive.archive_file),true);
    const accepted=spawnSync(process.execPath,args,{cwd:path.resolve("."),env:{...process.env,OU_DATA_DIR:dir},input:"PURGE ALL\n",encoding:"utf8",timeout:10000});
    assert.equal(accepted.status,0,accepted.stdout+" "+accepted.stderr);
    const out=JSON.parse(accepted.stdout.slice(accepted.stdout.lastIndexOf('{')).trim());
    assert.equal(out.deleted_projects,1);
    assert.equal(out.purged_archive_files,1);
    assert.equal(existsSync(archive.archive_file),false);
    const verify=new UnderstandingStore({dataDir:dir});
    assert.deepEqual(verify.listProjects(),[]);
    verify.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});

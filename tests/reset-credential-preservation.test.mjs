import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {UnderstandingStore} from "../src/store.mjs";

test("Reset Data never touches credential or connection settings, including --purge while MCP is active",()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"ou-reset-credential-"));
  const data=path.join(root,"data");
  const secrets=path.join(root,"local-secrets");
  fs.mkdirSync(secrets,{recursive:true});
  fs.mkdirSync(data,{recursive:true});
  const credential=path.join(secrets,"credentials.json.enc");
  const settings=path.join(secrets,"lconnect-settings.json");
  const content=Buffer.from("DPAPI-fixture-binary-not-a-real-secret-\u0000","utf8");
  const config=Buffer.from('{"tunnel_id":"fixture","health_port":18051}',"utf8");
  fs.writeFileSync(credential,content);
  fs.writeFileSync(settings,config);
  const store=new UnderstandingStore({dataDir:data});
  const snapshot={goal:"fixture",requirements:[],decisions:[],current_state:"fixture",open_questions:[],next_steps:[],evidence:[]};
  const put=id=>store.save({project_id:id,kind:"topic",title:id,expected_revision:0,change_reason:"fixture",understanding:snapshot});
  function reset(args,answer) {
    return spawnSync(process.execPath,["src/admin.mjs","reset",...args],{
      cwd:path.resolve("."),env:{...process.env,OU_DATA_DIR:data},
      input:answer+"\n",encoding:"utf8",timeout:12000
    });
  }
  function credentialsUnchanged(){
    assert.deepEqual(fs.readFileSync(credential),content,"Encrypted credential changed");
    assert.deepEqual(fs.readFileSync(settings),config,"Connection settings changed");
  }
  try {
    put("topic-one");
    const canceled=reset(["all"],"n");
    assert.equal(canceled.status,2,canceled.stdout+canceled.stderr);
    credentialsUnchanged();
    const scoped=reset(["topic-one"],"Y");
    assert.equal(scoped.status,0,scoped.stdout+scoped.stderr);
    assert.equal(store.readCurrent("topic-one").exists,false);
    credentialsUnchanged();
    put("topic-two");
    const ordinary=reset(["all"],"y");
    assert.equal(ordinary.status,0,ordinary.stdout+ordinary.stderr);
    credentialsUnchanged();
    put("topic-three");
    fs.mkdirSync(path.join(data,"exports"),{recursive:true});
    fs.writeFileSync(path.join(data,"exports","archive.json"),"{}");
    const purge=reset(["all","--purge"],"Y");
    assert.equal(purge.status,0,purge.stdout+purge.stderr);
    assert.equal(store.listProjects().length,0);
    assert.equal(fs.existsSync(path.join(data,"exports","archive.json")),false);
    credentialsUnchanged();
    assert.equal(store.db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  }finally{
    store.close();
    fs.rmSync(root,{recursive:true,force:true});
  }
});

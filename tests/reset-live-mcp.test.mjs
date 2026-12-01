import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";

function decode(response){
  assert.notEqual(response.isError,true,JSON.stringify(response));
  return JSON.parse(response.content.find(x=>x.type==="text").text);
}
const snapshot={goal:"Check reset while serving requests",requirements:[],decisions:[],
  current_state:"Running service",open_questions:[],next_steps:[],evidence:[]};
test("live MCP remains responsive and revision state is correct after external scoped/all Reset",async()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),"ou-live-reset-"));
  const transport=new StdioClientTransport({
    command:process.execPath,args:[path.resolve("src/mcp.mjs")],
    env:{...process.env,OU_DATA_DIR:dir},stderr:"pipe"
  });
  const client=new Client({name:"ou-live-reset-test",version:"1.0.0"},{capabilities:{}});
  try{
    await client.connect(transport);
    for(const project_id of ["alpha","beta"]){
      const saved=decode(await client.callTool({name:"understanding_save",arguments:{
        project_id,kind:"conversation",title:project_id,expected_revision:0,
        change_reason:"first",understanding:snapshot
      }}));
      assert.equal(saved.revision,1);
    }
    function reset(args,confirmation){
      return spawnSync(process.execPath,["src/admin.mjs","reset",...args],{
        cwd:path.resolve("."),env:{...process.env,OU_DATA_DIR:dir},
        input:confirmation+"\n",encoding:"utf8",timeout:12000
      });
    }
    const scoped=reset(["alpha"],"y");
    assert.equal(scoped.status,0,scoped.stdout+"\n"+scoped.stderr);
    assert.equal(decode(await client.callTool({name:"understanding_read",arguments:{project_id:"alpha"}})).exists,false);
    assert.equal(decode(await client.callTool({name:"understanding_read",arguments:{project_id:"beta"}})).revision,1);
    const second=decode(await client.callTool({name:"understanding_save",arguments:{
      project_id:"alpha",expected_revision:0,kind:"conversation",title:"alpha",
      change_reason:"after reset",understanding:{...snapshot,current_state:"Recreated from live service"}
    }}));
    assert.equal(second.revision,1);
    const all=reset(["all"],"Y");
    assert.equal(all.status,0,all.stdout+"\n"+all.stderr);
    const listed=decode(await client.callTool({name:"understandings_list",arguments:{}}));
    assert.equal(listed.projects.length,0);
    assert.equal((await client.listTools()).tools.length,9);
    const after=decode(await client.callTool({name:"understanding_save",arguments:{
      project_id:"after",expected_revision:0,kind:"topic",title:"After",
      change_reason:"new insight",understanding:{...snapshot,current_state:"Still running"}
    }}));
    assert.equal(after.revision,1);
  } finally{
    await client.close();
    rmSync(dir,{recursive:true,force:true});
  }
});

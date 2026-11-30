import { test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test("live MCP stdio exposes exactly seven scoped tools; save/read/STALE",async()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),"ongoing-mcp-"));
  const transport=new StdioClientTransport({
    command:process.execPath,args:[path.resolve("src/mcp.mjs")],env:{...process.env,OU_DATA_DIR:dir},stderr:"pipe"
  });
  const client=new Client({name:"ou-acceptance",version:"1.0.0"},{capabilities:{}});
  try {
    await client.connect(transport);
    const names=(await client.listTools()).tools.map(t=>t.name).sort();
    assert.deepEqual(names,[
      "projects_list","revision_read","revisions_compare","revisions_list",
      "revisions_search","understanding_read","understanding_save"
    ]);
    const current=await client.callTool({name:"understanding_read",arguments:{project_id:"test"}});
    assert.equal(JSON.parse(current.content[0].text).exists,false);
    const base={goal:"Remember project requirements",requirements:["Keep history"],
      decisions:["Use SQLite"],current_state:"Test started",open_questions:[],
      next_steps:["Run tests"],evidence:[]};
    const saved=await client.callTool({name:"understanding_save",arguments:{
      project_id:"test",title:"Test Project",expected_revision:0,
      change_reason:"First understanding",understanding:base
    }});
    assert.notEqual(saved.isError,true,JSON.stringify(saved));
    assert.equal(JSON.parse(saved.content[0].text).revision,1);
    const reread=await client.callTool({name:"understanding_read",arguments:{project_id:"test"}});
    assert.equal(JSON.parse(reread.content[0].text).understanding.goal,base.goal);
    const stale=await client.callTool({name:"understanding_save",arguments:{
      project_id:"test",expected_revision:0,change_reason:"Stale write",
      understanding:{...base,current_state:"Stale"}
    }});
    assert.equal(stale.isError,true);
    assert.equal(JSON.parse(stale.content[0].text).code,"STALE");
  }finally{await client.close();rmSync(dir,{recursive:true,force:true});}
});

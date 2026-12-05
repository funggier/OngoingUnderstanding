import { test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test("live MCP stdio exposes twelve scoped memory and archive tools; save/read/STALE",async()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),"ongoing-mcp-"));
  const transport=new StdioClientTransport({
    command:process.execPath,args:[process.env.OU_TEST_ENTRYPOINT ?? path.resolve("src/mcp.mjs")],env:{...process.env,OU_DATA_DIR:dir},stderr:"pipe"
  });
  const client=new Client({name:"ou-acceptance",version:"1.0.0"},{capabilities:{}});
  try {
    await client.connect(transport);
    const names=(await client.listTools()).tools.map(t=>t.name).sort();
    assert.deepEqual(names,[
      "revision_read","revisions_compare","revisions_list","revisions_search",
      "understanding_export","understanding_import","understanding_read",
      "understanding_save","understanding_topic_assign","understanding_topic_create","understanding_topics_list","understandings_list"
    ]);
    const current=await client.callTool({name:"understanding_read",arguments:{project_id:"test"}});
    assert.equal(JSON.parse(current.content[0].text).exists,false);
    const base={goal:"Remember project requirements",requirements:["Keep history"],
      decisions:["Use SQLite"],current_state:"Test started",open_questions:[],
      next_steps:["Run tests"],evidence:[]};
    const saved=await client.callTool({name:"understanding_save",arguments:{
      project_id:"test",kind:"conversation",title:"Test Conversation",expected_revision:0,
      change_reason:"First understanding",understanding:base
    }});
    assert.notEqual(saved.isError,true,JSON.stringify(saved));
    assert.equal(JSON.parse(saved.content[0].text).revision,1);
    const reread=await client.callTool({name:"understanding_read",arguments:{project_id:"test"}});
    assert.equal(JSON.parse(reread.content[0].text).understanding.goal,base.goal);
    assert.equal(JSON.parse(reread.content[0].text).project.kind,"conversation");
    const stale=await client.callTool({name:"understanding_save",arguments:{
      project_id:"test",expected_revision:0,change_reason:"Stale write",
      understanding:{...base,current_state:"Stale"}
    }});
    assert.equal(stale.isError,true);
    assert.equal(JSON.parse(stale.content[0].text).code,"STALE");
    const exportResult=await client.callTool({name:"understanding_export",arguments:{project_id:"test"}});
    assert.notEqual(exportResult.isError,true);
    const exported=JSON.parse(exportResult.content[0].text);
    assert.match(exported.filename,/\.json$/);
    const previewResult=await client.callTool({name:"understanding_import",arguments:{filename:exported.filename}});
    const preview=JSON.parse(previewResult.content[0].text);
    assert.equal(preview.applied,false);
    assert.equal(preview.projects[0].action,"unchanged");
    const noToken=await client.callTool({name:"understanding_import",arguments:{filename:exported.filename,apply:true}});
    assert.equal(noToken.isError,true);
    assert.equal(JSON.parse(noToken.content[0].text).code,"CONFIRM_REQUIRED");
    const applied=await client.callTool({name:"understanding_import",arguments:{filename:exported.filename,apply:true,preview_token:preview.preview_token}});
    assert.equal(JSON.parse(applied.content[0].text).imported_revisions,0);
  }finally{await client.close();rmSync(dir,{recursive:true,force:true});}
});
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { UnderstandingStore } from "./store.mjs";

const projectId = z.string().min(1).max(80).describe("Stable memory key for a project OR a discussion topic, e.g. auralweaveapo, topic-writing-ideas; never a filesystem path");
const evidence = z.object({
  claim: z.string().min(1).max(1600),
  source: z.string().max(1300),
  status: z.enum(["observed","reported","inferred","unknown"]),
}).strict();
const snapshot = z.object({
  goal: z.string().min(1).max(12000),
  requirements: z.array(z.string().min(1).max(1400)).max(120),
  decisions: z.array(z.string().min(1).max(1400)).max(120),
  current_state: z.string().max(24000),
  open_questions: z.array(z.string().min(1).max(1400)).max(120),
  next_steps: z.array(z.string().min(1).max(1400)).max(120),
  evidence: z.array(evidence).max(100),
}).strict();

export function createServer(store = new UnderstandingStore({dataDir:process.env.OU_DATA_DIR})) {
  const server = new McpServer({ name:"OngoingUnderstanding",version:"0.1.0" });
  const reply = (value,err=false)=>({content:[{type:"text",text:JSON.stringify(value)}],...(err?{isError:true}:{})});
  const tool = (name,description,schema,fn)=>server.tool(name,description,schema,async args=>{
    try{return reply(await fn(args));}
    catch(error){return reply({code:error.code??"ERROR",error:error.message},true);}
  });
  tool("projects_list","List the stored understanding records for projects, consulting topics and meaningful ongoing conversations. Does not inspect source repositories or chats.",{},()=>({projects:store.listProjects()}));
  tool("understanding_read","Read current synthesized understanding for a project or conversational topic and its revision. Call when entering a relevant topic and before saving. This is AI-authored memory, not live chat history.",{
    project_id:projectId,
  },({project_id})=>store.readCurrent(project_id));
  tool("understanding_save","Persist AI-synthesized CURRENT understanding of a project, useful consultation, or evolving conversational topic as a revision. AI must first read, reconcile old/new meaning (not merely summarize), then supply the complete updated snapshot. Call when useful new understanding arises, even in casual discussions; never save all messages. Rejects stale writes.",{
    project_id:projectId,
    kind:z.enum(["project","topic","conversation"]).optional().describe("Independent memory category; default project; use topic for consulting/ideas and conversation for sustained casual themes"),
    title:z.string().min(1).max(160).optional(),
    repository:z.string().max(1500).optional(),
    expected_revision:z.number().int().nonnegative(),
    understanding:snapshot,
    change_reason:z.string().min(1).max(2400),
    source_refs:z.array(z.string().min(1).max(1400)).max(25).optional(),
    request_id:z.string().min(1).max(120).optional(),
  },args=>{
    const result=store.save(args);
    return { saved:result.saved, unchanged:!!result.unchanged, replay:!!result.replay, project_id:result.project_id,
      revision:result.revision, hash:result.hash, created_at:result.created_at };
  });
  tool("revisions_list","List project understanding revisions, reasons and hashes; old versions are retained even after semantic synthesis.",{
    project_id:projectId,limit:z.number().int().min(1).max(100).optional(),offset:z.number().int().min(0).optional(),
  },({project_id,limit,offset})=>store.listRevisions(project_id,{limit,offset}));
  tool("revision_read","Read a historical understanding snapshot for provenance, change analysis or contextual recovery.",{
    project_id:projectId,revision:z.number().int().positive(),
  },({project_id,revision})=>store.readRevision(project_id,revision));
  tool("revisions_compare","Compare two retained revisions field-by-field: added/removed requirements, decisions, evidence and changed goals/state.",{
    project_id:projectId,from_revision:z.number().int().positive(),to_revision:z.number().int().positive(),
  },({project_id,from_revision,to_revision})=>store.compare(project_id,from_revision,to_revision));
  tool("revisions_search","Search stored understanding history by keyword across one project or all projects; returns bounded excerpts and revision references.",{
    query:z.string().min(1).max(200),project_id:projectId.optional(),limit:z.number().int().min(1).max(100).optional(),
  },({query,project_id,limit})=>store.search(query,{project_id,limit}));
  return {server,store};
}
export async function startServer() {
  const { server }=createServer();
  console.error("OngoingUnderstanding starting: seven scoped tools for project, topic and conversational understanding");
  await server.connect(new StdioServerTransport());
}
if(process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replaceAll("\\","/")}`).href){
  await startServer();
}

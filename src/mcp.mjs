import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { UnderstandingStore } from "./store.mjs";
import { exportUnderstanding, importUnderstanding } from "./archive.mjs";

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
  const server = new McpServer({ name:"OngoingUnderstanding",version:"0.4.0" });
  const reply = (value,err=false)=>({content:[{type:"text",text:JSON.stringify(value)}],...(err?{isError:true}:{})});
  const tool = (name,description,schema,fn)=>server.tool(name,description,schema,async args=>{
    try{return reply(await fn(args));}
    catch(error){return reply({code:error.code??"ERROR",error:error.message},true);}
  });
  tool("understandings_list","List all memory records and their parent topics. Includes stable memory keys and parent topic IDs, timestamps and counts.",{},()=>({topics:store.listTopics(),projects:store.listProjects()}));
  tool("understanding_topics_list","List main storage topics (e.g. ChatGPT Project name P-Agent-Nori), creation/update timestamps, memory counts and revision counts. Select a topic before writing.",{},()=>({topics:store.listTopics()}));
  tool("understanding_topic_create","Create a main topic for a ChatGPT Project or a continuing subject. Data is scoped by stable topic ID; do not create duplicates when the name already exists.",{
    topic_id:z.string().min(1).max(80).describe("Stable lowercase slug for the parent topic, e.g. p-agent-nori"),
    title:z.string().min(1).max(160).describe("Human-readable topic name, e.g. P-Agent-Nori")
  },args=>store.createTopic(args));
  tool("understanding_topic_assign","Move an EXISTING memory record into an existing parent topic without rewriting historical revision IDs or hashes. Does not delete the memory.",{
    project_id:projectId,topic_id:z.string().min(1).max(80)
  },args=>store.assignTopic(args));
  tool("understanding_read","Read current synthesized understanding for a project or conversational topic and its revision. Call when entering a relevant topic and before saving. This is AI-authored memory, not live chat history.",{
    project_id:projectId,
  },({project_id})=>store.readCurrent(project_id));
  tool("understanding_save","Persist AI-synthesized CURRENT understanding of a project, useful consultation, or evolving conversational topic as a revision. AI must first read, reconcile old/new meaning (not merely summarize), then supply the complete updated snapshot. Call when useful new understanding arises, even in casual discussions; never save all messages. Rejects stale writes.",{
    project_id:projectId,
    topic_id:z.string().min(1).max(80).optional().describe("Parent topic ID. On new records, create the topic first; on existing records retain its current topic unless reassigned explicitly."),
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
      topic_id:store.projectRow(result.project_id)?.topic_id,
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
  tool("understanding_export","Export one project/topic or ALL saved understanding records (including revision history) to a checksum-protected JSON archive under this plugin's data/exports directory. No arbitrary filesystem access.",{
    project_id:projectId.optional().describe("Project/topic ID or 'all' (default)"),
  },({project_id})=>exportUnderstanding(store,{project_id:project_id??"all"}));
  tool("understanding_import","Preview or apply a versioned understanding archive from this plugin's data/imports or data/exports folder. PREVIEW is default. To apply, supply preview_token from a previous preview. Merge forbids divergent ancestry; replace additionally requires explicit user authorization and allow_replace=true, and automatically backs up overwritten records.",{
    filename:z.string().min(6).max(205).describe("Archive basename only, e.g. all-2026-12-01.json. Copy files into data/imports or use existing data/exports files; arbitrary paths forbidden."),
    mode:z.enum(["merge","replace"]).optional(),
    apply:z.boolean().optional().describe("False by default: preview/check without changes. True: apply with preview_token."),
    preview_token:z.string().length(64).optional().describe("Token returned by a prior preview of this exact file, mode and current memory state."),
    allow_replace:z.boolean().optional().describe("Only for explicitly user-authorized replace; existing records are auto-backed-up."),
  },args=>importUnderstanding(store,args));
  return {server,store};
}
export async function startServer() {
  const { server }=createServer();
  console.error("OngoingUnderstanding starting: twelve scoped tools with parent-topic grouping and safe import/export");
  await server.connect(new StdioServerTransport());
}
if(process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replaceAll("\\","/")}`).href){
  await startServer();
}
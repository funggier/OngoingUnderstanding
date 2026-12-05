import path from "node:path";
import fs from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export const FORMAT = "ongoing-understanding/v1";
const FIELD_LIMITS = Object.freeze({
  goal: 12000,
  current_state: 24000,
});
const LIST_FIELDS = ["requirements", "decisions", "open_questions", "next_steps"];
const REQUIRED_FIELDS = ["goal", "requirements", "decisions", "current_state", "open_questions", "next_steps", "evidence"];
const MAX_SNAPSHOT_BYTES = 180_000;
const VALID_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/;

export class UnderstandingError extends Error {
  constructor(code, message) { super(message); this.name = "UnderstandingError"; this.code = code; }
}
function fail(code, message) { throw new UnderstandingError(code, message); }
function now() { return new Date().toISOString(); }
function sha256(input) { return createHash("sha256").update(input).digest("hex"); }
function bytes(s) { return Buffer.byteLength(s, "utf8"); }
function ensureText(input, label, max = 5000, allowEmpty = false) {
  if (typeof input !== "string") fail("VALIDATION", `${label} must be text`);
  const str = input.trim();
  if ((!str && !allowEmpty) || str.length > max) fail("VALIDATION", `${label} must be ${allowEmpty ? "0" : "1"}..${max} characters`);
  return str;
}
function ensureId(input) {
  if (typeof input !== "string") fail("VALIDATION", "project_id must be a string");
  const id = input.trim().toLowerCase();
  if (!VALID_ID.test(id) || id === "." || id === "..") fail("VALIDATION", "project_id must be 1..80 lowercase letters, digits, dots, underscores, hyphens; no paths");
  return id;
}
function ensureInteger(n, name, min, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(n) || n < min || n > max) fail("VALIDATION", `${name} must be an integer in ${min}..${max}`);
  return n;
}
function stringList(input, field, maxItems = 120) {
  if (!Array.isArray(input) || input.length > maxItems) fail("VALIDATION", `${field} must be a list of at most ${maxItems} strings`);
  const seen = new Set(), out = [];
  for (const value of input) {
    const text = ensureText(value, field, 1400);
    if (!seen.has(text)) { seen.add(text); out.push(text); }
  }
  return out;
}
export function normalizeSnapshot(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("VALIDATION", "understanding must be an object");
  for (const key of REQUIRED_FIELDS) if (!Object.hasOwn(input, key)) fail("VALIDATION", `missing understanding.${key}`);
  for (const key of Object.keys(input)) if (!REQUIRED_FIELDS.includes(key)) fail("VALIDATION", `unrecognized understanding field ${key}`);
  const snapshot = {
    goal: ensureText(input.goal, "goal", FIELD_LIMITS.goal),
    requirements: stringList(input.requirements, "requirements"),
    decisions: stringList(input.decisions, "decisions"),
    current_state: ensureText(input.current_state, "current_state", FIELD_LIMITS.current_state, true),
    open_questions: stringList(input.open_questions, "open_questions"),
    next_steps: stringList(input.next_steps, "next_steps"),
    evidence: [],
  };
  if (!Array.isArray(input.evidence) || input.evidence.length > 100) fail("VALIDATION", "evidence must be an array of at most 100 items");
  for (const item of input.evidence) {
    if (!item || typeof item !== "object" || Array.isArray(item)) fail("VALIDATION", "evidence entries must be objects");
    if (Object.keys(item).some(k => !["claim", "source", "status"].includes(k))) fail("VALIDATION", "unknown evidence property");
    if (!["observed", "reported", "inferred", "unknown"].includes(item.status)) fail("VALIDATION", "evidence status must be observed/reported/inferred/unknown");
    snapshot.evidence.push({
      claim: ensureText(item.claim, "evidence.claim", 1600),
      source: ensureText(item.source, "evidence.source", 1300, true),
      status: item.status,
    });
  }
  if (bytes(JSON.stringify(snapshot)) > MAX_SNAPSHOT_BYTES) fail("LIMIT", "understanding snapshot exceeds 180KB; split into focused projects or revise");
  return snapshot;
}
function digestRevision(row) {
  const payload = JSON.stringify({
    project_id: row.project_id,
    revision: row.revision,
    created_at: row.created_at,
    prev_hash: row.prev_hash,
    snapshot: row.snapshot,
    change_reason: row.change_reason,
    source_refs: row.source_refs,
  });
  return sha256(payload);
}
function checkedRevision(row) {
  if (!row) return null;
  if (digestRevision(row) !== row.hash) fail("INTEGRITY", `Revision R${row.revision} has an invalid digest`);
  return {
    project_id: row.project_id, revision: row.revision, created_at: row.created_at,
    understanding: JSON.parse(row.snapshot),
    change_reason: row.change_reason,
    source_refs: JSON.parse(row.source_refs),
    prev_hash: row.prev_hash, hash: row.hash,
  };
}
export class UnderstandingStore {
  constructor({ dataDir } = {}) {
    this.dataDir = path.resolve(dataDir ?? path.join(import.meta.dirname, "..", "data"));
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.db = new DatabaseSync(path.join(this.dataDir, "understanding.sqlite"), { timeout: 5000 });
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS topics (
        topic_id TEXT PRIMARY KEY, title TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS projects (
        project_id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'project' CHECK(kind IN ('project','topic','conversation')), title TEXT NOT NULL,
        repository TEXT NOT NULL DEFAULT '', current_revision INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS revisions (
        project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
        revision INTEGER NOT NULL, created_at TEXT NOT NULL,
        snapshot TEXT NOT NULL, change_reason TEXT NOT NULL,
        source_refs TEXT NOT NULL, prev_hash TEXT NOT NULL,
        hash TEXT NOT NULL, request_id TEXT,
        PRIMARY KEY (project_id, revision),
        UNIQUE (project_id, request_id)
      );
      CREATE INDEX IF NOT EXISTS revisions_created ON revisions(created_at);
    `);
    // Non-destructive upgrade of v1: retain original project IDs and every revision/hash.
    if (!this.db.prepare("PRAGMA table_info(projects)").all().some(column => column.name === "topic_id"))
      this.db.exec("ALTER TABLE projects ADD COLUMN topic_id TEXT REFERENCES topics(topic_id) ON DELETE CASCADE");
    this.transact(() => {
      const ungrouped = this.db.prepare("SELECT * FROM projects WHERE topic_id IS NULL").all();
      for (const p of ungrouped) {
        this.db.prepare("INSERT OR IGNORE INTO topics(topic_id,title,created_at,updated_at) VALUES(?,?,?,?)")
          .run(p.project_id,p.title,p.created_at,p.updated_at);
        this.db.prepare("UPDATE projects SET topic_id=? WHERE project_id=?").run(p.project_id,p.project_id);
      }
    });
    this.syncAllTopicFiles();
  }
  close() { this.db.close(); }
  transact(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = fn(); this.db.exec("COMMIT"); return result; }
    catch (err) { this.db.exec("ROLLBACK"); throw err; }
  }
  projectRow(projectId) { return this.db.prepare("SELECT * FROM projects WHERE project_id=?").get(ensureId(projectId)); }
  listProjects() {
    return this.db.prepare("SELECT project_id,topic_id,kind,title,repository,current_revision,created_at,updated_at FROM projects ORDER BY updated_at DESC").all();
  }
  listTopics() {
    return this.db.prepare(`SELECT t.topic_id,t.title,t.created_at,t.updated_at,
      COUNT(p.project_id) AS memory_count, COALESCE(SUM(p.current_revision),0) AS revisions
      FROM topics t LEFT JOIN projects p ON p.topic_id=t.topic_id
      GROUP BY t.topic_id ORDER BY t.updated_at DESC,t.topic_id`).all();
  }
  topicRow(topicId) {
    return this.db.prepare("SELECT * FROM topics WHERE topic_id=?").get(ensureId(topicId));
  }
  createTopic({topic_id,title}) {
    const id=ensureId(topic_id),name=ensureText(title ?? topic_id,"title",160),stamp=now();
    const result=this.transact(()=>{
      const existing=this.topicRow(id);
      if (existing) {
        if (existing.title!==name) fail("CONFLICT","Topic ID already exists with a different title");
        return {created:false,topic:existing};
      }
      this.db.prepare("INSERT INTO topics(topic_id,title,created_at,updated_at) VALUES(?,?,?,?)")
        .run(id,name,stamp,stamp);
      return {created:true,topic:this.topicRow(id)};
    });
    this.syncTopicFiles(id);
    return result;
  }
  assignTopic({project_id,topic_id}) {
    const id=ensureId(project_id),dest=ensureId(topic_id);
    const result=this.transact(()=>{
      const existing=this.projectRow(id);
      if(!existing)fail("NOT_FOUND","Memory record does not exist");
      if(!this.topicRow(dest))fail("NOT_FOUND","Target topic does not exist; create it first");
      if(existing.topic_id===dest)return {moved:false,project_id:id,topic_id:dest};
      this.db.prepare("UPDATE projects SET topic_id=? WHERE project_id=?").run(dest,id);
      this.db.prepare("UPDATE topics SET updated_at=? WHERE topic_id=?").run(now(),dest);
      const source=existing.topic_id;
      if(source===id && this.db.prepare("SELECT COUNT(*) n FROM projects WHERE topic_id=?").get(source).n===0)
        this.db.prepare("DELETE FROM topics WHERE topic_id=?").run(source);
      return {moved:true,project_id:id,topic_id:dest,previous_topic_id:source};
    });
    if(result.moved){
      this.removeTopicView(result.previous_topic_id);
      if(this.topicRow(result.previous_topic_id))this.syncTopicFiles(result.previous_topic_id);
      this.syncTopicFiles(dest);
    }
    return result;
  }
  // Topic folders are human-readable views. SQLite remains the atomic authority for
  // current content and the complete revision history, including concurrent writes.
  topicFolder(topicId) {
    const root=path.join(this.dataDir,"topics"),id=ensureId(topicId);
    if(fs.existsSync(root) && (fs.lstatSync(root).isSymbolicLink() || !fs.lstatSync(root).isDirectory()))
      fail("VALIDATION","Unsafe data/topics directory");
    const folder=path.join(root,id);
    if(fs.existsSync(folder) && (fs.lstatSync(folder).isSymbolicLink() || !fs.lstatSync(folder).isDirectory()))
      fail("VALIDATION","Unsafe topic directory");
    return folder;
  }
  writeView(file,value) {
    const temp=file+"."+randomUUID()+".tmp";
    try {fs.writeFileSync(temp,JSON.stringify(value,null,2)+"\n",{flag:"wx",mode:0o600});fs.renameSync(temp,file);}
    finally {if(fs.existsSync(temp))fs.unlinkSync(temp);}
  }
  syncTopicFiles(topicId) {
    const topic=this.topicRow(topicId);
    if(!topic)return;
    const dir=this.topicFolder(topicId);
    fs.mkdirSync(dir,{recursive:true});
    const members=this.db.prepare("SELECT project_id,kind,title,current_revision,created_at,updated_at FROM projects WHERE topic_id=? ORDER BY updated_at DESC").all(topic.topic_id);
    for(const file of fs.readdirSync(dir,{withFileTypes:true})){
      if(!file.isFile() || !/^current-[a-z0-9._-]+\.json$/.test(file.name))continue;
      const fileId=file.name.slice(8,-5);
      if(!members.some(m=>m.project_id===fileId))fs.unlinkSync(path.join(dir,file.name));
    }
    this.writeView(path.join(dir,"topic.json"),{...topic,memories:members,canonical_store:"../../understanding.sqlite"});
    for(const member of members){
      if(member.current_revision===0)continue; // Empty legacy records have no snapshot yet.
      const current=this.readCurrent(member.project_id);
      this.writeView(path.join(dir,`current-${member.project_id}.json`),{
        project_id:member.project_id,topic_id:topic.topic_id,revision:current.revision,
        created_at:member.created_at,updated_at:member.updated_at,hash:current.hash,
        understanding:current.understanding
      });
    }
  }
  removeTopicView(topicId) {
    const dir=this.topicFolder(topicId);
    if(!fs.existsSync(dir))return;
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      if(entry.isFile() && (entry.name==="topic.json" || /^current-[a-z0-9._-]+\.json$/.test(entry.name)))
        fs.unlinkSync(path.join(dir,entry.name));
    }
    if(fs.readdirSync(dir).length===0)fs.rmdirSync(dir);
  }
  syncAllTopicFiles() {
    for(const t of this.listTopics())this.syncTopicFiles(t.topic_id);
  }
  readCurrent(projectId) {
    const id = ensureId(projectId);
    const project = this.projectRow(id);
    if (!project) return { exists: false, project_id: id, revision: 0 };
    const record = checkedRevision(this.db.prepare("SELECT * FROM revisions WHERE project_id=? AND revision=?").get(id, project.current_revision));
    if (!record) fail("INTEGRITY", "Project points to an absent revision");
    return { exists: true, project, ...record };
  }
  readRevision(projectId, revision) {
    const id = ensureId(projectId), rev = ensureInteger(revision, "revision", 1);
    const row = this.db.prepare("SELECT * FROM revisions WHERE project_id=? AND revision=?").get(id, rev);
    if (!row) fail("NOT_FOUND", "Revision not found");
    return checkedRevision(row);
  }
  listRevisions(projectId, { limit = 30, offset = 0 } = {}) {
    const id = ensureId(projectId);
    const rows = this.db.prepare("SELECT revision,created_at,change_reason,hash,prev_hash FROM revisions WHERE project_id=? ORDER BY revision DESC LIMIT ? OFFSET ?")
      .all(id, ensureInteger(limit, "limit", 1, 100), ensureInteger(offset, "offset", 0));
    return { project_id: id, total: this.db.prepare("SELECT count(*) n FROM revisions WHERE project_id=?").get(id).n, revisions: rows };
  }
  save({ project_id, topic_id, kind, title, repository = "", expected_revision, understanding, change_reason, source_refs = [], request_id = null }) {
    if (kind !== undefined && !["project","topic","conversation"].includes(kind)) fail("VALIDATION","kind must be project/topic/conversation");
    const id = ensureId(project_id);
    ensureInteger(expected_revision, "expected_revision", 0);
    const normalized = normalizeSnapshot(understanding);
    const snapshot = JSON.stringify(normalized);
    const reason = ensureText(change_reason, "change_reason", 2400);
    const refs = stringList(source_refs, "source_refs", 25);
    const repo = ensureText(repository, "repository", 1500, true);
    const request = request_id === null ? null : ensureText(request_id, "request_id", 120);
    const stamp = now();
    const result=this.transact(() => {
      const existing = this.projectRow(id);
      if (request) {
        const idem = this.db.prepare("SELECT * FROM revisions WHERE project_id=? AND request_id=?").get(id, request);
        if (idem) {
          if (idem.snapshot !== snapshot || idem.change_reason !== reason) fail("CONFLICT", "request_id reused with different content");
          return { saved: false, replay: true, ...checkedRevision(idem) };
        }
      }
      const resolvedKind = kind ?? existing?.kind ?? "project";
      const current = existing?.current_revision ?? 0;
      if (current !== expected_revision) fail("STALE", `Current R${current} differs from expected R${expected_revision}; read and synthesize again before saving`);
      if (current) {
        const before = this.db.prepare("SELECT snapshot FROM revisions WHERE project_id=? AND revision=?").get(id, current);
        if (before.snapshot === snapshot) return { saved: false, unchanged: true, ...this.readCurrent(id) };
      }
      if (existing && existing.kind !== resolvedKind) fail("CONFLICT", "Memory kind mismatch; read existing record and use its kind");
      if (!existing) {
        const selected=ensureId(topic_id ?? id);
        if (!this.topicRow(selected)) {
          if (topic_id !== undefined) fail("NOT_FOUND","Topic does not exist; create the topic before saving to it");
          this.db.prepare("INSERT INTO topics(topic_id,title,created_at,updated_at) VALUES(?,?,?,?)")
            .run(selected,ensureText(title ?? project_id,"title",160),stamp,stamp);
        }
        this.db.prepare("INSERT INTO projects(project_id,topic_id,kind,title,repository,current_revision,created_at,updated_at) VALUES(?,?,?,?,?,0,?,?)")
          .run(id, selected, resolvedKind, ensureText(title ?? project_id, "title", 160), repo, stamp, stamp);
      } else if(topic_id!==undefined && ensureId(topic_id)!==existing.topic_id) {
        fail("CONFLICT","Record belongs to another topic; use understanding_topic_assign");
      }
      const prev = current ? this.db.prepare("SELECT hash FROM revisions WHERE project_id=? AND revision=?").get(id,current)?.hash : "";
      if (current && !prev) fail("INTEGRITY", "Missing predecessor revision");
      const row = { project_id:id, revision:current+1, created_at:stamp, snapshot, change_reason:reason, source_refs:JSON.stringify(refs), prev_hash:prev };
      row.hash = digestRevision(row);
      this.db.prepare("INSERT INTO revisions(project_id,revision,created_at,snapshot,change_reason,source_refs,prev_hash,hash,request_id) VALUES(?,?,?,?,?,?,?,?,?)")
        .run(id,row.revision,stamp,snapshot,reason,row.source_refs,prev,row.hash,request);
      this.db.prepare("UPDATE projects SET current_revision=?,updated_at=?,title=?,repository=? WHERE project_id=?")
        .run(row.revision,stamp,existing?.title ?? ensureText(title ?? project_id,"title",160),existing?.repository || repo,id);
      this.db.prepare("UPDATE topics SET updated_at=? WHERE topic_id=(SELECT topic_id FROM projects WHERE project_id=?)").run(stamp,id);
      return { saved:true, ...checkedRevision(row) };
    });
    if(result.saved)this.syncTopicFiles(this.projectRow(id).topic_id);
    return result;
  }
  compare(projectId, fromRevision, toRevision) {
    const before = this.readRevision(projectId,fromRevision), after = this.readRevision(projectId,toRevision);
    const changes = {};
    for (const field of REQUIRED_FIELDS) {
      const a=before.understanding[field], b=after.understanding[field];
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      if (Array.isArray(a) && Array.isArray(b)) {
        const repr=x=>JSON.stringify(x);
        const old=new Set(a.map(repr)), newer=new Set(b.map(repr));
        changes[field] = { added:b.filter(x=>!old.has(repr(x))), removed:a.filter(x=>!newer.has(repr(x))) };
      } else changes[field]={ from:a,to:b };
    }
    return { project_id:before.project_id, from_revision:fromRevision, to_revision:toRevision, changed:Object.keys(changes).length>0, changes };
  }
  search(query,{ project_id, limit=20 }={}) {
    const q=ensureText(query,"query",200);
    ensureInteger(limit,"limit",1,100);
    const id = project_id == null ? null : ensureId(project_id);
    const match=`%${q.replace(/[\\%_]/g,m=>"\\"+m)}%`;
    const sql=`SELECT project_id,revision,created_at,change_reason,snapshot
               FROM revisions WHERE (snapshot LIKE ? ESCAPE '\\' OR change_reason LIKE ? ESCAPE '\\')${id?" AND project_id=?":""}
               ORDER BY created_at DESC LIMIT ?`;
    const rows=this.db.prepare(sql).all(...(id?[match,match,id,limit]:[match,match,limit]));
    return { query:q, results:rows.map(r=>{
      const pos=r.snapshot.toLowerCase().indexOf(q.toLowerCase());
      return {project_id:r.project_id,revision:r.revision,created_at:r.created_at,change_reason:r.change_reason,excerpt:pos>=0?r.snapshot.slice(Math.max(0,pos-90),pos+q.length+120):r.change_reason};
    })};
  }
  verifyProject(projectId) {
    const id=ensureId(projectId);
    const rows=this.db.prepare("SELECT * FROM revisions WHERE project_id=? ORDER BY revision").all(id);
    let prev="";
    for(let i=0;i<rows.length;i++){
      const r=rows[i];
      if(r.revision!==i+1 || r.prev_hash!==prev) fail("INTEGRITY", `Broken chain at R${r.revision}`);
      checkedRevision(r); prev=r.hash;
    }
    const p=this.projectRow(id);
    if(!p && rows.length) fail("INTEGRITY","Orphaned revisions");
    if(p && p.current_revision!==rows.length) fail("INTEGRITY","Current revision mismatch");
    return { project_id:id, verified_revisions:rows.length, head_hash:prev, valid:true };
  }
  snapshotExport(projectId) {
    const id=ensureId(projectId); this.verifyProject(id);
    const project=this.projectRow(id);
    if(!project) fail("NOT_FOUND","Project does not exist");
    const revisions=this.db.prepare("SELECT * FROM revisions WHERE project_id=? ORDER BY revision").all(id);
    const topic=this.topicRow(project.topic_id??id);
    const payload={format:FORMAT,exported_at:now(),project,...(topic?{topic}:{}),revisions};
    return { ...payload, checksum:sha256(JSON.stringify(payload)) };
  }
  inspectSnapshotImport(archive,{mode="merge"}={}) {
    if(!["merge","replace"].includes(mode)) fail("VALIDATION","mode must be merge or replace");
    if(!archive || typeof archive!=="object" || archive.format!==FORMAT) fail("VALIDATION","Unsupported export schema");
    const {checksum,...payload}=archive;
    if(sha256(JSON.stringify(payload))!==checksum) fail("INTEGRITY","Export checksum failed");
    const p=archive.project,id=ensureId(p?.project_id);
    if(!Array.isArray(archive.revisions)||archive.revisions.length<1 || archive.revisions.length>100000) fail("VALIDATION","Invalid revision list");
    if(p.current_revision!==archive.revisions.length) fail("INTEGRITY","Export head revision mismatch");
    if(!["project","topic","conversation"].includes(p.kind??"project"))fail("VALIDATION","Invalid memory kind in archive");
    let previous="";
    for(let i=0;i<archive.revisions.length;i++){
      const r=archive.revisions[i];
      if(r.project_id!==id || r.revision!==i+1 || r.prev_hash!==previous)
        fail("INTEGRITY",`Invalid imported ancestry at R${i+1}`);
      checkedRevision(r);
      normalizeSnapshot(JSON.parse(r.snapshot));
      previous=r.hash;
    }
    this.verifyProject(id);
    const local=this.projectRow(id);
    const localRows=local?this.db.prepare("SELECT hash FROM revisions WHERE project_id=? ORDER BY revision").all(id):[];
    if(mode==="merge" && local && local.kind !== (p.kind??"project")) fail("CONFLICT","Memory kind differs from imported record");
    if(mode==="merge" && local){
      const overlap=Math.min(localRows.length,archive.revisions.length);
      for(let i=0;i<overlap;i++)
        if(localRows[i].hash!==archive.revisions[i].hash)
          fail("CONFLICT",`Diverged history at R${i+1}; merge cannot rewrite it`);
    }
    const before=localRows.length;
    const incoming=archive.revisions.length;
    return {project_id:id,kind:p.kind??"project",title:p.title,existing_revisions:before,
      incoming_revisions:incoming,existing_head_hash:localRows.at(-1)?.hash??"",
      incoming_head_hash:previous,action:mode==="replace"&&!!local?"replace":before>=incoming?"unchanged":local?"extend":"create",
      revisions_to_import:mode==="replace"?incoming:Math.max(0,incoming-before)};
  }
  importBatch(archives,{mode="merge"}={}) {
    if(!Array.isArray(archives)||archives.length<1||archives.length>1000)fail("VALIDATION","A non-empty batch of at most 1000 archives is required");
    const ids=new Set();
    for(const archive of archives){
      const inspection=this.inspectSnapshotImport(archive,{mode});
      if(ids.has(inspection.project_id))fail("VALIDATION","Duplicate memory ID in import bundle");
      ids.add(inspection.project_id);
    }
    const result=this.transact(()=>archives.map(archive=>this.importSnapshot(archive,{mode,inTransaction:true})));
    this.syncAllTopicFiles();
    return result;
  }
  importSnapshot(archive,{mode="merge",inTransaction=false}={}) {
    if(!["merge","replace"].includes(mode)) fail("VALIDATION","mode must be merge or replace");
    if(!archive || typeof archive!=="object" || archive.format!==FORMAT) fail("VALIDATION","Unsupported export schema");
    const {checksum,...payload}=archive;
    if(sha256(JSON.stringify(payload))!==checksum) fail("INTEGRITY","Export checksum failed");
    const p=archive.project,id=ensureId(p?.project_id);
    if(!Array.isArray(archive.revisions)||archive.revisions.length<1 || archive.revisions.length>100000) fail("VALIDATION","Invalid revision list");
    let previous="";
    for(let i=0;i<archive.revisions.length;i++){
      const r=archive.revisions[i];
      if(r.project_id!==id || r.revision!==i+1 || r.prev_hash!==previous) fail("INTEGRITY", `Invalid imported ancestry at R${i+1}`);
      checkedRevision(r);
      normalizeSnapshot(JSON.parse(r.snapshot));
      previous=r.hash;
    }
    if(p.current_revision!==archive.revisions.length) fail("INTEGRITY","Export head revision mismatch");
    const work=()=>{
      const local=this.projectRow(id);
      const localRows=local?this.db.prepare("SELECT hash FROM revisions WHERE project_id=? ORDER BY revision").all(id):[];
      if(mode==="merge" && local){
        const overlap=Math.min(localRows.length,archive.revisions.length);
        for(let i=0;i<overlap;i++) if(localRows[i].hash!==archive.revisions[i].hash) fail("CONFLICT", `Diverged history at R${i+1}; import cannot silently rewrite it`);
        if(localRows.length>=archive.revisions.length) return {imported:0,project_id:id,current_revision:localRows.length,unchanged:true};
      }
      if(mode==="replace" && local) this.db.prepare("DELETE FROM projects WHERE project_id=?").run(id);
      if(!local || mode==="replace"){
        const selected=ensureId(p.topic_id ?? id);
        if(!this.topicRow(selected)){
          const entry=archive.topic?.topic_id===selected?archive.topic:null;
          this.db.prepare("INSERT INTO topics(topic_id,title,created_at,updated_at) VALUES(?,?,?,?)")
            .run(selected,ensureText(entry?.title??p.title,"title",160),entry?.created_at??p.created_at,entry?.updated_at??p.updated_at);
        }
        const kind = p.kind ?? "project";
        if (!["project","topic","conversation"].includes(kind)) fail("VALIDATION","Invalid memory kind in archive");
        this.db.prepare("INSERT INTO projects(project_id,topic_id,kind,title,repository,current_revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(id,selected,kind,ensureText(p.title,"title",160),ensureText(p.repository ?? "","repository",1500,true),0,p.created_at,p.updated_at);
      }
      const first=(mode==="merge" && local)?localRows.length:0;
      const insert=this.db.prepare("INSERT INTO revisions(project_id,revision,created_at,snapshot,change_reason,source_refs,prev_hash,hash,request_id) VALUES(?,?,?,?,?,?,?,?,?)");
      for(const r of archive.revisions.slice(first)){
        insert.run(id,r.revision,r.created_at,r.snapshot,r.change_reason,r.source_refs,r.prev_hash,r.hash,r.request_id??null);
      }
      this.db.prepare("UPDATE projects SET current_revision=?,updated_at=? WHERE project_id=?").run(p.current_revision,p.updated_at,id);
      return {imported:archive.revisions.length-first,project_id:id,current_revision:p.current_revision,replaced:mode==="replace" && !!local};
    };
    if(inTransaction)return work();
    const result=this.transact(work);
    this.syncAllTopicFiles();
    return result;
  }
  resetProject(projectId) {
    const id=ensureId(projectId),previous=this.projectRow(id)?.topic_id;
    const result=this.transact(()=>({project_id:id,deleted:this.db.prepare("DELETE FROM projects WHERE project_id=?").run(id).changes===1}));
    if(previous)this.syncTopicFiles(previous);
    return result;
  }
  resetTopic(topicId) {
    const id=ensureId(topicId);
    const result=this.transact(()=>{
      const records=this.db.prepare("SELECT COUNT(*) n FROM projects WHERE topic_id=?").get(id).n;
      const deleted=this.db.prepare("DELETE FROM topics WHERE topic_id=?").run(id).changes===1;
      return {topic_id:id,deleted,deleted_projects:deleted?records:0};
    });
    if(result.deleted)this.removeTopicView(id);
    return result;
  }
  resetAll() {
    const ids=this.listTopics().map(x=>x.topic_id);
    const result=this.transact(()=>{
      const deleted_projects=this.db.prepare("DELETE FROM projects").run().changes;
      this.db.prepare("DELETE FROM topics").run();
      return {deleted_projects};
    });
    for(const id of ids)this.removeTopicView(id);
    return result;
  }
}
export function resolveSafeArchive(baseDir,filename) {
  if (typeof filename !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,200}\.json$/.test(filename) || filename.includes(".."))
    fail("VALIDATION","Archive filename must be a simple .json file name; paths are not accepted");
  return path.join(baseDir,filename);
}
export function createArchiveFile(store,projectId) {
  const value=store.snapshotExport(projectId), root=path.join(store.dataDir,"exports");
  fs.mkdirSync(root,{recursive:true});
  const name=`${value.project.project_id}-${now().replace(/[:.]/g,"-")}-${randomUUID().slice(0,8)}.json`;
  const final=resolveSafeArchive(root,name), temp=final+".tmp";
  const json=JSON.stringify(value,null,2)+"\n";
  fs.writeFileSync(temp,json,{encoding:"utf8",flag:"wx",mode:0o600});
  fs.renameSync(temp,final);
  return {archive_file:final,bytes:bytes(json),project_id:value.project.project_id,revisions:value.revisions.length,checksum:value.checksum};
}
export function readArchiveFile(store,fileName) {
  const imports=path.join(store.dataDir,"imports"), exports=path.join(store.dataDir,"exports");
  resolveSafeArchive(imports,fileName); // validate basename before searching existing directories
  for(const dir of [imports,exports]){
    if (!fs.existsSync(dir)) continue;
    const directoryInfo=fs.lstatSync(dir);
    if(directoryInfo.isSymbolicLink() || !directoryInfo.isDirectory()) fail("VALIDATION","Archive folder must be a regular directory");
    const full=resolveSafeArchive(dir,fileName);
    if(fs.existsSync(full)){
      if(fs.lstatSync(full).isSymbolicLink()) fail("VALIDATION","Archive cannot be a symbolic link");
      if(!fs.statSync(full).isFile() || fs.statSync(full).size>25_000_000) fail("LIMIT","Archive size exceeds 25MB");
      return JSON.parse(fs.readFileSync(full,"utf8"));
    }
  }
  fail("NOT_FOUND","Archive not found in data/imports or data/exports");
}
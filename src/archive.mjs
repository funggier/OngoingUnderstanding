import fs from "node:fs";
import path from "node:path";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { FORMAT, UnderstandingError, createArchiveFile, readArchiveFile, resolveSafeArchive } from "./store.mjs";

const BUNDLE_FORMAT = "ongoing-understanding/bundle-v1";
const secret = randomBytes(32);
const hash = value => createHash("sha256").update(value).digest("hex");
const error = (code, message) => { throw new UnderstandingError(code, message); };

function writeExport(store, name, document) {
  const folder = path.join(store.dataDir, "exports");
  fs.mkdirSync(folder, { recursive: true });
  const dest = resolveSafeArchive(folder, name);
  const temp = dest + "." + randomUUID() + ".tmp";
  const content = JSON.stringify(document, null, 2) + "\n";
  if (Buffer.byteLength(content) > 25_000_000) error("LIMIT", "Export exceeds the 25 MB maximum; export individual topics");
  try {
    fs.writeFileSync(temp, content, { flag: "wx", mode: 0o600 });
    fs.renameSync(temp, dest);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
  return { archive_file: dest, filename: name, bytes: Buffer.byteLength(content), sha256: hash(content) };
}
export function exportUnderstanding(store, { project_id = "all" } = {}) {
  if (project_id !== "all") {
    const result = createArchiveFile(store, project_id);
    return { ...result, filename: path.basename(result.archive_file), exported: 1, format: FORMAT };
  }
  const projects = store.listProjects();
  if (projects.length > 1000) error("LIMIT", "Export all exceeds 1000 memory records; export by topic");
  const items = projects.map(project => store.snapshotExport(project.project_id));
  const envelope = { format: BUNDLE_FORMAT, created_at: new Date().toISOString(), items };
  const document = { ...envelope, checksum: hash(JSON.stringify(envelope)) };
  const name = `all-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}.json`;
  return { ...writeExport(store, name, document), exported: items.length, format: BUNDLE_FORMAT };
}
function archiveItems(archive) {
  if (!archive || typeof archive !== "object" || Array.isArray(archive)) error("VALIDATION", "Invalid archive");
  if (archive.format === FORMAT) return [archive];
  if (archive.format !== BUNDLE_FORMAT) error("VALIDATION", "Unsupported understanding archive format");
  const { checksum, ...payload } = archive;
  if (checksum !== hash(JSON.stringify(payload))) error("INTEGRITY", "Bundle checksum mismatch");
  if (!Array.isArray(archive.items) || archive.items.length > 1000) error("VALIDATION", "Invalid bundle item count");
  const unique = new Set();
  for (const item of archive.items) {
    const id = item?.project?.project_id;
    if (typeof id !== "string" || unique.has(id)) error("VALIDATION", "Duplicate or invalid archive project");
    unique.add(id);
  }
  return archive.items;
}
function loadPreview(store, filename, mode) {
  if (!["merge","replace"].includes(mode)) error("VALIDATION", "mode must be merge or replace");
  const document = readArchiveFile(store, filename);
  const items = archiveItems(document);
  const plan = items.map(item => store.inspectSnapshotImport(item, { mode }));
  const fileFingerprint = hash(JSON.stringify(document));
  const envelope = {
    filename, mode, file_fingerprint: fileFingerprint,
    projects: plan.map(p => ({
      project_id: p.project_id, kind: p.kind, existing_revisions: p.existing_revisions,
      existing_head_hash: p.existing_head_hash, incoming_revisions: p.incoming_revisions,
      incoming_head_hash: p.incoming_head_hash, action: p.action,
    }))
  };
  const digest = createHmac("sha256", secret).update(JSON.stringify(envelope)).digest("hex");
  return {
    preview_token: digest, filename, mode, format: document.format,
    projects: plan, project_count: plan.length,
    total_revisions_to_import: plan.reduce((total,p)=>total + p.revisions_to_import,0),
    will_replace: plan.some(p=>p.action==="replace"),
    archive_integrity_checked: true, items
  };
}
export function previewImport(store, { filename, mode = "merge" }) {
  const { items, ...preview } = loadPreview(store, filename, mode);
  return { ...preview, applied:false,
    instruction:"Review the proposed actions. To apply, call understanding_import with apply=true and this preview_token. Replace requires explicit user authorization and allow_replace=true." };
}
export function importUnderstanding(store, { filename, mode = "merge", apply = false, preview_token, allow_replace = false }) {
  const current = loadPreview(store, filename, mode);
  if (!apply) {
    const {items, ...safe} = current;
    return { ...safe, applied:false, instruction:"Preview only. Apply with apply=true and this preview_token; replacement needs allow_replace=true and user authorization." };
  }
  if (typeof preview_token !== "string" || !/^[0-9a-f]{64}$/.test(preview_token))
    error("CONFIRM_REQUIRED","Import requires a valid preview_token from an earlier review");
  const supplied = Buffer.from(preview_token,"hex"), expected=Buffer.from(current.preview_token,"hex");
  if (!timingSafeEqual(supplied,expected))
    error("STALE_PREVIEW","Archive or current memory changed since preview; preview again");
  if (current.will_replace && !allow_replace)
    error("CONFIRM_REQUIRED","Replace would overwrite existing memory; explicit authorization and allow_replace=true are required");
  const backups=[];
  if (mode==="replace") {
    for (const project of current.projects) {
      if (project.existing_revisions > 0) backups.push(createArchiveFile(store,project.project_id));
    }
  }
  const results=current.items.length?store.importBatch(current.items,{mode}):[];
  return { applied:true, mode, filename,
    imported_revisions:results.reduce((sum,r)=>sum+r.imported,0),
    results, backups:backups.map(b=>({project_id:b.project_id,archive_file:b.archive_file,revisions:b.revisions})) };
}

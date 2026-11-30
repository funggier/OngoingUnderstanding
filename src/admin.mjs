import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { UnderstandingStore } from "./store.mjs";
import { exportUnderstanding, importUnderstanding } from "./archive.mjs";

async function ask(message) {
  const ui = createInterface({input:stdin,output:stdout});
  try { return (await ui.question(message)).trim(); }
  finally { ui.close(); }
}
const usage = `OngoingUnderstanding local maintenance
Usage:
  node src/admin.mjs list
  node src/admin.mjs verify <memory-id|all>
  node src/admin.mjs export <memory-id|all>
  node src/admin.mjs import [archive.json] [merge|replace]
  node src/admin.mjs reset [memory-id|all]
  node src/admin.mjs reset all --purge

Export/Import are also available as MCP tools with preview-based safety.
Reset is local-only. Place external files inside data/imports/ for import.
Reset preserves export files unless --purge is explicitly confirmed.
Neither command deletes credentials, code, other applications or project source repositories.`;
const [command,first,second] = process.argv.slice(2);
const store = new UnderstandingStore({dataDir:process.env.OU_DATA_DIR});

try {
  if (command === "list") {
    console.log(JSON.stringify(store.listProjects(),null,2));
  } else if (command === "verify") {
    const ids = first === "all" ? store.listProjects().map(p=>p.project_id) : [first];
    for (const id of ids) console.log(JSON.stringify(store.verifyProject(id)));
  } else if (command === "export") {
    const id = first ?? await ask("Memory id (or all): ");
    console.log(JSON.stringify(exportUnderstanding(store,{project_id:id}),null,2));
  } else if (command === "import") {
    const filename = first ?? await ask("Archive filename in data/imports or data/exports: ");
    const mode = second ?? "merge";
    const preview = importUnderstanding(store,{filename,mode});
    console.log(JSON.stringify(preview,null,2));
    const confirm = mode === "replace" && preview.will_replace ? "REPLACE" : "IMPORT";
    const typed = await ask(`Type ${confirm} to apply this preview: `);
    if (typed !== confirm) {
      console.log("Cancelled; no imported records.");
      process.exitCode=2;
    } else {
      console.log(JSON.stringify(importUnderstanding(store,{filename,mode,apply:true,
        preview_token:preview.preview_token,allow_replace:confirm==="REPLACE"}),null,2));
    }
  } else if (command === "reset") {
    const scope = first ?? "all";
    const purge = second === "--purge";
    if (second && !purge) throw new Error("Unknown reset option");
    if (purge && scope !== "all") throw new Error("Purge is only available for the complete data store");
    const confirm = purge ? "PURGE ALL" : scope === "all" ? "RESET ALL" : `RESET ${scope}`;
    console.log("This removes selected understanding and revision history from the active SQLite store.");
    console.log(purge ?
      "PURGE also deletes JSON files in this installation's data/exports and data/imports folders." :
      "Export files are preserved. Source projects and credentials are not touched.");
    const typed = await ask(`Type ${confirm} to confirm: `);
    if (typed !== confirm) {
      console.log("Cancelled; no changes.");
      process.exitCode=2;
    } else {
      const result = scope === "all" ? store.resetAll() : store.resetProject(scope);
      store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      store.db.exec("VACUUM");
      if (purge) {
        let deleted = 0;
        for (const folder of ["exports","imports"]) {
          const dir = path.join(store.dataDir,folder);
          if (!fs.existsSync(dir)) continue;
          for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
            if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".json")) continue;
            fs.unlinkSync(path.join(dir,entry.name));
            deleted++;
          }
        }
        result.purged_archive_files=deleted;
      }
      console.log(JSON.stringify(result));
    }
  } else {
    console.log(usage);
    if (command && command !== "help") process.exitCode=2;
  }
} catch(error) {
  console.error(`${error.code ?? "ERROR"}: ${error.message}`);
  process.exitCode=1;
} finally { store.close(); }

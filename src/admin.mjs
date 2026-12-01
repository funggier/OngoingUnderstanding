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
Reset is local-only and works both while MCP/Plugin is running and after Stop.
It uses an atomic SQLite transaction, preserving other memories for scoped reset.
Confirm Reset with Y or y only. Any other answer cancels without changing data.
Reset preserves export files unless --purge is explicitly specified.
Neither command deletes credentials, code, other applications or project source repositories.`;
const [command,first,second,...extra] = process.argv.slice(2);

// Keep confirmation truly non-destructive: don't create or open SQLite until
// the user has supplied a valid reset scope and affirmatively typed Y/y.
let store;
try {
  if (command === "reset") {
    if (extra.length) throw new Error("Unexpected additional reset arguments");
    const scope = first ?? "all";
    const purge = second === "--purge";
    if (second && !purge) throw new Error("Unknown reset option");
    if (purge && scope !== "all") throw new Error("--purge can only be used with reset all");
    if (scope !== "all" && (typeof scope !== "string" || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(scope)))
      throw new Error("Invalid memory ID; expected one ID or all");

    const targetDir = path.resolve(process.env.OU_DATA_DIR ?? path.join(import.meta.dirname,"..","data"));
    console.log(`Reset scope: ${scope}${purge ? " (INCLUDING local JSON archives)" : ""}`);
    console.log(`Reset data folder: ${targetDir}`);
    console.log("This permanently deletes the selected understanding and revision history.");
    console.log("Reset is safe to run while Plugin/MCP is active; another AI save after reset may create new memories.");
    console.log(purge ?
      "PURGE also deletes JSON files inside this installation's data/exports and data/imports folders." :
      "Export files are preserved. Source projects and credentials are not touched.");
    const typed = await ask("Confirm reset? [Y/y = yes, anything else = cancel]: ");
    if (typed.toLowerCase() !== "y") {
      console.log("Cancelled; no changes.");
      process.exitCode=2;
    } else {
      store = new UnderstandingStore({dataDir:process.env.OU_DATA_DIR});
      // Verify every archive directory before deleting any memory, including
      // rejecting junctions/symlinks that could point outside the Plugin.
      const purgeFiles = [];
      if (purge) {
        for (const folder of ["exports","imports"]) {
          const dir = path.join(store.dataDir,folder);
          if (!fs.existsSync(dir)) continue;
          const info = fs.lstatSync(dir);
          if (info.isSymbolicLink() || !info.isDirectory())
            throw new Error(`Refusing purge: data/${folder} is not a regular directory`);
          for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
            if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".json")) continue;
            purgeFiles.push(path.join(dir,entry.name));
          }
        }
      }
      // SQLite WAL serializes concurrent writers. Deleting projects is one
      // transaction and ON DELETE CASCADE removes associated revisions.
      // Do not VACUUM or checkpoint/truncate WAL here: active MCP readers can
      // legitimately hold snapshots while Reset is completing.
      const result = scope === "all" ? store.resetAll() : store.resetProject(scope);
      if (purge) {
        let deleted = 0;
        for (const file of purgeFiles) {
          fs.unlinkSync(file);
          deleted++;
        }
        result.purged_archive_files=deleted;
      }
      console.log(JSON.stringify(result));
    }
  } else {
    store = new UnderstandingStore({dataDir:process.env.OU_DATA_DIR});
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
    } else {
      console.log(usage);
      if (command && command !== "help") process.exitCode=2;
    }
  }
} catch(error) {
  console.error(`${error.code ?? "ERROR"}: ${error.message}`);
  process.exitCode=1;
} finally { store?.close(); }

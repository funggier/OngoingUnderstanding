import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { UnderstandingStore, createArchiveFile, readArchiveFile, resolveSafeArchive } from "./store.mjs";

async function ask(message) {
  const ui=createInterface({input:stdin,output:stdout});
  try{return (await ui.question(message)).trim();}finally{ui.close();}
}
const usage=`OngoingUnderstanding local maintenance (NOT exposed as MCP tools)
Usage:
  node src/admin.mjs list
  node src/admin.mjs verify <project-id|all>
  node src/admin.mjs export <project-id|all>
  node src/admin.mjs import [filename.json] [merge|replace]
  node src/admin.mjs reset [project-id|all]
Archives: data/exports/*.json; copy external files into data/imports/ before import.
Reset does not delete exports, credentials, source repositories or other MCP apps.`;
const [command,first,second]=process.argv.slice(2);
const store=new UnderstandingStore({dataDir:process.env.OU_DATA_DIR});
const hash=s=>createHash("sha256").update(s).digest("hex");
function writeArchive(filename,payload){
  const dir=path.join(store.dataDir,"exports");
  fs.mkdirSync(dir,{recursive:true});
  const name=resolveSafeArchive(dir,filename), tmp=name+".tmp";
  const data=JSON.stringify(payload,null,2)+"\n";
  fs.writeFileSync(tmp,data,{encoding:"utf8",flag:"wx",mode:0o600});
  fs.renameSync(tmp,name);
  return {file:name,bytes:Buffer.byteLength(data),sha256:hash(data)};
}
try{
  if(command==="list"){
    console.log(JSON.stringify(store.listProjects(),null,2));
  }else if(command==="verify"){
    const ids=first==="all"?store.listProjects().map(p=>p.project_id):[first];
    for(const id of ids)console.log(JSON.stringify(store.verifyProject(id)));
  }else if(command==="export"){
    let id=first ?? await ask("Project id (or all): ");
    if(id==="all"){
      const items=store.listProjects().map(p=>store.snapshotExport(p.project_id));
      const envelope={format:"ongoing-understanding/bundle-v1",created_at:new Date().toISOString(),items};
      const archive={...envelope,checksum:hash(JSON.stringify(envelope))};
      const result=writeArchive(`all-${new Date().toISOString().replace(/[:.]/g,"-")}.json`,archive);
      console.log(JSON.stringify({...result,projects:items.length}));
    }else console.log(JSON.stringify(createArchiveFile(store,id)));
  }else if(command==="import"){
    let filename=first ?? await ask("Archive filename (from data/imports or data/exports): ");
    const mode=second??"merge";
    if(!["merge","replace"].includes(mode)) throw new Error("Import mode must be merge or replace");
    const archive=readArchiveFile(store,filename);
    let items=[];
    if(archive.format==="ongoing-understanding/bundle-v1"){
      const {checksum,...payload}=archive;
      if(checksum!==hash(JSON.stringify(payload)))throw new Error("Invalid bundle checksum");
      if(!Array.isArray(archive.items)||archive.items.length>1000)throw new Error("Invalid bundle entries");
      items=archive.items;
    }else items=[archive];
    if(mode==="replace"){
      const names=items.map(v=>v?.project?.project_id).join(", ");
      const confirmation=await ask(`REPLACE existing project memory for [${names}]? Type REPLACE: `);
      if(confirmation!=="REPLACE")throw new Error("Import cancelled");
      for(const item of items){if(item?.project?.project_id && store.projectRow(item.project.project_id))console.log("pre-replace backup: "+JSON.stringify(createArchiveFile(store,item.project.project_id)));}
    }
    const results=[];
    for(const archiveItem of items)results.push(store.importSnapshot(archiveItem,{mode}));
    console.log(JSON.stringify(results,null,2));
  }else if(command==="reset"){
    const scope=first??"all";
    const confirm=scope==="all"?"RESET ALL":`RESET ${scope}`;
    console.log("This removes the selected understanding and revision history from the active SQLite store.");
    console.log("Export files are NOT deleted. Other source projects are NOT modified.");
    const typed=await ask(`Type ${confirm} to confirm: `);
    if(typed!==confirm){console.log("Cancelled; no changes.");process.exitCode=2;}
    else console.log(JSON.stringify(scope==="all"?store.resetAll():store.resetProject(scope)));
  }else{
    console.log(usage);
    if(command && command!=="help")process.exitCode=2;
  }
}catch(error){console.error(`${error.code??"ERROR"}: ${error.message}`);process.exitCode=1;}
finally{store.close();}

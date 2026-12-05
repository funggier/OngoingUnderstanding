import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { stdin, stdout } from "node:process";
import { UnderstandingStore } from "./store.mjs";
import { exportUnderstanding, importUnderstanding } from "./archive.mjs";

// A single readline instance preserves multiple answers from piped input as well
// as interactive console input (topic selection followed by Y/y confirmation).
const ui=createInterface({input:stdin,output:stdout});
const queued=[],waiters=[];
ui.on("line",line=>{const next=waiters.shift();if(next)next(line.trim());else queued.push(line.trim());});
ui.on("close",()=>{while(waiters.length)waiters.shift()("");});
function ask(message){stdout.write(message);return queued.length?Promise.resolve(queued.shift()):
  new Promise(resolve=>waiters.push(resolve));}
const usage=`OngoingUnderstanding local maintenance
  node src/admin.mjs list
  node src/admin.mjs topics
  node src/admin.mjs topic-create <topic-id> <display title>
  node src/admin.mjs topic-assign <memory-id> <topic-id>
  node src/admin.mjs verify <memory-id|all>
  node src/admin.mjs export <memory-id|all>
  node src/admin.mjs import [archive.json] [merge|replace]
  node src/admin.mjs reset               (interactive topic selection)
  node src/admin.mjs reset <topic-id|topic-title|memory-id|all>
  node src/admin.mjs reset all --purge

Topic IDs are stable; display names can differ. Reset with no argument lists
every topic, its numeric menu ID, creation timestamp and memory count.
Selection by numeric ID, exact topic ID or exact display name is supported.
Y or y is the ONLY confirmation. No credentials/settings/source files are deleted.
Reset works while MCP is running and when it is stopped.`;
const [command,first,second,...extra]=process.argv.slice(2);
const dataDir=path.resolve(process.env.OU_DATA_DIR??path.join(import.meta.dirname,"..","data"));
let store;
try {
  if(command==="reset"){
    if(extra.length)throw new Error("Unexpected additional reset arguments");
    const purge=second==="--purge";
    if(second&&!purge)throw new Error("Unknown reset option");
    if(purge&&first!=="all")throw new Error("--purge requires explicit reset all");
    if(first && first!=="all" && !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(first) && first.length>160)
      throw new Error("Invalid topic or memory selection");

    let choice=first;
    let topicRows=[],projectRows=[];
    const databaseExists=fs.existsSync(path.join(dataDir,"understanding.sqlite"));
    if(!choice){
      if(!databaseExists){
        console.log("No stored topics. Cancelled; no changes.");
        process.exitCode=2;
      }else{
        store=new UnderstandingStore({dataDir});
        topicRows=store.listTopics();projectRows=store.listProjects();
        console.log("\nStored topics / รายการหัวข้อ:");
        if(topicRows.length===0){
          console.log("No stored topics. Cancelled; no changes.");
          process.exitCode=2;
        }else{
          topicRows.forEach((t,i)=>console.log(
            `[${i+1}] ${t.title} | ID: ${t.topic_id} | records: ${t.memory_count} | since: ${t.created_at} | updated: ${t.updated_at}`));
          console.log("Type 'all' to erase ALL topics (not just the listed selection).");
          choice=await ask("Select a number, exact topic name, or ID (Enter = cancel): ");
          if(!choice){console.log("Cancelled; no changes.");process.exitCode=2;}
        }
      }
    }
    if(choice){
      if(!store && databaseExists)store=new UnderstandingStore({dataDir});
      if(!topicRows.length)topicRows=store?.listTopics()??[];
      if(!projectRows.length)projectRows=store?.listProjects()??[];
      let selection=null;
      if(choice.toLowerCase()==="all")selection={type:"all",id:"all"};
      else{
        const idx=/^[0-9]+$/.test(choice)?Number(choice):NaN;
        if(Number.isSafeInteger(idx)&&idx>=1&&idx<=topicRows.length)
          selection={type:"topic",id:topicRows[idx-1].topic_id};
        else{
          const byId=topicRows.find(t=>t.topic_id.toLowerCase()===choice.toLowerCase());
          const byTitle=topicRows.filter(t=>t.title.toLowerCase()===choice.toLowerCase());
          if(byId)selection={type:"topic",id:byId.topic_id};
          else if(byTitle.length===1)selection={type:"topic",id:byTitle[0].topic_id};
          else if(byTitle.length>1)throw new Error("Ambiguous topic display name; use the topic ID");
          else{
            const legacy=projectRows.find(p=>p.project_id.toLowerCase()===choice.toLowerCase());
            if(legacy)selection={type:"memory",id:legacy.project_id};
          }
        }
      }
      if(!selection && !databaseExists && /^[a-z0-9][a-z0-9._-]{0,79}$/i.test(choice))
        selection={type:"memory",id:choice};
      if(!selection)throw new Error("Topic or memory not found; nothing deleted");
      const topic=selection.type==="topic"?topicRows.find(t=>t.topic_id===selection.id):null;
      console.log(`\nReset target: ${selection.type} / ${topic?.title??selection.id}${purge?" + JSON archives":""}`);
      console.log(`Data folder: ${dataDir}`);
      console.log(selection.type==="topic"
        ?`This will delete ${topic.memory_count} memory record(s) and ALL revision history belonging to this topic.`
        :"This will permanently delete the selected memory/revisions.");
      console.log("Credentials and connection settings will NOT be removed.");
      if(purge)console.log("PURGE also removes JSON archives in data/exports and data/imports.");
      const confirm=await ask("Confirm deletion? [Y/y = yes; any other answer cancels]: ");
      if(confirm!=="Y"&&confirm!=="y"){
        console.log("Cancelled; no changes.");process.exitCode=2;
      }else{
        if(!store)store=new UnderstandingStore({dataDir});
        // Check scope before making any changes: never accidentally delete a new
        // member added to the selected topic after the user saw the menu.
        if(topic){
          const current=store.listTopics().find(t=>t.topic_id===selection.id);
          if(!current||current.memory_count!==topic.memory_count||current.updated_at!==topic.updated_at)
            throw new Error("Topic changed while selecting; rerun Reset-Data.bat to review latest state");
        }
        const purgeFiles=[];
        if(purge)for(const folder of ["exports","imports"]){
          const dir=path.join(store.dataDir,folder);
          if(!fs.existsSync(dir))continue;
          const info=fs.lstatSync(dir);
          if(info.isSymbolicLink()||!info.isDirectory())throw new Error(`Refusing purge: data/${folder} is not a regular directory`);
          for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
            if(entry.isFile()&&entry.name.toLowerCase().endsWith(".json"))purgeFiles.push(path.join(dir,entry.name));
          }
        }
        const result=selection.type==="all"?store.resetAll():
          selection.type==="topic"?store.resetTopic(selection.id):store.resetProject(selection.id);
        if(purge){
          result.purged_archive_files=0;
          for(const file of purgeFiles){fs.unlinkSync(file);result.purged_archive_files++;}
        }
        console.log(JSON.stringify(result));
      }
    }
  }else{
    store=new UnderstandingStore({dataDir});
    if(command==="list")console.log(JSON.stringify(store.listProjects(),null,2));
    else if(command==="topics")console.log(JSON.stringify(store.listTopics(),null,2));
    else if(command==="topic-create"){
      if(!first||!second||extra.length)throw new Error("Usage: topic-create <topic-id> <display title>");
      console.log(JSON.stringify(store.createTopic({topic_id:first,title:second})));
    }else if(command==="topic-assign"){
      if(!first||!second||extra.length)throw new Error("Usage: topic-assign <memory-id> <topic-id>");
      console.log(JSON.stringify(store.assignTopic({project_id:first,topic_id:second})));
    }else if(command==="verify"){
      const ids=first==="all"?store.listProjects().map(p=>p.project_id):[first];
      for(const id of ids)console.log(JSON.stringify(store.verifyProject(id)));
    }else if(command==="export"){
      const id=first??await ask("Memory ID (or all): ");
      console.log(JSON.stringify(exportUnderstanding(store,{project_id:id}),null,2));
    }else if(command==="import"){
      const filename=first??await ask("Archive filename in data/imports or data/exports: ");
      const mode=second??"merge";
      const preview=importUnderstanding(store,{filename,mode});
      console.log(JSON.stringify(preview,null,2));
      const confirm=mode==="replace"&&preview.will_replace?"REPLACE":"IMPORT";
      const typed=await ask(`Type ${confirm} to apply this preview: `);
      if(typed!==confirm){console.log("Cancelled; no imported records.");process.exitCode=2;}
      else console.log(JSON.stringify(importUnderstanding(store,{filename,mode,apply:true,
        preview_token:preview.preview_token,allow_replace:confirm==="REPLACE"}),null,2));
    }else{console.log(usage);if(command&&command!=="help")process.exitCode=2;}
  }
}catch(error){console.error(`${error.code??"ERROR"}: ${error.message}`);process.exitCode=1;}
finally{store?.close();ui.close();}

# OngoingUnderstanding

**Standalone, portable MCP + Skill for versioned AI understanding memory.** Save a reconciled *current understanding*, not every message. New understanding may arise during software work, planning, consulting, discussing ideas or ordinary casual conversations.

- **Independent**: no dependency on ThinkingCNX, ThinkingAR or ThinkingEVO.
- **Optional composition**: works with all three when requested.
- **Twelve scoped MCP tools**: read/list/save/search/compare versions, plus AI-invocable Export/Import; no arbitrary shell, filesystem, process, or reset tools exposed to AI.
- **Persistent history**: SQLite WAL, immutable revisions with SHA-256 chain, optimistic concurrency, semantic no-op deduplication.
- **Scoped topics**: `kind=project|topic|conversation` and stable `project_id` prevent mixing unrelated subjects.
- **AI and operator Import/Export**: versioned JSON archives with preview-before-import and safe Merge/Replace. **Human-controlled Reset**: Reset-Data.bat, Verify-Data.bat.
- **Windows portable**: run with Node 24+; storage relative to the installation or overridden with `OU_DATA_DIR`.

## MCP tools (exactly twelve)

| Tool | Purpose |
| --- | --- |
| `understandings_list` | List current memory records (projects, topics and conversation themes) |
| `understanding_topics_list` | List all main topics, timestamps, memory counts and revisions |
| `understanding_topic_create` | Create a ChatGPT Project or independent subject topic |
| `understanding_topic_assign` | Regroup existing memory without rewriting revisions |
| `understanding_read` | Read latest snapshot and revision |
| `understanding_save` | Commit synthesized understanding using expected revision |
| `revisions_list` | Browse revision metadata |
| `revision_read` | Retrieve historic snapshots |
| `revisions_compare` | Review changed fields |
| `revisions_search` | Search historical understanding |
| `understanding_export` | Export selected topic or all understanding/history into local `data/exports` |
| `understanding_import` | Preview and then import JSON archive from local `data/imports` or `data/exports` |

Each record's `kind` distinguishes projects from consulting topics and conversation themes. `project_id` is a stable **memory key** for any of these record types; it is not a filesystem path.

## Portable and one process per folder

OngoingUnderstanding follows the MakePortableProgram approach: **one running Plugin per folder**, while separate extracted folders may run in parallel with their own SQLite data, Health Port and Cloud Tunnel ID. Start is serialized with a per-folder file lock and rejects orphan database locks; there is **no multi-instance manager** inside a folder. The Product bundles Node.js 24+ in `bin/node/node.exe` and local `node_modules`, so normal operation requires no system-wide Node/npm. Cross-machine Windows DPAPI credentials and OS Autostart tasks still require reconfiguration. See [Portable requirements (Thai)](docs/PORTABLE_TH.md).

## Windows Product lifecycle (generic command names)

The connected Product uses **`Start-Plugin.cmd`, `Stop-Plugin.cmd`, `Restart-Plugin.cmd`, `Status-Plugin.cmd`** rather than the old LConnect-prefixed command names. Additional commands include `Setup-Plugin.cmd`, `Install-Plugin.cmd`, `Refresh-Plugin.cmd`, Credential and Autostart management, plus `Update-TunnelClient.cmd`. The old LConnect commands are archived locally on migration, not kept as active root commands.

`Status-Plugin.cmd` checks the actual running tunnel plus an independent MCP stdio probe that verifies **exactly twelve** memory tools; a tunnel component state of `not_observed` is shown separately, not mistaken for a local MCP failure. `Restart-Plugin.cmd` launches an independent restart worker, whose logs include `restart_complete` when finished. Double-clicked `.cmd` scripts pause after execution; for automation set `OU_NO_PAUSE=1`.

**Windows permissions:** If a Plugin tunnel was started with elevated Windows privileges, `Stop-Plugin.cmd` and `Restart-Plugin.cmd` verify process identity and process-termination rights before making changes. When required, they request user approval through Windows UAC rather than failing halfway through Stop. A denied prompt aborts without claiming success. If an elevated process was started under another Windows account, that account may need to perform the operation.

**One-command offline ZIP backup:** Run `Backup-Plugin.cmd` to stop the owned process tree, verify exclusive access to SQLite/logs and create+validate a full-folder ZIP in the sibling `OngoingUnderstanding-Backups` directory. The Plugin stays stopped until you run `Start-Plugin.cmd`. For a manual backup, first run `Stop-Plugin.cmd`, which stops only verified Plugin tunnel/child processes and checks that SQLite data and logs are no longer file-locked. Then ZIP the entire Product folder and run `Start-Plugin.cmd` to resume. The ZIP contains local credentials/configuration: keep it private, and reconfigure Windows DPAPI credentials after moving to another machine or user. Never manually delete SQLite WAL/SHM files. See [Windows Plugin Commands (Thai)](docs/PLUGIN_COMMANDS_TH.md) and [Deployment (Thai)](docs/DEPLOYMENT_TH.md).

## Standalone local setup

```powershell
npm ci
npm test
node src/mcp.mjs
```

The MCP server uses stdio and writes only within `data/` by default. The package `mcp.json` shows its launch configuration. A cloud ChatGPT connection additionally requires a supported MCP transport/tunnel and correctly configured credentials. `Start-MCP.cmd` is intended for local stdio hosts; it does not automatically connect a cloud session.

## Existing ChatGPT app

The existing connected OngoingUnderstanding app can be repointed from LConnect to this twelve-tool runtime while keeping its tunnel credentials/connection profile separately. The locally deployed product at `T:\Space\Products\MCPTools\OngoingUnderstanding` is distinct from the Git source. See [Deployment guide](docs/DEPLOYMENT_TH.md).

## Revision model

1. Read the latest relevant record.
2. Analyze current meaning against new information; preserve still-active facts and decisions.
3. Save the **complete revised understanding** with `expected_revision`.
4. On concurrent change, read latest and reconcile again.
5. To resume, retrieve current snapshot first, consult old revisions when needed.

`Compact` means **semantic synthesis**, not text shortening. The MCP cannot see all conversations on its own; the AI must intentionally call it on relevant checkpoints.

## Import and export from AI

When you ask ChatGPT to **export understanding** of one topic or all topics, the agent can call `understanding_export`. Archives are saved as checksum-protected JSON files in the local product's `data/exports` folder; the tool returns the exact filename and location.

To **import**, place an archive under `data/imports` (or reuse a file in `data/exports`) and ask ChatGPT to import it. The agent calls `understanding_import` to preview changes first. A second call with the preview token applies the result. **Merge** is the safe default and rejects divergent revisions. **Replace** requires explicit user authorization and the `allow_replace` flag; pre-replacement backups are written automatically.

Import does not read arbitrary filesystem paths or automatically read files attached to chat; files must be staged in the dedicated plugin folders. The MCP tools do not share memory with an unrelated plugin unless that plugin or the model explicitly uses this one.

## Local backup and reset

`Export-Data.bat [id|all]`, `Import-Data.bat [archive.json] [merge|replace]`, `Reset-Data.bat` (interactive topic picker) or `Reset-Data.bat [topic-id|memory-id|all]` (confirm with `Y` or `y`), `Reset-Data.bat all --purge` (explicit full-memory+archive clean, also confirm with `Y` or `y`), `Verify-Data.bat`. **Reset can be run while the Plugin/MCP is running OR after it has stopped**—the selected records are removed in one SQLite transaction, with no forced checkpoint/VACUUM or process termination. MCP can continue serving and saving new understanding after reset. Cancellation and invalid arguments do not even open/create the database. Ordinary reset preserves exports; purge additionally deletes only regular JSON archives in the plugin's own data folders, rejecting linked archive directories. Neither mode removes credentials, source projects or external files. Import rejects divergent ancestry unless explicitly replacing after backup.

## Security and scope

Data is stored locally unencrypted under the Windows user account; maintain OS filesystem permissions and do not store secrets. Project or topic IDs are constrained, arbitrary filesystem paths are not allowed, snapshots are bounded. Never publish `data/`, `local-secrets/` or tunnel credentials.

[คู่มือการใช้งานภาษาไทย](docs/USER_GUIDE_TH.md) · [Release Notes v0.4.0](docs/RELEASE_NOTES_v0.4.0_TH.md) · [Architecture notes](docs/DESIGN_TH.md) · [Standalone Skill](skills/ongoingunderstanding/SKILL.md) · [Tests](tests/store.test.mjs) · [License](LICENSE).

## ChatGPT-first topic organization (v0.4.0)

A **main topic** groups independent memory records under a name from a ChatGPT Project when known, e.g. `P-Agent-Nori` (stable topic ID `p-agent-nori`) contains the existing `nori` memory record. An ongoing conversation about a distinct, durable subject can also become a main topic automatically; the Skill checks existing topics and reuses matching records before creating new ones. The AI can then keep each topic's synthesized understanding up-to-date without requiring an explicit "save" command for every meaningful checkpoint.

ChatGPT may not supply its Project name as model-visible context; in that case use a name established in the conversation or the existing topic list, not an invented Project label. Topic grouping never rewrites original record IDs, revision numbers, revision hashes, or stored timestamps. SQLite remains authoritative; portable, readable topic views are written inside `data/topics/<topic-id>/`.

Three additional MCP tools: `understanding_topics_list`, `understanding_topic_create`, `understanding_topic_assign`. `understandings_list` returns topic-to-record mapping and `understanding_save` accepts `topic_id` when creating new memory.

Open `Reset-Data.bat` without arguments to see available main topics, numbered IDs, names, and timestamps. Choose by number, exact ID or name, and confirm with `Y` or `y` only. Only the selected topic and its revisions are removed. Type `all` explicitly to remove all topics; `all --purge` additionally deletes dedicated JSON archives. Neither operation deletes source files, credentials, or connection settings.
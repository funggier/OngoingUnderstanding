# OngoingUnderstanding

**Standalone, portable MCP + Skill for versioned AI understanding memory.** Save a reconciled *current understanding*, not every message. New understanding may arise during software work, planning, consulting, discussing ideas or ordinary casual conversations.

- **Independent**: no dependency on ThinkingCNX, ThinkingAR or ThinkingEVO.
- **Optional composition**: works with all three when requested.
- **Seven MCP tools only**: read/list/save/search/compare versions; no shell, filesystem, process, or reset tools exposed to AI.
- **Persistent history**: SQLite WAL, immutable revisions with SHA-256 chain, optimistic concurrency, semantic no-op deduplication.
- **Scoped topics**: `kind=project|topic|conversation` and stable `project_id` prevent mixing unrelated subjects.
- **Human-controlled maintenance**: Reset-Data.bat, Export-Data.bat, Import-Data.bat, Verify-Data.bat.
- **Windows portable**: run with Node 24+; storage relative to the installation or overridden with `OU_DATA_DIR`.

## MCP tools (exactly seven)

| Tool | Purpose |
| --- | --- |
| `projects_list` | List current memory records (projects, topics and conversation themes) |
| `understanding_read` | Read latest snapshot and revision |
| `understanding_save` | Commit synthesized understanding using expected revision |
| `revisions_list` | Browse revision metadata |
| `revision_read` | Retrieve historic snapshots |
| `revisions_compare` | Review changed fields |
| `revisions_search` | Search historical understanding |

Each record's `kind` distinguishes projects from consulting topics and conversation themes; the tool name `projects_list` is kept for compatibility with the initial source.

## Standalone local setup

```powershell
npm ci
npm test
node src/mcp.mjs
```

The MCP server uses stdio and writes only within `data/` by default. The package `mcp.json` shows its launch configuration. A cloud ChatGPT connection additionally requires a supported MCP transport/tunnel and correctly configured credentials. `Start-MCP.cmd` is intended for local stdio hosts; it does not automatically connect a cloud session.

## Existing ChatGPT app

The existing connected OngoingUnderstanding app can be repointed from LConnect to this seven-tool runtime while keeping its tunnel credentials/connection profile separately. The locally deployed product at `T:\Space\Products\MCPTools\OngoingUnderstanding` is distinct from the Git source. See [Deployment guide](docs/DEPLOYMENT_TH.md).

## Revision model

1. Read the latest relevant record.
2. Analyze current meaning against new information; preserve still-active facts and decisions.
3. Save the **complete revised understanding** with `expected_revision`.
4. On concurrent change, read latest and reconcile again.
5. To resume, retrieve current snapshot first, consult old revisions when needed.

`Compact` means **semantic synthesis**, not text shortening. The MCP cannot see all conversations on its own; the AI must intentionally call it on relevant checkpoints.

## Local backup and reset

`Export-Data.bat [id|all]`, `Import-Data.bat [archive.json] [merge|replace]`, `Reset-Data.bat [id|all]` (interactive exact-confirmation), `Verify-Data.bat`. Only memory records are reset; exports/credentials/project source remain untouched. Import rejects divergent ancestry unless explicitly replacing after backup.

## Security and scope

Data is stored locally unencrypted under the Windows user account; maintain OS filesystem permissions and do not store secrets. Project or topic IDs are constrained, arbitrary filesystem paths are not allowed, snapshots are bounded. Never publish `data/`, `local-secrets/` or tunnel credentials.

[Architecture notes](docs/DESIGN_TH.md) · [Standalone Skill](skills/ongoingunderstanding/SKILL.md) · [Tests](tests/store.test.mjs) · [License](LICENSE).

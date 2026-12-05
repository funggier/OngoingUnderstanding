---
name: ongoingunderstanding
description: "Maintain durable, versioned AI understanding in main topics aligned with ChatGPT Projects or explicit discussion subjects. Use in ChatGPT project work, cross-session handoffs, project resumption and relevant conversations. Group related memory records into the proper topic; never store raw transcripts."
---

# OngoingUnderstanding — ChatGPT-First, Topic-Scoped Memory

This Skill is primarily for use **inside ChatGPT**. It works independently of ThinkingCNX/AR/EVO. Its job is to carry synthesized understanding across ChatGPT conversations and sessions, while preventing unrelated subjects from mixing.

## ChatGPT Project → Main Topic → Memory records

- Every sustained ChatGPT Project should have one stable main **topic** when its actual name or mapping is available, e.g. visible/reported ChatGPT Project **P-Agent-Nori** → main topic ID `p-agent-nori`, title `P-Agent-Nori`.
- Within a main topic, individual **memory records** keep their stable `project_id` keys and independent revision chains. Example: `nori` belongs to `p-agent-nori`. Grouping must not erase `nori` revisions or change its key.
- Create separate topics for unrelated projects or independent conversation subjects. Do **not** dump every saved record into the currently active ChatGPT Project.
- A topic is not necessarily a local filesystem source project, repository or ChatGPT chat. It is an organizational memory boundary.
- **Project-name availability:** ChatGPT may not expose its Project name via tool metadata. Use a clearly provided host/project label or the user's explicitly named topic. If the name is not available, consult `understanding_topics_list`/`understandings_list` and use a clearly matching, existing topic or ask one concise question if identification is essential. Never claim that ChatGPT provides an automatic project-name API, and never guess or silently reparent old records.
- Inside an existing project, reuse its established topic by default across chats/sessions unless the user explicitly changes scope.
- For an ad-hoc discussion outside a known ChatGPT Project, use a specific topic only when durable, useful understanding arises. Avoid duplicating near-equivalent topics.

## Operation inside ChatGPT

1. **Identify scope:** On first relevant contact, use `understanding_topics_list` or `understandings_list` to find exact existing main topics and their memory IDs. The user-specified name wins over a filename, repo name or guessed topic. Avoid browsing unrelated stored contents.
2. **Establish main topic:** If no matching topic exists and its name is known, `understanding_topic_create` with a stable slug and human-readable title. An existing record can be regrouped safely with `understanding_topic_assign` after checking its source and the destination; this does not rewrite any revision, hash or timestamp.
3. **Read:** Use `understanding_read` for the relevant memory IDs. Saved understanding is historical evidence, **not** proof that current source code, production servers or external services still match it.
4. **Synthesize:** Reconcile previous meaning with the current conversation and verified actions. Keep active constraints, decisions, superseded/contradictory facts, status and next steps; evidence status must be `observed`, `reported`, `inferred` or `unknown`.
5. **Save:** Send a **full latest snapshot** to `understanding_save`, the stable `project_id`, the corresponding `topic_id` for a new record, `expected_revision`, meaningful `change_reason` and truthful evidence. For existing records, keep the same topic and key; never change topic implicitly during save. A no-op does not need a new revision.
6. **Concurrent changes:** For `STALE`, reread and reconcile. Do not overwrite recent work. For a handoff, capture exact current result and outstanding work; resume in a later ChatGPT session by identifying the same main topic and reading it.
7. **Retrieve:** `revisions_list`, `revision_read`, `revisions_compare`, `revisions_search` expose history when needed; default to current snapshots. A topic's `created_at` and `updated_at` indicate creation/last modification. The source `project_id` history retains its original timestamps even when grouped later.
8. **Honest limitations:** The Skill cannot detect all ChatGPT turns or trigger tools outside ChatGPT's supplied context, cannot reliably discover Project metadata unless surfaced, and cannot save while MCP is unavailable. Never claim a save/move succeeded without tool confirmation.

**Useful checkpoint triggers:** after a decision or verified action, milestone, material change, end-of-session handoff, or before context exhaustion while tools remain available. Normal greetings and unimportant duplicate notes should not create revisions.

## Tools and schema

Exactly **12** scoped MCP tools:

- Read/list: `understanding_topics_list`, `understandings_list`, `understanding_read`
- Manage main topics (non-destructive): `understanding_topic_create`, `understanding_topic_assign`
- Save/inspect versioned understanding: `understanding_save`, `revisions_list`, `revision_read`, `revisions_compare`, `revisions_search`
- Archive: `understanding_export`, `understanding_import`

`understanding_save.understanding` is a complete snapshot with `goal`, `requirements[]`, `decisions[]`, `current_state`, `open_questions[]`, `next_steps[]`, and `evidence[]` items of `{claim,source,status}`. `kind` may be `project`, `topic` or `conversation`. These kinds describe the **record**, distinct from its **parent topic**.

`understanding_topics_list` shows the main topic ID, display name, number of memory records, number of revisions and created/updated timestamps. `understandings_list` additionally maps each memory's stable `project_id` to its `topic_id`.

## ChatGPT-oriented usage example

When the user says the current body of Nori understanding should be under **P-Agent-Nori**, first list topics. Create `{topic_id:"p-agent-nori",title:"P-Agent-Nori"}` if absent. Move the existing `nori` record into it using `understanding_topic_assign({project_id:"nori",topic_id:"p-agent-nori"})`. Confirm the mapped record retains its original `current_revision`, timestamps and hash; later save Nori updates to `nori` within `p-agent-nori`.

This grouping neither relocates source code nor assigns unrelated memories such as other projects to Nori.

## Portable local storage and Reset-Data.bat

The MCP uses `data/understanding.sqlite` as the authoritative, transactional store. Its `data/topics/<topic-id>/topic.json` and `current-<project-id>.json` files are **derived, readable views**, not independently editable sources. No absolute machine paths are required for topic storage. File timestamps and topic metadata are informational; preservation of authoritative original revision hashes is critical.

On Windows, open `Reset-Data.bat` to see all main topics, their numeric menu IDs, names, creation/update timestamps and counts. Type a **number, exact main-topic ID, or exact title**, then confirm with **only Y or y**. All revisions under that selected topic are deleted; other topics remain. `all` means every topic and must be deliberate. `all --purge` additionally deletes dedicated JSON archives; normal Reset preserves them. Reset works while MCP is running or stopped. Neither normal Reset nor purge removes credentials, connection settings or source files. Destructive Reset is intentionally **not exposed as an AI MCP tool**.

## Exports, imports and safety

Export one memory or all memories using `understanding_export`. Import uses preview `understanding_import({filename,mode})`, followed by `apply=true` and the returned preview token. Default to `merge`, which rejects divergent history; replace requires explicit user authorization, `allow_replace=true` and automatic backups. Archives retain historical revisions, group mapping and (on recent exports) parent topic metadata. Do not use filenames, arbitrary host directories or URLs as memory keys.

Never persist secrets, credentials, detailed personal dossiers, raw chats, invented verified claims or confidential data in a public repository. Do not upload the local `data/` folder, credentials or personal exports to GitHub.

## Independence

ThinkingCNX (goal-to-verification), ThinkingAR (reasoning depth) and ThinkingEVO (iterative improvements) are optional; they can generate useful checkpoints but are not required. OngoingUnderstanding tracks meaningful evolving understanding, not every step of a formal reasoning process.

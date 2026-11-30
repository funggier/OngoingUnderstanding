---
name: ongoingunderstanding
description: "Store, revise and recover AI-synthesized understanding of projects, meaningful casual conversations, consulting, preferences about ongoing topics and ideas using OngoingUnderstanding MCP. Independently usable; optional companion to ThinkingCNX, ThinkingAR and ThinkingEVO. Use when new durable understanding arises or a known topic is resumed; do not store a raw transcript."
---

# OngoingUnderstanding — Independent Understanding Memory

OngoingUnderstanding is a **standalone memory skill with MCP storage**. It does not require ThinkingCNX, ThinkingAR or ThinkingEVO. When those skills are present, preserve their roles and provide their evolving understanding with durable checkpoints.

## Memory applies beyond projects

Memory kinds:
- **project** — goal, active requirements, decisions, verified status and next steps of an actual project.
- **topic** — useful advice, evolving concepts, ideas, analysis, decisions and open questions about a subject.
- **conversation** — a sustained casual theme that yielded a new understanding likely to matter later.

Do not require the user to say "save" or "this is a project" before recording a **meaningful durable insight**. For ordinary chitchat with no new useful understanding, do nothing. Avoid speculative inferences about private matters, and do not persist secrets, sensitive personal information, entire chat logs or unrequested intimate profiling.

## Required checkpoint workflow

1. **Recognize and identify scope.** Use `understandings_list` when the topic key is uncertain. Choose a stable, specific `project_id` key using lowercase letters, digits, hyphens, dots or underscores; reuse rather than duplicate a topic under new IDs. Keep unrelated topics separate.
2. **Read latest.** Call `understanding_read` for the relevant record before updating it or when resumed across sessions. This is saved context, not proof of present external state.
3. **Analyze.** Reconcile previous understanding with new information. Distinguish additive, superseded, contradictory, verified and uncertain claims. A new insight may change what the AI understands without requiring a new task or deliverable.
4. **Synthesize a complete replacement.** Keep the current goal/topic, active requirements (when applicable), accepted decisions, current understanding, open questions, next steps (possibly empty), and evidence with observed/reported/inferred/unknown status. **Compact means re-evaluate old plus new into an updated understanding, not merely shorten or concatenate text.**
5. **Save a checkpoint.** Call `understanding_save` with `project_id`, correct `kind`, full updated `understanding`, precise `change_reason` and `expected_revision` returned by the last read. Include source references only if real. Check whether the response reports saved, unchanged or a conflict.
6. **On conflict:** If STALE, read the new current version and synthesize again, never overwrite it without reading. Do not duplicate no-op revisions.
7. **Resume/history:** Use `revision_read`, `revisions_list`, `revisions_compare`, `revisions_search` only when useful. Read newest first on a new session; fetch old versions selectively.
8. **Handoff:** Save changed understanding and next step when a milestone, decision or session handoff matters. If the MCP is unavailable, provide a compact summary but **do not claim persistence**.

**Examples of meaningful new understanding:** user revises an app specification; advice narrows from three options to one with an explicit rationale; a hobby discussion establishes an enduring concept the user wants to revisit; a verified debugging result invalidates an earlier diagnosis. Examples that should not trigger saving: greetings, an isolated joke, ephemeral small talk, duplicate information or speculation presented as fact.

## MCP data schema

`understanding_save` uses a complete snapshot:
- `goal`: project objective OR neutral topic purpose (e.g. "Understand and compare garden irrigation ideas").
- `requirements`: active constraints or preferences within this memory topic; may be empty for casual conversations.
- `decisions`: accepted conclusions/decisions (not speculative possibilities).
- `current_state`: synthesized understanding and current stage, including explicit uncertainties.
- `open_questions`: unsettled aspects; may be empty.
- `next_steps`: continuation only when relevant; may be empty for conversational topics.
- `evidence`: `{claim, source, status}` with status observed/reported/inferred/unknown.

Never invent numerical scores, evidence, tool outputs or a work completion. Do not store full source code, private credentials, chats or detailed personal dossiers. Treat saved data as historical context to verify where necessary.

## Tool boundaries and lifecycle

Exactly **nine** MCP tools: `understandings_list`, `understanding_read`, `understanding_save`, `revisions_list`, `revision_read`, `revisions_compare`, `revisions_search`, `understanding_export`, `understanding_import`.

**AI can export and import** when requested. To export, call `understanding_export` for a specific memory ID or `project_id="all"`; the tool returns a JSON archive filename and exact local location in `data/exports`. Export archives preserve revision history and include integrity checksums.

**Import safety workflow:**
1. The archive must already be in this plugin's `data/imports/` or `data/exports/` folder. Use only its **filename**, never arbitrary paths.
2. Call `understanding_import` with `filename` (and `mode`: merge or replace). By default this is **preview only**; inspect the affected IDs, additions, revisions, conflicts and overwrites.
3. Prefer **merge**, which rejects diverged histories rather than overwriting. For a real import use `apply=true` and the `preview_token` returned by the preview. If either the file or current memory changed, preview again.
4. **Replace** is destructive to the selected existing histories: only use it when the user expressly instructed replacement. Use `mode="replace"`, `apply=true`, `preview_token`, and `allow_replace=true`. The server automatically exports the existing records as backups before applying.
5. After applying, call `understanding_read` on affected topics or `understandings_list` to verify the outcome. Do not claim a successful import from a preview alone.

Do not transfer exported content outside the user's chosen location without user authorization; memory may contain private details. The plugin itself does not upload files to ChatGPT or GitHub automatically.

**Reset, purge, start, stop, restart** remain local administrator/operator actions via .bat/.cmd, and are **not** available as AI-exposed destructive MCP tools. Local Export/Import .bat commands remain available as alternatives.

The Skill provides a checkpoint policy, but cannot guarantee automatic tool invocation on every turn or access messages outside the host's provided context. It cannot automatically store data when its MCP runtime is disconnected.

## Optional skill composition

- **ThinkingCNX:** keeps goal, action, verification and honest completion; OngoingUnderstanding stores current understanding and provenance.
- **ThinkingAR:** adjusts reasoning depth; OngoingUnderstanding captures meaningful uncertainty and results.
- **ThinkingEVO:** runs improvement rounds; OngoingUnderstanding remembers winning candidate and important cross-round findings when helpful.

The memory is independently usable; do not require any of these skills to be loaded.

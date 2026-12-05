import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import fs from "node:fs";
const root = path.resolve(import.meta.dirname, "..");
const entry = path.join(root, "plugin-mcp.mjs");
const expected = ["revision_read","revisions_compare","revisions_list","revisions_search","understanding_export","understanding_import","understanding_read","understanding_save","understanding_topic_assign","understanding_topic_create","understanding_topics_list","understandings_list"].sort();
if (!fs.existsSync(entry)) {
  console.error("MCP_PROBE_FAIL: plugin-mcp.mjs missing");
  process.exitCode = 2;
} else {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    cwd: root,
    env: { ...process.env },
    stderr: "pipe",
  });
  const client = new Client({ name: "OngoingUnderstanding-StatusProbe", version: "1.0.0" }, { capabilities: {} });
  try {
    await client.connect(transport, { timeout: 10000 });
    const tools = (await client.listTools({}, { timeout: 10000 })).tools.map(x => x.name).sort();
    if (JSON.stringify(tools) !== JSON.stringify(expected))
      throw new Error("Expected 12 scoped tools; observed: " + tools.join(", "));
    const result = await client.callTool({ name: "understandings_list", arguments: {} }, undefined, { timeout: 10000 });
    if (result.isError) throw new Error("understandings_list returned a tool error");
    const parsed = JSON.parse(result.content.find(c => c.type === "text")?.text ?? "{}");
    if (!Array.isArray(parsed.projects)) throw new Error("Unexpected list response");
    process.stdout.write("MCP_PROBE_PASS tools=" + tools.length + " records=" + parsed.projects.length + "\n");
    process.stdout.write("MCP_TOOL_NAMES=" + tools.join(",") + "\n");
  } catch (error) {
    console.error("MCP_PROBE_FAIL: " + error.message);
    process.exitCode = 3;
  } finally {
    await client.close().catch(() => {});
  }
}
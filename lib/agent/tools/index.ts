// Assembles the two in-process MCP servers. Tool names become
// mcp__ryvlo__<tool> (write/action) and mcp__ryvlo-data__<tool> (read), matched
// by allowedTools wildcards in runner.ts. No external MCP processes (design 05 §2).

import { createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { writeTools } from "@/lib/agent/tools/write";
import { readTools } from "@/lib/agent/tools/read";

/** Write/action tools — every one routes through the gateway. */
export const ryvloActions = createSdkMcpServer({
  name: "ryvlo",
  version: "1.0.0",
  tools: writeTools,
});

/** Read tools — typed views over SQLite, untrusted text wrapped. */
export const ryvloData = createSdkMcpServer({
  name: "ryvlo-data",
  version: "1.0.0",
  tools: readTools,
});

export { writeTools, readTools };

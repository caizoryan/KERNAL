// The MCP endpoint in the Worker: /mcp, stateless, over the Fetch API. Each request gets a fresh
// MCP server over the agent tools (worker/agent-tools.js), acting as `account`.

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer } from "../agent/mcp-server.js";
import { createAgentTools } from "./agent-tools.js";

export async function handleMcp(request, env, account) {
	const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
	const server = createMcpServer(createAgentTools(env, account), { headless: false });
	await server.connect(transport);
	return transport.handleRequest(request);
}

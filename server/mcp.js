// The MCP endpoint on the Node server: the agent tools over MCP's Streamable HTTP transport at /mcp
// on the app's own port. Stateless: each request gets a fresh MCP server over the same tools.

import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServer } from "../agent/mcp-server.js";

// Returns an http handler for /mcp requests.
export function createMcpHandler(tools, { port }) {
	return async function handle(request, response) {
		const transport = new StreamableHTTPServerTransport({
			sessionIdGenerator: undefined,
			enableJsonResponse: true,
			enableDnsRebindingProtection: true,
			allowedHosts: [`localhost:${typeof port === "function" ? port() : port}`, `127.0.0.1:${typeof port === "function" ? port() : port}`],
		});
		const server = createMcpServer(tools);
		response.on("close", () => {
			transport.close();
			server.close();
		});
		await server.connect(transport);
		await transport.handleRequest(request, response);
	};
}

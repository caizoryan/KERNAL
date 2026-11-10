// Tiny client for local-publisher's stateless MCP endpoint.
export async function call(name, args) {
  const res = await fetch("http://localhost:4173/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const text = await res.text();
  const line = text.split("\n").find((l) => l.startsWith("data:"));
  const msg = JSON.parse(line ? line.slice(5) : text);
  if (msg.error) throw new Error(JSON.stringify(msg.error));
  if (msg.result?.isError) throw new Error(msg.result.content.map((c) => c.text).join("\n"));
  return msg.result;
}

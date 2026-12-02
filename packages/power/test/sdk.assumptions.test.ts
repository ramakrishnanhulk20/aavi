// Does not cover: Aavi's own tools, the stdio transport, or any network call.
// It only checks what the MCP SDK 1.32.2 does with a strict input schema.
//
// Findings (task 1.2):
// - Agent Plugins 1.0.0 manifest keys: keywords (array of strings), author
//   (object: name, email, url), license (string), homepage (string),
//   repository (string). The schema also allows $schema, name, version,
//   description and extensions, and forbids any other key.
// - The SDK does not strip extra keys. It refuses them with a tool result
//   (isError true, code -32602, text names the key but not its value), so
//   task 5.1 can rely on z.strictObject. A too-long string is refused the
//   same way, and the text names the field and limit, not the value.
// - esbuild bundles McpServer and StdioServerTransport into one ESM file
//   that starts under node with no external entry (checked by hand, 811 KB).
import { describe, expect, it } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";

const SECRET = "SECRET-INPUT-VALUE-12345";

async function connect() {
  const server = new McpServer({ name: "assumptions", version: "0.0.0" });
  server.registerTool(
    "probe",
    {
      description: "probe",
      inputSchema: z.strictObject({ address: z.string().min(1).max(10) }),
      outputSchema: { state: z.string(), count: z.number() },
    },
    async () => ({
      content: [{ type: "text" as const, text: "ok" }],
      structuredContent: { state: "ok", count: 1 },
    }),
  );
  const client = new Client({ name: "c", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

async function outcome(client: Client, args: Record<string, unknown>) {
  try {
    const res = await client.callTool({ name: "probe", arguments: args });
    return { thrown: false as const, res };
  } catch (e) {
    return { thrown: true as const, message: String((e as Error).message) };
  }
}

function refusalText(o: Awaited<ReturnType<typeof outcome>>): string {
  if (o.thrown) return o.message;
  const content = (o.res as { content?: { text?: string }[] }).content ?? [];
  return content.map((c) => c.text ?? "").join("\n");
}

describe("SDK assumptions", () => {
  it("refuses a call with an extra key", async () => {
    const client = await connect();
    const o = await outcome(client, { address: "ok", extra: 1 });
    const refused = o.thrown || (o.res as { isError?: boolean }).isError === true;
    expect(refused).toBe(true);
  });

  it("refuses a too-long string and the text holds no input value", async () => {
    const client = await connect();
    const o = await outcome(client, { address: SECRET });
    const refused = o.thrown || (o.res as { isError?: boolean }).isError === true;
    expect(refused).toBe(true);
    expect(refusalText(o)).not.toContain(SECRET);
  });

  it("returns structuredContent that matches the output schema", async () => {
    const client = await connect();
    const res = await client.callTool({ name: "probe", arguments: { address: "ok" } });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({ state: "ok", count: 1 });
  });
});

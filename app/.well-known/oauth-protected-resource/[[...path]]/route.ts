import { baseUrl, mcpUrl, SCOPE, WRITE_SCOPE } from "@/lib/oauth";

// RFC 9728 protected resource metadata for the Claude connector at /api/mcp.
export function GET(req: Request) {
  return Response.json({ resource: mcpUrl(req), authorization_servers: [baseUrl(req)], scopes_supported: [SCOPE, WRITE_SCOPE], bearer_methods_supported: ["header"], resource_name: "DBS Marketing Hub" }, { headers: { "Cache-Control": "public, max-age=3600" } });
}

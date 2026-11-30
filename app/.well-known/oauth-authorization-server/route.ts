import { baseUrl, SCOPE, WRITE_SCOPE } from "@/lib/oauth";

// RFC 8414 authorization server metadata.
export function GET(req: Request) {
  const b = baseUrl(req);
  return Response.json({
    issuer: b,
    authorization_endpoint: `${b}/oauth/authorize`,
    token_endpoint: `${b}/api/oauth/token`,
    registration_endpoint: `${b}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    scopes_supported: [SCOPE, WRITE_SCOPE],
  }, { headers: { "Cache-Control": "public, max-age=3600" } });
}

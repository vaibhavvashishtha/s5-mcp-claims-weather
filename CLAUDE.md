# kavach-weather MCP server (Session 5 extra)

A two-tool MCP server over stdio that lets Claude Code check the weather on an insurance claim's date and place.
Public API: Open-Meteo (geocoding + historical archive). No API key, no secrets, read-only.

## Rules for changes
- Node 22, TypeScript, run with tsx. SDK: @modelcontextprotocol/sdk (McpServer + registerTool), schemas with zod.
- Every tool input is a zod schema with limits. Every upstream response is parsed with a zod schema.
- stdout belongs to the MCP protocol. Log with console.error only.
- Upstream calls go through getJson() in src/openmeteo.ts (timeout, one retry, safe error messages).
- Tools stay read-only (annotations readOnlyHint: true). No file system, shell or write access.
- Return failures as `isError` tool results the model can read; never crash the server.
- Done means: `npm run typecheck` and `npm run smoke` both pass.

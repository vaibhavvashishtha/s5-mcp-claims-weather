# kavach-weather: an MCP server in 80 lines

Session 5 extra. Kavach's claims handlers keep asking "was there really a storm there that day?".
This server gives Claude Code two tools to answer from data:

| Tool | What it does | Upstream |
|---|---|---|
| `find_place` | Place name → coordinates (defaults to India) | Open-Meteo Geocoding API |
| `get_weather_on_date` | Rain, wind, gusts, max temperature and conditions at a point on one past date | Open-Meteo Historical Weather API |

No API key. Open-Meteo is free for non-commercial use, which covers a classroom.

## Run it

```bash
npm ci
npm run smoke          # starts the server over stdio, lists tools, makes 3 real tool calls
claude mcp add kavach-weather -- npx tsx "$PWD/src/server.ts"
claude                 # then /mcp, then ask a claim question
```

No internet at the venue? `npm run mock` in a second terminal, then `npm run smoke:offline`
(answers are labelled OFFLINE SAMPLE).

## Files

- `src/server.ts`: the MCP server, two tools, input schemas.
- `src/openmeteo.ts`: the API client: timeout, one retry, response schemas, safe errors.
- `scripts/smoke.ts`: a real MCP client that spawns the server like Claude Code does.
- `scripts/mock-open-meteo.ts`: offline fallback with sample values.

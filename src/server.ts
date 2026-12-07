// kavach-weather: a two-tool MCP server for the Session 5 demo.
// A claims handler asks Claude "was there really a storm in Velachery on 4 Dec 2023?"
// and Claude answers from data, not from memory.
//
// Transport is stdio: Claude Code starts this process and talks JSON-RPC over
// stdin/stdout. So stdout is reserved for the protocol. Log with console.error only.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { findPlace, weatherOnDate, UpstreamError } from "./openmeteo.js";

const server = new McpServer({ name: "kavach-weather", version: "1.0.0" });

// Shared result helpers: errors go back to the model as tool errors it can read
// and recover from, instead of crashing the server.
const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] });
const fail = (message: string) => ({ content: [{ type: "text" as const, text: message }], isError: true });
async function guarded(work: () => Promise<unknown>) {
  try {
    return ok(await work());
  } catch (err) {
    if (err instanceof UpstreamError) return fail(err.message);
    console.error("[kavach-weather] unexpected error:", err); // stderr, never stdout
    return fail("Internal error in kavach-weather. See the server log.");
  }
}

// ---- Input rules live in schemas, so bad input never reaches the API -------
const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), "Not a real calendar date")
  .refine((s) => s >= "1940-01-01", "The archive starts on 1940-01-01")
  .refine((s) => s <= new Date().toISOString().slice(0, 10), "Date is in the future. Claims are about the past");

server.registerTool(
  "find_place",
  {
    title: "Find a place",
    description:
      "Look up a town, city or locality and get its coordinates. Use this before get_weather_on_date. " +
      "Returns up to `count` matches; if several match, pick the one whose state fits the claim or ask the user.",
    inputSchema: {
      name: z.string().trim().min(2).max(80).describe("Place name, e.g. 'Velachery' or 'Pune'"),
      countryCode: z
        .string()
        .regex(/^[A-Za-z]{2}$/, "Two-letter ISO country code")
        .transform((s) => s.toUpperCase())
        .default("IN")
        .describe("ISO 3166-1 alpha-2 country code. Defaults to IN (India)"),
      count: z.number().int().min(1).max(5).default(3).describe("How many matches to return (1 to 5)"),
    },
    annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
  },
  ({ name, countryCode, count }) =>
    guarded(async () => {
      const matches = await findPlace(name, countryCode, count);
      return matches.length ? { matches } : { matches, hint: `No place called "${name}" in ${countryCode}. Try a nearby city.` };
    }),
);

server.registerTool(
  "get_weather_on_date",
  {
    title: "Weather on a date",
    description:
      "Daily observed weather (rain, wind, gusts, max temperature, conditions) at a coordinate on one past date. " +
      "Use it to check a weather-related insurance claim against what actually happened.",
    inputSchema: {
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      date: IsoDate.describe("The claim's incident date, YYYY-MM-DD"),
      timezone: z
        .string()
        .regex(/^[A-Za-z_]+(\/[A-Za-z_+-]+)*$/, "IANA time zone like Asia/Kolkata")
        .default("Asia/Kolkata")
        .describe("IANA time zone that defines the day. Defaults to Asia/Kolkata"),
    },
    annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
  },
  ({ latitude, longitude, date, timezone }) => guarded(() => weatherOnDate(latitude, longitude, date, timezone)),
);

// ---- Exercise solution: a pure tool, no network --------------------------
// IMD (India Meteorological Department) 24-hour rainfall categories, in mm.
const IMD_BANDS: Array<[number, string]> = [
  [204.5, "Extremely heavy rain"],
  [115.6, "Very heavy rain"],
  [64.5, "Heavy rain"],
  [15.6, "Moderate rain"],
  [2.5, "Light rain"],
  [0.1, "Very light rain"],
];

server.registerTool(
  "rainfall_category",
  {
    title: "Rainfall category (IMD)",
    description:
      "Classify a 24-hour rainfall total in mm using IMD categories. Use it on precipitation_mm from " +
      "get_weather_on_date before saying whether a flood claim is plausible. Heavy rain starts at 64.5 mm.",
    inputSchema: {
      rainfall_mm: z.number().min(0).max(2000).describe("24-hour rainfall in millimetres"),
    },
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
  async ({ rainfall_mm }) => {
    const band = IMD_BANDS.find(([min]) => rainfall_mm >= min);
    return ok({
      rainfall_mm,
      category: band ? band[1] : "No rain",
      heavy_or_worse: rainfall_mm >= 64.5,
      scale: "IMD 24-hour rainfall categories",
    });
  },
);

await server.connect(new StdioServerTransport());
console.error("[kavach-weather] ready on stdio (3 tools: find_place, get_weather_on_date, rainfall_category)");

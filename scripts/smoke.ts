// Smoke test: start the server exactly as Claude Code would (stdio), list its
// tools and make real tool calls. Run: npm run smoke
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--import", "tsx", "src/server.ts"],
  env: { ...process.env } as Record<string, string>,
  stderr: "inherit",
});
const client = new Client({ name: "smoke", version: "1.0.0" });
await client.connect(transport);

const text = (r: any) => r.content?.map((c: any) => c.text).join("\n");
const { tools } = await client.listTools();
console.log("TOOLS:", tools.map((t) => t.name).join(", "));

const place = await client.callTool({ name: "find_place", arguments: { name: "Chennai", count: 1 } });
console.log("\nfind_place Chennai →", text(place));
if (place.isError) {
  console.error("\n✗ find_place failed. Check your network, or use the offline fallback (see troubleshooting).");
  process.exit(1);
}
const m = JSON.parse(text(place)).matches?.[0];
if (!m) {
  console.error("\n✗ find_place returned no match, so the weather call cannot run.");
  process.exit(1);
}

{
  const wx = await client.callTool({
    name: "get_weather_on_date",
    arguments: { latitude: m.latitude, longitude: m.longitude, date: "2023-12-04" },
  });
  console.log("\nget_weather_on_date 2023-12-04 →", text(wx), wx.isError ? "(isError)" : "");
}

const cat = await client.callTool({ name: "rainfall_category", arguments: { rainfall_mm: 72 } });
console.log("\nrainfall_category 72 mm →", text(cat));

const bad = await client.callTool({
  name: "get_weather_on_date",
  arguments: { latitude: 13, longitude: 80, date: "2099-01-01" },
});
console.log("\nfuture date (should be rejected) →", text(bad), bad.isError ? "(isError ✓)" : "(✗ not an error)");

await client.close();

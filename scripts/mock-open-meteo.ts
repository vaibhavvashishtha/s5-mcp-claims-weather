// Offline fallback for a venue with no internet: a fake Open-Meteo on localhost.
// The values are SAMPLE numbers shaped like the real API, not observations, and
// the server labels them "OFFLINE SAMPLE". Run: npm run mock (port 8787).
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 8787);
createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (url.pathname === "/v1/search") {
    const name = (url.searchParams.get("name") ?? "").toLowerCase();
    if (!"chennai".startsWith(name.slice(0, 3))) return send(200, { generationtime_ms: 0.1 });
    return send(200, {
      results: [{ id: 1, name: "Chennai", latitude: 13.09, longitude: 80.28, country: "India",
        country_code: "IN", admin1: "Tamil Nadu", admin2: "Chennai district", timezone: "Asia/Kolkata" }],
    });
  }
  if (url.pathname === "/v1/archive") {
    const date = url.searchParams.get("start_date") ?? "";
    return send(200, {
      latitude: 13.0, longitude: 80.25, timezone: url.searchParams.get("timezone") ?? "GMT",
      daily: { time: [date], precipitation_sum: [210.4], rain_sum: [210.4], wind_speed_10m_max: [48.6],
        wind_gusts_10m_max: [88.2], temperature_2m_max: [25.1], weather_code: [65] },
    });
  }
  send(400, { error: true, reason: `Unknown path ${url.pathname}` });
}).listen(PORT, () => console.error(`[mock-open-meteo] OFFLINE SAMPLE data on http://localhost:${PORT}`));

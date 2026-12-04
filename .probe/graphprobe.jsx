// Headless probe: does the drawn glucose path end on the newest reading?
import "./prelude.js";

const { default: React } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { default: ActivityGraph } = await import("@/components/ActivityGraph.jsx");
const { AuthProvider } = await import("@/lib/AuthContext.jsx");

const STEP = 5 * 60 * 1000;
const now = Date.now();
function feed(count, newestOffsetMin) {
  const rows = [];
  for (let i = count - 1; i >= 0; i--) {
    const t = now - newestOffsetMin * 60000 - i * STEP;
    rows.push({ id: `r${t}`, value: 120 + (i % 20), recorded_at: new Date(t).toISOString(), source: "dexcom_share" });
  }
  return rows;
}

const client = new QueryClient();
const render = (readings) => {
  const html = renderToStaticMarkup(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(
        AuthProvider,
        null,
        React.createElement(ActivityGraph, {
          doses: [],
          carbEntries: [],
          glucoseReadings: readings,
          projection: null,
          snapshotNow: now,
          historyReady: true,
        })
      )
    )
  );
  const paths = [...html.matchAll(/<path d="(M [^"]+)"/g)].map((m) => m[1]);
  const solid = paths.find((d) => d.includes("L"));
  const pts = solid ? solid.split(/[ML]\s*/).filter(Boolean).map((p) => p.trim().split(/\s+/).map(Number)) : [];
  const last = pts.length ? pts[pts.length - 1] : null;
  const newest = readings[readings.length - 1];
  return {
    paths: paths.length,
    drawnPoints: pts.length,
    lastX: last ? Math.round(last[0]) : null,
    lastPointTime: last ? new Date(last[0]).toISOString() : null,
    newestReadingTime: newest.recorded_at,
    newestIsDrawn: last ? Math.abs(last[0] - Date.parse(newest.recorded_at)) <= STEP : false,
  };
};

console.log("BEFORE:", JSON.stringify(render(feed(288, 1))));
console.log("AFTER :", JSON.stringify(render(feed(288, 0))));
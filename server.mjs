import http from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number.parseInt(process.env.PORT || "4173", 10);
const MRI_SOURCE = "https://geoaimq.ln.edu.hk/data/mri.geojson";
const CACHE_TTL_MS = 5 * 60 * 1000;

const staticFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
]);

const vendorAssets = new Map([
  [
    "/vendor/leaflet.css",
    ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "text/css; charset=utf-8"],
  ],
  [
    "/vendor/leaflet.js",
    ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", "text/javascript; charset=utf-8"],
  ],
]);

const vendorCache = new Map();

let cache = {
  body: null,
  etag: null,
  lastModified: null,
  fetchedAt: 0,
};

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

async function getMriData() {
  const now = Date.now();
  if (cache.body && now - cache.fetchedAt < CACHE_TTL_MS) {
    return { ...cache, cacheStatus: "HIT" };
  }

  const headers = { Accept: "application/geo+json, application/json" };
  if (cache.etag) headers["If-None-Match"] = cache.etag;
  if (cache.lastModified) headers["If-Modified-Since"] = cache.lastModified;

  try {
    const upstream = await fetch(MRI_SOURCE, {
      headers,
      signal: AbortSignal.timeout(20_000),
    });

    if (upstream.status === 304 && cache.body) {
      cache.fetchedAt = now;
      return { ...cache, cacheStatus: "REVALIDATED" };
    }

    if (!upstream.ok) {
      throw new Error(`Upstream returned ${upstream.status}`);
    }

    const body = Buffer.from(await upstream.arrayBuffer());
    JSON.parse(body.toString("utf8"));

    cache = {
      body,
      etag: upstream.headers.get("etag"),
      lastModified: upstream.headers.get("last-modified"),
      fetchedAt: now,
    };

    return { ...cache, cacheStatus: "MISS" };
  } catch (error) {
    if (cache.body) {
      return { ...cache, cacheStatus: "STALE", warning: error.message };
    }
    throw error;
  }
}

async function handleApi(request, response, pathname) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Accept, Content-Type");

  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }

  if (pathname === "/api/health") {
    sendJson(response, 200, {
      ok: true,
      source: MRI_SOURCE,
      cached: Boolean(cache.body),
      cacheAgeSeconds: cache.body
        ? Math.max(0, Math.round((Date.now() - cache.fetchedAt) / 1000))
        : null,
    });
    return;
  }

  if (pathname !== "/api/mri" || !["GET", "HEAD"].includes(request.method)) {
    sendJson(response, 404, { error: "Not found" });
    return;
  }

  try {
    const result = await getMriData();
    response.writeHead(200, {
      "Content-Type": "application/geo+json; charset=utf-8",
      "Content-Length": result.body.length,
      "Cache-Control": "public, max-age=300",
      "X-Cache": result.cacheStatus,
      "X-Upstream-Source": MRI_SOURCE,
      ...(result.etag ? { ETag: result.etag } : {}),
      ...(result.lastModified
        ? { "X-Upstream-Last-Modified": result.lastModified }
        : {}),
      ...(result.warning ? { Warning: `110 - ${result.warning}` } : {}),
      "Access-Control-Allow-Origin": "*",
    });
    response.end(request.method === "HEAD" ? undefined : result.body);
  } catch (error) {
    sendJson(response, 502, {
      error: "Unable to retrieve MRI data",
      detail: error.message,
    });
  }
}

async function handleVendor(request, response, pathname) {
  const asset = vendorAssets.get(pathname);
  if (!asset || request.method !== "GET") {
    sendJson(response, 404, { error: "Not found" });
    return;
  }

  try {
    let body = vendorCache.get(pathname);
    if (!body) {
      const [source] = asset;
      const upstream = await fetch(source, { signal: AbortSignal.timeout(20_000) });
      if (!upstream.ok) throw new Error(`Vendor returned ${upstream.status}`);
      body = Buffer.from(await upstream.arrayBuffer());
      vendorCache.set(pathname, body);
    }

    response.writeHead(200, {
      "Content-Type": asset[1],
      "Content-Length": body.length,
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(body);
  } catch (error) {
    sendJson(response, 502, {
      error: "Unable to retrieve the map library",
      detail: error.message,
    });
  }
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || HOST}`);

  if (url.pathname.startsWith("/api/")) {
    await handleApi(request, response, url.pathname);
    return;
  }

  if (url.pathname.startsWith("/vendor/")) {
    await handleVendor(request, response, url.pathname);
    return;
  }

  const entry = staticFiles.get(url.pathname);
  if (!entry || request.method !== "GET") {
    sendJson(response, 404, { error: "Not found" });
    return;
  }

  try {
    const [filename, contentType] = entry;
    const body = await readFile(join(ROOT, filename));
    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": body.length,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(body);
  } catch (error) {
    sendJson(response, 500, { error: "Unable to load the viewer" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`MRI map viewer: http://${HOST}:${PORT}`);
  console.log(`MRI GeoJSON API: http://${HOST}:${PORT}/api/mri`);
});

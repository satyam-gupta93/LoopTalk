import http from "http";
import httpProxy from "http-proxy";

// The two backend server instances
const servers = [
  { id: "instance-1", target: "http://localhost:8000", name: "Instance-1 (Port 8000)" },
  { id: "instance-2", target: "http://localhost:8001", name: "Instance-2 (Port 8001)" }
];

let generalHttpCounter = 0;

// Create HTTP and WebSocket proxy
const proxy = httpProxy.createProxyServer({
  ws: true,
  changeOrigin: true,
  xfwd: true
});

proxy.on("error", (err, req, res) => {
  if (err.code !== "ECONNRESET") {
    console.warn(`[LoadBalancer Proxy Warn] ${err.message}`);
  }
  if (res && res.writeHead && !res.headersSent) {
    try {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Bad Gateway: Backend instance unavailable" }));
    } catch (e) {}
  }
});

// Helper: Consistent String Hash
const hashString = (str) => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
};

// Helper: Extract room identifier from URL query, path, or referer
const extractRoom = (req) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    
    // 1. Direct query param: ?room=xxx
    const queryRoom = url.searchParams.get("room");
    if (queryRoom && queryRoom !== "undefined") return queryRoom;

    // 2. Check referer: http://localhost:5173/room123
    if (req.headers.referer) {
      const refUrl = new URL(req.headers.referer);
      const parts = refUrl.pathname.replace(/^\//, "").split("/");
      const firstSegment = parts[0];
      if (firstSegment && firstSegment !== "home" && firstSegment !== "auth") {
        return firstSegment;
      }
    }
  } catch (e) {}
  return null;
};

// Router function: Room Affinity or Round-Robin fallback
const resolveTargetServer = (req) => {
  const room = extractRoom(req);
  if (room) {
    const index = hashString(room) % servers.length;
    return { server: servers[index], room };
  }

  // Fallback for general HTTP requests (auth, health)
  const selected = servers[generalHttpCounter % servers.length];
  generalHttpCounter++;
  return { server: selected, room: null };
};

// HTTP Request Balancing
const server = http.createServer((req, res) => {
  const { server: targetServer, room } = resolveTargetServer(req);
  const endpoint = req.url.split("?")[0];

  if (room) {
    console.log(`[LoadBalancer] HTTP ${req.method} ${endpoint} (Room: "${room}") -> ${targetServer.name}`);
  } else {
    console.log(`[LoadBalancer] HTTP ${req.method} ${endpoint} -> ${targetServer.name}`);
  }

  proxy.web(req, res, { target: targetServer.target });
});

// WebSocket Connection Balancing with Room Affinity
server.on("upgrade", (req, socket, head) => {
  socket.on("error", (err) => {
    if (err.code !== "ECONNRESET") {
      console.warn(`[LoadBalancer WebSocket Warn] ${err.message}`);
    }
  });

  const { server: targetServer, room } = resolveTargetServer(req);

  console.log(`\n========================================================`);
  if (room) {
    console.log(`[LoadBalancer] ⚡ WebSocket Upgrade for Room: "${room}"`);
    console.log(`👉 Bound by Room Affinity to: ${targetServer.name}`);
  } else {
    console.log(`[LoadBalancer] ⚡ WebSocket Upgrade -> ${targetServer.name}`);
  }
  console.log(`========================================================\n`);

  proxy.ws(req, socket, head, { target: targetServer.target });
});

const LB_PORT = process.env.LB_PORT || 5000;
server.listen(LB_PORT, () => {
  console.log(`================================================================`);
  console.log(`🚀 LoopTalk Load Balancer with ROOM AFFINITY is ACTIVE on http://localhost:${LB_PORT}`);
  console.log(`🔄 Consistent Room Hashing:`);
  console.log(`   👉 All participants of the same room are routed to the SAME SFU instance!`);
  console.log(`   👉 Different rooms are balanced evenly between Instance-1 and Instance-2!`);
  console.log(`================================================================`);
});

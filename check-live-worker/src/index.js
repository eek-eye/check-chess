// Check live relay: lets friends watch a player's board in real time.
// One Durable Object per room. The host sends the board; everyone watching gets it instantly.
// Rooms clean themselves up 12 hours after the last activity.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const ROOM_TTL = 12 * 60 * 60 * 1000;
const MAX_WATCHERS = 200;
const MAX_MESSAGE = 100000; // characters

function randomId(len) {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789"; // no look-alike letters
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
}
function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });

    // Host starts sharing: make a room and give back its id and a secret host key.
    if (url.pathname === "/room" && request.method === "POST") {
      const id = randomId(8);
      const key = randomKey();
      const room = env.ROOMS.get(env.ROOMS.idFromName(id));
      await room.fetch("https://room/init", { method: "POST", body: JSON.stringify({ key }) });
      return new Response(JSON.stringify({ id, key }), { headers: { ...CORS, "Content-Type": "application/json" } });
    }

    // Host or watcher connects to a room.
    const m = url.pathname.match(/^\/room\/([a-z0-9]{6,16})\/ws$/);
    if (m) {
      const room = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
      return room.fetch(request);
    }

    if (url.pathname === "/") return new Response("Check live relay is running.", { headers: CORS });
    return new Response("Not found", { status: 404, headers: CORS });
  },
};

export class LiveRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/init") {
      const { key } = await request.json();
      await this.ctx.storage.put("key", key);
      await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL);
      return new Response("ok");
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426, headers: CORS });
    }
    const key = await this.ctx.storage.get("key");
    if (!key) return new Response("This live game doesn't exist or has expired.", { status: 404, headers: CORS });

    const role = url.searchParams.get("role") === "host" ? "host" : "watch";
    if (role === "host" && url.searchParams.get("key") !== key) {
      return new Response("Wrong host key", { status: 403, headers: CORS });
    }
    if (role === "watch" && this.ctx.getWebSockets("watch").length >= MAX_WATCHERS) {
      return new Response("This live game is full.", { status: 429, headers: CORS });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [role]);

    if (role === "watch") {
      const state = await this.ctx.storage.get("state");
      const ended = await this.ctx.storage.get("ended");
      server.send(JSON.stringify(state ? { t: "s", d: state } : { t: "wait" }));
      if (ended) server.send(JSON.stringify({ t: "end" }));
    }
    this.broadcastCount();
    return new Response(null, { status: 101, webSocket: client });
  }

  broadcastCount(leaving) {
    const live = (tag) => this.ctx.getWebSockets(tag).filter((w) => w !== leaving);
    const msg = JSON.stringify({ t: "n", n: live("watch").length, h: live("host").length > 0 });
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === leaving) continue;
      try { ws.send(msg); } catch (e) {}
    }
  }

  async webSocketMessage(ws, message) {
    if (!this.ctx.getTags(ws).includes("host")) return; // watchers can only watch
    if (typeof message !== "string" || message.length > MAX_MESSAGE) return;
    let o;
    try { o = JSON.parse(message); } catch (e) { return; }

    if (o.t === "s" && o.d && typeof o.d === "object") {
      await this.ctx.storage.put("state", o.d);
      await this.ctx.storage.delete("ended");
      const out = JSON.stringify({ t: "s", d: o.d });
      for (const w of this.ctx.getWebSockets("watch")) { try { w.send(out); } catch (e) {} }
    } else if (o.t === "stop") {
      await this.ctx.storage.put("ended", 1);
      for (const w of this.ctx.getWebSockets("watch")) { try { w.send(JSON.stringify({ t: "end" })); } catch (e) {} }
    }
    await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL);
  }

  async webSocketClose(ws, code, reason) {
    try { ws.close(code, reason); } catch (e) {}
    this.broadcastCount(ws);
  }

  async webSocketError(ws) {
    this.broadcastCount(ws);
  }

  async alarm() {
    for (const ws of this.ctx.getWebSockets()) { try { ws.close(1000, "Room expired"); } catch (e) {} }
    await this.ctx.storage.deleteAll();
  }
}

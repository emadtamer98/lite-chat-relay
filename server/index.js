import { WebSocketServer } from "ws";

const PORT = process.env.PORT || 8080;
const wss = new WebSocketServer({ port: PORT });

const clients = new Map();

function broadcastToRoom(spaceId, roomId, payload, excludeId = null) {
  const raw = JSON.stringify(payload);
  for (const [id, client] of clients.entries()) {
    if (id === excludeId) continue;
    if (
      client.ws.readyState === 1 &&
      client.spaceId === spaceId &&
      client.roomId === roomId
    ) {
      client.ws.send(raw);
    }
  }
}

function broadcastAll(payload, excludeId = null) {
  const raw = JSON.stringify(payload);
  for (const [id, client] of clients.entries()) {
    if (id === excludeId) continue;
    if (client.ws.readyState === 1) {
      client.ws.send(raw);
    }
  }
}

wss.on("connection", (ws) => {
  const clientId = "u_" + Math.random().toString(36).slice(2, 10);
  clients.set(clientId, {
    ws,
    name: "Guest",
    spaceId: "sp-1",
    roomId: "r-txt-1",
  });

  ws.send(JSON.stringify({ type: "WELCOME", clientId }));

  ws.on("message", (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }

    const current = clients.get(clientId);
    if (!current) return;

    if (msg.type === "JOIN_CONTEXT") {
      current.name = msg.name || current.name;
      current.spaceId = msg.spaceId || current.spaceId;
      current.roomId = msg.roomId || current.roomId;
      return;
    }

    if (msg.type === "CHAT_MESSAGE" && msg.message) {
      broadcastAll({ type: "CHAT_MESSAGE", message: msg.message }, clientId);
      return;
    }

    if (
      msg.type === "RTC_SIGNAL" ||
      msg.type === "VOICE_JOIN" ||
      msg.type === "VOICE_LEAVE"
    ) {
      broadcastToRoom(
        msg.spaceId || current.spaceId,
        msg.roomId || current.roomId,
        { ...msg, fromId: clientId },
        clientId
      );
    }
  });

  ws.on("close", () => {
    const prev = clients.get(clientId);
    if (prev) {
      broadcastAll({
        type: "VOICE_LEAVE",
        fromId: clientId,
        spaceId: prev.spaceId,
        roomId: prev.roomId,
      });
    }
    clients.delete(clientId);
  });
});

console.log(`Lite Chat relay server running on port ${PORT}`);

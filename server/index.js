import { WebSocketServer } from "ws";

const PORT = process.env.PORT || 8080;
const wss = new WebSocketServer({ port: PORT });

const clients = new Map();

function sendJson(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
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

function buildVoiceRoomsSnapshot() {
  const rooms = {};
  for (const [id, client] of clients.entries()) {
    if (!client.voice) continue;
    const key = `${client.voice.spaceId}:${client.voice.roomId}`;
    if (!rooms[key]) rooms[key] = [];
    rooms[key].push({
      peerId: id,
      name: client.voice.name || client.name || "Squad Member",
      avatar: client.voice.avatar || client.avatar || "preset:emerald",
      speaking: Boolean(client.voice.speaking),
    });
  }
  return rooms;
}

function broadcastVoiceRoster() {
  broadcastAll({
    type: "VOICE_ROSTER",
    rooms: buildVoiceRoomsSnapshot(),
  });
}

function getVoicePeersInRoom(spaceId, roomId, excludeId = null) {
  const peers = [];
  for (const [id, client] of clients.entries()) {
    if (id === excludeId) continue;
    if (
      client.voice &&
      client.voice.spaceId === spaceId &&
      client.voice.roomId === roomId
    ) {
      peers.push({
        peerId: id,
        name: client.voice.name || client.name || "Squad Member",
        avatar: client.voice.avatar || client.avatar || "preset:emerald",
      });
    }
  }
  return peers;
}

function leaveCurrentVoice(clientId, current) {
  if (!current.voice) return;
  const { spaceId, roomId } = current.voice;
  current.voice = null;

  for (const [id, client] of clients.entries()) {
    if (id === clientId) continue;
    if (client.ws.readyState === 1) {
      sendJson(client.ws, {
        type: "VOICE_PEER_LEFT",
        peerId: clientId,
        spaceId,
        roomId,
      });
    }
  }

  broadcastVoiceRoster();
}

wss.on("connection", (ws) => {
  const clientId = "u_" + Math.random().toString(36).slice(2, 10);
  clients.set(clientId, {
    ws,
    name: "Guest",
    avatar: "preset:emerald",
    spaceId: "sp-1",
    roomId: "r-txt-1",
    voice: null,
  });

  sendJson(ws, { type: "WELCOME", clientId });
  sendJson(ws, { type: "VOICE_ROSTER", rooms: buildVoiceRoomsSnapshot() });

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
      current.avatar = msg.avatar || current.avatar;
      current.spaceId = msg.spaceId || current.spaceId;
      current.roomId = msg.roomId || current.roomId;
      return;
    }

    if (msg.type === "CHAT_MESSAGE" && msg.message) {
      broadcastAll({ type: "CHAT_MESSAGE", message: msg.message }, clientId);
      return;
    }

    if (
      msg.type === "REACTION" &&
      typeof msg.messageId === "number" &&
      typeof msg.emoji === "string"
    ) {
      broadcastAll(
        {
          type: "REACTION",
          spaceId: msg.spaceId || current.spaceId,
          roomId: msg.roomId || current.roomId,
          messageId: msg.messageId,
          emoji: msg.emoji,
        },
        clientId
      );
      return;
    }

    if (msg.type === "VOICE_JOIN") {
      const spaceId = msg.spaceId || current.spaceId;
      const roomId = msg.roomId || current.roomId;
      const peerInfo = {
        peerId: clientId,
        name: msg.name || current.name || "Squad Member",
        avatar: msg.avatar || current.avatar || "preset:emerald",
      };

      const existingPeers = getVoicePeersInRoom(spaceId, roomId, clientId);
      sendJson(ws, {
        type: "VOICE_PEERS",
        spaceId,
        roomId,
        peers: existingPeers,
      });

      current.voice = {
        spaceId,
        roomId,
        name: peerInfo.name,
        avatar: peerInfo.avatar,
        speaking: false,
      };

      for (const [id, client] of clients.entries()) {
        if (id === clientId) continue;
        if (client.ws.readyState === 1) {
          sendJson(client.ws, {
            type: "VOICE_PEER_JOINED",
            spaceId,
            roomId,
            peer: peerInfo,
          });
        }
      }

      broadcastVoiceRoster();
      return;
    }

    if (msg.type === "VOICE_SPEAKING") {
      if (current.voice) {
        current.voice.speaking = Boolean(msg.speaking);
      }
      broadcastAll(
        {
          type: "VOICE_SPEAKING",
          peerId: clientId,
          spaceId: msg.spaceId || current.voice?.spaceId || current.spaceId,
          roomId: msg.roomId || current.voice?.roomId || current.roomId,
          speaking: Boolean(msg.speaking),
        },
        clientId
      );
      return;
    }

    if (msg.type === "VOICE_LEAVE") {
      leaveCurrentVoice(clientId, current);
      return;
    }

    if (msg.type === "VOICE_SIGNAL" && msg.to && msg.signal) {
      const target = clients.get(String(msg.to));
      if (target && target.ws.readyState === 1) {
        sendJson(target.ws, {
          type: "VOICE_SIGNAL",
          from: clientId,
          name: current.voice?.name || current.name,
          avatar: current.voice?.avatar || current.avatar,
          spaceId: msg.spaceId || current.voice?.spaceId || current.spaceId,
          roomId: msg.roomId || current.voice?.roomId || current.roomId,
          signal: msg.signal,
        });
      }
    }
  });

  ws.on("close", () => {
    const prev = clients.get(clientId);
    if (prev) {
      leaveCurrentVoice(clientId, prev);
    }
    clients.delete(clientId);
  });
});

console.log(`Lite Chat relay server running on port ${PORT}`);

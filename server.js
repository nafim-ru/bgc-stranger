const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { hasProfanity } = require('./profanity');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: '7d',
  etag: true,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

let waitingUser = null;

const strikes = new Map();
const tempBanned = new Map();
const recentLogs = new Map();

const TEMP_BAN_MS = 10 * 60 * 1000;
const STRIKE_LIMIT = 10;
const MSG_COOLDOWN_MS = 700;

const dailyUsage = new Map();

const getDhakaDateKey = () => new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);

const getTimerKeys = (socket) => {
  const keys = [];
  const cid = socket.handshake.auth && socket.handshake.auth.clientId;
  if (typeof cid === 'string' && cid.length >= 6 && cid.length <= 64) {
    keys.push('cid:' + cid);
  }
  const ip = getClientKey(socket);
  if (ip) keys.push('ip:' + ip);
  if (keys.length === 0) keys.push('sock:' + socket.id);
  return keys;
};

const syncSingleRecord = (key, now) => {
  const today = getDhakaDateKey();
  let rec = dailyUsage.get(key);
  if (!rec || rec.date !== today) {
    rec = { date: today, usedSec: 0, activeSockets: new Set(), lastTickAt: now };
    dailyUsage.set(key, rec);
    return rec;
  }
  if (rec.activeSockets.size > 0) {
    const elapsedSec = Math.max(0, Math.floor((now - rec.lastTickAt) / 1000));
    if (elapsedSec > 0) {
      rec.usedSec += elapsedSec;
      rec.lastTickAt = now;
    }
  } else {
    rec.lastTickAt = now;
  }
  return rec;
};

const syncSocketTimer = (socket, action = 'sync') => {
  const now = Date.now();
  const keys = socket.timerKeys || getTimerKeys(socket);
  let maxUsed = 0;
  for (const key of keys) {
    const rec = syncSingleRecord(key, now);
    if (action === 'join') rec.activeSockets.add(socket.id);
    if (action === 'leave') rec.activeSockets.delete(socket.id);
    if (rec.usedSec > maxUsed) maxUsed = rec.usedSec;
  }
  return { date: getDhakaDateKey(), usedSec: maxUsed };
};

const onlineByClientId = new Map(); // clientId -> Set<socketId>

const getPrimaryClientId = (socket) => {
  const cid = socket.handshake.auth && socket.handshake.auth.clientId;
  if (typeof cid === 'string' && cid.length >= 6 && cid.length <= 64) return cid;
  return socket.id;
};

const getClientStatus = (cid) => {
  const s = onlineByClientId.get(cid);
  if (!s || s.size === 0) return 'offline';
  for (const sid of s) {
    const sock = io.sockets.sockets.get(sid);
    if (sock && sock.connected && sock.partner) return 'in_chat';
  }
  return 'online';
};

const findOnlineSocketByClientId = (cid) => {
  const s = onlineByClientId.get(cid);
  if (!s) return null;
  for (const sid of s) {
    const sock = io.sockets.sockets.get(sid);
    if (sock && sock.connected) return sock;
  }
  return null;
};

const broadcastFriendStatus = (cid) => {
  if (!cid) return;
  io.emit('friend_status_changed', { clientId: cid, status: getClientStatus(cid) });
};

const getOnlineCount = () => io.engine.clientsCount || 0;

const getClientKey = (socket) => {
  const fwd = socket.handshake.headers['x-forwarded-for'];
  const ip = Array.isArray(fwd)
    ? fwd[0]
    : (typeof fwd === 'string' ? fwd.split(',')[0].trim() : socket.handshake.address);
  return ip || socket.id;
};

const cleanText = (t) => t
  .replace(/(https?:\/\/[^\s]+|www\.[^\s]+)/gi, '[link hidden]')
  .replace(/(\+?88)?[\s-]?01[3-9][\s-]?\d{2,4}[\s-]?\d{4,6}/g, '[phone hidden]');

const unpair = (socket, notifySelf = false) => {
  if (waitingUser && waitingUser.id === socket.id) waitingUser = null;
  if (socket.partner) {
    const p = socket.partner;
    p.partner = null;
    socket.partner = null;
    p.emit('partner_left');
    if (notifySelf) socket.emit('partner_left');
    broadcastFriendStatus(socket.clientId);
    broadcastFriendStatus(p.clientId);
    return true;
  }
  return false;
};

const isBanned = (socket) => {
  const k = getClientKey(socket);
  const until = tempBanned.get(k);
  if (!until) return false;
  if (Date.now() > until) {
    tempBanned.delete(k);
    return false;
  }
  const minsLeft = Math.ceil((until - Date.now()) / 60000);
  socket.emit('moderation_notice', {
    type: 'temp_ban',
    message: `⚠️ Chat paused. Try again in ~${minsLeft} min.`
  });
  return true;
};

const addStrike = (socket, reason) => {
  const k = getClientKey(socket);
  const n = (strikes.get(k) || 0) + 1;
  strikes.set(k, n);
  if (n >= STRIKE_LIMIT) {
    tempBanned.set(k, Date.now() + TEMP_BAN_MS);
    strikes.set(k, 0);
    socket.emit('moderation_notice', {
      type: 'temp_ban',
      message: '⛔ Repeated rule violations. Chat paused for 10 minutes.'
    });
    unpair(socket);
    return true;
  }
  socket.emit('moderation_notice', {
    type: 'strike',
    message: `⚠️ Warning (${n}/${STRIKE_LIMIT}): ${reason}`
  });
  return false;
};

io.on('connection', (socket) => {
  io.emit('online_count', getOnlineCount());
  socket.lastMsgAt = 0;
  recentLogs.set(socket.id, []);

  socket.timerKeys = getTimerKeys(socket);
  const initState = syncSocketTimer(socket, 'join');
  socket.emit('timer_sync', initState);

  const clientId = getPrimaryClientId(socket);
  socket.clientId = clientId;
  if (!onlineByClientId.has(clientId)) onlineByClientId.set(clientId, new Set());
  const wasOnline = onlineByClientId.get(clientId).size > 0;
  onlineByClientId.get(clientId).add(socket.id);
  if (!wasOnline) broadcastFriendStatus(clientId);

  socket.on('check_friends_status', (ids) => {
    if (!Array.isArray(ids)) return;
    const statusMap = {};
    for (const id of ids.slice(0, 100)) {
      if (typeof id === 'string' && id.length <= 64) {
        statusMap[id] = getClientStatus(id);
      }
    }
    socket.emit('friends_status', statusMap);
  });

  socket.on('friend_request', () => {
    const p = socket.partner;
    if (!p || !p.connected) return;
    if (p.clientId === socket.clientId) return;
    p.emit('friend_request_received', { fromClientId: socket.clientId });
    socket.emit('moderation_notice', { type: 'info', message: 'Friend request sent!' });
  });

  socket.on('friend_request_response', (payload) => {
    const p = socket.partner;
    if (!p || !p.connected || !payload) return;
    const accepted = Boolean(payload.accepted);
    if (accepted) {
      socket.emit('friend_request_accepted', { friendClientId: p.clientId });
      p.emit('friend_request_accepted', { friendClientId: socket.clientId });
    } else {
      p.emit('moderation_notice', { type: 'info', message: 'Friend request declined.' });
    }
  });

  socket.on('friend_chat_invite', (payload) => {
    if (isBanned(socket) || !payload || typeof payload.targetClientId !== 'string') return;
    const target = findOnlineSocketByClientId(payload.targetClientId);
    if (!target || target.id === socket.id) {
      socket.emit('friend_invite_error', { message: 'Your friend is offline right now.' });
      return;
    }
    if (target.partner) {
      socket.emit('friend_invite_error', { message: 'Your friend is currently busy in another chat.' });
      return;
    }
    target.emit('friend_chat_invite_received', { fromClientId: socket.clientId });
    socket.emit('friend_invite_sent', { targetClientId: target.clientId });
  });

  socket.on('friend_chat_invite_response', (payload) => {
    if (!payload || typeof payload.fromClientId !== 'string') return;
    const sender = findOnlineSocketByClientId(payload.fromClientId);
    if (!sender) {
      if (payload.accepted) {
        socket.emit('friend_invite_error', { message: 'Your friend went offline.' });
      }
      return;
    }
    if (!payload.accepted) {
      sender.emit('friend_invite_error', { message: 'Friend declined the chat invite.' });
      return;
    }
    unpair(socket);
    unpair(sender);
    socket.partner = sender;
    sender.partner = socket;
    socket.emit('matched', { partnerClientId: sender.clientId, isFriendChat: true });
    sender.emit('matched', { partnerClientId: socket.clientId, isFriendChat: true });
    broadcastFriendStatus(socket.clientId);
    broadcastFriendStatus(sender.clientId);
  });


  socket.on('find_partner', () => {
    if (isBanned(socket)) return;
    unpair(socket);
    if (waitingUser && waitingUser.id !== socket.id && waitingUser.connected) {
      const p = waitingUser;
      waitingUser = null;
      socket.partner = p;
      p.partner = socket;
      socket.emit('matched', { partnerClientId: p.clientId, isFriendChat: false });
      p.emit('matched', { partnerClientId: socket.clientId, isFriendChat: false });
      broadcastFriendStatus(socket.clientId);
      broadcastFriendStatus(p.clientId);
    } else {
      waitingUser = socket;
      socket.emit('waiting');
    }
  });

  socket.on('message', (payload) => {
    if (isBanned(socket) || !socket.partner) return;
    const rawMsg = typeof payload === 'string'
      ? payload
      : (payload && typeof payload.text === 'string' ? payload.text : '');
    const msgId = (payload && typeof payload.id === 'string' && payload.id.length <= 40)
      ? payload.id
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    if (!rawMsg) return;

    const now = Date.now();
    if (now - socket.lastMsgAt < MSG_COOLDOWN_MS) {
      socket.emit('moderation_notice', { type: 'rate_limit', message: 'Slow down a bit.' });
      return;
    }
    socket.lastMsgAt = now;

    const text = cleanText(rawMsg.trim().slice(0, 500));
    if (!text) return;

    let blocked = false;
    try {
      blocked = hasProfanity(text);
    } catch (err) {
      console.error('[PROFANITY_CHECK_ERR]', err.message);
      blocked = false;
    }

    if (blocked) {
      addStrike(socket, 'Abusive or blocked language is not allowed.');
      return;
    }

    const logs = recentLogs.get(socket.id) || [];
    logs.push({ t: now, text });
    recentLogs.set(socket.id, logs.slice(-8));

    let senderReplyTo = null;
    let partnerReplyTo = null;
    if (payload && payload.replyTo && typeof payload.replyTo === 'object') {
      const rId = typeof payload.replyTo.id === 'string' && payload.replyTo.id.length <= 40
        ? payload.replyTo.id
        : null;
      const rText = typeof payload.replyTo.text === 'string'
        ? cleanText(payload.replyTo.text.trim().slice(0, 120))
        : '';
      const rSender = payload.replyTo.sender === 'me' ? 'me' : 'stranger';
      if (rId && rText) {
        senderReplyTo = { id: rId, sender: rSender, text: rText };
        partnerReplyTo = { id: rId, sender: rSender === 'me' ? 'stranger' : 'me', text: rText };
      }
    }

    // Confirm delivered to sender (single tick) and send to partner
    socket.emit('message_sent', { id: msgId, text, replyTo: senderReplyTo });
    socket.partner.emit('message', { id: msgId, text, replyTo: partnerReplyTo });
  });

  socket.on('mark_seen', (payload) => {
    if (!socket.partner || !payload || !Array.isArray(payload.ids)) return;
    const ids = payload.ids
      .filter((id) => typeof id === 'string' && id.length <= 40)
      .slice(0, 50);
    if (ids.length === 0) return;
    socket.partner.emit('messages_seen', { ids });
  });

  const ALLOWED_REACTIONS = new Set(['👍', '❤️', '😂', '😮', '😢', '🙏']);
  socket.on('react', (payload) => {
    if (isBanned(socket) || !socket.partner || !payload || typeof payload.msgId !== 'string') return;
    const msgId = payload.msgId.trim();
    if (!msgId || msgId.length > 40) return;
    const rawEmoji = typeof payload.emoji === 'string' ? payload.emoji : '';
    const emoji = ALLOWED_REACTIONS.has(rawEmoji) ? rawEmoji : null;
    socket.emit('message_reaction', { msgId, emoji, from: 'me' });
    socket.partner.emit('message_reaction', { msgId, emoji, from: 'stranger' });
  });

  socket.on('report_partner', (reason) => {
    const p = socket.partner;
    if (!p) return;
    console.log('[REPORT]', { at: new Date().toISOString(), reason: String(reason || 'Abuse').slice(0, 80) });
    const wasBanned = addStrike(p, 'Reported by chat partner.');
    if (!wasBanned) {
      unpair(socket, true);
    }
    socket.emit('moderation_notice', {
      type: 'info',
      message: 'Partner reported. Tap Next to start a new chat.'
    });
  });

  socket.on('typing', () => socket.partner && socket.partner.emit('typing'));
  socket.on('stop_typing', () => socket.partner && socket.partner.emit('stop_typing'));
  socket.on('end_chat', () => unpair(socket));

  socket.on('disconnect', () => {
    if (socket.timerKeys) {
      syncSocketTimer(socket, 'leave');
    }
    if (socket.clientId && onlineByClientId.has(socket.clientId)) {
      const set = onlineByClientId.get(socket.clientId);
      set.delete(socket.id);
      if (set.size === 0) {
        onlineByClientId.delete(socket.clientId);
        broadcastFriendStatus(socket.clientId);
      }
    }
    recentLogs.delete(socket.id);
    unpair(socket);
    setImmediate(() => io.emit('online_count', getOnlineCount()));
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`BGC Stranger running on port ${PORT}`));

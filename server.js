const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let waitingUser = null;
let onlineCount = 0;

function cleanText(text) {
  return text
    .replace(/(https?:\/\/[^\s]+|www\.[^\s]+)/gi, '[link hidden]')
    .replace(/(\+?88)?01[3-9]\d{8}/g, '[phone hidden]');
}

function unpair(socket) {
  if (waitingUser && waitingUser.id === socket.id) waitingUser = null;
  if (socket.partner) {
    const partner = socket.partner;
    partner.partner = null;
    partner.emit('partner_left');
    socket.partner = null;
  }
}

io.on('connection', (socket) => {
  onlineCount++;
  io.emit('online_count', onlineCount);

  socket.on('find_partner', () => {
    unpair(socket);
    if (waitingUser && waitingUser.id !== socket.id) {
      const partner = waitingUser;
      waitingUser = null;
      socket.partner = partner;
      partner.partner = socket;
      socket.emit('matched');
      partner.emit('matched');
    } else {
      waitingUser = socket;
      socket.emit('waiting');
    }
  });

  socket.on('message', (msg) => {
    if (!socket.partner || typeof msg !== 'string') return;
    const trimmed = msg.trim().slice(0, 500);
    if (!trimmed) return;
    socket.partner.emit('message', cleanText(trimmed));
  });

  socket.on('typing', () => socket.partner && socket.partner.emit('typing'));
  socket.on('stop_typing', () => socket.partner && socket.partner.emit('stop_typing'));
  socket.on('end_chat', () => unpair(socket));

  socket.on('disconnect', () => {
    onlineCount = Math.max(0, onlineCount - 1);
    io.emit('online_count', onlineCount);
    unpair(socket);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`BGC Stranger running on port ${PORT}`));

import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';

const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
    credentials: true
  }
});

app.use(cors());
app.use(express.json());

const users = new Map();

io.on('connection', (socket) => {
  console.log('✅ Utilisateur connecté:', socket.id);

  socket.on('join-room', (data) => {
    const { roomId, userId, userName } = data;
    console.log(`👤 ${userName} rejoint la room ${roomId}`);
    
    socket.join(roomId);
    users.set(socket.id, { userId, userName, roomId });
    
    // Notifier les autres dans la room
    socket.to(roomId).emit('user-connected', {
      userId: socket.id,
      userName: userName
    });
    
    console.log(`📊 Room ${roomId} - Utilisateurs:`, 
      Array.from(io.sockets.adapter.rooms.get(roomId) || []));
  });

  // WebRTC Signaling
  socket.on('offer', (data) => {
    console.log('📤 Offer envoyée de', socket.id, 'vers', data.target);
    socket.to(data.target).emit('offer', {
      sdp: data.sdp,
      sender: socket.id
    });
  });

  socket.on('answer', (data) => {
    console.log('📥 Answer envoyée de', socket.id, 'vers', data.target);
    socket.to(data.target).emit('answer', {
      sdp: data.sdp,
      sender: socket.id
    });
  });

  socket.on('ice-candidate', (data) => {
    console.log('🧊 ICE candidate de', socket.id, 'vers', data.target);
    socket.to(data.target).emit('ice-candidate', {
      candidate: data.candidate,
      sender: socket.id
    });
  });

  socket.on('disconnect', () => {
    console.log('❌ Utilisateur déconnecté:', socket.id);
    const user = users.get(socket.id);
    if (user) {
      socket.to(user.roomId).emit('user-disconnected', socket.id);
      users.delete(socket.id);
    }
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`🚀 Serveur WebRTC démarré sur le port ${PORT}`);
});
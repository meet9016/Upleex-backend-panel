const { Server } = require('socket.io');

let io;
const userSockets = new Map(); // userId -> [socketIds]
const vendorSockets = new Map(); // vendorId -> [socketIds]
const adminSockets = new Set(); // set of admin socketIds

const init = (server) => {
  io = new Server(server, {
    path: process.env.SOCKET_PATH || '/socket.io',
    cors: {
      origin: function(origin, callback) {
        const allowedOrigins = [
          'http://localhost:3000',
          'http://localhost:3001',
          'http://localhost:3002',
          'http://localhost:3003',
          'https://upleex.2min.cloud',
          'https://admin.upleex.2min.cloud',
          'https://vendor.upleex.2min.cloud',
          'https://upleex.com',
          'https://www.upleex.com',
          'https://admin.upleex.com',
          'https://vendor.upleex.com',
          'https://upleex.digitalks.co.in',
        ];
        
        // if (!origin || allowedOrigins.includes(origin)) {
        if (!origin || allowedOrigins.some(o => origin.startsWith(o))){
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['polling', 'websocket'],
    pingTimeout: 60000,
    pingInterval: 25000,
    upgradeTimeout: 30000,
    maxHttpBufferSize: 1e6,
  });

   console.log('[Socket] Socket.io initialized');

  io.on('connection', (socket) => {
    console.log('New Socket.io connection established:', socket.id, 'from origin:', socket.handshake.headers.origin);

    // Join room based on user type and ID
    socket.on('join', (data) => {
      const { id, type, sessionId } = data || {}; // type: 'user', 'vendor', 'admin', 'chat_guest'
      if (!id || !type) {
        console.warn('Invalid join data:', data);
        return;
      }

      if (sessionId) {
        socket.join(`chat_session_${sessionId}`);
      }

      if (type === 'chat_guest') {
        const guestRoomId = `chat_session_${id.toString()}`;
        socket.join(guestRoomId);
        console.log(`Socket ${socket.id} joined guest chat room: ${guestRoomId}`);
        return;
      }

      const roomId = `${type}_${id.toString()}`;
      socket.join(roomId);
      console.log(`Socket ${socket.id} joined room: ${roomId}`);

      if (type === 'user') {
        const sockets = userSockets.get(id) || [];
        userSockets.set(id, [...sockets, socket.id]);
        console.log(`User ${id} connected. Total sockets: ${userSockets.get(id).length}`);
      } else if (type === 'vendor') {
        const sockets = vendorSockets.get(id) || [];
        vendorSockets.set(id, [...sockets, socket.id]);
        console.log(`Vendor ${id} connected. Total sockets: ${vendorSockets.get(id).length}`);
      } else if (type === 'admin') {
        adminSockets.add(socket.id);
        socket.join('admin_room');
        console.log(`Admin connected. Total admins: ${adminSockets.size}`);
      }
    });

    socket.on('disconnect', () => {
      console.log('User disconnected:', socket.id);
      // Clean up maps
      adminSockets.delete(socket.id);
      userSockets.forEach((sockets, userId) => {
        const idx = sockets.indexOf(socket.id);
        if (idx > -1) {
          sockets.splice(idx, 1);
          if (sockets.length === 0) userSockets.delete(userId);
        }
      });
      vendorSockets.forEach((sockets, vendorId) => {
        const idx = sockets.indexOf(socket.id);
        if (idx > -1) {
          sockets.splice(idx, 1);
          if (sockets.length === 0) vendorSockets.delete(vendorId);
        }
      });
    });
  });

  return io;
};

const getIO = () => {
  if (!io) {
    throw new Error('Socket.io not initialized!');
  }
  return io;
};

const emitToUser = (userId, event, data) => {
  if (io) {
    const roomId = `user_${String(userId)}`;
    const roomSockets = io.sockets.adapter.rooms.get(roomId);
    console.log(`[Socket] Emitting '${event}' to room '${roomId}' | sockets in room: ${roomSockets ? roomSockets.size : 0}`);
    io.to(roomId).emit(event, data);
  } else {
    console.warn('[Socket] emitToUser called but io not initialized');
  }
};

const emitToVendor = (vendorId, event, data) => {
  if (io) {
    const roomId = `vendor_${vendorId.toString()}`;
    io.to(roomId).emit(event, data);
    console.log(`Emitting ${event} to room ${roomId}`);
  }
};

const emitToAdmin = (event, data) => {
  if (io) {
    io.to('admin_room').emit(event, data);
    console.log(`Emitting ${event} to admin_room`);
  }
};

const emitToChatSession = (sessionId, userId, event, data) => {
  if (!io) return;
  if (userId) {
    io.to(`user_${String(userId)}`).emit(event, data);
  }
  if (sessionId) {
    io.to(`chat_session_${String(sessionId)}`).emit(event, data);
  }
};

module.exports = {
  init,
  getIO,
  emitToUser,
  emitToVendor,
  emitToAdmin,
  emitToChatSession,
};

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Serve static files (HTML, CSS, JS)
app.use(express.static(path.join(__dirname, 'public')));

// ============================================================================
// AUTHORITATIVE STATE (Server is source of truth)
// ============================================================================

// All drawing operations in chronological order
let history = [];

// Operations that have been undone (for redo)
let undone = [];

// Connected users with their metadata
const users = new Map();

// ============================================================================
// OPERATION ID GENERATOR
// ============================================================================

let operationIdCounter = 0;
function generateOperationId() {
  return `op-${Date.now()}-${++operationIdCounter}`;
}

// ============================================================================
// WEBSOCKET CONNECTION HANDLING
// ============================================================================

io.on('connection', (socket) => {
  // Generate unique user ID for this connection
  const userId = `user-${socket.id}`;
  const userName = `User ${socket.id.substring(0, 6)}`;
  
  users.set(userId, {
    id: userId,
    name: userName,
    socketId: socket.id,
    cursor: null,
    connectedAt: Date.now()
  });

  console.log(`User connected: ${userId}`);

  // Send current state to newly connected client
  socket.emit('state:init', {
    userId: userId,
    userName: userName,
    history: history,
    users: Array.from(users.values()).map(u => ({
      id: u.id,
      name: u.name,
      cursor: u.cursor
    }))
  });

  // Broadcast user joined to all clients
  io.emit('user:joined', {
    id: userId,
    name: userName
  });

  // ==========================================================================
  // DRAWING OPERATIONS
  // ==========================================================================

  // Client starts a new stroke
  socket.on('draw:start', (data) => {
    const operation = {
      id: generateOperationId(),
      userId: userId,
      type: data.type || 'draw', // 'draw' or 'erase'
      color: data.color || '#000000',
      width: data.width || 5,
      points: [],
      timestamp: Date.now()
    };

    // Add to history immediately (server is authoritative)
    history.push(operation);
    
    // Broadcast to all clients (including sender for confirmation)
    io.emit('draw:started', operation);
  });

  // Client sends points during a stroke
  socket.on('draw:points', (data) => {
    // Find the last operation by this user (should be the active stroke)
    // Look from the end backwards to find the most recent operation by this user
    let lastOp = null;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].userId === userId) {
        lastOp = history[i];
        break;
      }
    }
    
    if (lastOp && data.points && data.points.length > 0) {
      // Update points (append or replace based on what client sent)
      lastOp.points = data.points;
      
      // Broadcast updated operation
      io.emit('draw:points', {
        operationId: lastOp.id,
        points: data.points
      });
    }
  });

  // Client ends a stroke
  socket.on('draw:end', (data) => {
    const lastOp = history[history.length - 1];
    
    if (lastOp && lastOp.userId === userId) {
      // Finalize the stroke with all points
      if (data.points && data.points.length > 0) {
        lastOp.points = data.points;
      }
      
      // Broadcast final stroke
      io.emit('draw:ended', {
        operationId: lastOp.id,
        points: lastOp.points
      });
    }
  });

  // ==========================================================================
  // CURSOR UPDATES (throttled on client, but we broadcast immediately)
  // ==========================================================================

  socket.on('cursor:update', (data) => {
    const user = users.get(userId);
    if (user) {
      user.cursor = {
        x: data.x,
        y: data.y,
        timestamp: Date.now()
      };
      
      // Broadcast to all other clients (not sender)
      socket.broadcast.emit('cursor:update', {
        userId: userId,
        x: data.x,
        y: data.y
      });
    }
  });

  // ==========================================================================
  // GLOBAL UNDO / REDO
  // ==========================================================================

  socket.on('undo', () => {
    if (history.length === 0) {
      socket.emit('undo:failed', { reason: 'No operations to undo' });
      return;
    }

    // Move last operation from history to undone
    const operation = history.pop();
    undone.push(operation);

    // Broadcast undo to ALL clients
    io.emit('undo:applied', {
      operationId: operation.id,
      history: history // Send updated history for replay
    });

    console.log(`Undo applied by ${userId}, operation: ${operation.id}`);
  });

  socket.on('redo', () => {
    if (undone.length === 0) {
      socket.emit('redo:failed', { reason: 'No operations to redo' });
      return;
    }

    // Move last undone operation back to history
    const operation = undone.pop();
    history.push(operation);

    // Broadcast redo to ALL clients
    io.emit('redo:applied', {
      operationId: operation.id,
      history: history // Send updated history for replay
    });

    console.log(`Redo applied by ${userId}, operation: ${operation.id}`);
  });

  // ==========================================================================
  // DISCONNECTION
  // ==========================================================================

  socket.on('disconnect', () => {
    console.log(`User disconnected: ${userId}`);
    
    users.delete(userId);
    
    // Broadcast user left
    io.emit('user:left', {
      id: userId
    });
  });
});

// ============================================================================
// SERVER STARTUP
// ============================================================================

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Open multiple browser tabs to test multi-user drawing`);
});


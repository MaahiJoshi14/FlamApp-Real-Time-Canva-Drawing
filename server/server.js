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

// Serve static files (HTML, CSS, JS) from client directory
app.use(express.static(path.join(__dirname, '..', 'client')));

// ============================================================================
// AUTHORITATIVE STATE (Server is source of truth)
// ============================================================================
// 
// The server maintains the single source of truth for the drawing state.
// This ensures all clients see the same canvas, even with network delays
// or conflicts.
// 
// Why server-authoritative?
// - Prevents conflicts: Server serializes all operations
// - Consistent state: All clients replay same history
// - Simple conflict resolution: Clients just trust server
// ============================================================================

// All drawing operations in chronological order
// This is the complete history of the canvas - we can reconstruct the entire
// drawing by replaying these operations in order.
let history = [];

// Operations that have been undone (for redo)
// When a user clicks undo, we move the operation from history[] to undone[].
// When they click redo, we move it back. This is the classic "two-stack"
// pattern for undo/redo.
let undone = [];

// Connected users with their metadata
// We track each user's ID, name, cursor position, and connection time.
// This enables features like cursor indicators and user presence.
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
  // When a user starts drawing, we create a new operation object and add it
  // to the history immediately. This ensures the server maintains the order
  // of operations, even if network delays cause messages to arrive out of order.
  socket.on('draw:start', (data) => {
    // Create operation object - this is the structured representation of a stroke
    // We use this format because it's:
    // - Serializable (can send over WebSocket)
    // - Replayable (can redraw canvas from this data)
    // - Extensible (easy to add new properties)
    const operation = {
      id: generateOperationId(),  // Server-generated ID ensures uniqueness
      userId: userId,              // Track which user drew this
      type: data.type || 'draw',    // 'draw' or 'erase' (affects rendering)
      color: data.color || '#000000',
      width: data.width || 5,
      points: [],                   // Points will be added via draw:points events
      timestamp: Date.now()         // For ordering operations
    };

    // Add to history immediately (server is authoritative)
    // This is critical: server determines the order, not the client
    history.push(operation);
    
    // Broadcast to all clients (including sender for confirmation)
    // The sender gets confirmation of their operation ID, other clients
    // see the new stroke start in real-time.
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
  // USER NAME UPDATES
  // ==========================================================================

  // Allow clients to request a display-name change.
  // We keep this intentionally simple for interview clarity:
  // - Server validates and trims the name
  // - Updates the users map
  // - Broadcasts the change so all clients refresh their presence list
  socket.on('user:rename', (data) => {
    const user = users.get(userId);
    if (!user) return;

    const rawName = (data && data.name) ? String(data.name) : '';
    const trimmed = rawName.trim();
    if (!trimmed) return;

    // Limit length to avoid layout issues
    const safeName = trimmed.slice(0, 20);
    user.name = safeName;

    io.emit('user:renamed', {
      id: userId,
      name: safeName
    });

    console.log(`User renamed: ${userId} -> ${safeName}`);
  });

  // ==========================================================================
  // GLOBAL UNDO / REDO
  // ==========================================================================

  /**
   * Global Undo Handler
   * 
   * This implements the two-stack pattern for undo/redo:
   * - history[]: Applied operations (what's currently on canvas)
   * - undone[]: Undone operations (what can be redone)
   * 
   * When undo is clicked:
   * 1. Pop last operation from history[]
   * 2. Push it to undone[]
   * 3. Broadcast updated history to all clients
   * 4. All clients replay the new history (canvas updates)
   * 
   * Why global? Because undo order is based on operation time, not user.
   * If User A draws, then User B draws, then User A clicks undo, it undoes
   * User B's stroke (the most recent one).
   */
  socket.on('undo', () => {
    if (history.length === 0) {
      socket.emit('undo:failed', { reason: 'No operations to undo' });
      return;
    }

    // Move last operation from history to undone (two-stack pattern)
    const operation = history.pop();
    undone.push(operation);

    // Broadcast undo to ALL clients with complete updated history
    // We send the full history array so clients can replay it and get
    // the exact same canvas state. This is deterministic and conflict-free.
    io.emit('undo:applied', {
      operationId: operation.id,
      history: history // Complete history for replay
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


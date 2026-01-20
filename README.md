# Real-Time Collaborative Drawing Canvas

A multi-user drawing application where multiple people can draw simultaneously on the same canvas with real-time synchronization. Built with vanilla JavaScript, HTML5 Canvas API, and Node.js WebSockets.

## 📋 Assignment Overview

This project implements a real-time collaborative drawing canvas where multiple users can:
- Draw simultaneously with brush and eraser tools
- See each other's strokes appear in real-time as they draw
- View other users' cursor positions
- Use global undo/redo that works across all users
- See who's online and actively drawing

## 🎯 Core Requirements Implementation

### ✅ Frontend Features

- **Drawing Tools**: 
  - Brush tool with customizable color and stroke width
  - Eraser tool that uses canvas composite operations
  - Color picker with hex input support
  - Stroke width slider (1-50px)

- **Real-time Sync**: 
  - Drawing events streamed as `start` → `points` (batched) → `end`
  - Optimistic rendering for smooth UX
  - Server broadcasts ensure all clients stay synchronized

- **User Indicators**: 
  - Colored cursor dots show where other users are drawing
  - Each user gets a consistent color based on their user ID
  - Cursor updates throttled to 50ms for performance

- **Conflict Resolution**: 
  - Server maintains authoritative operation history
  - Clients replay server state on any conflict
  - Operations ordered by server timestamps

- **Undo/Redo**: 
  - Global undo/redo works across all users
  - Server maintains `history[]` and `undone[]` stacks
  - All clients replay updated history after undo/redo

- **User Management**: 
  - Live list of online users
  - Connection status indicator
  - User presence updates broadcast in real-time

### ✅ Technical Stack

- **Frontend**: Vanilla JavaScript (no frameworks)
- **Backend**: Node.js + Express + Socket.io
- **Canvas**: Raw HTML5 Canvas API (no drawing libraries)
- **Communication**: WebSockets via Socket.io

## 🚀 Quick Start

### Prerequisites

- Node.js (v14 or higher)
- npm or yarn

### Installation

```bash
# Install dependencies
npm install

# Start the server
npm start
```

The server will start on `http://localhost:3000`

### Testing with Multiple Users

1. **Start the server**: `npm start`
2. **Open first browser tab**: Navigate to `http://localhost:3000`
3. **Open second browser tab/window**: Navigate to `http://localhost:3000` (or use a different browser)
4. **Test drawing**:
   - Draw in Tab 1 → Should appear in Tab 2 in real-time
   - Draw in Tab 2 → Should appear in Tab 1 in real-time
   - Move mouse → See cursor indicators in other tabs
   - Click Undo → Both tabs should update simultaneously
   - Click Redo → Both tabs should restore the operation

## 📁 Project Structure

```
collaborative-canvas/
├── client/
│   ├── index.html          # Main HTML page
│   ├── styles.css          # UI styling
│   └── client.js           # Canvas drawing logic + WebSocket client + App initialization
├── server/
│   └── server.js           # Express + Socket.io server + Drawing state management
├── package.json
├── README.md               # This file
└── ARCHITECTURE.md         # Detailed architecture documentation
```

## 🔧 Technical Implementation Highlights

### Canvas Operations

- **Path Optimization**: Uses `beginPath()`, `moveTo()`, `lineTo()` for efficient stroke rendering
- **Layer Management**: Separate canvas layers for drawing (bottom) and cursors (top overlay)
- **Redrawing Strategy**: Full canvas replay from operation history (deterministic state)
- **High-Frequency Events**: Batches mouse move events (10 points per batch) to reduce WebSocket traffic

### Real-time Architecture

- **Event Serialization**: Drawing operations serialized as JSON with `{id, userId, type, color, width, points[], timestamp}`
- **Batching Strategy**: Points collected in buffer, sent when buffer reaches 10 points or on stroke end
- **Network Latency**: Optimistic rendering + server confirmation pattern
- **Client Prediction**: Local drawing happens immediately, server state overwrites on conflict

### State Synchronization

- **Operation History**: Server maintains chronological array of all drawing operations
- **Global Undo/Redo**: Two-stack pattern (`history[]` and `undone[]`) maintained server-side
- **Conflict Resolution**: Server is authoritative - clients always sync to server state
- **Consistency**: Canvas state is always reconstructible from `history[]` array

## 📊 Known Limitations

1. **No Persistence**: Drawing history is lost on server restart (in-memory only)
2. **No Rooms**: All users share the same canvas (no isolated rooms)
3. **No Authentication**: Users identified only by socket ID
4. **Clear Button**: Currently local-only (not broadcast to all users)
5. **Performance**: May slow down with very long drawing sessions (1000+ operations)

## ⏱️ Time Spent

- **Initial Architecture & Planning**: 2 hours
- **Core Drawing Implementation**: 3 hours
- **WebSocket Integration**: 2 hours
- **Global Undo/Redo**: 2 hours
- **UI Polish & Error Handling**: 1 hour
- **Documentation**: 1 hour

**Total**: ~11 hours

## 🧪 Testing Checklist

- [x] Single user can draw with brush
- [x] Single user can erase
- [x] Multiple users can draw simultaneously
- [x] Real-time stroke synchronization
- [x] Cursor indicators appear for other users
- [x] Global undo works across all users
- [x] Global redo works across all users
- [x] User presence list updates correctly
- [x] Connection status indicator works
- [x] Touch events work on mobile devices
- [x] Canvas resizes correctly on window resize

## 🌐 Browser Support

- ✅ Chrome/Edge (recommended)
- ✅ Firefox
- ✅ Safari
- ✅ Mobile browsers (touch support included)

## 📝 Code Quality

- **Separation of Concerns**: Clear boundaries between input handling, state management, rendering, and networking
- **Error Handling**: Try-catch blocks, null checks, connection error handling
- **Comments**: Key architectural decisions explained in code
- **Readability**: Functions are focused and well-named

## 🎯 Interview Readiness

This implementation is designed to be explainable in a technical interview:

1. **Architecture**: Can explain the event-sourced, stroke-based model
2. **Real-time Sync**: Can walk through the WebSocket protocol
3. **Undo/Redo**: Can explain the two-stack pattern and replay strategy
4. **Performance**: Can discuss batching, throttling, and optimization decisions
5. **Scaling**: Can discuss how to handle 1000+ concurrent users

## 📚 Additional Documentation

See [ARCHITECTURE.md](./ARCHITECTURE.md) for:
- Detailed data flow diagrams
- WebSocket protocol specification
- Undo/redo strategy deep dive
- Performance optimization decisions
- Conflict resolution approach

## 📄 License

MIT

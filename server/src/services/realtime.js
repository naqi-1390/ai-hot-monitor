const RUN_EVENTS = new Set([
  "collection:created",
  "collection:started",
  "collection:source-updated",
  "collection:completed"
]);

export function emitRealtime(io, event, payload, logger = console) {
  if (!io) {
    return false;
  }

  try {
    const rooms = event === "hotspot:new"
      ? ["runs", "notifications"]
      : RUN_EVENTS.has(event)
        ? ["runs"]
        : [];
    if (rooms.length === 0) {
      return false;
    }
    io.to(rooms).emit(event, payload);
    return true;
  } catch (error) {
    logger.error(`Socket event ${event} could not be emitted.`, error);
    return false;
  }
}

export function attachRealtimeRooms(io) {
  io.on("connection", (socket) => {
    socket.join("runs");
    socket.join("notifications");
    console.info(`Socket.io client connected: ${socket.id}`);
  });
}

export function collectionCreatedPayload(run) {
  return {
    runId: run.id,
    status: run.status,
    triggerType: run.triggerType,
    createdAt: run.createdAt instanceof Date
      ? run.createdAt.toISOString()
      : run.createdAt
  };
}

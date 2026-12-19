export function bindRealtimeSocket(socket, {
  onConnect = () => {},
  onDisconnect = () => {}
} = {}) {
  const handleConnect = () => onConnect();
  const handleDisconnect = () => onDisconnect();

  socket.on("connect", handleConnect);
  socket.on("disconnect", handleDisconnect);
  if (socket.connected) {
    handleConnect();
  }

  return () => {
    socket.off("connect", handleConnect);
    socket.off("disconnect", handleDisconnect);
  };
}

export function isEventForRun(payload, runId) {
  return payload?.runId === runId;
}

export function shouldPollRunList(connected) {
  return !connected;
}

export function shouldPollRunDetail(connected, status) {
  return !connected && (status === "queued" || status === "running");
}

import { createContext, useContext, useEffect, useState } from "react";
import { io } from "socket.io-client";
import { bindRealtimeSocket } from "../lib/realtime.js";

const RealtimeContext = createContext({
  socket: null,
  connected: false,
  reconnectVersion: 0
});

export function RealtimeProvider({ children }) {
  const [connection, setConnection] = useState({
    socket: null,
    connected: false,
    reconnectVersion: 0
  });

  useEffect(() => {
    const socket = io("/", { autoConnect: false });
    setConnection({ socket, connected: false, reconnectVersion: 0 });
    const unbind = bindRealtimeSocket(socket, {
      onConnect: () => setConnection((current) => ({
        socket,
        connected: true,
        reconnectVersion: current.reconnectVersion + 1
      })),
      onDisconnect: () => setConnection((current) => ({
        ...current,
        connected: false
      }))
    });

    socket.connect();
    return () => {
      unbind();
      socket.disconnect();
    };
  }, []);

  return (
    <RealtimeContext.Provider value={connection}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  return useContext(RealtimeContext);
}

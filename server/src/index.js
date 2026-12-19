import { createServer } from "node:http";
import cron from "node-cron";
import { Server as SocketServer } from "socket.io";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";
import { registerCollectionCron } from "./services/collection-cron.js";
import { launchCollectionRun, resumeQueuedCollectionRuns } from "./services/collection-runs.js";
import { attachRealtimeRooms, emitRealtime } from "./services/realtime.js";

let io;
const emit = (event, payload) => emitRealtime(io, event, payload);
const app = createApp(prisma, { emit });
const httpServer = createServer(app);

io = new SocketServer(httpServer, {
  cors: {
    origin: env.clientUrl
  }
});
attachRealtimeRooms(io);

await resumeQueuedCollectionRuns(prisma, {
  launch: (database, runId) => launchCollectionRun(database, runId, { emit })
});

const scheduledTask = registerCollectionCron({
  cron,
  enabled: env.cronEnabled,
  expression: env.cronExpression,
  prisma,
  emit
});

httpServer.listen(env.port, () => {
  console.info(`Server listening on http://localhost:${env.port}; cron ${env.cronEnabled ? `enabled (${env.cronExpression}, local time)` : "disabled"}.`);
});

async function shutdown() {
  scheduledTask?.stop();
  io.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

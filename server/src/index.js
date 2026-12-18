import { createServer } from "node:http";
import cron from "node-cron";
import { PrismaClient } from "@prisma/client";
import { Server as SocketServer } from "socket.io";
import { createApp } from "./app.js";
import { env } from "./config/env.js";

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: env.databaseUrl
    }
  }
});
const app = createApp(prisma);
const httpServer = createServer(app);

const io = new SocketServer(httpServer, {
  cors: {
    origin: env.clientUrl
  }
});

io.on("connection", (socket) => {
  console.info(`Socket.io client connected: ${socket.id}`);
});

let scheduledTask;
if (env.cronEnabled) {
  if (!cron.validate(env.cronExpression)) {
    throw new Error("CRON_EXPRESSION is not a valid cron expression.");
  }

  scheduledTask = cron.schedule(env.cronExpression, () => {
    console.info("Cron tick received; collection pipeline is not implemented yet.");
  });
}

httpServer.listen(env.port, () => {
  console.info(`Server listening on http://localhost:${env.port}`);
});

async function shutdown() {
  scheduledTask?.stop();
  io.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

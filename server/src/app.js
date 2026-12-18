import express from "express";

export function createApp(prisma) {
  const app = express();

  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", async (_request, response) => {
    await prisma.$queryRaw`SELECT 1`;
    response.json({
      data: {
        status: "ok",
        database: "connected"
      }
    });
  });

  app.use((error, _request, response, _next) => {
    console.error("Unhandled request error:", error);
    response.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error."
      }
    });
  });

  return app;
}

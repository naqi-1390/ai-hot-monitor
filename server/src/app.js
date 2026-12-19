import express from "express";
import { ApiError } from "./lib/api-error.js";
import { createCollectionRunsRouter } from "./routes/collection-runs.js";
import { createDashboardRouter } from "./routes/dashboard.js";
import { createHotItemsRouter } from "./routes/hot-items.js";
import { createKeywordsRouter } from "./routes/keywords.js";
import { createNotificationsRouter } from "./routes/notifications.js";

export function createApp(prisma, {
  emit = () => {},
  createRun,
  launch
} = {}) {
  const app = express();

  app.use(express.json({ limit: "1mb" }));
  app.use("/api/notifications", createNotificationsRouter(prisma));
  app.use("/api/hot-items", createHotItemsRouter(prisma));
  app.use("/api/dashboard", createDashboardRouter(prisma));
  app.use("/api/keywords", createKeywordsRouter(prisma));
  app.use("/api/collection-runs", createCollectionRunsRouter(prisma, {
    emit,
    ...(createRun ? { createRun } : {}),
    ...(launch ? { launch } : {})
  }));

  app.get("/api/health", async (_request, response) => {
    await prisma.$queryRaw`SELECT 1`;
    response.json({
      data: {
        status: "ok",
        database: "connected"
      }
    });
  });

  app.use((_request, _response, next) => {
    next(new ApiError(404, "NOT_FOUND", "Route not found."));
  });

  app.use((error, _request, response, _next) => {
    if (error instanceof ApiError) {
      response.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details })
        }
      });
      return;
    }

    if (error?.type === "entity.parse.failed") {
      response.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request body contains invalid JSON."
        }
      });
      return;
    }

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

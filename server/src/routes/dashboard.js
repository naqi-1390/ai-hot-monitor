import { Router } from "express";
import { validationError } from "../lib/api-error.js";
import { getDashboardSummary } from "../services/dashboard.js";

export function createDashboardRouter(prisma) {
  const router = Router();

  router.get("/summary", async (request, response) => {
    const queryFields = Object.keys(request.query);
    const unsupportedField = queryFields.find((field) => field !== "range");
    if (unsupportedField) {
      throw validationError(`Unsupported query parameter: ${unsupportedField}.`, {
        field: unsupportedField
      });
    }

    const range = request.query.range;
    if (
      range !== undefined
      && (typeof range !== "string" || !["today", "7d"].includes(range))
    ) {
      throw validationError("range must be today or 7d.", { field: "range" });
    }

    response.json({
      data: await getDashboardSummary(prisma, { range: range ?? "today" })
    });
  });

  return router;
}

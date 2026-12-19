import { Router } from "express";
import { validationError } from "../lib/api-error.js";
import {
  createCollectionRun,
  getCollectionRun,
  listCollectionRuns,
  launchCollectionRun
} from "../services/collection-runs.js";

const runStatuses = new Set(["queued", "running", "succeeded", "partial", "failed"]);

function parsePositiveInteger(value, name, fallback, max) {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw validationError(`${name} must be a positive integer.`);
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > max) {
    throw validationError(`${name} must not exceed ${max}.`);
  }
  return parsed;
}

function parseKeywordIds(body) {
  body ??= {};
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be a JSON object.");
  }

  const unsupportedFields = Object.keys(body).filter((key) => key !== "keywordIds");
  if (unsupportedFields.length > 0) {
    throw validationError("Request contains unsupported fields.", { fields: unsupportedFields });
  }

  if (body.keywordIds === undefined) {
    return undefined;
  }
  if (!Array.isArray(body.keywordIds) || body.keywordIds.length === 0) {
    throw validationError("keywordIds must be a non-empty array of unique IDs.");
  }
  if (body.keywordIds.some((id) => typeof id !== "string" || id.trim().length === 0)) {
    throw validationError("keywordIds must contain non-empty strings.");
  }
  if (new Set(body.keywordIds).size !== body.keywordIds.length) {
    throw validationError("keywordIds must not contain duplicates.");
  }

  return body.keywordIds;
}

export function createCollectionRunsRouter(prisma, {
  emit = () => {},
  launch = launchCollectionRun,
  createRun = createCollectionRun
} = {}) {
  const router = Router();

  router.post("/", async (request, response) => {
    const run = await createRun(prisma, parseKeywordIds(request.body));
    try {
      emit("collection:created", {
        runId: run.id,
        status: run.status,
        triggerType: run.triggerType,
        createdAt: run.createdAt instanceof Date ? run.createdAt.toISOString() : run.createdAt
      });
    } catch (error) {
      console.error("Could not emit collection-created event.", error);
    }
    launch(prisma, run.id, { emit });
    response.status(202).json({
      data: {
        id: run.id,
        status: run.status
      }
    });
  });

  router.get("/", async (request, response) => {
    const page = parsePositiveInteger(request.query.page, "page", 1, Number.MAX_SAFE_INTEGER);
    const pageSize = parsePositiveInteger(request.query.pageSize, "pageSize", 20, 100);
    const status = request.query.status;
    if (status !== undefined && (typeof status !== "string" || !runStatuses.has(status))) {
      throw validationError("status is not a supported collection run status.");
    }

    const result = await listCollectionRuns(prisma, { page, pageSize, status });
    response.json(result);
  });

  router.get("/:id", async (request, response) => {
    const run = await getCollectionRun(prisma, request.params.id);
    response.json({ data: run });
  });

  return router;
}

import { Router } from "express";
import { ApiError, validationError } from "../lib/api-error.js";
import {
  createKeyword,
  getKeyword,
  listKeywords,
  softDeleteKeyword,
  updateKeyword
} from "../services/keywords.js";

const editableFields = new Set([
  "term",
  "enabled",
  "expansionEnabled",
  "expansionCacheTtlHours"
]);

function assertObjectBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be a JSON object.");
  }
}

function parseKeywordBody(body, { creating }) {
  assertObjectBody(body);
  const unknownFields = Object.keys(body).filter((key) => !editableFields.has(key));
  if (unknownFields.length > 0) {
    throw validationError("Request contains unsupported fields.", { fields: unknownFields });
  }

  const data = {};
  if (Object.hasOwn(body, "term")) {
    if (typeof body.term !== "string" || body.term.trim().length === 0) {
      throw validationError("term must be a non-empty string.");
    }
    data.term = body.term.trim();
  } else if (creating) {
    throw validationError("term is required.");
  }

  for (const field of ["enabled", "expansionEnabled"]) {
    if (Object.hasOwn(body, field)) {
      if (typeof body[field] !== "boolean") {
        throw validationError(`${field} must be a boolean.`);
      }
      data[field] = body[field];
    }
  }

  if (Object.hasOwn(body, "expansionCacheTtlHours")) {
    const ttl = body.expansionCacheTtlHours;
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > 2147483647) {
      throw validationError("expansionCacheTtlHours must be a positive 32-bit integer.");
    }
    data.expansionCacheTtlHours = ttl;
  }

  if (!creating && Object.keys(data).length === 0) {
    throw new ApiError(400, "VALIDATION_ERROR", "At least one supported field is required.");
  }

  return data;
}

export function createKeywordsRouter(prisma) {
  const router = Router();

  router.get("/", async (request, response) => {
    const value = request.query.includeDisabled;
    if (value !== undefined && value !== "true" && value !== "false") {
      throw validationError("includeDisabled must be true or false.");
    }

    const includeDisabled = value === undefined || value === "true";
    const keywords = await listKeywords(prisma, includeDisabled);
    response.json({ data: keywords });
  });

  router.post("/", async (request, response) => {
    const keyword = await createKeyword(prisma, parseKeywordBody(request.body, { creating: true }));
    response.status(201).json({ data: keyword });
  });

  router.get("/:id", async (request, response) => {
    const keyword = await getKeyword(prisma, request.params.id);
    response.json({ data: keyword });
  });

  router.patch("/:id", async (request, response) => {
    const keyword = await updateKeyword(
      prisma,
      request.params.id,
      parseKeywordBody(request.body, { creating: false })
    );
    response.json({ data: keyword });
  });

  router.delete("/:id", async (request, response) => {
    const result = await softDeleteKeyword(prisma, request.params.id);
    response.json({ data: result });
  });

  return router;
}

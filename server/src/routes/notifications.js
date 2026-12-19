import { Router } from "express";
import { validationError } from "../lib/api-error.js";
import {
  listNotifications,
  markAllNotificationsRead,
  setNotificationRead
} from "../services/notifications.js";

const queryFields = new Set(["page", "pageSize", "unreadOnly"]);

function parsePositiveInteger(value, field, fallback, max) {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw validationError(`${field} must be a positive integer.`, { field });
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > max) {
    throw validationError(`${field} must not exceed ${max}.`, { field });
  }
  return parsed;
}

function parseListQuery(query) {
  const unknownFields = Object.keys(query).filter((field) => !queryFields.has(field));
  if (unknownFields.length > 0) {
    throw validationError("Query contains unsupported fields.", { fields: unknownFields });
  }

  let unreadOnly = false;
  if (query.unreadOnly !== undefined) {
    if (query.unreadOnly !== "true" && query.unreadOnly !== "false") {
      throw validationError("unreadOnly must be true or false.", { field: "unreadOnly" });
    }
    unreadOnly = query.unreadOnly === "true";
  }

  const pageSize = parsePositiveInteger(query.pageSize, "pageSize", 10, 50);
  return {
    page: parsePositiveInteger(
      query.page,
      "page",
      1,
      Math.floor(Number.MAX_SAFE_INTEGER / pageSize)
    ),
    pageSize,
    unreadOnly
  };
}

function validateReadAllBody(body) {
  if (body === undefined) {
    return;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be an object.");
  }
  const unknownFields = Object.keys(body);
  if (unknownFields.length > 0) {
    throw validationError("Request contains unsupported fields.", { fields: unknownFields });
  }
}

function parseReadBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be an object.");
  }
  const fields = Object.keys(body);
  if (fields.length !== 1 || fields[0] !== "read" || typeof body.read !== "boolean") {
    throw validationError("Request body must contain only a boolean read field.", {
      ...(fields.some((field) => field !== "read")
        ? { fields: fields.filter((field) => field !== "read") }
        : { field: "read" })
    });
  }
  return body.read;
}

export function createNotificationsRouter(prisma) {
  const router = Router();

  router.get("/", async (request, response) => {
    response.json(await listNotifications(prisma, parseListQuery(request.query)));
  });

  router.patch("/read-all", async (request, response) => {
    validateReadAllBody(request.body);
    response.json({ data: await markAllNotificationsRead(prisma) });
  });

  router.patch("/:id", async (request, response) => {
    const read = parseReadBody(request.body);
    response.json({ data: await setNotificationRead(prisma, request.params.id, read) });
  });

  return router;
}

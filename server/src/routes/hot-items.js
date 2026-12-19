import { Router } from "express";
import { SOURCE_NAMES } from "../adapters/contract.js";
import { validationError } from "../lib/api-error.js";
import { getHotItem, listHotItems } from "../services/hot-items.js";

const IMPORTANCE_VALUES = new Set(["urgent", "high", "medium", "low"]);
const SORT_VALUES = new Set(["publishedAt", "relevanceScore", "importance", "fetchedAt"]);
const DIRECTIONS = new Set(["asc", "desc"]);
const ALLOWED_QUERY_FIELDS = new Set([
  "page",
  "pageSize",
  "keywordId",
  "source",
  "importance",
  "from",
  "to",
  "q",
  "sort",
  "direction"
]);
const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function invalidField(field, message) {
  throw validationError(message, { field });
}

function readSingleValue(query, field) {
  const value = query[field];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    invalidField(field, `${field} must appear once as a string.`);
  }
  return value;
}

function parsePositiveInteger(query, field, fallback, maximum) {
  const value = readSingleValue(query, field);
  if (value === undefined) {
    return fallback;
  }
  if (!/^[1-9]\d*$/.test(value)) {
    invalidField(field, `${field} must be a positive integer.`);
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    invalidField(field, `${field} must not exceed ${maximum}.`);
  }
  return parsed;
}

function parseIsoDateTime(query, field) {
  const value = readSingleValue(query, field);
  if (value === undefined) {
    return undefined;
  }

  const match = ISO_DATE_TIME.exec(value);
  if (!match) {
    invalidField(field, `${field} must be an ISO-8601 date-time with a timezone.`);
  }
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, timezone] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1
    || calendarDate.getUTCFullYear() !== year
    || calendarDate.getUTCMonth() !== month - 1
    || calendarDate.getUTCDate() !== day
    || hour > 23
    || minute > 59
    || second > 59
  ) {
    invalidField(field, `${field} is not a valid date-time.`);
  }
  if (timezone !== "Z") {
    const [, offsetHour, offsetMinute] = /[+-](\d{2}):(\d{2})$/.exec(timezone);
    if (Number(offsetHour) > 23 || Number(offsetMinute) > 59) {
      invalidField(field, `${field} has an invalid timezone offset.`);
    }
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    invalidField(field, `${field} is not a valid date-time.`);
  }
  return date;
}

function parseHotItemQuery(query) {
  const unknownFields = Object.keys(query).filter((field) => !ALLOWED_QUERY_FIELDS.has(field));
  if (unknownFields.length > 0) {
    invalidField(unknownFields[0], `Unsupported query parameter: ${unknownFields[0]}.`);
  }

  const page = parsePositiveInteger(query, "page", 1, Number.MAX_SAFE_INTEGER);
  const pageSize = parsePositiveInteger(query, "pageSize", 20, 100);
  if ((page - 1) * pageSize > Number.MAX_SAFE_INTEGER) {
    invalidField("page", "page and pageSize exceed the supported offset range.");
  }

  const keywordIdValue = readSingleValue(query, "keywordId");
  const keywordId = keywordIdValue?.trim();
  if (keywordIdValue !== undefined && (!keywordId || Array.from(keywordId).length > 128)) {
    invalidField("keywordId", "keywordId must contain 1 to 128 characters.");
  }

  const source = readSingleValue(query, "source");
  if (source !== undefined && !SOURCE_NAMES.includes(source)) {
    invalidField("source", "source is not a supported data source.");
  }

  const importance = readSingleValue(query, "importance");
  if (importance !== undefined && !IMPORTANCE_VALUES.has(importance)) {
    invalidField("importance", "importance is not a supported level.");
  }

  const from = parseIsoDateTime(query, "from");
  const to = parseIsoDateTime(query, "to");
  if (from && to && from.getTime() > to.getTime()) {
    invalidField("from", "from must not be later than to.");
  }

  const qValue = readSingleValue(query, "q");
  const q = qValue?.trim();
  if (q !== undefined && Array.from(q).length > 100) {
    invalidField("q", "q must not exceed 100 characters.");
  }

  const sort = readSingleValue(query, "sort");
  if (sort !== undefined && !SORT_VALUES.has(sort)) {
    invalidField("sort", "sort is not a supported field.");
  }

  const direction = readSingleValue(query, "direction");
  if (direction !== undefined && !DIRECTIONS.has(direction)) {
    invalidField("direction", "direction must be asc or desc.");
  }

  return {
    page,
    pageSize,
    keywordId,
    source,
    importance,
    from,
    to,
    q: q || undefined,
    sort,
    direction
  };
}

export function createHotItemsRouter(prisma) {
  const router = Router();

  router.get("/", async (request, response) => {
    response.json(await listHotItems(prisma, parseHotItemQuery(request.query)));
  });

  router.get("/:id", async (request, response) => {
    response.json({ data: await getHotItem(prisma, request.params.id) });
  });

  return router;
}

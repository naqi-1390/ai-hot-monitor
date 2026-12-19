import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createApp } from "../src/app.js";
import { ApiError } from "../src/lib/api-error.js";
import {
  createHotspotNotification,
  listNotifications,
  markAllNotificationsRead,
  setNotificationRead
} from "../src/services/notifications.js";

function makeHotspot(overrides = {}) {
  return {
    id: "item-1",
    processingStatus: "hotspot",
    isAuthentic: true,
    relevanceScore: 82,
    importance: "urgent",
    source: "hackernews",
    title: "AI 新闻",
    content: "正文",
    url: "https://example.test/article",
    author: "author",
    publishedAt: new Date("2026-12-19T10:00:00Z"),
    fetchedAt: new Date("2026-12-19T11:00:00Z"),
    freshnessStatus: "within_window",
    keywordMentioned: true,
    summaryZh: "摘要",
    analysisReason: "理由",
    matches: [{ matchedTerm: "AI", matchedAt: new Date("2026-12-19T11:00:00Z") }],
    ...overrides
  };
}

function createNotificationPrisma({
  existing = [],
  createError = null,
  contentItems = new Map()
} = {}) {
  const rows = new Map(existing.map((row) => [row.id, row]));
  const calls = { create: [], findMany: [], count: [], update: [], updateMany: [] };
  const prisma = {
    notification: {
      create: async (args) => {
        calls.create.push(args);
        if (createError) {
          throw createError;
        }
        const contentItem = contentItems.get(args.data.contentItemId)
          ?? makeHotspot({ id: args.data.contentItemId });
        const row = {
          id: "notice-1",
          contentItemId: args.data.contentItemId,
          createdAt: new Date("2026-12-19T11:01:00Z"),
          readAt: null,
          contentItem
        };
        rows.set(row.id, row);
        return row;
      },
      findMany: async (args) => {
        calls.findMany.push(args);
        return [...rows.values()]
          .filter((row) => args.where.readAt === undefined || row.readAt === null)
          .sort((left, right) => right.createdAt - left.createdAt)
          .slice(args.skip, args.skip + args.take)
          .map((row) => row);
      },
      count: async ({ where }) => {
        calls.count.push(where);
        return [...rows.values()].filter((row) => (
          where.readAt === undefined || row.readAt === null
        )).length;
      },
      update: async ({ where, data }) => {
        calls.update.push({ where, data });
        const row = rows.get(where.id);
        if (!row) {
          throw Object.assign(new Error("not found"), { code: "P2025" });
        }
        Object.assign(row, data);
        return {
          id: row.id,
          contentItemId: row.contentItemId,
          readAt: row.readAt
        };
      },
      updateMany: async ({ where, data }) => {
        calls.updateMany.push({ where, data });
        let count = 0;
        for (const row of rows.values()) {
          if (where.readAt === null && row.readAt === null) {
            Object.assign(row, data);
            count += 1;
          }
        }
        return { count };
      }
    }
  };
  return { prisma, rows, calls };
}

async function withServer(prisma, callback) {
  const server = createServer(createApp(prisma));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    return await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("urgent/high hotspots create one notification and emit only after persistence", async () => {
  for (const importance of ["urgent", "high"]) {
    const item = makeHotspot({ id: `item-${importance}`, importance });
    const { prisma, calls, rows } = createNotificationPrisma({
      contentItems: new Map([[item.id, item]])
    });
    const order = [];
    const result = await createHotspotNotification(
      prisma,
      item,
      { emit: (event, payload) => order.push({ event, payload, persisted: rows.has("notice-1") }) }
    );

    assert.equal(result.created, true);
    assert.equal(order.length, 1);
    assert.deepEqual(order[0], {
      event: "hotspot:new",
      payload: {
        notificationId: "notice-1",
        item: {
          id: `item-${importance}`,
          source: "hackernews",
          title: "AI 新闻",
          content: "正文",
          url: "https://example.test/article",
          author: "author",
          publishedAt: "2026-12-19T10:00:00.000Z",
          fetchedAt: "2026-12-19T11:00:00.000Z",
          freshnessStatus: "within_window",
          matchedKeywords: ["AI"],
          isAuthentic: true,
          keywordMentioned: true,
          relevanceScore: 82,
          importance,
          summaryZh: "摘要",
          analysisReason: "理由"
        }
      },
      persisted: true
    });
    assert.equal(calls.create[0].data.contentItemId, `item-${importance}`);
    assert.equal(calls.create[0].select.contentItem.select.rawPayloadJson, undefined);
  }
});

test("medium and low hotspots do not create or emit notifications", async () => {
  for (const importance of ["medium", "low"]) {
    const { prisma, calls } = createNotificationPrisma();
    let emitted = false;
    const result = await createHotspotNotification(
      prisma,
      makeHotspot({ importance }),
      { emit: () => { emitted = true; } }
    );
    assert.deepEqual(result, { created: false, reason: "not_eligible" });
    assert.equal(calls.create.length, 0);
    assert.equal(emitted, false);
  }
});

test("P2002 is idempotent: existing notification readAt remains unchanged and no event is sent", async () => {
  const readAt = new Date("2026-12-19T12:00:00Z");
  const uniqueError = Object.assign(new Error("unique"), { code: "P2002" });
  const { prisma, calls, rows } = createNotificationPrisma({
    existing: [{
      id: "existing",
      contentItemId: "item-1",
      createdAt: new Date("2026-12-19T11:00:00Z"),
      readAt
    }],
    createError: uniqueError
  });
  let emitted = false;
  const result = await createHotspotNotification(prisma, makeHotspot(), {
    emit: () => { emitted = true; }
  });

  assert.deepEqual(result, { created: false, reason: "already_exists" });
  assert.equal(calls.create.length, 1);
  assert.equal(calls.update.length, 0);
  assert.equal(rows.get("existing").readAt, readAt);
  assert.equal(emitted, false);
});

test("notification write failures are logged and do not throw or emit", async () => {
  const { prisma } = createNotificationPrisma({
    createError: new Error("database unavailable")
  });
  const errors = [];
  let emitted = false;
  const result = await createHotspotNotification(prisma, makeHotspot(), {
    emit: () => { emitted = true; },
    logger: { error: (...args) => errors.push(args) }
  });

  assert.deepEqual(result, { created: false, reason: "write_failed" });
  assert.equal(errors.length, 1);
  assert.match(errors[0][0], /item-1/);
  assert.equal(emitted, false);
});

test("notification list filters unread, returns total unread count, and marks one/all idempotently", async () => {
  const readAt = new Date("2026-12-19T11:30:00Z");
  const { prisma, calls } = createNotificationPrisma({
    existing: [
      {
        id: "unread",
        contentItemId: "item-unread",
        createdAt: new Date("2026-12-19T11:00:00Z"),
        readAt: null,
        contentItem: makeHotspot({ id: "item-unread" })
      },
      {
        id: "read",
        contentItemId: "item-read",
        createdAt: new Date("2026-12-19T10:00:00Z"),
        readAt,
        contentItem: makeHotspot({ id: "item-read" })
      }
    ]
  });
  const result = await listNotifications(prisma, { unreadOnly: true });

  assert.deepEqual(result.meta, { page: 1, pageSize: 10, total: 1, unreadCount: 1 });
  assert.equal(result.data[0].id, "unread");
  assert.deepEqual(calls.findMany[0].where, { readAt: null });
  assert.equal(calls.findMany[0].select.contentItem.select.rawPayloadJson, undefined);

  const marked = await setNotificationRead(prisma, "unread", true);
  assert.equal(marked.isRead, true);
  assert.equal(typeof marked.readAt, "string");
  const unmarked = await setNotificationRead(prisma, "unread", false);
  assert.equal(unmarked.isRead, false);
  assert.equal(unmarked.readAt, null);

  const allRead = await markAllNotificationsRead(prisma);
  assert.equal(allRead.updatedCount, 1);
  assert.deepEqual(calls.updateMany[0].where, { readAt: null });
  assert.equal((await markAllNotificationsRead(prisma)).updatedCount, 0);
  await assert.rejects(setNotificationRead(prisma, "missing", true), (error) => (
    error instanceof ApiError && error.status === 404 && error.code === "NOT_FOUND"
  ));
});

test("read-all route precedes the id route and validates optional empty object bodies", async () => {
  const { prisma, calls } = createNotificationPrisma();
  await withServer(prisma, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/notifications/read-all`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.updatedCount, 0);
    assert.equal(calls.updateMany.length, 1);
    assert.equal(calls.update.length, 0);

    for (const body of ["[]", "null", "{\"unknown\":true}"]) {
      const invalid = await fetch(`${baseUrl}/api/notifications/read-all`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body
      });
      assert.equal(invalid.status, 400);
      assert.equal((await invalid.json()).error.code, "VALIDATION_ERROR");
    }

    const noBody = await fetch(`${baseUrl}/api/notifications/read-all`, { method: "PATCH" });
    assert.equal(noBody.status, 200);

    const badRead = await fetch(`${baseUrl}/api/notifications/notice-1`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{\"read\":\"yes\"}"
    });
    assert.equal(badRead.status, 400);
  });
});

test("notification list and read toggle routes return the documented envelopes", async () => {
  const { prisma } = createNotificationPrisma({
    existing: [{
      id: "notice-1",
      contentItemId: "item-1",
      createdAt: new Date("2026-12-19T11:00:00Z"),
      readAt: null,
      contentItem: makeHotspot()
    }]
  });
  await withServer(prisma, async (baseUrl) => {
    const listResponse = await fetch(`${baseUrl}/api/notifications`);
    const listBody = await listResponse.json();
    assert.equal(listResponse.status, 200);
    assert.deepEqual(listBody.meta, {
      page: 1,
      pageSize: 10,
      total: 1,
      unreadCount: 1
    });
    assert.equal(listBody.data[0].item.title, "AI 新闻");
    assert.equal(Object.hasOwn(listBody.data[0], "rawPayloadJson"), false);

    const marked = await fetch(`${baseUrl}/api/notifications/notice-1`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{\"read\":true}"
    });
    const markedBody = await marked.json();
    assert.equal(marked.status, 200);
    assert.equal(markedBody.data.isRead, true);

    const unmarked = await fetch(`${baseUrl}/api/notifications/notice-1`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{\"read\":false}"
    });
    assert.equal((await unmarked.json()).data.isRead, false);

    const invalidQuery = await fetch(`${baseUrl}/api/notifications?unknown=1`);
    assert.equal(invalidQuery.status, 400);
    assert.equal((await invalidQuery.json()).error.code, "VALIDATION_ERROR");
  });
});

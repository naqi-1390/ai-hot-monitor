import { notFound } from "../lib/api-error.js";
import { mapHotItem } from "./hot-items.js";

const NOTIFICATION_ITEM_SELECT = {
  id: true,
  source: true,
  title: true,
  content: true,
  url: true,
  author: true,
  publishedAt: true,
  fetchedAt: true,
  freshnessStatus: true,
  isAuthentic: true,
  keywordMentioned: true,
  relevanceScore: true,
  importance: true,
  summaryZh: true,
  analysisReason: true,
  matches: {
    select: {
      matchedTerm: true,
      matchedAt: true
    },
    orderBy: [{ matchedAt: "asc" }, { id: "asc" }]
  }
};

function toIsoString(value) {
  return value instanceof Date ? value.toISOString() : value;
}

function mapNotification(notification) {
  return {
    id: notification.id,
    contentItemId: notification.contentItemId,
    createdAt: toIsoString(notification.createdAt),
    readAt: notification.readAt ? toIsoString(notification.readAt) : null,
    item: {
      id: notification.contentItem.id,
      title: notification.contentItem.title,
      source: notification.contentItem.source,
      importance: notification.contentItem.importance,
      summaryZh: notification.contentItem.summaryZh
    }
  };
}

export async function createHotspotNotification(prisma, item, {
  emit = () => {},
  logger = console
} = {}) {
  if (
    item.processingStatus !== "hotspot"
    || item.isAuthentic !== true
    || !(item.relevanceScore >= 50)
    || !["urgent", "high"].includes(item.importance)
  ) {
    return { created: false, reason: "not_eligible" };
  }

  let notification;
  try {
    notification = await prisma.notification.create({
      data: { contentItemId: item.id },
      select: {
        id: true,
        contentItemId: true,
        createdAt: true,
        contentItem: { select: NOTIFICATION_ITEM_SELECT }
      }
    });
  } catch (error) {
    if (error?.code === "P2002") {
      return { created: false, reason: "already_exists" };
    }
    logger.error(`Notification write failed for ContentItem ${item.id}.`, error);
    return { created: false, reason: "write_failed" };
  }

  try {
    emit("hotspot:new", {
      notificationId: notification.id,
      item: mapHotItem(notification.contentItem)
    });
  } catch (error) {
    logger.error(`Hotspot event emission failed for ContentItem ${item.id}.`, error);
  }

  return { created: true, notification };
}

export async function listNotifications(prisma, {
  page = 1,
  pageSize = 10,
  unreadOnly = false
} = {}) {
  const where = unreadOnly ? { readAt: null } : {};
  const [notifications, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        contentItemId: true,
        createdAt: true,
        readAt: true,
        contentItem: {
          select: {
            id: true,
            title: true,
            source: true,
            importance: true,
            summaryZh: true
          }
        }
      }
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { readAt: null } })
  ]);

  return {
    data: notifications.map(mapNotification),
    meta: { page, pageSize, total, unreadCount }
  };
}

export async function setNotificationRead(prisma, id, read) {
  try {
    const notification = await prisma.notification.update({
      where: { id },
      data: { readAt: read ? new Date() : null },
      select: { id: true, contentItemId: true, readAt: true }
    });
    return {
      ...notification,
      readAt: notification.readAt ? toIsoString(notification.readAt) : null,
      isRead: notification.readAt !== null
    };
  } catch (error) {
    if (error?.code === "P2025") {
      throw notFound("Notification");
    }
    throw error;
  }
}

export async function markAllNotificationsRead(prisma) {
  const readAt = new Date();
  const result = await prisma.notification.updateMany({
    where: { readAt: null },
    data: { readAt }
  });
  return { updatedCount: result.count, readAt: readAt.toISOString() };
}

const SOURCE_LABELS = {
  twitter: "Twitter / X",
  bing: "Bing 新闻",
  hackernews: "Hacker News",
  baidu: "百度",
  bilibili: "哔哩哔哩",
  weibo: "微博"
};

const IMPORTANCE_LABELS = {
  urgent: "紧急",
  high: "高",
  medium: "中",
  low: "低"
};

const STATUS_LABELS = {
  queued: "排队中",
  running: "运行中",
  succeeded: "成功",
  partial: "部分完成",
  failed: "失败",
  pending: "等待中",
  empty: "无新数据",
  skipped: "已跳过"
};

export function sourceLabel(source) {
  return SOURCE_LABELS[source] ?? "未知来源";
}

export function importanceLabel(importance) {
  return IMPORTANCE_LABELS[importance] ?? "未标注";
}

export function statusLabel(status) {
  return STATUS_LABELS[status] ?? "未知状态";
}

export function freshnessLabel(status) {
  if (status === "within_window") {
    return "7 日内";
  }
  if (status === "outdated") {
    return "超过 7 日";
  }
  return "时间未知";
}

export function safeExternalUrl(value) {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export function formatDateTime(value) {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export function parseErrorSummary(value) {
  if (typeof value !== "string" || value.trim() === "") {
    return "";
  }
  const entries = value.split(";").map((part) => part.trim());
  if (entries.every((entry) => /^[A-Z0-9_]{1,100}:\d+$/.test(entry))) {
    return entries.join(" · ");
  }
  return "存在异常，请查看来源详情";
}

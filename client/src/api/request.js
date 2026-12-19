export class ApiRequestError extends Error {
  constructor({ status = 0, code = "NETWORK_ERROR", message, details }) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const FIELD_LABELS = {
  term: "关键词",
  enabled: "启用状态",
  expansionEnabled: "关键词扩展",
  expansionCacheTtlHours: "扩展缓存时长",
  keywordIds: "任务关键词",
  source: "来源",
  importance: "重要性",
  from: "开始时间",
  to: "结束时间",
  q: "搜索词",
  page: "页码",
  pageSize: "每页条数",
  sort: "排序字段",
  direction: "排序方向",
  range: "统计范围"
};

function inferValidationDetails(message, details) {
  if (details?.field || Array.isArray(details?.fields) || typeof message !== "string") {
    return details;
  }
  const field = Object.keys(FIELD_LABELS).find((candidate) => message.includes(candidate));
  return field ? { field } : details;
}

function friendlyErrorMessage(status, code, details) {
  if (code === "KEYWORD_EXISTS") {
    return "该关键词已存在，请更换关键词。";
  }
  if (code === "RUN_ALREADY_ACTIVE") {
    return "已有采集任务正在排队或运行，请查看当前任务。";
  }
  if (code === "NO_ENABLED_KEYWORDS") {
    return "当前没有启用的关键词，请先启用至少一个关键词。";
  }
  if (code === "INVALID_KEYWORDS") {
    return "所选关键词已失效或未启用，请刷新后重新选择。";
  }
  if (code === "NOT_FOUND") {
    return "没有找到对应的记录，或该记录已不再有效。";
  }
  if (code === "VALIDATION_ERROR") {
    if (details?.field && FIELD_LABELS[details.field]) {
      return `“${FIELD_LABELS[details.field]}”输入无效，请检查后重试。`;
    }
    if (details?.fields?.length) {
      return "表单包含不支持的字段，请检查后重试。";
    }
    return "提交的信息不符合要求，请检查后重试。";
  }
  if (status >= 500) {
    return "服务暂时遇到问题，请稍后重试。";
  }
  return `请求未能完成（${status}），请稍后重试。`;
}

export async function request(path, {
  method = "GET",
  body,
  signal,
  fetchImpl = globalThis.fetch
} = {}) {
  let response;
  try {
    response = await fetchImpl(path, {
      method,
      signal,
      ...(body === undefined
        ? {}
        : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        })
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw error;
    }
    throw new ApiRequestError({
      message: "无法连接服务，请确认后端已启动后重试。"
    });
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const error = payload?.error;
    const code = typeof error?.code === "string" ? error.code : "HTTP_ERROR";
    const details = inferValidationDetails(error?.message, error?.details);
    throw new ApiRequestError({
      status: response.status,
      code,
      message: friendlyErrorMessage(response.status, code, details),
      details
    });
  }
  if (!payload || !Object.hasOwn(payload, "data")) {
    throw new ApiRequestError({
      status: response.status,
      code: "INVALID_RESPONSE",
      message: "服务返回的数据格式无效，请稍后重试。"
    });
  }

  return {
    data: payload.data,
    ...(Object.hasOwn(payload, "meta") ? { meta: payload.meta } : {})
  };
}

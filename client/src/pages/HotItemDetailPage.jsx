import { useEffect, useState } from "react";
import { getHotItem } from "../api/hotItems.js";
import { EmptyState, ErrorState, LoadingState } from "../components/AsyncState.jsx";
import { ImportanceBadge } from "../components/StatusBadge.jsx";
import {
  formatDateTime,
  freshnessLabel,
  importanceLabel,
  safeExternalUrl,
  sourceLabel
} from "../lib/presentation.js";

export default function HotItemDetailPage({ id, returnTo, navigate }) {
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError(null);
    getHotItem(id, { signal: controller.signal })
      .then((result) => {
        if (active) {
          setItem(result);
          setLoading(false);
        }
      })
      .catch((requestError) => {
        if (active && requestError.name !== "AbortError") {
          setError(requestError);
          setLoading(false);
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [id, refreshKey]);

  function backToList() {
    const destination = returnTo?.startsWith("/hot/items") ? `#${returnTo}` : "#/hot/items";
    navigate(destination);
  }

  if (loading) {
    return <LoadingState label="正在加载热点详情…" />;
  }
  if (error?.status === 404) {
    return (
      <div className="space-y-4">
        <button type="button" className="button-secondary" onClick={backToList}>← 返回热点列表</button>
        <EmptyState title="热点不存在或已不再有效" description="该条目可能已被移除，或不再符合热点条件。" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="space-y-4">
        <button type="button" className="button-secondary" onClick={backToList}>← 返回热点列表</button>
        <ErrorState error={error} onRetry={() => setRefreshKey((key) => key + 1)} />
      </div>
    );
  }
  if (!item) {
    return <EmptyState title="没有可显示的热点" action={<button className="button-secondary" type="button" onClick={backToList}>返回列表</button>} />;
  }

  const externalUrl = safeExternalUrl(item.url);
  return (
    <div className="space-y-5">
      <button type="button" className="button-quiet" onClick={backToList}>← 返回热点列表</button>
      <article className="surface-card">
        <div className="flex flex-wrap items-center gap-2">
          <span className="source-label">{sourceLabel(item.source)}</span>
          <ImportanceBadge value={item.importance} label={importanceLabel(item.importance)} />
          <span className="text-sm text-slate-500">{freshnessLabel(item.freshnessStatus)}</span>
        </div>
        <h1 className="mt-4 text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">{item.title}</h1>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-500">
          <span>发布时间：{item.publishedAt ? formatDateTime(item.publishedAt) : "时间未知"}</span>
          <span>采集时间：{formatDateTime(item.fetchedAt)}</span>
          {item.author && <span>作者：{item.author}</span>}
          {externalUrl && (
            <a href={externalUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-700 underline">
              打开原始来源
            </a>
          )}
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <div className="stat-tile">
            <dt>相关性分数</dt>
            <dd>{item.relevanceScore ?? "—"} / 100</dd>
          </div>
          <div className="stat-tile">
            <dt>真实性辅助信号</dt>
            <dd className="text-sm">
              {item.isAuthentic === true ? "模型判断为较可信" : item.isAuthentic === false ? "模型判断为存疑" : "暂无判断"}
            </dd>
            <p className="mt-1 text-xs text-slate-500">模型辅助判断，不构成事实核验</p>
          </div>
          <div className="stat-tile">
            <dt>标题关键词锚点</dt>
            <dd className="text-sm">{item.keywordMentioned ? "标题命中" : "标题未命中"}</dd>
          </div>
          <div className="stat-tile">
            <dt>时间记录</dt>
            <dd className="text-sm">分析 {formatDateTime(item.analyzedAt)}</dd>
            <p className="mt-1 text-xs text-slate-500">关键词匹配 {formatDateTime(item.matchedAt)}</p>
          </div>
        </div>

        <section className="mt-6 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 sm:p-5">
          <h2 className="font-semibold text-indigo-950">AI 生成摘要</h2>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-slate-800">
            {item.summaryZh || "暂无摘要"}
          </p>
        </section>
        <section className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
          <h2 className="font-semibold text-slate-900">AI 判断理由</h2>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">
            {item.analysisReason || "暂无判断理由"}
          </p>
        </section>

        <section className="mt-5">
          <h2 className="text-sm font-semibold text-slate-700">匹配关键词</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {item.matchedKeywords?.length
              ? item.matchedKeywords.map((keyword) => <span className="keyword-chip" key={keyword}>{keyword}</span>)
              : <span className="text-sm text-slate-500">没有匹配词记录</span>}
          </div>
        </section>

        <section className="mt-6 border-t border-slate-200 pt-5">
          <h2 className="font-semibold">来源正文</h2>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">
            {item.content || "来源未提供正文内容。"}
          </p>
        </section>
      </article>
    </div>
  );
}

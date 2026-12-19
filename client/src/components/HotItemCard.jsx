import { ImportanceBadge } from "./StatusBadge.jsx";
import {
  formatDateTime,
  freshnessLabel,
  importanceLabel,
  safeExternalUrl,
  sourceLabel
} from "../lib/presentation.js";

export default function HotItemCard({ item, onOpen }) {
  const externalUrl = safeExternalUrl(item.url);

  return (
    <article className="surface-card transition-shadow hover:shadow-md">
      <div className="flex flex-wrap items-center gap-2">
        <span className="source-label">{sourceLabel(item.source)}</span>
        <ImportanceBadge value={item.importance} label={importanceLabel(item.importance)} />
        <span className="ml-auto text-xs text-slate-500">
          {item.relevanceScore ?? "—"} 分相关性
        </span>
      </div>
      <button
        type="button"
        className="mt-3 block text-left text-lg font-semibold leading-7 text-slate-900 hover:text-indigo-800 focus-visible:outline-indigo-700"
        onClick={() => onOpen(item.id)}
      >
        {item.title}
      </button>
      {item.summaryZh && (
        <p className="mt-2 text-sm leading-6 text-slate-700">
          <span className="font-medium text-slate-500">AI 生成摘要：</span>
          {item.summaryZh}
        </p>
      )}
      {item.content && (
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
          {item.content}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {item.matchedKeywords?.length > 0
          ? item.matchedKeywords.map((keyword) => (
            <span key={keyword} className="keyword-chip">{keyword}</span>
          ))
          : <span className="text-xs text-slate-500">无匹配词记录</span>}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
        <span>{item.publishedAt ? formatDateTime(item.publishedAt) : freshnessLabel("unknown")}</span>
        {externalUrl && (
          <a
            href={externalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-indigo-700 underline decoration-indigo-200 underline-offset-2 hover:text-indigo-900"
          >
            打开来源
          </a>
        )}
      </div>
    </article>
  );
}

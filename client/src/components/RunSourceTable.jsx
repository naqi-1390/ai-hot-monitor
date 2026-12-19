import { formatDateTime, sourceLabel, statusLabel } from "../lib/presentation.js";
import { StatusBadge } from "./StatusBadge.jsx";

export default function RunSourceTable({ sources = [] }) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="divide-y divide-slate-100">
        {sources.map((source) => (
          <article key={source.id} className="grid gap-3 p-4 lg:grid-cols-[1.2fr_2fr_2fr] lg:items-start">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">{sourceLabel(source.source)}</h3>
              <StatusBadge value={source.status} label={statusLabel(source.status)} />
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
              <div><dt className="data-label">抓取</dt><dd>{source.fetchedCount ?? 0}</dd></div>
              <div><dt className="data-label">重复</dt><dd>{source.duplicateCount ?? 0}</dd></div>
              <div><dt className="data-label">匹配</dt><dd>{source.matchedCount ?? 0}</dd></div>
              <div><dt className="data-label">分析</dt><dd>{source.analyzedCount ?? 0}</dd></div>
              <div><dt className="data-label">接受</dt><dd>{source.acceptedCount ?? 0}</dd></div>
              <div><dt className="data-label">结束</dt><dd>{formatDateTime(source.finishedAt)}</dd></div>
            </dl>
            {(source.errorCode || source.errorMessage) && (
              <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-900">
                {source.errorCode && <p className="font-semibold">{source.errorCode}</p>}
                {source.errorMessage && <p className="mt-1 break-words leading-5">{source.errorMessage}</p>}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}

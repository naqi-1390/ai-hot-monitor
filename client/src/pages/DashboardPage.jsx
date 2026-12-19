import { useEffect, useState } from "react";
import { getDashboardSummary } from "../api/dashboard.js";
import { ErrorState, LoadingState } from "../components/AsyncState.jsx";
import { StatusBadge } from "../components/StatusBadge.jsx";
import { formatDateTime, parseErrorSummary, statusLabel } from "../lib/presentation.js";
import { routeHash } from "../lib/router.js";

function MetricCard({ label, value, note, tone = "indigo" }) {
  const tones = {
    indigo: "bg-indigo-50 text-indigo-800",
    rose: "bg-rose-50 text-rose-800",
    amber: "bg-amber-50 text-amber-900",
    emerald: "bg-emerald-50 text-emerald-800"
  };
  return (
    <article className="surface-card">
      <div className={`inline-flex rounded-lg px-2.5 py-1 text-xs font-semibold ${tones[tone]}`}>
        {label}
      </div>
      <p className="mt-4 text-3xl font-semibold tracking-tight text-slate-950">{value ?? "—"}</p>
      <p className="mt-1 text-sm text-slate-500">{note}</p>
    </article>
  );
}

export default function DashboardPage({ range, navigate, socket, reconnectVersion }) {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError(null);
    getDashboardSummary(range, { signal: controller.signal })
      .then((result) => {
        if (active) {
          setSummary(result);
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
  }, [range, refreshKey]);

  useEffect(() => {
    if (!socket) {
      return undefined;
    }
    const refresh = () => setRefreshKey((key) => key + 1);
    socket.on("hotspot:new", refresh);
    return () => socket.off("hotspot:new", refresh);
  }, [socket]);

  useEffect(() => {
    if (reconnectVersion > 0) {
      setRefreshKey((key) => key + 1);
    }
  }, [reconnectVersion]);

  function changeRange(nextRange) {
    navigate(routeHash("/dashboard", nextRange === "today" ? {} : { range: nextRange }));
  }

  return (
    <div className="space-y-6">
      <section className="page-heading">
        <div>
          <p className="eyebrow">概览</p>
          <h1 className="page-title">热点仪表盘</h1>
          <p className="page-description">查看近期分析结果与采集任务状态。</p>
        </div>
        <div className="segmented-control" role="group" aria-label="统计时间范围">
          {[
            { value: "today", label: "今日" },
            { value: "7d", label: "近 7 日" }
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={range === option.value}
              className={range === option.value ? "segment-active" : "segment"}
              onClick={() => changeRange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>

      {error && <ErrorState error={error} onRetry={() => setRefreshKey((key) => key + 1)} />}
      {loading ? (
        <LoadingState label="正在加载仪表盘…" />
      ) : !error && summary && (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="热点统计">
            <MetricCard label="累计热点" value={summary.totalHotItems} note="全时段有效热点" tone="indigo" />
            <MetricCard
              label={range === "today" ? "今日新增" : "近 7 日新增"}
              value={summary.todayNewItems}
              note="按分析完成时间统计"
              tone="emerald"
            />
            <MetricCard
              label={range === "today" ? "今日紧急" : "近 7 日紧急"}
              value={summary.urgentCount}
              note="紧急等级热点"
              tone="rose"
            />
            <MetricCard label="启用关键词" value={summary.enabledKeywordCount} note="未软删除且已启用" tone="amber" />
          </section>

          <section className="surface-card">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="eyebrow">最近一次执行</p>
                <h2 className="mt-1 text-xl font-semibold">采集任务</h2>
              </div>
              <button type="button" className="button-secondary" onClick={() => navigate("#/collection-runs")}>
                查看全部任务
              </button>
            </div>
            {summary.latestRun ? (
              <div className="mt-5">
                <div className="flex flex-wrap items-center gap-3">
                  <StatusBadge
                    value={summary.latestRun.status}
                    label={statusLabel(summary.latestRun.status)}
                  />
                  <button
                    type="button"
                    className="font-semibold text-indigo-800 hover:underline"
                    onClick={() => navigate(`#/collection-runs/${encodeURIComponent(summary.latestRun.id)}`)}
                  >
                    {summary.latestRun.id}
                  </button>
                  <span className="text-sm text-slate-500">
                    开始于 {formatDateTime(summary.latestRun.startedAt)}
                  </span>
                </div>
                <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="stat-tile"><dt>候选条目</dt><dd>{summary.latestRun.candidateCount}</dd></div>
                  <div className="stat-tile"><dt>接受热点</dt><dd>{summary.latestRun.acceptedCount}</dd></div>
                  <div className="stat-tile"><dt>过滤条目</dt><dd>{summary.latestRun.filteredCount}</dd></div>
                  <div className="stat-tile"><dt>结束时间</dt><dd className="text-sm">{formatDateTime(summary.latestRun.finishedAt)}</dd></div>
                </dl>
                {summary.latestRun.errorSummary && (
                  <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    错误汇总：{parseErrorSummary(summary.latestRun.errorSummary)}
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center">
                <p className="font-medium text-slate-800">尚无采集任务</p>
                <p className="mt-1 text-sm text-slate-500">创建任务后，最新执行状态会显示在这里。</p>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

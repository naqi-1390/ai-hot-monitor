import { useEffect, useState } from "react";
import { getCollectionRun } from "../api/collectionRuns.js";
import { EmptyState, ErrorState, LoadingState } from "../components/AsyncState.jsx";
import RunSourceTable from "../components/RunSourceTable.jsx";
import { StatusBadge } from "../components/StatusBadge.jsx";
import { formatDateTime, parseErrorSummary, statusLabel } from "../lib/presentation.js";
import { isRunActive, POLL_INTERVAL_MS, shouldRetryPolling } from "../lib/polling.js";
import { isEventForRun, shouldPollRunDetail } from "../lib/realtime.js";

export default function CollectionRunDetailPage({
  id,
  navigate,
  socket,
  socketConnected,
  reconnectVersion
}) {
  const [run, setRun] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pollPaused, setPollPaused] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    let timer;
    let controller;
    let failures = 0;

    async function load(showLoading) {
      if (showLoading) {
        setLoading(true);
      }
      controller = new AbortController();
      try {
        const result = await getCollectionRun(id, { signal: controller.signal });
        if (!active) {
          return;
        }
        failures = 0;
        setRun(result);
        setError(null);
        setPollPaused(false);
        setLoading(false);
        if (shouldPollRunDetail(socketConnected, result.status)) {
          timer = setTimeout(() => load(false), POLL_INTERVAL_MS);
        }
      } catch (requestError) {
        if (!active || requestError.name === "AbortError") {
          return;
        }
        setError(requestError);
        setLoading(false);
        if (requestError.status === 404) {
          setPollPaused(true);
          return;
        }
        failures += 1;
        if (!shouldRetryPolling(failures)) {
          setPollPaused(true);
        } else {
          timer = setTimeout(() => load(false), POLL_INTERVAL_MS);
        }
      }
    }

    load(true);
    return () => {
      active = false;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [id, refreshKey, socketConnected, reconnectVersion]);

  useEffect(() => {
    if (!socket) {
      return undefined;
    }
    const refreshForThisRun = (payload) => {
      if (isEventForRun(payload, id)) {
        setRefreshKey((key) => key + 1);
      }
    };
    socket.on("collection:started", refreshForThisRun);
    socket.on("collection:source-updated", refreshForThisRun);
    socket.on("collection:completed", refreshForThisRun);
    return () => {
      socket.off("collection:started", refreshForThisRun);
      socket.off("collection:source-updated", refreshForThisRun);
      socket.off("collection:completed", refreshForThisRun);
    };
  }, [socket, id]);

  if (loading && !run) {
    return <LoadingState label="正在读取任务详情…" />;
  }
  if (error?.status === 404) {
    return (
      <div className="space-y-4">
        <button type="button" className="button-secondary" onClick={() => navigate("#/collection-runs")}>← 返回任务列表</button>
        <EmptyState title="任务不存在" description="任务可能已被移除，或链接不正确。" />
      </div>
    );
  }
  if (error && !run) {
    return (
      <div className="space-y-4">
        <button type="button" className="button-secondary" onClick={() => navigate("#/collection-runs")}>← 返回任务列表</button>
        <ErrorState error={error} onRetry={() => setRefreshKey((key) => key + 1)} />
      </div>
    );
  }
  if (!run) {
    return <EmptyState title="没有任务详情" />;
  }

  const isActive = isRunActive(run.status);
  return (
    <div className="space-y-5">
      <button type="button" className="button-quiet" onClick={() => navigate("#/collection-runs")}>← 返回任务列表</button>
      <section className="surface-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="eyebrow">任务详情</p>
            <h1 className="mt-1 break-all text-2xl font-semibold">{run.id}</h1>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge value={run.status} label={statusLabel(run.status)} />
            {isActive && <span className="text-xs text-slate-500">每 5 秒更新</span>}
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="stat-tile"><dt>创建时间</dt><dd className="text-sm">{formatDateTime(run.createdAt)}</dd></div>
          <div className="stat-tile"><dt>开始时间</dt><dd className="text-sm">{formatDateTime(run.startedAt)}</dd></div>
          <div className="stat-tile"><dt>结束时间</dt><dd className="text-sm">{formatDateTime(run.finishedAt)}</dd></div>
          <div className="stat-tile"><dt>候选条目</dt><dd>{run.candidateCount ?? 0}</dd></div>
          <div className="stat-tile"><dt>接受 / 过滤</dt><dd>{run.acceptedCount ?? 0} / {run.filteredCount ?? 0}</dd></div>
        </div>
        {run.keywords?.length > 0 && (
          <div className="mt-5">
            <h2 className="text-sm font-semibold text-slate-700">任务关键词快照</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {run.keywords.map((keyword) => <span className="keyword-chip" key={keyword.id}>{keyword.term}</span>)}
            </div>
          </div>
        )}
        {run.errorSummary && (
          <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            错误汇总：{parseErrorSummary(run.errorSummary)}
          </p>
        )}
        {error && (
          <p className="form-alert mt-4" role="alert">
            刷新失败：{error.message} {pollPaused ? "自动轮询已暂停，请手动刷新。" : "将稍后重试。"}
          </p>
        )}
        {pollPaused && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>自动刷新已停止（任务已结束或连续失败 3 次）。</span>
            <button type="button" className="button-small" onClick={() => setRefreshKey((key) => key + 1)}>
              手动刷新
            </button>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div>
          <p className="eyebrow">逐源状态</p>
          <h2 className="text-xl font-semibold">六个来源</h2>
        </div>
        <RunSourceTable sources={run.sources ?? []} />
      </section>
    </div>
  );
}

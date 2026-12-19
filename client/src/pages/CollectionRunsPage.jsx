import { useEffect, useState } from "react";
import { createCollectionRun, getCollectionRuns } from "../api/collectionRuns.js";
import { getKeywords } from "../api/keywords.js";
import { EmptyState, ErrorState, LoadingState } from "../components/AsyncState.jsx";
import CollectionRunForm from "../components/CollectionRunForm.jsx";
import Pagination from "../components/Pagination.jsx";
import { StatusBadge } from "../components/StatusBadge.jsx";
import { formatDateTime, parseErrorSummary, statusLabel } from "../lib/presentation.js";
import { POLL_INTERVAL_MS, shouldRetryPolling } from "../lib/polling.js";
import { routeHash } from "../lib/router.js";
import { viewExistingCollectionRuns } from "../lib/collection-run-navigation.js";
import { shouldPollRunList } from "../lib/realtime.js";

const RUN_STATUSES = ["queued", "running", "succeeded", "partial", "failed"];

export default function CollectionRunsPage({
  navigate,
  socket,
  socketConnected,
  reconnectVersion
}) {
  const [runs, setRuns] = useState([]);
  const [meta, setMeta] = useState({ page: 1, pageSize: 20, total: 0 });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pollPaused, setPollPaused] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showForm, setShowForm] = useState(false);
  const [availableKeywords, setAvailableKeywords] = useState([]);
  const [keywordsLoading, setKeywordsLoading] = useState(false);
  const [keywordsError, setKeywordsError] = useState(null);
  const [keywordRefreshKey, setKeywordRefreshKey] = useState(0);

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
        const result = await getCollectionRuns({
          page,
          pageSize,
          ...(statusFilter ? { status: statusFilter } : {})
        }, { signal: controller.signal });
        if (!active) {
          return;
        }
        failures = 0;
        setRuns(result.data);
        setMeta(result.meta);
        setError(null);
        setPollPaused(false);
        setLoading(false);
        if (shouldPollRunList(socketConnected)) {
          timer = setTimeout(() => load(false), POLL_INTERVAL_MS);
        }
      } catch (requestError) {
        if (!active || requestError.name === "AbortError") {
          return;
        }
        failures += 1;
        setError(requestError);
        setLoading(false);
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
  }, [page, pageSize, statusFilter, refreshKey, socketConnected, reconnectVersion]);

  useEffect(() => {
    if (!socket) {
      return undefined;
    }
    const refresh = () => setRefreshKey((key) => key + 1);
    const refreshForRun = (payload) => {
      if (payload?.runId && runs.some((run) => run.id === payload.runId)) {
        refresh();
      }
    };
    socket.on("collection:created", refresh);
    socket.on("collection:started", refreshForRun);
    socket.on("collection:source-updated", refreshForRun);
    socket.on("collection:completed", refreshForRun);
    return () => {
      socket.off("collection:created", refresh);
      socket.off("collection:started", refreshForRun);
      socket.off("collection:source-updated", refreshForRun);
      socket.off("collection:completed", refreshForRun);
    };
  }, [socket, runs]);

  useEffect(() => {
    if (!showForm) {
      return undefined;
    }
    const controller = new AbortController();
    setKeywordsLoading(true);
    setKeywordsError(null);
    getKeywords({ signal: controller.signal })
      .then(setAvailableKeywords)
      .catch((requestError) => {
        if (requestError.name !== "AbortError") {
          setKeywordsError(requestError);
        }
      })
      .finally(() => setKeywordsLoading(false));
    return () => controller.abort();
  }, [showForm, keywordRefreshKey]);

  function retryPolling() {
    setError(null);
    setPollPaused(false);
    setRefreshKey((key) => key + 1);
  }

  async function submitRun(keywordIds) {
    try {
      const run = await createCollectionRun(keywordIds);
      navigate(`#/collection-runs/${encodeURIComponent(run.id)}`);
    } catch (requestError) {
      if (requestError.code === "RUN_ALREADY_ACTIVE") {
        throw Object.assign(
          new Error("已有采集任务正在排队或运行，请查看当前任务。"),
          { code: requestError.code }
        );
      }
      if (requestError.code === "NO_ENABLED_KEYWORDS") {
        throw new Error("当前没有启用的关键词，请先在关键词管理中启用关键词。");
      }
      throw requestError;
    }
  }

  return (
    <div className="space-y-6">
      <section className="page-heading">
        <div>
          <p className="eyebrow">运行记录</p>
          <h1 className="page-title">采集任务</h1>
          <p className="page-description">查看逐源执行状态，并发起一次手动采集。</p>
        </div>
        <button type="button" className="button-primary" onClick={() => setShowForm(true)}>
          + 创建采集任务
        </button>
      </section>

      <section className="surface-card flex flex-wrap items-end gap-3">
        <div className="min-w-52">
          <label className="form-label" htmlFor="run-status">任务状态</label>
          <select
            id="run-status"
            className="form-select mt-1"
            value={statusFilter}
            onChange={(event) => {
              setPage(1);
              setStatusFilter(event.target.value);
            }}
          >
            <option value="">全部状态</option>
            {RUN_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
          </select>
        </div>
        {pollPaused && (
          <p className="text-sm text-amber-900" role="status">
            自动刷新已因连续失败 3 次暂停。
          </p>
        )}
        <button type="button" className="button-secondary" onClick={retryPolling}>
          手动刷新
        </button>
      </section>

      {error && runs.length === 0 && !loading && <ErrorState error={error} onRetry={retryPolling} />}
      {error && runs.length > 0 && (
        <p className="form-alert" role="alert">
          刷新失败：{error.message} {pollPaused ? "请手动刷新。" : "将稍后重试。"}
        </p>
      )}
      {loading && runs.length === 0 && <LoadingState label="正在加载任务…" />}
      {!loading && runs.length === 0 && !error && (
        <EmptyState
          title="还没有采集任务"
          description="创建一次手动任务后，可在详情中查看六个来源的执行情况。"
          action={<button type="button" className="button-primary" onClick={() => setShowForm(true)}>创建采集任务</button>}
        />
      )}
      {runs.length > 0 && (
        <section className="surface-card overflow-hidden p-0">
          <div className="hidden grid-cols-[1.4fr_1fr_1fr_1.2fr_1fr] gap-4 border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid">
            <span>任务</span><span>状态 / 来源</span><span>条目统计</span><span>创建 / 起止时间</span><span>错误汇总</span>
          </div>
          <div className="divide-y divide-slate-100">
            {runs.map((run) => (
              <article key={run.id} className="grid gap-3 px-4 py-4 sm:px-5 md:grid-cols-[1.4fr_1fr_1fr_1.2fr_1fr] md:items-center md:gap-4">
                <div className="min-w-0">
                  <button
                    type="button"
                    className="break-all text-left font-semibold text-indigo-800 hover:underline"
                    onClick={() => navigate(`#/collection-runs/${encodeURIComponent(run.id)}`)}
                  >
                    {run.id}
                  </button>
                  <p className="mt-1 text-xs text-slate-500">关键词 {run.keywordCount ?? 0}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={run.status} label={statusLabel(run.status)} />
                  <span className="text-xs text-slate-500">6 个来源</span>
                </div>
                <div className="text-sm leading-6 text-slate-600">
                  候选 {run.candidateCount ?? 0}<br />
                  接受 {run.acceptedCount ?? 0} · 过滤 {run.filteredCount ?? 0}
                </div>
                <div className="text-sm leading-6 text-slate-600">
                  <p>创建 {formatDateTime(run.createdAt)}</p>
                  <p>开始 {formatDateTime(run.startedAt)}</p>
                  <p>结束 {formatDateTime(run.finishedAt)}</p>
                </div>
                <p className="break-words text-sm text-slate-600">
                  {run.errorSummary ? parseErrorSummary(run.errorSummary) : "—"}
                </p>
              </article>
            ))}
          </div>
          <div className="p-4 sm:px-5">
            <Pagination
              page={meta.page}
              pageSize={meta.pageSize}
              total={meta.total}
              pageSizes={[10, 20, 50, 100]}
              onPageChange={setPage}
              onPageSizeChange={(nextPageSize) => {
                setPageSize(nextPageSize);
                setPage(1);
              }}
            />
          </div>
        </section>
      )}

      {showForm && (
        keywordsLoading
          ? <div className="dialog-backdrop"><div className="dialog-panel"><LoadingState label="正在读取启用关键词…" /></div></div>
          : keywordsError
            ? <div className="dialog-backdrop"><div className="dialog-panel"><ErrorState error={keywordsError} onRetry={() => setKeywordRefreshKey((key) => key + 1)} /><button className="button-secondary mt-4" type="button" onClick={() => setShowForm(false)}>关闭</button></div></div>
            : (
              <CollectionRunForm
                keywords={availableKeywords.filter((keyword) => keyword.enabled && !keyword.deletedAt)}
                onCreate={submitRun}
                onClose={() => setShowForm(false)}
                onViewRuns={() => viewExistingCollectionRuns({
                  closeForm: () => setShowForm(false),
                  refresh: retryPolling,
                  navigate
                })}
              />
            )
      )}
    </div>
  );
}

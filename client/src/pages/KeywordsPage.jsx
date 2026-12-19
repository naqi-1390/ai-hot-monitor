import { useEffect, useState } from "react";
import { createKeyword, deleteKeyword, getKeywords, updateKeyword } from "../api/keywords.js";
import { EmptyState, ErrorState, LoadingState } from "../components/AsyncState.jsx";
import KeywordForm from "../components/KeywordForm.jsx";
import { formatDateTime } from "../lib/presentation.js";

export default function KeywordsPage() {
  const [keywords, setKeywords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [editing, setEditing] = useState(null);
  const [confirmingDelete, setConfirmingDelete] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError(null);
    getKeywords({ signal: controller.signal })
      .then((result) => {
        if (active) {
          setKeywords(result);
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
  }, [refreshKey]);

  useEffect(() => {
    if (!confirmingDelete || busyId === confirmingDelete.id) {
      return undefined;
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        setConfirmingDelete(null);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busyId, confirmingDelete]);

  async function saveKeyword(values) {
    if (editing?.id) {
      await updateKeyword(editing.id, values);
    } else {
      await createKeyword(values);
    }
    setEditing(null);
    setRefreshKey((key) => key + 1);
  }

  async function toggleEnabled(keyword) {
    setBusyId(keyword.id);
    setActionError("");
    try {
      await updateKeyword(keyword.id, { enabled: !keyword.enabled });
      setRefreshKey((key) => key + 1);
    } catch (requestError) {
      setActionError(requestError.message ?? "更新关键词状态失败。");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmSoftDelete() {
    if (!confirmingDelete) {
      return;
    }
    setBusyId(confirmingDelete.id);
    setActionError("");
    try {
      await deleteKeyword(confirmingDelete.id);
      setConfirmingDelete(null);
      setRefreshKey((key) => key + 1);
    } catch (requestError) {
      setActionError(requestError.message ?? "删除关键词失败。");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="page-heading">
        <div>
          <p className="eyebrow">采集规则</p>
          <h1 className="page-title">关键词管理</h1>
          <p className="page-description">配置采集词、启用状态与扩展缓存策略。</p>
        </div>
        <button type="button" className="button-primary" onClick={() => setEditing({})}>
          + 新增关键词
        </button>
      </section>

      {actionError && <p className="form-alert" role="alert">{actionError}</p>}
      {error && <ErrorState error={error} onRetry={() => setRefreshKey((key) => key + 1)} />}
      {loading && <LoadingState label="正在加载关键词…" />}
      {!loading && !error && keywords.length === 0 && (
        <EmptyState
          title="还没有关键词"
          description="添加关键词后即可创建采集任务。"
          action={<button type="button" className="button-primary" onClick={() => setEditing({})}>新增关键词</button>}
        />
      )}
      {!loading && !error && keywords.length > 0 && (
        <section className="surface-card overflow-hidden p-0">
          <div className="hidden grid-cols-[minmax(10rem,1.5fr)_1fr_1.2fr_1fr_auto] gap-4 border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid">
            <span>关键词</span><span>状态</span><span>扩展配置</span><span>更新时间</span><span>操作</span>
          </div>
          <div className="divide-y divide-slate-100">
            {keywords.map((keyword) => (
              <article key={keyword.id} className="grid gap-3 px-4 py-4 sm:px-5 md:grid-cols-[minmax(10rem,1.5fr)_1fr_1.2fr_1fr_auto] md:items-center md:gap-4">
                <div className="min-w-0">
                  <h2 className="break-words font-semibold text-slate-900">{keyword.term}</h2>
                  <p className="mt-1 text-xs text-slate-500">创建于 {formatDateTime(keyword.createdAt)}</p>
                </div>
                <div>
                  <span className={`status-badge ${keyword.enabled ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200" : "bg-slate-100 text-slate-600 ring-1 ring-slate-200"}`}>
                    {keyword.enabled ? "已启用" : "已禁用"}
                  </span>
                </div>
                <p className="text-sm text-slate-600">
                  扩展{keyword.expansionEnabled ? "开启" : "关闭"} · 缓存 {keyword.expansionCacheTtlHours} 小时
                </p>
                <p className="text-sm text-slate-500">{formatDateTime(keyword.updatedAt)}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="button-small"
                    disabled={busyId === keyword.id}
                    onClick={() => toggleEnabled(keyword)}
                  >
                    {keyword.enabled ? "停用" : "启用"}
                  </button>
                  <button type="button" className="button-small" onClick={() => setEditing(keyword)}>编辑</button>
                  <button type="button" className="button-small-danger" onClick={() => setConfirmingDelete(keyword)}>删除</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {editing && (
        <KeywordForm
          keyword={editing.id ? editing : null}
          onSave={saveKeyword}
          onClose={() => setEditing(null)}
        />
      )}

      {confirmingDelete && (
        <div className="dialog-backdrop" role="presentation">
          <section className="dialog-panel max-w-md" role="dialog" aria-modal="true" aria-labelledby="delete-keyword-title">
            <p className="eyebrow">软删除确认</p>
            <h2 id="delete-keyword-title" className="mt-1 text-xl font-semibold">删除关键词？</h2>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              将停用并从管理列表隐藏“{confirmingDelete.term}”。历史采集记录不会被删除。
            </p>
            {actionError && <p className="form-alert mt-4" role="alert">{actionError}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className="button-secondary" onClick={() => setConfirmingDelete(null)} disabled={busyId === confirmingDelete.id}>
                取消
              </button>
              <button type="button" className="button-danger" onClick={confirmSoftDelete} disabled={busyId === confirmingDelete.id}>
                {busyId === confirmingDelete.id ? "删除中…" : "确认删除"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

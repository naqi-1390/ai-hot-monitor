import { useEffect, useState } from "react";
import { formatDateTime } from "../lib/presentation.js";

export default function CollectionRunForm({ keywords, onCreate, onClose, onViewRuns }) {
  const [customSelection, setCustomSelection] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [activeConflict, setActiveConflict] = useState(false);

  useEffect(() => {
    if (submitting) {
      return undefined;
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, submitting]);

  function toggleKeyword(id) {
    setSelectedIds((current) => (
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
    ));
    setError("");
  }

  async function submit(event) {
    event.preventDefault();
    if (customSelection && selectedIds.length === 0) {
      setError("请至少选择一个启用关键词，或切回“全部启用关键词”。");
      return;
    }

    setSubmitting(true);
    setError("");
    setActiveConflict(false);
    try {
      await onCreate(customSelection ? [...new Set(selectedIds)] : undefined);
    } catch (requestError) {
      setError(requestError.message ?? "创建任务失败，请重试。");
      setActiveConflict(requestError.code === "RUN_ALREADY_ACTIVE");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="dialog-panel" role="dialog" aria-modal="true" aria-labelledby="run-form-title">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">手动采集</p>
            <h2 id="run-form-title" className="mt-1 text-xl font-semibold">创建采集任务</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
        <form onSubmit={submit} className="mt-5 space-y-4">
          {keywords.length === 0 ? (
            <div className="form-alert" role="status">
              当前没有启用的关键词。请先在关键词管理中启用至少一个关键词。
            </div>
          ) : (
            <>
              <label className="toggle-row">
                <span>
                  <span className="block text-sm font-medium">自选关键词</span>
                  <span className="block text-xs text-slate-500">
                    默认使用全部 {keywords.length} 个已启用关键词
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={customSelection}
                  onChange={(event) => {
                    setCustomSelection(event.target.checked);
                    setError("");
                  }}
                />
              </label>
              {customSelection && (
                <fieldset className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
                  <legend className="px-1 text-sm font-medium">选择本次关键词</legend>
                  {keywords.map((keyword) => (
                    <label key={keyword.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(keyword.id)}
                        onChange={() => toggleKeyword(keyword.id)}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm">{keyword.term}</span>
                      <span className="text-xs text-slate-500">
                        创建于 {formatDateTime(keyword.createdAt)}
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}
          {error && (
            <div className="form-alert" role="alert">
              <p>{error}</p>
              {activeConflict && onViewRuns && (
                <button type="button" className="mt-2 font-semibold underline" onClick={onViewRuns}>
                  查看现有采集任务
                </button>
              )}
            </div>
          )}
          <p className="text-xs leading-5 text-slate-500">
            创建任务会启动六个数据源的采集流程；外部来源是否可用取决于本机配置与访问条件。
          </p>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" className="button-secondary" onClick={onClose} disabled={submitting}>
              取消
            </button>
            <button
              type="submit"
              className="button-primary"
              disabled={submitting || keywords.length === 0}
            >
              {submitting ? "提交中…" : "创建并查看任务"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

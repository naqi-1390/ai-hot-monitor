import { useEffect, useState } from "react";

const EMPTY_KEYWORD = {
  term: "",
  enabled: true,
  expansionEnabled: true,
  expansionCacheTtlHours: 168
};

function initialValues(keyword) {
  return keyword ? {
    term: keyword.term,
    enabled: keyword.enabled,
    expansionEnabled: keyword.expansionEnabled,
    expansionCacheTtlHours: keyword.expansionCacheTtlHours
  } : EMPTY_KEYWORD;
}

function errorFields(error) {
  if (error?.code === "KEYWORD_EXISTS") {
    return { term: "该关键词已存在，请更换关键词。" };
  }
  const fields = error?.details?.fields ?? (error?.details?.field ? [error.details.field] : []);
  const output = {};
  for (const field of fields) {
    if (["term", "enabled", "expansionEnabled", "expansionCacheTtlHours"].includes(field)) {
      output[field] = error.message;
    }
  }
  if (Object.keys(output).length === 0) {
    const field = ["term", "enabled", "expansionEnabled", "expansionCacheTtlHours"]
      .find((candidate) => error?.message?.includes(candidate));
    if (field) {
      output[field] = error.message;
    }
  }
  return output;
}

export default function KeywordForm({ keyword, onSave, onClose }) {
  const [values, setValues] = useState(() => initialValues(keyword));
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (saving) {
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
  }, [onClose, saving]);

  function update(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
    setFormError("");
  }

  async function submit(event) {
    event.preventDefault();
    const term = values.term.trim();
    const ttl = Number(values.expansionCacheTtlHours);
    const errors = {};
    if (!term) {
      errors.term = "请输入关键词。";
    }
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > 2147483647) {
      errors.expansionCacheTtlHours = "缓存时长必须是 1–2147483647 的整数。";
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    const payload = {
      term,
      enabled: values.enabled,
      expansionEnabled: values.expansionEnabled,
      expansionCacheTtlHours: ttl
    };
    if (keyword) {
      for (const field of Object.keys(payload)) {
        if (payload[field] === keyword[field]) {
          delete payload[field];
        }
      }
      if (Object.keys(payload).length === 0) {
        onClose();
        return;
      }
    }

    setSaving(true);
    setFormError("");
    try {
      await onSave(payload);
    } catch (error) {
      setFieldErrors(errorFields(error));
      setFormError(
        error?.code === "KEYWORD_EXISTS" || Object.keys(errorFields(error)).length > 0
          ? ""
          : error?.message ?? "保存失败，请重试。"
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <section
        className="dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="keyword-form-title"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">关键词配置</p>
            <h2 id="keyword-form-title" className="mt-1 text-xl font-semibold">
              {keyword ? "编辑关键词" : "新增关键词"}
            </h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <form className="mt-6 space-y-4" onSubmit={submit} noValidate>
          <div>
            <label className="form-label" htmlFor="keyword-term">关键词</label>
            <input
              id="keyword-term"
              className={`form-input mt-1 ${fieldErrors.term ? "form-input-error" : ""}`}
              value={values.term}
              onChange={(event) => update("term", event.target.value)}
              autoFocus
            />
            {fieldErrors.term && <p className="field-error">{fieldErrors.term}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="toggle-row">
              <span>
                <span className="block text-sm font-medium">启用关键词</span>
                <span className="block text-xs text-slate-500">参与后续采集任务</span>
              </span>
              <input
                type="checkbox"
                checked={values.enabled}
                onChange={(event) => update("enabled", event.target.checked)}
              />
            </label>
            <label className="toggle-row">
              <span>
                <span className="block text-sm font-medium">关键词扩展</span>
                <span className="block text-xs text-slate-500">使用扩展词提高召回</span>
              </span>
              <input
                type="checkbox"
                checked={values.expansionEnabled}
                onChange={(event) => update("expansionEnabled", event.target.checked)}
              />
            </label>
          </div>

          <div>
            <label className="form-label" htmlFor="keyword-ttl">扩展缓存时长（小时）</label>
            <input
              id="keyword-ttl"
              className={`form-input mt-1 ${fieldErrors.expansionCacheTtlHours ? "form-input-error" : ""}`}
              type="number"
              min="1"
              max="2147483647"
              step="1"
              value={values.expansionCacheTtlHours}
              onChange={(event) => update("expansionCacheTtlHours", event.target.value)}
            />
            {fieldErrors.expansionCacheTtlHours && (
              <p className="field-error">{fieldErrors.expansionCacheTtlHours}</p>
            )}
          </div>

          {formError && <p className="form-alert" role="alert">{formError}</p>}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" className="button-secondary" onClick={onClose} disabled={saving}>
              取消
            </button>
            <button type="submit" className="button-primary" disabled={saving}>
              {saving ? "保存中…" : "保存关键词"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

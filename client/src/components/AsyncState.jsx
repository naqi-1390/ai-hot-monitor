export function LoadingState({ label = "正在加载…" }) {
  return (
    <div className="surface-card flex min-h-40 items-center justify-center gap-3 text-sm text-slate-600" role="status" aria-live="polite">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-700" aria-hidden="true" />
      {label}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <section className="surface-card border-rose-200 bg-rose-50/60" role="alert">
      <h2 className="font-semibold text-rose-900">暂时无法加载</h2>
      <p className="mt-2 text-sm text-rose-800">{error?.message ?? "请求失败，请稍后重试。"}</p>
      {onRetry && (
        <button type="button" className="button-secondary mt-4" onClick={onRetry}>
          重试
        </button>
      )}
    </section>
  );
}

export function EmptyState({ title, description, action }) {
  return (
    <section className="surface-card py-12 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-indigo-50 text-lg font-semibold text-indigo-700" aria-hidden="true">
        ···
      </div>
      <h2 className="mt-4 font-semibold text-slate-900">{title}</h2>
      {description && <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </section>
  );
}

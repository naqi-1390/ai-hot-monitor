const STATUS_CLASSES = {
  queued: "bg-sky-50 text-sky-800 ring-sky-200",
  pending: "bg-slate-100 text-slate-700 ring-slate-200",
  running: "bg-amber-50 text-amber-800 ring-amber-200",
  succeeded: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  empty: "bg-slate-100 text-slate-700 ring-slate-200",
  skipped: "bg-violet-50 text-violet-800 ring-violet-200",
  partial: "bg-orange-50 text-orange-800 ring-orange-200",
  failed: "bg-rose-50 text-rose-800 ring-rose-200"
};

const IMPORTANCE_CLASSES = {
  urgent: "bg-rose-100 text-rose-800 ring-rose-200",
  high: "bg-orange-100 text-orange-800 ring-orange-200",
  medium: "bg-amber-100 text-amber-900 ring-amber-200",
  low: "bg-slate-100 text-slate-700 ring-slate-200"
};

export function StatusBadge({ value, label }) {
  const classes = STATUS_CLASSES[value] ?? "bg-slate-100 text-slate-700 ring-slate-200";
  return <span className={`status-badge ring-1 ring-inset ${classes}`}>{label}</span>;
}

export function ImportanceBadge({ value, label }) {
  const classes = IMPORTANCE_CLASSES[value] ?? "bg-slate-100 text-slate-700 ring-slate-200";
  return <span className={`status-badge ring-1 ring-inset ${classes}`}>{label}</span>;
}

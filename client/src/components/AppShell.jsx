import NotificationBell from "./NotificationBell.jsx";

const NAV_ITEMS = [
  { path: "/dashboard", label: "仪表盘", key: "dashboard" },
  { path: "/hot/items", label: "热点", key: "hot-items" },
  { path: "/keywords", label: "关键词", key: "keywords" },
  { path: "/collection-runs", label: "采集任务", key: "collection-runs" }
];

export default function AppShell({
  route,
  health,
  navigate,
  socket,
  socketConnected,
  reconnectVersion,
  children
}) {
  const activeKey = route.page === "hot-item-detail"
    ? "hot-items"
    : route.page === "collection-run-detail"
      ? "collection-runs"
      : route.page;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center justify-between gap-4">
            <a
              href="#/dashboard"
              onClick={(event) => {
                event.preventDefault();
                navigate("#/dashboard");
              }}
              className="min-w-0"
            >
              <span className="block text-xs font-bold uppercase tracking-[0.18em] text-indigo-700">
                AI HOT MONITOR
              </span>
              <span className="mt-0.5 block truncate text-base font-semibold">
                多源热点监控
              </span>
            </a>
            <div className="flex shrink-0 items-center gap-2">
              <NotificationBell
                socket={socket}
                connected={socketConnected}
                reconnectVersion={reconnectVersion}
                navigate={navigate}
              />
              <div className="flex items-center gap-2 text-xs text-slate-600 lg:hidden">
                <span className={`h-2 w-2 rounded-full ${health.status === "ok" ? "bg-emerald-500" : health.status === "loading" ? "bg-amber-400" : "bg-rose-500"}`} />
                <span>{health.status === "ok" ? "服务正常" : health.status === "loading" ? "连接中" : "服务离线"}</span>
              </div>
            </div>
          </div>

          <nav aria-label="主导航" className="-mx-1 flex gap-1 overflow-x-auto pb-1 lg:mx-0 lg:pb-0">
            {NAV_ITEMS.map((item) => {
              const active = activeKey === item.key;
              return (
                <a
                  key={item.key}
                  href={`#${item.path}`}
                  aria-current={active ? "page" : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    navigate(`#${item.path}`);
                  }}
                  className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "bg-indigo-50 text-indigo-800"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="hidden items-center gap-4 lg:flex">
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <span className={`h-2.5 w-2.5 rounded-full ${health.status === "ok" ? "bg-emerald-500" : health.status === "loading" ? "bg-amber-400" : "bg-rose-500"}`} />
              <span>
                {health.status === "ok"
                  ? "后端与数据库已连接"
                  : health.status === "loading"
                    ? "正在检查服务"
                    : "后端暂不可用"}
              </span>
            </div>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
      <footer className="mx-auto max-w-7xl px-4 pb-6 text-xs text-slate-500 sm:px-6">
        本机演示 · AI 分析仅作信息辅助
      </footer>
    </div>
  );
}

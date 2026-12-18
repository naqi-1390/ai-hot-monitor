import { useEffect, useState } from "react";

export default function App() {
  const [health, setHealth] = useState({ status: "loading", database: null });

  useEffect(() => {
    let active = true;

    fetch("/api/health")
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`健康检查失败（HTTP ${response.status}）`);
        }
        return response.json();
      })
      .then(({ data }) => {
        if (active) {
          setHealth(data);
        }
      })
      .catch(() => {
        if (active) {
          setHealth({ status: "unavailable", database: null });
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const isConnected = health.status === "ok";

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-12 text-slate-900">
      <section className="mx-auto max-w-4xl">
        <p className="text-sm font-semibold tracking-wide text-indigo-700">
          AI HOT MONITOR
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
          多源热点信息监控平台
        </h1>
        <p className="mt-3 max-w-2xl text-slate-600">
          项目骨架已就绪。后续将逐步接入关键词管理、数据采集与热点分析。
        </p>

        <div className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold">服务状态</h2>
          <p className="mt-3 flex items-center gap-2 text-sm text-slate-700" role="status">
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 rounded-full ${isConnected ? "bg-emerald-500" : "bg-amber-500"}`}
            />
            {health.status === "loading" && "正在检查后端连接…"}
            {isConnected && `后端正常 · 数据库${health.database === "connected" ? "已连接" : "状态未知"}`}
            {health.status === "unavailable" && "后端暂不可用，请确认服务已启动。"}
          </p>
        </div>
      </section>
    </main>
  );
}

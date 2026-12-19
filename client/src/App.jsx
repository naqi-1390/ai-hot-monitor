import { useEffect, useState } from "react";
import { request } from "./api/request.js";
import AppShell from "./components/AppShell.jsx";
import { RealtimeProvider, useRealtime } from "./components/RealtimeProvider.jsx";
import { parseRoute } from "./lib/router.js";
import CollectionRunDetailPage from "./pages/CollectionRunDetailPage.jsx";
import CollectionRunsPage from "./pages/CollectionRunsPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import HotItemDetailPage from "./pages/HotItemDetailPage.jsx";
import HotItemsPage from "./pages/HotItemsPage.jsx";
import KeywordsPage from "./pages/KeywordsPage.jsx";

export default function App() {
  return (
    <RealtimeProvider>
      <AppContent />
    </RealtimeProvider>
  );
}

function AppContent() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  const [health, setHealth] = useState({ status: "loading" });
  const { socket, connected, reconnectVersion } = useRealtime();

  useEffect(() => {
    const updateRoute = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", updateRoute);
    return () => window.removeEventListener("hashchange", updateRoute);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    request("/api/health", { signal: controller.signal })
      .then(({ data }) => setHealth(data))
      .catch((error) => {
        if (error.name !== "AbortError") {
          setHealth({ status: "unavailable" });
        }
      });
    return () => controller.abort();
  }, []);

  function navigate(hash) {
    const destination = hash.startsWith("#") ? hash : `#${hash}`;
    if (window.location.hash !== destination) {
      window.location.hash = destination.slice(1);
    }
  }

  let page;
  switch (route.page) {
    case "dashboard":
      page = <DashboardPage range={route.range} navigate={navigate} socket={socket} reconnectVersion={reconnectVersion} />;
      break;
    case "hot-items":
      page = <HotItemsPage params={route.params} navigate={navigate} />;
      break;
    case "hot-item-detail":
      page = <HotItemDetailPage id={route.id} returnTo={route.returnTo} navigate={navigate} />;
      break;
    case "keywords":
      page = <KeywordsPage />;
      break;
    case "collection-runs":
      page = <CollectionRunsPage navigate={navigate} socket={socket} socketConnected={connected} reconnectVersion={reconnectVersion} />;
      break;
    case "collection-run-detail":
      page = <CollectionRunDetailPage id={route.id} navigate={navigate} socket={socket} socketConnected={connected} reconnectVersion={reconnectVersion} />;
      break;
    default:
      page = (
        <section className="surface-card">
          <h1 className="text-xl font-semibold">页面不存在</h1>
          <p className="mt-2 text-sm text-slate-600">请从顶部导航选择一个区域。</p>
          <button type="button" className="button-primary mt-4" onClick={() => navigate("#/dashboard")}>
            返回仪表盘
          </button>
        </section>
      );
  }

  return (
    <AppShell
      route={route}
      health={health}
      navigate={navigate}
      socket={socket}
      socketConnected={connected}
      reconnectVersion={reconnectVersion}
    >
      {page}
    </AppShell>
  );
}

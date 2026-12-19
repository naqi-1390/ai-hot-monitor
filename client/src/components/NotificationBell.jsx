import { useEffect, useRef, useState } from "react";
import { getNotifications, markAllNotificationsRead, markNotificationRead } from "../api/notifications.js";
import { formatDateTime, importanceLabel, sourceLabel } from "../lib/presentation.js";

const CLOSED_REFRESH_INTERVAL_MS = 30000;
const OPEN_REFRESH_INTERVAL_MS = 5000;

export default function NotificationBell({
  socket,
  connected,
  reconnectVersion,
  navigate
}) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const openRef = useRef(open);
  const connectedRef = useRef(connected);
  const timerRef = useRef(null);
  const controllerRef = useRef(null);
  const inFlightRef = useRef(false);
  const refreshAgainRef = useRef(false);
  const activeRef = useRef(false);
  const generationRef = useRef(0);
  const previousRefreshStateRef = useRef({
    connected: null,
    reconnectVersion: null,
    refreshVersion: null,
    open: null
  });
  const refreshRef = useRef(null);
  const scheduleRef = useRef(null);

  openRef.current = open;
  connectedRef.current = connected;

  function scheduleRefresh() {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    if (!activeRef.current || connectedRef.current) {
      return;
    }

    const interval = openRef.current
      ? OPEN_REFRESH_INTERVAL_MS
      : CLOSED_REFRESH_INTERVAL_MS;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      refreshRef.current?.();
    }, interval);
  }
  scheduleRef.current = scheduleRefresh;

  async function refreshNotifications() {
    if (!activeRef.current) {
      return;
    }
    if (inFlightRef.current) {
      refreshAgainRef.current = true;
      return;
    }

    inFlightRef.current = true;
    const controller = new AbortController();
    const generation = generationRef.current;
    controllerRef.current = controller;

    try {
      const result = await getNotifications({ page: 1, pageSize: 10 }, {
        signal: controller.signal
      });
      if (activeRef.current && generation === generationRef.current) {
        setNotifications(result.data);
        setUnreadCount(result.meta.unreadCount);
        setError(null);
      }
    } catch (requestError) {
      if (
        activeRef.current
        && generation === generationRef.current
        && requestError.name !== "AbortError"
      ) {
        setError(requestError.message);
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        inFlightRef.current = false;
      }
      if (!activeRef.current || generation !== generationRef.current) {
        return;
      }

      setLoading(false);
      if (refreshAgainRef.current) {
        refreshAgainRef.current = false;
        refreshRef.current?.();
      } else if (!connectedRef.current) {
        scheduleRef.current?.();
      }
    }
  }
  refreshRef.current = refreshNotifications;

  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      generationRef.current += 1;
      clearTimeout(timerRef.current);
      controllerRef.current?.abort();
      controllerRef.current = null;
      inFlightRef.current = false;
      refreshAgainRef.current = false;
      previousRefreshStateRef.current = {
        connected: null,
        reconnectVersion: null,
        refreshVersion: null,
        open: null
      };
    };
  }, []);

  useEffect(() => {
    const previous = previousRefreshStateRef.current;
    const shouldRefresh = previous.connected === null
      || previous.connected !== connected
      || previous.reconnectVersion !== reconnectVersion
      || previous.refreshVersion !== refreshVersion
      || (open && previous.open === false);
    previousRefreshStateRef.current = {
      connected,
      reconnectVersion,
      refreshVersion,
      open
    };

    clearTimeout(timerRef.current);
    timerRef.current = null;
    if (shouldRefresh) {
      refreshRef.current?.();
    } else if (!connected && !inFlightRef.current) {
      scheduleRef.current?.();
    }
  }, [connected, open, reconnectVersion, refreshVersion]);

  useEffect(() => {
    if (!socket) {
      return undefined;
    }
    const onHotspot = () => setRefreshVersion((version) => version + 1);
    socket.on("hotspot:new", onHotspot);
    return () => socket.off("hotspot:new", onHotspot);
  }, [socket]);

  async function markAllRead() {
    try {
      await markAllNotificationsRead();
      setRefreshVersion((version) => version + 1);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function openNotification(notification) {
    try {
      if (!notification.readAt) {
        await markNotificationRead(notification.id, true);
      }
      setRefreshVersion((version) => version + 1);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setOpen(false);
      navigate(`#/hot/items/${encodeURIComponent(notification.contentItemId)}`);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        className="icon-button relative border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
        aria-label={`站内通知，${unreadCount} 条未读`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path strokeLinecap="round" strokeLinejoin="round" d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-5 text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section
          className="absolute right-0 top-full z-30 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          aria-label="站内通知列表"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="font-semibold text-slate-900">站内通知</h2>
            <button type="button" className="text-xs font-medium text-indigo-700 hover:underline" onClick={markAllRead} disabled={unreadCount === 0}>
              全部已读
            </button>
          </div>
          {error && <p className="px-4 py-2 text-sm text-rose-700" role="alert">{error}</p>}
          {loading && notifications.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">正在加载通知…</p>
          ) : notifications.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">暂无通知</p>
          ) : (
            <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
              {notifications.map((notification) => (
                <li key={notification.id}>
                  <button
                    type="button"
                    className={`w-full px-4 py-3 text-left hover:bg-slate-50 ${notification.readAt ? "bg-white" : "bg-indigo-50/60"}`}
                    onClick={() => openNotification(notification)}
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="line-clamp-2 text-sm font-medium text-slate-900">{notification.item.title}</span>
                      {!notification.readAt && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-indigo-600" aria-label="未读" />}
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      {sourceLabel(notification.item.source)} · {importanceLabel(notification.item.importance)}
                    </span>
                    <span className="mt-1 block text-xs text-slate-400">{formatDateTime(notification.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

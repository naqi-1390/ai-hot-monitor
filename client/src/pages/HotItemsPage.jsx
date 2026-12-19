import { useEffect, useMemo, useState } from "react";
import { getHotItems } from "../api/hotItems.js";
import { EmptyState, ErrorState, LoadingState } from "../components/AsyncState.jsx";
import HotItemCard from "../components/HotItemCard.jsx";
import Pagination from "../components/Pagination.jsx";
import { IMPORTANCE_VALUES, PAGE_SIZE_VALUES, SOURCE_VALUES, SORT_VALUES, parseHotFilters } from "../lib/query.js";
import { importanceLabel, sourceLabel } from "../lib/presentation.js";
import { hotDetailHash, hotListHash } from "../lib/router.js";

const SORT_LABELS = {
  publishedAt: "发布时间",
  relevanceScore: "相关性",
  importance: "重要性",
  fetchedAt: "采集时间"
};

export default function HotItemsPage({ params, navigate }) {
  const filters = useMemo(() => parseHotFilters(params), [params]);
  const queryKey = useMemo(() => params.toString(), [params]);
  const [draftQuery, setDraftQuery] = useState(filters.q);
  const [queryError, setQueryError] = useState("");
  const [result, setResult] = useState({ data: [], meta: { page: filters.page, pageSize: filters.pageSize, total: 0 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    setDraftQuery(filters.q);
    setQueryError("");
  }, [filters.q]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError(null);
    getHotItems(filters, { signal: controller.signal })
      .then((nextResult) => {
        if (active) {
          setResult(nextResult);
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
  }, [queryKey, refreshKey]);

  function updateFilters(changes) {
    setQueryError("");
    navigate(hotListHash({ ...filters, ...changes, page: 1 }));
  }

  function submitSearch(event) {
    event.preventDefault();
    const query = draftQuery.trim();
    if (Array.from(query).length > 100) {
      setQueryError("搜索词最多 100 个字符。");
      return;
    }
    updateFilters({ q: query });
  }

  function resetFilters() {
    setDraftQuery("");
    setQueryError("");
    navigate(hotListHash({
      page: 1,
      pageSize: 20,
      q: "",
      source: "",
      importance: "",
      sort: "publishedAt",
      direction: "desc"
    }));
  }

  const hasFilters = Boolean(filters.q || filters.source || filters.importance);
  const sortOptions = SORT_VALUES.map((value) => ({ value, label: SORT_LABELS[value] }));
  const sourceOptions = SOURCE_VALUES.map((value) => ({ value, label: sourceLabel(value) }));
  const importanceOptions = IMPORTANCE_VALUES.map((value) => ({ value, label: importanceLabel(value) }));

  return (
    <div className="space-y-6">
      <section className="page-heading">
        <div>
          <p className="eyebrow">发现与筛选</p>
          <h1 className="page-title">热点列表</h1>
          <p className="page-description">仅展示通过真实性与相关性门槛的有效热点。</p>
        </div>
        <span className="rounded-full bg-white px-3 py-1.5 text-sm font-medium text-slate-600 ring-1 ring-slate-200">
          共 {result.meta.total} 条
        </span>
      </section>

      <form className="surface-card space-y-4" onSubmit={submitSearch}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="form-label" htmlFor="hot-query">标题或 AI 摘要</label>
            <input
              id="hot-query"
              className="form-input mt-1"
              value={draftQuery}
              placeholder="输入关键词搜索"
              aria-invalid={Boolean(queryError)}
              aria-describedby={queryError ? "hot-query-error" : undefined}
              onChange={(event) => setDraftQuery(event.target.value)}
            />
            {queryError && <p id="hot-query-error" className="field-error">{queryError}</p>}
          </div>
          <div>
            <label className="form-label" htmlFor="hot-source">来源</label>
            <select
              id="hot-source"
              className="form-select mt-1"
              value={filters.source}
              onChange={(event) => updateFilters({ source: event.target.value })}
            >
              <option value="">全部来源</option>
              {sourceOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
          <div>
            <label className="form-label" htmlFor="hot-importance">重要性</label>
            <select
              id="hot-importance"
              className="form-select mt-1"
              value={filters.importance}
              onChange={(event) => updateFilters({ importance: event.target.value })}
            >
              <option value="">全部等级</option>
              {importanceOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-40 flex-1 sm:flex-none">
            <label className="form-label" htmlFor="hot-sort">排序字段</label>
            <select
              id="hot-sort"
              className="form-select mt-1"
              value={filters.sort}
              onChange={(event) => updateFilters({ sort: event.target.value })}
            >
              {sortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
          <div className="min-w-36">
            <label className="form-label" htmlFor="hot-direction">排序方向</label>
            <select
              id="hot-direction"
              className="form-select mt-1"
              value={filters.direction}
              onChange={(event) => updateFilters({ direction: event.target.value })}
            >
              <option value="desc">降序</option>
              <option value="asc">升序</option>
            </select>
          </div>
          <button type="submit" className="button-primary">搜索</button>
          <button type="button" className="button-secondary" onClick={resetFilters}>重置</button>
        </div>
      </form>

      {error && <ErrorState error={error} onRetry={() => setRefreshKey((key) => key + 1)} />}
      {loading && <LoadingState label="正在加载热点…" />}
      {!loading && !error && result.data.length === 0 && (
        <EmptyState
          title={hasFilters ? "没有符合条件的热点" : "暂时还没有热点"}
          description={hasFilters ? "尝试调整筛选条件，或重置筛选。" : "完成采集与分析后，热点会显示在这里。"}
          action={hasFilters ? <button className="button-secondary" type="button" onClick={resetFilters}>清除筛选</button> : null}
        />
      )}
      {!loading && !error && result.data.length > 0 && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {result.data.map((item) => (
              <HotItemCard
                key={item.id}
                item={item}
                onOpen={(id) => navigate(hotDetailHash(id, window.location.hash.slice(1)))}
              />
            ))}
          </div>
          <Pagination
            page={filters.page}
            pageSize={filters.pageSize}
            total={result.meta.total}
            pageSizes={PAGE_SIZE_VALUES}
            onPageChange={(page) => navigate(hotListHash({ ...filters, page }))}
            onPageSizeChange={(pageSize) => navigate(hotListHash({ ...filters, page: 1, pageSize }))}
          />
        </>
      )}
    </div>
  );
}

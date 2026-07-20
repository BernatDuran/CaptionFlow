import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../api/client";
import type { HistoryPageResponse } from "../api/types";
import { formatModel } from "../components/history/historyUtils";
import type { HistorySortDirection, HistorySortKey } from "../components/history/types";
import { formatMonth } from "../utils/formatters";

const EMPTY_PAGE: HistoryPageResponse = {
  items: [],
  pagination: { page: 1, pageSize: 10, totalPages: 1, totalGroups: 0, totalItems: 0 },
  summary: { uniqueChannels: 0 },
  facets: { channels: [], models: [], months: [] }
};

export function useHistory() {
  const [data, setData] = useState<HistoryPageResponse>(EMPTY_PAGE);
  const [isHistoryLoading, setIsHistoryLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [channelFilter, setChannelFilterState] = useState("");
  const [modelFilter, setModelFilterState] = useState("");
  const [diagramFilter, setDiagramFilterState] = useState("");
  const [monthFilter, setMonthFilterState] = useState("");
  const [query, setQueryState] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sortKey, setSortKeyState] = useState<HistorySortKey>("processedAt");
  const [sortDirection, setSortDirectionState] = useState<HistorySortDirection>("desc");

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [query]);

  const loadHistory = useCallback(async () => {
    setIsHistoryLoading(true);
    setError("");
    const params = new URLSearchParams({
      page: String(page),
      sortKey,
      sortDirection
    });
    if (channelFilter) params.set("channel", channelFilter);
    if (modelFilter) params.set("model", modelFilter);
    if (monthFilter) params.set("month", monthFilter);
    if (diagramFilter) params.set("diagram", diagramFilter);
    if (debouncedQuery) params.set("query", debouncedQuery);

    try {
      const response = await apiFetch<HistoryPageResponse>(`/api/history?${params}`);
      setData(response);
      if (response.pagination.page !== page) setPage(response.pagination.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el historial.");
    } finally {
      setIsHistoryLoading(false);
    }
  }, [channelFilter, debouncedQuery, diagramFilter, modelFilter, monthFilter, page, sortDirection, sortKey]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  function resetPage(setter: (value: string) => void, value: string) {
    setter(value);
    setPage(1);
  }

  const channelOptions = useMemo(() => [
    { value: "", label: "Todos", count: data.facets.channels.reduce((total, item) => total + item.count, 0) },
    ...data.facets.channels.map((item) => ({ ...item, label: item.value }))
  ], [data.facets.channels, data.pagination.totalItems]);
  const modelOptions = useMemo(() => [
    { value: "", label: "Todos", count: data.facets.models.reduce((total, item) => total + item.count, 0) },
    ...data.facets.models.map((item) => ({ ...item, label: formatModel(item.value) }))
  ], [data.facets.models, data.pagination.totalItems]);
  const monthOptions = useMemo(() => [
    { value: "", label: "Todos", count: data.facets.months.reduce((total, item) => total + item.count, 0) },
    ...data.facets.months.map((item) => ({ ...item, label: formatMonth(item.value) }))
  ], [data.facets.months, data.pagination.totalItems]);

  return {
    channelFilter,
    channelOptions,
    diagramFilter,
    error,
    history: data.items,
    isHistoryLoading,
    loadHistory,
    modelFilter,
    modelOptions,
    monthFilter,
    monthOptions,
    pagination: data.pagination,
    query,
    setChannelFilter: (value: string) => resetPage(setChannelFilterState, value),
    setDiagramFilter: (value: string) => resetPage(setDiagramFilterState, value),
    setModelFilter: (value: string) => resetPage(setModelFilterState, value),
    setMonthFilter: (value: string) => resetPage(setMonthFilterState, value),
    setPage,
    setQuery: setQueryState,
    setSortDirection: (value: HistorySortDirection) => { setSortDirectionState(value); setPage(1); },
    setSortKey: (value: HistorySortKey) => { setSortKeyState(value); setPage(1); },
    sortDirection,
    sortKey,
    summary: data.summary
  };
}

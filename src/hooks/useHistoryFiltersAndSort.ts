import { useMemo, useState } from "react";
import type { HistoryItem } from "../api/types";
import { formatMonth, formatVideoDuration, getDateTime, getMonthKey } from "../utils/formatters";
import { countBy, filterHistoryItems, formatModel } from "../components/history/historyUtils";
import type { HistoryGroup, HistorySortDirection, HistorySortKey } from "../components/history/types";

export function useHistoryFiltersAndSort(items: HistoryItem[]) {
  const [channelFilter, setChannelFilter] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  const [diagramFilter, setDiagramFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<HistorySortKey>("processedAt");
  const [sortDirection, setSortDirection] = useState<HistorySortDirection>("desc");

  const channelOptions = useMemo(() => {
    const facetItems = filterHistoryItems(items, {
      model: modelFilter,
      month: monthFilter,
      diagram: diagramFilter,
      query,
      skip: "channel"
    });
    const counts = countBy(facetItems, (item) => item.channelName);
    const channels = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
    return [
      { value: "", label: "Todos", count: facetItems.length },
      ...channels.map((channel) => ({ value: channel, label: channel, count: counts.get(channel) || 0 }))
    ];
  }, [diagramFilter, items, modelFilter, monthFilter, query]);

  const monthOptions = useMemo(() => {
    const facetItems = filterHistoryItems(items, {
      channel: channelFilter,
      model: modelFilter,
      diagram: diagramFilter,
      query,
      skip: "month"
    });
    const counts = countBy(facetItems, (item) => getMonthKey(item.processedAt || item.createdAt));
    const months = Array.from(counts.keys()).sort((a, b) => b.localeCompare(a));
    return [
      { value: "", label: "Todos", count: facetItems.length },
      ...months.map((month) => ({ value: month, label: formatMonth(month), count: counts.get(month) || 0 }))
    ];
  }, [channelFilter, diagramFilter, items, modelFilter, query]);

  const modelOptions = useMemo(() => {
    const facetItems = filterHistoryItems(items, {
      channel: channelFilter,
      month: monthFilter,
      diagram: diagramFilter,
      query,
      skip: "model"
    });
    const counts = countBy(facetItems, (item) => item.model);
    const models = Array.from(counts.keys()).sort((a, b) =>
      formatModel(a).localeCompare(formatModel(b), "es", { sensitivity: "base" })
    );
    return [
      { value: "", label: "Todos", count: facetItems.length },
      ...models.map((model) => ({ value: model, label: formatModel(model), count: counts.get(model) || 0 }))
    ];
  }, [channelFilter, diagramFilter, items, monthFilter, query]);

  const visibleItems = useMemo(() => {
    return filterHistoryItems(items, {
      channel: channelFilter,
      model: modelFilter,
      month: monthFilter,
      diagram: diagramFilter,
      query
    });
  }, [channelFilter, diagramFilter, items, modelFilter, monthFilter, query]);

  const groupedItems = useMemo(() => {
    const groups = new Map<string, HistoryGroup>();

    for (const item of visibleItems) {
      const key = item.videoUrl || item.title || item.filename;
      let group = groups.get(key);
      if (!group) {
        group = {
          videoId: key,
          title: item.videoTitle || item.title,
          channelName: item.channelName,
          latestDate: item.processedAt || item.createdAt,
          uploadDate: item.uploadDate,
          durationSeconds: item.durationSeconds,
          items: []
        };
        groups.set(key, group);
      }
      group.items.push(item);
      const itemProcessedDate = item.processedAt || item.createdAt;
      if (getDateTime(itemProcessedDate) > getDateTime(group.latestDate)) {
        group.latestDate = itemProcessedDate;
      }
      if (!group.uploadDate && item.uploadDate) {
        group.uploadDate = item.uploadDate;
      }
      if (typeof group.durationSeconds !== "number" && typeof item.durationSeconds === "number") {
        group.durationSeconds = item.durationSeconds;
      }
    }

    return Array.from(groups.values()).sort((a, b) => {
      const direction = sortDirection === "asc" ? 1 : -1;
      if (sortKey === "channelName") {
        return direction * (a.channelName || "").localeCompare(b.channelName || "", "es", { sensitivity: "base" });
      }
      if (sortKey === "durationSeconds") {
        return direction * ((a.durationSeconds || 0) - (b.durationSeconds || 0));
      }
      if (sortKey === "executionCount") {
        return direction * (a.items.length - b.items.length);
      }
      if (sortKey === "uploadDate") {
        return direction * (getDateTime(a.uploadDate) - getDateTime(b.uploadDate));
      }
      return direction * (getDateTime(a.latestDate) - getDateTime(b.latestDate));
    });
  }, [sortDirection, sortKey, visibleItems]);

  const uniqueChannelsCount = useMemo(() => new Set(visibleItems.map((item) => item.channelName).filter(Boolean)).size, [visibleItems]);

  return {
    channelFilter,
    channelOptions,
    diagramFilter,
    groupedItems,
    modelFilter,
    modelOptions,
    monthFilter,
    monthOptions,
    query,
    setChannelFilter,
    setDiagramFilter,
    setModelFilter,
    setMonthFilter,
    setQuery,
    setSortDirection,
    setSortKey,
    sortDirection,
    sortKey,
    uniqueChannelsCount,
    visibleItems,
    formatVideoDuration
  };
}

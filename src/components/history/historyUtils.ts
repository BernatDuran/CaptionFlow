import type { HistoryItem } from "../../api/types";
import {
  formatDateShort,
  formatDurationClock,
  formatModelShort,
  formatWords,
  getMonthKey,
  normalizeSearchText
} from "../../utils/formatters";

export function formatDate(value: string) {
  return formatDateShort(value);
}

export function formatModel(model?: string) {
  return formatModelShort(model);
}

export function formatDuration(ms?: number) {
  return formatDurationClock(ms);
}

export function formatTranscriptWords(value?: number) {
  return formatWords(value);
}

export function formatOutputWords(value?: number) {
  if (!value) return "";
  return `${String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ".")} palabras`;
}

export function countBy(items: HistoryItem[], getValue: (item: HistoryItem) => string | undefined) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const value = getValue(item);
    if (!value) continue;
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  return counts;
}

export function filterHistoryItems(
  items: HistoryItem[],
  filters: {
    channel?: string;
    model?: string;
    month?: string;
    diagram?: string;
    query?: string;
    skip?: "channel" | "model" | "month";
  }
) {
  const normalizedQuery = normalizeSearchText((filters.query || "").trim());

  return items.filter((item) => {
    const itemMonth = getMonthKey(item.processedAt || item.createdAt);
    const matchesChannel = filters.skip === "channel" || !filters.channel || item.channelName === filters.channel;
    const matchesModel = filters.skip === "model" || !filters.model || item.model === filters.model;
    const matchesMonth = filters.skip === "month" || !filters.month || itemMonth === filters.month;
    const matchesDiagram = !filters.diagram || (filters.diagram === "true" ? item.hasDiagram : !item.hasDiagram);
    const searchable = normalizeSearchText(`${item.title} ${item.videoTitle || ""}`);
    const matchesQuery = !normalizedQuery || searchable.includes(normalizedQuery);
    return matchesChannel && matchesModel && matchesMonth && matchesDiagram && matchesQuery;
  });
}

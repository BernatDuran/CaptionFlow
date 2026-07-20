import { listResultHistory } from "../files/fileService";
import type { HistoryItem } from "../types";

const HISTORY_VIDEOS_PER_PAGE = 10;

export type HistoryQuery = {
  page?: number;
  channel?: string;
  model?: string;
  month?: string;
  diagram?: boolean;
  query?: string;
  sortKey?: "processedAt" | "uploadDate" | "channelName" | "durationSeconds" | "executionCount";
  sortDirection?: "asc" | "desc";
};

type HistoryGroup = {
  key: string;
  channelName?: string;
  latestDate: string;
  uploadDate?: string;
  durationSeconds?: number;
  items: HistoryItem[];
};

function timestamp(value?: string) {
  const parsed = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function monthKey(item: HistoryItem) {
  const date = new Date(item.processedAt || item.createdAt);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function matches(item: HistoryItem, query: HistoryQuery, skip?: "channel" | "model" | "month") {
  const search = query.query?.trim().toLocaleLowerCase("es");
  if (skip !== "channel" && query.channel && item.channelName !== query.channel) return false;
  if (skip !== "model" && query.model && item.model !== query.model) return false;
  if (skip !== "month" && query.month && monthKey(item) !== query.month) return false;
  if (query.diagram && !item.hasDiagram) return false;
  if (search) {
    const haystack = [item.title, item.videoTitle, item.channelName, item.promptName, item.filename]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase("es");
    if (!haystack.includes(search)) return false;
  }
  return true;
}

function groupItems(items: HistoryItem[]) {
  const groups = new Map<string, HistoryGroup>();
  for (const item of items) {
    const key = item.videoUrl || item.videoTitle || item.title || item.filename;
    const itemDate = item.processedAt || item.createdAt;
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, {
        key,
        channelName: item.channelName,
        latestDate: itemDate,
        uploadDate: item.uploadDate,
        durationSeconds: item.durationSeconds,
        items: [item]
      });
      continue;
    }
    existing.items.push(item);
    if (timestamp(itemDate) > timestamp(existing.latestDate)) existing.latestDate = itemDate;
    if (!existing.uploadDate && item.uploadDate) existing.uploadDate = item.uploadDate;
    if (existing.durationSeconds === undefined && item.durationSeconds !== undefined) existing.durationSeconds = item.durationSeconds;
  }
  for (const group of groups.values()) {
    group.items.sort((a, b) => timestamp(b.processedAt || b.createdAt) - timestamp(a.processedAt || a.createdAt));
  }
  return [...groups.values()];
}

function sortGroups(groups: HistoryGroup[], query: HistoryQuery) {
  const direction = query.sortDirection === "asc" ? 1 : -1;
  const sortKey = query.sortKey || "processedAt";
  return groups.sort((a, b) => {
    if (sortKey === "channelName") return direction * (a.channelName || "").localeCompare(b.channelName || "", "es", { sensitivity: "base" });
    if (sortKey === "durationSeconds") return direction * ((a.durationSeconds || 0) - (b.durationSeconds || 0));
    if (sortKey === "executionCount") return direction * (a.items.length - b.items.length);
    if (sortKey === "uploadDate") return direction * (timestamp(a.uploadDate) - timestamp(b.uploadDate));
    return direction * (timestamp(a.latestDate) - timestamp(b.latestDate));
  });
}

function facet(items: HistoryItem[], query: HistoryQuery, key: "channel" | "model" | "month") {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (!matches(item, query, key)) continue;
    const value = key === "channel" ? item.channelName : key === "model" ? item.model : monthKey(item);
    if (value) counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts.entries()].map(([value, count]) => ({ value, count }));
}

export async function listHistoryPage(query: HistoryQuery = {}) {
  const allItems = await listResultHistory();
  return buildHistoryPage(allItems, query);
}

export function buildHistoryPage(allItems: HistoryItem[], query: HistoryQuery = {}) {
  const filteredItems = allItems.filter((item) => matches(item, query));
  const groups = sortGroups(groupItems(filteredItems), query);
  const pageSize = HISTORY_VIDEOS_PER_PAGE;
  const totalPages = Math.max(1, Math.ceil(groups.length / pageSize));
  const page = Math.min(totalPages, Math.max(1, Math.trunc(query.page || 1)));
  const pageStart = (page - 1) * pageSize;
  const pageItems = groups
    .slice(pageStart, pageStart + pageSize)
    .flatMap((group) => group.items);

  return {
    items: pageItems,
    pagination: { page, pageSize, totalPages, totalGroups: groups.length, totalItems: filteredItems.length },
    summary: {
      uniqueChannels: new Set(filteredItems.map((item) => item.channelName).filter(Boolean)).size
    },
    facets: {
      channels: facet(allItems, query, "channel").sort((a, b) => a.value.localeCompare(b.value, "es", { sensitivity: "base" })),
      models: facet(allItems, query, "model").sort((a, b) => a.value.localeCompare(b.value, "es", { sensitivity: "base" })),
      months: facet(allItems, query, "month").sort((a, b) => b.value.localeCompare(a.value))
    }
  };
}

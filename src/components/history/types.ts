import type { DiagramPromptOption, HistoryItem } from "../../api/types";

export type DeleteTarget =
  | {
      type: "video";
      title: string;
      filenames: string[];
      resultCount: number;
      diagramCount: number;
    }
  | {
      type: "result";
      item: HistoryItem;
      diagramCount: number;
    }
  | {
      type: "diagram";
      filename: string;
      prompt: DiagramPromptOption;
    };

export type HistoryFilterOption = {
  value: string;
  label: string;
  count: number;
};

export type HistorySortKey = "processedAt" | "uploadDate" | "channelName" | "durationSeconds" | "executionCount";
export type HistorySortDirection = "asc" | "desc";

export type HistoryGroup = {
  videoId: string;
  title: string;
  channelName?: string;
  latestDate: string;
  uploadDate?: string;
  durationSeconds?: number;
  items: HistoryItem[];
};

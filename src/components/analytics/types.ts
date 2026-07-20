import type { AnalyticsDimensionKey, AnalyticsRecord } from "../../shared/analytics";

export type AnalyticsDatasetResponse = {
  generatedAt: string;
  records?: AnalyticsRecord[];
  unavailableUsageRuns?: number;
  unchanged?: boolean;
};

export type ChartClickPayload = {
  dimension: AnalyticsDimensionKey;
  value: string;
};

export type ScatterPoint = {
  value: [number, number];
  name: string;
  dimensionKey: AnalyticsDimensionKey;
  dimensionValue: string;
  legendLabel?: string;
  recordCount: number;
};

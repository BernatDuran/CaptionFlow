import type { ReactNode } from "react";

export type ProviderId = "openai" | "google" | "nanogpt";

export type Provider = {
  id: ProviderId;
  name: string;
  configured: boolean;
};

export type ModelOption = {
  id: string;
  label: string;
  contextTokens?: number;
  limits?: { maxInputTokens: number | null };
};

export type FavoriteModel = {
  provider: ProviderId;
  modelId: string;
};

export type FavoriteModelOption = FavoriteModel & {
  providerName: string;
  modelLabel: string;
  configured: boolean;
  available: boolean;
  meetsMinimumContext: boolean;
  maxInputTokens?: number | null;
};

export type PromptSummary = {
  id: string;
  name: string;
  description: string;
  outputFilenamePrefix: string;
  temperature: number;
  content: string;
};

export type DiagramPromptOption = {
  id: string;
  name: string;
  description: string;
  diagramType: string;
  temperature: number;
};

export type UsageTotal = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  unavailableUsageRuns: number;
};

export type UsageTotals = {
  document: UsageTotal;
  diagrams: UsageTotal;
  transcript: UsageTotal;
  all: UsageTotal;
};

export type ProcessResult = {
  markdown: string;
  filename: string;
  downloadUrl: string;
  pdfUrl?: string;
  metadata: {
    provider: string;
    model: string;
    prompt: string;
    title?: string;
    videoUrl?: string;
    channelName?: string;
    durationSeconds?: number;
    durationText?: string;
    uploadDate?: string;
    transcriptLanguage?: string;
    transcriptWords?: number;
    outputWords?: number;
    transcriptRef: string;
    transcriptSource: string;
    usageTotals?: UsageTotals;
    processedAt?: string;
  };
};

export type ProcessJobResponse = {
  jobId?: string;
  id?: string;
  status: "queued" | "running" | "completed" | "error" | "cancelled" | "interrupted";
  step: string;
  detail?: string;
  canRetry?: boolean;
  result?: ProcessResult;
  error?: {
    code?: string;
    message: string;
  };
};

export type HistoryRun = {
  operation: string;
  provider: string | null;
  model: string | null;
  diagramType: string | null;
  diagramPromptId: string | null;
  totalTokens: number | null;
  durationMs: number;
  startedAt: string;
};

export type HistoryItem = {
  filename: string;
  downloadUrl: string;
  pdfUrl: string;
  hasDiagram: boolean;
  diagramFilename?: string;
  diagramKind?: string;
  diagramLabel?: string;
  diagramKinds?: string[];
  diagramLabels?: string[];
  diagramCount?: number;
  title: string;
  videoTitle?: string;
  videoUrl?: string;
  channelName?: string;
  provider?: string;
  model?: string;
  promptName?: string;
  usageTotals?: UsageTotals;
  latestDiagramRuns?: Record<string, string>;
  aiRuns?: HistoryRun[];
  transcriptWords?: number;
  outputWords?: number;
  durationSeconds?: number;
  durationText?: string;
  uploadDate?: string;
  transcriptLanguage?: string;
  transcriptSource?: string;
  processedAt?: string;
  createdAt: string;
  size: number;
};

export type HistoryFacet = { value: string; count: number };

export type HistoryPageResponse = {
  items: HistoryItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalPages: number;
    totalGroups: number;
    totalItems: number;
  };
  summary: { uniqueChannels: number };
  facets: {
    channels: HistoryFacet[];
    models: HistoryFacet[];
    months: HistoryFacet[];
  };
};

export type BulkDownloadDocument = {
  filename: string;
  provider?: string;
  model: string;
  promptId: string;
  promptName: string;
  promptCode: string;
  processedAt?: string;
};

export type BulkDownloadVideo = {
  id: string;
  position: number;
  title: string;
  videoUrl?: string;
  channelName?: string;
  durationSeconds?: number;
  uploadDate?: string;
  transcriptLanguage?: string;
  processedAt?: string;
  documents: BulkDownloadDocument[];
};

export type BulkDownloadLibraryResponse = {
  generatedAt: string;
  videos: BulkDownloadVideo[];
};

export type BulkDownloadRequest = {
  videoIds: string[];
  documentFilenames: string[];
};

export type Settings = {
  activeProvider: ProviderId;
  selectedModels: Partial<Record<ProviderId, string>>;
  favoriteModels?: FavoriteModel[];
  minimumModelContextTokens?: number;
  outputRootDir?: string;
  analyticsEnabled?: boolean;
};

export type ProvidersResponse = {
  providers: Provider[];
  activeProvider: ProviderId;
  selectedModels: Settings["selectedModels"];
  favoriteModels?: FavoriteModel[];
  minimumModelContextTokens?: number;
  outputRootDir?: string;
  analyticsEnabled?: boolean;
};

export type FavoriteModelsResponse = {
  favorites: FavoriteModelOption[];
};

export type TextModalConfig = {
  title: string;
  subtitle?: string;
  chips?: ReactNode[];
  content: string;
  onDownloadTxt?: () => void;
  enableCopy?: boolean;
  isMarkdown?: boolean;
};

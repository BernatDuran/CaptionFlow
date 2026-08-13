import type { ReactNode } from "react";
import { Download, FileText, FolderOpen, ListChecks, Settings2, Sliders } from "lucide-react";

export type SettingsTab = "models" | "prompts" | "batch" | "general" | "storage" | "downloads";
export type BatchSettingsView = "planner" | "current" | "details";

export const CONTEXT_PRESETS = [0, 4000, 8000, 16000, 32000, 64000, 128000, 256000];

export const SETTINGS_TABS: { id: SettingsTab; label: string; icon: ReactNode }[] = [
  { id: "models", label: "Modelos AI", icon: <Settings2 size={16} /> },
  { id: "prompts", label: "Prompts", icon: <FileText size={16} /> },
  { id: "batch", label: "Procesamiento por lotes", icon: <ListChecks size={16} /> },
  { id: "downloads", label: "Descargas", icon: <Download size={16} /> },
  { id: "general", label: "General", icon: <Sliders size={16} /> },
  { id: "storage", label: "Almacenamiento", icon: <FolderOpen size={16} /> }
];

export function formatPreset(tokens: number) {
  if (tokens === 0) return "Sin filtro";
  return `${Math.round(tokens / 1000)}k`;
}

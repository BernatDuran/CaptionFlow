import type { ModelDefinition, ProviderId } from "../types";
import { getModelCapabilities } from "./modelCapabilities";

export const MODEL_CATALOG: Record<ProviderId, ModelDefinition[]> = {
  openai: [
    { id: "gpt-4.1-mini", label: "GPT-4.1 Mini", contextTokens: 128000, capabilities: getModelCapabilities("openai", "gpt-4.1-mini") },
    { id: "gpt-4.1", label: "GPT-4.1", contextTokens: 128000, capabilities: getModelCapabilities("openai", "gpt-4.1") },
    { id: "gpt-4o-mini", label: "GPT-4o Mini", contextTokens: 128000, capabilities: getModelCapabilities("openai", "gpt-4o-mini") }
  ],
  google: [
    { id: "gemini-2.0-flash", label: "Gemini 2.0 Flash", contextTokens: 1000000, capabilities: getModelCapabilities("google", "gemini-2.0-flash") },
    { id: "gemini-1.5-flash", label: "Gemini 1.5 Flash", contextTokens: 1000000, capabilities: getModelCapabilities("google", "gemini-1.5-flash") },
    { id: "gemini-1.5-pro", label: "Gemini 1.5 Pro", contextTokens: 2000000, capabilities: getModelCapabilities("google", "gemini-1.5-pro") }
  ],
  nanogpt: [
    { id: "qwen/qwen3.5-397b-a17b", label: "Qwen 3.5 397B A17B", contextTokens: 32000, capabilities: getModelCapabilities("nanogpt", "qwen/qwen3.5-397b-a17b") },
    { id: "gpt-4o-mini", label: "GPT-4o Mini", contextTokens: 128000, capabilities: getModelCapabilities("nanogpt", "gpt-4o-mini") },
    { id: "gemini-2.0-flash", label: "Gemini 2.0 Flash", contextTokens: 1000000, capabilities: getModelCapabilities("nanogpt", "gemini-2.0-flash") }
  ]
};

export const PROVIDERS: Array<{ id: ProviderId; name: string }> = [
  { id: "openai", name: "OpenAI" },
  { id: "google", name: "Google Gemini" },
  { id: "nanogpt", name: "Nano-GPT" }
];

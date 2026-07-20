import type { ProviderId } from "../types";

export type ModelCapabilities = {
  supportsTemperature: boolean;
};

export function getModelCapabilities(provider: ProviderId, modelId: string): ModelCapabilities {
  if (provider !== "openai") return { supportsTemperature: true };

  // Los modelos de razonamiento y las generaciones GPT-5 no aceptan controles
  // de muestreo en todos sus endpoints. El catálogo remoto no expone esta
  // capacidad de forma homogénea, por lo que se conserva una regla explícita.
  const usesFixedSampling = /^(o\d|gpt-5(?:$|[-.]))/i.test(modelId.trim());
  return { supportsTemperature: !usesFixedSampling };
}

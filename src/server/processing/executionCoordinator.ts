import { AppError } from "../types";

export type ProcessingModeSnapshot = {
  mode: "idle" | "manual" | "batch";
  manualJobs: number;
  batchId?: string;
};

const manualJobIds = new Set<string>();
let activeBatchId: string | undefined;
let configurationMutationActive = false;

function assertConfigurationStable() {
  if (configurationMutationActive) {
    throw new AppError(
      "PROCESS_CONFIGURATION_BUSY",
      "Espera a que termine el cambio de configuracion antes de iniciar un procesamiento.",
      409
    );
  }
}

export function acquireManualProcessing(jobId: string) {
  assertConfigurationStable();
  if (activeBatchId) {
    throw new AppError(
      "PROCESS_MODE_CONFLICT",
      "No se puede iniciar un proceso manual mientras hay un lote activo.",
      409
    );
  }
  manualJobIds.add(jobId);
}

export function releaseManualProcessing(jobId: string) {
  manualJobIds.delete(jobId);
}

export function acquireBatchProcessing(batchId: string) {
  assertConfigurationStable();
  if (activeBatchId && activeBatchId !== batchId) {
    throw new AppError("BATCH_ALREADY_ACTIVE", "Ya hay otro lote activo.", 409);
  }
  if (manualJobIds.size > 0) {
    throw new AppError(
      "PROCESS_MODE_CONFLICT",
      "No se puede iniciar un lote mientras hay un procesamiento manual activo.",
      409
    );
  }
  activeBatchId = batchId;
}

export function releaseBatchProcessing(batchId: string) {
  if (activeBatchId === batchId) activeBatchId = undefined;
}

export function getProcessingMode(): ProcessingModeSnapshot {
  if (activeBatchId) return { mode: "batch", manualJobs: manualJobIds.size, batchId: activeBatchId };
  if (manualJobIds.size > 0) return { mode: "manual", manualJobs: manualJobIds.size };
  return { mode: "idle", manualJobs: 0 };
}

export function acquireProcessingConfigurationMutation() {
  if (configurationMutationActive) {
    throw new AppError("PROCESS_CONFIGURATION_BUSY", "Ya hay un cambio de configuracion en curso.", 409);
  }
  if (activeBatchId || manualJobIds.size > 0) {
    throw new AppError(
      "PROCESS_MODE_CONFLICT",
      "No se puede modificar la configuracion de procesamiento mientras hay una ejecucion activa.",
      409
    );
  }
  configurationMutationActive = true;
  return () => {
    configurationMutationActive = false;
  };
}

export function resetExecutionCoordinatorForTests() {
  manualJobIds.clear();
  activeBatchId = undefined;
  configurationMutationActive = false;
}

import assert from "node:assert/strict";
import test from "node:test";
import { AppError } from "../types";
import {
  acquireBatchProcessing,
  acquireManualProcessing,
  acquireProcessingConfigurationMutation,
  getProcessingMode,
  releaseBatchProcessing,
  releaseManualProcessing,
  resetExecutionCoordinatorForTests
} from "./executionCoordinator";

test.afterEach(() => resetExecutionCoordinatorForTests());

test("blocks a batch while manual processing is active", () => {
  acquireManualProcessing("manual-1");
  assert.deepEqual(getProcessingMode(), { mode: "manual", manualJobs: 1 });
  assert.throws(
    () => acquireBatchProcessing("batch-1"),
    (error: unknown) => error instanceof AppError && error.code === "PROCESS_MODE_CONFLICT" && error.status === 409
  );
  releaseManualProcessing("manual-1");
  acquireBatchProcessing("batch-1");
  assert.deepEqual(getProcessingMode(), { mode: "batch", manualJobs: 0, batchId: "batch-1" });
});

test("blocks manual processing until the active batch releases the coordinator", () => {
  acquireBatchProcessing("batch-1");
  assert.throws(
    () => acquireManualProcessing("manual-1"),
    (error: unknown) => error instanceof AppError && error.code === "PROCESS_MODE_CONFLICT"
  );
  releaseBatchProcessing("batch-1");
  acquireManualProcessing("manual-1");
  assert.equal(getProcessingMode().mode, "manual");
});

test("allows several manual jobs without allowing a batch between them", () => {
  acquireManualProcessing("manual-1");
  acquireManualProcessing("manual-2");
  assert.equal(getProcessingMode().manualJobs, 2);
  releaseManualProcessing("manual-1");
  assert.throws(() => acquireBatchProcessing("batch-1"), AppError);
  releaseManualProcessing("manual-2");
  acquireBatchProcessing("batch-1");
});

test("configuration mutations and processing starts exclude each other", () => {
  const releaseConfiguration = acquireProcessingConfigurationMutation();
  assert.throws(() => acquireManualProcessing("manual-1"), (error: unknown) => (
    error instanceof AppError && error.code === "PROCESS_CONFIGURATION_BUSY"
  ));
  assert.throws(() => acquireBatchProcessing("batch-1"), (error: unknown) => (
    error instanceof AppError && error.code === "PROCESS_CONFIGURATION_BUSY"
  ));
  releaseConfiguration();

  acquireBatchProcessing("batch-1");
  assert.throws(() => acquireProcessingConfigurationMutation(), (error: unknown) => (
    error instanceof AppError && error.code === "PROCESS_MODE_CONFLICT"
  ));
  releaseBatchProcessing("batch-1");

  acquireManualProcessing("manual-1");
  assert.throws(() => acquireProcessingConfigurationMutation(), (error: unknown) => (
    error instanceof AppError && error.code === "PROCESS_MODE_CONFLICT"
  ));
});

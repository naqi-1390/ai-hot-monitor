export const POLL_INTERVAL_MS = 5000;
export const MAX_CONSECUTIVE_POLL_FAILURES = 3;

export function isRunActive(status) {
  return status === "queued" || status === "running";
}

export function hasActiveRuns(runs) {
  return runs.some((run) => isRunActive(run.status));
}

export function shouldRetryPolling(failureCount) {
  return failureCount < MAX_CONSECUTIVE_POLL_FAILURES;
}

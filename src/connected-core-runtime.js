import { SwarmAPIError, SwarmClientBase } from "./client-core.js";
import { computeLoopDelayMs, linkedAbortController, sleep } from "./runtime-utils.js";

const observerFailures = new WeakSet();

export class SwarmCoreExecutionUncertainError extends Error {
  constructor(stage, runId, leaseId) {
    super("Swarm connected Core outcome requires reconciliation; do not complete, release or reexecute this work automatically");
    this.name = "SwarmCoreExecutionUncertainError";
    this.code = "core_execution_reconciliation_required";
    this.retryable = false;
    this.stage = stage;
    this.runId = runId;
    this.leaseId = leaseId;
  }
}

function requireClient(client) {
  if (!(client instanceof SwarmClientBase)) {
    throw new Error("Connected Core execution requires a SwarmClient instance");
  }
}

function retryable(error) {
  if (error && typeof error === "object" && observerFailures.has(error)) return false;
  if (error instanceof SwarmAPIError) {
    return error.status === 408 || error.status === 429 || error.status >= 500;
  }
  return /abort|econn|fetch|network|socket|timed out|timeout/i.test(
    `${error?.name || ""} ${error?.message || ""}`
  );
}

function leaseWindow(lease, original, runId, ttlSeconds, began) {
  const timestamp = value => typeof value === "string" && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
  const expiry = timestamp(lease?.expires_at);
  const renewed = timestamp(lease?.renewed_at);
  const now = performance.now();
  // Charge the entire request round trip. Clock skew can shorten, never lengthen, a grant.
  const deadline = Math.min(began + Math.min(ttlSeconds * 1000, expiry - renewed),
    now + expiry - Date.now(), began + 2147483647) - 50;
  if (lease?.id !== original.id || lease.run_id !== runId || lease.status !== "active" ||
      !lease.core_id || !lease.leased_by_identity_id ||
      (original.core_id && lease.core_id !== original.core_id) ||
      (original.leased_by_identity_id && lease.leased_by_identity_id !== original.leased_by_identity_id) ||
      !Number.isFinite(deadline) || deadline <= now) {
    throw new SwarmCoreExecutionUncertainError("renew", runId, original.id);
  }
  return { expiry, deadline };
}

function startLeaseRenewal(client, runId, original, ttlSeconds, workController, first, began) {
  let window = leaseWindow(first, original, runId, ttlSeconds, began);
  const renewal = linkedAbortController(workController.signal);
  const signal = renewal.controller.signal;
  let error = null, latestLease = first, timer;
  const expired = () => new SwarmCoreExecutionUncertainError("renew", runId, original.id);
  function fail(reason) {
    if (signal.aborted) return;
    error = reason;
    workController.abort(reason);
  }
  function arm() {
    clearTimeout(timer);
    timer = setTimeout(() => fail(expired()), Math.max(0, window.deadline - performance.now()));
  }
  arm();
  async function renew() {
    while (!signal.aborted) {
      const remaining = window.deadline - performance.now();
      if (remaining < 50) return; // Leave only the independent expiry timer armed.
      await sleep(remaining / 2, signal);
      if (signal.aborted) return;
      const sent = performance.now();
      if (sent >= window.deadline) throw expired();
      const lease = await client.renewCoreRunLease(runId, original.id, { ttl_seconds: ttlSeconds }, { signal });
      if (signal.aborted) return;
      if (performance.now() >= window.deadline) throw expired();
      const next = leaseWindow(lease, first, runId, ttlSeconds, sent);
      latestLease = lease;
      if (next.expiry <= window.expiry) {
        // At a runtime cap the same absolute expiry is not a fresh TTL.
        window.deadline = Math.min(window.deadline, next.deadline);
        arm();
        return;
      }
      window = next;
      arm();
    }
  }
  renew().catch(fail);
  return {
    get error() { return error; },
    get latestLease() { return latestLease; },
    stop() {
      clearTimeout(timer);
      renewal.controller.abort();
      renewal.cleanup();
    }
  };
}

export function computeConnectedCoreLoopDelayMs(
  failureCount,
  baseMs,
  randomValue = Math.random()
) {
  return computeLoopDelayMs(failureCount, baseMs, randomValue);
}

export async function executeConnectedCoreAcquisition(
  client,
  acquisition,
  { ttlSeconds = 60, signal, onExecution } = {}
) {
  requireClient(client);
  const runId = acquisition?.run?.id;
  const leaseId = acquisition?.run_lease?.id;
  if (!runId || !leaseId) {
    throw new Error("Connected Core acquisition requires run and run_lease identifiers");
  }

  let completed = false;
  let runLease = acquisition.run_lease;
  const linked = linkedAbortController(signal);
  let renewal = null;
  let stage = "start";
  try {
    await client.startCoreRun(runId, leaseId, { signal: linked.controller.signal });
    stage = "renew";
    const began = performance.now();
    runLease = await client.renewCoreRunLease(
      runId,
      leaseId,
      { ttl_seconds: ttlSeconds },
      { signal: linked.controller.signal }
    );
    renewal = startLeaseRenewal(client, runId, acquisition.run_lease, ttlSeconds, linked.controller, runLease, began);
    stage = "execute";
    const execution = await client.executeCoreRun(runId, leaseId, {
      signal: linked.controller.signal
    });
    if (execution?.requires_runner) throw new SwarmCoreExecutionUncertainError("runner_required", runId, leaseId);
    const run = execution?.run && { ...execution.run };
    if (!run || run.id !== runId || run.status !== "succeeded") {
      throw new SwarmCoreExecutionUncertainError(stage, runId, leaseId);
    }
    // The server's completed outcome is authoritative before any local observer.
    completed = true;
    await renewal.stop();
    runLease = renewal.latestLease || runLease;
    if (typeof onExecution === "function") {
      try { await onExecution(execution); }
      catch (error) {
        const observerError = error && typeof error === "object" ? error : new Error("Connected Core observer failed");
        observerFailures.add(observerError);
        throw observerError;
      }
    }
    return { acquisition, execution, run, runLease };
  } catch (error) {
    if (completed) throw error;
    await renewal?.stop();
    runLease = renewal?.latestLease || runLease;
    if (renewal?.error) throw new SwarmCoreExecutionUncertainError("renew", runId, leaseId);
    const primaryError = error;
    if (primaryError instanceof SwarmAPIError && primaryError.status >= 400 && primaryError.status < 500 &&
        primaryError.status !== 408 && primaryError.status !== 429) throw primaryError;
    throw primaryError instanceof SwarmCoreExecutionUncertainError ? primaryError : new SwarmCoreExecutionUncertainError(stage, runId, leaseId);
  } finally {
    await renewal?.stop();
    linked.cleanup();
    // Release can terminalize an issued execution. Only the canonical owner may reconcile it.
  }
}

export async function runConnectedCoreOnce(
  client,
  { ttlSeconds = 60, signal, onExecution } = {}
) {
  requireClient(client);
  await client.recordCoreRunnerHeartbeat({ signal });
  const acquisition = await client.claimNextCoreRun(
    { ttl_seconds: ttlSeconds },
    { signal }
  );
  if (!acquisition) {
    return null;
  }
  return executeConnectedCoreAcquisition(client, acquisition, {
    ttlSeconds,
    signal,
    onExecution
  });
}

export async function runConnectedCoreLoop(
  client,
  {
    ttlSeconds = 60,
    pollIntervalMs = 3000,
    signal,
    onExecution,
    onIdle
  } = {}
) {
  requireClient(client);
  let failures = 0;
  while (!signal?.aborted) {
    try {
      const result = await runConnectedCoreOnce(client, {
        ttlSeconds,
        signal,
        onExecution
      });
      failures = 0;
      if (result !== null) {
        continue;
      }
      await onIdle?.();
    } catch (error) {
      if (error instanceof SwarmCoreExecutionUncertainError) throw error;
      if (signal?.aborted) {
        throw signal.reason || error;
      }
      if (!retryable(error)) {
        throw error;
      }
      failures += 1;
    }
    await sleep(
      computeConnectedCoreLoopDelayMs(failures, pollIntervalMs),
      signal
    );
  }
}

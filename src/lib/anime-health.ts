/**
 * Anime Primary API Health Tracker & Circuit Breaker
 *
 * Ensures AniList remains the primary data source at all times.
 * A single timeout or temporary rate-limit does NOT trigger emergency fallback.
 * Emergency fallback (Kitsu) is only activated after confirmed, consecutive primary outages.
 * Probes primary health periodically to auto-recover immediately when primary is back.
 */

export type HealthStatus = "HEALTHY" | "DEGRADED" | "OUTAGE";
export type PrimaryFailureKind = "rate_limit" | "timeout" | "server_error";

interface CircuitBreakerState {
  status: HealthStatus;
  consecutiveFailures: number;
  consecutiveTimeouts: number;
  cooldownUntil: number;
  lastFailureTime: number;
  lastSuccessTime: number;
  lastProbeTime: number;
}

const FAILURE_THRESHOLD = 3; // 3 consecutive persistent server errors required for OUTAGE
const TIMEOUT_THRESHOLD = 5; // 5 consecutive timeouts required before declaring OUTAGE
const PROBE_INTERVAL_MS = 45 * 1000; // Check primary health every 45s during outage
const DEGRADED_WINDOW_MS = 60 * 1000; // Reset consecutive failures if no new failure within 60s

const state: CircuitBreakerState = {
  status: "HEALTHY",
  consecutiveFailures: 0,
  consecutiveTimeouts: 0,
  cooldownUntil: 0,
  lastFailureTime: 0,
  lastSuccessTime: Date.now(),
  lastProbeTime: 0,
};

/**
 * Record a successful response from primary sources (AniList).
 * Immediately restores circuit breaker status to HEALTHY.
 */
export function recordPrimarySuccess(): void {
  state.consecutiveFailures = 0;
  state.consecutiveTimeouts = 0;
  state.cooldownUntil = 0;
  state.status = "HEALTHY";
  state.lastSuccessTime = Date.now();
}

/**
 * Record a failure from primary sources (after all internal retries have failed).
 * Distinguishes transient 429 rate-limits and timeouts from persistent 5xx outages
 * so concurrent 429s never trip a 45s OUTAGE.
 */
export function recordPrimaryFailure(
  kind: PrimaryFailureKind = "server_error",
  retryAfterMs?: number
): void {
  const now = Date.now();
  if (now - state.lastFailureTime > DEGRADED_WINDOW_MS) {
    state.consecutiveFailures = 0;
    state.consecutiveTimeouts = 0;
  }
  state.lastFailureTime = now;

  if (kind === "rate_limit") {
    // Transient 429: apply a short jittered backoff (never escalate to 45s OUTAGE)
    const jitter = Math.floor(Math.random() * 2500);
    const backoff = Math.min(Math.max(retryAfterMs || 4000, 2000) + jitter, 15_000);
    state.cooldownUntil = Math.max(state.cooldownUntil, now + backoff);
    if (state.status === "HEALTHY") {
      state.status = "DEGRADED";
    }
    return;
  }

  if (kind === "timeout") {
    state.consecutiveTimeouts += 1;
    if (state.consecutiveTimeouts >= TIMEOUT_THRESHOLD) {
      if (state.status !== "OUTAGE") {
        console.warn(`[Anime Circuit Breaker] Primary sources timed out ${state.consecutiveTimeouts} times. Activating emergency fallback.`);
      }
      state.status = "OUTAGE";
    } else if (state.status === "HEALTHY") {
      state.status = "DEGRADED";
    }
    return;
  }

  // Persistent 403 / 5xx server error
  state.consecutiveFailures += 1;
  if (state.consecutiveFailures >= FAILURE_THRESHOLD) {
    if (state.status !== "OUTAGE") {
      console.warn(`[Anime Circuit Breaker] Primary sources confirmed in OUTAGE (${state.consecutiveFailures} consecutive failures). Activating emergency fallback.`);
    }
    state.status = "OUTAGE";
  } else {
    state.status = "DEGRADED";
  }
}

/**
 * Check if primary source should be queried.
 * Respects short 429 rate-limit cooldowns and 45s OUTAGE probe intervals.
 */
export function shouldAttemptPrimary(): boolean {
  const now = Date.now();
  if (state.cooldownUntil > now) {
    return false;
  }
  if (state.status !== "OUTAGE") return true;

  // During outage, allow probing primary once every PROBE_INTERVAL_MS
  if (now - state.lastProbeTime > PROBE_INTERVAL_MS) {
    state.lastProbeTime = now;
    return true; // Probe attempt
  }

  return false;
}

/**
 * Check whether primary sources are currently deemed available.
 */
export function isPrimaryAvailable(): boolean {
  return state.status !== "OUTAGE";
}

/**
 * Get current health metrics for debugging/admin stats.
 */
export function getPrimaryHealthMetrics(): Readonly<CircuitBreakerState> {
  return { ...state };
}

/**
 * Explicitly probe AniList health.
 */
export async function probeAniListHealth(): Promise<boolean> {
  try {
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "CineStream/1.0",
      },
      body: JSON.stringify({
        query: "query { Media(id: 21, type: ANIME) { id } }",
      }),
      signal: AbortSignal.timeout(4000),
    });

    if (res.ok) {
      recordPrimarySuccess();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

import { Redis } from "@upstash/redis";
import {
  DAILY_TTL_SECONDS,
  ENV_TARGETS,
  FAILURE_THRESHOLD,
  INCIDENTS_LIMIT,
  MANUAL_CHECK_COOLDOWN_SEC,
  RECENT_CHECKS_LIMIT,
} from "./config";
import { getLastNDaysKeys, getSaoPauloParts } from "./time";
import type {
  CheckResult,
  DailyStats,
  EnvDailyBucket,
  EnvId,
  EnvState,
  Incident,
  MonitorSnapshot,
  TransitionType,
  WindowUptime,
} from "./types";

const STATE_KEY = "pje:state";
const INCIDENTS_KEY = "pje:incidents";
const MANUAL_COOLDOWN_KEY = "pje:cooldown:manual";

function checksKey(env: EnvId): string {
  return `pje:checks:${env}`;
}

function dailyKey(dateKey: string): string {
  return `pje:daily:${dateKey}`;
}

function getRedisCredentials(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    process.env.KV_REST_API_URL?.trim();
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    process.env.KV_REST_API_TOKEN?.trim();

  if (!url || !token) return null;
  return { url, token };
}

export function isRedisConfigured(): boolean {
  return getRedisCredentials() !== null;
}

let cachedRedis: Redis | null = null;

export function getRedisClient(): Redis | null {
  const creds = getRedisCredentials();
  if (!creds) return null;
  if (!cachedRedis) {
    cachedRedis = new Redis({ url: creds.url, token: creds.token });
  }
  return cachedRedis;
}

export function createInitialEnvState(env: EnvId): EnvState {
  return {
    env,
    status: "UP",
    layer: "NONE",
    consecutiveFailures: 0,
    firstFailureAt: null,
    lastCheckedAt: null,
    lastStatusChangeAt: null,
    lastLatencyMs: null,
    lastHttpCode: null,
    lastSsoHttpCode: null,
    lastError: null,
    activeIncidentId: null,
    activeIncidentNotified: false,
  };
}

export function createEmptyDailyBucket(): EnvDailyBucket {
  return {
    up: 0,
    degraded: 0,
    down: 0,
    latencySum: 0,
    checks: 0,
    incidents: 0,
  };
}

export function createEmptyDailyStats(date: string): DailyStats {
  return {
    date,
    envs: {
      "1g": createEmptyDailyBucket(),
      "2g": createEmptyDailyBucket(),
    },
  };
}

function parseJsonItem<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  return raw as T;
}

export interface StateTransitionOutput {
  nextState: EnvState;
  transition: TransitionType;
  openedIncident: Incident | null;
  closedIncident: Incident | null;
}

/**
 * Máquina de estados pura para aplicar debounce de falhas e abertura/fechamento de incidentes.
 */
export function computeNextStateAndIncident(
  prevState: EnvState,
  check: CheckResult,
  options: { failureThreshold?: number; incidentIdFactory?: () => string } = {}
): StateTransitionOutput {
  const failureThreshold = options.failureThreshold ?? FAILURE_THRESHOLD;
  const makeId =
    options.incidentIdFactory ??
    (() => `${check.env}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

  if (check.status === "DOWN") {
    const consecutiveFailures = prevState.consecutiveFailures + 1;
    const firstFailureAt = prevState.firstFailureAt ?? check.checkedAt;
    const wasDown = prevState.status === "DOWN";

    const baseState: EnvState = {
      env: check.env,
      status: "DOWN",
      layer: check.layer,
      consecutiveFailures,
      firstFailureAt,
      lastCheckedAt: check.checkedAt,
      lastStatusChangeAt: wasDown
        ? prevState.lastStatusChangeAt
        : check.checkedAt,
      lastLatencyMs: check.latencyMs,
      lastHttpCode: check.httpCode,
      lastSsoHttpCode: check.ssoHttpCode,
      lastError: check.reason,
      activeIncidentId: prevState.activeIncidentId,
      activeIncidentNotified: prevState.activeIncidentNotified,
    };

    if (!prevState.activeIncidentId && consecutiveFailures >= failureThreshold) {
      const openedIncident: Incident = {
        id: makeId(),
        env: check.env,
        startedAt: firstFailureAt,
        endedAt: null,
        durationSec: null,
        layer: check.layer,
        httpCode: check.httpCode ?? check.ssoHttpCode,
        reason: check.reason,
      };
      return {
        nextState: {
          ...baseState,
          activeIncidentId: openedIncident.id,
          activeIncidentNotified: false,
        },
        transition: "DOWN_CONFIRMED",
        openedIncident,
        closedIncident: null,
      };
    }

    return {
      nextState: baseState,
      transition: "NONE",
      openedIncident: null,
      closedIncident: null,
    };
  }

  // UP ou DEGRADED
  const statusChanged = prevState.status !== check.status;
  let closedIncident: Incident | null = null;
  let transition: TransitionType = "NONE";

  if (prevState.activeIncidentId) {
    transition = "RECOVERED";
    closedIncident = {
      id: prevState.activeIncidentId,
      env: check.env,
      startedAt: prevState.firstFailureAt ?? prevState.lastStatusChangeAt ?? check.checkedAt,
      endedAt: check.checkedAt,
      durationSec: null, // preenchido com precisão usando startedAt do incidente salvo
      layer: prevState.layer,
      httpCode: check.httpCode ?? check.ssoHttpCode,
      reason: prevState.lastError ?? "Indisponibilidade",
      recoveryReason: check.reason,
    };
  }

  const nextState: EnvState = {
    env: check.env,
    status: check.status,
    layer: "NONE",
    consecutiveFailures: 0,
    firstFailureAt: null,
    lastCheckedAt: check.checkedAt,
    lastStatusChangeAt: statusChanged
      ? check.checkedAt
      : prevState.lastStatusChangeAt ?? check.checkedAt,
    lastLatencyMs: check.latencyMs,
    lastHttpCode: check.httpCode,
    lastSsoHttpCode: check.ssoHttpCode,
    lastError: check.status === "DEGRADED" ? check.reason : null,
    activeIncidentId: null,
    activeIncidentNotified: false,
  };

  return {
    nextState,
    transition,
    openedIncident: null,
    closedIncident,
  };
}

export function applyCheckToDailyStats(
  daily: DailyStats,
  check: CheckResult,
  openedIncident: boolean
): DailyStats {
  const prevBucket = daily.envs[check.env] ?? createEmptyDailyBucket();
  const nextBucket: EnvDailyBucket = {
    up: prevBucket.up + (check.status === "UP" ? 1 : 0),
    degraded: prevBucket.degraded + (check.status === "DEGRADED" ? 1 : 0),
    down: prevBucket.down + (check.status === "DOWN" ? 1 : 0),
    latencySum: prevBucket.latencySum + check.latencyMs,
    checks: prevBucket.checks + 1,
    incidents: prevBucket.incidents + (openedIncident ? 1 : 0),
  };

  return {
    date: daily.date,
    envs: {
      ...daily.envs,
      [check.env]: nextBucket,
    },
  };
}

export function summarizeWindow(dailyList: DailyStats[], env: EnvId): WindowUptime {
  let up = 0;
  let degraded = 0;
  let down = 0;
  let latencySum = 0;
  let checks = 0;
  let incidents = 0;

  for (const day of dailyList) {
    const b = day.envs?.[env];
    if (!b) continue;
    up += b.up;
    degraded += b.degraded;
    down += b.down;
    latencySum += b.latencySum;
    checks += b.checks;
    incidents += b.incidents;
  }

  return {
    uptimePct: checks > 0 ? Number((((up + degraded) / checks) * 100).toFixed(2)) : null,
    avgLatencyMs: checks > 0 ? Math.round(latencySum / checks) : null,
    totalChecks: checks,
    downChecks: down,
    incidents,
  };
}

export interface RecordedCycleOutcome {
  results: CheckResult[];
  transitions: Array<{
    env: EnvId;
    transition: TransitionType;
    check: CheckResult;
    incident: Incident | null;
  }>;
  nextStates: Record<EnvId, EnvState>;
}

async function resolveAndCloseIncident(
  redis: Redis,
  incidentStub: Incident
): Promise<Incident> {
  const recent = await redis.lrange<unknown>(INCIDENTS_KEY, 0, 29);
  const endMs = new Date(incidentStub.endedAt ?? new Date().toISOString()).getTime();

  for (let idx = 0; idx < recent.length; idx++) {
    const parsed = parseJsonItem<Incident>(recent[idx]);
    if (parsed && parsed.id === incidentStub.id) {
      const startMs = new Date(parsed.startedAt).getTime();
      const durationSec = Math.max(0, Math.round((endMs - startMs) / 1000));
      const updated: Incident = {
        ...parsed,
        endedAt: incidentStub.endedAt,
        durationSec,
        recoveryReason: incidentStub.recoveryReason,
      };
      await redis.lset(INCIDENTS_KEY, idx, updated);
      return updated;
    }
  }

  // Fallback caso o incidente seja mais antigo que os 30 primeiros
  const startMs = new Date(incidentStub.startedAt).getTime();
  return {
    ...incidentStub,
    durationSec: Math.max(0, Math.round((endMs - startMs) / 1000)),
  };
}

export async function recordCheckCycle(
  results: CheckResult[]
): Promise<RecordedCycleOutcome> {
  const redis = getRedisClient();
  const now = new Date();
  const dateKey = getSaoPauloParts(now).dateKey;

  if (!redis) {
    // Modo sem Redis (apenas retorno em memória sem persistência)
    const fallbackStates: Record<EnvId, EnvState> = {
      "1g": createInitialEnvState("1g"),
      "2g": createInitialEnvState("2g"),
    };
    const transitions = results.map((check) => {
      const out = computeNextStateAndIncident(fallbackStates[check.env], check);
      fallbackStates[check.env] = out.nextState;
      return {
        env: check.env,
        transition: out.transition,
        check,
        incident: out.openedIncident ?? out.closedIncident,
      };
    });
    return { results, transitions, nextStates: fallbackStates };
  }

  const [rawStates, rawDaily] = await Promise.all([
    redis.get<Record<EnvId, EnvState>>(STATE_KEY),
    redis.get<DailyStats>(dailyKey(dateKey)),
  ]);

  const currentStates: Record<EnvId, EnvState> = {
    "1g": parseJsonItem<EnvState>(rawStates?.["1g"]) ?? createInitialEnvState("1g"),
    "2g": parseJsonItem<EnvState>(rawStates?.["2g"]) ?? createInitialEnvState("2g"),
  };

  let daily = parseJsonItem<DailyStats>(rawDaily) ?? createEmptyDailyStats(dateKey);
  const nextStates: Record<EnvId, EnvState> = { ...currentStates };
  const transitions: RecordedCycleOutcome["transitions"] = [];

  const pipeline = redis.pipeline();

  for (const check of results) {
    const out = computeNextStateAndIncident(currentStates[check.env], check);
    nextStates[check.env] = out.nextState;

    pipeline.lpush(checksKey(check.env), check);
    pipeline.ltrim(checksKey(check.env), 0, RECENT_CHECKS_LIMIT - 1);

    if (out.openedIncident) {
      pipeline.lpush(INCIDENTS_KEY, out.openedIncident);
      pipeline.ltrim(INCIDENTS_KEY, 0, INCIDENTS_LIMIT - 1);
    }

    let finalIncident: Incident | null = out.openedIncident;
    if (out.closedIncident) {
      finalIncident = await resolveAndCloseIncident(redis, out.closedIncident);
    }

    daily = applyCheckToDailyStats(daily, check, Boolean(out.openedIncident));

    transitions.push({
      env: check.env,
      transition: out.transition,
      check,
      incident: finalIncident,
    });
  }

  pipeline.set(STATE_KEY, nextStates);
  pipeline.set(dailyKey(dateKey), daily, { ex: DAILY_TTL_SECONDS });

  await pipeline.exec();

  return { results, transitions, nextStates };
}

export async function getMonitorSnapshot(): Promise<MonitorSnapshot> {
  const now = new Date();
  const generatedAt = now.toISOString();
  const telegramConfigured = Boolean(
    process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim()
  );

  const defaultStates: Record<EnvId, EnvState> = {
    "1g": createInitialEnvState("1g"),
    "2g": createInitialEnvState("2g"),
  };

  const redis = getRedisClient();
  if (!redis) {
    const emptyWin: WindowUptime = {
      uptimePct: null,
      avgLatencyMs: null,
      totalChecks: 0,
      downChecks: 0,
      incidents: 0,
    };
    return {
      configured: false,
      telegramConfigured,
      generatedAt,
      targets: ENV_TARGETS,
      states: defaultStates,
      recentChecks: { "1g": [], "2g": [] },
      incidents: [],
      daily: [],
      windows: {
        "1g": { today: emptyWin, last7d: emptyWin, last30d: emptyWin },
        "2g": { today: emptyWin, last7d: emptyWin, last30d: emptyWin },
      },
    };
  }

  const dayKeys = getLastNDaysKeys(30, now);
  const dailyRedisKeys = dayKeys.map(dailyKey);

  const [rawStates, rawChecks1g, rawChecks2g, rawIncidents, rawDailyList] =
    await Promise.all([
      redis.get<Record<EnvId, EnvState>>(STATE_KEY),
      redis.lrange<unknown>(checksKey("1g"), 0, 287), // últimas 24h (288 checks de 5 min)
      redis.lrange<unknown>(checksKey("2g"), 0, 287),
      redis.lrange<unknown>(INCIDENTS_KEY, 0, 49),
      redis.mget<unknown[]>(...dailyRedisKeys),
    ]);

  const states: Record<EnvId, EnvState> = {
    "1g": parseJsonItem<EnvState>(rawStates?.["1g"]) ?? defaultStates["1g"],
    "2g": parseJsonItem<EnvState>(rawStates?.["2g"]) ?? defaultStates["2g"],
  };

  const recentChecks: Record<EnvId, CheckResult[]> = {
    "1g": (rawChecks1g ?? [])
      .map((item) => parseJsonItem<CheckResult>(item))
      .filter((item): item is CheckResult => Boolean(item)),
    "2g": (rawChecks2g ?? [])
      .map((item) => parseJsonItem<CheckResult>(item))
      .filter((item): item is CheckResult => Boolean(item)),
  };

  const incidents: Incident[] = (rawIncidents ?? [])
    .map((item) => parseJsonItem<Incident>(item))
    .filter((item): item is Incident => Boolean(item));

  const daily: DailyStats[] = dayKeys.map((key, idx) => {
    const parsed = parseJsonItem<DailyStats>(rawDailyList?.[idx]);
    return parsed ?? createEmptyDailyStats(key);
  });

  const buildWindows = (env: EnvId) => ({
    today: summarizeWindow(daily.slice(0, 1), env),
    last7d: summarizeWindow(daily.slice(0, 7), env),
    last30d: summarizeWindow(daily, env),
  });

  return {
    configured: true,
    telegramConfigured,
    generatedAt,
    targets: ENV_TARGETS,
    states,
    recentChecks,
    incidents,
    daily,
    windows: {
      "1g": buildWindows("1g"),
      "2g": buildWindows("2g"),
    },
  };
}

export async function markIncidentNotified(envs: EnvId[]): Promise<void> {
  if (envs.length === 0) return;
  const redis = getRedisClient();
  if (!redis) return;

  const rawStates = await redis.get<Record<EnvId, EnvState>>(STATE_KEY);
  const currentStates: Record<EnvId, EnvState> = {
    "1g": parseJsonItem<EnvState>(rawStates?.["1g"]) ?? createInitialEnvState("1g"),
    "2g": parseJsonItem<EnvState>(rawStates?.["2g"]) ?? createInitialEnvState("2g"),
  };

  for (const env of envs) {
    if (currentStates[env].activeIncidentId) {
      currentStates[env] = {
        ...currentStates[env],
        activeIncidentNotified: true,
      };
    }
  }

  await redis.set(STATE_KEY, currentStates);
}

export async function tryAcquireManualCooldown(): Promise<boolean> {
  const redis = getRedisClient();
  if (!redis) return true;
  const result = await redis.set(MANUAL_COOLDOWN_KEY, "1", {
    nx: true,
    ex: MANUAL_CHECK_COOLDOWN_SEC,
  });
  return result === "OK";
}

export async function tryAcquireSummaryLock(
  summaryType: "morning" | "weekly",
  dateKey: string
): Promise<boolean> {
  const redis = getRedisClient();
  if (!redis) return true;
  const key = `pje:summary:sent:${summaryType}:${dateKey}`;
  const result = await redis.set(key, "1", {
    nx: true,
    ex: 60 * 60 * 48, // 48h idempotência
  });
  return result === "OK";
}

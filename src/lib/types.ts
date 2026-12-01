export type EnvId = "1g" | "2g";

export type CheckStatus = "UP" | "DEGRADED" | "DOWN";

export type FailureLayer = "NONE" | "PJE_ALB" | "SSO" | "NETWORK";

export type TransitionType = "NONE" | "DOWN_CONFIRMED" | "RECOVERED";

export interface EnvTarget {
  id: EnvId;
  name: string;
  shortName: string;
  baseUrl: string;
  loginUrl: string;
}

export interface CheckResult {
  env: EnvId;
  checkedAt: string;
  status: CheckStatus;
  layer: FailureLayer;
  httpCode: number | null;
  ssoHttpCode: number | null;
  latencyMs: number;
  pjeLatencyMs: number;
  ssoLatencyMs: number | null;
  reason: string;
  finalUrl: string | null;
}

export interface EnvState {
  env: EnvId;
  status: CheckStatus;
  layer: FailureLayer;
  consecutiveFailures: number;
  firstFailureAt: string | null;
  lastCheckedAt: string | null;
  lastStatusChangeAt: string | null;
  lastLatencyMs: number | null;
  lastHttpCode: number | null;
  lastSsoHttpCode: number | null;
  lastError: string | null;
  activeIncidentId: string | null;
  activeIncidentNotified?: boolean;
}

export interface Incident {
  id: string;
  env: EnvId;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  layer: FailureLayer;
  httpCode: number | null;
  reason: string;
  recoveryReason?: string;
}

export interface EnvDailyBucket {
  up: number;
  degraded: number;
  down: number;
  latencySum: number;
  checks: number;
  incidents: number;
}

export interface DailyStats {
  date: string;
  envs: Record<EnvId, EnvDailyBucket>;
}

export interface WindowUptime {
  uptimePct: number | null;
  avgLatencyMs: number | null;
  totalChecks: number;
  downChecks: number;
  incidents: number;
}

export interface MonitorSnapshot {
  configured: boolean;
  telegramConfigured: boolean;
  generatedAt: string;
  targets: EnvTarget[];
  states: Record<EnvId, EnvState>;
  recentChecks: Record<EnvId, CheckResult[]>;
  incidents: Incident[];
  daily: DailyStats[];
  windows: Record<EnvId, {
    today: WindowUptime;
    last7d: WindowUptime;
    last30d: WindowUptime;
  }>;
}

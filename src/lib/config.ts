import type { EnvId, EnvTarget } from "./types";

export const TIMEZONE = "America/Sao_Paulo";

function readPositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export const CHECK_TIMEOUT_MS = readPositiveInt(process.env.CHECK_TIMEOUT_MS, 8000);
export const DEGRADED_LATENCY_MS = readPositiveInt(process.env.DEGRADED_LATENCY_MS, 5000);
export const FAILURE_THRESHOLD = readPositiveInt(process.env.FAILURE_THRESHOLD, 2);

export const RECENT_CHECKS_LIMIT = 2016; // 7 dias * 288 checks/dia (5 min)
export const INCIDENTS_LIMIT = 500;
export const DAILY_TTL_SECONDS = 60 * 60 * 24 * 180; // 180 dias
export const MANUAL_CHECK_COOLDOWN_SEC = 30;

export const EXPECTED_SSO_HOST =
  process.env.PJE_SSO_HOST?.trim() || "sso.stg.cloud.pje.jus.br";

export const MONITOR_USER_AGENT =
  "Mozilla/5.0 (compatible; MonitorPJe-TJES/1.0; +https://suptec.pje.tjes.jus.br)";

export const BUSINESS_HOURS = {
  startHour: 7,
  endHour: 19,
};

export const ENV_TARGETS: EnvTarget[] = [
  {
    id: "1g",
    name: "SUPTEC 1G",
    shortName: "1G",
    baseUrl: "https://suptec.pje.tjes.jus.br/pje",
    loginUrl:
      process.env.PJE_1G_URL?.trim() ||
      "https://suptec.pje.tjes.jus.br/pje/login.seam",
  },
  {
    id: "2g",
    name: "SUPTEC 2G",
    shortName: "2G",
    baseUrl: "https://suptec.pje.tjes.jus.br/pje2g",
    loginUrl:
      process.env.PJE_2G_URL?.trim() ||
      "https://suptec.pje.tjes.jus.br/pje2g/login.seam",
  },
];

export const TARGET_MAP: Record<EnvId, EnvTarget> = {
  "1g": ENV_TARGETS[0],
  "2g": ENV_TARGETS[1],
};

import {
  CHECK_TIMEOUT_MS,
  DEGRADED_LATENCY_MS,
  ENV_TARGETS,
  EXPECTED_SSO_HOST,
  MONITOR_USER_AGENT,
} from "./config";
import type { CheckResult, CheckStatus, EnvTarget, FailureLayer } from "./types";

export interface CheckerOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  degradedLatencyMs?: number;
  now?: () => Date;
}

const VALID_LOGIN_MARKERS = [
  "processo judicial eletrônico",
  "processo judicial eletronico",
  "kc-form-login",
  "kc-login",
  "entrar com certificado",
  "pjeoffice",
  "javax.faces",
  "richfaces",
  "auth/resources/",
  'id="username"',
  'name="username"',
  'type="password"',
];

const ERROR_BODY_MARKERS = [
  "503 service temporarily unavailable",
  "service temporarily unavailable",
  "502 bad gateway",
  "504 gateway",
  "http status 500",
  "internal server error",
  "erro inesperado",
  "página não encontrada",
  "pagina nao encontrada",
  "we are sorry",
  "invalid parameter: redirect_uri",
  "client not found",
];

function containsAny(haystackLower: string, markers: string[]): boolean {
  return markers.some((marker) => haystackLower.includes(marker));
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function isSsoUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.hostname === EXPECTED_SSO_HOST ||
      parsed.hostname.includes("sso.") ||
      parsed.pathname.includes("/auth/realms/")
    );
  } catch {
    return false;
  }
}

async function readBodyLimited(res: Response, maxChars = 65_536): Promise<string> {
  try {
    const text = await res.text();
    return text.length > maxChars ? text.slice(0, maxChars) : text;
  } catch {
    return "";
  }
}

function classifyHtmlBody(
  body: string,
  status: number,
  layerOnError: FailureLayer,
  finalUrl: string,
  totalLatencyMs: number,
  degradedLatencyMs: number
): { status: CheckStatus; layer: FailureLayer; reason: string } {
  const lower = body.toLowerCase();

  if (status >= 400) {
    const snippet = lower.includes("service temporarily unavailable")
      ? "503 Service Temporarily Unavailable"
      : `HTTP ${status}`;
    return {
      status: "DOWN",
      layer: layerOnError,
      reason:
        layerOnError === "SSO"
          ? `SSO retornou ${snippet}`
          : `PJe retornou ${snippet}`,
    };
  }

  // Meta refresh sem conteúdo de login indica página intermediária / estática apenas
  const hasMetaRefreshOnly =
    lower.includes('http-equiv="refresh"') && !containsAny(lower, VALID_LOGIN_MARKERS);
  if (hasMetaRefreshOnly) {
    return {
      status: "DOWN",
      layer: "PJE_ALB",
      reason: "Página estática de redirecionamento sem carregar login.seam",
    };
  }

  const hasValidMarker = containsAny(lower, VALID_LOGIN_MARKERS);
  const hasErrorMarker = containsAny(lower, ERROR_BODY_MARKERS);

  if (hasErrorMarker && !hasValidMarker) {
    return {
      status: "DOWN",
      layer: layerOnError,
      reason:
        layerOnError === "SSO"
          ? `Página de erro no SSO (${finalUrl})`
          : "Página de erro retornada pelo PJe",
    };
  }

  if (!hasValidMarker) {
    return {
      status: "DOWN",
      layer: layerOnError,
      reason: "Resposta 200 sem conteúdo esperado da tela de login do PJe",
    };
  }

  if (totalLatencyMs > degradedLatencyMs) {
    return {
      status: "DEGRADED",
      layer: "NONE",
      reason: `Login disponível, mas lento (${Math.round(totalLatencyMs)} ms)`,
    };
  }

  return {
    status: "UP",
    layer: "NONE",
    reason:
      layerOnError === "SSO"
        ? "Login PJe e SSO respondendo normalmente"
        : "Login PJe respondendo normalmente",
  };
}

function describeFetchError(err: unknown, timeoutMs: number): string {
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      return `Timeout após ${Math.round(timeoutMs / 1000)}s sem resposta`;
    }
    return err.message || "Falha de conexão";
  }
  return "Erro de rede desconhecido";
}

export async function checkEnvironment(
  target: EnvTarget,
  options: CheckerOptions = {}
): Promise<CheckResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? CHECK_TIMEOUT_MS;
  const degradedLatencyMs = options.degradedLatencyMs ?? DEGRADED_LATENCY_MS;
  const checkedAt = (options.now ? options.now() : new Date()).toISOString();

  const headers = {
    "User-Agent": MONITOR_USER_AGENT,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Cache-Control": "no-cache",
  };

  const t0 = performance.now();
  let res1: Response;

  try {
    res1 = await fetchImpl(target.loginUrl, {
      method: "GET",
      redirect: "manual",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const pjeLatencyMs = Math.round(performance.now() - t0);
    return {
      env: target.id,
      checkedAt,
      status: "DOWN",
      layer: "NETWORK",
      httpCode: null,
      ssoHttpCode: null,
      latencyMs: pjeLatencyMs,
      pjeLatencyMs,
      ssoLatencyMs: null,
      reason: `Falha ao conectar no PJe: ${describeFetchError(err, timeoutMs)}`,
      finalUrl: null,
    };
  }

  const pjeLatencyMs = Math.round(performance.now() - t0);

  // Caso 1: Redirect (esperado para o SSO Keycloak)
  if (isRedirectStatus(res1.status)) {
    const rawLocation = res1.headers.get("location");
    await res1.body?.cancel().catch(() => {});

    if (!rawLocation) {
      return {
        env: target.id,
        checkedAt,
        status: "DOWN",
        layer: "PJE_ALB",
        httpCode: res1.status,
        ssoHttpCode: null,
        latencyMs: pjeLatencyMs,
        pjeLatencyMs,
        ssoLatencyMs: null,
        reason: `HTTP ${res1.status} sem cabeçalho Location`,
        finalUrl: null,
      };
    }

    const nextUrl = new URL(rawLocation, target.loginUrl).toString();
    const redirectingToSso = isSsoUrl(nextUrl);
    const t1 = performance.now();

    let res2: Response;
    try {
      res2 = await fetchImpl(nextUrl, {
        method: "GET",
        redirect: "follow",
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const ssoLatencyMs = Math.round(performance.now() - t1);
      const totalLatency = pjeLatencyMs + ssoLatencyMs;
      return {
        env: target.id,
        checkedAt,
        status: "DOWN",
        layer: redirectingToSso ? "SSO" : "NETWORK",
        httpCode: res1.status,
        ssoHttpCode: null,
        latencyMs: totalLatency,
        pjeLatencyMs,
        ssoLatencyMs,
        reason: `${redirectingToSso ? "Falha ao conectar no SSO" : "Falha após redirect"}: ${describeFetchError(err, timeoutMs)}`,
        finalUrl: nextUrl,
      };
    }

    const ssoLatencyMs = Math.round(performance.now() - t1);
    const totalLatency = pjeLatencyMs + ssoLatencyMs;
    const body2 = await readBodyLimited(res2);
    const finalUrl = res2.url || nextUrl;
    const finalIsSso = redirectingToSso || isSsoUrl(finalUrl);

    const classified = classifyHtmlBody(
      body2,
      res2.status,
      finalIsSso ? "SSO" : "PJE_ALB",
      finalUrl,
      totalLatency,
      degradedLatencyMs
    );

    return {
      env: target.id,
      checkedAt,
      status: classified.status,
      layer: classified.layer,
      httpCode: res1.status,
      ssoHttpCode: res2.status,
      latencyMs: totalLatency,
      pjeLatencyMs,
      ssoLatencyMs,
      reason: classified.reason,
      finalUrl,
    };
  }

  // Caso 2: Resposta direta (200 OK ou erro 4xx/5xx direto no ALB/PJe)
  const body1 = await readBodyLimited(res1);
  const classified = classifyHtmlBody(
    body1,
    res1.status,
    "PJE_ALB",
    res1.url || target.loginUrl,
    pjeLatencyMs,
    degradedLatencyMs
  );

  return {
    env: target.id,
    checkedAt,
    status: classified.status,
    layer: classified.layer,
    httpCode: res1.status,
    ssoHttpCode: null,
    latencyMs: pjeLatencyMs,
    pjeLatencyMs,
    ssoLatencyMs: null,
    reason: classified.reason,
    finalUrl: res1.url || target.loginUrl,
  };
}

export async function checkAllEnvironments(
  options: CheckerOptions = {}
): Promise<CheckResult[]> {
  return Promise.all(
    ENV_TARGETS.map((target) => checkEnvironment(target, options))
  );
}

import { describe, expect, it } from "vitest";
import {
  applyCheckToDailyStats,
  computeNextStateAndIncident,
  createEmptyDailyStats,
  createInitialEnvState,
  summarizeWindow,
} from "@/lib/storage";
import type { CheckResult } from "@/lib/types";

function makeCheck(
  overrides: Partial<CheckResult> = {}
): CheckResult {
  return {
    env: "1g",
    checkedAt: "2026-11-27T12:00:00.000Z",
    status: "UP",
    layer: "NONE",
    httpCode: 302,
    ssoHttpCode: 200,
    latencyMs: 320,
    pjeLatencyMs: 120,
    ssoLatencyMs: 200,
    reason: "OK",
    finalUrl: "https://sso.stg.cloud.pje.jus.br/auth",
    ...overrides,
  };
}

describe("computeNextStateAndIncident", () => {
  it("aplica debounce de 2 falhas antes de abrir incidente e usa startedAt da 1ª falha", () => {
    const s0 = createInitialEnvState("1g");

    // 1ª falha: registra estado DOWN, mas não abre incidente nem dispara transição
    const step1 = computeNextStateAndIncident(
      s0,
      makeCheck({
        status: "DOWN",
        layer: "PJE_ALB",
        httpCode: 503,
        checkedAt: "2026-11-27T12:00:00.000Z",
        reason: "PJe retornou 503",
      }),
      { failureThreshold: 2, incidentIdFactory: () => "inc-1" }
    );

    expect(step1.transition).toBe("NONE");
    expect(step1.openedIncident).toBeNull();
    expect(step1.nextState.consecutiveFailures).toBe(1);
    expect(step1.nextState.firstFailureAt).toBe("2026-11-27T12:00:00.000Z");

    // 2ª falha: confirma incidente com startedAt da 1ª falha
    const step2 = computeNextStateAndIncident(
      step1.nextState,
      makeCheck({
        status: "DOWN",
        layer: "PJE_ALB",
        httpCode: 503,
        checkedAt: "2026-11-27T12:05:00.000Z",
        reason: "PJe retornou 503",
      }),
      { failureThreshold: 2, incidentIdFactory: () => "inc-1" }
    );

    expect(step2.transition).toBe("DOWN_CONFIRMED");
    expect(step2.openedIncident?.id).toBe("inc-1");
    expect(step2.openedIncident?.startedAt).toBe("2026-11-27T12:00:00.000Z");
    expect(step2.nextState.activeIncidentId).toBe("inc-1");
    expect(step2.nextState.activeIncidentNotified).toBe(false);

    // 3ª falha: continua DOWN sem spammar transição e preserva activeIncidentNotified=false
    const step3 = computeNextStateAndIncident(
      step2.nextState,
      makeCheck({
        status: "DOWN",
        layer: "PJE_ALB",
        httpCode: 503,
        checkedAt: "2026-11-27T12:10:00.000Z",
      }),
      { failureThreshold: 2 }
    );
    expect(step3.transition).toBe("NONE");
    expect(step3.openedIncident).toBeNull();
    expect(step3.nextState.activeIncidentNotified).toBe(false);

    // Recuperação
    const step4 = computeNextStateAndIncident(
      step3.nextState,
      makeCheck({
        status: "UP",
        checkedAt: "2026-11-27T12:20:00.000Z",
      }),
      { failureThreshold: 2 }
    );
    expect(step4.transition).toBe("RECOVERED");
    expect(step4.closedIncident?.id).toBe("inc-1");
    expect(step4.nextState.activeIncidentId).toBeNull();
    expect(step4.nextState.activeIncidentNotified).toBe(false);
    expect(step4.nextState.consecutiveFailures).toBe(0);
  });

  it("zera falha isolada quando volta a responder UP antes do threshold", () => {
    const s0 = createInitialEnvState("2g");
    const s1 = computeNextStateAndIncident(
      s0,
      makeCheck({ env: "2g", status: "DOWN", layer: "NETWORK" }),
      { failureThreshold: 2 }
    );
    const s2 = computeNextStateAndIncident(
      s1.nextState,
      makeCheck({ env: "2g", status: "UP" }),
      { failureThreshold: 2 }
    );

    expect(s2.transition).toBe("NONE");
    expect(s2.closedIncident).toBeNull();
    expect(s2.nextState.consecutiveFailures).toBe(0);
  });
});

describe("daily aggregation and summarizeWindow", () => {
  it("calcula uptime % e latência média corretamente", () => {
    let day = createEmptyDailyStats("2026-11-27");
    day = applyCheckToDailyStats(day, makeCheck({ status: "UP", latencyMs: 200 }), false);
    day = applyCheckToDailyStats(day, makeCheck({ status: "DEGRADED", latencyMs: 6000 }), false);
    day = applyCheckToDailyStats(day, makeCheck({ status: "DOWN", latencyMs: 100 }), true);
    day = applyCheckToDailyStats(day, makeCheck({ status: "UP", latencyMs: 300 }), false);

    const summary = summarizeWindow([day], "1g");
    expect(summary.totalChecks).toBe(4);
    expect(summary.downChecks).toBe(1);
    expect(summary.incidents).toBe(1);
    expect(summary.uptimePct).toBe(75);
    expect(summary.avgLatencyMs).toBe(1650);
  });
});

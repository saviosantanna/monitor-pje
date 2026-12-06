import { describe, expect, it } from "vitest";
import { TARGET_MAP } from "@/lib/config";
import { formatDownAlert, formatRecoveryAlert } from "@/lib/telegram";
import { isBusinessHours } from "@/lib/time";

describe("isBusinessHours (America/Sao_Paulo)", () => {
  it("retorna true todos os dias entre 06:00 e 20:59 BRT", () => {
    // 2026-11-27 é sexta-feira. 06:00 BRT = 09:00 UTC
    expect(isBusinessHours(new Date("2026-11-27T09:00:00.000Z"))).toBe(true);
    // 20:59 BRT = 23:59 UTC
    expect(isBusinessHours(new Date("2026-11-27T23:59:00.000Z"))).toBe(true);
    // 2026-11-28 é sábado, 12:00 BRT = 15:00 UTC
    expect(isBusinessHours(new Date("2026-11-28T15:00:00.000Z"))).toBe(true);
  });

  it("retorna false fora do horário de 06:00 a 20:59 BRT", () => {
    // 05:59 BRT = 08:59 UTC
    expect(isBusinessHours(new Date("2026-11-27T08:59:00.000Z"))).toBe(false);
    // 21:00 BRT = 00:00 UTC do dia seguinte
    expect(isBusinessHours(new Date("2026-11-28T00:00:00.000Z"))).toBe(false);
  });
});

describe("Telegram message formatting", () => {
  it("escapa caracteres HTML no motivo do erro", () => {
    const msg = formatDownAlert(
      TARGET_MAP["1g"],
      {
        env: "1g",
        checkedAt: "2026-11-27T15:00:00.000Z",
        status: "DOWN",
        layer: "PJE_ALB",
        httpCode: 503,
        ssoHttpCode: null,
        latencyMs: 150,
        pjeLatencyMs: 150,
        ssoLatencyMs: null,
        reason: "Erro <tag> & falha",
        finalUrl: null,
      },
      null
    );

    expect(msg).toContain("Erro &lt;tag&gt; &amp; falha");
    expect(msg).toContain("SUPTEC 1G FORA DO AR");
  });

  it("formata alerta de recuperação com duração", () => {
    const msg = formatRecoveryAlert(
      TARGET_MAP["2g"],
      {
        env: "2g",
        checkedAt: "2026-11-27T15:42:00.000Z",
        status: "UP",
        layer: "NONE",
        httpCode: 302,
        ssoHttpCode: 200,
        latencyMs: 410,
        pjeLatencyMs: 150,
        ssoLatencyMs: 260,
        reason: "Login PJe e SSO respondendo normalmente",
        finalUrl: null,
      },
      {
        id: "inc-1",
        env: "2g",
        startedAt: "2026-11-27T15:00:00.000Z",
        endedAt: "2026-11-27T15:42:00.000Z",
        durationSec: 2520,
        layer: "PJE_ALB",
        httpCode: 503,
        reason: "PJe retornou 503",
      }
    );

    expect(msg).toContain("42 min");
    expect(msg).toContain("SUPTEC 2G VOLTOU AO AR");
  });
});

import { checkAllEnvironments } from "./checker";
import { TARGET_MAP } from "./config";
import { markIncidentNotified, recordCheckCycle } from "./storage";
import {
  formatDownAlert,
  formatRecoveryAlert,
  sendTelegramMessage,
} from "./telegram";
import { isBusinessHours } from "./time";
import type { EnvId, Incident } from "./types";

export async function runCheckAndNotify(options: { forceNotify?: boolean } = {}) {
  const results = await checkAllEnvironments();
  const outcome = await recordCheckCycle(results);
  const inBusinessHours = isBusinessHours();
  const canNotify = Boolean(options.forceNotify) || inBusinessHours;

  const notifications: Array<{
    env: string;
    transition: string;
    sent: boolean;
    skipped?: boolean;
    error?: string;
  }> = [];
  const notifiedDownEnvs: EnvId[] = [];

  for (const item of outcome.transitions) {
    const state = outcome.nextStates[item.env];
    const hasPendingDownAlert =
      item.transition === "DOWN_CONFIRMED" ||
      (Boolean(state.activeIncidentId) && state.activeIncidentNotified !== true);

    if (item.transition !== "RECOVERED" && !hasPendingDownAlert) {
      continue;
    }

    const alertKind = item.transition === "RECOVERED" ? "RECOVERED" : "DOWN_CONFIRMED";

    if (!canNotify) {
      notifications.push({
        env: item.env,
        transition: alertKind,
        sent: false,
        skipped: true,
        error: "Fora da janela de notificação (06h–21h seg–sex)",
      });
      continue;
    }

    const target = TARGET_MAP[item.env];
    let message: string;

    if (item.transition === "RECOVERED") {
      message = formatRecoveryAlert(target, item.check, item.incident);
    } else {
      const incidentForAlert: Incident | null =
        item.incident ??
        (state.activeIncidentId
          ? {
              id: state.activeIncidentId,
              env: item.env,
              startedAt: state.firstFailureAt ?? item.check.checkedAt,
              endedAt: null,
              durationSec: null,
              layer: item.check.layer,
              httpCode: item.check.httpCode ?? item.check.ssoHttpCode,
              reason: item.check.reason,
            }
          : null);
      message = formatDownAlert(target, item.check, incidentForAlert);
    }

    const delivery = await sendTelegramMessage(message);
    if (delivery.sent && alertKind === "DOWN_CONFIRMED") {
      notifiedDownEnvs.push(item.env);
    }

    notifications.push({
      env: item.env,
      transition: alertKind,
      ...delivery,
    });
  }

  if (notifiedDownEnvs.length > 0) {
    await markIncidentNotified(notifiedDownEnvs);
  }

  return {
    checkedAt: new Date().toISOString(),
    inBusinessHours,
    results: outcome.results.map((r) => ({
      env: r.env,
      status: r.status,
      layer: r.layer,
      httpCode: r.httpCode,
      ssoHttpCode: r.ssoHttpCode,
      latencyMs: r.latencyMs,
      reason: r.reason,
    })),
    notifications,
  };
}

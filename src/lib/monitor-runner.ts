import { checkAllEnvironments } from "./checker";
import { TARGET_MAP } from "./config";
import { recordCheckCycle } from "./storage";
import {
  formatDownAlert,
  formatRecoveryAlert,
  sendTelegramMessage,
} from "./telegram";
import { isBusinessHours } from "./time";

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

  for (const item of outcome.transitions) {
    if (item.transition === "NONE") continue;

    if (!canNotify) {
      notifications.push({
        env: item.env,
        transition: item.transition,
        sent: false,
        skipped: true,
        error: "Fora da janela de notificação (06h–21h seg–sex)",
      });
      continue;
    }

    const target = TARGET_MAP[item.env];
    const message =
      item.transition === "DOWN_CONFIRMED"
        ? formatDownAlert(target, item.check, item.incident)
        : formatRecoveryAlert(target, item.check, item.incident);

    const delivery = await sendTelegramMessage(message);
    notifications.push({
      env: item.env,
      transition: item.transition,
      ...delivery,
    });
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

import { TARGET_MAP } from "./config";
import { formatDateTimeBR, formatDuration, formatTimeBR } from "./time";
import type {
  CheckResult,
  EnvId,
  EnvTarget,
  Incident,
  MonitorSnapshot,
} from "./types";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function getDashboardUrl(): string | null {
  const explicit = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (explicit) return explicit;
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) return `https://${vercelProd}`;
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) return `https://${vercelUrl}`;
  return null;
}

function layerLabel(layer: CheckResult["layer"] | Incident["layer"]): string {
  switch (layer) {
    case "PJE_ALB":
      return "PJe / Load Balancer";
    case "SSO":
      return "SSO / Keycloak";
    case "NETWORK":
      return "Rede / Timeout";
    default:
      return "Aplicação";
  }
}

function statusEmoji(status: CheckResult["status"]): string {
  if (status === "UP") return "✅";
  if (status === "DEGRADED") return "⚠️";
  return "🔴";
}

export function formatDownAlert(
  target: EnvTarget,
  check: CheckResult,
  incident: Incident | null
): string {
  const lines = [
    `🔴 <b>${escapeHtml(target.name)} FORA DO AR</b>`,
    ``,
    `• <b>Camada:</b> ${escapeHtml(layerLabel(check.layer))}`,
    `• <b>Motivo:</b> ${escapeHtml(check.reason)}`,
    `• <b>Início:</b> ${escapeHtml(formatDateTimeBR(incident?.startedAt ?? check.checkedAt))}`,
    `• <b>URL:</b> ${escapeHtml(target.baseUrl)}`,
  ];

  const dash = getDashboardUrl();
  if (dash) {
    lines.push(``, `<a href="${escapeHtml(dash)}">Abrir painel de status</a>`);
  }

  return lines.join("\n");
}

export function formatRecoveryAlert(
  target: EnvTarget,
  check: CheckResult,
  incident: Incident | null
): string {
  const duration = formatDuration(incident?.durationSec ?? null);
  const lines = [
    `✅ <b>${escapeHtml(target.name)} VOLTOU AO AR</b>`,
    ``,
    `• <b>Tempo indisponível:</b> ${escapeHtml(duration)}`,
    `• <b>Latência atual:</b> ${check.latencyMs} ms`,
    `• <b>Normalizado às:</b> ${escapeHtml(formatDateTimeBR(check.checkedAt))}`,
  ];

  if (incident?.reason) {
    lines.push(`• <b>Causa inicial:</b> ${escapeHtml(incident.reason)}`);
  }

  return lines.join("\n");
}

export function formatMorningSummary(
  snapshot: MonitorSnapshot,
  dateKey: string
): string {
  const [year, month, day] = dateKey.split("-");
  const dateLabel = `${day}/${month}/${year}`;

  const envLines = (["1g", "2g"] as EnvId[]).map((env) => {
    const target = TARGET_MAP[env];
    const state = snapshot.states[env];
    const icon = statusEmoji(state.status);
    const statusText =
      state.status === "UP"
        ? `Online (${state.lastLatencyMs ?? "—"} ms)`
        : state.status === "DEGRADED"
        ? `Lento (${state.lastLatencyMs ?? "—"} ms)`
        : `Fora do ar (${state.lastError ?? "erro"})`;

    return `${icon} <b>${escapeHtml(target.name)}:</b> ${escapeHtml(statusText)}`;
  });

  const recentIncidents = snapshot.incidents
    .filter((inc) => {
      const incTime = new Date(inc.startedAt).getTime();
      return Date.now() - incTime <= 16 * 3600_000;
    })
    .slice(0, 5);

  const lines = [
    `📋 <b>Resumo Matinal PJe Homologação (${dateLabel})</b>`,
    ``,
    ...envLines,
  ];

  if (recentIncidents.length > 0) {
    lines.push(``, `<b>Ocorrências nas últimas 16h:</b>`);
    for (const inc of recentIncidents) {
      const target = TARGET_MAP[inc.env];
      const dur = inc.endedAt ? formatDuration(inc.durationSec) : "em andamento";
      lines.push(
        `• ${escapeHtml(target.shortName)} às ${escapeHtml(formatTimeBR(inc.startedAt))} (${escapeHtml(dur)}) — ${escapeHtml(inc.reason)}`
      );
    }
  } else {
    lines.push(``, `Nenhuma queda registrada nas últimas 16h.`);
  }

  const dash = getDashboardUrl();
  if (dash) {
    lines.push(``, `<a href="${escapeHtml(dash)}">Ver histórico completo</a>`);
  }

  return lines.join("\n");
}

export function formatWeeklySummary(snapshot: MonitorSnapshot): string {
  const lines = [`📊 <b>Resumo Semanal PJe Homologação (7 dias)</b>`, ``];

  for (const env of ["1g", "2g"] as EnvId[]) {
    const target = TARGET_MAP[env];
    const w = snapshot.windows[env].last7d;
    const uptime = w.uptimePct !== null ? `${w.uptimePct.toFixed(2)}%` : "sem dados";
    const latency = w.avgLatencyMs !== null ? `${w.avgLatencyMs} ms` : "—";
    lines.push(
      `• <b>${escapeHtml(target.name)}:</b> Uptime ${uptime} | Quedas: ${w.incidents} | Latência média: ${latency}`
    );
  }

  const dash = getDashboardUrl();
  if (dash) {
    lines.push(``, `<a href="${escapeHtml(dash)}">Abrir painel de status</a>`);
  }

  return lines.join("\n");
}

export function formatOnDemandStatus(results: CheckResult[]): string {
  const lines = [`🔎 <b>Checagem ao vivo — SUPTEC PJe</b>`, ``];
  for (const r of results) {
    const target = TARGET_MAP[r.env];
    const icon = statusEmoji(r.status);
    const label =
      r.status === "UP"
        ? `Online (${r.latencyMs} ms)`
        : r.status === "DEGRADED"
        ? `Lento (${r.latencyMs} ms)`
        : `Fora (${r.reason})`;
    lines.push(`${icon} <b>${escapeHtml(target.name)}:</b> ${escapeHtml(label)}`);
  }

  const dash = getDashboardUrl();
  if (dash) {
    lines.push(``, `<a href="${escapeHtml(dash)}">Abrir painel</a>`);
  }

  return lines.join("\n");
}

export async function sendTelegramMessage(
  htmlText: string,
  options: { chatId?: string; disableNotification?: boolean } = {}
): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = options.chatId ?? process.env.TELEGRAM_CHAT_ID?.trim();

  if (!token || !chatId) {
    return { sent: false, skipped: true, error: "Telegram não configurado" };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlText,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        disable_notification: Boolean(options.disableNotification),
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      return {
        sent: false,
        error: `Telegram API HTTP ${res.status}: ${errBody.slice(0, 200)}`,
      };
    }

    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : "Erro ao enviar Telegram",
    };
  }
}

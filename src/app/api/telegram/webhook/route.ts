import { NextRequest, NextResponse } from "next/server";
import { checkAllEnvironments } from "@/lib/checker";
import { TARGET_MAP } from "@/lib/config";
import { getMonitorSnapshot } from "@/lib/storage";
import {
  formatMorningSummary,
  formatOnDemandStatus,
  sendTelegramMessage,
} from "@/lib/telegram";
import { getSaoPauloParts } from "@/lib/time";
import type { EnvId } from "@/lib/types";

interface TelegramUpdate {
  message?: {
    text?: string;
    chat?: {
      id?: number | string;
    };
  };
}

function extractCommand(text: string): string {
  const firstWord = text.trim().split(/\s+/)[0] ?? "";
  return firstWord.split("@")[0].toLowerCase();
}

export async function POST(request: NextRequest) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (expectedSecret) {
    const incomingSecret = request.headers.get(
      "x-telegram-bot-api-secret-token"
    );
    if (incomingSecret !== expectedSecret) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }

  const text = update.message?.text;
  const chatIdRaw = update.message?.chat?.id;
  if (!text || chatIdRaw === undefined) {
    return NextResponse.json({ ok: true });
  }

  const chatId = String(chatIdRaw);
  const allowedChatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (allowedChatId && chatId !== allowedChatId) {
    console.info("[telegram-webhook] ignored chat", { chatId, allowedChatId });
    return NextResponse.json({ ok: true, ignored: true });
  }

  const command = extractCommand(text);
  console.info("[telegram-webhook] command", { chatId, command });

  if (command === "/status") {
    const results = await checkAllEnvironments();
    const delivery = await sendTelegramMessage(formatOnDemandStatus(results), {
      chatId,
    });
    if (!delivery.sent) {
      console.error("[telegram-webhook] send failed", delivery);
    }
  } else if (command === "/hoje" || command === "/relatorio") {
    const snapshot = await getMonitorSnapshot();
    const { dateKey } = getSaoPauloParts();
    const summary = formatMorningSummary(snapshot, dateKey);
    const lines = [summary, ``, `<b>Disponibilidade hoje:</b>`];
    for (const env of ["1g", "2g"] as EnvId[]) {
      const target = TARGET_MAP[env];
      const w = snapshot.windows[env].today;
      const pct = w.uptimePct !== null ? `${w.uptimePct.toFixed(2)}%` : "sem dados";
      lines.push(`• ${target.shortName}: ${pct} (${w.totalChecks} checks, ${w.incidents} quedas)`);
    }
    const delivery = await sendTelegramMessage(lines.join("\n"), { chatId });
    if (!delivery.sent) {
      console.error("[telegram-webhook] send failed", delivery);
    }
  } else if (command === "/start" || command === "/ajuda") {
    const delivery = await sendTelegramMessage(
      [
        `🤖 <b>Monitor SUPTEC PJe (TJES)</b>`,
        ``,
        `Comandos disponíveis:`,
        `• /status — Testa 1G e 2G ao vivo agora`,
        `• /hoje — Mostra disponibilidade e quedas de hoje`,
      ].join("\n"),
      { chatId }
    );
    if (!delivery.sent) {
      console.error("[telegram-webhook] send failed", delivery);
    }
  }

  return NextResponse.json({ ok: true });
}

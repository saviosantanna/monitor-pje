"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  RefreshCw,
  ServerCrash,
  ShieldAlert,
  Clock,
} from "lucide-react";
import type {
  CheckResult,
  CheckStatus,
  DailyStats,
  EnvId,
  FailureLayer,
  MonitorSnapshot,
  WindowUptime,
} from "@/lib/types";
import { formatDateTimeBR, formatDuration, formatTimeBR } from "@/lib/time";

function statusMeta(status: CheckStatus) {
  switch (status) {
    case "UP":
      return {
        label: "Online",
        badgeClass:
          "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30",
        dotClass: "bg-emerald-400",
        barClass: "bg-emerald-500",
        Icon: CheckCircle2,
      };
    case "DEGRADED":
      return {
        label: "Lento",
        badgeClass: "bg-amber-500/15 text-amber-300 border border-amber-500/30",
        dotClass: "bg-amber-400",
        barClass: "bg-amber-400",
        Icon: AlertTriangle,
      };
    default:
      return {
        label: "Fora do ar",
        badgeClass: "bg-rose-500/15 text-rose-300 border border-rose-500/30",
        dotClass: "bg-rose-500",
        barClass: "bg-rose-500",
        Icon: ServerCrash,
      };
  }
}

function layerBadgeText(layer: FailureLayer): string {
  switch (layer) {
    case "PJE_ALB":
      return "PJe / ALB";
    case "SSO":
      return "SSO / Keycloak";
    case "NETWORK":
      return "Rede / Timeout";
    default:
      return "Normal";
  }
}

function formatPct(pct: number | null): string {
  if (pct === null) return "—";
  return `${pct.toFixed(2)}%`;
}

function buildReportText(snapshot: MonitorSnapshot): string {
  const lines = [
    `RELATÓRIO DE DISPONIBILIDADE — PJe HOMOLOGAÇÃO (SUPTEC TJES)`,
    `Gerado em: ${formatDateTimeBR(snapshot.generatedAt)}`,
    ``,
  ];

  for (const target of snapshot.targets) {
    const state = snapshot.states[target.id];
    const meta = statusMeta(state.status);
    const w = snapshot.windows[target.id];
    lines.push(
      `• ${target.name} (${target.baseUrl})`,
      `  Status atual: ${meta.label}${state.lastError ? ` — ${state.lastError}` : ""}`,
      `  Disponibilidade: Hoje ${formatPct(w.today.uptimePct)} (${w.today.incidents} quedas) | 7d ${formatPct(w.last7d.uptimePct)} (${w.last7d.incidents} quedas) | 30d ${formatPct(w.last30d.uptimePct)}`,
      ``
    );
  }

  const recentIncidents = snapshot.incidents.slice(0, 10);
  if (recentIncidents.length > 0) {
    lines.push(`Últimas indisponibilidades registradas:`);
    for (const inc of recentIncidents) {
      const target = snapshot.targets.find((t) => t.id === inc.env);
      const start = formatDateTimeBR(inc.startedAt);
      const end = inc.endedAt ? formatDateTimeBR(inc.endedAt) : "em andamento";
      const dur = formatDuration(inc.durationSec);
      lines.push(
        `- [${target?.shortName ?? inc.env}] ${start} até ${end} (${dur}) | Camada: ${layerBadgeText(inc.layer)} | ${inc.reason}`
      );
    }
  } else {
    lines.push(`Nenhuma indisponibilidade registrada até o momento.`);
  }

  return lines.join("\n");
}

function UptimePill({
  label,
  win,
}: {
  label: string;
  win: WindowUptime;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wider text-slate-400">
        {label}
      </div>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className="text-base font-semibold text-slate-100">
          {formatPct(win.uptimePct)}
        </span>
        {win.avgLatencyMs !== null && (
          <span className="text-xs text-slate-400">{win.avgLatencyMs} ms</span>
        )}
      </div>
      <div className="mt-0.5 text-[11px] text-slate-500">
        {win.totalChecks > 0
          ? `${win.incidents} ${win.incidents === 1 ? "queda" : "quedas"} · ${win.totalChecks} checks`
          : "sem dados"}
      </div>
    </div>
  );
}

function RecentChecksStrip({ checks }: { checks: CheckResult[] }) {
  // checks vêm mais recente primeiro; exibimos da esquerda (mais antigo) para direita (mais novo)
  const items = useMemo(() => checks.slice(0, 60).reverse(), [checks]);

  if (items.length === 0) {
    return (
      <div className="flex h-8 items-center rounded-lg border border-dashed border-slate-800 px-3 text-xs text-slate-500">
        Aguardando primeiras checagens...
      </div>
    );
  }

  return (
    <div className="flex h-8 items-center gap-[3px]">
      {items.map((c, idx) => {
        const meta = statusMeta(c.status);
        const tooltip = `${formatDateTimeBR(c.checkedAt)} · ${meta.label} · ${c.latencyMs}ms · ${c.reason}`;
        return (
          <div
            key={`${c.checkedAt}-${idx}`}
            title={tooltip}
            className={`h-7 flex-1 min-w-[3px] max-w-[10px] rounded-sm transition-opacity hover:opacity-80 ${meta.barClass}`}
          />
        );
      })}
    </div>
  );
}

function Daily30Strip({
  daily,
  env,
}: {
  daily: DailyStats[];
  env: EnvId;
}) {
  const ordered = useMemo(() => [...daily].reverse(), [daily]);

  return (
    <div className="flex h-6 items-center gap-[3px]">
      {ordered.map((d) => {
        const b = d.envs[env];
        let color = "bg-slate-800/80";
        let label = `${d.date.split("-").reverse().join("/")} · sem dados`;

        if (b && b.checks > 0) {
          const pct = ((b.up + b.degraded) / b.checks) * 100;
          if (pct >= 99) color = "bg-emerald-500";
          else if (pct >= 90) color = "bg-amber-400";
          else color = "bg-rose-500";
          label = `${d.date.split("-").reverse().join("/")} · ${pct.toFixed(1)}% (${b.incidents} ${b.incidents === 1 ? "queda" : "quedas"})`;
        }

        return (
          <div
            key={d.date}
            title={label}
            className={`h-5 flex-1 min-w-[4px] rounded-sm ${color}`}
          />
        );
      })}
    </div>
  );
}

export default function MonitorDashboard() {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      try {
        const res = await fetch("/api/status", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as MonitorSnapshot;
        if (active) setSnapshot(data);
      } catch {
        if (active) setFeedback("Não foi possível carregar o status atual.");
      } finally {
        if (active) setLoading(false);
      }
    };

    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 60_000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const handleCheckNow = async () => {
    setChecking(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/check-now", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error ?? "Erro ao executar verificação manual.");
        return;
      }

      const nextSnapshot = data.snapshot as MonitorSnapshot;
      if (!nextSnapshot.configured && Array.isArray(data.run?.results)) {
        // Sem Redis configurado: reflete o teste ao vivo localmente na tela
        const liveResults = data.run.results as Array<{
          env: EnvId;
          status: CheckStatus;
          layer: FailureLayer;
          httpCode: number | null;
          ssoHttpCode: number | null;
          latencyMs: number;
          reason: string;
        }>;
        const checkedAt = data.run.checkedAt as string;
        for (const r of liveResults) {
          nextSnapshot.states[r.env] = {
            ...nextSnapshot.states[r.env],
            status: r.status,
            layer: r.layer,
            lastCheckedAt: checkedAt,
            lastLatencyMs: r.latencyMs,
            lastHttpCode: r.httpCode,
            lastSsoHttpCode: r.ssoHttpCode,
            lastError: r.status === "UP" ? null : r.reason,
          };
          nextSnapshot.recentChecks[r.env] = [
            {
              env: r.env,
              checkedAt,
              status: r.status,
              layer: r.layer,
              httpCode: r.httpCode,
              ssoHttpCode: r.ssoHttpCode,
              latencyMs: r.latencyMs,
              pjeLatencyMs: r.latencyMs,
              ssoLatencyMs: null,
              reason: r.reason,
              finalUrl: null,
            },
            ...nextSnapshot.recentChecks[r.env],
          ];
        }
      }
      setSnapshot(nextSnapshot);
      setFeedback("Verificação concluída agora.");
    } catch {
      setFeedback("Erro de rede ao tentar verificar os ambientes.");
    } finally {
      setChecking(false);
    }
  };

  const handleCopyReport = async () => {
    if (!snapshot) return;
    try {
      await navigator.clipboard.writeText(buildReportText(snapshot));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setFeedback("Não foi possível copiar para a área de transferência.");
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-20">
        <div className="flex items-center gap-3 text-slate-400">
          <RefreshCw className="h-5 w-5 animate-spin text-sky-400" />
          <span>Carregando painel de monitoramento...</span>
        </div>
      </div>
    );
  }

  const globalDownCount = snapshot
    ? (["1g", "2g"] as EnvId[]).filter((e) => snapshot.states[e].status === "DOWN").length
    : 0;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Cabeçalho */}
      <header className="flex flex-col gap-4 border-b border-slate-800/80 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex h-2.5 w-2.5 rounded-full ${
                globalDownCount === 0
                  ? "bg-emerald-400"
                  : globalDownCount === 1
                  ? "bg-amber-400"
                  : "bg-rose-500"
              }`}
            />
            <span className="text-xs font-medium uppercase tracking-widest text-sky-400">
              TJES · Homologação PJe
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Monitor SUPTEC 1G &amp; 2G
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Checagem contínua 24h em camadas (PJe/ALB → SSO) · Atualizado às{" "}
            <span className="font-mono text-slate-300">
              {formatTimeBR(snapshot?.generatedAt)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleCopyReport}
            disabled={!snapshot}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
          >
            {copied ? (
              <ClipboardCheck className="h-4 w-4 text-emerald-400" />
            ) : (
              <Copy className="h-4 w-4 text-slate-400" />
            )}
            {copied ? "Relatório copiado" : "Copiar relatório"}
          </button>

          <button
            type="button"
            onClick={handleCheckNow}
            disabled={checking}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-sky-400 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
            {checking ? "Verificando..." : "Verificar agora"}
          </button>
        </div>
      </header>

      {/* Avisos */}
      {snapshot && !snapshot.configured && (
        <div className="mt-5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <p className="font-medium">
                Upstash Redis ainda não conectado neste ambiente.
              </p>
              <p className="mt-1 text-amber-200/80">
                Configure <code className="font-mono">UPSTASH_REDIS_REST_URL</code> e{" "}
                <code className="font-mono">UPSTASH_REDIS_REST_TOKEN</code> na Vercel
                para persistir o histórico de 24h e os incidentes. Mesmo sem o banco,
                você já pode clicar em <strong>Verificar agora</strong> para testar os
                dois ambientes ao vivo.
              </p>
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/90 px-4 py-2.5 text-sm text-slate-300">
          {feedback}
        </div>
      )}

      {/* Cards de Ambiente */}
      {snapshot && (
        <>
          <section className="mt-6 grid gap-5 lg:grid-cols-2">
            {snapshot.targets.map((target) => {
              const state = snapshot.states[target.id];
              const checks = snapshot.recentChecks[target.id];
              const windows = snapshot.windows[target.id];
              const meta = statusMeta(state.status);
              const StatusIcon = meta.Icon;

              return (
                <article
                  key={target.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-lg shadow-black/20"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-lg font-semibold text-white">
                            {target.name}
                          </h2>
                          <a
                            href={target.baseUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-sky-300"
                          >
                            abrir
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        <p className="mt-0.5 font-mono text-xs text-slate-400">
                          {target.loginUrl}
                        </p>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${meta.badgeClass}`}
                      >
                        <StatusIcon className="h-3.5 w-3.5" />
                        {meta.label}
                      </span>
                    </div>

                    {/* Detalhe diagnóstico */}
                    <div className="mt-4 rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                        <span>
                          Último check:{" "}
                          <strong className="font-mono text-slate-200">
                            {formatDateTimeBR(state.lastCheckedAt)}
                          </strong>
                        </span>
                        <div className="flex items-center gap-3 font-mono">
                          {state.lastHttpCode !== null && (
                            <span>PJe HTTP {state.lastHttpCode}</span>
                          )}
                          {state.lastSsoHttpCode !== null && (
                            <span>SSO HTTP {state.lastSsoHttpCode}</span>
                          )}
                          {state.lastLatencyMs !== null && (
                            <span className="text-sky-300">
                              {state.lastLatencyMs} ms
                            </span>
                          )}
                        </div>
                      </div>

                      {state.lastError && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-2 text-rose-300">
                          <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[11px] text-rose-200">
                            {layerBadgeText(state.layer)}
                          </span>
                          <span>{state.lastError}</span>
                          {state.status === "DOWN" &&
                            !state.activeIncidentId &&
                            state.consecutiveFailures === 1 && (
                              <span className="text-amber-300">
                                (1ª falha — aguardando confirmação)
                              </span>
                            )}
                        </div>
                      )}
                    </div>

                    {/* Janelas de Uptime */}
                    <div className="mt-4 grid grid-cols-3 gap-2.5">
                      <UptimePill label="Hoje" win={windows.today} />
                      <UptimePill label="7 dias" win={windows.last7d} />
                      <UptimePill label="30 dias" win={windows.last30d} />
                    </div>
                  </div>

                  {/* Barras visuais */}
                  <div className="mt-5 space-y-3 border-t border-slate-800/80 pt-4">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
                        <span className="flex items-center gap-1.5">
                          <Activity className="h-3.5 w-3.5 text-sky-400" />
                          Últimas checagens (mais recente à direita)
                        </span>
                        <span>{Math.min(checks.length, 60)} amostras</span>
                      </div>
                      <RecentChecksStrip checks={checks} />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                        <span>Histórico diário (30 dias)</span>
                        <span>Passe o mouse para detalhes</span>
                      </div>
                      <Daily30Strip daily={snapshot.daily} env={target.id} />
                    </div>
                  </div>
                </article>
              );
            })}
          </section>

          {/* Incidentes Recentes */}
          <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                  <Clock className="h-5 w-5 text-sky-400" />
                  Histórico de Quedas (Incidentes Confirmados)
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Apenas falhas confirmadas após 2 checagens consecutivas são registradas
                  como incidente.
                </p>
              </div>
              <span className="rounded-full border border-slate-800 bg-slate-950 px-3 py-1 text-xs text-slate-400">
                {snapshot.incidents.length} registro(s)
              </span>
            </div>

            {snapshot.incidents.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-slate-800 py-8 text-center text-sm text-slate-500">
                Nenhum incidente registrado até o momento.
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400">
                      <th className="pb-2.5 pr-4">Ambiente</th>
                      <th className="pb-2.5 pr-4">Início</th>
                      <th className="pb-2.5 pr-4">Retorno</th>
                      <th className="pb-2.5 pr-4">Duração</th>
                      <th className="pb-2.5 pr-4">Camada</th>
                      <th className="pb-2.5">Motivo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-xs sm:text-sm">
                    {snapshot.incidents.map((inc) => {
                      const target = snapshot.targets.find((t) => t.id === inc.env);
                      const isOpen = !inc.endedAt;
                      return (
                        <tr key={inc.id} className="hover:bg-slate-800/30">
                          <td className="py-3 pr-4 font-medium text-white">
                            {target?.name ?? inc.env}
                          </td>
                          <td className="py-3 pr-4 font-mono text-slate-300">
                            {formatDateTimeBR(inc.startedAt)}
                          </td>
                          <td className="py-3 pr-4 font-mono text-slate-300">
                            {isOpen ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 font-sans text-xs font-medium text-rose-300">
                                Em andamento
                              </span>
                            ) : (
                              formatDateTimeBR(inc.endedAt)
                            )}
                          </td>
                          <td className="py-3 pr-4 font-medium text-slate-200">
                            {formatDuration(inc.durationSec)}
                          </td>
                          <td className="py-3 pr-4">
                            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
                              {layerBadgeText(inc.layer)}
                            </span>
                          </td>
                          <td className="py-3 text-slate-300">{inc.reason}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Rodapé */}
          <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Telegram:{" "}
              {snapshot.telegramConfigured
                ? "Bot ativo (alertas 07h–19h seg–sex · resumo 08h · comandos /status e /hoje)"
                : "Não configurado (opcional via TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID)"}
            </span>
            <span>Fuso horário: America/Sao_Paulo</span>
          </footer>
        </>
      )}
    </div>
  );
}

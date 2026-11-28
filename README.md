# Monitor PJe Homologação — SUPTEC TJES

Monitoramento 24h de disponibilidade e latência dos ambientes de homologação do PJe (**SUPTEC 1G** e **SUPTEC 2G**), desenvolvido com foco em custo zero (**Vercel Hobby + Upstash Redis + cron-job.org + Telegram Bot**).

## O que ele monitora

Em vez de consultar apenas a URL raiz (que no `/pje2g/` retorna apenas um `<meta refresh>` estático), o monitor valida em **duas etapas**:
1. **`login.seam` (PJe / Load Balancer):** detecta `503` do AWS ALB/CloudFront, erros HTTP ou timeouts (`camada: PJE_ALB`).
2. **Redirect para o SSO (`sso.stg.cloud.pje.jus.br`):** valida se a tela de login do PJe carregou corretamente sem página de erro (`camada: SSO`).

## Variáveis de Ambiente

Copie `.env.example` para `.env.local` (local) e configure as mesmas chaves na **Vercel**:

- `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN` (geradas automaticamente ao adicionar **Upstash Redis** no Marketplace da Vercel)
- `CRON_SECRET`: token aleatório para proteger `/api/cron/*`
- `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`: token do `@BotFather` e ID do grupo fechado
- `TELEGRAM_WEBHOOK_SECRET` (opcional): segredo enviado no header `X-Telegram-Bot-Api-Secret-Token`

## Passo a passo para colocar no ar (100% Free)

### 1. Deploy na Vercel + Upstash Redis
1. Suba este repositório para o GitHub e importe na **Vercel** (plano Hobby).
2. No projeto da Vercel, vá em **Storage → Browse Marketplace → Upstash Redis** e crie um banco gratuito conectado ao projeto.
3. Adicione `CRON_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` e `TELEGRAM_WEBHOOK_SECRET` em **Settings → Environment Variables** e faça redeploy.

### 2. Agendamento gratuito no cron-job.org
Como o plano Hobby da Vercel limita cron jobs nativos a 1x/dia, crie 3 jobs gratuitos no [cron-job.org](https://cron-job.org) usando o header `Authorization: Bearer SEU_CRON_SECRET`:

1. **Checagem contínua (24h, a cada 5 min):**
   - URL: `https://SEU-APP.vercel.app/api/cron/check`
   - Expressão: `*/5 * * * *`
2. **Resumo Matinal (seg–sex às 08:00 BRT / 11:00 UTC):**
   - URL: `https://SEU-APP.vercel.app/api/cron/summary?type=morning`
   - Expressão: `0 11 * * 1-5`
3. **Resumo Semanal (sexta às 18:00 BRT / 21:00 UTC):**
   - URL: `https://SEU-APP.vercel.app/api/cron/summary?type=weekly`
   - Expressão: `0 21 * * 5`

### 3. Comandos no Telegram (`/status` e `/hoje`)
Para ativar os comandos no grupo, registre o webhook do bot (substitua os tokens e URL):

```bash
curl -X POST "https://api.telegram.org/botSEU_TELEGRAM_BOT_TOKEN/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://SEU-APP.vercel.app/api/telegram/webhook","secret_token":"SEU_TELEGRAM_WEBHOOK_SECRET"}'
```

## Desenvolvimento e Testes

```bash
npm run dev
npm test
npm run lint
npm run build
```

# Run your own Loomhaven

You need Node 22 or newer, a Pluggie project with an environment, a personal management token with `tokens.manage`, `services.manage` and `config.apply`, and a Cloudflare account.

## 1. Prepare the project

```bash
git clone https://github.com/pluggie-app/demo-marketplace && cd demo-marketplace
cp .env.example .env     # fill in PLUGGIE_TOKEN and PLUGGIE_APP_ID
npm ci
npm run up
```

`npm run up` switches the services on, applies `pluggie.yaml` and creates the shop's data. It is safe to repeat. Each run creates at most two new products, because photos and prices take many calls, so repeat it until the `products` line ends with `0 of them new`.

Pluggie Auth must allow sign-up with a password and must not require a confirmed e-mail address.

## 2. Deploy the shop

Create an environment token with scope `mcp`, and keep four secrets in a JSON file outside the repository:

```json
{
  "PLUGGIE_TOKEN": "<environment token>",
  "SESSION_SECRET": "<64 random hex characters>",
  "JOB_SECRET": "<48 random hex characters>",
  "OPS_SECRET": "<48 random hex characters>"
}
```

Set `PLUGGIE_PROJECT` in `web/cloudflare.config.ts` to your environment's id, then:

```bash
cd web
npm ci
npm run build
npx cf deploy --secrets-file /path/outside/the/repository/secrets.json
```

`OPS_SECRET` is optional. With it, `POST /ops/<step>` with the header `x-ops-key` runs one setup step from the Worker, which helps when you hold only an environment token.

## 3. Start the hourly jobs

The jobs call the Worker, so run the setup once more with its address and the same `JOB_SECRET`:

```bash
WORKER_URL=https://<your-worker>.workers.dev JOB_SECRET=<same value> npm run up
```

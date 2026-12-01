import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { loadDotEnv } from "./config/dotenv.js";
import { llmFromEnv, settingsFromEnv } from "./llm/index.js";
import { tracesFromEnv } from "./observability/trace.js";

const fromFile = loadDotEnv();
const settings = settingsFromEnv();
const traces = tracesFromEnv();
const app = createApp(llmFromEnv(), { traces });
const port = Number(process.env.PORT ?? 3000);

serve({ fetch: app.fetch, port }, () => {
  const model = settings.mode === "recorded" ? "o das gravações" : `${settings.provider}/${settings.model}`;
  console.log(`triage ouvindo em http://localhost:${port} (LLM_MODE=${settings.mode}, modelo ${model}, traces: ${traces.name})`);
  if (fromFile.length) console.log(`lidas do .env: ${fromFile.join(", ")}`);
});

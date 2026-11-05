import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { llmFromEnv, settingsFromEnv } from "./llm/index.js";

const settings = settingsFromEnv();
const app = createApp(llmFromEnv());
const port = Number(process.env.PORT ?? 3000);

serve({ fetch: app.fetch, port }, () => {
  const model = settings.mode === "recorded" ? "o das gravações" : `${settings.provider}/${settings.model}`;
  console.log(`triage ouvindo em http://localhost:${port} (LLM_MODE=${settings.mode}, modelo ${model})`);
});

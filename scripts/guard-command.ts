// Gate de comando destrutivo: lê um comando de shell e recusa os que apagam
// sem volta. Serve para qualquer agente: como filtro de linha de comando
// (`npx tsx scripts/guard-command.ts "rm -rf dist"`) ou como hook PreToolUse
// do Claude Code, que manda JSON pelo stdin e trata saída 2 como bloqueio
// (ligado na fase 2).
export interface Verdict {
  blocked: boolean;
  reason?: string;
}

const RULES: { pattern: RegExp; reason: string }[] = [
  { pattern: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\b/i, reason: "rm -rf apaga sem perguntar e sem lixeira" },
  { pattern: /\bgit\s+push\b.*\s(--force|-f|--force-with-lease)\b/, reason: "push forçado reescreve o histórico remoto" },
  { pattern: /\bgit\s+reset\s+--hard\b/, reason: "git reset --hard descarta trabalho não commitado" },
  { pattern: /\bgit\s+clean\b.*\s-[a-z]*f/i, reason: "git clean -f apaga arquivos não rastreados" },
  { pattern: /\bgit\s+checkout\s+(--\s+)?\.(\s|$)/, reason: "git checkout . descarta mudanças locais" },
  { pattern: /\bgit\s+branch\s+-D\b/, reason: "git branch -D apaga branch sem conferir o merge" },
  { pattern: /\b(drop|truncate)\s+(table|database|schema)\b/i, reason: "DROP e TRUNCATE apagam dados" },
  { pattern: /\bchmod\s+(-R\s+)?777\b/, reason: "chmod 777 abre o arquivo para todo mundo" },
  { pattern: />\s*\/dev\/(sd[a-z]|disk\d)/, reason: "escrita direta em disco" },
  { pattern: /\b(curl|wget)\b.*\|\s*(sudo\s+)?(ba|z)?sh\b/, reason: "executa script baixado sem ler" },
];

export function judgeCommand(command: string): Verdict {
  for (const rule of RULES) {
    if (rule.pattern.test(command)) return { blocked: true, reason: rule.reason };
  }
  return { blocked: false };
}

/** O comando vem como argumento ou, no formato do hook do Claude Code, em `tool_input.command` do JSON no stdin. */
export function commandFromInput(argv: string[], stdin: string): string {
  const fromArgs = argv.join(" ").trim();
  if (fromArgs) return fromArgs;
  if (!stdin.trim()) return "";
  try {
    const parsed = JSON.parse(stdin) as { tool_input?: { command?: unknown } };
    return typeof parsed.tool_input?.command === "string" ? parsed.tool_input.command : "";
  } catch {
    return "";
  }
}

if (process.argv[1]?.endsWith("guard-command.ts")) {
  const chunks: Buffer[] = [];
  const finish = () => {
    const command = commandFromInput(process.argv.slice(2), Buffer.concat(chunks).toString("utf8"));
    const verdict = judgeCommand(command);
    if (!verdict.blocked) process.exit(0);
    console.error(`guard-command: bloqueado. ${verdict.reason ?? ""}`);
    console.error(`  comando: ${command}`);
    console.error("Se for mesmo necessário, rode à mão, fora do agente, e registre o motivo.");
    process.exit(2);
  };
  if (process.stdin.isTTY || process.argv.length > 2) finish();
  else {
    process.stdin.on("data", (chunk: Buffer) => chunks.push(chunk));
    process.stdin.on("end", finish);
  }
}

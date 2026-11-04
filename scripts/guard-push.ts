// Gate de pre-push: recusa apagar a main e push forçado sobre ela. O git
// manda pelo stdin uma linha por ref: "<ref local> <sha local> <ref remota>
// <sha remota>". Falha com código 1 e diz o motivo.
import { execFileSync } from "node:child_process";

const PROTECTED = new Set(["refs/heads/main"]);
const ZERO = /^0+$/;

export interface PushRef {
  localRef: string;
  localSha: string;
  remoteRef: string;
  remoteSha: string;
}

export function parsePushRefs(stdin: string): PushRef[] {
  return stdin
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [localRef = "", localSha = "", remoteRef = "", remoteSha = ""] = line.split(/\s+/);
      return { localRef, localSha, remoteRef, remoteSha };
    });
}

/** Devolve os motivos para recusar; vazio quando o push pode seguir. */
export function judgePush(refs: PushRef[], isAncestor: (ancestor: string, descendant: string) => boolean): string[] {
  const reasons: string[] = [];
  for (const ref of refs) {
    if (!PROTECTED.has(ref.remoteRef)) continue;
    if (ZERO.test(ref.localSha)) {
      reasons.push(`apagar ${ref.remoteRef} no remoto`);
      continue;
    }
    if (!ZERO.test(ref.remoteSha) && !isAncestor(ref.remoteSha, ref.localSha)) {
      reasons.push(`push forçado em ${ref.remoteRef}: o remoto (${ref.remoteSha.slice(0, 7)}) não está no histórico do que você está enviando`);
    }
  }
  return reasons;
}

function gitIsAncestor(ancestor: string, descendant: string): boolean {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", ancestor, descendant], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1]?.endsWith("guard-push.ts")) {
  const chunks: Buffer[] = [];
  process.stdin.on("data", (chunk: Buffer) => chunks.push(chunk));
  process.stdin.on("end", () => {
    const reasons = judgePush(parsePushRefs(Buffer.concat(chunks).toString("utf8")), gitIsAncestor);
    if (reasons.length === 0) process.exit(0);
    console.error("protect-main: push recusado.");
    for (const reason of reasons) console.error(`  - ${reason}`);
    console.error("Abra um PR; a main só muda por merge com os gates verdes.");
    process.exit(1);
  });
}

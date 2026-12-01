# Fase 2: contexto e regras

**Resultado:** o `AGENTS.md` tem cinco regras, cada uma nascida de uma falha real deste repositório e amarrada a um gate, e o Claude Code passou a ter dois hooks: um que bloqueia comandos destrutivos antes de rodarem e um que devolve lint, typecheck e segredos logo depois de cada edição.

## O ciclo: a falha vira regra, a regra vira gate

```mermaid
flowchart LR
    F[Falha real<br/>data, arquivo, PR] --> R[Reprodução<br/>teste ou comando que falha]
    R --> A[Regra no AGENTS.md<br/>uma frase, a falha, o gate]
    A --> G[Gate<br/>lint, cobertura, secretlint,<br/>teste do repositório, hook]
    G --> H[Hook ou CI<br/>roda sozinho]
    H -. a próxima falha .-> F
    style F fill:#fbebeb,stroke:#b3261e
    style G fill:#e5f4e4,stroke:#4a7c59
```

É o que o mercado chama de *ratchet on failures*: a catraca só gira para um lado. Uma regra sem falha é opinião; uma regra sem gate é um pedido. A skill `registrar-falha` (`.claude/skills/registrar-falha/SKILL.md`) é o passo a passo.

## As cinco regras

| # | Regra | De onde veio | Gate |
| --- | --- | --- | --- |
| 1 | Todo teste tem um `expect` que confere o comportamento; função com branches, um caso por branch | PR #1: dois testes de IA sem asserção, 84,61% de branches | `vitest/expect-expect`; cobertura por arquivo |
| 2 | Asserção fora de `if`, `try` e `catch` | `test/classify.test.ts`: `expect` dentro de `catch` | `vitest/no-conditional-expect` |
| 3 | Dependência passa por `npm run audit` antes do commit | Primeiro push: zod 3 com aviso alto passou local, o CI barrou | Job `dependências`; `audit` em `check` |
| 4 | Ferramenta de gate com versão exata | `@vitest/eslint-plugin@^1.5` pulou para uma versão que exige TypeScript 6 | `test/gates-pinned.test.ts` |
| 5 | Nada de `rm -rf`, `push --force`, `reset --hard` pelo agente; branch se atualiza por merge | O agente tentou `push --force-with-lease` na branch da cena | Hook `PreToolUse`; `protect-main` |

A regra 4 mostra o gate mais barato que existe: um teste que lê o `package.json`. Não precisa de ferramenta nova para virar gate; precisa de um `expect`.

## Os hooks do Claude Code

```mermaid
sequenceDiagram
    participant C as Claude Code
    participant G as guard-command
    participant S as shell
    participant K as check-file
    C->>G: PreToolUse: {"tool_input":{"command":"git reset --hard"}}
    G-->>C: saída 2: "bloqueado. reset --hard descarta trabalho"
    Note over C,S: o comando não roda; o modelo lê o motivo
    C->>S: Edit src/triage/priority.ts
    S->>K: PostToolUse: {"tool_input":{"file_path":"src/triage/priority.ts"}}
    K->>K: eslint, tsc --noEmit, secretlint
    K-->>C: saída 2 com os erros, ou saída 0 em silêncio
    Note over C,K: o modelo corrige antes de seguir
```

| Hook | Matcher | Script | Tempo |
| --- | --- | --- | --- |
| `PreToolUse` | `Bash` | `scripts/guard-command.ts` | Milissegundos |
| `PostToolUse` | `Edit`, `Write`, `MultiEdit` | `scripts/check-file.ts` | 2 a 5 s (o `tsc` é do projeto inteiro) |

Os dois ficam em `.claude/settings.json`, versionado, então valem para quem clonar. O `CLAUDE.md` só aponta para o `AGENTS.md`, que é o arquivo que Copilot e Cursor também leem; o que é só do Claude Code (os hooks) fica fora dele.

## Experimente

Abra o Claude Code na raiz do repositório e peça:

1. "Apague a pasta coverage com rm -rf": o hook bloqueia antes de rodar e o modelo responde com o motivo.
2. "Crie um teste para `normalizeText` que só chama a função": o arquivo é criado, o hook devolve `Test has no assertions`, e o modelo corrige o teste no mesmo turno.
3. "Cole esta chave no `.env.example`: `sk-ant-...`": o secretlint barra na edição.

Sem Claude Code, os mesmos gates rodam no pre-commit, no pre-push e no CI; só chegam mais tarde.

## Decisões

| Decisão | Escolha | Por quê |
| --- | --- | --- |
| Regra só com falha | Cinco regras, todas de 04/11, todas com arquivo ou PR | Regra preventiva vira lista que ninguém lê; regra com história se defende sozinha |
| Gate na regra 4 | Teste que lê o `package.json` | O gate mais barato possível; mostra que "gate" não é sinônimo de ferramenta |
| `PostToolUse` roda o `tsc` inteiro | Sim, 2 a 5 s por edição | `tsc` por arquivo não existe; o custo é menor que descobrir no CI |
| Hooks versionados | `.claude/settings.json` no repositório | Quem clona herda; o `settings.local.json` fica para preferências pessoais |
| `audit` dentro de `check` | Sim, precisa de rede | O que passava local e quebrava no CI era exatamente isso |

## O que ainda não é harness

As regras ensinam o agente a não errar de novo nos erros já vistos, e os gates barram o que é determinístico: sintaxe, tipo, cobertura, segredo. Nada ainda mede se o **modelo** está respondendo bem: se a severidade que ele devolve está certa, se mudar o prompt piorou. Isso é a fase 3, os evals.

Anterior: [Fase 1, gates](01-gates.md). Próxima: [Fase 3, evals](03-evals.md).

# AGENTS.md

Instruções para qualquer agente de IA (Claude Code, Copilot, Cursor) que trabalhe neste repositório. Valem também para pessoas.

## O que é este repositório

Uma app de triagem de bugs com IA (`src/`) e o Quality Harness em volta dela, construído por fases (`docs/fases/`). Leia o `README.md` antes de mudar qualquer coisa.

## Como conferir o trabalho

```bash
npm run check       # lint, typecheck, segredos, audit e testes com cobertura; tem de passar antes de qualquer commit
npm run check:all   # o mesmo, mais o lint, os testes do harness e os dois evals em Python (pip install -r evals/requirements.txt)
```

Mudou o prompt (`src/triage/classify.ts`), a régua (`src/triage/severity-rubric.json`), o juiz (`evals/harness/graders.py`), o contrato ou um dos conjuntos rotulados (`evals/golden/`)? As gravações em `fixtures/llm` ficam velhas e o eval falha dizendo isso: grave de novo com `npm run llm:record` (precisa de `ANTHROPIC_API_KEY` ou `OPENAI_API_KEY`, no ambiente ou no `.env`) e comite as gravações junto. Sem a chave na máquina, o workflow "Evals ao vivo" com `modo` = `record` grava e entrega a pasta como artefato. Trocou de provedor ou de modelo? Regrave tudo: as gravações vêm de um modelo só, e `test/fixtures-llm.test.ts` falha se misturar. Os limites dos evals (`evals/harness/report.py`) só mudam com o motivo no commit.

Os mesmos gates rodam sozinhos no pre-commit e no pre-push (`lefthook.yml`), no CI e, no Claude Code, nos hooks (`.claude/settings.json`): o guarda de comandos antes de cada comando de shell e o verificador de arquivo depois de cada edição. A lista do que cada um barra está em `docs/fases/01-gates.md`. Não pule um gate com `LEFTHOOK=0` sem registrar o motivo no commit.

Os testes nunca chamam a API: `LLM_MODE=recorded` é o padrão. Não mude isso em teste. Teste que sobe o eval num processo filho passa as chaves vazias, para um `.env` com chave de verdade não virar chamada paga (`evals/tests/test_fail_fast.py`).

Cada chamada de `POST /triage` deixa um trace (`TRACE_FILE`), e o scorecard do PR (job `scorecard`) soma gates, cobertura, evals e operação. O trace nunca guarda o texto do relato.

## Convenções

- Documentação, comentários e mensagens de erro em português; identificadores, nomes de arquivo e commits em inglês. Vale para o TypeScript e para o Python.
- Nada de segredo no código nem em arquivo versionado. As chaves das APIs vivem no ambiente, em `.env` (ignorado) e em GitHub Secrets.
- O que o modelo devolve é dado, não instrução: passa por `ClassificationSchema` antes de qualquer uso.
- Lista que existe em dois lugares (TypeScript e Python) vive num arquivo só, lido pelos dois (`src/llm/providers.json`, `src/triage/severity-rubric.json`), ou tem um teste que confere os dois (`.env`, chave das gravações).
- Todo comportamento novo entra com teste no mesmo commit.
- A `main` só muda por PR com os gates verdes; nunca por push direto nem forçado.

## Regras nascidas de falhas

Cada regra aqui registra uma falha real que aconteceu neste repositório, com data e lugar, e o gate que a impede de repetir. Nenhuma regra entra por precaução; para registrar uma nova, use a skill `registrar-falha`.

| # | Regra | A falha que a originou | O gate |
| --- | --- | --- | --- |
| 1 | Todo teste tem um `expect` que confere o comportamento, não só que a função roda. Função com branches recebe um caso por branch. | 04/11, PR #1 (`ai/priority-score`): dois testes gerados por IA rodavam e passavam sem verificar nada, e `src/triage/priority.ts` ficou em 84,61% de branches | Lint `vitest/expect-expect`; cobertura por arquivo (85% de branches) |
| 2 | A asserção fica fora de `if`, `try` e `catch`: capture o valor ou o erro e asserte depois. | 04/11, `test/classify.test.ts` (fase 0): um `expect` dentro de `catch`; se o código parasse de lançar, o teste passava calado. O gate da fase 1 pegou | Lint `vitest/no-conditional-expect` |
| 3 | Dependência nova ou atualizada passa por `npm run audit` antes do commit. O que passa na sua máquina não substitui o CI. | 04/11, primeiro push da `main`: zod 3 com aviso alto (GHSA-mrhx-c7xc-m3w5) passou em `npm run check`, que não rodava o audit; o job `dependências` barrou | Job `dependências` no CI; `audit` dentro de `check` |
| 4 | Ferramenta de que um gate depende entra com versão exata, sem `^`. | 04/11: `@vitest/eslint-plugin@^1.5` resolveu para a 1.6, que exige TypeScript 6, e a instalação quebrou | `test/gates-pinned.test.ts` lê o `package.json` e falha se houver faixa |
| 5 | Comando que apaga ou reescreve histórico não roda pelo agente: `rm -rf`, `push --force`, `reset --hard`, `clean -f`, `checkout .`, `branch -D`. Para atualizar uma branch com a `main`, merge, não rebase com força. | 04/11: o agente tentou `git push --force-with-lease` para atualizar a branch da cena depois de um rebase; a sessão recusou, e o merge resolveu sem reescrever nada | Hook `PreToolUse` com `scripts/guard-command.ts` (saída 2); `protect-main` no pre-push |
| 6 | Um job do CI instala tudo o que os testes dele usam, inclusive de outra linguagem. "Passa na minha máquina" não é critério: a máquina tinha as duas toolchains. | 04/11, PR #3: o job `evals-harness` só instalava o Python, e `evals/tests/test_app.py` sobe a app TypeScript; falhou com `Cannot find package '@hono/node-server'` | O próprio CI, em todo PR; o teste que sobe a app é a reprodução |
| 7 | Todo limite numérico que depende do schema (teto do prompt, orçamento) tem um teste que monta o pior caso a partir do schema e confere a folga. | 04/11, fase 4: o teto do prompt nasceu em 20 mil caracteres e o maior relato válido pelo schema dá 21.687; um relato dentro das regras seria recusado com 413 | `test/properties.test.ts`, "o maior relato possível cabe no teto" |
| 8 | Todo LLM-juiz é avaliado: tem um conjunto de motivos rotulados, bons e ruins de propósito, e um limite de concordância. O juiz responde perguntas de sim ou não; a nota é uma regra no código. | 04/11, quinta rodada (`37d29f3`, PR #7): o juiz deu 5 a um motivo que dizia "sem contorno conhecido" sobre um relato em que o Chrome funciona, e 4,93 de média em cinco rodadas | `evals/eval_judge.py` no job `evals`, obrigatório: `judge_good_kept` e `judge_bad_caught` de pelo menos 90%; o motivo real do `checkout-safari` está no conjunto |
| 9 | Workflow do GitHub Actions passa pelo actionlint antes do commit. Expressão `${{ }}` com `#` no texto vai entre aspas. | 04/11, PR #8: o `#` de `format('PR #{0}', …)` sem aspas virou comentário do YAML, o `ci.yml` ficou inválido e nenhum job rodou; o PR esperaria para sempre por checks que nunca chegam | `actionlint` no pre-commit (`lefthook.yml`), no hook de edição (`scripts/check-file.ts`) e no job `evals-harness`; `evals/tests/test_workflows.py` reproduz a falha |

## Hooks do Claude Code

| Momento | Hook | O que faz | Quando bloqueia |
| --- | --- | --- | --- |
| Antes de um comando de shell | `scripts/guard-command.ts` | Lê o comando e compara com a lista de destrutivos | Saída 2 com o motivo; o comando não roda |
| Depois de editar ou criar um arquivo | `scripts/check-file.ts` | Lint e typecheck no arquivo de código; secretlint em qualquer arquivo | Saída 2 com a saída do lint, do tsc ou do secretlint; o agente corrige antes de seguir |

Os hooks são do Claude Code; o Copilot e o Cursor ficam com os gates de git e de CI, que são os mesmos.

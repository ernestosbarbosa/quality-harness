# Fase 1: gates determinísticos

**Resultado:** nada entra na `main` sem passar por sete gates, que rodam antes do commit, antes do push e no CI, e um PR gerado por IA com testes que não verificam nada fica bloqueado com a mensagem dizendo o quê e onde.

## Onde cada gate roda

```mermaid
flowchart LR
    E[Editor ou agente<br/>escreve código] --> PC
    subgraph PC[pre-commit · lefthook]
        direction TB
        L[lint + regras de teste]
        T[typecheck]
        S[segredos]
    end
    PC --> PP
    subgraph PP[pre-push · lefthook]
        direction TB
        M[protect-main]
        C[testes + cobertura<br/>por arquivo]
    end
    PP --> CI
    subgraph CI[GitHub Actions]
        direction TB
        G[gates: os mesmos<br/>cinco passos]
        A[dependências:<br/>npm audit]
    end
    CI -- verde --> OK[merge na main]
    CI -- vermelho --> NO[merge bloqueado:<br/>a mensagem diz<br/>o arquivo e o motivo]
    style NO fill:#fbebeb,stroke:#b3261e
    style OK fill:#e5f4e4,stroke:#4a7c59
```

Os gates locais são os mesmos do CI, só chegam mais cedo. O CI é o que vale: com a proteção da branch ligada, ninguém faz merge com ele vermelho, nem quem tem permissão de admin.

## Os gates

| Gate | Onde | O que barra | Como falha |
| --- | --- | --- | --- |
| Lint | pre-commit, CI | Erro de lint e, nos testes, `it` sem `expect`, `.only`, `.skip`, `expect` dentro de `if` ou `catch`, título repetido | `vitest/expect-expect: Test has no assertions`, com arquivo e linha |
| Typecheck | pre-commit, CI | Tipo errado, campo que não existe, retorno não tratado | `tsc` com arquivo e linha |
| Segredos | pre-commit, CI | Chave da AWS, do GCP, do GitHub, do npm, chave privada, string de conexão e a chave da Anthropic (`sk-ant-…`) | `secretlint` com o arquivo e a posição, o valor mascarado |
| Cobertura por arquivo | pre-push, CI | Qualquer arquivo de `src/` abaixo de 90% de linhas, 85% de branches ou 90% de funções | `ERROR: Coverage for branches (50%) does not meet "src/x.ts" threshold (85%)` |
| protect-main | pre-push | Apagar a `main` no remoto e push forçado sobre ela | `protect-main: push recusado`, com o motivo |
| Comando destrutivo | onde for chamado | `rm -rf`, `git push --force`, `reset --hard`, `clean -f`, `checkout .`, `branch -D`, `DROP TABLE`, `chmod 777`, escrita em disco, `curl \| sh` | `guard-command: bloqueado`, com o motivo e o comando; saída 2 (o código que o hook do Claude Code trata como bloqueio, ligado na fase 2) |
| Dependências | CI | Vulnerabilidade alta ou crítica nas dependências de produção | `npm audit` com o pacote e o aviso |

Por que **cobertura por arquivo**, e não a média: com 12 arquivos a 100%, um arquivo novo a 40% ainda deixa a média em 95%. O gate olha cada arquivo, então o código novo não se esconde atrás do antigo.

Por que **teste sem asserção é lint, não cobertura**: cobertura mede o que foi executado, não o que foi verificado. Um teste que chama a função e não confere nada cobre a linha. A regra `expect-expect` é o gate que pega isso; a cobertura pega o que o teste nem executou.

## A cena: o PR gerado por IA barrado

A branch `ai/priority-score` tem um commit com cara de agente: uma feature plausível (pontuação de prioridade para a fila de triagem) e dois testes que rodam, passam e não verificam nada. Para a gravação de tela:

1. `git push -u origin ai/priority-score` e abra o PR no GitHub com o texto abaixo.
2. O check `gates` fica vermelho em dois lugares: o lint, com `Test has no assertions` nos dois testes, e a cobertura, com `src/triage/priority.ts` abaixo de 85% de branches.
3. O botão de merge fica bloqueado (com a proteção da branch ligada). Grave o cursor passando pelos checks e parando no vermelho, e a mensagem do gate aberta.
4. Deixe o PR aberto: é a prova viva. Não corrija os testes nele.

Texto para o PR:

> **feat(triage): priority score and label**
>
> Adds `priorityOf` and `priorityLabel` to order the triage queue by severity, component criticality, duplicate status and age. Includes unit tests.
>
> Generated with Claude Code.

## O que aconteceu no primeiro push

O gate de dependências barrou a própria `main` no primeiro push para o GitHub: o `zod` 3 tinha um aviso alto (esgotamento de memória ao validar coleções grandes, [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)) e o `@hono/node-server` 1 um moderado em `serveStatic`. Localmente tudo passava: `npm run check` não roda o audit, e o CI é quem vale. A correção foi subir os dois para a versão maior seguinte; os 77 testes passaram sem mudar uma linha da app, porque o contrato está em um lugar só. Sobram avisos moderados em dependências de desenvolvimento, que o gate não cobre de propósito.

## Ligar a proteção da branch no GitHub

Sem isto, o check vermelho é só um aviso. Em Settings → Branches → Add branch ruleset (ou Add rule), para `main`:

- [ ] Require a pull request before merging
- [ ] Require status checks to pass: `gates` e `dependências`
- [ ] Require branches to be up to date before merging
- [ ] Do not allow bypassing the above settings (inclui admins)
- [ ] Block force pushes e Restrict deletions

## Pular um gate

`LEFTHOOK=0 git commit …` pula os hooks locais; o CI continua valendo. Quando for preciso, o motivo vai na mensagem do commit, e cada vez que isso acontecer é um candidato a regra na fase 2: o gate estava errado, ou faltava um caso.

## Decisões

| Decisão | Escolha | Por quê |
| --- | --- | --- |
| Hooks locais | lefthook | Um arquivo YAML, paralelo, roda `{staged_files}`; sem script em `package.json` para cada hook |
| Limites | 90 / 85 / 90 por arquivo | A base está em 100% de linhas e 98,75% de branches; o limite deixa folga para código legítimo e barra o arquivo sem teste |
| Fora da cobertura | `src/index.ts` e `src/llm/client.ts` | Bootstrap do servidor e um arquivo só de tipos; qualquer outra exclusão passa por PR |
| Segredos | secretlint, com padrão para `sk-ant-` | Roda igual no pre-commit e no CI, sem licença; o preset não conhecia a chave da Anthropic |
| Dependências | `npm audit` só de produção, nível alto | Avisos de dev e baixos não bloqueiam entrega |
| protect-main | hook de pre-push, não só regra do GitHub | O hook explica o motivo antes de o push sair; a regra do GitHub é a segunda camada |

## Como conferir

```bash
npm ci                 # instala os hooks (lefthook install)
npm run check          # lint, typecheck, segredos, testes com cobertura
npm run guard -- "rm -rf dist"   # sai com código 2 e o motivo
git checkout ai/priority-score && npm run check   # falha nos dois gates da cena
```

## O que ainda não é harness

Os gates barram o resultado errado depois de escrito. Nenhuma regra ainda ensina o agente a não escrever errado, e o `guard-command` ainda não está ligado ao Claude Code. Isso é a fase 2: o `AGENTS.md` ganha a primeira regra, nascida desta cena, e os hooks `PreToolUse` e `PostToolUse` entram.

Anterior: [Fase 0, a base](00-base.md). Próxima: [Fase 2, contexto e regras](02-regras.md).

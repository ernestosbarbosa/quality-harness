# Fase 0: a base

**Resultado:** uma app de triagem de bugs com IA que roda, com 41 testes, lint e typecheck verdes, e um CI que confere tudo em cada PR sem chamar o modelo. (Na fase 1 os testes passaram a 77, com a cobertura e os guardas.)

## O que foi construído

```mermaid
flowchart LR
    subgraph src
        A[app.ts<br/>rotas] --> T[triage/triage.ts<br/>o fluxo]
        T --> N[normalize.ts]
        T --> D[dedup.ts]
        T --> C[classify.ts]
        C --> L[llm/<br/>client, anthropic,<br/>recorded]
        T --> S[schema.ts<br/>o contrato]
    end
    subgraph test
        TN[normalize] & TD[dedup] & TC[classify] & TA[app] & TL[llm]
    end
    test -.-> src
```

| Peça | Arquivo | O que faz |
| --- | --- | --- |
| Contrato | `src/triage/schema.ts` | O que entra (relato, relatos conhecidos) e o que sai (triagem), em zod. A resposta do modelo passa pelo mesmo schema |
| Normalização | `src/triage/normalize.ts` | Sem acento, URL, id, número e stopwords, para comparar relatos |
| Dedup | `src/triage/dedup.ts` | Jaccard dos tokens, pelo título ou pelo texto inteiro; duplicata acima de 0,6 |
| Classificação | `src/triage/classify.ts` | Prompt fixo, resposta em JSON, validada; fora do contrato é `ClassificationError` |
| Porta do modelo | `src/llm/` | Uma interface, três clientes: Anthropic, gravado e gravador |
| API | `src/app.ts` | `GET /health`, `POST /triage` com 400, 200 e 502 |
| Gravação | `scripts/record-fixtures.ts` | Grava as respostas do modelo para os relatos de `fixtures/inputs` |
| CI | `.github/workflows/ci.yml` | `npm ci`, lint, typecheck, testes |

## Decisões

| Decisão | Escolha | Por quê |
| --- | --- | --- |
| Stack | TypeScript, Node 22 | A linguagem do Playwright e do Cypress; ESLint, tsc e Vitest viram gates sem invenção |
| Framework HTTP | Hono | Pequeno, tipado e testável sem subir servidor (`app.request`) |
| Validação | zod | O contrato é código, e o mesmo schema valida a entrada e a resposta do modelo |
| Modelo padrão | `claude-haiku-5-5` | Barato para evals; troca por variável de ambiente |
| Modo padrão do modelo | gravado | Testes e PRs determinísticos, sem custo e sem segredo; rodam em fork |
| Resposta do modelo | JSON extraído e validado | Texto fora do contrato é erro 502, não "quase certo" |
| Dedup | Jaccard de tokens, sem modelo | Determinístico e explicável; é a parte que os gates podem cobrir por completo |
| Idioma | Docs em português, código em inglês | O mentorado lê em português e leva o código para a empresa como está |

## Como conferir

```bash
npm ci && npm run check
npm run dev
curl -s localhost:3000/health
```

Com uma chave da Anthropic ou da OpenAI no ambiente, grave as respostas uma vez e os testes passam a ter o modelo "de verdade" sem rede:

```bash
npm run llm:record    # com ANTHROPIC_API_KEY ou OPENAI_API_KEY exportada
```

## O que ainda não é harness

Nesta fase o CI só confere: nada bloqueia. Não há limite de cobertura, nada impede um teste sem asserção, nenhum hook roda antes do commit e o AGENTS.md ainda não existe. É de propósito: a fase 1 mostra cada gate entrando por causa de uma falha que esta base deixa passar.

Próxima: [Fase 1, gates determinísticos](01-gates.md).

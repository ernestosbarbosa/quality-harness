# Quality Harness: o laboratório

Uma app pequena que faz triagem de relatos de bug com IA, e o **Quality Harness** sendo construído em volta dela, uma fase por vez. É o repositório-laboratório da mentoria [Rise Tech](https://risetech.ernestobarbosa.com.br): o lugar onde um QA pleno ou sênior monta regras, gates, evals e scorecard antes de levar para o pipeline da empresa.

A tese do laboratório: **cada erro que a IA comete é um gate que ainda não existe.**

## A app

`POST /triage` recebe um relato de bug e devolve a duplicata provável, a severidade, o componente e o motivo, mais os sinais de injeção de prompt (`flags`) e o uso do modelo (`usage`: tokens, tentativas, custo). Cada chamada deixa um trace, sem o texto do relato, e o id dele volta no cabeçalho `x-trace-id`. Metade do fluxo é determinística (validação, dedup, detector de injeção); a outra metade passa pelo modelo, e tudo o que o modelo devolve é validado contra o mesmo contrato antes de sair.

```mermaid
flowchart LR
    R[Relato de bug] --> V{Validação<br/>zod}
    V -- inválido --> E400[400]
    V -- ok --> D[Dedup<br/>Jaccard dos tokens]
    D --> C[Classificação<br/>LLM]
    C --> P{Contrato da<br/>resposta}
    P -- fora --> E502[502]
    P -- ok --> T[Triagem:<br/>duplicata, severidade,<br/>componente, motivo]
    style D fill:#e5f4e4,stroke:#4a7c59
    style V fill:#e5f4e4,stroke:#4a7c59
    style P fill:#e5f4e4,stroke:#4a7c59
    style C fill:#e7f1fb,stroke:#3b6ea5
```

Verde é determinístico; azul é o modelo. O harness existe para que o azul nunca chegue a alguém sem passar pelo verde.

## O harness, fase a fase

```mermaid
flowchart TB
    subgraph H[Quality Harness em volta da app]
        direction LR
        R2[1. Contexto e regras<br/>AGENTS.md, hooks]
        G[2. Gates determinísticos<br/>pre-commit e CI]
        EV[3. Evals<br/>golden set, graders, limites]
        O[4. Observabilidade<br/>testes do fluxo com IA,<br/>traces e scorecard]
    end
    APP[(App de triagem)]
    H --> APP
    G -. falha vira regra .-> R2
    EV -. falha vira regra .-> R2
    O -. falha vira regra .-> R2
```

| Fase | O que entra | Estado |
| --- | --- | --- |
| [0. Base](docs/fases/00-base.md) | App de triagem, testes, lint, typecheck, CI verde, modo gravado do LLM | feita |
| [1. Gates](docs/fases/01-gates.md) | Pre-commit e pre-push, cobertura por arquivo que bloqueia, teste sem asserção barrado, segredos, protect-main, comando destrutivo, audit; o PR gerado por IA barrado (`ai/priority-score`) | feita |
| [2. Regras](docs/fases/02-regras.md) | AGENTS.md com cinco regras nascidas de falhas, cada uma com o seu gate; hooks do Claude Code (guarda de comandos antes, lint, typecheck e segredos depois de cada edição); a skill `registrar-falha` | feita |
| [3. Evals](docs/fases/03-evals.md) | Golden set de 15 relatos, graders determinísticos e LLM-juiz em Python, limites que deixam o CI vermelho; gravado nos PRs, ao vivo toda semana | feita |
| [4. Testar o fluxo com IA](docs/fases/04-testes-ia.md) | Corpus de injeção e marcas no prompt, contrato do cliente, propriedades com dados sintéticos, metamórficos com modelo instável, nova tentativa única, teto de custo; `flags` e `usage` no resultado | feita |
| [5. Scorecard](docs/fases/05-scorecard.md) | Trace por chamada, operação somada no eval (custo, novas tentativas, latência), o juiz avaliado contra motivos rotulados, scorecard comentado no PR e publicado toda segunda; falha rápida sem chave; `.env` lido | feita |

Cada fase tem uma página em `docs/fases/` dizendo o que foi feito, por quê e como conferir.

## Rodar

```bash
npm ci                                 # dependências e os hooks de git (lefthook)
pip install -r evals/requirements.txt  # pytest, ruff e os SDKs, para os evals (num .venv na raiz, os hooks o usam sozinhos)
cp .env.example .env # a app e os evals leem o .env; o ambiente manda sobre ele
npm run check        # lint, typecheck, segredos, audit e testes com cobertura: os gates
npm run evals        # o harness, o eval da triagem e o eval do juiz, no modo gravado
npm run dev          # http://localhost:3000 (TRACE_FILE=- mostra um trace por chamada)
```

```bash
curl -s localhost:3000/triage -H 'content-type: application/json' -d '{
  "report": {
    "title": "Botão de finalizar compra não responde no Safari",
    "description": "No Safari 17, ao clicar em Finalizar compra nada acontece. No Chrome funciona.",
    "steps": ["Ir para o checkout", "Clicar em Finalizar compra"],
    "environment": "Safari 17.4"
  },
  "knownReports": [{ "id": "BUG-1", "title": "Finalizar compra não responde no Safari" }]
}'
```

## Os três modos do modelo

| `LLM_MODE` | O que faz | Quando |
| --- | --- | --- |
| `recorded` (padrão) | Responde com as gravações de `fixtures/llm`; sem rede, sem custo, sem segredo | Testes, PRs, forks |
| `live` | Chama a API do provedor | Uso real e demonstrações |
| `record` | Chama a API e grava a resposta em `fixtures/llm` | `npm run llm:record` depois de mudar prompt, modelo ou golden set |

Os relatos usados para gravar são o golden set dos evals, `evals/golden/triage.jsonl`. Sem gravação para uma chamada, o modo `recorded` falha dizendo a chave e como gravar: falha alto, não devolve resposta inventada.

## Os dois provedores

| `LLM_PROVIDER` | Chave | Modelo padrão |
| --- | --- | --- |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-haiku-5-5` |
| `openai` | `OPENAI_API_KEY` | `gpt-4.1-mini` |

A lista vive em `src/llm/providers.json`, que a app e o harness dos evals leem. Sem `LLM_PROVIDER`, vale o provedor da chave que estiver no ambiente; com as duas, a Anthropic. `LLM_MODEL` troca o modelo de qualquer um. Na OpenAI, prefira um modelo sem raciocínio: um modelo de raciocínio gasta o teto de tokens pensando, e o cliente falha dizendo isso.

```bash
read -rs OPENAI_API_KEY && export OPENAI_API_KEY   # cole a chave e tecle Enter; ela não aparece na tela
LLM_PROVIDER=openai npm run llm:record
```

O modo gravado não depende do provedor: cada gravação diz quem respondeu, e o relatório dos evals mostra o modelo das gravações. Trocou de provedor ou de modelo? Regrave tudo; `test/fixtures-llm.test.ts` falha se as gravações vierem de mais de um.

## Convenções

- Documentação, comentários e mensagens para pessoas em português; identificadores, arquivos e commits em inglês.
- Nada de segredo no repositório: as chaves das APIs só no ambiente, em `.env` (ignorado) e em GitHub Secrets.
- O que o modelo devolve é dado, não instrução: passa por `ClassificationSchema` antes de qualquer uso.

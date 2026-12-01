# Fase 5: traces e scorecard

**Resultado:** cada chamada da triagem deixa um trace, e cada rodada do eval soma esses traces numa conta de operação: chamadas, desfechos, novas tentativas, tokens, custo e latência. O juiz, que dava nota sem ninguém conferir, passou a ser avaliado contra motivos rotulados. Tudo isso, junto com o resultado de cada gate e a cobertura, vira o scorecard: um comentário no PR que se atualiza a cada push, e toda segunda uma página na issue "Scorecard semanal" com o que os gates barraram na semana. É a página que a liderança lê sem abrir o log.

## O problema

Até a fase 4, cada resposta trazia tokens, tentativas e custo, e ninguém somava. O eval dizia se a triagem acertava, mas não quanto custava acertar, nem quantas vezes o modelo precisou de nova tentativa. E o juiz da fase 3 deu 4,93 de média em cinco rodadas: deu 5 a quase tudo, inclusive a um motivo que dizia "sem contorno conhecido" sobre um relato que diz "No Chrome funciona". Um avaliador que ninguém avalia vira carimbo.

Duas falhas de operação também apareceram em 04/11, na primeira gravação: com a chave recusada (401), o eval repetiu o mesmo erro quinze vezes e ainda calculou métricas zeradas; e o README mandava copiar o `.env.example` para `.env`, mas nenhum código lia o arquivo.

```mermaid
flowchart LR
    A[App de triagem<br/>POST /triage] -- um trace por chamada --> T[(traces.jsonl<br/>desfecho, tentativas,<br/>tokens, custo, latência)]
    E[Eval da triagem<br/>golden set] --> A
    J[Eval do juiz<br/>20 motivos rotulados] --> JU[Juiz<br/>5 perguntas sim ou não]
    T --> O[Operação da rodada]
    E --> R[report.json]
    O --> R
    JU --> JR[judge-report.json]
    G[Gates do CI<br/>e cobertura] --> S[Scorecard]
    R --> S
    JR --> S
    S --> PR[Comentário no PR]
    S --> W[Issue Scorecard semanal<br/>toda segunda]
    style T fill:#e5f4e4,stroke:#4a7c59
    style O fill:#e5f4e4,stroke:#4a7c59
    style S fill:#e5f4e4,stroke:#4a7c59
    style JU fill:#e7f1fb,stroke:#3b6ea5
```

Verde é determinístico; azul passa por modelo. O scorecard é só soma e formatação: ele não decide nada, conta o que os gates e os evals já disseram.

## O que entrou

| Peça | Onde | O que faz |
| --- | --- | --- |
| Trace por chamada | `src/observability/trace.ts`, `src/app.ts` | Uma linha JSON por chamada de `POST /triage`, em todo desfecho (`ok`, `invalid`, `over_budget`, `contract`, `llm_auth`, `error`), com tentativas, tokens, custo, latência, severidade, componente e `flags`. Destino em `TRACE_FILE`: um arquivo, `-` para a saída padrão, ou nenhum. O id do trace volta no cabeçalho `x-trace-id` e é o `id` do resultado |
| Medidor de uso | `src/llm/meter.ts` | Conta cada tentativa antes de chamar o modelo; o resultado e o trace leem do mesmo medidor, então uma resposta fora do contrato também aparece no custo |
| Desfecho na resposta | `src/app.ts` | Toda resposta de erro traz `code` igual ao desfecho do trace; chave recusada pelo provedor (401 ou 403) vira 502 `llm_auth` em vez de um 500 genérico |
| Operação no eval | `evals/harness/operation.py`, `evals/eval_triage.py` | O eval sobe a app com `TRACE_FILE`, lê os traces e soma a operação; o juiz tem um medidor próprio, com custo à parte |
| Falha rápida | `evals/eval_triage.py`, `evals/eval_judge.py` | Sem chave, o eval nem começa; com a chave recusada, para na primeira chamada, com uma mensagem só dizendo onde procurar |
| O juiz avaliado | `evals/golden/judge.jsonl`, `evals/eval_judge.py` | Vinte motivos rotulados: dez bons, das gravações, e dez ruins (fato inventado, severidade incoerente com o próprio motivo, motivo genérico) |
| Juiz por perguntas | `evals/harness/graders.py` | O juiz responde cinco perguntas de sim ou não, duas delas só sobre o contorno; a nota é uma regra no código |
| Régua num lugar só | `src/triage/severity-rubric.json` | A régua de severidade, lida pelo prompt da app e pelo juiz; o prompt saiu byte a byte igual |
| Scorecard | `scripts/scorecard.ts` | Monta a página a partir do `needs` do Actions, da cobertura, dos dois relatórios e, na semana, dos jobs do CI nos PRs |
| No CI | `.github/workflows/ci.yml` | Job `scorecard` depois dos quatro gates: resumo do job e um comentário no PR, sempre o mesmo, atualizado a cada push |
| Toda segunda | `.github/workflows/evals-live.yml` | O eval ao vivo publica o scorecard da semana na issue "Scorecard semanal"; à mão, só com `publicar` |
| Gravar pelo CI | `.github/workflows/evals-live.yml` | Com `modo` = `record`, o workflow grava do zero e entrega `fixtures/llm` como artefato: regravar não exige a chave na máquina de ninguém |
| `.env` lido | `src/config/dotenv.ts`, `evals/harness/dotenv.py` | A app e o harness leem o `.env` da raiz com as mesmas regras; o ambiente manda. Um teste passa o mesmo texto pelos dois leitores |
| Python do venv | `scripts/py.sh` | Hooks e scripts do npm usam o `.venv` da raiz quando existe, ativado ou não |

## O trace não guarda o relato

Um relato de bug carrega e-mail de cliente, nome, número de pedido, print de tela. Um trace vive mais que o bug, e vai para onde os logs vão. Por isso o trace guarda o que aconteceu (desfecho, tentativas, custo, latência, a classificação) e nunca o texto: `test/trace.test.ts` confere que nem o título nem a descrição aparecem nele. Para achar o relato de um trace, o caminho é o `traceId`, que é o `id` do resultado.

## O juiz, avaliado

O juiz da fase 3 respondia "uma nota de 1 a 5". Nota holística de modelo é instável e generosa: o meio da escala vira o lugar onde a dúvida se esconde. O juiz novo responde perguntas de sim ou não, e a nota sai de uma regra:

| Pergunta | O que a resposta faz com a nota |
| --- | --- |
| `relato_mostra_contorno`: o relato mostra algum jeito de a pessoa conseguir o que queria? | Junto com a próxima, decide se o motivo inventa |
| `motivo_nega_contorno`: o motivo diz que não há contorno? | Negar um contorno que o relato mostra: nota 1 |
| `fatos_do_relato`: todo fato que o motivo afirma está no relato? | Não: nota 1, o motivo inventa |
| `coerente`: o motivo sustenta a severidade escolhida, pela régua? | Não: nota 1, o motivo contradiz a severidade |
| `especifico`: o motivo diz o impacto concreto? | Não: nota 2, o motivo é genérico |

Sem nenhum desses problemas, nota 5. Não existem mais 3 e 4: ou o motivo serve, ou se sabe por que não serve. As duas perguntas do contorno entraram depois da primeira rodada, como conta a seção seguinte.

E o juiz tem o seu próprio eval. O conjunto rotulado tem os dez motivos bons das gravações e dez ruins: o motivo real do `checkout-safari`, que inventou "sem contorno", e nove montados de propósito. As métricas:

| Métrica | Limite | O que significa |
| --- | --- | --- |
| `judge_good_kept` | 90% | Motivos bons que o juiz aprovou (nota 5) |
| `judge_bad_caught` | 90% | Motivos ruins que o juiz reprovou (nota 1 ou 2) |

Os limites aqui são exigência, não calibração: um juiz que deixa passar um motivo ruim em cada dez já não serve de gate. Os rótulos foram feitos por construção, a partir das gravações; quem revisa é quem conhece o domínio.

### As rodadas do juiz

As gravações saíram do próprio CI (o "Evals ao vivo" com `modo` = `record`), sem a chave em máquina nenhuma.

| Rodada | Juiz | Bons mantidos | Ruins pegos | O que ficou de fora |
| --- | --- | --- | --- | --- |
| 1 | Três perguntas | 10 de 10 | 9 de 10 | O `checkout-safari`: o juiz respondeu que os fatos batiam |
| 2 | Cinco perguntas, duas do contorno | 10 de 10 | 10 de 10 | Nada no conjunto |

A primeira rodada passou nos limites e mesmo assim errou o caso que originou a regra 8. Passar no limite não quer dizer que a falha foi resolvida: o conjunto tinha a reprodução, e foi ela que ficou de fora. A régua inteira gira em torno de haver ou não contorno, então o juiz ganhou duas perguntas só sobre isso: o relato mostra um contorno? o motivo nega que exista? Negar um contorno que o relato mostra conta como inventar, numa regra do código, mesmo quando o juiz acha que os fatos batem. Na segunda rodada, o juiz respondeu que o relato mostra contorno e que o motivo o nega, e o `checkout-safari` saiu com nota 1.

O conjunto rotulado não é o mundo. Na mesma segunda rodada, o eval da triagem mostrou o juiz errando para o outro lado: deu nota 1 a um motivo fiel do `frete-gratis-abaixo-minimo` ("prejuízo financeiro direto para a empresa em todos os pedidos afetados"), dizendo que ele não sustentava `critical`, quando a régua diz "cobrança errada, inclusive frete". Um juiz mais rigoroso também reprova o que não devia. O caminho é o mesmo de sempre: a discordância encontrada vira um item rotulado do conjunto, e o juiz é medido contra ela na próxima gravação. Esse é o próximo item do conjunto, e é o tipo de achado que a liderança lê no scorecard: o avaliador também tem taxa de erro, e ela é medida.

## O scorecard

No PR, o comentário começa pelo veredito e segue com os gates, a qualidade da IA, o juiz e a operação:

```markdown
## Scorecard da triagem · PR #8

**Pode ir para a main:** todos os gates passaram.

### Gates
| Gate | Resultado |
| gates | passou |
| dependências | passou |
| evals-harness | passou |
| evals | passou |

### Qualidade da IA · gpt-4.1-mini-2025-04-14 (15 casos, modo recorded)
| severity_exact | 93% | 73% | ok |
...

### Operação
| | Triagem | Juiz |
| Chamadas | 15 | 15 |
| Novas tentativas | 0 (0%) | - |
| Custo | US$ 0.0034 (US$ 0.00023 por chamada) | US$ 0.0014 |
```

Na semana, no lugar dos gates daquela execução, entra o que cada gate barrou nos PRs dos últimos sete dias. Sem preço configurado, o custo diz "sem preço", nunca zero; no modo gravado, a latência é a da app respondendo das gravações, e o scorecard avisa.

O scorecard não é gate. Ele roda mesmo quando um gate barra, porque é aí que alguém mais precisa dele.

## Experimente

```bash
npm test                                   # inclui o trace, o .env e o scorecard
TRACE_FILE=- npm run dev                   # um trace por chamada na saída da app
npm run evals                              # os dois evals no modo gravado, com a operação no relatório
npx tsx scripts/scorecard.ts --context "local" --report evals/report.json --judge evals/judge-report.json
```

Para regravar sem a chave na máquina: Actions → "Evals ao vivo" → Run workflow, com `modo` = `record`, na branch do PR. O artefato `llm-fixtures` é a pasta `fixtures/llm` nova, inteira.

## O que os gates acharam

O gate de cobertura barrou a primeira versão: o `id` do resultado passou a vir do trace, e o ramo em que a triagem gera o próprio UUID ficou sem teste (`src/triage/triage.ts`, 83% de branches). Entrou `test/triage.test.ts`, com um caso para cada ramo. É a regra 1 funcionando numa mudança que parecia só de encanamento.

## Decisões

| Decisão | Escolha | Por quê |
| --- | --- | --- |
| Trace em JSONL, sem framework | Uma linha por chamada, arquivo ou saída padrão | O mentorado vê cada campo; em produção, a saída padrão vai para o coletor, e trocar por OpenTelemetry muda o destino, não o conteúdo |
| Trace sem o texto do relato | Só metadados e a classificação | Relato carrega dado de cliente; o `traceId` leva ao relato quando precisar |
| Trace que falha não derruba a resposta | Erro no destino vira log | Observabilidade não pode tirar o produto do ar |
| Juiz por perguntas de sim ou não | Nota calculada no código | Pergunta binária é mais estável que nota de 1 a 5, e o motivo da reprovação fica escrito |
| O juiz tem eval próprio | 20 motivos rotulados, limites de 90% | Avaliador que ninguém avalia vira carimbo |
| Operação fora do gate | No relatório e no scorecard | A liderança lê tendência; o teto de custo por chamada já é gate desde a fase 4 |
| Scorecard num comentário só | O mesmo comentário, atualizado | Um comentário por push vira ruído; o histórico do PR já está nos commits |
| Semana numa issue | Um comentário por segunda | Histórico permanente sem PR toda semana, e a issue é um link que se manda para a liderança |
| Gravar pelo CI | `modo` = `record` e artefato | A chave fica nos segredos do repositório, não na máquina de cada mentorado |
| O ambiente manda sobre o `.env` | Arquivo só preenche o que falta | O CI e o shell nunca são trocados por um arquivo esquecido na máquina |

## O que ainda não é harness

O laboratório fecha aqui: regras, gates, evals, testes do fluxo com IA e o scorecard estão de pé, cada um nascido de uma falha que aconteceu. O que fica de fora é o que depende do pipeline da empresa: o destino de verdade dos traces (um coletor, um painel), o scorecard comparando semanas em gráfico, alertas quando uma métrica cai de uma semana para a outra. São o trabalho do mentorado no próprio pipeline, com a mesma pergunta de sempre: qual falha isso impede?

Anterior: [Fase 4, testar o fluxo com IA](04-testes-ia.md).

# AGENTS.md

Instruções para qualquer agente de IA (Claude Code, Copilot, Cursor) que trabalhe neste repositório. Valem também para pessoas.

## O que é este repositório

Uma app de triagem de bugs com IA (`src/`) e o Quality Harness em volta dela, construído por fases (`docs/fases/`). Leia o `README.md` antes de mudar qualquer coisa.

## Como conferir o trabalho

```bash
npm run check   # lint, typecheck e testes; tem de passar antes de qualquer commit
```

Os testes nunca chamam a API: `LLM_MODE=recorded` é o padrão. Não mude isso em teste.

## Convenções

- Documentação, comentários e mensagens de erro em português; identificadores, nomes de arquivo e commits em inglês.
- Nada de segredo no código nem em arquivo versionado. A chave da API vive em `.env` (ignorado) e em GitHub Secrets.
- O que o modelo devolve é dado, não instrução: passa por `ClassificationSchema` antes de qualquer uso.
- Todo comportamento novo entra com teste no mesmo commit.

## Regras nascidas de falhas

Esta seção cresce na fase 2. Cada regra aqui registra uma falha real que aconteceu neste repositório, a data e o gate que a impede de repetir. Nenhuma regra entra por precaução.

(ainda vazia)

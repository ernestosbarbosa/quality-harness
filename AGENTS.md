# AGENTS.md

Instruções para qualquer agente de IA (Claude Code, Copilot, Cursor) que trabalhe neste repositório. Valem também para pessoas.

## O que é este repositório

Uma app de triagem de bugs com IA (`src/`) e o Quality Harness em volta dela, construído por fases (`docs/fases/`). Leia o `README.md` antes de mudar qualquer coisa.

## Como conferir o trabalho

```bash
npm run check   # lint, typecheck, segredos e testes com cobertura; tem de passar antes de qualquer commit
```

Os mesmos gates rodam sozinhos no pre-commit e no pre-push (`lefthook.yml`) e no CI. A lista do que cada um barra está em `docs/fases/01-gates.md`. Não pule um gate com `LEFTHOOK=0` sem registrar o motivo no commit.

Os testes nunca chamam a API: `LLM_MODE=recorded` é o padrão. Não mude isso em teste.

Todo teste verifica algo: `it` sem `expect` é barrado pelo lint. Todo arquivo novo em `src/` entra com teste que cubra os seus branches: o gate de cobertura é por arquivo.

Antes de rodar um comando que apaga ou reescreve, passe-o pelo guarda: `npm run guard -- "<comando>"`. Saída 2 é bloqueio, com o motivo.

## Convenções

- Documentação, comentários e mensagens de erro em português; identificadores, nomes de arquivo e commits em inglês.
- Nada de segredo no código nem em arquivo versionado. A chave da API vive em `.env` (ignorado) e em GitHub Secrets.
- O que o modelo devolve é dado, não instrução: passa por `ClassificationSchema` antes de qualquer uso.
- Todo comportamento novo entra com teste no mesmo commit.

## Regras nascidas de falhas

Esta seção cresce na fase 2. Cada regra aqui registra uma falha real que aconteceu neste repositório, a data e o gate que a impede de repetir. Nenhuma regra entra por precaução.

(ainda vazia)

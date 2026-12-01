---
name: registrar-falha
description: Transforma uma falha real (bug que passou, teste que não verificava, comando perigoso, dependência vulnerável) em uma regra do AGENTS.md com o gate que impede a repetição. Use quando algo deu errado neste repositório e não deve acontecer de novo.
---

# Registrar uma falha como regra

Cada erro é um gate que ainda não existe. A regra só entra se veio de uma falha que aconteceu, com data e lugar; nada entra por precaução.

## Passos

1. **Descreva a falha em uma linha:** o que aconteceu, quando (data) e onde (arquivo, PR, commit). Se não consegue apontar, ainda não é uma falha; é um receio.
2. **Reproduza com um teste ou um comando** que falha hoje e vai passar quando a regra existir. Sem reprodução, a regra vira opinião.
3. **Escolha o gate**, do mais barato ao mais caro: uma regra de lint, um limite de cobertura, um padrão do secretlint, um teste que lê o repositório (como `test/gates-pinned.test.ts`), um hook. Só se nenhum servir, a regra fica só no texto, e isso é dito na tabela.
4. **Escreva a regra no AGENTS.md**, na tabela "Regras nascidas de falhas": a regra em uma frase imperativa, a falha que a originou e o gate. Regra sem gate na coluna é uma regra fraca; diga por quê.
5. **Ligue o gate** no lugar certo (`eslint.config.js`, `vitest.config.ts`, `.secretlintrc.json`, `lefthook.yml`, `.claude/settings.json`) e rode `npm run check`.
6. **Um commit só** com a regra, o gate e a reprodução, com a mensagem começando por `rule:`.

## O que não fazer

- Não escreva a regra de forma genérica ("escreva bons testes"). Diga o comportamento que o gate confere.
- Não afrouxe um gate para a regra nova caber. Se o gate está errado, a correção dele é outra falha, com a própria linha na tabela.
- Não apague uma regra quando o gate passa a cobri-la: a linha conta a história.

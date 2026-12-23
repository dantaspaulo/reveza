# Reveza: para quem mexe no código

Só o que o código não conta. O desenho e o porquê estão em `docs/ARQUITETURA.md`: leia a seção da parte que vai mudar. O
que a revisão procura está em `REVIEW.md`.

## Onde isto roda
- O agente (`agente/`) fica ligado no computador de cada pessoa, sem ninguém olhando, em macOS, Linux e Windows. Um erro
  nele troca a conta ou derruba o login de todas as sessões abertas dela. Na dúvida, o agente não mexe.
- A nuvem (`nuvem/`) é o projeto Supabase de cada pessoa, no plano grátis, e ninguém daqui entra nela. O que estiver
  errado numa migração lançada só se conserta com outra migração.
- Computadores, nuvem e painel se atualizam sozinhos, em horas diferentes. Toda mudança convive com a versão anterior das
  outras partes, nas duas ordens.
- O mod (`mod/`) roda dentro das sessões do assistente: lento ou com erro, ele atrasa a pessoa.

## Conferir
```bash
node scripts/ensaio.mjs --so-aqui      # tudo o que dá para rodar neste computador; aceita mudança sem commit
```
Na primeira vez: `npm ci` na raiz, em `agente`, `nuvem` e `painel`, e `npm run react-bits` em `painel`.

Uma parte só:
- agente: `npx tsc -p tsconfig.json && node scripts/testar.mjs <nome>` em `agente`. O teste roda o compilado: sem o
  `tsc`, ele prova o código de antes.
- nuvem: `node --test testes/<nome>.test.mjs` em `nuvem` (Postgres em memória, com todas as migrações).
- painel: `npx vitest run <arquivo>` em `painel`.
- mod: `claude plugin test mod` na raiz. Precisa do Claude Code instalado e não entra no comando de cima.

Correção leva teste que falha com o defeito de volta: tire a correção e veja o teste ficar vermelho. O erro típico daqui
só aparece com vários computadores, a rede caindo no meio ou o computador que dormiu: teste esses casos também.

## Regras
- O repositório é público. Nada de segredo, e-mail, nome de empresa ou caminho pessoal em código, teste, commit ou
  CHANGELOG; nos testes, contas `.exemplo`. Ligue a trava no clone: `git config core.hooksPath .githooks`.
- Os componentes do React Bits não entram no repositório: a licença não deixa redistribuir.
- Mudança na nuvem é uma migração nova, nunca a edição de uma lançada. Permissão nova vai na `0099`.
- Código, comentários e commits em português (Conventional Commits). Texto de tela em português e inglês, sem nome de
  marca do assistente e sem travessão.

## Publicar (quem mantém)
Todo envio à `main` é público, e a release chega sozinha aos computadores de quem usa. Os portões, nesta ordem:
1. a entrada `## X.Y.Z · DD/MM/AAAA` no topo do `CHANGELOG.md`, escrita para quem usa, e tudo em commit;
2. `node scripts/ensaio.mjs` verde: a parte daqui e os três fluxos do GitHub (instalação nos três sistemas, Windows de
   verdade e ponta a ponta) sobre a mesma árvore. Vermelho: ache a causa, não repita;
3. `node scripts/versao.mjs lancar X.Y.Z`: sobe a versão, sela as migrações novas, commita, envia, marca a tag e cria a
   release. Não faça esses passos à mão.

Versão lançada não se refaz: o conserto é uma versão nova.

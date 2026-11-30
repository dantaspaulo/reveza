# Provedor AGY (Antigravity CLI) — v1

O Reveza nasceu para o Claude Code. Esta é a primeira versão do segundo provedor, o **agy**: as mesmas ideias
(trocar de conta antes do limite, guardar o login de cada conta, renovar o que está parado) aplicadas ao arquivo
de token e ao `/usage` dele. Escopo da v1: **Linux, servidor/headless primeiro** — é onde o agy guarda a
credencial num arquivo. Nada do Claude muda: conta sem o campo `provedor` no estado é do Claude, como sempre foi.

## O que a v1 entrega

| Peça | Arquivo | O que faz |
|---|---|---|
| Campo `provedor` | `agente/src/estado.ts` (`ContaLocal.provedor`, `provedorDe`) | `"claude"` ou `"agy"` por conta; leitura retrocompatível, sem migração de estado nem de cofre |
| Login por provedor | `agente/src/credenciais/blob.ts` (`soLoginDe`, `comLoginDe`, `oauthDe`, `expiraEmDe`, `hashTokenDe`, `temRenovacaoDe`) | No Claude, o login é `claudeAiOauth` + `organizationUuid`; no agy, `token` + `auth_method`. O resto do arquivo é da máquina e fica na troca, como o `mcpOAuth` |
| Credencial do agy | `agente/src/credenciais/agy.ts` (`CredenciaisAgyArquivo`) | Lê/grava o `antigravity-oauth-token`: ativo em `~/.gemini/antigravity-cli/`, o de cada conta em `~/.reveza/contas-agy/<id>/` (pasta separada das do Claude), modo 600, gravação atômica |
| CLI do agy | `agente/src/agycli.ts` (`AgyCli`) | Acha o `agy` (PATH, senão `~/.local/bin/agy`), versão, e renovar = rodar o `/usage` (depois um `-p` curto) na pasta da conta com `GEMINI_FORCE_FILE_STORAGE=true`; quem confere é o Trocador, pela validade do token |
| Uso do agy | `agente/src/api-agy.ts` (`ApiAgy`, `janelasDoUsoAgy`) | `agy -p "/usage" --output-format json` (agy 1.1.11+); buckets `gemini-5h` e `gemini-weekly` viram as janelas de 5 horas e da semana, com % usado = (1 − `remaining_fraction`) × 100. Parser tolerante com a forma e exigente com o conteúdo: formato inesperado é erro claro, nunca número inventado |
| Troca | `agente/src/troca.ts` (`Trocador` com `provedor: "agy"`) | O mesmo motor do Claude: guarda o token mais novo da conta que sai antes de trocar, renova o destino perto de vencer, confere a troca depois. Sem `.claude.json` (o agy não tem `oauthAccount`) e com identidade por e-mail |
| Montagem | `agente/src/montagem-agy.ts` (`pecasAgy`, `novoTrocadorAgy`), exposta em `agente/src/cli.ts` (`pecasDoAgy`) | As peças do agy prontas e um Trocador dele montável, testados em `agente/test/agy.test.ts` |

## Diferenças do agy que a v1 respeita

- **Sessão aberta não troca de conta.** No Claude, a sessão relê o login e segue na conta nova; no agy, a sessão
  segue na conta em que abriu e só sessões novas pegam a troca. Por isso `AgyCli.retomar` e `sessaoViva` não têm
  equivalente: retomada de sessão do agy pelo Reveza fica fora da v1.
- **Login e atualização pelo Reveza não existem na v1.** `AgyCli.login` lança erro claro ("entre rodando `agy`
  uma vez no terminal") e `atualizar` devolve erro claro. Nada de stub silencioso.
- **A leitura de uso é a da credencial ativa.** O `/usage` do agy responde pela conta que ele tem ativa neste
  computador; não há como passar outro token para ele. Ler o uso de uma conta estacionada do agy pede a variável
  de ambiente que aponta a pasta de configuração dele — a confirmar na máquina real (a v1 não inventa uma).
  A renovação de conta estacionada roda o comando na pasta/ambiente da conta e vale quando o token dela é o que
  o agy renova; o Trocador só aceita se a validade do arquivo avançar de verdade.

## O que falta para ligar o ciclo (v2)

1. **O agente roda um Trocador só.** `agente/src/agente.ts:333` instancia o Trocador do Claude, e
   `agente/src/estado.ts:128` tem uma só conta `ativa`. Ligar o segundo Trocador (o de `novoTrocadorAgy`, com
   estado próprio ou `ativa` por provedor) ao ciclo de busca/decisão é o passo que falta — as peças estão
   prontas e testadas, a fiação do ciclo é que não entrou na v1 para não nascer quebrada.
2. **Cofre e posse sem provedor.** `agente/src/cofre/cifra.ts:47` cifra só o login do Claude (`soLogin`): ligar
   uma conta do agy à nuvem hoje apagaria o `token` dela do cofre. Antes de qualquer conta agy ir para a nuvem,
   cifra e posse precisam carimbar o provedor da conta e usar `soLoginDe`/`comLoginDe` com ele — dá para fazer
   sem mudar o esquema SQL (o provedor viaja dentro do JSON cifrado e nos dados que o agente já manda), mas é
   mudança de contrato com o painel e ficou fora da v1 de propósito.
3. **Desktop (chaveiro).** Fora do Linux/headless, o agy pode guardar o token no chaveiro do sistema operacional
   em vez do arquivo. A v1 força arquivo (`GEMINI_FORCE_FILE_STORAGE=true`) e não lê chaveiro do agy.
4. **Cadastro de conta do agy pelo painel/CLI.** A v1 adota a conta ativa pelo e-mail do `/usage` e registra
   contas pela API do Trocador; a tela de "conectar conta" do agy é trabalho da v2, junto com o ciclo.

## Como provar no servidor (com contas de verdade)

Num servidor Linux com o agy 1.1.11+ instalado e pelo menos duas contas Google já usadas nele:

1. `export GEMINI_FORCE_FILE_STORAGE=true` e rode `agy` uma vez em cada conta, conferindo que o arquivo
   `~/.gemini/antigravity-cli/antigravity-oauth-token` existe (modo 600) e muda ao trocar de conta à mão.
2. `agy -p "/usage" --output-format json` na conta ativa: guarde a saída — é ela que o parser de
   `api-agy.ts` lê; se o formato for outro, o erro dele diz qual bucket faltou (ajuste é só no parser).
3. Com o agente compilado (`npm run build` em `agente/`), a prova das peças é a suíte: `npm test` — os testes
   `test/agy.test.ts` trocam tokens falsos de ponta a ponta pelo Trocador do agy.
4. A troca real de ponta a ponta (ciclo automático) só depois do item 1 da v2 acima; até lá, não ligue contas
   do agy à nuvem nem à posse (item 2).

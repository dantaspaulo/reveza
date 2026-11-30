---
name: reveza-instalar
description: Instala, atualiza ou confere o Reveza AI (troca de contas do Claude Code) conversando. Use quando pedirem para instalar, atualizar ou conferir o Reveza, ou ligar este computador a ele (também em inglês, "install Reveza").
---

# Instalar o Reveza conversando

O Reveza AI troca a conta do Claude Code quando ela chega perto do limite e retoma a sessão que parou. Esta habilidade
leva a pessoa do zero até o Reveza rodando, numa conversa, usando o instalador oficial
(`npx github:dantaspaulo/reveza`). Responda no idioma da pessoa.

## Regras que não mudam

- **Segredo nunca passa pelo chat.** Token do Supabase, token da Vercel, código de acesso (`rvzc_...`), senha do
  painel ou do computador: nunca peça para colar aqui, nunca escreva num arquivo, nunca mostre na saída. O passo que
  precisa de segredo a pessoa roda no terminal dela (o instalador pergunta lá, escondendo o que ela digita); você
  confere depois.
- **Nada some.** Nunca rode `--desinstalar`, nunca apague `~/.reveza` e nunca mexa em `~/.claude/settings.json` à mão,
  a não ser que a pessoa peça com essas palavras.
- **Instalação que já existe não se refaz:** com `~/.reveza/instalacao.json` presente, o caminho é `--atualizar`.
- Mostre o comando antes de rodar e diga em uma linha o que ele faz. Resumo no fim, em linguagem simples.

## 1. Conferir o computador (só lê)

Rode e leia:

```bash
uname -s; node -v; command -v claude; command -v git; test -f ~/.reveza/instalacao.json && echo JA_INSTALADO
```

- Node 20.19 ou mais novo é obrigatório (sem ele: indique https://nodejs.org e pare aqui).
- `claude` precisa estar no PATH (o Reveza serve ao Claude Code).
- `npx github:` precisa do `git`. No Windows sem git, use o pacote da versão:
  `npx https://github.com/dantaspaulo/reveza/archive/refs/tags/<versão>.tar.gz` (a versão mais nova está em
  https://github.com/dantaspaulo/reveza/releases).
- `JA_INSTALADO`: pule para a seção 4 (atualizar ou conferir).

## 2. Perguntar o jeito de instalar

Pergunte (com as opções, numa pergunta só):

1. **Só neste computador** (recomendado para começar): agente, contas e troca automática aqui, sem painel online.
   Não precisa de conta em nenhum serviço.
2. **Com painel online** (vários computadores, alertas, relatórios): cria um projeto no Supabase e publica o painel
   na Vercel, nas contas da pessoa (as duas têm plano grátis). Precisa dos tokens dos dois.
3. **Ligar este computador a um Reveza que já existe**: precisa do código de acesso que o painel mostra em
   Computadores, Ligar computador novo.

## 3. Instalar

### Jeito 1: só neste computador (você roda)

```bash
npx -y github:dantaspaulo/reveza --sem-nuvem --sim
```

Sem terminal interativo o instalador já vai sem perguntas; o `--sim` deixa isso explícito. Sem pergunta, ele fala
português: com a pessoa em inglês, acrescente `--idioma en`. Ele instala o agente como
serviço, o mod nas sessões e adota a conta em uso no Claude Code. Leia a saída inteira: "✓" é passo feito, "·" é
aviso ou passo pulado, e o instalador que para com erro sai com código diferente de 0; conte à pessoa e não diga que
terminou. O comando `reveza` fica em `~/.reveza/bin/reveza` (o `--sim` não mexe no PATH;
para pôr, rode o instalador de novo no terminal da pessoa, sem `--sim`, e responda sim).

### Jeitos 2 e 3: a pessoa roda no terminal dela

Os dois pedem segredo. Explique e entregue o comando para ela colar no terminal dela (fora desta conversa):

- Jeito 2: `npx github:dantaspaulo/reveza` e escolher "com painel online". Antes, ela cria os tokens em
  https://supabase.com/dashboard/account/tokens e https://vercel.com/account/tokens; o instalador pede os dois.
- Jeito 3: o comando que o painel mostra (`npx github:dantaspaulo/reveza --ligar`) e colar o código quando ele pedir.
  Depois, num computador que já usa o Reveza, ela digita o código curto que aparece neste (`reveza ligar`), para a
  chave do cofre chegar cifrada só para este computador.

Peça para ela avisar quando terminar e siga para a conferência.

## 4. Conferir (você roda, só lê)

```bash
~/.reveza/bin/reveza status
~/.reveza/bin/reveza doctor --so-ver
```

Conte o que importa: o agente rodando, a conta em uso, quantas contas estão conectadas e qualquer item do doctor que
não esteja ok, com o "o que fazer" que ele mostra. Rode o doctor sempre com `--so-ver`: sem ele, o doctor conserta
o que achar, e o conserto mexe em serviço e conta; só sem `--so-ver` se a pessoa pedir para consertar.

Já instalado e a pessoa quer a versão nova: `npx -y github:dantaspaulo/reveza --atualizar` (se a instalação tem
painel online, o instalador pode pedir os tokens: aí a pessoa roda no terminal dela).

## 5. Mais contas e próximos passos

- Cada conta a mais entra pelo login oficial, no navegador: a pessoa roda no terminal dela
  `~/.reveza/bin/reveza contas conectar <e-mail>` e entra com aquela conta. Com painel online, também dá pelo painel.
- No macOS, ofereça o ícone na barra com a ilha flutuante (a conta em uso e a de cada agente do OpenBot):
  `~/.reveza/bin/reveza barra ligar`. Pergunte antes: ele compila um app pequeno e o põe para abrir no login. A
  primeira compilação pode passar de 2 min: rode com prazo de 10 min (timeout 600000) e espere a resposta dele.
- Nas sessões do Claude Code, a conta em uso e a janela de 5 h aparecem na linha de status, e `/reveza` mostra o
  resumo.

## Resumo para a pessoa (no fim)

De 3 a 5 linhas: o que foi instalado, onde ver as contas (status, painel ou barra), o que ela ainda precisa fazer (por
exemplo, conectar a segunda conta) e o que você não conseguiu conferir.

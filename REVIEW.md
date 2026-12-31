# REVIEW.md: o que olhar neste repositório

## O que é este código
O Reveza: o agente de cada computador (Node), a nuvem (Postgres no Supabase, com funções e RLS), o painel (React) e o
instalador. Repositório público.

## Como é a falha aqui
O erro típico passa nos testes e só aparece com várias contas e vários computadores ao mesmo tempo: uma troca que não
firma, um login renovado num computador que derruba o mesmo login em outro, um número velho tratado como novo. E, por
ser público, um dado de quem usa (e-mail, nome de empresa ou de cliente, caminho pessoal) que escapa para o código, um
teste, o CHANGELOG ou a release.

## Sempre olhar
Cada linha é uma regra que já quebrou, ou quase. O porquê e os detalhes moram na seção citada de `docs/ARQUITETURA.md`:
leia a seção da parte que o diff toca antes de procurar achado.

**Login, cofre e posse** (3, 4, 5 e 5b; `troca.ts`, `posse.ts`, `cofre/`, `painel/src/auth`)
- O mesmo login nunca fica ativo em dois lugares: dois computadores, duas trilhas, trilha e principal. O token de
  renovação gira a cada uso, e a cópia de antes morre.
- Todo caminho que renova ou grava login passa por três guardas, e toda subida ao cofre por `devolver`: a prova de que o
  login é daquela conta (`principalEhDe`; na trilha, `loginDeOutraConta`), nunca por cima de um que vence depois
  (`cofreMaisNovo`), e a marca em `renovadas`, que sai antes da leitura e volta se a subida falhar.
- A posse só está na mão com a confirmação da nuvem: `temPosse`, não o mapa `posses`. O soltar sem resposta fica
  pendente e se repete; a conta em uso não se perde enquanto a que a nuvem mandou não entra (`segurar`) (0.31.0).
- Conta só pede login com prova de que ele morreu (`LOGIN_MORTO`) ou depois de 3 horas de tropeço; a saída do assistente
  nunca vai ao registro, só o tipo dela (`recusa.ts`).
- O código do login colado no painel vai cifrado para o computador do login quando ele manda a `chave_codigo`, e nunca aberto por falha da
  cifra. Linha da saída do login só se guarda depois do `CodigoDoLogin.limpar`: a mensagem dela pode ir à nuvem (0.34.5).
- Login próprio (`devolverProprio`, `finalizarProprio`, `aplicarProprio`): nunca vai ao cofre comum nem a outro
  computador, e quem o tem nunca pega a posse do comum. Só a escolha à mão põe a conta em dois computadores.
- Nada segura o momento calmo para sempre (`motivoSemCalma`): a cópia sem login renovável sai da lista de saída, a saída
  presa deixa de segurar no prazo, e a leitura do chaveiro que falha não mexe em nada.
- O treino de troca (`treino.ts`) nunca toca o login em uso nem o de outra conta, não pede posse e não renova. O retrato
  da barra (`barra.json`) leva só nome, situação e %.

**Escolha e troca de conta** (6 e 6f; `decisao.ts`, `rvz_escolher`, `rvz_candidatas`, `decidir`)
- A regra que filtra a escolha vale também na saída da conta em uso e em todos os caminhos que põem ou mantêm conta: cada
  provedor, trilha, sombra, Trocar agora, API, preferida, socorro, remover, saída agendada e conta parada. Filtro novo da
  `rvz_candidatas` vai à `rvz_serve_principal`; recusa nova do `painel_trocar_agora` vai ao `api_trocar` e ao
  `bloqueioDaConta`; o simulador (`painel/src/lib/regra.ts`) segue a ordem da `rvz_escolher`.
- Agente e nuvem fazem a mesma conta (`venceLogo` e `rvz_vence_logo`; `FOLGA_DO_SOCORRO` e o `least(p_ate, 95)`): número
  ou critério novo muda nos dois lados juntos. Ele olha o gatilho e o `teto_semana`, nunca troca para conta acima do
  gatilho e, nas funções que servem ao socorro, só vale até o aviso.
- Troca entre dois computadores nunca é direta: sempre pela conta do meio. Quem pede conta nunca é doador, e o doador
  está parado de verdade (`rvz_pode_doar`).
- O que roda na decisão de cada minuto e na busca do agente nunca espera trava: pede na ordem de sempre (computadores,
  atribuição, 778801), desiste soltando o que pegou (`skip locked`, RVZ71) e tenta na volta seguinte.
- O `teto_manual` é só da escolha pelo painel e some quando a conta da linha muda (`is distinct from`: o `rvz_atribuir`
  regrava a mesma). A troca pedida passa pela `rvz_conferir_troca` de novo na hora de trocar.
- A conta esgotada não recebe sessão nova, mas quem já a segura segue segurando.
- Motivo novo de troca entra no `traduzirMotivo`, no `motivoEmIngles` e no `trocaPodeEsperar`. Aviso de regra vai com
  `regra` e sem `pct`, e chega aos canais pelo `assina`, sem valor novo na restrição dos eventos.

**Dois assistentes** (6j e 6k): todo caminho do Claude que anda por `estado.contas`, `contas` ou `atribuicao` filtra o
provedor ou diz por que vale para os dois (`provedor-lacos.test.ts` e `provedor-funcoes.test.mjs` recusam o contrário).
O uso dos outros assistentes conta cada resposta uma vez e nunca entra na `uso_tokens` nem no que soma a cota das contas.

**Nuvem** (7, 7c, 7e e 9b; `nuvem/migracoes`)
- Migração só acrescenta: nada de drop, truncate ou update que zere dado. A já lançada não muda (`migracoes-lancadas`):
  mudança e chave nova vão numa migração nova. Trocar índice vale quando o novo aceita tudo o que o velho aceitava.
- Migração com tabela só leva "-- reaplicável" quando tudo nela é "if not exists" e rodar de novo não muda linha.
  Nome de função que já existe não se reusa com outro tipo de retorno: o `create or replace` falha e trava a atualização.
- Tabela nova com RLS e na lista do teste de segurança; toda função de escrita confere o papel, valida a entrada e grava
  a auditoria; `security definer` com `search_path` fixo; permissão nova no `0099_permissoes.sql`; as `rvz_` não recebem
  execute de ninguém. Número da configuração se lê com `trunc(...::numeric)::int`.
- O computador que atualiza antes da nuvem, e o que atualiza depois, seguem funcionando: parâmetro novo não pode deixar
  de registrar conta, e o agente antigo nunca recebe a unidade que mandaria para a conta errada.
- O banco do plano grátis é pequeno: laço novo diz a frequência e o que faz quando dá errado; todo caminho que sai cedo de
  uma leitura marca a hora dela (`ultimaLeitura`); a tabela que cresce sem fim tem limpeza agendada (`.supabase.sql`).

**Trilhas, projetos e cadastro** (6b a 6i; `trilhas.ts`, `instalador/lib/programa.mjs`, `painel/src/secoes/empresas.tsx`)
- Tudo desligado sem empresa com `separar`. A unidade estrita nunca abre nem continua em conta fora das dela, e a trava
  da conta em uso aguenta computador que dorme, agente que religa, número de processo reaproveitado e nuvem lenta.
- Renovação e retomada tiram `CLAUDE_SECURESTORAGE_CONFIG_DIR` e `REVEZA_TRILHA` herdados; o `oauthAccount` fica o da
  principal. A trilha viva nunca solta antes das sessões fecharem, e a dividida só troca para conta que sirva a todas.
- Na espera do lançador, só a trilha conferida ou a certeza do agente (saídas 0 e 5) tiram da fila; erro, agente fora e
  "não sei" seguem esperando. Comando novo do assistente entra numa das listas do `programa.mjs`.
- Onde o projeto roda é a `rvz_roda_em` que diz, também para o agente antigo e para a checagem antes de ligar.
- Toda gravação do cadastro pela tela leva a revisão da leitura (`rvz_cadastro_seguro`) e passa por `gravarCadastro` ou
  `apagarNoCadastro`. Resposta incerta nunca repete a gravação nem solta a trava, que é da aba e não da tela; recusa
  comprovada é só SQLSTATE ou código do PostgREST, menos o PGRST001.
- Agente, nuvem e painel classificam pasta igual (`casos-pasta-openbot.json`). Leitura que falha nunca tira pasta.
- `agente_prioridades` manda as regras de todos os projetos do computador, não só dos que saem do normal.

**Painel que só informa** (9): relatório do mês, conselheiro de contas, gasto à toa, uso estranho e resumo da semana
nunca mudam o que o Reveza decide nem afirmam como fato o que o dado não prova. O relatório vai ao cliente: nenhum nome de
outro projeto, planilha por `csv.ts`, selo só com o cadastro parado no período. Ele copia regras da nuvem
(`rvz_unidade_ligada`, `rvz_modo_real`, `rvz_so_de_separadas`, `rvz_serve_trilha`): mudou lá, muda aqui, com teste. A 0053
e o painel se conferem juntos em `conselho-contrato.test.mjs`.

**O que age no computador da pessoa** (7b, 7d, 7f e 10)
- Entrada de fora (disco, assistente, nuvem, OpenBot) tem tamanho, tipo e caracteres de controle conferidos. O
  `GET /api/ativa` responde a cada sessão a cada poucos segundos: nada no caminho dele lança sem proteção nem vira 400.
- Opção nova tem caminho para ligar com e sem nuvem, e o `aplicarConfig` copia a chave (sem a linha na nuvem, o valor de
  fábrica). Evento e registro não levam token nem login.
- Reabrir o OpenBot (`reabrir-openbot.ts`) é a ação mais perigosa: só fecha com prova positiva de que nada começou, lida
  duas vezes; leitura que falha vale "não fecha"; nunca força; uma vez por partida do Mac.
- Atualização por etapas: o primeiro computador segura os outros só pelo tempo dando notícia, e a falha dele para a vez.
  O `conferirSubiu` só volta à versão anterior pelo agente sem nuvem quando o de antes falava com ela.
- `mod/skills/reveza-instalar/SKILL.md` é texto para modelo: segredo nunca pelo chat, nunca `--desinstalar`, doctor só
  com `--so-ver`. O `.github/workflows` e o `instalador/` rodam na máquina dos outros.

## Sempre precisa de gente (risco alto)
- login e permissão, migração da nuvem, CI, instalador e o lançador das trilhas.

## Ignorar
- `node_modules`, arquivo gerado, dependência de terceiro e dado de teste.

## Regras deste repositório
- Nenhum e-mail, nome de empresa ou caminho pessoal real em código, teste, CHANGELOG ou aviso: nos testes, domínios
  `.exemplo`; as escolhas de quem usa moram na nuvem dele e são feitas no painel.
- Texto de tela nos dois idiomas (português e inglês), com as mesmas variáveis, sem nome de marca do assistente.
- Toda correção ou melhoria sai com versão nova, release e CHANGELOG (`scripts/versao.mjs`).

## Como responder
- No máximo 3 achados DETALHE por revisão. Acima disso, escolha os 3 que mais importam.
- Todo achado leva arquivo e linha, mais o caminho de como falha. Sem isso, não escreva.
- Estilo, formatação, limpeza e nome por gosto não viram achado.
- O resumo começa com a contagem: "3 achados: 1 importante, 2 detalhes".
- Nada a corrigir também se diz: "Nenhum achado. Rodei <as verificações>".

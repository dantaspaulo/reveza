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
- **login e cofre**: `agente/src` (troca, cofre, posse) e `painel/src/auth`. O mesmo login nunca fica ativo em dois
  lugares; o token de renovação gira a cada uso.
- **login próprio** (0.28.0): a 0067, a 0068, `posse.ts` (`devolverProprio`), `logins.ts` (`finalizarProprio`) e
  `aplicarProprio` no `agente.ts`. O login próprio nunca vai ao cofre comum nem a outro computador; quem o tem nunca
  pega a posse do comum; só a escolha à mão põe a conta em dois computadores, e todo caminho automático segue
  recusando conta em uso em outro; o índice da atribuição continua segurando um só pelo login comum.
- **nuvem**: `nuvem/migracoes`. Migração só acrescenta (nada de drop, truncate ou update que zere dado); toda tabela
  nova com RLS e na lista do teste de segurança; toda função de escrita confere o papel, valida a entrada e grava a
  auditoria; permissões novas no `0099_permissoes.sql`. Trocar um índice (criar o novo, que aceita tudo o que o velho
  aceitava, e só depois tirar o velho) não apaga dado e vale; nome de função que já existe em outra migração não se
  reusa com outro tipo de retorno (o `create or replace` falha e trava a atualização da nuvem).
- **entrada de fora**: o que o agente lê do disco, do assistente e da nuvem (tamanho, tipo, caracteres de controle).
- **CI e instalador**: `.github/workflows` e `instalador/`.
- **trilhas** (0.18.0): `agente/src/trilhas.ts`, o lançador em `instalador/lib/programa.mjs` e a 0039. A mesma conta
  nunca em duas trilhas nem na trilha e na principal; o login renovado da trilha volta ao cofre; renovação e retomada
  tiram `CLAUDE_SECURESTORAGE_CONFIG_DIR` e `REVEZA_TRILHA` herdados; o `oauthAccount` fica o da principal; tudo
  desligado sem empresa com `separar`.
- **projetos e modos** (0.19.0): a 0040 e a 0041, `agente_empresas` e o portão de versão. Com tudo desligado nada
  muda; o agente antes da 0.19.0 nunca recebe a unidade que ele mandaria para a conta errada; a sombra não troca
  posse, atribuição nem login; o painel manda `modo` e a nuvem mantém `separar` igual a "ligado".
- **cadastro** (0.20.0): a 0043 e a 0044, `painel_unidade`, o bloqueio do lançador e a trava da conta em uso. A unidade
  estrita nunca abre nem continua em conta fora das dela; a trava só vale para unidade ligada, estrita e com a conta
  em uso, e vence sozinha quando o processo some; todo caminho que atribui conta à principal respeita a trava (`decidir`,
  troca à mão, API, preferida, remover e saída agendada); quem não salvou pelo cadastro novo segue como na 0.19. A
  trava precisa sobreviver a computador que dorme, agente que religa, processo com número reaproveitado e nuvem lenta;
  `painel_unidades` grava tudo ou nada. Trilha dividida só troca para conta que sirva a todas as unidades anotadas nela.
- **releitura após salvar** (0.21.1): leitura iniciada antes da gravação não libera o editor; falha ou resposta incerta
  nunca repete a gravação. Resposta incerta não devolve a edição naquela aba, nem com a leitura de volta: a tela diz
  isso e oferece só Recarregar a página. Recusa comprovada é só SQLSTATE ou código do PostgREST, menos o PGRST001
  (conexão caída no meio do pedido); 502 ou 504 sem código é incerto. A trava é da aba (`painel/src/dados/gravacao.ts`),
  não da tela: sair e voltar não solta, e todo caminho que grava o cadastro (Projetos e o Alocar de Contas) passa por
  `gravarCadastro`, e o apagar de projeto por `apagarNoCadastro`. Confira também os IDs novos e o texto da tela.
- **revisão do cadastro** (0.21.2, 0048): toda gravação do cadastro pela tela (salvar, Alocar, apagar projeto) leva a
  revisão da leitura de onde saiu e passa pela `rvz_cadastro_seguro` (tranca as quatro tabelas, compara, depois grava).
  Caminho novo que grave `empresas`, `conta_empresas`, `pastas_empresa` ou `empresa_computadores` pela tela precisa do
  mesmo caminho e de um teste com leitura velha (`nuvem/testes/cadastro-seguro.test.mjs`). As `rvz_` não recebem execute
  de ninguém; as `painel_` novas entram na 0099 e não perdem o authenticated quando a 0048 roda de novo.
- **projeto por computador** (0.20.1): a 0045 e a 0046. Toda função que entrega regra, classifica pasta, abre trilha ou
  decide a principal olha `rvz_roda_em`, para valer também no agente antigo; o projeto antigo segue em todos; a
  trilha aberta segue até as sessões fecharem; nada de troca cruzada direta entre dois computadores (a posse trava); o
  painel só manda `computadores` quando mudou.
- **Alocar na tela Contas** (0.20.2): `planoDeAlocar` em `painel/src/lib/cadastro.ts`. Só projeto (o subprojeto herda
  as contas do projeto e fica na tela Projetos); relê o cadastro antes de gravar e manda só `contas`; a mesma recusa da
  tela Projetos; o aviso de quem sai da conta conta a herança do subprojeto ligado; conta saindo (`sai_em`) não se aloca.
- **espera do lançador e conta esgotada** (0.21.0): `lancadorClaude` em `instalador/lib/programa.mjs`, `cmdTrilha` em
  `agente/src/cli.ts` e `Trilhas.pedir`. Na pergunta de novo, só a trilha conferida (saída 0) ou a certeza do agente
  (saída 5) tiram da espera; erro, agente fora e "não sei" seguem esperando. Comando novo do assistente entra em uma das
  três listas (`COMANDOS_SEM_CONVERSA`, `COMANDOS_DE_CONTA`, `COMANDOS_COM_CONVERSA`), e o teste de classificação lê o
  `claude --help`. As chamadas a `agente_segurar_principal` vão uma por vez, porque a nuvem guarda a última lista. A
  conta esgotada (`decisao.esgotada`, o mesmo teste do `painel_trocar_agora`) não recebe sessão nova, mas quem já a
  segura segue segurando. O processo só fica na trava da conta em uso quando a resposta daquela pergunta o pôs lá
  (`largarPrincipal`, em `Trilhas.pedir`: a mesma sessão pode perguntar duas vezes), e o comando que não conversa vai
  com `--sem-conversa` (`Trilhas.semConversa`: sem busca, trava nem gravação).
- **conta parada cede** (0.21.1): `rvz_ceder_parada` na 0047, chamada pela `decidir` sem candidata. Sempre pela conta do
  meio (`rvz_conta_do_meio`: sem dono, sem posse de outro, login bom, agenda, teto e modelo do doador, a preferida de
  outro por último), nunca troca direta; doador (`rvz_pode_doar`, a mesma regra na lista e na contagem) ligado há mais
  de 60 min (`computadores.ligado_desde`, pelo gatilho), parado (sem sessão, sem limite e com o uso igual em 60 min), com
  a conta há mais de 30 min e não escolhida à mão; quem pede só trabalhando na conta em uso (a sessão de trilha não
  conta), com ela cheia ou acima do gatilho (a falta de modelo não é limite) e passada a espera entre trocas; a trava da
  atribuição tentada sem esperar e a linha do doador com `skip locked`, sem alerta quando uma das duas deixou alguém de
  fora, e nenhuma trava sem doador (linhas do doador antes da trava das trocas, a ordem da `decidir`); quem pede conta
  nunca é doador, e o evento `limite` com motivo `sem_modelo` não faz pedir; o doador parado não troca pela regra nem
  gera o aviso de 90% até pedir conta. Filtro novo na `rvz_candidatas` precisa ir também à
  `rvz_serve_principal`, e motivo novo de troca entra no `traduzirMotivo` e no `motivoEmIngles`.
- **pastas da barra do OpenBot** (0.22.0): a 0049 e a 0050, `agente/src/openbot.ts` (`OpenBotLocal`),
  `criarClassificadorComIncerto` em `agente/src/trilhas.ts`, `painel/src/lib/secoes.ts` e `PastasOpenBot`. Os três
  classificadores (agente, nuvem e painel) dão o mesmo resultado na tabela comum `casos-pasta-openbot.json`, e sem
  regra `secao` dão o de antes. Leitura que falha nunca tira pasta: `secoes` null mantém a cadeia na nuvem; não saber é
  por agente, nunca de todos; a espera tem um relógio só e prazo (`BARRA_ESPERA_S`), também na retomada; a barra boa
  guardada em disco não é apagada por um arquivo ausente. A regra `secao` sempre leva computador e respeita o portão de
  versão nos dois lados.
- **checagem antes de ligar** (0.22.1): `painel/src/lib/checagem.ts`. Todo caminho que liga um projeto, ou que põe um
  computador no "Roda em" de um projeto ligado, passa por ela; onde o projeto roda segue `rvz_roda_em` (escolha só
  com computadores removidos não roda em lugar nenhum), não o `rodaNoComputador` da tela; o aviso de espera vale só
  com todas as contas que rodam esgotadas, porque a nuvem escolhe conta abaixo de 100%.
- **momento calmo e saídas de conta** (0.22.2): `motivoSemCalma` em `agente/src/agente.ts` e a lista de saída em
  `agente/src/posse.ts`. Nenhuma conta segura a calma para sempre: a cópia sem login renovável sai da lista sem ir ao
  cofre, a saída presa deixa de segurar em `SAIDA_SEGURA_CALMA_S`; a posse curta (`com`) e a saída da mesma conta não
  correm juntas; leitura do chaveiro que falha não mexe em nada; a lista no estado (`saidasPendentes`) volta na partida;
  o evento `calma` não leva e-mail nem login.
- **critério novo na ordem das contas** (0.22.3): `rvz_vence_logo` (0051) e `venceLogo` em `agente/src/decisao.ts`
  fazem a mesma regra. Critério que põe uma conta na frente olha o gatilho e o `teto_semana` dela; nas funções de
  candidatas que também servem ao socorro (trilha e sombra, chamadas com teto acima do aviso), a ordem nova só vale até
  o aviso; número da configuração se lê com `trunc(...::numeric)::int`; opção nova tem caminho para ligar com e sem
  nuvem (a linha de comando recusa com nuvem) e o `aplicarConfig` copia as chaves (sem a linha na nuvem, o de fábrica)
  para a linha de comando mostrar o que vale.
- **migração lançada** (0.22.3): nenhuma migração do `nuvem/testes/migracoes-lancadas.json` muda no diff (o teste
  pega); mudança e chave nova vão numa migração nova, no fim.
- **leitura da conta em uso** (0.22.4): `GET /api/ativa` é perguntada por cada sessão a cada 5 a 30 s; nada novo no
  caminho dela pode lançar sem proteção (exceção no tratador derruba o agente). A consulta (`sessao`, `cwd`) nunca
  vira 400 e sem ela a resposta é a de antes, byte a byte; os limites do mod e do agente para a pasta são os mesmos.
- **prioridade por projeto** (0.22.4): `agente_prioridades` manda as regras de todos os projetos do computador (não só
  dos que não são normais); gravação de prioridade no painel depois do cadastro, e recusa parcial relê a tela.
- **relatório do mês** (0.23.0): a prova de separação em `painel/src/lib/relatorio.ts` copia funções da nuvem
  (`rvz_unidade_ligada`, `rvz_modo_real`, `rvz_so_de_separadas`, `rvz_serve_trilha`); diff que muda uma delas na nuvem
  muda também a cópia, com teste. O selo só sai com o cadastro parado do dia 1 até agora e a auditoria lida até antes
  do dia 1; nada de filtrar as mudanças por alvo. Nenhum nome de outro projeto no relatório (ele vai ao cliente), e a
  planilha passa por `csv.ts`.
- **conselheiro de contas** (0.23.1): só sugere; nada em `lib/conselho.ts` ou na 0053 pode mudar o que o Reveza decide.
  Leitura que o dado não prova (irregular, conta fora da lista, ciclo do começo da janela) nunca vira demanda nem sobra;
  a reserva é capacidade, nunca "reativar" nem "sobra"; a conta presa a projeto separado e ligado (as mesmas regras do
  relatório, `regrasDeHoje`) nunca sobra. A 0053 é `security definer` com `rvz_eh_membro()` conferido uma vez e
  `search_path` fixo: diff nela confere que computador e quem não é membro seguem com listas vazias e que
  `contas_removidas` sai só com as datas. O teste de contrato (`painel/scripts/conselho-contrato.test.mjs`) roda a 0053
  e o painel juntos: mudança de um lado roda ele.
- **avisos que só apontam** (0.24.0): `painel/src/lib/gasto-a-toa.ts`, o uso estranho e o resumo da semana (0054)
  nunca mudam o que o Reveza decide nem afirmam desperdício como fato; o resumo da semana que falha não desfaz o do dia.
- **atualização por etapas** (0.24.0): a 0055 e `agente_vez_de_atualizar`. O primeiro computador na versão nova segura
  os outros só pelo tempo dando notícia; falha dele para a vez (`parou_vez`) uma vez só, e o Retomar recomeça a
  observação. O `conferirSubiu` do instalador só volta à anterior pelo agente novo sem nuvem quando o de antes falava.
- **treino de troca** (0.24.0): `agente/src/treino.ts` nunca toca o login em uso nem o de outra conta, nunca pede posse
  e nunca renova token; o login de mentira tem nome próprio e nunca aparece no que o treino diz.
- **barra do Mac** (0.24.0): `agente/src/barra.ts` só lê; o retrato (`barra.json`, 0600) leva só nome, situação e % e
  nunca token, chave ou login; o `reveza barra ligar` compila numa pasta temporária e só troca o app de antes com a
  compilação boa. O app (`agente/barra/RevezaBarra.swift`) não fala com a rede.
- **instalar conversando** (0.24.0): `mod/skills/reveza-instalar/SKILL.md` é texto para modelo: segredo nunca pelo
  chat, nunca `--desinstalar`, doctor só com `--so-ver`; `instalador/testes/habilidade.test.mjs` confere comandos e
  opções. O `instalarMod` com o marketplace do GitHub já adicionado usa o que existe, sem tirar nada.
- **dois assistentes numa lista só** (0.25.0, agy): todo caminho do Claude que anda por `estado.contas` ou lê
  `public.contas`/`public.atribuicao` filtra o provedor (`provedorDe`, `vistaDoProvedor`, `c.provedor = 'claude'`) ou
  diz por que vale para os dois; as guardas `agente/test/provedor-lacos.test.ts` e
  `nuvem/testes/provedor-funcoes.test.mjs` recusam o laço ou a função nova sem isso. Chamada nova à nuvem com parâmetro
  novo: o computador que atualiza antes da nuvem não pode deixar de registrar as contas do Claude.
- **regra da conta em uso** (0.26.0, 0062): uma regra que filtra a escolha (teto da semana, agenda, ou outra que vier)
  vale também na saída da conta em uso, em todos os caminhos que põem ou mantêm conta: o passe de cada provedor, a
  trilha, a sombra, o Trocar agora e a API. A troca à mão e a API têm as mesmas recusas (`api_trocar` copia o corpo de
  `painel_trocar_agora`); recusa nova num, vai no outro, e no `bloqueioDaConta` do painel. O ramo novo da decisão nunca
  vem antes do gatilho e nunca troca para conta acima do gatilho; o aviso dele vai com `regra` e sem `pct`, e o filtro
  do aviso de uso alto o ignora. Motivo novo de troca por regra entra no `trocaPodeEsperar` do agente (espera memória);
  o simulador do painel (`lib/regra.ts`) segue a ordem de `rvz_escolher`.
- **peso no banco** (0.26.1): o banco do plano grátis do Supabase tem pouca memória e um orçamento de disco por dia.
  Laço novo que chama a nuvem (agente, painel, agenda) diz a frequência e o que acontece quando dá errado: todo caminho
  que sai cedo de uma leitura (sem login, login morto, recusa) marca a hora dela (`ultimaLeitura`), senão o ciclo de
  15 s repete a chamada. O painel não relê com a aba escondida (`dados/contexto.tsx`). Tabela que cresce sem fim (o
  registro do pg_cron, histórico) tem limpeza agendada, numa migração `.supabase.sql` reaplicável.
- **escolha à mão e socorro** (0.27.0, 0064 a 0066): a exceção ao teto da semana é só da escolha pelo painel
  (`painel_trocar_agora`), mora na linha da atribuição (`teto_manual`) e some quando a conta da linha muda (gatilho com
  `is distinct from`: o upsert do `rvz_atribuir` regrava a mesma conta). A API, o rodízio e a escolha automática seguem
  o teto; agenda, janela esgotada, pausa, login, projeto e aal2 seguem recusando. Destino de troca de socorro precisa
  de 5 pontos de folga (`FOLGA_DO_SOCORRO` no agente, `least(p_ate, 95)` nas três escolhas da nuvem): número novo de
  folga muda nos dois lados juntos. Migração com tabela só leva "-- reaplicável: sim" no cabeçalho quando tudo nela é
  "if not exists" e rodar de novo não muda linha nenhuma (a 0067 e a 0071); a de funções, leva.
- **troca pedida e trilha que não serve mais** (0.28.1, 0070 a 0072): a recusa que o tempo resolve sozinho vira pedido
  (`trocas_pedidas`, 30 minutos); a que depende da pessoa segue recusada na hora. `rvz_conferir_troca` é a regra única
  da troca pelo painel: o pedido guardado passa por ela de novo na hora de trocar. O cumprimento roda dentro da decisão
  de cada minuto e da busca do agente, então nunca espera trava: pede na ordem do resto (computadores, atribuição, 778801),
  desiste com o erro RVZ71, que solta o que pegou, e tenta na volta seguinte. Trilha viva (processo aberto ou na fila)
  nunca solta antes; o aviso de conversas fora da trilha só vale para projeto que usa só as contas dele. Motivo novo de
  aviso chega aos canais pelo `assina` (`funcoes/alertas`), sem valor novo na restrição dos eventos: a reaplicação de uma
  lista antiga recusaria as linhas.
- **reabertura do OpenBot** (0.29.0, `agente/src/reabrir-openbot.ts`, só macOS, opção desligada de fábrica): fechar
  o programa de quem usa é a ação mais perigosa do agente. Só fecha com prova positiva de que nada começou (idade do
  processo, tempo de Mac ligado, filhos fora do app, último evento do banco dele, tudo duas vezes); leitura que falha vale
  "não fecha"; nunca força; uma vez por boot pela marca `cedo-<boot>` criada com `O_EXCL`. Do ambiente do processo só sai
  sim ou não. A chave só aponta para um lançador da própria pessoa, sem gravação de grupo e outros.
- **uso dos outros assistentes** (0.30.0): `agente/src/registro/outros.ts`, a 0073, a 0074 e `painel_uso`. Cada
  resposta conta uma vez só (o maior total do Codex e o maior passo do Antigravity seguram a repetição, também com o
  arquivo movido ou reescrito); o uso deles nunca entra na `uso_tokens` nem no que soma a cota das contas do Claude
  (alertas, resumo, saída, uso estranho, relatório por empresa); a leitura do disco aguenta linha quebrada, arquivo
  sumido e caminho do Windows; o painel com a nuvem de antes volta à leitura em páginas.
- **login que sobe ao cofre** (0.30.1, `agente/src/posse.ts`): todo caminho que renova marca a conta em `renovadas`
  (`aoRenovar`), e toda subida passa por `devolver`. Três regras seguram o que sobe: a prova de que o login é daquela
  conta (`principalEhDe`; na trilha, `loginDeOutraConta`), nunca por cima de um login que vence depois (`cofreMaisNovo`)
  e a marca que sai antes da leitura e volta se a subida falhar. Caminho novo que renova ou grava login passa pelas três.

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

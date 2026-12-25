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
  computador; não há como passar outro token para ele. Por isso a conta ESTACIONADA não lê pelo `/usage`:
  a leitura dela é local, das janelas guardadas com os resets vencidos zerados pelo relógio — a correção
  está descrita na seção da v2, item 2 (provada a limitação no servidor, a primeira versão lia a estacionada
  pela API e gravava nela os números da ativa).
  A renovação de conta estacionada roda o comando na pasta/ambiente da conta e vale quando o token dela é o que
  o agy renova; o Trocador só aceita se a validade do arquivo avançar de verdade.

## v2 — o ciclo ligado, o cofre com provedor e o cadastro pela pasta de tokens

A v2 liga o que a v1 deixou pronto. O desenho, em uma frase: **o agy roda como um segundo provedor completo
neste computador, com decisão LOCAL** — a decisão da nuvem (`decidir()` no banco, atribuição e posse) é por
computador e só conhece contas do Claude, e esta versão não muda o esquema dela; o ciclo do agy é o mesmo de
uma instalação sem nuvem, com os mesmos limiares da configuração.

| Peça | Arquivo | O que faz |
|---|---|---|
| Ativa por provedor | `agente/src/estado.ts` (`ativaAgy`, `proximaAgy`, `versaoAgy`, `trocadaEmAgy`, `proximoRodizioAgyEm`, `linhaAgy`) e os acessores do Trocador (`ativaAtual`, `versaoAtual`, `trocadaEmAtual`, `proximaAtual` em `troca.ts`) | Os dois Trocadores dividem o mesmo estado sem um pisar no outro: a troca do agy não muda a `versao` que o mod do Claude compara, nem a espera entre trocas dele. Estado antigo não tem os campos novos: valem null/0 e nada migra |
| Vista do provedor | `agente/src/decisao.ts` (`vistaDoProvedor`, `aplicarVistaDoProvedor`) | A `decidir()` de sempre roda sobre uma cópia rasa só com as contas e a ativa do agy (e os relógios dele), com a configuração compartilhada: aviso, troca, modo e espera são os mesmos para os dois provedores |
| Ciclo do agy | `agente/src/agente.ts` (`trocadorAgy`, `cicloAgy`, `agirAgy`) | A cada ciclo do agente: confere a principal do agy, lê o uso das contas dele que venceram e decide/troca pela vista. Erro no ciclo do agy nunca derruba o do Claude. Sem conta do agy cadastrada, não faz nada (nem roda o programa dele). Sem retomada de sessão: a aberta não troca de conta |
| Cofre com provedor | `agente/src/cofre/cifra.ts` (`cifrarLoginDe`, `decifrarLoginDe`) e `agente/src/posse.ts` | O login do agy é cifrado com `soLoginDe` e o provedor viaja CARIMBADO dentro do JSON cifrado (`provedor: "agy"`) — sem mudar o esquema SQL. O do Claude não ganha carimbo (o cifrado dele é o mesmo de sempre) e login antigo sem carimbo abre como Claude. A posse usa a forma do provedor da conta em tudo (comparar validade, hash, montar/desmontar o login), recusa um cifrado carimbado com outro provedor, e a ativa que ela enxerga é a do provedor do Trocador dela |
| Cadastro pela pasta de tokens | `agente/src/importar-agy.ts` e `reveza agy importar --de <pasta>` | Cada arquivo da pasta é o token salvo de uma conta (no servidor: `/root/.gemini/antigravity-cli/contas/<nome>`) e vira uma conta em `contas-agy/<id>`. O e-mail vem, nesta ordem: do `id_token_email` que o PRÓPRIO arquivo de token declara (o agy o grava no login — provado nos arquivos reais), do `/usage` quando o token é o da conta ativa, ou do nome do arquivo quando ele é um e-mail; sem nenhum, entra sem e-mail e o relatório avisa. O mesmo token nunca duplica, e quem já existe pelo e-mail tem o token atualizado |
| Identidade da conta em uso | `agente/src/troca.ts` (`contaDoToken`) e `agente/src/credenciais/blob.ts` (`hashRenovacaoDe`, `emailDoTokenDe`) | O `/usage` do agy 1.5.x não devolve e-mail (provado no servidor): a conta da principal é reconhecida pelo hash do token — o de acesso, ou o de RENOVAÇÃO quando o de acesso já girou sozinho — e a conta casada que ainda está sem nome ganha o e-mail do `id_token_email` do arquivo DELA (nunca o da principal, onde o campo pode ser de outra conta). Desde a 0.33.6, um login que não casa com nenhuma conta tem regra própria: "De quem é o login do agy", em `docs/ARQUITETURA.md`, seção 6j |
| Leitura das estacionadas | `agente/src/troca.ts` (`lerUsoEstacionadaAgy` e as leituras nas bordas do `trocarDentro`) | A estacionada do agy NÃO chama o `/usage` (ele responderia pela ativa): a leitura dela é local — as janelas guardadas, com a janela de reset vencido zerada pelo relógio e o `lidoEm` renovado. As leituras de verdade dela são nas bordas da troca: a final, ao sair (ainda ativa), e a inicial, ao entrar (logo depois de virar ativa). Sem leitura guardada, segue sem leitura — item 2 abaixo |

### O que a v2 ainda NÃO faz (de propósito)

1. **A nuvem não decide pelo agy.** Atribuição, posse e o `decidir()` do banco seguem só do Claude: conta do
   agy não se registra na nuvem (`PosseCofre.registrarNaNuvem` recusa o agy) e não entra em posse — o cofre e a
   posse já sabem cifrar o login dela com o carimbo, prontos para quando a nuvem tiver a função dela (aí sim é
   mudança de SQL/painel, fora desta versão). Na prática: as contas do agy são deste computador, como numa
   instalação `--sem-nuvem`.
2. **A leitura de uso das estacionadas do agy — RESOLVIDA.** O fato provado no servidor (30/11/2026, agy
   1.5.20) continua: o `/usage` responde SEMPRE pela credencial ativa (a forma real é
   `command.data.groups[].buckets[]`, com `remaining_fraction` e `reset_time`, e nenhum e-mail). A primeira
   versão da v2 lia a estacionada pela API mesmo assim e gravava nela os números da ativa, poluindo a
   escolha da "mais livre". A correção: a estacionada do agy não chama o programa — o `lerUso` dela devolve
   as janelas já guardadas, com os resets vencidos zerados pelo relógio e o `lidoEm` renovado (a cota de uma
   conta parada não muda enquanto ela está parada, só renova no horário; com os resets conferidos, a leitura
   segue valendo para a decisão). As leituras de verdade de cada conta acontecem nas bordas da troca, que é
   quando ela é a ativa: ao sair, a leitura final é gravada enquanto ela ainda está na principal; ao entrar,
   ela é lida logo depois de virar a ativa, para não ficar "sem leitura" nem com o número congelado. Conta
   que nunca teve leitura segue sem leitura e é tratada como a conta sem leitura do Claude: fora das
   candidatas (nunca como se estivesse em 0%), sem travar a troca — se a ativa estourou e só há estacionadas
   sem leitura, a decisão diz "sem livre" e espera o reset, igual ao Claude. Consequência prática: as
   janelas de uma estacionada são as da última vez em que ela foi ativa (ou de uma leitura por giro de
   arquivo de token), o que basta, porque cota de conta parada não anda.
3. **Desktop (chaveiro).** Fora do Linux/headless, o agy pode guardar o token no chaveiro do sistema em vez do
   arquivo. A extensão força arquivo (`GEMINI_FORCE_FILE_STORAGE=true`) e não lê chaveiro do agy.
4. **Cadastro pelo painel.** A tela de "conectar conta" é só do Claude; conta do agy entra pela importação da
   pasta de tokens (CLI) ou sendo adotada quando está ativa.

## v3 — a nuvem decide por provedor, e o agy aparece no painel

A v2 decidia pelo agy dentro do agente porque a nuvem só conhecia o Claude: a atribuição era uma por
computador, e o painel não tinha onde mostrar as contas do agy. A v3 leva o provedor à nuvem:

1. **Banco (migração 0056).** `contas.provedor` ('claude' por padrão, 'agy' o outro) entra na unicidade:
   (e-mail, provedor, organização): o mesmo e-mail existe nos dois provedores sem colidir nem sobrescrever
   o cofre um do outro. `atribuicao` ganha `provedor` e a chave vira (computador_id, provedor): um
   computador tem uma conta de cada provedor ao mesmo tempo. Cofre, posse, janelas e eventos não mudam:
   pendem da conta, e a conta já diz o provedor.
2. **Decisão (migração 0057).** `decidir()` roda um passe por provedor (`rvz_decidir_passe`): candidatas,
   socorro, escolha, conta do meio e cessão filtram pelo provedor, e os limiares são os globais de sempre.
   O que é conceito do Claude continua só dele dentro do passe do agy: a conta preferida do computador (a
   do agy se resolve pela prioridade das contas), a principal segura e as trilhas. `agente_limite` decide
   só pelo provedor da conta que bateu o limite; `painel_trocar_agora` confere ocupação dentro do provedor
   da conta — o "Usar agora" do agy não expulsa a atribuição do Claude, e vice-versa.
3. **O olá e o registro.** `agente_ola` devolve as duas atribuições — `atribuicao` (Claude, como sempre) e
   `atribuicao_agy` — e renova a posse de uso das duas. `agente_registrar_conta` aceita `p_provedor`
   (padrão 'claude') e aceita organização/plano/nível nulos para o agy.
4. **O agente.** A recusa de registrar conta do agy na nuvem acabou: uma segunda `PosseCofre`, ligada ao
   Trocador e ao cofre de arquivos do agy, registra, pega posse, devolve e materializa as contas dele com a
   mesma chave do cofre (o cifrado já carimbava o provedor desde a v2). As contas do agy que já moram no
   computador se registram sozinhas no ciclo, como as do Claude. `relatarUso` relata as janelas das contas
   dos dois provedores que o computador tem em mãos; a leitura local das estacionadas do agy é relatada
   com a posse curta dela, para a decisão da nuvem enxergar as janelas de todas.
5. **Precedência.** A nuvem manda: vindo atribuição do agy no olá, o Trocador do agy obedece a ela
   (`aplicarAtribuicaoAgy`) e a decisão local NÃO roda. Sem nuvem, sem atribuição do agy, ou com uma nuvem
   de antes da v3 (que não manda o campo), vale o ciclo local da v2 — instalação `--sem-nuvem` não muda.
   O estado guarda a atribuição do agy em `nuvem.atribuicaoContaAgy`; estado antigo carrega sem o campo.
6. **O painel (etapa 4).** A tela de Contas mostra os dois provedores com a mesma autonomia (consumo ao
   vivo, Usar agora, prioridade, pausar/retomar, reserva, agenda e teto — tudo por `conta_id`, como a nuvem
   já fazia). O que o painel ganhou: `Conta.provedor` e `Computador.atribuicaoAgy` nos tipos (campo ausente
   = Claude, para a nuvem de antes da v3 não derrubar a tela; a leitura da atribuição virou `select *` pelo
   mesmo motivo); o "em uso em qual computador" de uma conta lê a atribuição **do provedor dela**
   (`computadorQueUsa`/`atribuicaoDe` em derivados, e o `bloqueioUsar` do Usar agora idem) — a atribuição do
   outro provedor no mesmo computador não ocupa nem libera a conta. Com conta do agy na lista, cada linha
   ganha o selo do provedor e a tela ganha o filtro (Todas/Assistente/AGY): o mesmo e-mail aparece duas
   vezes e o selo é o que diz qual é qual. Nos textos, o painel segue a regra da casa de não nomear o
   assistente de código (teste de i18n): o selo dele diz "Assistente", e o do segundo provedor, "AGY".
   Cercado como só-Claude: o editor de modelo some para o agy (o campo é do Claude Code); projeto/alocar
   some (as trilhas rodam no Claude); a troca manual e a conta preferida na tela de Computadores listam só
   contas do Claude (a do agy se troca pelo Usar agora da tela Contas); "Entrar de novo" numa conta do agy
   abre um diálogo que diz onde o login dele se renova (no computador, pelo agy ou pela importação) em vez
   do fluxo de login do Claude; "Conectar conta" continua só do Claude — a do agy nasce pelo agente. A
   barra do Fable some sozinha para o agy (ele não tem a janela) e o rodapé dela segue as contas visíveis
   no filtro. A folga e as sessões críticas da visão geral contam só as contas do Claude (são as sessões
   dele que esperam). A tela Uso continua só do Claude: os números vêm das transcrições dele, conta do agy
   não aparece como consumo zero em gráfico nenhum (as séries nascem das linhas de uso), a previsão de
   esgotar lista só as do Claude e, havendo conta do agy, uma nota no topo diz isso. A demonstração ganhou
   duas contas do agy — uma com o **mesmo e-mail** da conta-trabalho do Claude, em uso no Desktop pela
   `atribuicaoAgy` dele — e o `trocarAgora`/`removerConta` da fonte demo mexem só na atribuição do provedor
   da conta, como a nuvem.
7. **O que falta.** Só a publicação da v3 numa instalação — migrações pelo caminho de sempre, funções e
   painel à mão, porque a atualização automática puxa os lançamentos oficiais, não este ramo.

## v4 — conectar conta do agy pelo painel

Na v3, "Conectar conta" continuava só do Claude: a conta do agy nascia pelo terminal (`agy` + `reveza agy
importar`). A v4 fecha esse buraco reusando o fluxo de login do painel de ponta a ponta — as peças novas são
só as do provedor:

1. **Nuvem (migração 0058).** A fila `comandos` ganha quatro ações: `conectar_agy`, `entrar_de_novo_agy`,
   `codigo_login_agy`, `cancelar_login_agy` — e o `painel_comando` as valida como as do Claude (e-mail para
   abrir, `login_id` para código/cancelar). São ações novas, e não um campo "provedor" na ação de sempre,
   porque um agente sem a v4 tem de recusar o que não sabe fazer: ele nem aceita a ação na reserva.
2. **O login do agy não tem pasta por conta.** O programa guarda UM token, no arquivo ativo, e só abre o
   login quando não acha token válido nele. O `LoginsAgy` (agente/src/logins-agy.ts, o irmão do `Logins`)
   faz então: tira o arquivo ativo do lugar → roda o `agy` puro (`AgyCli.login`, sem
   subcomando: é a primeira execução que dispara o OAuth do Google) → o token novo que aparece no arquivo é
   conferido (o e-mail que o PRÓPRIO arquivo declara, `id_token_email`; conta errada é descartada, como no
   login do Claude) e importado pelo caminho do `reveza agy importar` (`importarContasAgy`, com o blob
   sozinho numa pasta temporária) → o de antes volta. A conta nova entra no rodízio como importada,
   **nunca como a ativa**; quem a ativa depois é a decisão, local ou da nuvem. A exceção é o Entrar de novo da
   conta que já está em uso: o login novo dela vale na hora (0.33.6). O de antes volta em
   todo desfecho: sucesso, erro, conta errada, cancelamento, desligamento do agente. Onde ele fica no meio do
   caminho, e o que acontece com o login novo que não abre na hora: `docs/ARQUITETURA.md`, seção 6j (0.33.5).
3. **Navegador local × headless.** Com navegador no computador (o PC), o agy abre o navegador sozinho e o
   login termina quando o token aparece no arquivo — o painel nem precisa do código. Sem navegador
   (servidor/SSH), o agy imprime o endereço do Google e espera o código colado: o endereço sai pelas linhas
   da saída do processo e o código entra pela entrada dele, pelos mesmos comandos que o fluxo do Claude usa.
   O painel mostra endereço e campo de código nos dois casos, como apoio. Ressalva honesta: o desenho
   assume que o agy sem TTY imprime o endereço e lê o código da entrada padrão — é o comportamento
   documentado do OAuth dele para ambientes sem navegador; a prova com o binário de verdade é da
   implantação (nesta máquina de desenvolvimento o agy não está instalado, e os testes usam falsos).
   O modelo de token-em-arquivo é o mesmo do restante do provedor: Linux/headless é o caminho provado;
   desktop depende de o agy honrar `GEMINI_FORCE_FILE_STORAGE` (o ambiente que o AgyCli já força).
4. **O que o login NÃO perturba.** Ele só começa sem nenhum processo do agy rodando neste computador
   (`AgyCli.processosEmCurso`): uma sessão aberta segura o token na memória e pode regravar o arquivo ao
   renovar, por cima do login — a recusa é um 409 com o motivo, pedindo para fechar e tentar de novo. E
   enquanto o login está aberto, o arquivo ativo não é de conta nenhuma: o ciclo do agy, a posse da ativa
   dele, a subida do login dela ao cofre e a aplicação da atribuição da nuvem esperam o login terminar.
5. **O painel.** O diálogo de conectar é o mesmo: conta nova escolhe o provedor (os selos da casa,
   "Assistente"/"AGY"); entrar de novo usa o provedor da conta — o diálogo só-informativo que a v3 pôs no
   "Entrar de novo" do agy saiu. O endereço do agy passa por outra lista de domínios (`urlDeLoginAgy`:
   google.com e antigravity.google), não há janela anônima para mostrar, e a conta que prova o sucesso é a
   do provedor do pedido (o mesmo e-mail no outro provedor não prova nada). A demonstração simula o fluxo:
   `conectar_agy` cria a conta no provedor do agy e responde com o endereço do Google.
6. **O que falta.** A implantação: migração 0058 na nuvem, painel novo, e o agente novo em cada computador
   que for abrir login do agy — um computador com o agente oficial (sem a v4) recebe o comando novo da fila
   e o recusa como ação desconhecida, sem efeito colateral.

## Como provar no servidor (com contas de verdade)

Num servidor Linux com o agy 1.1.11+ instalado e pelo menos duas contas Google já usadas nele:

1. `export GEMINI_FORCE_FILE_STORAGE=true` e rode `agy` uma vez em cada conta, conferindo que o arquivo
   `~/.gemini/antigravity-cli/antigravity-oauth-token` existe (modo 600) e muda ao trocar de conta à mão.
2. `agy -p "/usage" --output-format json` na conta ativa: guarde a saída — é ela que o parser de
   `api-agy.ts` lê; se o formato for outro, o erro dele diz qual bucket faltou (ajuste é só no parser).
3. Com o agente compilado (`npm run build` em `agente/`), a prova das peças é a suíte: `npm test` — os testes
   `test/agy.test.ts` e `test/agy-v2.test.ts` trocam tokens falsos de ponta a ponta, rodam o ciclo do agy e
   cifram o login dele no cofre; `test/agy-leitura.test.ts` prova a leitura local das estacionadas (mantém os
   números dela sem chamar o programa, zera a janela vencida, não inventa leitura para quem nunca teve, e a
   troca grava a leitura final da que sai e a inicial da que entra).
4. Cadastre as contas: pare o agente e rode `reveza agy importar --de /root/.gemini/antigravity-cli/contas`
   (a pasta onde cada arquivo é o token salvo de uma conta). Confira o relatório: quem entrou sem e-mail,
   renomeie o arquivo para o e-mail da conta e importe de novo.
5. O ciclo automático do agy roda junto com o do Claude assim que houver conta do agy cadastrada — prove
   primeiro em modo sombra (abaixo). Na v2 as contas do agy não iam à nuvem nem à posse; na v3 vão (seção da v3, itens 3–5).

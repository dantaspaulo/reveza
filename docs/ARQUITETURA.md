🌐 **Português** · [English](ARQUITETURA.en.md)

# Reveza AI: arquitetura

Gestor de várias contas de assistente de código, com painel na nuvem, troca de conta automática e registro de uso.
Funciona com o Claude Code (a única menção ao nome fica na instalação e nos requisitos). Projeto aberto, licença MIT.

Este documento é a fonte de verdade para quem constrói. Decisões tomadas pelo dono do projeto em 10 e 11/10/2026.

## 1. Princípios

1. **Login de conta nunca em claro fora do computador.** O cofre na nuvem guarda só texto cifrado. A chave do cofre
   existe só nos computadores do usuário (chaveiro do sistema). Vercel e Supabase não conseguem decifrar.
2. **A nuvem orquestra.** Ela decide qual computador usa qual conta, com base no uso que os computadores relatam.
   Sem internet, o computador mantém a conta atual e não troca (aceito pelo dono).
3. **O computador só chama a nuvem.** Nenhuma porta aberta, nenhum túnel. Busca a cada 5 s.
4. **Menor privilégio em tudo.** Nenhuma chave de servidor fora do Supabase. A Vercel usa a chave pública e o token de
   quem está logado. Cada computador tem a própria identidade, revogável sozinha.
5. **Cada instalação é dona de tudo.** Supabase, Vercel e domínio são da pessoa que instala. Nada passa por servidor
   do autor do projeto.

## 2. Peças

| Peça | Tecnologia | Onde roda | Papel |
|---|---|---|---|
| `agente` | Node 18+ (TypeScript compilado), só módulos nativos + `@supabase/supabase-js` | cada computador | troca a credencial local, lê o uso das contas que tem em mãos, renova login, cifra e decifra o cofre, registra uso das transcrições, retoma sessão |
| `mod` | módulo de hooks do Claude Code | cada sessão | uso ao vivo, aviso de limite, retomada da sessão, `/reveza` |
| `nuvem` | Supabase (Postgres + RLS, Auth com MFA, Edge Functions, pg_cron) | projeto da pessoa | estado, decisões, cofre cifrado, filas, alertas, auditoria e a própria atualização (`atualizar-nuvem`, 7e) |
| `painel` | Vite + React + TypeScript + Tailwind v4 + shadcn/ui (blocos oficiais) + React Bits grátis (baixado na instalação) | Vercel da pessoa | tudo o que a pessoa vê e controla, pt-BR e en, instalável no celular (PWA) |
| `instalador` | Node (`npx github:<dono>/reveza`) | computador da pessoa | perguntas, provisiona Supabase e Vercel, domínio, primeiro computador e contas, alertas, prova final |
| `cli` | o próprio `agente` (`reveza status`, `reveza trocar`, `reveza uso --csv`, `reveza doctor`) | computador | integração por script e diagnóstico |

Por que o agente sai de Python para Node: Windows não tem Python de fábrica, o Node já é exigido pelo instalador e
pelo Claude Code, e o Node tem AES-256-GCM e scrypt nativos (o Python padrão não tem cifra autenticada).

## 3. Onde fica o login de cada conta no computador

| Sistema | Credencial ativa | Credencial de cada conta guardada |
|---|---|---|
| macOS | chaveiro, serviço `Claude Code-credentials` (gravação por `security -i` quando cabe em ~4 KB, argv quando não, como o próprio Claude Code) | chaveiro, serviço `Claude Code-credentials-<sha256(pasta)[:8]>` da pasta `~/.reveza/contas/<id>` |
| Linux e Windows | `~/.claude/.credentials.json` (modo 600 no Linux; ACL do perfil no Windows) | `~/.reveza/contas/<id>/.credentials.json` |

Trilha de empresa (0.18.0, seção 6b): a pasta `~/.reveza/trilhas/<empresa>` faz o papel da credencial ativa para as
sessões daquela empresa, com o mesmo formato das pastas de conta (macOS: chaveiro, serviço
`Claude Code-credentials-<sha256(pasta)[:8]>`; Linux: `<pasta>/.credentials.json`). O assistente usa essa pasta quando
o processo nasce com `CLAUDE_SECURESTORAGE_CONFIG_DIR` apontando para ela.

Regras herdadas do roteador (provadas em 10 e 11/10, com teste):
- trocar mexe só em `claudeAiOauth` e `organizationUuid`; o `mcpOAuth` é da máquina e fica;
- nunca renovar pela cópia guardada da conta ativa (o token de renovação gira);
- renovar e trocar a mesma conta nunca ao mesmo tempo (trava por conta); destino perto de vencer é renovado antes;
- conferir a principal 5 s depois da troca e refazer se uma sessão regravou a conta antiga;
- login novo só vale se a conta que voltou é a pedida;
- com `ceder_dormindo` ligada (0.32.0, seção 6l), a credencial ativa fica só com o token de acesso, e o de renovação mora
  na pasta da conta: aí, e só aí, quem renova a conta em uso é o agente.

## 4. Cofre cifrado

- Chave do cofre `K`: 32 bytes aleatórios, criada no primeiro computador, guardada no chaveiro do sistema
  (macOS: Keychain; Windows: DPAPI do usuário, num arquivo em `~\.reveza\segredos`; Linux: `secret-tool` quando houver,
  senão arquivo 600 com aviso).
- Cada login guardado: `AES-256-GCM(K, nonce aleatório de 12 bytes, JSON só com claudeAiOauth e organizationUuid)`,
  com dado associado `conta_id|versao` (impede trocar o cifrado de uma conta pelo de outra).
- Computador novo recebe `K` cifrada só para ele (0.2.0; achado 2 da revisão de segurança de 11/10/2026, em que o
  código `rvzl_` levava a frase do cofre em texto reversível). Ele cria um par ECDH P-256 só em memória (chave privada
  não exportável) e registra a chave pública no pedido dele (`ligacao_pedidos`). O computador que tem `K` confere o
  código de 12 caracteres que a pessoa digita (`XXXX-XXXX-YYYY`: a primeira parte sai da chave pública, a segunda é
  sorteada e não vai à nuvem), cifra `K` para essa chave pública com a parte sorteada (ECDH efêmero + HKDF-SHA256 com a
  parte sorteada no sal + AES-256-GCM, rótulos `reveza-ligacao-computador-v3`, dado associado com o id do computador
  novo) e entrega pela nuvem, que só vê texto cifrado e apaga o envelope na primeira leitura. O novo só abre envelope
  feito com a parte sorteada dele e ainda confere a impressão de `K` contra a da instalação antes de guardar. Detalhes
  na seção 8.
- Uma chave só por instalação (0.34.7): `reveza cofre iniciar` cria `K` apenas quando a nuvem RESPONDE que não há nenhuma (`agente_registrar`
  aceitou e `agente_cofre_impressao` voltou vazia). Login barrado, sem rede ou erro do servidor não são resposta: tenta 3 vezes em uns 2 minutos
  (as esperas passam das de quem a nuvem barrou) e sai sem criar. Também não cria com o acesso recusado, nem quando a instalação usa a nuvem e o
  acesso deste computador não está no chaveiro. Uma segunda chave dividiria o cofre: o que um computador guardasse o outro não abriria. O instalador
  tenta de novo na prova final. Se a chave faltar mesmo assim, o agente já se registrou, e `reveza ligar` diria só "já entrou": ele, o
  `doctor` e o `cofre iniciar` perguntam à nuvem se há chave e mandam rodar `reveza cofre iniciar` (não há) ou a frase de emergência (há).
- Emergência (computador já ligado que perdeu `K`): a **frase de 6 palavras**. O computador que tem `K` gera as
  palavras (`reveza ligar --mostrar-frase`), deriva uma chave com scrypt e publica `K` embrulhado por 10 minutos; o
  outro digita as palavras (`reveza ligar --frase`) e desembrulha. A frase não vai à nuvem e não liga computador
  novo (a identidade pendente não chega a computador ativo sem receber `K` pelo pedido).
- Perdeu todos os computadores: o cofre não se recupera (é o preço de a nuvem não conseguir ler). As contas se
  conectam de novo pelo login oficial.
- **Treino de troca** (0.24.0, `agente/src/treino.ts`): antes de precisar, prova que a troca anda neste computador.
  Uma vez por dia, num momento calmo (o mesmo portão da atualização: sem atualização pendente, nenhuma troca em
  andamento, nenhuma sessão na fila, a conta em uso abaixo do limite), na busca com a nuvem: (a) a impressão de `K` daqui é a da instalação (`cofreImpressao`, que só lê; a nuvem sem resposta vira "não
  conferida", não falha; sem `K`, a parte não entra); (b) o lugar dos logins (Keychain ou `.credentials.json`) grava,
  lê de volta igual e apaga um login de mentira, numa entrada só do treino (`~/.reveza/treino-de-incendio`; o
  `reveza doctor` usa `-terminal`). Nunca toca a entrada principal nem a de uma conta, nunca renova login, nunca lê o
  cofre (ler pede a posse e atrapalharia uma troca de verdade). Em modo sombra (b) não grava (a troca também não). O
  resultado (ok, aviso se o de mentira não saiu, falha com o que fazer) fica no estado do agente e vai como a
  conferência `treino` do `doctor`, que a Saúde do painel já mostra sem mudança; `reveza doctor --so-ver` só lê o
  último, e `reveza doctor` faz um agora. Ficou de fora: avisar de conta parada sem leitura há 24 h (alarme falso em
  computador que não usa aquela conta; a que precisa de login já tem aviso).
- **Segredo nos registros** (0.34.7, `agente/src/registros.ts`): o agente não escreve segredo no registro, mas o de uma retomada é a saída do
  assistente, e ali cabe qualquer coisa. Uma vez por dia (de hora em hora enquanto houver achado), com nuvem ou sem, cada computador procura em
  `~/.reveza/logs` o que tem formato de segredo: login do assistente, chave de API, sessão assinada, chave privada, código de login, senha dentro
  de um endereço e chaves de serviços comuns, soltos ou dentro de uma variável, de um JSON, de um endereço ou de um comando. A conferência `registros` do `doctor` diz SÓ quantos valores diferentes e de que tipo. O valor, um
  pedaço, um resumo dele, o nome do arquivo (o de uma retomada leva o id da sessão) e a mensagem de erro do sistema nunca saem da busca, porque
  a conferência vai à nuvem e à Saúde do painel. O Rodar agora, o Corrigir e o `reveza doctor` procuram na hora; `--so-ver` lê a última. Só lê: quem
  troca o que vazou e apaga o registro é a pessoa. Lê aos pedaços de 256 KB e devolve o processo entre um e outro (o agente responde às
  sessões), no máximo 256 MB e 30 s, do registro mais novo para o mais velho. O que não foi lido (o teto, o prazo, o arquivo que não abriu) nunca passa por
  limpo: a conferência fica em aviso e diz quanto faltou. Não segue atalho. A chave pública da nuvem, o endereço do próprio computador e os
  exemplos de documentação não contam. O pedido do painel espera 5 s por ela; a que demora mais termina depois, e o resultado vai no diagnóstico
  seguinte. Limite: a chave do cofre e a senha do computador não têm formato próprio, e a busca não as reconhece.

## 5. Posse das contas (uma conta, um computador de cada vez)

O token de renovação gira a cada uso. Dois computadores com a mesma cópia queimam o login um do outro. Por isso:
- `posse(conta_id, computador_id, desde, expira_em)`: quem tem a posse é o único que usa ou renova aquela conta.
- O computador renova a posse a cada busca (expira em 2 min sem renovar). Antes de soltar uma conta, ele cifra e
  devolve ao cofre o login mais novo, e só então solta.
- Leitura de uso de conta parada: a nuvem escolhe um computador ligado, que pega a posse curta, renova se precisar,
  lê, devolve ao cofre e solta. Cada computador lê cada conta parada de 5 em 5 minutos (`LER_ESTACIONADA_S`), também a
  que pede login (sem login guardado ou com o login morto): até a 0.26.0 ela não marcava a hora da leitura e voltava a
  cada ciclo de 15 s, com posse curta, relato e o assistente tentando renovar a cada vez (com 2 contas assim e 3
  computadores, mais da metade das chamadas à nuvem). O login que volta pelo cofre chega na leitura seguinte; o
  Corrigir lê na hora.
- A cópia mais nova vence (0.16.4). Ao pegar a posse, o computador compara a cópia local com a do cofre: a local com
  token de renovação e validade mais longa é um login mais novo (entrada de novo feita aqui, renovação que não chegou a
  subir) e fica, e é ela que sobe ao cofre ao soltar; senão vale a do cofre. Desde a 0.34.4, quando as datas em que os dois
  logins acabam (6m) diferem em mais de 5 dias, é a data que decide, em toda comparação (`maisNovo`): a validade do acesso de um
  login velho anda a cada renovação, e passava a do novo. A cópia já recusada aqui não ganha pela data, mas perde por ela. Antes, a do
  cofre sempre passava por cima:
  em 16/11/2026 um login refeito num computador nunca chegou ao cofre, e os outros seguiram recebendo a cópia cancelada.
  A devolução recusada por "sem posse" (a posse venceu e outro pegou) larga a posse local e avisa uma vez, sem repetir
  a cada busca; a retomada para devolver na saída que a nuvem recusa volta a tentar 5 minutos depois.
- O login renovado sobe enquanto a conta está em uso, por qualquer caminho: as sessões renovando, o agente repondo a
  conta num computador parado, a troca de uma conta perto de vencer, o Corrigir, a conta que chega do cofre e a trilha
  de projeto. `PosseCofre.renovadas` guarda as contas com o login daqui mais novo que o do cofre; a conta em uso sobe na
  busca seguinte, no máximo uma vez por minuto, e a subida que falha tenta de novo. Ao retomar a posse (o agente religou
  ou ela venceu), o vencimento diz qual das duas cópias é a mais nova: a daqui sobe, ou a do cofre fica. Antes, só a
  renovação feita pelas sessões subia: num computador sem sessões, o agente repunha a conta renovada a cada 8 h e o cofre
  ficava com o login de antes, que já não renova (22/12/2026).
- O login em uso só vai à nuvem com a prova de que é daquela conta (`Trocador.principalEhDe`): o último conferido, ou a
  resposta da Anthropic; no agy, o token de renovação, que lá não muda. Quem entra em outra conta à mão troca o login
  antes de o agente ver, e sem esta conferência o login de uma conta subiria no nome de outra. Sem resposta, a subida
  espera. Na trilha de um projeto, só o login que se sabe ser de outra conta é recusado.
- O login daqui nunca sobe por cima de um mais novo do cofre (`cofreMaisNovo`), em nenhum caminho: a conta em uso, a
  saída, a trilha e o desligamento do serviço. Acontece quando a posse vence com o computador dormindo e outro renova.
- A conta que chega do cofre com o login vencido é renovada antes de se saber de quem ela é. Se a resposta não vem, a
  cópia nova volta ao cofre antes de a daqui ser apagada: a de antes já não renova. Se a nuvem não aceitar, ela fica em
  `copias/` neste computador.
- A conta em uso segue com este computador enquanto a que a nuvem mandou não entra (0.31.0, `PosseCofre.segurar`). A
  busca só renova a posse da conta atribuída: com a troca falhando (login vencido, rede, erro), a da conta em uso vencia
  em 2 minutos, e outro computador podia pegá-la e girar o login que as sessões daqui usam. Agora o agente pede para ela
  uma posse de renovação a cada 45 s. Vale na conta do computador, na trilha de projeto e no agy. A nuvem recusa quando a
  conta já é de outro, e aí ele não a segura; a que pede login também não é segurada, porque quem entrar nela de novo em
  outro computador precisa dela livre.
- Soltar só vale com a resposta da nuvem (0.31.0, `semConfirmar`). Com a rede caindo na hora, a conta ficava na mão só na
  memória do agente, que daí em diante a lia e renovava sem posse, com a cópia velha. Agora ela deixa de contar como na
  mão, entra na lista de saída e é solta de novo a cada busca até a nuvem responder. Se a última devolução ao cofre
  também falhou (`naoSubiu`), o login sobe antes de ela ser solta. E a que volta a ser a em uso pede a posse de novo.
- A posse pedida para uma troca que não firmou não fica esquecida (0.31.0, `PosseCofre.largar`): o login volta ao cofre e
  ela é solta. Se ele não subir, a conta entra na lista de saída (`saidasPendentes`), que sobrevive a um reinício, e deixa
  de contar como na mão: ninguém mais renova a posse dela, que vence na nuvem. Vale no computador, nas trilhas, no agy e ao
  desligar. A troca que não firmou espera 1 minuto para tentar de novo, também no agy. E o erro de uma conta não pula as
  outras da mesma busca.
- A posse que o agente lembra tem hora (0.33.0, `PosseCofre.valeAte`): vale até o prazo que a nuvem deu, contado de antes
  do pedido, e só a busca (`agente_ola` e `agente_trilhas`) estende a de uso. Vencida, `temPosse` diz que não, e quem
  precisa dela pede de novo e confere o cofre. Antes ela valia na memória para sempre: depois de dormir, ou de a conta
  ser trocada por fora do agente, ele ainda renovava o login de uma conta que já podia ser de outro computador. Para saber
  se a conta está na lista deste computador, com ou sem prazo, há `pegou` e `ocupada`.
- A conta trocada por fora do agente (um `/login` à mão, ou a gravação que entrou e não se conseguiu reler) sai como numa
  troca daqui (0.33.0, `aoMudarPorFora`): a de antes entra na lista de saída, o login dela sobe e a posse é solta. Se a
  nuvem ainda a quer neste computador, a busca a repõe e ela sai da lista.
- A faxina da partida (`limparPossesAntigas`) só solta a conta que ficou na mão de antes quando a nuvem respondeu à
  devolução do login (0.33.0, `limparDeAntes`). Com a rede caindo ela a soltava mesmo assim, e quem a pegasse recebia do
  cofre o login de antes, que já não renova. O login que não se leu, ou o cofre que não se pode gravar agora, também não
  soltam. A que falhou vai para o fim da fila; a passada não começa outra conta depois de 10 s (ela roda
  dentro da busca, e não pode segurar a conta em uso) e a seguinte vem 30 s depois do fim. Aos 10 min desiste: a posse de antes já venceu na nuvem, e o login
  sobe pela leitura das contas paradas. Conta pausada só sobe quando volta ao rodízio.
- A posse curta tem prazo (0.33.1, `POSSE_PRESA_S`): 15 minutos de computador acordado, três vezes o que ela dura na nuvem.
  Cada pedido de dentro dela já tem o seu (`comPrazo`, `buscarComPrazo` e o do programa); este é a rede por baixo. Vencido,
  a conta deixa de contar como em uso por ela e vai para a lista de saída, que pede a posse de novo, confere qual login é
  o mais novo, devolve e solta. O que a largada fizer depois não pega, não devolve e não solta: a posse já pode ser de outra
  leitura. Se ela ainda renovou o login, a conta volta à lista de saída para ele subir. Antes, em 24/12/2026, uma leitura
  que não terminou deixou a conta presa por horas, e a saída voltava calada a cada busca.
- Os guardiões do Claude e do agy guardam a lista de saída no mesmo lugar do estado (`saidasPendentes`), e cada um só mexe
  nas contas do assistente dele (0.33.1, `deOutroAssistente`). Antes, um apagava as do outro a cada busca, e elas voltavam
  com a hora de agora.
- A conta trocada por fora com o chaveiro mudo (0.33.1, `guardarUltimaPrincipal`): a leitura comum diz "vazio" também
  quando ele não responde, e o último login visto entrava por cima de um mais novo. Agora a leitura é a estrita, e vem
  antes de qualquer mudança: sem resposta, a conta em uso segue a mesma para o agente, o uso dela não é lido (o que está na
  principal é de outra) e a troca fica adiada. O login visto vai logo para uma cópia em `copias/`, porque o agente pode parar
  no meio, e em 3 min sem resposta (`PASTA_MUDA_S`) a mudança segue. O que está lá e não é um login (`EntradaIlegivel`) não
  é silêncio: o visto entra na hora. Nessa espera, a conta que entrou consta como parada, mas as sessões já usam o login
  dela: `entrouPorFora` impede ler, renovar ou levar a um projeto a cópia da pasta, que queimaria o das sessões. A cópia de
  `copias/` sai quando uma leitura estrita nova mostra na pasta o mesmo login, ou um emitido depois (0.33.2, `tirarCopia`);
  na dúvida, ela fica.
- Comparar o login daqui com o do cofre (`sincronizar`) também pede a leitura estrita (0.33.2). Com o chaveiro mudo, a pasta
  parecia vazia e a cópia do cofre, às vezes a que já não renova, entrava por cima da única que valia. Sem resposta, ou se a
  gravação falha, `sincronizar` lança `CopiaNaoConferida`, e quem a chamou larga a conta sem subir nada (`soltarSemSubir`): a
  posse sai da memória e é solta na nuvem. Se a nuvem também não responde, a conta vai para a lista de saída, que confere de
  novo antes de devolver. Vai para lá também, sem ser solta, a que alguém daqui ainda usa ou renova (outra posse curta, a trava
  da conta) e a que tem aqui um login renovado que não subiu: solta, ela iria a outro computador com o login que já não
  renova. Antes, a posse ficava lembrada como boa, e a devolução seguinte mandava ao cofre a cópia não conferida. Vale na leitura das contas paradas, na saída, na troca da conta do computador e do agy, no projeto, no `--local`
  e na guarda do login; a troca e a saída tentam de novo em 1 minuto. A conta em uso não é solta na nuvem: as sessões usam o
  login dela, e a busca seguinte pede a posse de novo. Pasta vazia, ou com algo que não é um login, recebe a cópia do cofre.
- Na posse, na troca, na leitura de uso, na varredura das pastas e na guarda do login, a pasta de uma conta se lê com
  `lerPasta` (0.33.2): null só quando não há login lá, erro quando ela não respondeu. Sem resposta, a troca não põe a conta em uso nem pede para entrar de novo, a leitura de uso espera a seguinte,
  a varredura das pastas sem dono não apaga nenhuma, e a guarda do login para a volta. A conta que chega do cofre pela primeira
  vez e renova sem a pasta se ler fica com o login vivo na pasta nova: a tentativa seguinte começa por ela, e `arrumarPastas` a
  adota quando ela responder. Pasta repetida com um login mais novo que o da conta em uso sai com uma cópia dele em `copias/`.
- O fim de um login (`Logins.finalizar`) também se lê com `lerPasta` (0.33.3). Sem resposta, ou sem a API dizer de quem é o
  login, a pasta fica, e o ciclo repete a conferência a cada minuto (`conferirDeNovo`). O pedido fica anotado na pasta desde o
  começo do login (`.login-a-conferir`: a conta e o e-mail pedidos, se é login próprio e se foi cancelado, nunca o login): o
  agente que parou no meio o retoma ao religar, e o que ainda esperava a pessoa no navegador tem o resto dos 15 min dele. Do
  começo do login até `finalizar` acabar, só ele mexe na pasta. `arrumarPastas` não toca na que tem a anotação, mesmo que ela
  não se leia: a varredura não sabe que conta foi pedida, e poria a errada no rodízio, ou um login próprio no cofre comum.
- O login à espera só sai de seis jeitos: entrou; o cofre respondeu e não há login; é de outra conta; a conta ganhou aqui um
  emitido depois; a pessoa cancelou, ou o dono removeu a conta no painel; era próprio, e a conta entrou em uso aqui pelo login
  comum. O resto espera. Se a pasta não sair do disco (no Windows, um arquivo aberto), o descarte fica anotado e se repete a
  cada minuto. A remoção de uma conta que não está neste computador se casa pelo `conta_id` que o painel manda no Entrar de
  novo. O limite: o Conectar só tem o e-mail digitado; se a conta já existe na nuvem, não está aqui e é removida durante a
  espera, esse login a conecta como conta nova. A conta só passa à pasta nova depois de uma segunda leitura estrita, feita na trava (`impedimento`): a pasta
  antiga sai em seguida, e o login novo tem de estar guardado. O acesso que venceu na espera se renova antes
  (`renovarNaEspera`), porque sem essa prova um login morto tomaria o lugar do bom; se não renovar em 3 horas, sai um aviso, e
  nada é apagado. O login que esperou, numa conta que já está neste computador, só vai à nuvem com a posse curta dela, que o
  compara com o do cofre: fica o mais novo. Uma versão de antes ignora a anotação, e a varredura dela adota a pasta como
  adotava.
- No macOS, a pasta de uma conta se lê como o Claude Code a lê (0.33.3): o chaveiro e, se ele responde que não há nada, o
  `.credentials.json` da pasta. Com o chaveiro trancado, o login termina com "Login successful" e vai para esse arquivo (medido
  no 2.1.358); na renovação seguinte, o Claude Code o passa ao chaveiro e apaga o arquivo. `ChaveiroMac.gravar` (que confere no
  chaveiro) e `apagar` também tiram o arquivo, e quem entra na conta já o passa ao chaveiro (`recolher`). A entrada principal fica de fora: um arquivo antigo em `~/.claude` não é do Reveza.
- O chaveiro que não apaga um login não para quem mandou apagar, como antes, e agora aparece no registro (0.33.5): uma linha por
  entrada, até ele apagar.
- Arquivo de login cortado não é silêncio (0.33.3): na saída e na faxina da partida, `lerCopia` o trata como falta de login, e
  a conta é solta com o cofre como está.
- A renovação confere a posse também antes da segunda tentativa (0.33.1): o computador pode ter dormido na primeira. No
  prazo, ela derruba a árvore inteira do programa que ainda roda, e não só ele: o filho seguiria usando aquele login.
- Os pedidos do agente fora da nuvem (perfil, uso, versões, pacote, ponte) voltam no prazo mesmo que não obedeçam ao corte
  (0.33.1, `comPrazo`). O `AbortSignal.timeout` só corta quem o escuta, e o Node pode recolher esse sinal antes da hora.
  O instalador (`lib/rede.mjs`) e as funções da nuvem (`_comum/comum.ts`) seguem a mesma regra, com o corpo da resposta lido
  dentro do prazo (0.33.2).
- Toda chamada à nuvem tem prazo de 30 s, do pedido ao fim da resposta (0.31.0, `buscarComPrazo`). Sem ele, a conexão
  aceita e sem resposta segurava a busca pelos 5 min do Node a cada chamada: as posses (2 min) venciam no meio.

### 5b. A mesma conta em dois computadores: o login próprio (0.28.0)

A posse segue valendo para o login comum (o que viaja pelo cofre). Para a mesma conta ficar em uso em dois
computadores, cada um faz o próprio login dela, e esse login nunca sai dele.
- **Regra central:** um login nunca sai do computador em que nasceu, e nada que um computador faça com o login próprio
  dele tira a conta de outro. Só a escolha à mão (`painel_trocar_agora`) põe uma conta em dois computadores; o rodízio
  (`rvz_atribuir`, candidatas, socorro, cessão, API, olá) segue nunca compartilhando.
- **Qual login vale (regra única):** a EXISTÊNCIA da linha em `cofre_proprio` (computador não revogado) diz que o
  computador usa a conta pelo login próprio dele, valendo ou caído (`rvz_usa_login_proprio`); o `precisa_login` dela
  só diz se dá para usar agora. Quem decide, escolhe à mão ou pela API pergunta por `rvz_sem_login_para(conta, pc)`
  (o próprio, quando a linha existe; senão o comum), e não por `contas.precisa_login`. Assim o próprio caído nunca
  volta a ser comum (o login dele subiria ao cofre comum) nem volta à candidata do mesmo computador (laço), e o comum
  caído não tira quem usa o próprio valendo.
- **Nuvem (0067, 0068, 0069):** `cofre_proprio(conta_id, computador_id)`, que só o próprio computador grava
  (`agente_gravar_login_proprio`, com a versão anterior; recusa com a posse viva do comum ali ou com o login de outra
  organização; a linha da atribuição daquele computador passa a ser do próprio) e marca (`agente_marcar_login_proprio`:
  caído, ele sai da conta e decide na hora). `atribuicao.login_proprio` é derivada por gatilho (a linha própria
  existe), e o índice `atribuicao_conta_unica` vale só para o login comum. Com a linha própria, o computador nunca
  pega a posse do comum nem grava o cofre comum; a linha própria de outro computador não barra o comum; a conta em
  dois não é cedida; a trilha de projeto (que usa o comum pela posse) não leva a conta com a linha própria do
  computador. A 0069 troca o filtro de login nas candidatas, socorro, conta do meio, `rvz_serve_principal`,
  `rvz_decidir_passe`, `api_trocar` e nas funções da trilha. O painel lê a lista sem o cifrado
  (`painel_logins_proprios`) e manda o Entrar pela ação `entrar_proprio` ({conta_id, email}); a nuvem acrescenta a
  `organizacao_id` da conta ao pedido, e o agente descarta o login que volta de outra.
- **Agente:** o Entrar (`entrar_proprio`) é recusado com a conta em uso aqui pelo login comum, numa trilha ou na mão
  deste computador; o login que volta de outra conta (mesmo e-mail, outra organização) é descartado. A conta fica
  marcada `proprio` no estado local: a posse curta roda sem a nuvem, a devolução vai ao cofre próprio (dado associado
  `proprio|conta|computador|versao`, nunca o do comum), o relato de uso vai à nuvem (soma na mesma cota) e a troca
  para ela usa a pasta dela, sem posse.
- **Login próprio que cai** continua próprio naquele computador e pede o Entrar ali de novo. Ele nunca volta ao login
  comum, porque voltar subiria o login morto para o cofre comum. Caído, ele não se lê, não se renova e não sobe ao
  cofre próprio (a gravação o daria por válido): só o Entrar ali o põe de pé. O "Entrar de novo" comum do painel não
  oferece o computador que usa a conta pelo login próprio (lá ele renovaria o próprio, e o comum seguiria caído).
- **Estado local perdido:** a nuvem recusa a posse ("este computador usa o login próprio desta conta"); a cópia local
  da conta, se houver, não se sabe de qual login é e fica como o próprio caído (não pede posse, não sobe ao cofre
  comum, não se renova: renovar uma cópia do comum derrubaria o outro computador), até o Entrar ali. O login do cofre
  comum que abre como uma conta própria daqui nunca entra na pasta dela.
- **Limites conhecidos:** o login próprio não volta do cofre sozinho (a reposição usa a cópia da pasta; morta, pede o
  Entrar); a primeira atribuição pelo olá e as contas de folga (`rvz_folga_contas`), a sombra e os alertas seguem
  pelo login comum; o modo de demonstração do painel não simula login próprio. Anotados na revisão da 0.28.0: o
  `agente_marcar_login_proprio` caído tira a conta do computador sem olhar a `rvz_principal_segura`; qualquer
  computador ativo pode criar a própria linha no `cofre_proprio` (mesmo dono, sem fronteira); o Conectar comum que
  acha uma conta própria daqui renova o próprio; o diálogo do Entrar confirma pelo `gravado_em` e não mostra a recusa
  da gravação; a recusa permanente da gravação se tenta de novo a cada 5 min.

## 6. Decisão (na nuvem)

Função `decidir()` em Postgres, chamada pelo pg_cron a cada minuto e na hora por gatilho quando chega uso novo ou
aviso de limite. Para cada computador ligado:
- modo `limite` (só no limite), `limiar` (aviso e troca) ou `rodizio` (de tempos em tempos, intervalo sorteado entre
  75% e 125%, conta livre sorteada ou a menos usada), com o limiar valendo de rede;
- respeita ordem de preferência, conta de reserva (só sem nenhuma outra), agenda por horário, teto semanal e plano
  da semana (cota da semana dividida pelos dias restantes);
- janela cheia = maior entre 5 h, semana e semana por família de modelo; reset que já passou conta como zero. A
  semana de um modelo que a API manda na lista nova (`limits`, `weekly_scoped`; hoje só a do Fable, gravada como
  `seven_day_fable`, 0.9.0) aparece no painel, mas fica fora desse máximo: quem usa outro modelo não troca por ela.
  Ela NÃO é cota a mais: mede o Fable incluso no plano (passou de 100%, o Fable só segue com créditos de uso), e o
  Fable gasta também a semana da conta. O próprio Claude Code (2.1.322) diz isso no "reset do Fable", que "devolve à
  semana o que o Fable gastou", e a semana geral se chama "Current week (all models)". Com a semana da conta cheia, o
  Fable para junto; passar as sessões para o Fable perto do fim da semana não rende uso a mais (10/11/2026);
- conta que não roda o modelo das sessões de um computador (sem créditos de uso, como o Fable numa conta Team, 0.9.0):
  o mod reconhece "requires usage credits" e "<modelo> limit reached · continuing on ... uses usage credits", o agente
  chama `agente_sem_modelo(conta, modelo, sessao)` e a conta fica fora das candidatas daquele computador por 6 horas
  (`contas_sem_modelo`, 0028). Com outra livre, troca na hora e a sessão continua no mesmo modelo; sem troca em 2
  minutos (ou parando de novo logo), o mod passa a sessão para o modelo padrão (`/model default`) e ela continua;
- espera mínima de 90 s entre trocas do mesmo computador, menos quando a sessão bateu o limite ou a conta em uso
  chegou a 100%;
- na hora de trocar, sem conta abaixo do aviso (0.12.0, `rvz_escolher`): a com mais folga abaixo do gatilho e com
  menos uso que a em uso; depois as de reserva; com a em uso cheia (100% ou a sessão no limite), pausada ou sem
  login, a com mais folga abaixo de 95% (0.27.0, migração 0066; antes, abaixo de 100%: com o gatilho em 99, a cheia ia
  para uma conta em 99%, que enchia em 1 minuto, e cada troca cortava sessões). Os 5 pontos são a `FOLGA_DO_SOCORRO`
  do agente, a mesma na trilha (`rvz_escolher_trilha`) e na sombra (`rvz_escolher_sombra`); sem conta assim, fica e
  avisa que não há conta livre. Com o gatilho em 95 ou mais, essa terceira opção não acrescenta conta. Relato de 06/11/2026: com as outras entre 85% e 93%, a nuvem respondia "nenhuma conta livre" e o
  computador ficou 47 minutos na conta em 100%. Pausada, agenda, teto da semana e conta sem o modelo valem também
  aqui; a conta sem o modelo da sessão não conta como cheia (sem outra abaixo do gatilho, a sessão segue no modelo
  padrão nela);
- a conta em uso pausada (ou sem login) sai de uso na hora, para a melhor que houver, mesmo com a troca automática
  desligada; o `painel_conta` decide na hora quando pausa uma conta em uso;
- a regra da própria conta vale também em uso (0.26.0, migração 0062, `rvz_fora_da_regra`): antes, o teto da semana
  (`teto_semana`) e a agenda só filtravam a escolha, e a conta que passava do teto já em uso seguia nela até o gatilho
  de troca (uma conta com teto de 50% chegou a 94%). Agora, com a troca automática ligada, a conta em uso que passou do
  teto da semana dela (leitura da `seven_day`, a renovada conta zero, sem leitura conta zero) ou está fora da agenda dela
  sai depois da espera entre trocas, para a melhor livre abaixo do gatilho (`rvz_escolher`, com a reserva no fim), com o
  motivo "a conta em uso passou do limite da semana dela" ou "a conta em uso está fora da agenda dela". Sem outra, fica
  e grava um `aviso` com `regra` (sem `pct`), um a cada 5 h por conta e regra, que aparece só no painel; o filtro do
  aviso de uso alto ignora esse aviso, então um não cala o outro. O ramo vem
  depois do gatilho (acima dele, decide o gatilho, como antes) e antes da preferida, da devolução e do rodízio. Vale no
  passe de cada provedor, na trilha (`rvz_decidir_trilha`, sem aviso, como o gatilho dela) e na sombra. A troca à mão
  (`painel_trocar_agora` e `api_trocar`) recusa a conta fora da regra dela, senão a decisão a desfaria na volta
  seguinte, e recusa também com a troca automática desligada (o limite e a agenda são os que a pessoa definiu, como
  na conta esgotada); o painel desliga o "Usar agora" e a escolha em Computadores pelo mesmo critério. Na mesma migração a
  `api_trocar` ficou com as recusas do painel que só ele tinha (conta esgotada, conta do agy em computador sem o agy,
  conta só de projeto e sessão de projeto segurando). O agente sem nuvem não tem teto nem agenda; com a nuvem, a troca
  com os dois motivos novos espera memória livre como a de uso alto (`trocaPodeEsperar`, até 15 min), e o agente de
  antes da 0.26.0 não os reconhece e troca na hora;
- a escolha à mão passa por cima do teto da semana (0.27.0, migrações 0064 e 0065): o teto organiza só a escolha
  automática. O `painel_trocar_agora` (Usar agora, em Contas, e Trocar, em Computadores) aceita a conta acima do teto
  dela, sem mudar o teto, e marca a atribuição (`teto_manual` e `teto_manual_ate`, a renovação da semana lida na hora
  da escolha, ou 7 dias sem leitura); com a marca valendo, a decisão não tira a conta por causa do teto (a agenda segue
  valendo). Toda escolha pelo painel marca, também abaixo do teto: a conta escolhida à mão não sai quando passa do teto
  na mesma semana. A marca é da conta escolhida: um gatilho na `atribuicao` (`rvz_limpar_teto_manual`) a apaga quando a
  conta da linha muda (a troca automática seguinte não a herda) e a mantém quando a mesma conta é gravada de novo. A
  agenda, a janela real esgotada, a pausa, o login, o projeto, o administrador (aal2) e a conta em uso em outro
  computador continuam recusando; a `api_trocar` segue recusando o teto. A recusa por projeto diz o nome
  (`rvz_projetos_da_conta`, campo `projeto`; o texto de antes não mudou, para o painel velho), e a recusa calada da
  `rvz_atribuir` (conta presa numa trilha) vira "a conta não pôde ser atribuída". A auditoria do `trocar` leva
  `acima_do_teto`. O painel mostra o motivo de cada conta que não pode ser escolhida (`motivoNaLista`) e a nota de que a
  conta passou do teto e só sai à mão;
- conta preferida de cada computador (uma conta é preferida de um computador só): para ele vem antes das outras
  candidatas; com a troca automática ligada, ele volta para ela quando ela fica livre, depois da espera, menos se a
  conta atual foi pedida à mão (painel ou API), que fica até a próxima troca da regra; no rodízio ele fica nela; no
  limite, troca como qualquer outra. Para os outros computadores, enquanto o dono está ligado, ela vem depois das
  demais, e quem estiver com ela devolve e pega a melhor que sobrar (nunca uma reserva nem a preferida de um
  terceiro);
- mesma organização (0.15.0, `rvz_mesma_org`): depois da preferida, da reserva e da preferida de outro, a candidata da
  mesma organização da conta em uso vem antes, se tiver 30 pontos de folga até o gatilho de troca. O cache da conversa é
  da organização: medido em 07/11/2026, trocar para outra fez 67% das sessões abertas mandarem a conversa inteira de
  novo (17% na mesma organização), cerca de 11% do gasto de 48 h;
- o uso que decide (`rvz_pct_efetivo`, 0.15.0): o maior entre as janelas lidas há menos de 15 minutos (a renovada conta
  zero), nunca abaixo da última leitura de uma janela que ainda não renovou (o uso só cresce até o reset). Antes, com a
  leitura limitada pelo provedor, a semana cheia saía da conta e a conta aparecia em 0%;
- usar primeiro a conta que vai renovar (0.22.3, `aproveitar_vencer`, desligada de fábrica; prazo `aproveitar_horas`,
  12 a 168, 48 de fábrica; `rvz_vence_logo`, 0051): depois da preferida, da reserva e da preferida de outro, e antes da
  mesma organização, vem a candidata cuja semana renova dentro do prazo e está a 20 pontos ou mais do gatilho de troca
  (100 no modo limite) e do teto da semana dela, quando há; a que renova antes primeiro. O filtro não muda, só a
  ordem. Vale na conta do computador (inclusive no rodízio, antes do sorteio e do menor uso), nas trilhas e na sombra
  na busca até o aviso; o socorro (`rvz_socorro`, e a busca das trilhas e da sombra com teto acima do aviso) segue pela
  de mais folga. Sem nuvem, o agente faz a mesma ordem (`venceLogo` em `decisao.ts`), ligada por `reveza aproveitar`;
  com nuvem, a linha de comando recusa e o painel decide;
- grava a decisão em `atribuicao(computador_id, conta_id, motivo, versao)` e no `eventos`;
- sem nenhuma candidata, a conta fica e sai o alerta `sem_livre`, no máximo um por hora e por provedor. A conta reservada
  a um projeto que usa só as contas dele (`rvz_principal_pode`) não vai para a principal, mesmo com o projeto sem sessão:
  desde a 0070, o alerta do Claude conta as reservadas com 5 pontos de folga ou mais (`rvz_reservadas_com_folga`, os
  filtros da `rvz_socorro` menos o projeto, fora a que roda numa trilha), com o nome do projeto e o que fazer, em
  `dados.reservadas` e `dados.projetos`. Só o aviso mudou: quem libera a conta é a pessoa, no painel. Quando as conversas
  do próprio projeto é que estão na conta do computador (6b, "Conversa fora da trilha"), o texto manda fechar e abrir de
  novo o programa, e o nome vai em `dados.fora`;
- troca à mão guardada (0.28.1, migração 0071): a conta que saiu do projeto pode seguir uns minutos na trilha dele. O
  `painel_trocar_agora` recusava, com um texto falso, e o pedido se perdia. Agora, quando só a trilha DESTE computador
  segura a conta e ela não é mais de projeto (`rvz_reservada_a_projeto` falso), a função grava em `trocas_pedidas` (um por
  computador, vale 30 min, o novo substitui), audita `trocar_pendente` e devolve `{ok: false, erro, projeto, pendente:
  true, ate}`; o painel de antes mostra a recusa de sempre. As conferências e a troca moram em `rvz_conferir_troca` e
  `rvz_trocar_conferido`, as mesmas para o painel e para o cumprimento. O `rvz_cumprir_trocas_pedidas` roda dentro da
  `rvz_soltar_trilhas_paradas` (decisão de cada minuto e busca das trilhas), antes de qualquer escolha automática, confere
  tudo de novo e troca com o motivo "pedido pelo painel". Sai sem trocar, calado, quando quem pediu deixou de ser
  administrador, o computador foi revogado ou uma escolha à mão mais nova valeu; com o alerta `troca_pedida_saiu`
  (`porque`: `venceu` ou `recusada`) nos outros casos. Ele nunca espera trava (`skip locked` e
  `pg_try_advisory_xact_lock`, na ordem computadores, atribuição e decisão, com todos os computadores de uma vez):
  ocupado, solta o que pegou e fica para a próxima volta. A busca das trilhas o chama de novo depois de decidir cada uma,
  porque a trilha que passa para outra conta do projeto solta a de antes ali. A conta reservada a um projeto ligado segue recusada.
  **Limites conhecidos:** a `api_trocar` não guarda o pedido (quem chama repete); não há botão para cancelar o pedido (outra
  escolha à mão o substitui, e ele vence em 30 min); a conta na trilha de OUTRO computador segue recusada na hora.

**Sessões críticas (0.15.0).** A conta vale para o computador inteiro, então reservar uma conta não protege uma sessão:
quando o computador entra nela, todas gastam juntas. Com `criticas` ligada na config (gatilho `criticas_gatilho`, 50 a
95, 75 de fábrica), cada agente olha as contas (as mesmas que ele conhece da nuvem): sem nenhuma em atividade abaixo do
gatilho (pausada, sem login e sem o modelo do computador não contam; leitura velha vale pelo último número), as sessões
comuns esperam. O agente põe `criticas: { segurar, gatilho }` na resposta de `/api/ativa`, e o mod de cada sessão
recusa o prompt (`prompt.submit` com `drop`; os comandos de barra passam) e a ação (`tool.call` com `deny`, pedindo
para parar) da sessão comum. Na espera a sessão lê a ponte a cada 5 s; quando a espera acaba, a que foi parada no meio
recebe o pedido fixo de continuar. A crítica segue: marcada por `/reveza critica` (a marca fica no agente,
`sessoesCriticas`, e vale na sessão retomada; 30 dias sem uso, sai), por `reveza criticas marcar <sessão>` ou por
`REVEZA_CRITICA=1` no ambiente da sessão. Sessão noutra conta (o app de desktop) não espera, e com o agente fora do ar
ninguém espera. O começo e o fim da espera viram evento.

## 6b. Trilhas: cada empresa nas contas dela (0.18.0)

Desligado de fábrica. Liga por empresa, no painel (**Empresas**, editar, **Separar as contas desta empresa**), e só
vale nas sessões abertas pelo lançador do Reveza.

- **Nuvem (0038, 0039):** `empresas.separar` (falso de fábrica) e `atribuicao_trilhas(computador_id, empresa_id,
  conta_id, motivo, versao, decidido_em, pedida_em)`, uma conta por empresa separada em cada computador, com a conta
  única na tabela (a mesma conta nunca está em duas trilhas) e nunca a mesma da principal. `agente_trilhas(empresas)`
  decide e devolve as trilhas pedidas: contas marcadas para a empresa e, quando acabam, o transbordo dela (nenhum,
  qualquer ou as escolhidas); a trilha sem pedido há 10 min sai. A conta só de empresas separadas não vai para a
  principal (`rvz_principal_pode`), nem pelo painel. `agente_ola` diz se há alguma empresa separada (`trilhas`): sem
  nenhuma, o agente não pede nada.
- **Lançador** (`~/.reveza/lancador/claude`, macOS e Linux, fora do PATH): acha o assistente de verdade (pulando a
  própria pasta, ou `REVEZA_CLAUDE_REAL`), e só pergunta ao agente quando existe `~/.reveza/trilhas/ligadas` e o
  processo ainda não tem `REVEZA_TRILHA` nem `CLAUDE_SECURESTORAGE_CONFIG_DIR`. A pergunta (`reveza trilha --cwd --pid`,
  até 20 s) devolve a pasta da trilha; o lançador exporta `CLAUDE_SECURESTORAGE_CONFIG_DIR` e `REVEZA_TRILHA` e roda o
  assistente. Sem resposta, sem empresa ou sem conta para ela, a sessão abre na principal (sem conta, o agente grava
  um aviso). Para usar: apontar o programa que abre o assistente para o lançador (no terminal, PATH ou alias; no
  OpenBot, `OPENBOT_CLAUDE_PATH`). Windows: sem lançador nesta versão.
- **Agente** (`agente/src/trilhas.ts`): classifica a pasta com as regras da nuvem (a mesma do painel), pede a trilha,
  põe o login da conta na pasta da trilha (`trocarTrilha`, com as mesmas travas da troca principal e a posse de uso
  na nuvem) e devolve ao cofre o login renovado quando a conta sai da trilha. A sessão da trilha manda `trilha` na
  medida e no limite (o mod lê `REVEZA_TRILHA`): o limite enche a conta da trilha, a nuvem escolhe outra, e a sessão
  parada continua na conta nova pela retomada da própria trilha (a retomada da principal não pega item de trilha). O
  `oauthAccount` do `~/.claude.json` (o perfil mostrado pelo assistente) fica sempre o da principal.
- **Trilha que não serve mais (0.28.1, 0071):** a busca do agente traz toda trilha com processo vivo, com sessão na fila
  ou pedida há menos de 10 min. A trilha que ele deixou de pedir há 2 min e que não serve mais (projeto desligado, fora
  deste computador ou sem essa conta) solta ali, sem esperar os 10 min de silêncio da nuvem; fica de fora a trilha que
  outro projeto divide e a lista cheia (50). **Pendente, no agente:** ele segura a trilha por mais 10 min depois da última
  sessão mesmo quando a nuvem já desligou o projeto ou tirou a conta dele; por isso a soltura ainda leva de 12 a 20 min.
- **Conversa fora da trilha (0.28.1, 0070 e 0072):** o programa que abre sem o lançador (o computador reiniciou e ele
  abriu antes da configuração dele, ou já estava aberto quando o projeto foi ligado) roda as conversas do projeto na
  conta do computador, e as do projeto ficam paradas. A nuvem percebe pelo efeito: `rvz_fora_da_trilha` acha a conversa
  de pasta de projeto ligado que respondeu nos últimos 10 min na conta principal do computador (e depois de ela virar a
  principal), sem trilha do projeto, com conta do projeto livre (5 pontos de folga). A `vigiar()` avisa
  (`fora_da_trilha`), um por projeto e computador a cada 6 h, e nenhum nos 30 min depois de uma mudança no cadastro dos
  projetos. Os avisos `fora_da_trilha` e `troca_pedida_saiu` chegam aos canais de quem assina `sem_livre` e
  `troca_falhou` (função `alertas`, `assina`), sem evento novo na restrição `alertas_eventos_check`: uma reaplicação da
  0054 recusaria a lista nova. O webhook recebe só o nome que escolheu, ou todos com `*`. **Limites conhecidos:** com
  outra conversa do mesmo projeto na trilha, as de fora não aparecem; o projeto que não usa só as contas dele fica de
  fora (sem conta livre, o próprio lançador abre na do computador), e o Windows também (sem lançador); a leitura de
  `sessoes` é da tabela inteira, sem índice por `fim`, que encareceria cada gravação do agente (a tabela tem poucos MB
  em meses de uso; se crescer, medir de novo). Até a 0.28.1 o `doctor` conferia só a chave da configuração, não o
  ambiente do programa já aberto, para não trazer os segredos dele para dentro do agente; desde a 0.29.0, no Mac, o
  OpenBot é a exceção (abaixo), com o texto do ambiente descartado na hora.
- **O OpenBot depois do reinício (0.29.0, `agente/src/reabrir-openbot.ts`, só macOS, opção `reveza openbot ligar`,
  desligada de fábrica, em `~/.reveza/openbot/reabrir.json`):** o OpenBot só usa o lançador se o próprio processo nasce
  com `OPENBOT_CLAUDE_PATH`; o `launchctl setenv` não dura entre reinícios e os itens de início abrem o OpenBot antes de
  quem a põe. Com a opção ligada, o agente roda um passo logo ao subir (antes de peças, nuvem e cofre, que levam uns
  46 s no Mac recém-ligado) e depois a cada 15 s nos primeiros 15 min do Mac e a cada 60 s no resto: põe a chave no
  launchd quando falta ou difere e, se o OpenBot aberto está sem ela, fecha (SIGTERM, espera até 60 s, nunca força) e
  abre de novo com `open -g -b app.openbot.desktop --env OPENBOT_CLAUDE_PATH=<lançador>`. **Regra central:** nunca fechar
  um OpenBot que pode estar trabalhando, nem duas vezes no mesmo boot; na dúvida, não fecha e avisa uma vez por boot e
  processo (`aviso.json`). Só fecha com tudo isto, conferido duas vezes com 3 s entre elas: OpenBot aberto há 300 s ou
  menos, Mac ligado há 600 s ou menos, nenhum processo abaixo dele fora do app (tirando o `caffeinate`), o último
  evento do banco dele (`orchestration_events`, fora de `provider-history.*`, lido com `sqlite3 -readonly`) anterior à
  abertura (folga de 5 s) e o mesmo na segunda leitura; leitura que falha vale "não fecha". O "uma vez por boot" é a
  marca `~/.reveza/openbot/cedo-<8 primeiros do kern.bootsessionuuid>`, criada com `O_CREAT|O_EXCL`, a mesma que o
  roteiro de reabertura que já existia neste cenário respeita: quem cria fecha, quem acha só confere. A fase
  (`fase.json`: fechando, nao_fechou, abrindo, feito) deixa o próximo passo, ou o agente religado, abrir o OpenBot que
  ficou fechado, por até 600 s no mesmo boot; depois disso, OpenBot fechado é escolha de quem usa. Do ambiente do
  processo (`ps eww`) só sai sim ou não para a chave: o texto não vai a log, erro nem painel. O `doctor` e a Saúde
  mostram `openbot-chave` só para quem tem a opção ligada ou a chave no launchd, com o OpenBot aberto. **Limites
  aceitos:** uma rotina do OpenBot marcada para os segundos em que ele está fechado pode não rodar naquela vez; com o
  OpenBot aberto há mais de 5 min, o aviso pede para fechar e abrir à mão numa hora calma; `servico remover` desliga a
  opção junto (sem o agente, ninguém reabre). Windows e Linux: nada (sem lançador no Windows; no Linux o OpenBot não
  tem o mesmo início).
- **Limites:** sessão já aberta não muda de trilha; o login de servidor MCP (`mcpOAuth`) mora com a credencial, então
  cada trilha pede de novo o login desses servidores; renovação e retomada sem tela tiram as duas variáveis do
  ambiente herdado antes de pôr as da trilha.

## 6c. Projetos e o modo de cada unidade (0.19.0)

- **Projeto** é uma linha de `empresas` com `pai` (0040); projeto não tem projeto e não muda de empresa; o nome é único
  dentro da mesma empresa. **Unidade** (a que decide a sessão, `rvz_unidade_de`) é a empresa, ou o projeto com contas
  marcadas ou modo `desligado`/`ligado` próprio; o projeto sem nada próprio é parte da empresa (a mesma trilha e o
  mesmo login). A **unidade em teste** (`rvz_unidade_teste`) conta também o projeto com modo `sombra`. `rvz_modo_de`
  (o modo que o painel mostra), `rvz_modo_real`, `rvz_marcada` e `rvz_nome_unidade` (0041) completam a nuvem;
  `modoDe`, `nomeUnidade` e `ordenarUnidades` no painel.
- **Modo:** `desligado` (de fábrica), `sombra` ou `ligado`. Na empresa, `separar` continua igual a "modo ligado" (o
  `painel_empresa` grava os dois juntos), então o `agente_ola` da 0039 segue certo sem ser reescrito. No projeto,
  `modo` null segue a empresa. `herdar_transbordo` (projeto): cheias as contas dele, as da empresa e depois o
  transbordo dela. **Sombra nunca muda sessão:** `rvz_modo_real` só devolve `ligado` ou `desligado`; a empresa em
  sombra vale `desligado` e o projeto em sombra (ou null) vale o modo real da empresa.
- **Revezamento global** é simplesmente "nenhuma unidade ligada nem em teste": não existe chave mestra a mais.
- **Classificação:** `agente_empresas` devolve as unidades ligadas e as regras de duas origens: das unidades ligadas e
  das unidades que tiram pasta de uma empresa ligada (`rvz_tira_da_empresa`: projeto que é unidade, não ligado, numa
  árvore com unidade ligada). A regra de empresa de cima desligada não vai (como na 0.18.0, ela não tira pasta de
  ninguém). O agente 0.19.0 escolhe a regra que vence entre as recebidas (a mesma regra do painel e de
  `rvz_classificar`) e só depois olha se a unidade está na lista; fora dela, a sessão fica na conta do computador.
  Assim um projeto desligado dentro de uma empresa ligada volta ao revezamento de todas as contas.
- **Portão de versão:** o agente 0.18.0 descarta as regras de unidade fora da lista antes de escolher, e a pasta de
  um projeto desligado cairia na empresa ligada. `agente_empresas` lê `computadores.versao` (`rvz_versao_agente`; o
  que não casa conta como anterior) e, para agente antes da 0.19.0, tira da lista a unidade ligada U quando existe
  uma unidade X que tira pasta (`rvz_tira_da_empresa`) na mesma árvore, ou em outra árvore com regra que pode cruzar
  com a de U (`rvz_regras_cruzam`: regra por nome de pasta ou por título cruza sempre; por caminho, quando um contém o
  outro, com a barra como fronteira). Lá a empresa fica como antes de ligar; a trilha que já existia sai pelo caminho
  de sempre (sem pedido há 10 min). O painel lista os computadores atrás e o que não vale neles
  (`empresasForaNoAntigo`, a mesma conta).
- **Regras vencidas:** sem resposta da nuvem, o agente que segue rodando usa as últimas regras que recebeu (só em
  memória); passados `EMPRESAS_VENCIDAS_S` (600 s), a resposta ao lançador leva `vencida: true` e o registro avisa uma
  vez por janela. Não cai para "sem empresa" só porque a nuvem demorou. Se o agente reiniciar com a nuvem fora do
  ar, ele começa sem regras e as sessões novas ficam na conta do computador até a primeira leitura.
- **Sombra:** `rvz_rodar_sombra` (agenda `reveza-sombra`, 0042, de minuto em minuto, sob a trava 778805) decide, para
  cada computador e unidade em teste (`rvz_unidade_teste`) em modo `sombra` e não ligada de verdade, com sessão nos
  últimos 10 min, a conta que a trilha usaria (`rvz_escolher_sombra`, as candidatas da trilha sem a principal impedir)
  e grava em `trilhas_sombra` com a conta em uso de verdade e as trocas que teria feito. Não toca posse, atribuição
  nem login; cada mudança é um evento `info`. A linha parada há 10 min sai.

## 6d. Cadastro operacional (0.20.0)

A tela Empresas (menu Operação) é o cadastro: computador, empresa, projetos dentro dela e a conta de cada um. Os números
por empresa foram para a tela de Uso. Salvar chama `painel_unidades` com a lista de passos (cada um é um
`painel_unidade`, que confere tudo antes de gravar nome, modo, contas e pastas). A lista é uma transação: uma recusa
desfaz os passos anteriores, e o projeto novo acha a empresa nova pelo `ref` provisório.

Desde a 0.21.1, depois da gravação confirmada, o painel só libera a edição após uma leitura iniciada depois dela. Se a
leitura falhar, mantém o rascunho bloqueado e permite tentar somente a leitura. Se a resposta da gravação for incerta
(sem resposta do banco), a edição não volta nesta aba: a escrita pode ainda estar em curso, e uma leitura que chegasse
antes dela mostraria o cadastro velho, a partir do qual a segunda gravação apagaria o que a primeira escreveu. A tela
diz isso e oferece só o botão Recarregar a página, para conferir o cadastro. Os IDs provisórios dos projetos criados
são substituídos pelos IDs devolvidos na resposta confirmada.

Recusa comprovada é diferente de resultado incerto: um erro com código do próprio banco (SQLSTATE, como o `P0001` de
uma função que levanta exceção, ou um código do PostgREST) prova que a transação foi desfeita, e aí o rascunho volta a
ser editável na hora. Sem código do banco (queda de rede, 502, 504) não há prova de recusa, e vale o bloqueio acima. O
`PGRST001` também conta como incerto: é a conexão com o banco que caiu no meio do pedido, e a gravação pode ter
terminado.

A trava é da aba, e não da tela: fica presa à fonte de dados (`painel/src/dados/gravacao.ts`), que nasce de novo só
quando a página recarrega. Trocar de seção monta a tela de novo sem recarregar, e o Alocar da tela Contas grava o mesmo
cadastro; por isso toda gravação do cadastro passa por `gravarCadastro` (e o apagar de projeto por `apagarNoCadastro`,
a mesma trava). Com o resultado incerto, ela recusa antes de
ir à nuvem, também depois de sair da tela e voltar. Com uma gravação ainda sem resposta, recusa a segunda
(`gravacao_em_curso`), e a tela montada no meio dela espera a resposta e uma leitura nova antes de liberar a edição.

**A revisão conferida no banco (0048, 0.21.2).** A trava da aba não alcança outra aba, outro computador nem uma
gravação perdida que termina depois da recarga. Por isso o banco confere: a `painel_cadastro_revisao` (membro) devolve
a revisão, um sha256 do conteúdo das quatro tabelas que o cadastro grava (`empresas`, `conta_empresas`,
`pastas_empresa`, `empresa_computadores`); o painel a lê ANTES das tabelas e a manda ao gravar. As duas gravações da
tela passam pelo mesmo caminho privado, `rvz_cadastro_seguro`: `painel_unidades_seguro` (salvar) e
`painel_empresa_apagar_seguro` (apagar projeto), as duas só para admin. Ele guarda a operação (UUID do painel) em
`cadastro_operacoes` (sem acesso pelo PostgREST), tranca as quatro tabelas em `share row exclusive`, que conflita com
qualquer escrita nelas, e só então compara a revisão: diferente, devolve "o cadastro mudou; atualize antes de salvar"
(`cadastro_mudou` no painel) sem mudar nada; igual, roda o passo de sempre (`painel_unidades` ou
`painel_empresa_apagar`). A mesma operação repetida devolve o resultado guardado; com outro pedido, outro tipo ou outra
pessoa, "operação já usada". Na tela, apagar um projeto salvo fica bloqueado enquanto houver mudança sem salvar
(apagaria por baixo do rascunho), e depois de uma recusa por leitura velha o Salvar espera o Descartar. Nuvem sem a
0048: o painel lê sem revisão e grava pelas funções antigas. Painel aberto de versão anterior grava pelas antigas até
recarregar; a revisão dele não existe, mas a tranca do caminho novo espera por ele.

O resultado guardado serve por minutos (a mesma gravação repetida). Desde a 0.34.7, a tarefa `reveza-limpeza-cadastro` (0081, só no
Supabase, 04:47 UTC) chama a `rvz_limpar_cadastro_operacoes` (0080) e apaga, só desta tabela, as gravações terminadas há mais de 90 dias. A
sem fim fica. Ninguém de fora chama a função.

Limites conhecidos: a revisão resume o conteúdo, então uma mudança e a volta exata dela entre a leitura da revisão e a
das tabelas (frações de segundo) passariam (um contador por gatilho resolveria).

Desde a 0.31.0 (0075): o apagar tranca as linhas do projeto e dos de dentro antes de olhar se há trilha aberta.
Quem abre uma trilha precisa da linha do projeto: ou entra antes, e o apagar recusa, ou espera, e já não acha o projeto
(antes, a sessão aberta no mesmo instante perdia a trilha pela cascata).

- **Só as contas dela (`empresas.so_contas_dela`, 0043):** nasce falso, e a tela nova grava verdadeiro. Unidade assim
  (estrita) não usa transbordo (`rvz_serve_trilha`), e a conta marcada para ela, com a unidade ligada, não fica na
  principal de nenhum computador (`rvz_principal_pode`). Quem não salvou pela tela nova segue como na 0.19.
- **Uma conta em várias empresas:** a tabela `atribuicao_trilhas` guarda a conta em uma trilha só, porque o login gira.
  No mesmo computador, as unidades ligadas e estritas com o mesmo conjunto de contas dividem uma trilha
  (`rvz_trilha_de`: a que já tem conta ali, senão a mais antiga). `agente_empresas` manda ao agente só a representante e
  aponta as regras das outras para ela. Em computadores diferentes, a conta segue indo a um por vez.
- **Pasta por computador (`pastas_empresa.computador_id`, 0043):** null vale em todos. A chave passa a ser tipo, padrão
  e computador. A regra de um computador ganha, no empate, da que vale em todos. `painel_unidade` recusa a pasta que já é
  de outra unidade no mesmo computador, ou quando um dos lados vale em todos.
- **Sem conta livre:** `Trilhas.pedir` devolve `bloqueio` para a unidade estrita e `reveza trilha` escreve o motivo e
  sai 3. Até a 0.20.2 o lançador não abria a conversa (saída 78). Desde a 0.21.0 (plano B) ele espera a conta do projeto:
  pergunta de novo (`reveza trilha --de-novo`) a cada 15 s por até 720 s e só então sai 78; `REVEZA_ESPERA_S=0` volta ao
  antigo. Na pergunta de novo, só resposta positiva e explícita tira da espera: a trilha conferida (saída 0, duas linhas)
  ou a conta em uso com a trava confirmada pela nuvem (saída 5, quando o agente manda `certa`); sem resposta, erro ou
  principal sem certeza saem 4 e a espera segue. A trava pedida na pergunta de novo entra em `travaPedida` antes da
  chamada, e as chamadas a `agente_segurar_principal` vão uma por vez (a que não volta segura a próxima até 20 s), porque a
  nuvem guarda a última lista que chega. A pergunta usa a pasta física (`realpath`), o instalador troca o lançador por
  rename (quem espera não lê um arquivo pela metade), e o comando que não conversa (`COMANDOS_SEM_CONVERSA`: `--version`,
  `doctor`, `mcp`, `accept-program` e afins) pergunta sem o processo e nunca espera; `auth` e `setup-token`
  (`COMANDOS_DE_CONTA`) nem perguntam e abrem fora da trilha (quem já nasceu numa trilha segue nela, como todo comando,
  pela marca `REVEZA_TRILHA` no ambiente). Desde a 0.33.7 o lançador pula `--verbose` e `--dangerously-skip-permissions`
  antes do comando (`OPCOES_ANTES_DO_COMANDO`), menos para `kill`, `logs`, `rm` e `stop`, que o Claude Code só aceita como
  primeira palavra; qualquer outra opção antes faz do resto uma conversa, o lado seguro. Seguem conversa o `plugin eval` e o
  `auto-mode critique`, que chamam o modelo (`DUAS_PALAVRAS_COM_CONVERSA`), e o comando com `--bg` ou `--tmux`
  (`OPCOES_QUE_CONVERSAM`), que o Claude Code abre como sessão. Dois testes comparam as listas com
  o Claude Code instalado: comando novo na ajuda sem lista, e palavra das listas que deixou de ser comando (como `config`,
  que virou o texto de um pedido). Na primeira pergunta, o agente que não responde leva mais 2 tentativas; seguindo assim, a
  sessão abre na conta em uso, com aviso, como antes. No modo sombra nada é barrado. Sem a primeira leitura da nuvem, a
  pasta não tem empresa conhecida e o assistente abre normal.
- **Conta esgotada (0.21.0):** `decisao.esgotada` é o teste do `painel_trocar_agora`: uma janela que decide em 100% ou
  mais, sem ter renovado (reset no futuro ou desconhecido). A conta em uso esgotada não serve à sessão nova de projeto
  (`Trilhas.principalServe`, na primeira pergunta, na de novo e na retomada): a sessão espera. Quem já segura a conta em
  uso segue segurando (`naPrincipal` usa `ativaServe`, sem o teste), porque trocar levaria a sessão aberta junto. `reveza
  trocar` (sem nuvem ou com `--local`) recusa a conta esgotada. A troca pela API, a trilha nova sem conta abaixo de 100
  e a trilha que já tem uma conta esgotada (ela é devolvida sem o teste) ficam para a 0.21.1.
- **Quem segura a conta em uso (revisão da 0.21.0):** o processo fica em `pidsPrincipal` só quando a resposta desta
  pergunta o pôs lá (a principal com a trava). A mesma pergunta pode chegar de novo (a resposta que passa dos 20 s da
  ponte se perde e o lançador repete): a resposta seguinte que abre na trilha, espera ou abre sem trava o solta
  (`Trilhas.pedir`, por `largarPrincipal`). O comando que não conversa vai com `--sem-conversa` e sem o processo:
  `Trilhas.semConversa` responde pela trilha que já tem conta que vale, ou pela principal, sem busca, trava nem gravação.
- **Retomada (`Trilhas.retomada`):** a regra vale pela pasta, mesmo para a sessão que parou no login da principal. Ela
  volta na trilha, na principal se a conta em uso é da unidade (o processo entra na trava) ou espera na fila, e a fila
  mantém a trilha pedida. Depois de religar, sem as regras lidas, a retomada espera.
- **Conta que saiu da lista:** `rvz_decidir_trilha` troca por outra da lista; sem outra, a trilha mantém a conta até as
  sessões abertas fecharem, e o agente não deixa sessão nova entrar nela.
- **Listas em parte iguais:** `rvz_candidatas_trilha` prefere a conta de que menos outras unidades estritas dependem.
  Quando a representante de uma trilha dividida muda, a unidade nova espera a trilha antiga soltar.
- **Quem dividiu a trilha (`atribuicao_trilhas.unidades`, 0043):** `rvz_lembrar_divisao` anota as unidades mandadas para a
  trilha antes de o computador receber as regras. Até a trilha soltar, ela só troca para uma conta que sirva a todas
  (`rvz_dividem_trilha`), porque pode haver sessão de qualquer uma nesse login. Unidade que só tem a mesma conta na
  lista, sem ter dividido a trilha, não segura nada.
- **Sessão sem tela na fila:** a retomada dentro da trilha entra nos processos dela, e a espera pela conta da unidade
  respeita o mesmo prazo da fila (2 h, 6 h no OpenBot). Passado o prazo, a sessão não reabre sozinha e o painel avisa.
- **Portão de versão:** `painel_unidade` recusa ligar enquanto houver computador não revogado, visto nas últimas 24 h,
  abaixo da 0.20.0, porque ele ignoraria a marca de estrita.
- **Sessão na conta da principal (`atribuicao.segura_ate` e `segura_unidades`, 0043):** quando a conta da unidade estrita
  está na principal, a sessão abre nesse login. O agente guarda o processo em `pidsPrincipal` e avisa a nuvem
  (`agente_segurar_principal`), que segura a conta por 3 min, renovados a cada busca enquanto o processo vive.
  Enquanto `rvz_principal_segura` for verdadeira, `decidir` não tira a conta; cheia, as sessões do computador esperam e
  sai um alerta `principal_segura` por hora. Troca pelo painel, pela API ou com `--local` é recusada, a preferida fica
  guardada sem entrar, e remover a conta é recusado ou adiado. A conta pausada ou sem login também fica até a sessão
  fechar, com alerta. O agente só abre a sessão depois que a nuvem confirma a unidade; sem resposta dela, nenhuma troca
  chega ao computador.
- **Quando a trava falha de lado:** a retomada pede a trava (`Trilhas.confirmarTrava`) e só abre o processo com a
  confirmação da conta em uso; se a nuvem não responde em 3 s, a sessão nova é recusada. Com a trava vencida (computador
  que dormiu), `aplicarAtribuicao` mantém a conta em uso enquanto a nuvem deixar. O agente guarda a hora de início de cada
  processo (`iniciosPrincipal`), para um número reaproveitado depois de religar não prender a conta, e as contas da
  unidade (`contasPrincipal`), para a unidade que deixou de ser representante seguir protegida. Quando a nuvem responde
  sobre a conta que está mesmo em uso e a unidade não volta na lista, os processos deixam de prender a conta.
- **Depois de religar:** as últimas regras lidas ficam em `estado.regrasEmpresas` e valem até a nuvem responder. O pedido
  do lançador fecha em até 18 s, abaixo dos 20 s da ponte.
- **Alcance:** a separação vale para o que abre pelo lançador `~/.reveza/lancador/claude`. Programa que chama o assistente
  por outro caminho não passa por ela.

## 6e. Projeto por computador (0.20.1)

A tela Empresas virou Projetos (rota `/projetos`; `/empresas` continua abrindo), e o nível de dentro virou subprojeto. No
banco e no código o nome segue `empresa`: renomear tabela em produção seria risco sem ganho para quem usa.

- **Onde roda (`empresas.em_todos_computadores` e `empresa_computadores`, 0045):** verdadeiro vale em todos, como antes;
  falso vale só nos computadores da tabela. O subprojeto segue o projeto (`rvz_roda_em` olha a raiz). A 0045 preenche uma
  vez só: o projeto que tinha todas as pastas presas a computadores passa a rodar nesses, e os outros ficam em todos.
  Rodar de novo não desfaz a escolha de ninguém.
- **Filtro na nuvem (0046):** `rvz_classificar`, `agente_empresas`, `rvz_trilha_de`, `rvz_lembrar_divisao` e
  `rvz_nome_trilha` ignoram o projeto que não roda no computador. O agente antigo já recebe a lista filtrada.
- **Trilha:** `rvz_decidir_trilha` só abre trilha nova onde o projeto roda. A que já existe segue até as sessões fecharem.
- **Principal:** `rvz_de_outro_computador(conta, pc)` diz se a conta é de um projeto ligado e estrito que não roda ali.
  Em `decidir`, sem candidata comum, a principal vai para uma conta de um projeto daqui; sem nenhuma, fica e sai o alerta
  `principal_de_outro`, uma vez por hora por computador. Não há troca cruzada direta: o agente pega a posse da conta nova
  antes de soltar a antiga, então dois computadores, cada um querendo a conta do outro, ficariam tentando para sempre.
- **Cadastro:** `painel_unidade` aceita `computadores` só no projeto (null: todos; lista: só nesses; lista vazia é
  recusada). Computador novo na lista precisa existir e não estar revogado; o que já estava e foi removido não impede
  salvar. O portão de versão olha só os computadores em que o projeto roda.
- **Painel:** cada aba de computador lista os projetos que rodam nele (`rodaNoComputador`); projeto sem nenhum computador
  ativo aparece em todas, para não sumir. A escolha só vai à nuvem quando muda, para não desfazer a de outra pessoa. A
  lista de contas mostra o estado, os limites e onde cada conta está (`ondeEsta`), e avisa quem sai dela ao salvar
  (`saemDaConta`). Com a nuvem sem a 0045, a tela esconde a escolha e não manda o campo.
- **Limite:** a regra de pasta que vale em todos os computadores ainda colide com a de outro projeto, mesmo em
  computadores diferentes. Prenda a regra ao computador.

## 6f. Conta parada cede ao computador no limite (0.21.1)

A conta atribuída a um computador ficava com ele mesmo parado: `rvz_candidatas` não oferece conta atribuída a outro
computador. Com várias contas cheias, o computador que trabalhava batia o limite e esperava a própria conta renovar,
enquanto outro computador, ligado e parado, segurava uma conta com folga. A 0047 resolve dentro da `decidir`, no ramo
"cheia ou bateu o limite" sem candidata, antes do alerta `sem_livre`:

- **Quem pede (`rvz_pede_conta`):** a conta em uso está cheia, ou acima do gatilho e passada a espera entre trocas (a
  falta do modelo da sessão, que chega com limite pela `agente_sem_modelo`, não basta), e ele bateu o limite agora,
  bateu nessa conta depois de recebê-la (nas últimas 5 h: a sessão parada no limite espera a conta renovar, e a
  retomada a continua na conta nova; o evento `limite` com motivo `sem_modelo` não conta) ou tem sessão que usou essa
  conta com atividade nos últimos 15 min (sessão só de trilha não conta). Dois computadores parados não trocam entre
  si.
- **O doador (`rvz_pode_doar`):** outro computador ligado (visto há menos de 2 min) há mais de 60 min
  (`computadores.ligado_desde`, marcada pelo gatilho `computadores_ligado_desde` quando ele é visto pela primeira vez ou
  de novo depois de mais de 5 min fora; vazia, de antes da 0047, conta como ligado há tempo), com a conta há mais de 30 min,
  motivo que não é pedido à mão, sem sessão de projeto segurando a principal, sem atividade nem limite em 60 min
  (`rvz_computador_ativo`), que não pede conta ele mesmo (quem bateu o limite nessa conta nas últimas 5 h também espera
  por ela, mesmo logo depois que ela renova e as leituras ainda não mudaram) e com o uso da conta parado (`rvz_uso_parado`: 2 leituras ou mais em 60 min, a janela de 5 h
  igual). A conta dele precisa servir a quem pede (`rvz_serve_principal`, os filtros da `rvz_candidatas` menos posse e
  atribuição). Entre vários, a conta com mais folga.
- **A conta do meio (`rvz_conta_do_meio`):** sem dono, sem posse de outro computador, com cofre, leitura recente (login
  bom), não pausada, que a principal pode usar, dentro da agenda e do teto da semana, com o modelo no doador; a
  preferida de outro computador ligado por último (o doador parado não a devolveria), e a mais cheia primeiro. O doador
  vai para ela e quem pede recebe a dele,
  que chega quando o doador soltar a posse (o caminho da troca entre computadores pelo painel). Sem conta do meio, nada
  muda: a troca direta entre os dois travaria (6e).
- **Sem impasse:** as travas seguem a ordem da `decidir` e nenhuma espera: primeiro as linhas do doador (computador e
  atribuição, `for update of a, q skip locked`), depois a trava das trocas (`pg_try_advisory_xact_lock(778801)`), só
  quando há doador e conta do meio (a conta do meio é lida de novo com a trava). Sem doador, nenhuma trava fica presa até
  o fim da decisão. A `decidir` do doador começa pela linha do computador dele e espera esta terminar. Quem não conseguiu tenta de novo pelo cron, no minuto seguinte, sem o alerta
  `sem_livre`: a `rvz_ceder_parada` devolve nulo com a trava ocupada ou quando a lista travada saiu menor que a
  contagem dos doadores (um ficou de fora porque outra decisão segurava a linha dele).
- **Sem volta:** o computador que cedeu (motivo "parado: cedeu a conta a um computador no limite"), enquanto não pede
  conta (`rvz_pede_conta`), não troca pela regra (limiar, volta à preferida, devolução da preferida de outro, rodízio)
  nem gera o aviso de 90%; pausar a conta, perder o login e a troca à mão seguem valendo. Quando volta a trabalhar e
  bate o limite nessa conta, troca pelo caminho normal, e esse limite vale por 5 h.
- **Fora da regra:** computador fora do ar (o agente dele não está lá para soltar a posse, e voltar com o login antigo
  giraria o token; desde a 0.32.0 há uma regra própria para ele, desligada de fábrica, seção 6l), conta escolhida à mão
  e a troca automática desligada.
- **Limites:** "parado" vem do que a nuvem vê: a última linha de cada sessão e as leituras de uso. Uma sessão que espera
  mais de 60 min sem escrever nada (uma tarefa de fundo longa) parece parada; ela segue na conta do meio e, se bater o
  limite, troca pelo caminho normal. Resolver de vez pede um sinal de sessão viva do agente. Se o agente do doador não
  conseguir instalar a conta do meio, ele segue com a conta que ia ceder e a segura (0.31.0, seção 5): quem pediu espera,
  e a troca é tentada de novo. Até a 0.30.1, a posse dela vencia em 2 min com as sessões de lá ainda no login.

## 6g. Projeto pelas pastas da barra do OpenBot (0.22.0)

O OpenBot organiza os agentes em pastas na barra lateral, com subpastas. A regra `secao` põe num projeto as conversas
dos agentes de uma pasta e das de dentro, num computador. Regra central: nenhuma conversa muda de projeto sem que alguém
tenha escolhido uma pasta do OpenBot, e uma leitura da barra que falha nunca tira um agente do projeto em que estava.

- **Leitura (agente, só macOS, só leitura):** `openbot-sidebar-layout-v1.json`, ao lado do `openbot.db` (`sections` com
  id, nome e pai; `agentAssignments` com a pasta de cada agente). Para cada agente, a cadeia de ids da raiz até a pasta
  dele (até 10 níveis), mandada em `agente_relatar_agentes` (`secoes`); a lista das pastas vai por
  `agente_relatar_secoes`, para o painel mostrar o nome. Agentes na mesma pasta de trabalho ficam com a parte comum das
  cadeias, porque a conversa é de todos eles.
- **Nuvem (0049 só acrescenta; 0050 só funções):** `agentes_openbot.secoes` (vazia por padrão), `secoes_openbot` (RLS,
  leitura para membro, escrita só pela função, só no computador autenticado) e o tipo `secao` em `pastas_empresa`
  (padrão = id da pasta; exige computador, porque o id é do OpenBot daquele computador). `secoes` null no relato (a
  barra não foi lida agora) mantém a cadeia que estava. `rvz_classificar`, `agente_empresas` e `painel_unidade`
  conhecem o tipo, com portão de versão: computador antes da 0.22.0 não recebe a regra e a nuvem não a aplica a ele.
- **Precedência (igual em `trilhas.ts`, na nuvem e no painel):** para a pasta de trabalho do agente que contém a
  conversa (comprimento L), caminho exato ou mais fundo (L ou mais) > nome de pasta (L menos 0,25) > pasta do OpenBot
  (L menos 0,49, mais 0,01 por nível, até 9; a mais funda ganha) > título (L menos 0,5) > caminho de uma pasta acima.
  Sem agente que contenha a conversa, a regra não vale. Sem regra `secao`, o resultado é o de antes (tabela comum
  `casos-pasta-openbot.json`).
- **Barra sem leitura (`OpenBotLocal`):** a última barra boa fica em `~/.reveza/openbot-barra.json` (0600, gravada só
  quando muda; estragada vale como ausente), e o agente começa por ela ao ligar. Barra ilegível agora: só os agentes
  fora da última leitura boa ficam sem pastas (null). Arquivo ausente com pastas na última boa: ela vale, "velha", sem
  prazo (o `reveza doctor` avisa); sem pastas guardadas, barra vazia na hora. Relógio único `barraFalhaHaMs` (desde a
  primeira leitura ruim depois da boa, ou desde ligar). Nova leitura em 30 s só nos primeiros 10 min de falha.
- **Conversa incerta (`criarClassificadorComIncerto`):** um agente que contém a conversa está sem pastas conhecidas,
  nenhuma regra mais forte que a pasta do OpenBot decide, e o resultado é um projeto estrito ou alguma regra `secao` é
  de projeto estrito. A conversa espera enquanto o relógio está abaixo de
  `BARRA_ESPERA_S` (180 s); depois abre pelas outras regras, com o evento de aviso uma vez por hora. A retomada depois do
  limite espera do mesmo jeito.
- **Painel:** no editor, por computador, a lista das pastas com o caminho e os agentes de cada uma (`lib/secoes.ts`,
  `PastasOpenBot`), só para o computador onde o projeto roda, na 0.22.0 ou mais nova e com a nuvem na 0049; a pasta que
  está em outro projeto no mesmo computador aparece desabilitada; a regra cuja pasta sumiu aparece marcada, para tirar.
- **Limites conhecidos:** a espera pode segurar até 3 min uma conversa cujo projeto não mudaria com a pasta; o OpenBot
  pode passar a gravar a barra em outro arquivo, e o Reveza leria a antiga como boa; agente cuja pasta de trabalho é a
  pasta pessoal contém toda sessão no classificador; a lista dos agentes que falha desde ligar não fica guardada. Fora do
  macOS, nada muda.

## 6h. Checagem antes de ligar um projeto (0.22.1)

Só o painel (`painel/src/lib/checagem.ts`, `checarLigar`, chamada no Salvar de `secoes/empresas.tsx`). Regra central:
ligar um projeto que não teria como rodar nunca passa calado. A nuvem segue com a recusa dela (computador abaixo da
0.20.0); esta é mais exigente, e só na hora de ligar.

- **O que é checado:** cada unidade ligada no rascunho que estava desligada, em teste ou não existia (contas e
  computadores), e cada unidade que já estava ligada, só nos computadores que entraram no "Roda em" dela (só
  computadores). Projeto já ligado que perde contas não é checado de novo.
- **Onde roda:** os computadores ativos do "Roda em" da empresa (o projeto usa os dela), como `rvz_roda_em`: todos,
  ou só os escolhidos que não foram removidos; escolha só com computadores removidos não roda em lugar nenhum.
- **Recusa (não grava, a barra diz o motivo):** nenhuma conta do projeto pode rodar (saindo, sem login, pausada ou
  removida; esgotada não recusa, ela volta sozinha), ou computador visto nas últimas 24 horas abaixo da 0.21.0 (antes
  dela o agente falha a conversa em vez de esperar), ou "Roda em" só com computadores removidos (não roda em lugar
  nenhum, e a nuvem tira as contas dele de todos os computadores). A recusa que a empresa já deu (o computador atrasado
  ou o "Roda em" sem computador) não se repete nos projetos dela, e a barra diz que nada foi gravado. Projeto cuja
  empresa não veio na leitura tem só a checagem de contas. Projeto novo numa empresa já ligada passa pela mesma
  checagem de quem liga, porque nasce ligado.
- **Relatório antes de salvar (não recusa):** computador visto nas últimas 24 horas cuja conta atual não é do projeto
  (as conversas do projeto ali passam para uma conta dele) e todas as contas que podem rodar esgotadas (as conversas
  esperam). Conta só perto do limite não entra: a nuvem escolhe conta abaixo de 100%.
- **Leitura:** contas e computadores da última leitura completa (a seção só monta com ela, e a leitura que falha não
  troca o estado por uma lista vazia); o Salvar repete a conta na hora do clique.
- **Limites conhecidos:** a checagem olha todos os computadores do "Roda em", mesmo onde o projeto não tem pasta nem
  regra, e não confere o computador que já estava no "Roda em" quando o projeto ganha regra nele; é uma aproximação da
  `rvz_candidatas_trilha` (não vê posse ou atribuição de outro computador, leitura de uso velha, cofre, agenda nem teto
  da semana); a contagem por conversa fica fora.

## 6i. Prioridade por projeto (0.22.4)

Regra central: a conta vale para o computador inteiro, então guardar folga para o que importa só funciona se a sessão
de menos importância esperar antes. Quem decide é o agente de cada computador; a nuvem só guarda a escolha.

- **Nuvem (0052):** `empresas.prioridade` (alta, normal, baixa; nula é normal no projeto e segue o de cima no
  subprojeto). `agente_prioridades()` (só computador) devolve os projetos que rodam nele com a prioridade já herdada e
  as regras de pasta de TODOS eles (a precedência, a regra mais específica vence, precisa das regras dos normais
  também); sem nenhum diferente de normal, tudo vazio. `painel_prioridade(empresa, prioridade)` (admin): a mesma não
  registra; auditoria `prioridade` e evento `info` com `prioridade_mudou`, sem `de`/`para` (no painel essas chaves são
  contas). Chave `prioridade_gatilho` (30 a 95, inteiro, 75) no `painel_config`. Não depende do modo do projeto nem do
  `separar`; a escolha de conta da nuvem e as trilhas não olham a prioridade.
- **Agente:** `agente/src/prioridade.ts`. `Prioridades` lê a lista a cada minuto, solta da busca (a chamada à nuvem não
  tem prazo próprio; a leitura em voo há mais de dois minutos é abandonada e a resposta atrasada dela não vale). Função
  ausente (nuvem antes da 0052): lista vazia e um registro; outro erro: vale a última lista. O classificador é o das
  trilhas (conversa incerta vale normal), com memória de até 1000 pastas. `esperaPorPrioridade` (pura): baixa espera
  sem folga abaixo de B (`prioridade_gatilho`) ou quando a normal esperaria; normal segue as críticas; alta nunca
  espera; a marca de crítica da sessão vence o projeto. `folgaAbaixo` é a mesma conta da `situacaoCriticas`.
- **Ponte:** `GET /api/ativa?sessao=&cwd=` (o mod manda a sessão e a pasta; a prova assina só `/api/ativa`, e a ponte
  corta a consulta antes de conferir, então agente antigo responde como antes). Consulta fora do formato (sessão do
  mod, pasta absoluta até 4096 sem controle) vale como sem consulta, nunca 400. A resposta leva
  `criticas: { segurar, gatilho, motivo: "prioridade" }` quando a sessão espera pela prioridade. Sem consulta, sem
  lista ou lista vazia: a resposta de antes, byte a byte. Um erro ao montar a espera volta à resposta de antes (com um
  registro), e a ponte responde 500 em vez de cair se a leitura lançar.
- **Mod:** `enderecoDaAtiva` monta a consulta (sem sessão ou pasta, pasta acima de 4096 ou consulta codificada acima
  de 8192: sem consulta). O `motivo` escolhe os textos da espera (`textos.prioridade`); a retomada é a mesma das
  críticas, e o aviso de volta segue o motivo da espera que acabou (a da prioridade também acaba quando o projeto deixa
  de ser baixa).
- **Painel:** `painel/src/lib/prioridade.ts` e `secoes/empresas.tsx`. A prioridade grava por `painel_prioridade`, só
  quando muda e DEPOIS do `painel_unidades_seguro` (a revisão do cadastro inclui a coluna). Cada prioridade grava
  sozinha: recusa depois de o cadastro ou de outra prioridade gravar relê a tela, sem rascunho com a revisão velha.
  Nuvem sem a 0052 (sondagem pela coluna, 42703): campo e cartão somem. Computador abaixo da 0.22.4 visto em 24 h: aviso.
- **No status (0.31.0):** com algum projeto baixa no computador, o `/api/estado` leva `prioridade: { segurar, gatilho }`,
  e o `/reveza` diz que esses projetos esperam, até que uso, e se a própria sessão é uma delas. Sem nenhum, o campo não
  vai; o mod novo com o agente antigo (ou o contrário) segue sem a linha.
- **Eventos:** `prioridade: segurando/liberadas` (só com projeto baixa no computador; a espera pelo gatilho das
  críticas tem o evento delas) e `prioridade_mudou`.
- **Limites conhecidos:** sessões de projeto separado leem `/api/trilha/ativa` e não esperam pela prioridade (o painel
  diz); `folgaAbaixo` conta todas as contas que o agente conhece, inclusive as das trilhas (já era assim nas críticas);
  `painel_prioridade` não confere a revisão (dois administradores ao mesmo tempo: vale a última). O `painel_unidade`
  (gravar um projeto) chama a `decidir` dos computadores cuja conta deixou de valer, e ela pode entregar a outro
  computador a conta que um pedido à mão logo depois queria (revisão da 0.27.0). Fica anotado, sem correção: essa
  `decidir` roda só onde a conta deixou de valer e, sem ela, a de minuto em minuto faria o mesmo; segurar a conta
  para o pedido à mão é transferir conta entre computadores (posse e cofre dos dois, conta do meio), outro desenho. O
  caminho de hoje: trocar antes a conta do computador que pegou a liberada e depois escolher.

## 6j. Segundo assistente: o agy (0.25.0)

Regra central: quem não usa o agy não sente nada, e o lado do Claude nunca escolhe, lê nem acha pelo e-mail uma conta
do agy. O guia de uso e o que foi provado estão em `docs/AGY.md`.

- **Uma lista só:** `estado.contas` (agente) e `public.contas` (nuvem) guardam as contas dos dois; `provedor` ausente
  ou `claude` é do Claude. A ativa, a próxima e os relógios do agy são campos próprios (`ativaAgy`, `proximaAgy`,
  `trocadaEmAgy`, `proximoRodizioAgyEm`). Separar as listas mudaria o formato do estado e todos os caminhos do agy;
  ficou a lista comum com a vista por provedor dos dois lados.
- **Agente:** `vistaDoProvedor(estado, p)` dá a cada lado só as contas dele (sem conta do agy, a do Claude é o próprio
  estado, como antes). Cada provedor tem o seu Trocador, a sua posse e o seu cofre. A busca manda à nuvem
  `p_provedores` (`['claude','agy']` só com o programa do agy no computador); sem o agy, nada dele é aplicado aqui.
  `registrarConta` só manda `p_provedor` para conta do agy (o computador que atualiza antes da nuvem segue registrando
  as do Claude).
- **Nuvem (0056 a 0060):** `contas.provedor` e `atribuicao.provedor` (chave da atribuição: computador e provedor),
  `computadores.provedores` (padrão `{claude}`). O decidir roda um passe por provedor; o do agy só atribui a quem
  declarou `agy`, e a atribuição dele sai do computador que deixou de declarar. O `sem_livre` do agy tem trava e texto
  próprios; o conselheiro (0059), as trilhas, a sombra, a folga, o uso estranho (0060) contam só as do Claude.
  `api_estado`: `conta` é a do Claude, `conta_agy` é nova e cada conta traz `provedor`.
- **O login do agy não se perde no fim (0.33.5).** O agy tem um arquivo de login só, então cada login do painel tem uma pasta,
  `~/.reveza/login-agy-guardado/<id>/`, do começo até ele entrar ou sair: `pedido.json` (a conta e o e-mail pedidos, nunca o
  login), `antes` (o arquivo ativo de antes; vazio, não havia nenhum) e, se o novo precisar esperar, ele também. Os arquivos
  mudam de pasta (`mover`), sem precisar abrir, e enquanto `antes` está lá o arquivo ativo não é de conta nenhuma
  (`emAndamento`): o ciclo do agy, a posse da ativa dele e outro login esperam. O login que não abriu, ou que não se cadastrou,
  sai do lugar, o de antes volta na hora, e `conferirDeNovo` repete o fim do login a cada minuto e depois de religar. A lista
  de quem espera é o disco, relido a cada vez: um pedido, ou a lista, que não abre só naquela hora não vira "não há nenhum".
  O que esperou só se confere com `antes` já no lugar, dele e de qualquer outro login, porque se compara com o login da conta,
  que pode ser o do arquivo ativo (se ele for mesmo dela: com outra conta posta ali à mão, vale o da pasta). O cadastro espera
  a vez do ciclo do agy (`geral`), e o que decide se ele entra se confere depois dela; o cancelado se anota no disco na hora.
  A pasta de uma conta removida que não sai do disco não segura nada disto: ela se repete na volta seguinte. Ele sai quando: entrou; o arquivo abriu e não é um login; é de outra conta (o que esperou deixa uma cópia em
  `copias/`: com o agente parado, a pessoa pode ter entrado à mão); a conta ganhou aqui um que vence depois, com as duas
  validades conhecidas (se o arquivo não diz de quem é, só com uma cópia feita, 0.33.8); a pessoa cancelou, ou o dono removeu
  a conta no painel. O resto espera. O que esperou, numa conta que já
  está neste computador, só vai à nuvem com a posse curta dela, como o do Claude (`registrarLogin`). Os limites: o programa do
  agy que sobrevive à morte do agente e termina depois grava no arquivo ativo, que já é o da conta de antes; e o arquivo que não
  declara o e-mail, depois de esperar, entra sem nome, porque o `/usage` só responde pela conta em uso. Voltar a uma versão
  anterior deixa a pasta parada, e o login guardado nela só entra com a 0.33.5 ou mais nova; se o agente parou bem no meio de um
  login, é ali que está o arquivo de antes (`antes`), que uma versão anterior não devolve sozinha.
- **De quem é o login do agy (0.33.6).** O agy não diz de que conta é o login do arquivo ativo, e quem entra à mão muda esse
  arquivo sem o Reveza ver. A regra: o login que está lá só vai para a pasta, e para o cofre, da conta de quem ele é. Quem diz é
  o `donoDoLogin` (troca.ts), nesta ordem: a última anotação (`estado.principalAgy`: a conta, a marca do login, que é o hash do
  token de renovação, e o e-mail que o arquivo declarava), os logins já vistos e os guardados nas pastas (`estado.loginsAgy`:
  até 200 marcas, cada uma com a conta dela, ou com "" se saiu do arquivo sem se saber de quem era), o e-mail do `/usage` nas
  versões que o dizem, e o `id_token_email` do arquivo. Esse último só vale num login nunca visto aqui, e se mudou desde a
  última anotação ou é o da conta em uso: até a 0.33.5 a troca mudava o login e deixava nele o e-mail da conta de antes. Desde a
  0.33.6, o e-mail acompanha o login (`paraPrincipal`).
  - De uma conta daqui: ela passa a constar em uso. De uma conta nova: ela entra no rodízio com o login já guardado na pasta
    dela, como no Claude. Com a nuvem mandando outra conta, a troca seguinte volta para a que a nuvem mandou.
  - Sem se saber de quem é, ou fora da lista de contas do computador: ninguém é gravado por cima, sai um aviso só
    (`estado.agySemDono`), e quando outra conta entra o arquivo vai inteiro para `copias/`. Sem conseguir gravar a cópia, não troca.
    O login que já tem uma cópia lá, pela marca, não ganha outra (0.33.8): duas sessões sem dono se alternam no arquivo a cada
    renovação. Quem diz é a pasta, e não uma lista no estado: a cópia que a pessoa apagou, ou que não abre, se refaz.
  - Uma sessão do agy que ficou aberta regrava o login dela no arquivo quando o renova (`velho`): é o de uma conta que já tem
    outro na pasta, o de uma que saiu do computador, ou o que já tinha saído do arquivo sem dono. Ele não vai para a pasta nem
    para o cofre de ninguém, a conta removida não volta, e o ciclo põe de volta o login da conta em uso. Com a pasta que não se lê
    agora, na dúvida ele também é velho, e a próxima vez confere de novo.
  - A troca confere a marca de novo logo antes de gravar. Se o login mudou no meio, ela não acontece, e a próxima vez recomeça.
  - Entre dois logins da mesma conta, fica o que vence depois. O feito agora pelo painel, na conta em uso, vale na hora
    (`valerDaPasta`), antes de subir ao cofre; se não der para gravar, o ciclo tenta de novo a cada minuto.
  - O login do painel só tira o arquivo ativo do lugar com a vez do Trocador do agy (`geral`), e quem espera a vez confere de
    novo se há um login aberto (`Ganchos.ocupado`) ou uma sessão do agy (`obstaculo`).
  - A conta que chega do cofre se chama pelo e-mail que a nuvem disse: o `/usage` responderia pela que está em uso. A que chegou
    antes, sem nome, ganha o dela quando a nuvem a manda; até lá, uma conta desconhecida em que a pessoa entre à mão pode ser ela,
    e fica como a que não se sabe de quem é, para não constar duas vezes. O Entrar de novo do painel também lhe dá o nome (0.33.8,
    `contaDoLogin`): só quando o login chega, se o e-mail dele (do arquivo, ou do `/usage`) é o do pedido, o número é o dela e
    nenhuma outra conta do agy daqui tem esse e-mail. A palavra do pedido sozinha não basta: o login cancelado, ou feito em outra
    conta, poria o nome errado nela, e o que a pessoa fizesse à mão depois iria para a pasta de outra.
  - Os limites: sem conta em uso no estado (computador novo, estado perdido), o e-mail do arquivo não vale, e o login que estava
    lá vai para uma cópia; a pasta que uma versão anterior já gravou com o login de outra conta não se conserta sozinha (é preciso entrar
    de novo nela); enquanto há um login sem dono no arquivo, a leitura de uso que vem dele segue nos números da conta em uso.
- **Painel:** Conectar escolhe o assistente; o aviso de conta livre fora dos projetos e a lista de contas que um projeto
  marca ignoram as do agy (a já marcada fica, para desmarcar).
- **Guardas estruturais:** `agente/test/provedor-lacos.test.ts` (todo laço sobre `estado.contas` filtra o provedor ou
  diz num `// provedor: <motivo>` por que vale para os dois) e `nuvem/testes/provedor-funcoes.test.mjs` (toda função
  que lê `contas` ou `atribuicao` olha o provedor ou está na lista com o motivo).
- **Limites conhecidos:** o login do agy pelo painel foi testado com um agy simulado; Mac e Windows dependem de o agy
  guardar o login em arquivo; as trilhas de projeto são só do Claude.

### 6j-2. O uso das contas que estão em outro computador (0.25.0)

Quem lê o uso de uma conta é o computador com a posse dela; os outros guardam a última leitura própria. A visão
pública (`Trocador.publico()`: ponte, `reveza status`, barra) troca essa leitura velha pela da nuvem:
- **Nuvem (0061):** `agente_uso_contas()`, só computador ativo, só leitura, sem parâmetro. Por conta do Claude com
  leitura, as janelas da leitura mais recente (até 5 min antes da mais nova) e `com`, o nome do outro computador ativo
  com posse de uso válida. Sem e-mail, cofre nem token.
- **Agente (`uso-da-nuvem.ts`):** lê no máximo a cada 2 min, solto da busca; presa, abandona em 4 min; função ausente,
  espera 1 h; erro, vale a última. A leitura guardada vence em 15 min.
- **Regra central:** só o que se mostra muda. Decisão de troca, histórico, relato à nuvem e estado em disco seguem com
  a leitura daqui. Nunca sobrepõe a conta em uso daqui nem a de uma trilha; só entra a leitura mais nova que a local e,
  sem outro computador com a conta, só com mais de `LEITURA_VALIDA_S` de diferença (senão a leitura que este mesmo
  computador relatou sairia marcada como da nuvem).
- **Histórico (0.31.0):** com a conta em outro computador, a leitura daqui parou no tempo. Ela entrava no histórico de
  novo a cada 5 min (e como 0 depois da renovação) e, quando a conta voltava para cá, subia à nuvem misturada à leitura
  de quem a usava: 99, 0, 99, 0. Agora cada leitura daqui vale um ponto só, na hora em que foi feita. O que já foi
  gravado fica como está.

## 6k. O uso dos outros assistentes: OpenAI e Gemini (0.30.0)

Regra central: cada resposta de cada assistente conta uma vez só, e nada que soma o uso do Claude (alertas, resumo da
semana, saída de conta, uso estranho, relatório por empresa) muda de sentido.

- **De onde vem (agente, `registro/outros.ts`):** o Codex grava em `~/.codex/sessions` e `archived_sessions`
  (`CODEX_HOME` muda a pasta) eventos `token_count` com o total acumulado da conversa; conta o que passa do maior total
  já visto no arquivo, e a entrada vai sem o cache (`input − cached − escrita`), como a do Claude. O modelo e a pasta
  vêm do `turn_context`. O Antigravity grava `brain/<conversa>/.system_generated/logs/transcript_full.jsonl` em
  `~/.gemini/*` e, no Mac, dentro de cada conta do OpenBot (`provider-accounts/*/*`); cada passo traz `step_index`,
  tokens (entrada já sem cache) e modelo, e conta o passo maior que o maior já visto. Não traz pasta: o Gemini fica
  sem projeto.
- **Uma vez só:** a chave do Codex é o nome do arquivo (o mesmo arquivo movido para `archived_sessions` não conta de
  novo); a do Gemini, o caminho. Arquivo menor que a posição lida é relido do começo, com o maior total ou passo já
  visto segurando a repetição. Estado em `<registro>/outros.json`, linhas por hora com valor absoluto, poda acima de
  400 dias, gravação no ritmo do contador (`REGISTRO_GRAVAR_S`).
- **Envio:** depois do do Claude, só com o contador `completo`, até 20 lotes de 500 por volta. Erro não segura o envio
  do Claude; nuvem sem a função (PGRST202/42883) espera 1 h.
- **Custo:** `custoOutro` em `registro/precos.ts`, preço público por milhão de tokens por prefixo do modelo (o mais
  longo vence); modelo desconhecido usa o padrão do provedor. É custo equivalente, não cobrança.
- **Nuvem (0073 e 0074):** tabela própria `uso_provedores`, sem conta (o Reveza não sabe qual conta desses
  assistentes estava em uso), com `provedor` diferente de `claude`. `agente_relatar_uso_provedores` grava o valor
  absoluto de cada hora, soma as chaves repetidas do lote e deixa de fora, sem derrubar o lote, linha do claude,
  provedor estranho, número negativo e hora fora de 400 dias. `painel_uso(de, ate)` devolve o período do Claude e dos
  outros numa resposta só (listas de valores na ordem de `colunas`, versão 1).
- **Painel:** `LinhaUso.provedor` (ausente é claude). O Uso tem o filtro e o quadro por assistente; sessões e agentes
  são só do Claude. O relatório por empresa e o uso por empresa leem `soClaude(linhas)`.

## 6l. Computador fora do ar cede a conta (0.32.0, desligado de fábrica)

Um notebook que dorme segura a conta dele, com folga, enquanto outro computador bate no limite sem conta livre. A 6f não
serve: quem dorme não solta a posse. E o token de renovação gira a cada uso: uma sessão aberta renova o login menos de
um segundo depois de o computador acordar, antes de qualquer conversa com a nuvem, e derrubaria o login de quem recebeu
a conta. Regra central: **a nuvem só passa adiante um login que o agente do dono renovou sozinho, que nenhuma sessão
viu, e só se ele avisou, antes de sumir, que estava assim.**

- **A chave (`ceder_dormindo`, em Troca, Mais ajustes):** só o valor `true` liga. Desligada, nenhuma marca sobe, o
  agente não guarda nada (o estado local nem ganha o campo) e a decisão é a de antes. Desligar apaga todas as marcas na
  mesma transação, na ordem em que a decisão prende as linhas.
- **O login guardado (agente, `guardado.ts`):** com a chave ligada e o agente de pé há 10 min (`COMECAR_APOS_S`: uma
  atualização que não sobe já voltou sozinha à versão de antes, que pode não conhecer nada disto), o token de renovação
  sai da credencial ativa e fica na pasta da conta, com o mesmo cuidado das paradas (seção 3). Daí em diante só o
  agente renova, com 2 h de folga (ou um quarto da validade), põe na credencial ativa só o acesso novo e sobe o login ao
  cofre. O token que as sessões viram também precisa deixar de valer antes da marca: essa renovação sai com o computador
  sem uso (2 min sem resposta e 2 min da última troca) e nunca antes de 10 s, para a que uma sessão tinha começado
  terminar. A sessão aberta usa o acesso que tem; quando ele é recusado, relê a credencial e segue.
  Só a conta em uso do Claude, fora das trilhas e sem login próprio. O preço: as sessões passam a depender do agente
  rodando e da nuvem respondendo na hora de renovar. Sem um dos dois, elas pedem login quando o acesso vence, e a saída
  é o `/login`.
- **Renovar sem derrubar as sessões (0.34.1, `olhar`):** renovar cancela na hora o acesso que as sessões usam, e a
  recusada relê a credencial só duas vezes, em cerca de 0,6 e 1,8 s, antes de parar com o erro de login. Até a 0.34.0 o
  acesso novo esperava o assistente sair, e a chamada curta só sai com a resposta do modelo. Agora o agente olha a pasta
  a cada 50 ms enquanto o assistente roda e grava o acesso na credencial ativa assim que o login novo aparece; a
  renovação acaba ali, e o programa termina sozinho. A trava geral (seção 3) fica presa do começo até essa gravação,
  para uma troca ou uma conferência não entrar no meio; quem esperou mais de 30 s por ela não gira. Sem login novo em 20
  s (o servidor de login que não responde), ela sai, e o acesso chega como na 0.34.0. A trava da conta só sai com o
  programa, que ainda tem o token na mão: se o computador dormisse com a marca de pé e ele vivo, o token poderia girar
  dos dois lados. Até ele sair, a marca não sobe e a conta não é solta, sem parar a busca nem a troca para outra conta
  (a volta para a mesma espera o programa: até 2 min, ou 4 com o servidor de login fora); o agente que acabou de religar
  espera 3 min. O instante não se escolhe: a leitura das conversas é de minuto em minuto e não diz se há um pedido em
  voo.
- **`CredenciaisGuardadas`:** todo o resto do agente lê e grava por ela. Ler a credencial ativa devolve o login inteiro
  (junta o da pasta); gravar nela o login da conta guardada grava só o acesso. Um login já girado, ou sem renovação,
  nunca entra por cima do vivo na pasta, venha de onde vier; o Trocador (`paraPasta`) segue a mesma regra depois que a
  conta deixa de ser a guardada.
- **A marca (nuvem, `atribuicao.guardado_versao`):** com o login no cofre e o computador sem resposta de sessão há 2
  min, e só assim, o agente pede a marca por `agente_login_guardado(conta, versão do cofre, guardado, ordem)`. Os 2 min
  contam até a última leitura das conversas, que é de minuto em minuto, e não até agora (`Contador.semResposta`): a
  resposta que ele ainda não leu pode existir. Marca de pé quer dizer: o login do cofre é o mais novo, e o dono não o gira sem baixá-la antes, com a nuvem confirmando. Um
  gatilho a apaga quando a conta da linha muda; versão diferente da do cofre não vale; `ordem` cresce a cada pedido,
  para um atrasado na rede não levantar o que já baixou.
- **Baixar antes de tudo:** para renovar, trocar ou devolver o login às sessões, o agente primeiro baixa a marca. Sem
  resposta, não gira nada: com a marca de pé, a conta pode ter sido cedida mesmo com a posse na memória. A dúvida (a
  resposta que se perdeu, o agente que acabou de ligar, a atribuição que mudou desde a marca) vale como marca de pé. Se
  a versão do cofre andou, a conta passou por outro: o login de lá entra na pasta antes de qualquer giro. Uma exceção:
  com a chave desligada confirmada pela nuvem e a atribuição igual à de quando a marca subiu, não houve nem haverá
  cessão, e o login volta às sessões sem perguntar.
- **Pedir a posse logo antes de girar:** mesmo com a marca baixa, o agente pede a posse e confere o cofre antes de cada
  giro; recusada, não gira e pergunta de novo em 30 s. Sem a nuvem, só gira com a conta atribuída daqui, a posse ainda
  valendo quando a nuvem parou de responder e 5 min seguidos sem resposta com o computador acordado. Quem dormiu e acordou
  sem a nuvem não gira até ela responder (0.33.0): a conta pode ter sido dada a outro nesse tempo. Um giro que demora
  muito a responder sem a nuvem conta como sono, e ele também não tenta de novo até ela voltar: é de propósito, porque
  descontar essa demora deixaria passar um computador que dormiu no meio do giro.
- **Só com o login vencido (0077, 0.33.9):** sem notícia, a nuvem não distingue quem dorme de quem está em uso com o
  serviço parado ou sem o caminho até ela, e a 0076 tirava a conta de quem trabalhava. A prova é o vencimento: com a
  marca de pé, as sessões do dono só têm o acesso do login que está no cofre, e o agente dele não o gira sem a nuvem
  confirmar. Depois de `cofre.expira_em`, ninguém ali consegue usá-la, com ou sem o agente. A folga de 15 min é da
  diferença entre os relógios (a hora é a do computador que renovou), e sem saber quando vence não cede. O preço: a conta
  sai, em geral, de 2 a 8 h depois da última notícia, e não mais de 15 a 60 min.
- **Quem cede (0077, `rvz_pode_ceder_dormindo`):** na 0.32.0 ou mais nova (quem voltou para uma de antes não baixa a
  marca que deixou), sem notícia há mais de 15 min, com a marca de pé na versão do cofre e o login dele vencido, sem
  atividade nem limite em 60 min, sem login próprio, sem sessão de projeto na conta quando foi visto pela última vez e
  sem escolha à mão em 24 h.
  Entre vários, a conta com mais folga na semana. O uso é o da última leitura dele (`rvz_pct_dormindo`), com zero na
  janela que já renovou, porque ninguém mais lê uma conta atribuída; as 5 h e a semana precisam ser daquela hora, cada
  uma.
- **Quem recebe:** o mesmo da 6f, e só depois de nenhum computador ligado e parado poder ceder. A conta passa de um ao
  outro na mesma transação, sem a conta do meio da 6f, e isso só é seguro aqui: o único que sabe girar o login do dono é
  o agente dele, que pergunta antes. O dono fica com a linha sem conta. Quando volta, recebe uma livre na decisão
  seguinte (até 1 min); sem nenhuma, e com alguém trabalhando nele, o painel avisa.
- **Desligar é como dormir:** ao receber o sinal de sair, o agente não sobe de novo um login que o cofre já tem
  (`jaSubiu`). A versão do cofre andaria, e a marca deixaria de valer justo com o computador desligado.
- **Sem a marca, não cede:** o computador que saiu do ar sem ela (até uns 3 min depois da última resposta, agente
  antigo, queda de energia antes de girar) segue com a conta, e o painel avisa uma vez por hora, só quando a marca é o
  único motivo (com o login ainda valendo, a conta não sairia de qualquer jeito).
- **Se o agente não consegue renovar** (o provedor falha a menos de 30 min do vencimento, ou diz que o login morreu), o
  login volta inteiro às sessões e ele só tenta guardar o da mesma conta de novo 1 h depois.
- **Desfazer:** desligar a chave devolve o login às sessões na busca seguinte. `reveza login devolver` faz na hora e não
  guarda de novo por 10 min: a desinstalação e o `reveza servico remover` chamam antes de tirar o agente. Se mesmo assim
  uma versão anterior encontrar o login guardado, ela o repõe da pasta quando o acesso vence. A volta automática de uma
  atualização repõe a cópia do estado, e a marca que veio nela vira dúvida (`voltarAtualizacao`). O computador que saiu
  da instalação com a marca de pé não devolve nem gira, porque a conta pode ser de outro; o Entrar de novo resolve, com
  um login que ninguém mais tem.
- **Limites:** provado com o Claude Code 2.1.357, no chaveiro e em arquivo; uma versão que guarde a renovação em outro
  lugar pede nova prova. Entre tirar o token e girá-lo (de 10 s até a primeira pausa de 2 min), quem copiou o login antes
  ainda o tem: por isso a marca só sobe depois do giro. Quem entra com `/login` num computador sem contato com a nuvem
  passa do vencimento: é outro login, que não derruba o de quem recebeu a conta, mas os dois gastam a mesma franquia até
  ele voltar a falar com ela. O relógio do dono atrasado em mais de 15 min adianta o vencimento que a nuvem vê. O
  computador que acorda sozinho de tempos em tempos e, nesse instante, renova o login, empurra o vencimento: ele empresta
  mais tarde, ou não empresta.
  Como a conta demora a sair, quem a pediu pode já ter parado: o pedido vale por 5 h depois do último limite
  (`rvz_pede_conta`), e a tentativa seguinte de qualquer sessão pede de novo e a recebe na hora.

## 6m. Até quando vale o login de cada conta (0.34.0)

O acesso das sessões vence em horas, e o agente o renova (`cofre.expira_em`). O login inteiro acaba de 27 a 30 dias depois de a
pessoa entrar, e renovar não o estende: só entrar de novo. A data está no login guardado (`refreshTokenExpiresAt`), e o provedor diz
que ele pode parar até 3 dias antes dela.

- **O agente lê e manda a data** (`agente/src/prazo-do-login.ts`, `agente_login_ate`), com a versão do cofre de onde a leu, e nada mais
  do login. É a data do login que vale, o mesmo que sobe ao cofre: o da principal ou da trilha, na conta em uso (com o empréstimo
  ligado, 6l, a renovação vem da pasta), e o da pasta nas outras. Sem resposta do chaveiro, ou com outra conta na principal, nada sobe
  no lugar, e ele tenta de novo. Só lê o chaveiro quando a versão da conta muda. O login próprio (5b) fica de fora: é outro login.
- **Entrar de novo na conta em uso** (`Trocador.porEmUso`): o login novo entra na principal, ou na trilha, antes de a conta mudar de
  pasta. Só na pasta, as sessões e o cofre seguiam com o de antes, e a troca seguinte o gravava por cima do novo. Se a entrada não se lê
  ou não grava, nada muda, e o login espera (0.33.3). Entre o que esperou e o que está em uso, fica o mais novo.
- **Qual de dois logins foi feito por último** (`maisNovo`, 0.34.4): o que acaba mais de 5 dias depois. Renovar adia a validade do
  acesso, e não a data do login. Mais perto que isso a data não diz (um login pode nascer com 27 dias e o anterior com 30), e decide
  o acesso: quem ainda renova ganha do que morreu. Sobra um caso raro: o de antes, com menos de 5 dias de diferença, renovou depois de a
  pessoa entrar e só então morreu. Ele ganha, a conta segue pedindo login, e o novo fica em `~/.reveza/copias`.
- **Entrar de novo na conta em uso noutro computador** (0.34.4): a nuvem recusa o registro, porque só quem está com a conta troca o
  login dela. O login novo fica na pasta deste, a conta ganha `loginEspera` no estado, e a busca refaz o registro no máximo a cada
  5 min (`registrarEsperando`): com a posse curta, compara com o cofre, prova que o login ainda abre a conta (renova o acesso, se
  venceu), sobe e registra, o que também tira o "precisa entrar de novo". Quem usa a conta segue com o login de antes até soltá-la,
  e recebe o novo na próxima vez.
  - Se o do cofre ganhar (a pessoa entrou de novo também lá), ou se o daqui for recusado à espera, nada se registra: o do cofre volta
    para a pasta, e o daqui vai para uma cópia à parte. A marca só sai com o do cofre gravado. A nuvem não ouve essa recusa: ela não é
    do login que a conta usa, e tiraria do rodízio uma conta que funciona.
  - Vencido e sem dar para renovar agora, ele segue esperando, com uma prova a cada 30 min.
  - Marcado, e recusado ou vencido, ele não sobe por caminho nenhum (`devolver`), e a posse curta solta a conta mesmo sem ter o que subir.
    A lista de saída não cuida dele: quem pega a posse, prova e sobe é a busca.
  - A nuvem ouve do mesmo login um segundo evento, com `espera: true`, para a tela. Antes, a recusa era calada, e o login se perdia
    quando a conta voltava com o de antes.
- **A nuvem só aceita a data do login de agora** (0078): a versão mandada tem de ser a do cofre. O computador que ficou com a cópia de
  antes do último Entrar tem outra versão. Na mesma versão vale a maior.
- **A data não sobrevive ao login.** `contas.login_ate_versao` é a versão em que ela foi vista, e o agente a manda de novo a cada versão
  nova, mesmo igual. O login que mudou sem ninguém dizer a data dele (quem o gravou está numa versão antiga) fica sem data em 10
  minutos, e sem aviso desde a hora em que mudou: senão a conta em que a pessoa acabou de entrar avisaria pela data velha.
- **Dois avisos por login** (`rvz_vigiar_login_vence`, na `vigiar()`): 10 e 5 dias antes da data, ou seja, 7 e 2 antes de ele poder parar.
  `contas.login_aviso` guarda o último que saiu; data nova (mais de 1 h à frente) o zera. Quem chega já no segundo não ganha o
  primeiro. Um evento `alerta` por volta, com todas as contas dela em `dados.contas`; o evento guarda 500 letras e 4 KB, e com contas
  demais vão as que param primeiro e o total. Pausada, de saída, com `precisa_login` ou do agy: sem aviso.
- **A data não muda o estado da conta.** Ela passou e a conta ainda funciona: segue em uso, e o aviso diz que pode parar a qualquer
  hora. Quem marca `precisa_login` continua sendo a renovação recusada.
- **No painel** (`painel/src/lib/prazo-login.ts`): a data em Contas, uma faixa na Visão geral e, na janela de entrar, o convite. Quem entra
  antes da hora não pedia login, e a prova de que deu certo é a data ter andado.
- **Peças de versões diferentes:** o agente sem a função na nuvem cala e tenta de novo a cada hora; a nuvem sem agente novo fica sem data; o
  painel sem a coluna não mostra nada.

## 7. Nuvem: tabelas (todas com RLS ligado)

| Tabela | Quem lê | Quem escreve |
|---|---|---|
| `membros(user_id, papel)` papel: `admin`, `leitura`, `computador` | membro | admin (convite por Edge Function) |
| `convites(email, papel, expira_em, criado_por)` | admin | admin |
| `computadores(id, user_id, nome, sistema, versao, visto_em, revogado, conta_preferida)` | membro | o próprio computador (seu registro); admin revoga e escolhe a conta preferida |
| `contas(id, email, organizacao, plano, cor, prioridade, reserva, pausada, agenda, teto_semana, login_ate, login_ate_versao, login_aviso)` (as três últimas na 0.34.0, 6m) | membro | admin; computador grava plano, organização e, pela função, `login_ate` |
| `cofre(conta_id, cifrado, nonce, versao, gravado_por, gravado_em)` | só computador | só computador com posse |
| `cofre_proprio(conta_id, computador_id, cifrado, nonce, versao, expira_em, precisa_login, gravado_em)` (0.28.0) o login próprio de uma conta num computador | ninguém direto; o painel lê sem o cifrado (`painel_logins_proprios`) | só o próprio computador, pela função |
| `posse(conta_id, computador_id, expira_em)` | membro | só por função (`pegar_posse`, `soltar_posse`) |
| `atribuicao(computador_id, conta_id, motivo, versao, login_proprio, guardado_versao, guardado_em, guardado_ordem)` (`login_proprio` derivada por gatilho, 0.28.0; a marca do login guardado, 0.32.0) | membro | só a função `decidir`; a marca, o próprio computador por `agente_login_guardado` |
| `uso_janelas(conta_id, tipo, pct, reset_em, lido_em, fonte)` | membro | computador |
| `uso_tokens(dia, hora, conta_id, computador_id, projeto, pasta, modelo, entrada, saida, cache_escrita, cache_leitura, usd, respostas, agentes)` | membro | computador |
| `sessoes(id, computador_id, projeto, pasta, inicio, fim, agentes, usd, contas)` | membro | computador |
| `uso_provedores(hora, computador_id, provedor, projeto, pasta, modelo, respostas, entrada, saida, cache_escrita, cache_leitura, usd)` (0.30.0) o uso do OpenAI e do Gemini, sem conta | membro | computador, pela função |
| `empresas(id, nome, cor, transbordo, transbordo_contas, separar, pai, modo, herdar_transbordo)` (0.17.0; `separar` na 0.18.0; projeto, modo e transbordo herdado na 0.19.0) | membro | admin, pela função |
| `conta_empresas(conta_id, empresa_id)` as empresas que cada conta atende; sem linha, a conta atende todas | membro | admin, pela função |
| `pastas_empresa(id, tipo, padrao, empresa_id)` tipo `pasta` (caminho ou nome), `titulo` (agente do OpenBot) ou `secao` (pasta da barra do OpenBot, sempre com computador; 0.22.0) | membro | admin, pela função |
| `empresa_computadores(empresa_id, computador_id)` (0.20.1) os computadores do projeto com `empresas.em_todos_computadores` falso | membro | admin, pela função |
| `agentes_openbot(computador_id, pasta, nome, titulo, secoes, visto_em)` (`secoes` na 0.22.0: a cadeia de pastas da barra, da raiz até a do agente) | membro | computador, pela função |
| `secoes_openbot(computador_id, id, nome, pai, visto_em)` (0.22.0) as pastas da barra do OpenBot de cada computador | membro | computador, só por `agente_relatar_secoes` |
| `atribuicao_trilhas(computador_id, empresa_id, conta_id, motivo, versao, decidido_em, pedida_em)` (0.18.0) | membro | só as funções das trilhas |
| `trocas_pedidas(computador_id, conta_id, user_id, pedida_em, ate)` (0.28.1) a troca à mão que espera a trilha soltar | ninguém | só `painel_trocar_agora` e `rvz_cumprir_trocas_pedidas` |
| `trilhas_sombra(computador_id, empresa_id, conta_id, em_uso, motivo, sessoes, trocas, versao, decidido_em, visto_em)` (0.19.0) | membro | só `rvz_rodar_sombra` |
| `eventos(em, tipo, texto, dados)` | membro | funções e computador |
| `comandos(id, criado_por, computador_id, acao, corpo, estado, resposta)` | membro | admin cria; computador reserva e responde |
| `ligacao_pedidos(computador_id, aprovador, idioma, publica, pedido_em, expira_em, envelope, entregue_por, entregue_em, lido_em, recusado)` | membro, sem `publica` e `envelope` | o computador novo registra a chave pública (uma vez); computador ativo entrega ou recusa; admin escolhe o aprovador |
| `config(chave, valor)` modo, limiares, rodízio, intervalo; e, só leitura, a versão da nuvem e o que está no ar (7e) | membro | admin (as de 7e: só funções da nuvem e o instalador) |
| `credenciais_atualizacao(nome, cifrado, nonce, gravado_por, gravado_em)` os tokens da atualização completa, cifrados com `K` | ninguém de fora (nem o painel, nem a chave de serviço); computador ativo pela função | computador ativo (ligar e desligar); admin só apaga |
| `alertas(canal, destino_cifrado, eventos, ativo)` | admin | admin |
| `auditoria(em, user_id, acao, alvo, ip)` | admin | gatilhos (ninguém edita) |
| `chaves_api(id, user_id, prefixo, hash, escopos, criada_em, usada_em, revogada)` | dono da chave | o próprio usuário |

Ações do painel que mudam alguma coisa passam por função Postgres `security definer` que confere o papel, grava a
auditoria e valida a entrada; o painel nunca escreve direto em tabela.

Ajustes da revisão de segurança de 11/10/2026 (migrações 0007 e 0008, testes em `nuvem/testes/revisao-seguranca` e
`painel-extra`):
- leitura de convites, alertas, webhooks e auditoria exige administrador COM duas etapas;
- o segredo de cada canal de alerta (Vault) só a própria função liga ao canal; destino conferido por canal, e todo
  endereço que a nuvem chama é https público (sem IP escrito, porta diferente de 443, usuário na URL ou nome interno),
  conferido no banco e de novo na Edge Function, que não segue redirecionamento;
- o código de login colado no painel sai de `comandos` assim que o computador reserva o pedido, ou quando ele vence, depois de 2 minutos: pela
  busca do computador ou, com ele desligado, pela `vigiar()` (0079), em até uns 4 minutos. Desde a 0.34.5 ele já chega cifrado (seção 8);
- convite novo cancela o anterior do mesmo e-mail, convite pode ser cancelado e aceitar nunca rebaixa administrador;
- revogar computador desliga o login dele no Auth e derruba as sessões;
- uma conta só pode estar atribuída a um computador (índice único e trava na `rvz_atribuir`);
- comando `ligar` (0.1.x: a frase cifrada para o navegador): saiu na 0.2.0. `painel_comando` recusa a ação e o agente
  responde 410; o computador novo entra pelo código que aparece nele (seção 8).

## 7b. Ponte local (mod e linha de comando ↔ agente)

HTTP só em 127.0.0.1, Host conferido (contra DNS rebinding), cabeçalho `X-Reveza: 1` (o navegador não manda sem
preflight, e a ponte não responde preflight) e a prova da chave local que mora em `~/.reveza/ponte.chave` (64 hex,
arquivo 600): `X-Reveza-Prova` = HMAC-SHA256(chave, "MÉTODO\ncaminho\ntempo\nnonce"), com `X-Reveza-Tempo` (60 s) e
`X-Reveza-Nonce` (uso único). A chave nunca viaja: se outro programa estiver na porta no lugar do agente, ele não a
aprende. Outro usuário do mesmo computador, que alcança 127.0.0.1, não lê e-mails nem força troca. A
retomada de sessão só acontece na pasta registrada na transcrição da própria sessão (nunca na que chega pela ponte; o
agente lê a transcrição até achá-la, porque um anexo grande no começo a deixa longe dos primeiros 256 KB, 0.33.0),
e o texto que o mod põe no prompt é fixo.

**Conversa de outro programa não se retoma.** O `claude --resume <sessão> -p` da retomada sem tela vale só para
conversa do próprio assistente: o `entrypoint` do começo da transcrição é `cli` ou `sdk-cli`. Conversa que outro
programa abriu (o OpenBot grava `openbot`; um app pelo SDK, `sdk-ts` ou `sdk-py`), ou que roda numa pasta de agente do
OpenBot (`~/OpenBot/Agents/<agente>`, mesmo sem a marca), fica de fora: o programa a reabre sozinho na conta nova, e a
cópia do Reveza trabalharia junto com a dele, na mesma conversa e nas mesmas pastas, respondendo para o Reveza e não
para quem conversa (caso de 10/11/2026: duas cópias de um agente do OpenBot ao mesmo tempo). A fila marca a sessão como
descartada, com um evento dizendo de quem ela é, e o **retomar** do painel responde 409.

**Conversa com processo vivo não ganha outra cópia (0.16.2).** O processo que bateu o limite pode seguir vivo, relendo
o login e trabalhando na conta nova, e uma retomada anterior pode estar no meio do trabalho (caso de 10/11/2026: um
`claude -p` de hora em hora foi reaberto duas vezes, em duas trocas seguidas, com o processo original ainda vivo, e as
cópias repetiram registros e avisos). Antes de abrir o `claude --resume`, a retomada procura um processo da conversa
neste computador (`agente/src/sessaoviva.ts`): pela linha de comando do `ps` (`--resume`, `-r` ou `--session-id` com o
id, numa linha do assistente) e pelo registro de sessões que o próprio assistente mantém ao lado das transcrições
(`~/.claude/sessions/<pid>.json`, com o `sessionId`; ele pega o processo original, que não traz o id na linha de
comando, e confere no `ps` que o número ainda é do assistente). No Windows, sem o `ps`, vale só o registro. Com processo
vivo, a sessão segue na fila com o número dele (`vivo`), sai um evento, e o ciclo (15 s) confere de novo. Quando o
processo sai, ela só volta se a última resposta do assistente na transcrição for o erro da API (`isApiErrorMessage`, o
limite); se ele seguiu na conta nova e terminou, a fila a marca como retomada ("voltou a trabalhar sozinha") e nada
reabre. Sem resposta no fim lido, não dá para saber, e ela volta como antes. O **retomar** do painel com processo vivo
responde 409 e a sessão segue esperando.

**Uma retomada sem tela por vez, e passada superada não volta (0.16.2).** Numa troca de 10/11/2026 o Reveza reabriu
no mesmo segundo 13 passadas sem tela, 9 delas de uma rotina de 5 em 5 minutos que o relógio da rotina já tinha deixado
para trás (registros repetidos, crédito gasto à toa e uns 1,9 GB de memória juntos). Agora:

- a fila retoma a mais antiga primeiro e uma por vez: a retomada que o Reveza abriu e ainda roda (`retomadaEm`, conferida
  com o mesmo `sessaoviva.ts`) segura as outras, e o ciclo solta a próxima quando ela sai. A liberação (`liberadaEm`, a
  hora da troca) é que conta para o prazo da fila, não a hora em que chega a vez;
- quem lança `claude -p` de tempos em tempos pode marcar a passada com `REVEZA_ROTINA=<nome>` no ambiente. O mod manda a
  marca na medida e no limite, a fila a guarda (`rotina`) e a retomada a leva adiante. Da mesma rotina só volta a
  passada mais nova, e nenhuma quando outra sessão da rotina apareceu depois do corte (o relógio dela já seguiu). A
  marca é explícita de propósito: agrupar pela pasta, pelo texto do pedido ou pelo rótulo do serviço que lançou o
  processo (o `XPC_SERVICE_NAME` do launchd) juntaria tarefas diferentes e descartaria trabalho;
- a sessão sem tela que bate o limite com a troca já feita (o pedido chega com a versão de antes) volta já, sem esperar a
  troca seguinte;
- sem conta livre para trocar, a sessão sem tela volta quando a própria conta volta: no limite a fila guarda `voltaEm`
  (o reset mais tardio das janelas cheias) e o ciclo a solta quando a conta em uso é a que encheu, o reset passou e ela
  está abaixo do gatilho.

**Conversa de agente do OpenBot continua pelo próprio OpenBot (0.16.2).** A 0.16.1 deixou de reabrir essas conversas
com `claude --resume -p`, supondo que o OpenBot as reabria. Não reabre: ele só abre o programa do agente quando chega
mensagem ou rotina, e o turno cortado fica cortado (10/11/2026: 12 conversas cortadas às 20:58, nenhuma continuou
quando o crédito voltou). Com o OpenBot instalado (`agente/src/openbot.ts`; por enquanto no macOS), a conversa cortada
na pasta de agente dele continua uma vez por corte, pelo comando que o OpenBot traz para scripts locais
(`openbot-cli run <agente> - --id reveza-<sessão>-<corte>`, que só enfileira; a chave impede a mesma continuação duas
vezes), e só quando:

- a conversa ainda parou no erro do limite (se chegou mensagem nova e ela seguiu, nada sai);
- ela é o chat principal de um agente agora: a sessão do assistente ativa ligada à conversa do agente no banco do
  OpenBot, lido só para leitura (`sqlite3 -readonly`). A rodada de rotina roda numa sessão temporária que o OpenBot não
  guarda: fica com a próxima rodada da rotina. Sem o banco, ou sem resposta dele, nada sai;
- o turno cortado não era uma mensagem automática que o remetente repete sozinho: uma por linha em
  `~/.reveza/retomar-ignorar.txt`, comparada com o começo do pedido (sem o histórico e sem os blocos de instrução que o
  OpenBot põe na frente).

As cortadas juntas saem uma por vez, com 60 s entre elas, e 30 s depois da troca (o processo da conversa relê o login).
O prazo é de 6 h depois do corte, para cobrir a janela de 5 h voltar. O texto diz a hora do corte, pede para continuar
de onde parou, lembra que o que dependia de alguém continua esperando e pede só "nada pendente" quando nada ficou pela
metade. Falha do comando (OpenBot fora do ar, agente sem scripts locais) vira um evento de erro, sem repetir sozinha.

**Rotas das trilhas (0.18.0).** `POST /api/trilha { cwd, pid }` (o lançador, pela linha de comando): `cwd` absoluto
de até 4096 caracteres, `pid` inteiro; devolve a trilha da empresa da pasta (ou nada, com aviso). Com `deNovo: true`
(0.21.0, a pergunta do lançador que espera), o agente não regrava o estado a cada pergunta e só manda `certa: true` com
a trava da conta em uso confirmada pela nuvem. `POST
/api/trilha/ativa { trilha, sessao }` (o mod, no lugar de `GET /api/ativa`, quando a sessão nasceu com
`REVEZA_TRILHA`): a conta da trilha e a versão dela; trilha desconhecida dá 404. Medida e limite com `trilha` no corpo
vão para a conta da trilha e nunca mexem na principal. Mesma prova da chave local das outras rotas.

**A conta da sessão (0.10.3).** O uso ao vivo (`/api/medida`) e o limite (`/api/limite`) só valem para a conta em uso
quando a sessão está nela. Relato de um usuário (22/10/2026): o app de desktop, com login próprio numa conta A, carregava
o mod, e o uso dele era gravado na conta B, a em uso (o painel e a troca decidiam com o número errado). O mod lê a conta
da sessão com `$.session.authorize()` (a credencial fica no Claude Code; o mod recebe um apelido que só vale para o
endereço oficial) e `GET /api/oauth/profile`, uma vez por sessão e de novo quando a conta em uso muda (30 min de
validade; 2 min sem resposta ou com o agente dizendo outra conta), e manda ao agente só `{ accountUuid, orgUuid }`, ou
`{ fora: true }` para sessão sem o login que o Reveza troca (chave de API, token só de uso no ambiente, que o perfil
recusa pelo escopo). O agente compara com a conta em uso: login de fora (conta que não está neste computador, `fora`)
não mexe no número, não enche a conta, não marca "sem o modelo" e não entra na fila (o mod avisa a sessão e mostra na
linha de status); sem a conta (mod antigo, perfil fora do ar, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`) segue como
antes.

**Sessão atrasada na troca (0.10.5).** O assistente relê o login a cada 30 s (medido no 2.1.312: o chaveiro trocado no
meio de um turno vale a partir do pedido seguinte a esses 30 s), mas nem toda sessão consegue: em 29/10/2026 a tela do
Mac travou e a sessão gráfica fechou 4 minutos depois de uma troca, e os processos das sessões do editor que sobraram
(sem o editor, numa sessão do sistema que acabou) seguiram na conta que saiu por 7 a 11 minutos, até ela bater 100%. A
0.10.3 só reconhecia a conta que saiu nos 2 primeiros minutos; depois disso o limite virava "outra conta" e a sessão
parava sem voltar. Agora a sessão numa conta deste computador que não é a em uso é `atrasada`, a qualquer tempo: a
medida dela não entra na conta em uso, o mod relê a conta dela em 30 s (e não em 30 min), e o limite (ou o modelo
recusado) marca a conta dela (cheia, ou sem o modelo), põe a sessão na fila e responde `trocou` com `aguardarS` (35 s, e
120 s na segunda vez). O mod espera esse tempo e manda a sessão continuar; a de terminal volta na hora, num processo
novo, que lê o login. Voltou e bateu de novo na mesma conta, na mesma versão da troca, pela terceira vez: a sessão não
pega a troca (processo sem acesso ao chaveiro, login próprio numa dessas contas), e o agente responde `outraConta` com
`naoPegou` (o e-mail da conta), o mod diz isso à sessão e sai um aviso nos eventos. O app de desktop tem login próprio:
o mod manda na medida e no limite o `CLAUDE_CODE_ENTRYPOINT` da sessão, e com `claude-desktop`, `claude-desktop-3p` ou
`local-agent` (o Cowork; o mesmo conjunto que o assistente trata como app de desktop) a conta deste computador conta como
outra conta (no limite avisa na hora, sem esperar nem fila), como na 0.10.3. No limite o mod lê a conta da
sessão de novo, sem a guardada: o limite é da credencial do pedido que acabou de falhar. O log diz em que conta está cada
sessão fora da em uso.

**O login do assistente no Windows (0.10.4).** O assistente passou a poder guardar o login no Gerenciador de
Credenciais do Windows (store `windows-credman-with-plaintext-fallback`, ligado pela marca `tengu_windows_credman` que
ele guarda em `cachedGrowthBookFeatures` do `.config.json` da pasta `~/.claude` ou do `~/.claude.json`, ou à força por
`CLAUDE_CODE_FORCE_WINDOWS_CREDMAN=1`; lido no código do assistente 2.1.309). Ligado, o `.credentials.json` vira só a
reserva, e o login que o Reveza põe nele não vale nas sessões. O agente confere de 10 em 10 minutos e solta um evento de
erro quando liga; o `reveza doctor` (e a Saúde) mostra a conferência `login-windows`. O suporte (ler e gravar o login no
Gerenciador) depende de conhecer o formato que o assistente usa lá, que não está no pacote do macOS.

**O limite nas organizações Team e Enterprise (0.12.0).** Nessas organizações o Claude Code põe o plugin de segurança
dele (`cc-plugin-sec-default`) na frente dos plugins que a pessoa instala, e ele manda os eventos clássicos (`classic.*`)
direto para baixo, sem passar por eles: o `classic.StopFailure` do mod era pulado ("its classic.StopFailure hook was
skipped") e, de 13/10 a 06/11/2026, nenhum limite chegou ao agente pelo mod. O mod passa a ouvir também o
`turn.complete` (fim do turno principal com `reason: "error"`), que não é clássico. O `answer` dele vem vazio no
erro de API (conferido no 2.1.312): o limite é reconhecido pela última mensagem da sessão (`$.session.messages()`,
"You've hit your 5-hour limit · resets ...") ou, sem ela, pelo uso em 100% que a resposta recusada trouxe
(`$.session.usage().rateLimits`). Quando os dois caminhos chegam (fora das organizações), o StopFailure vem antes e o
fim do turno logo depois não repete.

**O estado no disco (0.10.3).** Relato de um usuário (Windows, desligamento brusco em 22/10/2026): o `estado.json`
voltou com bytes nulos e o agente subiu só com a conta em uso, sem aviso. A gravação atômica manda o conteúdo ao disco
antes da troca de nome (e a pasta depois, onde o sistema deixa; uns 8 ms por gravação do estado, de 15 em 15 s; o
registro de uso, que se refaz sozinho, não espera). Na partida, um estado ilegível é guardado como
`estado.json.estragado-<data>` (nunca apagado), volta a cópia boa `estado.json.bom` (feita na partida, quando a lista de
contas muda e de hora em hora) e sai um evento de erro, que vai ao painel. Uma pasta de conta fora da lista volta pelo
`.claude.json` dela quando o perfil não responde (token vencido depois de horas parado), e a pasta sem login de uma conta
fora da lista não é apagada (é a única pista dela; o evento pede para entrar de novo).

**O uso relatado e o login morto (0.16.4).** A nuvem grava cada janela relatada com a hora da chegada (`lido_em`) e
decide pelas lidas há menos de 15 minutos. O agente só relata a leitura que tem até 15 minutos (`LEITURA_VALIDA_S`):
antes, com a leitura da conta em uso parada (login vencido), ele mandava o último número de novo a cada busca, a nuvem
o tomava por novo e a conta parecia longe do limite (16/11/2026: 57% na nuvem com a conta em 100%; nenhuma troca
automática, só a manual). Sem leitura da conta em uso por 15 minutos, sai um aviso de erro uma vez (e um registro quando
volta a ler). O login da conta em uso que venceu e não renova (o assistente apaga o login do chaveiro depois de uma
renovação recusada, e as sessões param pedindo para entrar) conta como conta sem login: o agente repõe a cópia do cofre
ou troca para outra, sem esperar. Antes de trocar para uma conta cujo login parece válido pelo prazo mas não foi lido
nos últimos 10 minutos, o agente confere o perfil; recusado (401 ou 403) e sem renovação, a conta fica marcada como
"precisa entrar de novo" e a troca vai para outra.

**O login que cai sozinho (0.31.0).** Três regras, para a conta que renova não pedir login e a que morreu não ficar
escondida:
- **O motivo no registro.** A renovação que não pega deixa uma linha com o tipo da recusa em cada tentativa, tirado de uma
  lista fechada (`recusa.ts`), e a leitura de uso que não vem deixa o status. Nunca um trecho da saída do assistente, que
  pode trazer um token. Uma linha por episódio.
- **Quem respondeu está vivo.** Se a chamada curta respondeu com aquele login, ou bateu o limite de uso da conta, ele vale,
  mesmo que a validade não tenha mudado e que a leitura de uso seja recusada: a conta mostra o erro da leitura, não pede
  login e, se estava marcada como caída, volta a valer. Antes, 3 horas assim a marcavam como caída.
- **O mesmo login vencido volta uma vez só** (`naoReporVencido`). Num computador sem sessões, a conta em uso sem login no
  assistente recebia de novo a mesma cópia vencida de 10 em 10 minutos, sem fim, e a nuvem nunca sabia. Agora a segunda
  vez para, com aviso; 3 horas sem renovar, e a conta pede login. Uma cópia diferente (do cofre ou de um Entrar) volta.

**Conversas do OpenBot e o mod (0.16.4).** O OpenBot só carrega os hooks e plugins de `~/.claude` (onde mora o mod)
com a opção "Usar minha configuração do Claude Code", desligada de fábrica. Desligada, as conversas dele rodam sem o mod:
o Reveza não vê o limite nem o uso ao vivo delas e só troca pela leitura do uso. O `reveza doctor` (e a Saúde) mostra a
conferência `openbot`, com o caminho para ligar. O plano sem janela de 5 horas (a API manda `five_hour` vazio, como no
Max 20x) é normal: a decisão usa a semana e a semana por modelo.

## 7c. Atualização do banco

`reveza_migracoes(nome, hash)`: migração nova entra; arquivo marcado `-- reaplicável` (só funções, políticas e
índices idempotentes) roda de novo quando muda; migração de tabela que mudou depois de aplicada é recusada (vai numa
migração nova); depois da primeira que entra, todas as reaplicáveis seguintes rodam de novo, na ordem (uma função
definida em mais de um arquivo fica sempre com o corpo do último: na subida da 0.3.0 para a 0.3.1, só a 0020 rodou e a
`agente_vez_de_atualizar` voltou ao corpo dela, sem o portão da publicação da 0021; corrigido na 0.3.2); as permissões
(0099) fecham qualquer aplicação. Instalador mais velho que a nuvem não mexe nela. As chaves do push (VAPID) nascem uma vez. A mesma
regra vale nos dois caminhos: o instalador (Management API, com o token) e, desde a 0.3.0, a própria nuvem (7e), que
aplica cada migração numa transação. Por isso migração nova não pode controlar a própria transação nem usar
`concurrently` ou `vacuum` (a nuvem recusa antes de começar e diz por quê).

Migração lançada não muda (0.22.3). Editar uma antiga, mesmo reaplicável, faz a nuvem em uso rodar de novo todas as
reaplicáveis depois dela, uma por transação: dezenas de corpos antigos de função ficam valendo por instantes com o
`decidir` rodando, e uma falha no meio deixa a nuvem parada neles. A mudança vai numa migração nova, no fim; chave nova
da configuração leva a lista completa só na migração nova (as antigas guardam a lista do tempo delas e nunca rodam de
novo). `nuvem/testes/migracoes-lancadas.json` guarda o resumo de cada migração lançada (menos a 0099, que roda em toda
atualização) e o teste recusa edição e migração nova com número menor que uma lançada. O `lancar` acrescenta a ele as
migrações da versão que sai (0.31.0; antes era à mão). Até a 0.22.2 o padrão era editar as antigas que recriam
`config_chave_check` (0009, 0012, 0018, 0021, 0026, 0027, 0033); a última vez foi na 0.15.0.

A atualização que para no meio continua de onde parou (0.31.0). Antes da primeira do plano, as já registradas que vão
rodar de novo ficam com o resumo zerado (`PENDENTE`, 64 zeros); cada uma volta ao resumo certo quando roda. Sem a marca,
elas pareciam em dia: o plano seguinte vinha vazio, com o corpo antigo de uma função valendo no banco. O agente e a nuvem
de versões anteriores só veem um resumo que não bate, e esperam a nuvem.

O registro que sumiu se refaz pelo que está no banco (0.31.0, só no instalador). Com as tabelas lá e a `reveza_migracoes`
vazia, rodar tudo de novo falhava: as antigas recriam a lista de chaves do tempo delas sobre linhas novas.
`registroPelosCorpos` compara o corpo das funções do banco com o de cada migração e registra até a última que se prova. A
0046 troca frases dentro do banco sem repetir o corpo das funções: a prova refaz essas trocas no texto antes de comparar.
Sem prova (nenhum corpo conhecido, ou uma função mexida à mão), vale o caminho de antes. O mesmo vale para o registro que
perdeu a primeira migração. A atualização que a nuvem faz sozinha não refaz registro nenhum: sem a primeira nele, ela para
antes de mexer em qualquer coisa e manda usar o instalador.

## 7d. Atualizar o programa dos computadores

O painel só pede (`atualizar` com `{ versao: "mais_nova" }`, ou `{ conferir: true }` no Verificar atualização); quem
escolhe, baixa e instala é o agente (`agente/src/atualizar.ts`): só versão publicada do repositório oficial e maior que
a dele, pelo instalador da própria versão nova, num processo separado, com a cópia do estado e a volta sozinha.
- **Verificar atualização** (0.2.1): cada computador ligado lê a versão publicada na hora (no máximo uma vez por minuto;
  no ciclo normal, a cada 6 horas) e responde `{ atual, mais_nova, nova, atualizando, precisa_nuvem }`.
- **Atualizar sozinho** (`config.atualizar_sozinho`): desligada (`false`, o padrão), de madrugada (`true`, das 3h às
  5h no fuso) ou `"assim_que_sair"` (assim que o agente acha a versão nova). De madrugada continua `true` no banco para
  os agentes de antes da 0.2.1 entenderem. Nos dois jeitos ligados: só com o computador calmo (sem troca de conta em
  andamento nem sessão no limite) e um por vez (`atualizacao_vez`, 0018 e 0020); se um volta para a anterior, os
  outros param e sai um alerta. O agente da 0.2.1 conta no diagnóstico que entende o "assim que sair"
  (`assimQueSair`); os de antes só vão sozinhos de madrugada, e o painel deixa o Atualizar todos para eles.
- **O momento calmo** (0.22.2, `motivoSemCalma` em `agente/src/agente.ts`): a atualização sozinha, a publicação e a
  conferência do assistente só andam quando ele é nulo. Os motivos, na ordem: conta saindo de uso ainda não devolvida
  ao cofre (lista de saída de `posse.ts`, somando os dois assistentes), troca esperando memória livre, sessão esperando
  conta na fila, conta em uso no limite, troca há menos de 5 min e o ciclo das contas ocupado. Uma conta da lista segura a
  calma só nos primeiros 30 min (`SAIDA_SEGURA_CALMA_S`); depois segue tentando sair a cada 5 min sem segurar nada (até a
  0.33.0, os dois guardiões zeravam a hora um do outro, e os 30 min nunca passavam). Passados 10 min saindo sem andar, uma
  linha no registro diz por quê (0.33.1, `avisarSaidaParada`). A cópia sem login
  renovável (renovação recusada, login esvaziado) não tem o que devolver: a saída solta a posse e tira a conta da lista
  sem ir ao cofre. A lista fica também no estado (`saidasPendentes`) e volta na partida. Episódio sem calma acima de
  10 min vai ao registro com o motivo; o diagnóstico leva `calma: { motivo, desde }`; a atualização sozinha esperando
  6 h somadas (lacunas acima de 5 min entre passagens não contam) gera um evento `calma: "sem_calma"`, uma vez por
  espera. O Atualizar do painel não passa por esse portão. Antes da 0.22.2, a conta parada com o login esvaziado
  ficava na lista para sempre, e os computadores paravam de se atualizar sozinhos sem dizer por quê.
- **O ciclo não para por uma conta** (0.33.1, `lerNoPrazo`): ele lê uma conta por vez, e cada leitura tem 20 min de
  computador acordado para terminar. Vencida, uma linha no registro, a conta espera a próxima leitura e o ciclo segue com
  as outras. O programa que o agente chama também não o segura além do prazo (`executorReal`): morto ou terminado, ele tem
  5 s para fechar a saída, que um programa aberto por ele pode ter deixado aberta.
- **Trava de compatibilidade**: uma versão nova pode trazer migração da nuvem. Antes de rodar o instalador, o agente
  compara as migrações do pacote baixado (`nuvem/migracoes`) com as que a nuvem já aplicou (`agente_migracoes()`: os
  nomes e, desde a 0.3.1, o resumo sha256 de cada uma em `reveza_migracoes`; o computador não lê a tabela). Falta a que
  não tem o nome lá e, enquanto a nuvem estiver numa versão anterior (`nuvem_versao`), também a reaplicável que existe
  com outro conteúdo (a 0099 muda quase toda versão); com a nuvem na mesma versão ou adiante, basta o nome. O resumo é
  do texto com fim de linha LF (`.gitattributes` fixa LF nos `.sql`; o registrado com CRLF por um clone no Windows de
  antes da 0.3.1 também vale), igual no instalador, na função `atualizar-nuvem` e no agente. Faltando alguma, ou com a
  nuvem sem a função ou sem o registro, não atualiza: o painel mostra "A versão Y precisa da nuvem atualizada
  primeiro: use Atualizar a nuvem" (até a 0.2.1, era no computador principal, com os tokens; desde a 0.3.0 a nuvem se
  atualiza sozinha, 7e), e o agente confere a nuvem de 5 em 5 minutos (sem baixar de novo) até poder seguir. Mudança
  de tabela continua indo num arquivo novo de migração: o instalador recusa migração de tabela que mudou.
- **A ordem** (0.3.0): com a atualização completa ligada (7e), a vez de se atualizar sozinho (`agente_vez_de_atualizar`)
  espera as funções e o painel da versão da nuvem irem ao ar (`motivo: publicacao`), e para se a publicação parou
  (`publicacao_falhou`). Enquanto um computador publica, ele mesmo não se atualiza (a publicação é um processo dele).
- **Por etapas** (0.24.0, migração 0055): a versão nova roda bem num computador antes de chegar aos outros. O primeiro
  que chega nela (pela vez ou pelo Atualizar do painel) abre a etapa (`config.atualizacao_etapa`: `para`,
  `computador`, `desde`, `presente_s`, `estado` observando, aprovada ou falhou); enquanto ela observa, a vez responde
  `motivo: observando` aos outros. O passo `rvz_vigiar_etapa` da vigia (de 2 em 2 min, sob a trava 778802) soma só o
  tempo em que o primeiro deu notícia (visto há menos de 3 min; no máximo 3 min por conta, então computador desligado
  ou dormindo não aprova nada) e aprova com `config.atualizacao_observar_min` minutos (60 de fábrica; 0 desliga, ou de
  15 a 1440, pelo painel em Computadores, Atualizar, "Antes dos outros"). Falha a etapa: uma troca de conta que não
  firmou nele depois de chegar (o evento `erro` com `motivo: troca_falhou`; o alerta "computador parado" não conta,
  porque computador desligado não é defeito da versão) ou ele voltar para uma versão anterior. A falha para a vez
  (`estado: falhou`), sai um alerta `atualizacao_falhou` com `parte: etapa`, e o Retomar do painel recomeça a
  observação do zero (ou, se o primeiro saiu da versão ou está parado há mais de 6 h, o próximo vira o primeiro). O
  Retomar pega a mesma trava da vez e da vigia (778802). A vez de outro computador no meio da atualização não se corta:
  a falha para a vez quando ela acabar (`parou_vez`); se a vez dele parou de outro jeito (45 min, volta para a
  anterior), o mesmo Retomar que a destrava marca a etapa como já parada, e um clique basta.
  Primeiro revogado não segura ninguém, e o parado há mais de 6 h também não: quem pedir a vez ganha, vira o primeiro
  quando chegar na versão nova, e sai um evento `info` com `etapa: cedida` (o painel diz quem esperava; a data fica no
  texto do evento). Computador parado há mais de 6 h também não abre etapa por estar na versão nova. O primeiro que
  quase não fica ligado (dá notícia em menos de 6 h, mas soma pouco tempo) não cede: passadas 48 h mais o tempo de
  observação sem aprovar, sai uma vez um evento `info` com `etapa: demorada` (quanto ele ficou e o "Não esperar" como
  saída); nada muda sozinho, porque ceder ao próximo voltaria para ele, que segue na versão nova. Versão mais nova no
  meio abre outra etapa. O agente não muda: os de antes leem `observando` como motivo desconhecido e perguntam de novo em 5 min.
- **Conferir que subiu** (instalador, `instalador/lib/subiu.mjs`): o agente novo responde na ponte local com a versão
  nova em 30 s e, desde a 0.24.0, se o de antes falava com a nuvem (`status --json` lido antes de trocar o programa:
  `nuvem.ligada` e `nuvem.online`), fala com ela em até 2 min. Senão o instalador volta para a anterior (a cópia do
  estado e o `<app>.anterior`), e o agente conta `falhou` com a mensagem do instalador. Quem estava sem rede já antes
  não volta por isso. JÁ EXISTIA (anotado na revisão da 0.24.0): a volta restaura a cópia do `estado.json` de antes, e
  o que o agente novo gravou nele no meio da conferência se perde. Já valia para os 30 s; a 0.24.0 estende a conferência
  a até 2 min só quando o de antes falava com a nuvem (o mesmo risco, numa janela maior, e só quando a volta acontece:
  a conta que o agente pegou nesse tempo a nuvem devolve na busca seguinte, porque a posse vence em 2 min). Para uma
  versão do instalador: juntar o estado novo ao restaurado em vez de trocar.
- **O assistente de código** (0.8.0, `agente/src/assistente.ts`, migração 0027): a escolha da instalação
  `config.assistente_atualizar` é `padrao` (sem a linha: o Reveza não mexe), `sozinho` (o agente roda `claude update` de
  6 em 6 horas, num momento calmo e fora de uma atualização ou publicação do Reveza) ou `manual` (o agente escreve
  `env.DISABLE_AUTOUPDATER = "1"` no `settings.json` do usuário; o `claude update` segue funcionando com ela). O agente
  só tira o valor que ele mesmo escreveu (`assistenteDesligouAuto` no estado); o da pessoa fica, e `reveza assistente
  liberar` (a desinstalação chama) devolve o dele. O painel pede pelo `atualizar` com `{ assistente: true }`: o agente
  responde na hora e roda o `claude update` solto (pode levar minutos); o agente de antes da 0.8.0 recusa o corpo ("só
  leva a versão") sem mexer em nada. O diagnóstico leva `assistente: { versao, modo, autoDesligado, atualizando,
  ultima }`; a versão vem do doctor (`Conferencia.valor`), não do texto. Desde a 0.12.0 (`paraVersao: true` no
  diagnóstico) o pedido pode levar a versão do computador mais adiantado, `{ assistente: true, versao }`: o agente roda
  o `claude update` e, se não chegou nela, instala essa versão (npm: `npm install -g @anthropic-ai/claude-code@X` pelo
  npm do Node do agente; instalação nativa: `claude install X`); `ultima` leva `alvo` e, sem chegar, `ok: false` com
  onde parou. Na instalação pelo npm, o agente põe `npm_config_prefix` com a pasta do assistente em uso (o caminho
  real do programa): com o serviço rodando com outro Node, o `claude update` instalava na pasta desse outro Node.

## 7e. Atualizar a nuvem e o painel (0.3.0)

Pedido do dono (12/10/2026): a nuvem e o painel também se atualizam sozinhos, com o menor privilégio possível. A ordem é
nuvem → funções e painel → computadores, e um passo que falha para os seguintes, avisa no painel e manda o alerta
(`atualizacao_falhou`, com `parte`: `nuvem` ou `publicacao`).

**1. A nuvem aplica as próprias migrações, sem credencial guardada.** A Edge Function `atualizar-nuvem`
(`nuvem/funcoes/atualizar-nuvem`) usa a conexão que a plataforma dá às funções (`SUPABASE_DB_URL`, documentada como a
URL do Postgres do projeto; cliente `jsr:@db/postgres` 0.19.5, o do exemplo oficial do Supabase para Edge Functions).
- Quem pede: o administrador pelo painel (**Atualizar a nuvem**; a regra das duas etapas de sempre), ou o pg_cron de
  hora em hora (`reveza-atualizar-nuvem`, migração 0022, com o segredo do cron dos alertas), que segue a escolha
  **Atualizar sozinho** (desligada não faz nada; de madrugada, das 3h às 5h no fuso; assim que sair, a qualquer hora).
  A sozinha não tenta de novo uma versão que falhou: quem pede de novo é o administrador.
- As regras do agente (7d): repositório fixo no código, só versão publicada (a API de releases; com ela recusando, por
  limite de pedidos do endereço que as funções dividem, a página `/releases/latest`, que só aponta versão publicada) e
  maior que a da nuvem, pacote da tag montado no código e redirecionamento só para `github.com` e
  `codeload.github.com`. O `.tar.gz` é lido na memória, com limite de tamanho, recusando link e caminho para fora; o
  `package.json` tem de ser o do Reveza na versão pedida.
- Antes de tudo, confere que a conexão é dona (ou herda o papel dono) das tabelas e funções que as migrações refazem;
  se não for, para sem mexer e diz os papéis (a nuvem segue pelo instalador).
- Aplica o plano de 7c, cada migração numa transação com `pg_advisory_xact_lock` (778805), `lock_timeout` de 15 s e o
  registro conferido de novo dentro da trava: duas rodadas juntas não aplicam a mesma migração duas vezes, e a que
  falha não deixa nada dela (as anteriores ficam, e a próxima rodada continua dali; desde a 0.31.0, também na parte das
  reaplicáveis). Uma rodada por vez
  (`servico_nuvem_comecar`, a vez vale 10 minutos). No fim, `nuvem_versao` (só sobe), `nuvem_atualizacao` e os
  resumos das partes (`impressoes`).
- As funções `servico_nuvem_*` não são liberadas para nenhum papel de fora, nem para a chave de serviço: só o dono do
  banco, pela conexão da função.
- Provado nos testes: todas as migrações de hoje rodam uma transação cada, pelo caminho da função, com um papel que não
  é superusuário e só tem o que o papel `postgres` do Supabase tem (criar no `public`, referenciar `auth.users`, as
  funções do Auth, do Vault e do pg_cron); a 0005 (que cria as extensões pg_cron e pg_net) não roda no Postgres do
  teste. Não provado aqui: o papel exato de `SUPABASE_DB_URL` num projeto de verdade e se ele é o mesmo que o
  instalador usou (a Management API); a função confere isso a cada vez e para com o motivo se não for.

**2. Funções e painel precisam de credencial: opcional e cifrada de ponta a ponta.** Publicar função exige o token
pessoal do Supabase (alcança a conta inteira) e publicar o painel, o token da Vercel.
- Desligada de fábrica. `reveza atualizacao-completa ligar` (ou a oferta no fim da instalação, padrão não) pede os dois
  sem eco, mostra o que custa e como reduzir o alcance (Vercel: escopo no time do painel e validade; Supabase: validade
  e uma conta só com a organização do Reveza), confere que alcançam o projeto e a conta, cifra cada um com `K`
  (AES-256-GCM, dado associado `reveza-atualizacao|<nome>`) e guarda em `credenciais_atualizacao` (a impressão da
  chave tem de ser a da instalação). `desligar` (ou Desligar, no painel) apaga; para tirar o acesso de vez, apague os
  tokens no Supabase e na Vercel. Quem tem um computador da instalação tem `K`, e portanto os tokens.
- A nuvem guarda os dados do painel que antes só o computador criador sabia (`painel_publicacao`: projeto, equipe,
  domínio, endereços, chave pública do push; nunca token) e o que está no ar (`publicado`).
- O que falta publicar (`rvz_publicacao_pendente`, a mesma regra no agente e no painel): uma parte está em dia quando a
  versão no ar já é a da nuvem, ou quando a função calculou o mesmo resumo das duas versões (`impressoes`: as funções
  com `nuvem/provisionar.mjs`, o painel com o build e a publicação; sem testes nem arquivos ocultos).
- Com os tokens guardados, o primeiro computador ligado e calmo (qualquer sistema com o Node do agente) pega a vez
  (`agente_vez_de_publicar`, um por vez; o mesmo computador retoma a publicação que caiu no meio; outro só depois de
  45 minutos, e aí a de antes vira falha), baixa o pacote oficial da versão da nuvem e roda o instalador DELA com
  `--publicar-nuvem --ref <projeto> --partes funcoes,painel`, com os tokens só pela entrada padrão. O instalador só
  publica se a nuvem já está nessa versão, roda o provisionamento (as migrações já entraram; o plano sai vazio) e
  compila o painel nesse computador, com o React Bits grátis baixado ali, como na instalação; a Vercel recebe só o
  resultado, e a implantação nova só vira a de produção quando fica pronta (o painel antigo segue no ar até lá). A
  saída vai para `logs/publicacao-X.log` sem nenhum pedaço dos tokens; o fim vai para `agente_publicacao_resultado`.
- Sem os tokens, nada muda: o painel mostra o passo manual só quando a versão mexe nas funções ou no painel.

**3. No painel**, a linha "Nuvem e painel" no topo do cartão de Atualizações: as versões, **Atualizar a nuvem**
(administrador; também destrava a publicação parada) e o estado (em dia, atualizando, publicando, passo manual,
esperando a publicação, falhou com o motivo, nuvem de antes da 0.3.0). No passo manual, os dois caminhos com o comando
para copiar: ligar a atualização completa (primeiro: vale para as próximas) ou o instalador no computador que criou a
instalação. Com o painel atrás da instalação (`painelAtras`: a versão da nuvem com o painel por publicar, ou a dos
computadores), o rodapé do menu diz isso em toda tela e leva ao cartão (0.10.2: um usuário atualizou a nuvem pelo
botão e procurou o que levasse o painel junto).

## 7f. A conta à vista: barra do Mac e ilha (0.24.0)

Itens 15 e 16 do plano da 0.21 em diante. Regra central: a barra só lê. Nunca troca conta, nunca fala com a nuvem,
nunca vê login, token ou chave; desligada de fábrica; fora do macOS, nada muda (no terminal, a conta já aparece na linha
de status do mod).

- **Retrato (agente, `agente/src/barra.ts`):** no fim de cada ciclo, só no macOS e fora do modo sombra, o agente monta o
  retrato com campos escolhidos um a um (nada da fonte passa inteiro): formato, hora, versão, a conta em uso (nome, % de
  5 h, % da semana, quando a de 5 h renova; a janela que já renovou mostra 0), as contas (nome, situação, as mesmas %),
  os agentes do OpenBot (nome, conta provável, projeto) e o último alerta ou limite da última hora (até 200
  caracteres). Grava em `~/.reveza/barra.json` (0600, temporário e rename) só quando muda, e a cada 5 min sem mudança
  (o sinal de vida). Falha de gravação: uma linha no registro e tenta no próximo ciclo.
- **Conta de cada agente do OpenBot:** a da trilha do projeto da pasta dele (`Trilhas.contaDaPasta`, que só lê: não
  cria trilha nem pede conta); projeto sem conta própria agora: "sem conta própria"; fora de projeto (ou sem nuvem): a
  conta em uso. É a conta provável de uma conversa nova; a de uma conversa aberta pode ser outra até a troca chegar a
  ela.
- **App (`agente/barra/RevezaBarra.swift`, AppKit, sem dependência):** ícone na barra com a % de 5 h da conta em uso;
  menu com a conta em uso, as contas, os agentes e o alerta; ilha à direita da tela, flutuante, por cima de tudo e em
  todas as mesas, fechada (ícone e %) ou aberta (as linhas), com um clique; "Mostrar a ilha" no menu (guardado nas
  preferências do app). Lê o arquivo a cada 5 s e só redesenha quando muda. Arquivo mais velho que 12 min: "agente
  parado"; formato mais novo que o app conhece: "rode reveza barra ligar"; ausente ou estragado: "sem dados".
  `--retrato <png>` desenha a ilha aberta e fechada em PNG e sai (conferência sem janela).
- **Comando (`reveza barra ligar | desligar | estado`):** ligar compila o app com o `swiftc` das ferramentas da Apple
  (`xcrun --find swiftc`; sem elas, diz `xcode-select --install` e não cria nada) numa pasta temporária; só com a
  compilação boa descarrega o de antes, troca o `.app` em `~/.reveza/barra/` (LSUIElement, sem ícone no Dock), grava
  `~/Library/LaunchAgents/ai.reveza.barra.plist` (RunAtLoad, volta se cair, sessão gráfica) e carrega. Desligar
  descarrega e tira o plist e o `.app` (o retrato fica: é do agente). `reveza servico remover` (e o `--desinstalar`)
  desliga a barra junto. O app novo só chega ligando de novo (a atualização não recompila sozinha), então o ligar grava
  o sha256 do fonte compilado (`~/.reveza/barra/fonte.sha256`) só depois de o app carregar, e o `doctor` avisa quando
  ele difere do fonte instalado agora ou falta (correção no app, formato novo, ou o ligar que não carregou); outra
  versão do agente com o mesmo fonte não avisa (revisão da 0.24.0). O prazo do `swiftc` é de 5 min e mata a árvore
  toda (o `swift-frontend` junto); a pasta `.compilando-*` que sobra de um ligar morto de fora some no próximo ligar ou
  desligar, se tiver mais de 10 min.

## 8. Autenticação e acesso

- Supabase Auth com senha + verificação em duas etapas (TOTP) para `admin`: quem ativou precisa do código em toda
  sessão; quem não ativou age só com a senha, a não ser que a instalação exija (`exigir_duas_etapas`). Quem confere é o
  banco (`rvz_exigir_admin` = admin e `rvz_aal2`) e as Edge Functions (`servico_aal_ok`); não há servidor do painel.
- Computador novo (0.2.0; protocolo 3 desde a 0.4.0): o código aparece NELE e é digitado num computador que já tem a
  chave do cofre; nenhum segredo passa pela tela do painel.
  1. O painel cria a identidade pendente (Edge Function `computador-novo`, linha `pendente` em `computadores`, visível e
     revogável) e escolhe o aprovador, o computador onde a janela abre (`painel_ligacao_aprovador`, com a língua do
     painel). Mostra o comando do instalador e o código de acesso `rvzc_` (endereço, chave anon, e-mail e senha da
     identidade pendente). Esse código só deixa PEDIR: a identidade pendente só alcança `agente_ligacao_pedir` e
     `agente_ligacao_receber`, e `agente_registrar` a recusa até ela ler a chave entregue (menos a primeira identidade
     da instalação, antes de existir `cofre_impressao`, que cria a chave). Os códigos `rvzl_` e `rvzpc_` são recusados.
  2. O computador novo (`reveza ligar`, chamado pelo instalador `--ligar`) cria o par ECDH P-256 em memória e registra
     a chave pública: um pedido por computador, que não se troca (a mesma chave de novo devolve o mesmo pedido) e vence
     em 10 minutos. Mostra em letras grandes o código `XXXX-XXXX-YYYY` (símbolos de 32, sem 0/O/1/I): `XXXX-XXXX` são
     40 bits tirados do SHA-256 da chave pública esticado por scrypt (N=2^15, r=8, ~40 ms); `YYYY` são 20 bits sorteados
     (0.4.0), que não vão à nuvem nem ganham verificador lá. Espera a entrega consultando a nuvem.
  3. O agente do aprovador vê o pedido em `agente_ola.ligacoes`, toca o som e abre a janela (macOS `osascript`, Windows
     `InputBox`, Linux `zenity --entry`) que PEDE o código, sem mostrá-lo; o texto é fixo, só a língua vem da nuvem.
     Código errado pergunta de novo, e na terceira o pedido é recusado; Recusar recusa; sem resposta em 90 s o pedido
     segue aberto. `reveza ligar XXXX-XXXX-YYYY` faz o mesmo sem janela (servidor, VPS, SSH), em qualquer computador com a
     chave. Com a primeira parte certa, cifra `K` para a chave pública do pedido com a parte sorteada e entrega
     (`agente_ligacao_entregar`, que confere a mesma chave pública e deixa entregar uma vez). Um erro de digitação na
     parte sorteada só aparece no computador novo, que não abre o envelope e pede outro código.
  4. Um pedido por vez: dois abertos ao mesmo tempo são recusados pelo agente (e pela própria entrega, no banco), e
     um pedido que chega com a janela aberta anula o que se digitar nela (revisão de segurança de 11/10/2026).
  5. O computador novo lê o envelope uma vez (o banco o apaga), decifra com a chave privada e a parte sorteada,
     confere a impressão contra `cofre_impressao` e guarda `K` no chaveiro; só então se registra como computador. O
     painel acompanha por `ligacao_pedidos` (sem a chave pública e sem o envelope).
  - Computador revogado que volta (0.34.7): o caminho é este mesmo, do começo. A revogação bane o acesso antigo, e a chave `K` que ele ainda tem no
    chaveiro não vale de atalho em nenhum passo: quem barra é a nuvem (`agente_registrar` recusa o acesso novo até ele ler um envelope entregue por
    um computador de dentro), e nada nela mudou. Mudou só o comando: `reveza ligar` num computador com `K` tentava liberar outro computador e parava;
    agora, se a nuvem diz que ele ainda não recebeu a chave, ele pede para entrar e mostra o código. Barrado ou sem rede não vira pedido, e quem
    está pedindo não libera ninguém. A chave que está no computador nunca é trocada: se a que chega é outra, ou se o acesso é de outra nuvem (visto
    antes de gastar o código), ele é de outra instalação, e as contas dele também; recusa. O `--ligar` recusa antes de guardar o
    acesso, para o computador ativo não perder o dele. Quando só a chave que chegou mostra a diferença, a nuvem já a deu por entregue: o acesso
    novo sai do chaveiro, porque com ele a tentativa seguinte, ou o serviço ao religar, entraria com a chave errada. O agente usa o acesso novo quando o
    serviço religa (o instalador religa sozinho), e o computador que criou a instalação segue sendo o que cuida da nuvem.
  O que um código vazado consegue: o `rvzc_` antes do uso deixa registrar uma chave pública no pedido (o computador
  verdadeiro então recebe erro, e quem libera não tem o código do intruso na tela); depois do uso, o pedido não aceita
  outra chave. Não abre o cofre nem vira computador ativo. Quem escreve direto no banco (dono do banco, chave de
  serviço):
  - não leva `K`: trocar a chave pública por uma dele com a mesma primeira parte pede 2^40 tentativas, cada uma com um
    scrypt, em 10 minutos. Vale mesmo para quem também vê a tela do computador novo;
  - não planta chave no computador novo: o envelope pede a parte sorteada, e o computador novo para no primeiro que não
    abre (1 chance em 2^20). Até a 0.3.x o código inteiro saía da chave pública, e esse escritor montava o envelope com
    uma chave dele e trocava junto a impressão (auditoria de segurança de 12/10/2026, rodada 3). Quem escreve no banco
    E vê a tela do computador novo ainda planta: por isso a tela pede para não mandar foto do código.
  - Um código todo sorteado, conferido por um verificador na nuvem, foi considerado e descartado: quem visse a tela e
    escrevesse no banco trocaria a chave pública e levaria `K`.
  A liberação sem perguntar (`reveza ligar --painel ligar`, 0.1.x) saiu: deixava a nuvem autorizar sozinha.
- Código do login de uma conta (0.34.5): quem entra por outro aparelho cola no painel o código que a página do login mostra, e ele passa
  pela nuvem para chegar ao computador. Vai cifrado: cada login tem um par ECDH P-256 só na memória do agente (`codigo-do-login.ts`), a
  chave pública volta na resposta do Entrar (`chave_codigo`), e o navegador cifra para ela (par efêmero, HKDF-SHA256 com as duas públicas no
  sal e o número do login no `info`, AES-256-GCM). O envelope, `reveza-codigo-login-v1.<efêmera>.<iv>.<cifrado>`, vai no mesmo campo
  `codigo`, que a nuvem de antes aceita como está.
  - A chave é do login, e não do computador: não se guarda em disco, e o código de um login não abre em outro. Se o agente religar, o
    programa que esperava o código também acabou.
  - Convivência: computador de antes não manda a chave, e o painel manda o código como ele é; painel de antes não cifra, e o computador novo
    aceita. Com a chave na resposta, o painel cifra ou não manda (fora do https o navegador não cifra).
  - Limite: protege de quem lê o banco. Quem escreve nele pode trocar a chave pública no caminho. No login do assistente, o código sozinho
    não basta: a troca pelo login pede o verificador (PKCE) que só o programa que o abriu tem. No do agy também: ele gera o
    verificador e só manda o desafio (visto no programa dele, sem um login de verdade).
  - O agente tira o código colado de cada linha da saída do login antes de guardá-la (`CodigoDoLogin.limpar`): dela saem a mensagem, a
    resposta ao painel e, no agy, o evento que vai à nuvem.
- Cadastro público desligado; entra só por convite (link de uso único, expira em 72 h).
- Troca de senha com reautenticação; "esqueci a senha" com redirecionamento só para o domínio do painel.
- Sessão: JWT de 1 h com renovação; lista de sessões e "sair de todas" (revoga os refresh tokens do usuário).
- Computador: usuário próprio do Auth, papel `computador`, senha aleatória longa no chaveiro do computador; revogar o
  computador = desativar esse usuário.
  - A sessão dele fica no transporte do agente (`SessaoDoComputador`, 0.34.6), e não na biblioteca, que a larga em qualquer resposta que não
    entende e segue chamando com a chave pública ("permission denied"). Cada chamada leva o acesso no cabeçalho: sem acesso, não há chamada.
  - Um pedido de acesso por vez. A renovação que falha não larga a sessão, só a que a nuvem recusa de verdade. Barrado ou recusado, espera de
    30 s a 10 min, à parte para a renovação e para a senha, porque a proteção do Supabase barra as duas em separado (31/12/2026).
  - Sem entrar, o agente se diz fora da nuvem (`nuvem.online`), e `nuvem.semEntrar` diz se é espera
    ou recusa. Na espera, a atualização não volta de versão; nas duas, o doctor não religa o serviço.
- Chaves de API pessoais (para script e n8n): prefixo visível, hash guardado, escopos (`ler`, `trocar`), revogáveis.

## 9. Painel

Menu lateral, nada empilhado numa tela só:
1. **Visão geral**: conta em uso por computador, ritmo, previsão, faixas de alerta.
2. **Contas**: lista, cor, prioridade, reserva, agenda, teto semanal, conectar (gera o pedido ao computador), entrar
   de novo, pausar, usar agora e remover. Desde a 0.20.2 a coluna **Projeto** (no lugar da prioridade, que segue em
   Editar e na ordem da lista) mostra os projetos de cada conta e o **Alocar**, que marca ou tira a conta de um projeto
   pela mesma `painel_unidades` da tela Projetos, só com `contas` (o subprojeto fica na tela Projetos, que mostra a
   herança). O remover (0.13.0, migração 0032) deixa a conta pausada por 10 minutos
   (`sai_em`) com o botão **Desfazer**; só depois o `vigiar` grava a marca em `contas_removidas` e apaga a conta, e cada
   computador apaga a cópia do login. A conta que, no ritmo da semana, acaba antes de renovar ganha o selo **Gastando
   rápido**. As barras de uso ficam âmbar dos 15 pontos antes do aviso até ele e vermelhas do aviso para cima.
   **Conselheiro de contas** (0.23.1, migração 0053; só sugere, nada muda no decidir): cartão em Contas
   (`secoes/conselho-contas.tsx`, a conta em `lib/conselho.ts`, funções puras). A nuvem
   (`painel_conselho_contas(p_desde)`, `security definer` com `rvz_eh_membro()` conferido uma vez; computador e quem
   não é membro recebem listas vazias) separa o uso de cada conta em ciclos: ponto limpo é o que não destoa dos
   vizinhos (5 pontos); a virada é a `queda` relativa (o maior dos 6 anteriores menos o maior deste e dos 6 seguintes,
   pelo menos 3 e pelo menos a metade do maior anterior), a `ancora` (a hora da renovação, `uso_janelas.reset_em` da
   `seven_day` mais ou menos k semanas, salvo a menos de 12 h de uma queda ou desmentida pelo dado) ou o `buraco` (24 h
   sem leitura, que o painel junta ao ciclo anterior); o primeiro ciclo de cada conta na janela é `inicio`. Devolve
   também as horas com falta de conta (`sem_livre`, `trilha_sem_conta`) e só as datas de `contas_removidas`. A tela
   pede 36 dias (a nuvem corta em 42), lê ao abrir, relê com "tentar de novo" ou no primeiro instantâneo depois de 1 h
   (nunca ao trocar o idioma), guarda o conselho anterior quando a releitura falha e relê na hora, uma vez, quando a
   resposta traz conta que a lista não tem. No painel: 4 semanas de 7 dias contadas de agora para trás; o ciclo fechado
   entra na semana do seu fim; a demanda da semana é a soma dos picos sobre o teto de cada conta; ciclo irregular
   (ruído acima de 5%, menos de 12 pontos, mais de 8 dias) e ciclo de conta fora da lista tiram a semana; o ciclo
   `inicio` não conta. Por grupo de plano e nível: precisa = semana mais cheia / 0,85, para cima (mínimo 1); a
   capacidade são as ativas e as de reserva (o decidir usa a reserva por último, 0003). Comprar: falta em 2 dias dos
   últimos 14 (só com um grupo com capacidade: o alerta não diz o plano) ou semana mais cheia acima de 90% da
   capacidade; antes, reativar as pausadas e as que precisam entrar de novo. Sem motivo de compra e precisa acima da
   capacidade: "Sem folga". Sobra: só ativas que servem a todos (`regrasDeHoje` do relatório), as de menor uso, sem
   deixar o grupo nem a parte geral abaixo do que precisam, com uma lista só para todos os grupos (dois grupos não
   tiram as duas contas de um projeto ligado); bloqueada por falta nos 14 dias, remoção nas 4 semanas ou menos de 3
   semanas boas ("Sobra em espera"). Conta no limite perto da semana mais cheia e remoção na janela fazem o uso "pelo
   menos". Menos de 2 semanas boas: "Pouca leitura" com os dias que faltam (da primeira virada mais 14; sem virada, da
   primeira leitura mais 21), ou "Leitura irregular" quando alguma semana caiu por leitura irregular; sem capacidade e
   sem uso, "Sem uso". Pendências (revisões 2 e 3): medir a 0053 com 25 a 50 contas (com uma dúzia, abaixo de 5 s
   mesmo na primeira chamada, contra o prazo de 8 s; a falha fica só no cartão); o ciclo aberto longo sai sem aviso; o pico alto
   seguido da virada pode virar ruído; a tela relê a cada volta à tela Contas (a leitura mora no componente); a hora da
   virada soma dias de calendário (`make_interval(days)`, 1 h de diferença numa nuvem com horário de verão; a do
   Supabase é UTC); grupo de contas que ninguém lê há semanas mostra "faltam 7 ou 14 dias" para sempre (texto próprio
   "sem leitura" numa versão futura).
3. **Computadores**: lista, sistema, versão, visto há, conta em uso, conta preferida, ligar computador novo (o código aparece nele e é
   digitado num computador que já usa o Reveza; o painel só acompanha), revogar; atualizações (a linha Nuvem e painel
   com o Atualizar a nuvem, seção 7e; Verificar atualização, Atualizar todos, como atualizar sozinho e o andamento,
   seção 7d).
4. **Uso**: custo equivalente (também em real, pela PTAX de venda do Banco Central, que a CSP libera), tokens (com o
   cache gravado e o relido separados), agentes, sessões por dia, conta, modelo, projeto e computador; leituras do
   período; mapa de calor; ranking; previsão de esgotar; exportar planilha; e o cartão para os stories (1080 x 1920, em
   JPG, desenhado no canvas do navegador com um número agregado e a marca reveza.ia.br). Os agentes são contados pela
   hora em que cada um começou (coluna `agentes` de `uso_tokens`, 0030): antes, o painel somava os agentes das sessões
   que começaram no período, e a sessão de editor fica aberta por semanas (em 30 dias, 1.089 agentes no lugar de
   1.615 no Mac do Paulo). As sessões são as com uso no período, também as que começaram antes.
4b. **Empresas** (0.17.0, migrações 0036 e 0037): o uso separado por empresa ou projeto. Cada conta pode ser marcada
   para uma ou mais empresas (sem marca, atende todas); cada pasta vai para uma empresa por regra (caminho: a pasta e
   tudo dentro; nome: qualquer pasta com esse nome no caminho; título: o agente do OpenBot cujo título ou nome tem o
   texto), e a regra mais específica ganha. A classificação é feita no painel, na leitura (`lib/empresas.ts`): o uso
   não guarda a empresa, então mudar uma regra reorganiza o passado e nada é apagado. A tela mostra custo, tokens,
   trocas, sessões, agentes, contas e pastas por empresa, por dia ou semana, a lista das pastas sem dono e o cadastro
   (com o transbordo: esperar, qualquer conta ou só as escolhidas). As trocas são contadas uma vez: o evento do agente
   leva `para_nuvem` (0.17.0), a decisão da nuvem (com `para` em uuid) fica de fora, e o evento antigo é lido pelo
   último e-mail de conta no texto. A pasta de cada uso é a raiz do repositório git (árvore de trabalho conta como o
   principal; submódulo é ele mesmo), relativa à pasta pessoal, até 300 caracteres. Desde a 0.18.0 a empresa pode
   **separar as contas** (seção 6b): o cadastro tem a chave, e cada empresa separada mostra a conta em uso em cada
   computador. Com a nuvem de antes da 0038, a chave some e o resto segue igual.
   **Relatório do mês** (0.23.0, só painel e só leitura: `lib/relatorio.ts` e `secoes/relatorio-projeto.tsx`): aberto
   pelo botão ao lado dos números por projeto. Usa as mesmas funções da tela (`criarClassificador`,
   `numerosPorEmpresa`, `contasPorEmpresa`, o subprojeto somando no de cima) no intervalo do mês no fuso do navegador
   (`intervaloDoMes`; a hora de uso conta no mês em que começa). A prova de separação copia regras da nuvem pela versão
   MAIS NOVA de cada função: a parte do projeto só separa se está ligada (`rvz_unidade_ligada` e `rvz_modo_real`, 0041;
   não o `separar` da 0039), a conta só deste projeto (`rvz_so_de_separadas`, 0041) e o transbordo
   (`rvz_serve_trilha`, 0044). Cada helper cita a função e a migração que copia; mudar uma delas na nuvem pede a mesma
   mudança no painel, com teste. As regras são as de hoje (a nuvem não guarda o cadastro antigo), então o selo só sai
   com zero mudanças de cadastro na auditoria do dia 1 até agora, de qualquer alvo (`unidade`, `empresa`, `projeto`,
   `empresa_apagar`, `projeto_apagar`, `pasta_empresa`, `pasta_empresa_apagar`, `conta_empresas`, `remover_conta`,
   `desfazer_remocao`; `prioridade` não conta), e com o registro mais velho lido anterior ao dia 1 (sem a contagem do
   PostgREST: a leitura que não chega ao dia 1 vale como incompleta). A auditoria é lida só por administrador (RLS),
   até 1000 linhas; recusa, falha e leitura incompleta tiram o selo, cada uma com o seu texto. Horas são horas
   distintas (`hora`), não linhas. Uso sem conta (antes do agente, ou de conta removida: `uso_tokens.conta_id` vira
   nulo) tira o selo, e projeto separado sem uso no mês não tem selo. O uso de fora sai sem o nome dos outros projetos.
   A janela guarda o último relatório bom de cada mês e projeto e não volta ao esqueleto na releitura de 5 min. A
   impressão esconde o resto da página (`body:has(.relatorio-impressao)`) e, no `@media print`, põe as cores do tema
   claro na janela. Para a prova de um mês passado deixar de depender das regras de hoje, cada linha de uso teria de
   gravar a unidade decidida naquela hora (versão própria, no agente e na nuvem).
5. **Plano da semana** (até a 0.12.0): saiu do menu na 0.13.0. O ritmo da semana virou o selo **Gastando rápido** na tela
   Contas, e o endereço `/plano` abre Contas.
6. **Troca automática**: liga e desliga, modo (só no limite, limiar, rodízio), limiares, intervalo, ordem, agenda.
7. **Alertas**: canais (Telegram, e-mail, webhook, notificação no celular), quais eventos, botão de teste; e, por navegador, o aviso de troca de conta com notificação e som enquanto o painel está aberto.
   A folga acabando (0.13.0, migração 0032) avisa antes de faltar conta: com duas ou mais contas em atividade e no
   máximo uma abaixo do aviso, o `vigiar` grava o alerta com a conta que libera primeiro e a hora (no máximo um a cada
   6 horas), e a Visão geral mostra a mesma faixa.
   A troca que não firmou (0.4.5) é um desses eventos: o computador grava um erro com `motivo: troca_falhou` e os ids
   das contas quando a troca não firma depois de 3 tentativas, ou quando a conta que a nuvem atribuiu não entra há 5
   minutos e 3 buscas; um gatilho da nuvem (migração 0023) lê só os ids e escreve o alerta com o nome do computador e
   os e-mails das tabelas dela, no máximo um por computador por hora.
   O **uso estranho** (0.24.0, migração 0054, `rvz_vigiar_uso_estranho`, um passo à parte do `vigiar`) só avisa: olha
   a hora H que terminou há mais de 1 h (a hora cheia de agora menos 2 h) e, por conta que não está saindo, compara a
   mediana das leituras limpas da janela de 5 h (como na 0053: não destoa 5 pontos dos dois vizinhos) em H e em H-1,
   com 3 ou mais de cada lado. Subiu 10 pontos ou mais sem nenhuma resposta do Reveza nessa conta em H-1, H e H+1
   (`uso_tokens`): alerta `uso_estranho`, que diz "pode ser uso fora do Reveza". Enquanto algum computador ativo em H
   (não revogado, já registrado, visto da hora antes de H até o fim de H+1) não deu notícia depois do fim de H+1, a
   hora não é julgada (o uso dele pode chegar atrasado); o que parou antes de H não segura nada (revisão da 0.24.0:
   antes, um computador parado por dias segurava todas as horas desse tempo, que nunca voltavam a ser julgadas, porque
   a janela anda; o custo aceito: um computador que perdeu a nuvem antes de H e seguiu usando a conta pode gerar um
   aviso a mais, que já diz "pode ser"); no máximo um aviso por conta a cada 24 h. A mediana, e não a soma das subidas, é o que
   deixa de fora a leitura falsa alternada. O **resumo da semana** (`resumo_semana()`, só do serviço) vai na ação
   `resumo` do cron da meia-noite UTC às segundas, só aos canais que marcaram `resumo_semana`, depois do resumo do dia;
   a falha dele não desfaz o do dia, e a função nem é chamada quando nenhum canal o marcou. Leva o custo dos últimos 7
   dias e dos 7 anteriores, as trocas, os 5 projetos que mais custaram e os avisos por motivo. Canal e webhook antigos
   não ganham os dois eventos sozinhos. A lista da tela Alertas é a mesma da restrição `alertas_eventos_check` da
   migração mais nova (teste N9b).
   O **possível gasto à toa** (0.24.0, só painel, `lib/gasto-a-toa.ts` e `secoes/gasto-a-toa.tsx`, na tela Uso)
   aponta, sem afirmar desperdício: rotina que roda muitas vezes (mesma pasta, 20 ou mais sessões em 3 ou mais dias, 4
   ou mais por dia, mediana até 15 min, US$ 5 ou mais), conversa que relê demais (50 ou mais respostas, 300 mil tokens
   por resposta, US$ 5 ou mais) e sessão 5 vezes acima da mediana do próprio projeto (projeto com 5 ou mais sessões,
   US$ 20 ou mais). A saída por resposta não separa nada (medido em 30/11/2026) e ficou de fora.
8. **Integrações**: chaves de API, webhooks de saída, exemplos prontos (n8n, curl, script).
9. **Time**: membros, papéis, convites, auditoria.
10. **Minha conta**: senha, verificação em duas etapas, sessões abertas, idioma.
11. **Como funciona**: diagrama animado do caminho (login oficial no computador, cofre cifrado, nuvem decide,
    computador troca) e da regra de alternar, com exemplos.
12. **Saúde**: o resultado do `doctor` de cada computador, atraso da busca, versão.

Modo demonstração: `?demo=1` ou instalação `--demo` liga dados de exemplo gerados no próprio navegador, sem nuvem.

### 9b. Quanto o painel e a agenda pesam no banco (0.26.1)

No plano grátis do Supabase o banco tem pouca memória, e o que passa dela vai para o disco, que tem um orçamento
diário de leitura e escrita. O tamanho dos dados pesa pouco; o que pesa é a quantidade de leituras e gravações.
- O painel (`dados/contexto.tsx`) relê o instantâneo a cada 30 s com a aba visível. Com a aba escondida não relê, e relê
  uma vez ao voltar; relê também quando a rede volta e depois de cada ação. As consultas que dependem do instantâneo
  (uso de hoje, conselheiro de contas) seguem a mesma regra, porque só releem quando ele muda.
- O painel não usa o Realtime do Supabase (0.34.2). Até a 0.34.1 ele abria um canal para sete tabelas e, com o canal
  "inscrito", relia só a cada 5 minutos. O aviso não chegava: a publicação `supabase_realtime` nasce vazia, nem o
  instalador nem as migrações põem tabela nela, e o canal responde `SUBSCRIBED` do mesmo jeito (o erro vem depois, num
  evento `system`). Publicar as tabelas não compensa: `computadores` e `uso_janelas` são gravadas a cada busca de cada
  computador, o banco passaria a decodificar e a conferir a regra de membro em cada gravação para cada painel aberto,
  também com a aba escondida, e o aviso sem parar faria o painel reler a cada 15 s, o dobro de leituras.
- Ligado, atrasado ou parado (`estadoComputador`, em `dados/derivados.ts`): ligado enquanto o último sinal cabe no
  ritmo da busca (`intervalo_s`) mais 25 s, e nunca menos de 30 s; atrasado até 2 minutos, a mesma régua da nuvem;
  parado depois disso. O ligado e o atrasado recebem pedidos (Entrar, liberar um computador novo). A nuvem entrega um
  pedido só nos primeiros 2 minutos; passado isso sem resposta, a tela o dá por vencido (`useComando`).
- O fim de um login pedido no painel (0.34.3, `lib/fim-do-login.ts` e `useFimDoLogin`) não espera a releitura: com a janela
  do Entrar aberta, ela lê a cada 3 s só os eventos de login daquele computador, desde o pedido (índice `eventos_em`). São dois:
  o do agente, com o número do login e se deu certo, e o da nuvem quando `agente_registrar_conta` guarda o login novo. Só o
  segundo vale "Pronto": a conta em uso noutro computador termina o login e a nuvem recusa o registro. A tela avisa antes do
  clique (`quemSegura`) e, se a pessoa seguir, diz que o login novo ficou guardado no computador, à espera (`espera: true`, agente
  0.34.4), ou, no computador de antes disso, que não foi guardado. O login próprio não tem o segundo evento: a prova dele é a linha na nuvem.
- A agenda grava uma linha por execução em `cron.job_run_details`, que o pg_cron nunca apaga (umas 5 mil por dia). A
  tarefa `reveza-limpeza-registro` (migração 0063, só no Supabase, 04:37 UTC) apaga as execuções terminadas há mais
  de 3 dias das tarefas do Reveza e das que já não existem; a em andamento e o registro de tarefas de outros sistemas
  no mesmo banco ficam. Separada da `reveza-limpeza`: se uma falhar, a outra segue.
- O "Tempo de atualização" de Troca, Ajustes (`intervalo_s`) é a frequência da busca de cada computador: 30 s pesa
  metade de 15 s.
- O Uso lê o período por `painel_uso` (0.30.0), numa chamada só. Antes eram páginas de 1.000 linhas de `uso_tokens`,
  uma depois da outra (90 dias: 32), e a regra de leitura rodava em cada linha, também nas puladas pelo OFFSET; uma
  página acima dos 8 s do papel do painel derrubava a leitura inteira. A regra de membro de `uso_tokens`, `sessoes` e
  `uso_provedores` agora roda uma vez por consulta (`(select public.rvz_eh_membro())`). Sem a função (nuvem de antes),
  o painel volta às páginas, com ordem estável.
- `useConsulta` (0.30.0): o filtro trocado não entrega os dados do filtro anterior (mostra carregando e, se a leitura
  falhar, o erro com "Tentar de novo"); a releitura do mesmo filtro e a troca de idioma mantêm os dados até a nova
  chegar.

## 10. Instalador (no padrão do Claquete)

`npx github:<dono>/reveza` com `--atualizar`, `--desinstalar`, `--sem-nuvem`, `--demo`, `--doctor`, `--dominio`, `--ajuda`
(e, para uso do agente, `--publicar-nuvem`, 7e).
Passos: conferência do sistema, agente e mod, ligar a uma instalação que já existe (só computador novo com o código do
painel), nuvem (token do Supabase, cria o projeto, aplica o banco e as funções, cria o administrador com verificação em
duas etapas, cria a identidade do computador e a chave do cofre; o token da Vercel é pedido aqui também), serviço,
painel (publica, cabeçalhos; domínio: subdomínio próprio com o passo a passo na Cloudflare, ou o da Vercel; interface:
React Bits grátis baixado, o repositório não traz código do React Bits), contas (login oficial de cada uma), alertas
(canal escolhido, mensagem de teste), prova final (`doctor` e um comando do painel chegando ao computador).

As etapas são numeradas de 1 a N só com as que rodam naquele caminho (`instalador/lib/etapas.mjs`): computador ligado,
atualização e `--sem-nuvem` têm menos etapas, sem número pulado. Numa atualização com nuvem, deixar o token do Supabase
em branco mantém a nuvem e o painel como estão, e as etapas seguintes saem com o total novo.

A troca automática não é pergunta: a instalação nova grava ligada, antes do limite (avisa em 90%, troca em 95%), na
nuvem ou, com `--sem-nuvem`, no estado local; muda no painel. Atualizar, ligar e `--importar` não gravam troca (fica a
que já vale; o `--com-nuvem` leva para a nuvem a do estado local). O banco nasce com a troca desligada; quem a liga é o
instalador.

Domínio do painel: sem escolher, o endereço gratuito da Vercel (`<projeto>.vercel.app`, com HTTPS). `--dominio
<subdomínio>` liga ou troca o domínio (na instalação sem pergunta; no `--atualizar`, com os tokens) e `--dominio vercel`
volta ao endereço da Vercel; `REVEZA_DOMINIO` continua valendo. O passo a passo do registro é neutro de provedor, com a
dica da Cloudflare (proxy desligado) como observação.

No fim da instalação (e do `--atualizar` com os tokens), a oferta da atualização completa (7e), padrão não; com `--sim`
ou sem terminal, fica desligada. Depois de publicar, o instalador grava na nuvem `nuvem_versao`, `publicado` e
`painel_publicacao`.

Na hora de pedir cada token, o instalador abre a página de criá-lo (`open`, `xdg-open` ou `explorer.exe`), só com
tela e pergunta: nunca com `--sim` ou sem terminal, por SSH sem tela, ou com o token já no ambiente; numa atualização,
em que o token do Supabase é opcional, essa página não abre. Falhar ao abrir não para nada: o endereço fica impresso.

**Idioma.** O instalador pergunta o idioma no primeiro passo (português ou inglês) e o grava em
`~/.reveza/instalacao.json` (campo `idioma`); `--idioma pt|en` pula a pergunta. O agente lê esse campo a cada execução, e
o mod lê pelo caminho absoluto: os dois falam o idioma escolhido na instalação. No painel o idioma é de cada pessoa:
fica no navegador (localStorage) e na conta dela (`membros.idioma`), e não muda o de ninguém.

**Instalação por conversa (0.24.0, item 19):** a habilidade `reveza-instalar` mora no plugin do mod
(`mod/skills/reveza-instalar/SKILL.md`): chega a quem já usa o Reveza e a quem só adicionou o marketplace do
repositório no Claude Code (`/plugin marketplace add dantaspaulo/reveza` e `/plugin install reveza@reveza`). Ela confere
o computador (só lê), pergunta o jeito, roda sozinha só o que não tem segredo (`--sem-nuvem --sim`), entrega o comando
dos jeitos com token ou código para a pessoa rodar no terminal dela (segredo nunca passa pelo chat), confere com
`status` e `doctor --so-ver` (o doctor sem `--so-ver` conserta e mexe em conta) e oferece a barra no macOS perguntando
antes. `instalador/testes/habilidade.test.mjs` confere que cada opção e cada comando citados existem.

O marketplace do GitHub e o da pasta do programa têm o mesmo nome (`reveza`), e o Claude Code recusa a segunda origem
(`name_taken`, visto com o claude 2.1.332 numa configuração temporária em 30/11/2026). Quem adicionou o do GitHub antes
de instalar fica com ele: o `instalarMod` atualiza esse marketplace e instala ou atualiza o `reveza@reveza` dele com a
porta, sem tirar nada (`instalador/testes/mod.test.mjs`). Nesse caso o mod segue a ponta do GitHub, e não a pasta do
programa. Com o da pasta do programa, o plugin é lido no lugar: a versão nova do mod (e a habilidade) vale na próxima
sessão depois de atualizar o programa. A habilidade custa poucas dezenas de tokens fixos por sessão (a descrição) e o
resto só quando é usada.

## 11. Segurança do painel publicado

CSP restrita (`script-src 'self'`, `connect-src` só o Supabase da instalação), HSTS, `frame-ancestors 'none'`,
Permissions-Policy, um domínio só (o `*.vercel.app` redireciona), limite de tentativas no login (o do Supabase e,
se a pessoa usar a Cloudflare na frente, uma regra de limite de taxa e o Turnstile), nada de mapa de código no ar.

## 12. Fora do repositório

Credenciais de qualquer tipo (o pre-commit recusa), código do React Bits, e-mails e dados de qualquer conta real.

# Versões

Formato: [versão semântica](https://semver.org/lang/pt-BR/). A versão de cada entrega fica no `package.json`, na tag do
Git (`vX.Y.Z`) e na página de versões do GitHub, sempre iguais.

- **X.0.0**: mudança grande, que pode exigir reinstalar ou mudar o jeito de usar.
- **X.Y.0**: melhoria ou recurso novo que não quebra nada.
- **X.Y.Z**: correção.

## 0.34.7 · 01/01/2027

Mais três cuidados com chave e senha. Mudam o programa dos computadores e a nuvem, e não há nada a fazer.

### O que muda

- **Cada computador confere os próprios registros.** Uma vez por dia o Reveza procura na pasta de registros dele algo com cara de senha, chave ou
  login. Se achar, a página Saúde do painel e o `reveza doctor` dizem quantos e de que tipo, e o que fazer. O valor nunca aparece, nem um pedaço dele.
  Se não der para ler tudo, ele também avisa. A busca reconhece o formato das chaves mais comuns; uma senha sem formato próprio passa sem ser vista.
- **Um computador que você revogou pode voltar.** Antes, se ele ainda tivesse a chave do cofre, a volta parava num erro. Agora é o caminho de um
  computador novo: no painel, Computadores, Ligar computador novo; nele, o instalador com `--ligar`; e o código que aparece na tela é digitado num
  computador que já está dentro. Sem isso ele continua de fora, como antes.
- **A chave do cofre só é criada quando a nuvem confirma que ainda não existe uma.** Se ela não responder, o comando tenta de novo por 2 minutos e
  avisa, em vez de criar uma segunda chave, que um computador não abriria do outro. E, se a chave faltar, as mensagens dizem o comando certo.
- **Limpeza do histórico de gravações do painel.** A nuvem guardava para sempre uma linha por mudança feita em projetos e pastas. Agora apaga, uma vez
  por dia, as que têm mais de 90 dias. Contas, projetos, computadores e uso não são tocados.

Para quem mantém o código: os testes passam a rodar no Node 24. Para usar o Reveza, o mínimo continua o Node 20.19.

## 0.34.6 · 31/12/2026

Conserto do computador que ficava sem trocar de conta depois de uma falha rápida da nuvem. De hora em hora cada computador renova o acesso
dele à nuvem. Se nessa hora o Supabase respondesse com uma página de aviso (excesso de pedidos, por exemplo), o computador perdia o acesso e
não pedia outro: a conta em uso seguia a mesma até encher, o painel o mostrava parado, e só religar o Reveza resolvia. Vem desde a primeira
versão. Muda só o programa dos computadores, e não há nada a fazer.

### O que muda

- **O computador volta sozinho.** Ele guarda o acesso que ainda vale, tenta renovar de novo e, se precisar, entra outra vez.
- **Com excesso de pedidos, ele espera em vez de insistir:** 30 segundos, depois 1 minuto, 2, 4, 8 e 10, sem bater na nuvem no meio. E, quando
  várias partes do programa precisam entrar ao mesmo tempo, sai um pedido só.
- **O estado diz a verdade.** O `reveza status` e o `reveza doctor` diziam "nuvem online" com o computador do lado de fora. Agora mostram que ele
  está sem a nuvem, e quando é ela que mandou esperar.
- **Uma atualização feita durante a espera não volta para a versão anterior.**

Se um computador seu parou de aparecer no painel, mas está ligado e com internet, é este o caso: ele também não recebe a atualização sozinho.
Reinicie esse computador, e ele entra de novo e se atualiza.

## 0.34.5 · 31/12/2026

Mais proteção para o código do login. Quem entra numa conta por outro aparelho cola no painel o código que a página do login mostra, e ele
passa pela nuvem até o computador. Mudam o programa dos computadores, o painel e a nuvem, e não há nada a fazer.

### O que muda

- **O código sai do seu navegador já cifrado.** Só o computador que abriu aquele login consegue abri-lo, e a chave fica
  só na memória dele, sem ir para o disco.
- **O pedido com o código vence sozinho na nuvem, em poucos minutos,** se o computador não o buscar. É só pedir o login outra vez.
- **As mensagens do login não repetem o código colado,** nem quando o login não termina.

Vale com o painel e o computador nesta versão. Cada um se atualiza na sua hora, e o Entrar segue funcionando no meio do caminho.

## 0.34.4 · 30/12/2026

Conserto para quem usa a mesma conta em mais de um computador. Entrar de novo pelo computador B numa conta que o computador A estava usando
não adiantava: a nuvem recusava o login novo sem avisar, e ele se perdia quando a conta voltava para o B. Mudam o programa dos computadores
e o painel; a nuvem é a mesma.

### O que muda

- **O login novo não se perde mais.** Ele fica guardado no computador em que você entrou e vai para a nuvem sozinho, em até 5 minutos,
  quando o outro soltar a conta. Ninguém perde o acesso no meio: quem está com ela segue com o login de antes até trocar.
- **Entre dois logins da mesma conta, vale o que foi feito por último.** O Reveza olhava só a validade do acesso, que anda a cada
  renovação, e um login perto de acabar passava por mais novo que o de hoje. Agora ele olha a data em que cada login acaba.
- **Antes de trocar, o Reveza confere que o login guardado ainda abre a conta.** Se ele foi cancelado enquanto esperava, fica valendo o que a
  conta já usava.
- **A tela diz o que vai acontecer.** Antes de você clicar, ela avisa que a conta está em uso noutro computador e que o login novo espera.
  Depois, diz em qual ele ficou guardado. Com o computador numa versão anterior a esta, o aviso segue sendo que ele não fica.

Vale com todos os computadores nesta versão. Um que ainda esteja na anterior pode voltar com o login de antes até se atualizar; o novo fica
guardado no outro e entra depois.

## 0.34.3 · 30/12/2026

Conserto do Entrar pelo painel. A janela do login abria no computador e a pessoa entrava, mas a tela não ficava sabendo e seguia pedindo um
código comprido. Colado, ele voltava como erro ("o login já terminou"), com a conta já dentro. Só o painel muda.

### O que muda

- **Com a janela aberta no computador, a tela não pede código.** Ela diz em qual janela entrar, confere aquele login a cada 3 segundos, avisa
  "Pronto" quando ele termina e se fecha sozinha. O endereço e o código continuam lá para quem está longe do computador, em "Estou em outro
  aparelho".
- **"Pronto" só com o login guardado.** Entrar pelo computador B numa conta em uso no computador A termina o login e não troca o que vale:
  só quem está com a conta pode trocar. A tela agora avisa isso antes de você clicar, com o nome do computador que está com ela, e, se o
  login não ficar guardado, diz qual é a situação do de antes. Antes, nada dizia.
- **O código colado depois do fim não vira erro.** Se a conta já entrou, a tela mostra que deu certo.
- **O computador que não abre janela vem marcado na lista** (um servidor sem tela, por exemplo) e não vem mais escolhido quando há outro que
  abre. O computador em que você entrou da última vez, neste navegador, vem primeiro.
- **O login que ninguém terminou em 15 minutos diz que o tempo acabou**, e o que entrou na conta errada mostra o motivo.
- O Pedir diagnóstico, em Computadores, também avisa quando o computador não pega o pedido a tempo.

## 0.34.2 · 30/12/2026

Conserto do painel. Com os computadores ligados e em dia, o Entrar de novo podia responder "Nenhum computador ligado agora", e as
telas mostravam "Atrasado" ou "Parado" em quem estava funcionando, até por alguns minutos. A troca de conta não era afetada: ela é
decidida na nuvem. Só o painel muda; o programa dos computadores e a nuvem são os mesmos.

### O que muda

- **"Ligado" acompanha o "Tempo de atualização"** (Troca automática, Mais ajustes). O painel dava o computador por atrasado com mais
  de 30 segundos sem notícia, um limite feito para quem conversa com a nuvem a cada 5 segundos. Com o tempo em 30 segundos, todos
  passavam do limite sem ter atrasado nada, e sumiam da lista do Entrar. Agora o limite é o tempo escolhido mais 25 segundos.
- **O Entrar aceita o computador atrasado.** Até 2 minutos sem notícia ele continua na lista, com "(atrasado)" ao lado, e pega o
  pedido quando voltar a conversar com a nuvem. Com outro em dia, ele só é usado se você o escolher. Vale também no "Entrar neste
  computador" e na escolha de quem libera um computador novo.
- **O pedido que o computador não pegou em 2 minutos diz isso na tela.** A nuvem não o entrega mais depois desse tempo, e a janela
  ficava esperando sem fim. Atualizar, Corrigir e Rodar agora dizem o mesmo, no lugar de "expirado" ou de nada.
- **O painel aberto relê a nuvem a cada 30 segundos.** Desde a 0.26.1 ele podia ficar 5 minutos sem reler, contando com um aviso ao
  vivo do banco que a instalação do Reveza nunca ligou: o canal dizia "inscrito", e nada chegava. O canal saiu, e com ele as
  consultas que fazia à toa no banco. Com a aba escondida o painel segue sem reler, e relê na hora em que você volta.

## 0.34.1 · 27/12/2026

Conserto para quem usa a opção "Emprestar a conta de um computador fora do ar" (Troca automática, Mais ajustes). Algumas vezes por
dia, conversas abertas paravam com "Your Claude sign-in expired", sem que login nenhum tivesse acabado.

### O que muda

- **A renovação do login não derruba mais as conversas.** Com a opção ligada, quem renova o login da conta em uso é o Reveza, e
  renovar cancela na hora o acesso que as conversas usam. O acesso novo só chegava a elas depois de o Claude responder a uma
  pergunta curta, um ou dois segundos mais tarde, e a conversa que tentava duas vezes nesse intervalo parava. Agora ele chega assim
  que existe, a tempo da segunda tentativa.
- **Trocar de conta quase nunca renova o login no meio do trabalho.** O Reveza renovava poucos segundos depois de cada troca. Essa
  renovação só serve ao empréstimo, e agora espera o computador ficar 2 minutos sem uso. Continua na hora a do login que vence em
  menos de 2 horas, com o computador em uso ou não.

### Bom saber

- A conversa que já tinha parado com esse aviso volta com uma mensagem qualquer: não precisa entrar de novo.
- Quem trabalha sem parar logo depois de uma troca só passa a poder emprestar a conta depois da primeira pausa de 2 minutos. O
  empréstimo já esperava essa pausa.
- Com a opção desligada, que é como ela vem de fábrica, nada disto acontecia e nada muda.

## 0.34.0 · 26/12/2026

O login de cada conta do Claude dura cerca de um mês, e só entrar de novo o estende. Ele acabava sem aviso, e a conta caía no meio
do trabalho. Agora o Reveza sabe a data, mostra e avisa antes.

### O que muda

- **A tela Contas diz até quando vale o login de cada uma**, com dia e hora. O Claude diz que ele pode parar até 3 dias antes da
  data; perto disso, a linha muda de cor, diz a partir de quando e traz o Entrar de novo junto. A Visão geral mostra uma faixa só,
  com todas as contas nesse estado.
- **O alerta "Login perto de vencer" passa a sair.** Ele já existia na lista de alertas, e nada o disparava. São dois por login: 7 dias
  e 2 dias antes de ele poder parar, pelos canais em que você já o marcou (Telegram, e-mail, webhook ou celular). Várias contas na
  mesma hora vão numa mensagem só. Quem entra de novo para de receber, e o aviso volta no mês seguinte.
- **Entrar antes da hora ficou claro.** Perto do fim, a janela do Entrar de novo convida a entrar, em vez de dizer que a conta já
  entrou; e, quando termina, diz até quando o login novo vale. Antes ela nunca dizia que tinha dado certo a quem entrava cedo.
- **Entrar de novo numa conta em uso vale na hora.** O login novo ficava guardado, as conversas seguiam com o antigo, e a troca de
  conta seguinte podia pôr o antigo no lugar do novo. Agora ele entra em uso assim que o login termina, sem parar as conversas.

### Bom saber

- As datas aparecem quando o computador que guarda o login da conta chega a esta versão. Quem já está dentro do prazo nessa hora
  recebe um aviso só, o do prazo mais perto.
- Sobe para a nuvem a data, e nada além dela: o login continua cifrado, com a chave que só os seus computadores têm.
- Sem data e sem aviso: a conta do Antigravity, a que já pede login, a que está saindo do Reveza e a de um computador em versão
  antiga. A conta pausada mostra a data, e não avisa.
- O Claude pode derrubar um login por outros motivos (a senha trocada, por exemplo), e isso nenhuma data prevê: aí vale o aviso de
  sempre, o de que a conta precisa entrar de novo.

## 0.33.9 · 26/12/2026

Conserto da opção "Emprestar a conta de um computador fora do ar" (Troca automática, Mais ajustes). Muda só a decisão, na nuvem, e
o texto da opção no painel: o programa dos computadores e o lançador são os mesmos. Com a opção desligada, como ela vem de fábrica,
nada muda.

### O que muda

- **Quem está trabalhando não perde mais a conta por ficar sem falar com a nuvem.** Se o Reveza parasse num computador, ou só a rede
  até a nuvem caísse, a nuvem o dava por dormindo depois de 15 minutos a 1 hora, e a conta em uso podia ir para outro. Agora a conta
  só sai depois que o login guardado daquele computador vence, porque até lá as conversas dele ainda podem usá-la.
- **O empréstimo demora mais para sair:** em geral de 2 a 8 horas depois da última notícia do computador, e não mais de 15 minutos a
  1 hora. O notebook que passa a noite ou dias dormindo segue emprestando a conta dele; o que acorda sozinho no meio do sono e, nesse
  instante, renova o login empresta mais tarde, ou não empresta.
- **O aviso de que a conta não foi emprestada porque o login não estava guardado** só aparece quando esse é o único motivo: ele também
  espera o login vencer.

### O que continua igual

- Com o Reveza parado, ou sem a nuvem, as conversas daquele computador pedem login quando o acesso vence, e o `/login` resolve. Se a
  conta já tiver sido emprestada, os dois computadores gastam o limite dela juntos até ele voltar a falar com a nuvem.
- Quem bateu o limite e não tentou mais nada por 5 horas não recebe a conta sozinho: a próxima mensagem a pede de novo, na hora.

## 0.33.8 · 26/12/2026

Consertos pequenos no Antigravity (o segundo assistente que o Reveza atende) e num aviso do Claude. Muda só o programa dos
computadores. A regra de quem fica com cada conta, o lançador, o painel e o banco da nuvem são os mesmos.

### O que muda

- **Entrar de novo funciona também na conta do Antigravity que ficou sem nome.** A conta que um computador recebeu até a 0.33.5 podia
  ficar nele sem o e-mail dela, e o Entrar de novo do painel respondia "e-mail inválido", mesmo com a conta pedindo login. Agora o
  login abre, e a conta ganha o nome quando ele termina, se for mesmo o do e-mail pedido. Se a pessoa entrar em outra conta, nada muda
  nela. E o e-mail que já é de outra conta do Antigravity no computador não é aceito no lugar.
- **O login que não se sabe de quem é ganha uma cópia só.** Com duas sessões do Antigravity abertas em contas que o Reveza não conhece,
  uma tomava o lugar da outra e cada volta deixava mais uma cópia em `~/.reveza/copias`. Agora o Reveza olha se já guardou aquele
  login. Nenhuma cópia que já existe é apagada.
- **O aviso de que a nuvem não deu a posse da conta em uso, no Claude, sai de novo quando o problema volta.** Antes, a segunda vez na
  mesma conta passava calada até o Reveza religar.

## 0.33.7 · 26/12/2026

Conserto do lançador do Claude Code, o atalho que abre cada conversa na conta do projeto dela. Muda só ele: o programa dos
computadores, a troca de contas, o painel e o banco da nuvem são os mesmos. Para quem não separa conta por projeto, ou usa Windows,
nada muda.

### O que muda

- **Entrar à mão com uma opção antes do comando não mexe mais no login do projeto.** Numa pasta de projeto com conta própria,
  `claude --verbose auth login` (ou com `--dangerously-skip-permissions`, comum em atalho do terminal) punha o login novo no lugar do
  da conta do projeto. Agora vale o mesmo que com `claude auth login`: o login entra no computador, fora da conta do projeto.
- **Comando com uma dessas duas opções antes não espera mais a conta do projeto.** `claude --verbose mcp list`, `doctor`, `update` e os
  outros que não abrem conversa rodam na hora, também sem conta livre. Antes esperavam até 12 minutos e podiam sair sem rodar. Ficam de
  fora `kill`, `logs`, `rm` e `stop`: com uma opção antes, o Claude Code os lê como o texto de um pedido.
- **O mesmo para quatro comandos que o Claude Code não mostra na ajuda:** `workspace-trust` e `edit-hook`, que a extensão do VS Code
  chama, `project purge` e `sandbox status`.
- **`claude config` e `claude migrate-installer` são tratados como conversa.** Eles não existem mais no Claude Code: o que se escreve
  ali vira um pedido, e num projeto sem conta livre ele abria na conta em uso, fora da conta do projeto.
- **`claude plugin eval` e `claude auto-mode critique` também esperam a conta do projeto**, porque os dois chamam o modelo. O mesmo vale
  para um comando com `--bg` ou `--tmux`, que o Claude Code abre como uma conversa.

Com qualquer outra opção antes do comando (`--model`, `--debug` e as demais), nada muda: o lançador trata como conversa, porque a
palavra seguinte pode ser o valor da opção. Por isso, numa pasta de projeto, entre à mão com `claude auth login`, sem opção antes: com
uma dessas outras, o login novo ainda toma o lugar do da conta do projeto.

## 0.33.6 · 25/12/2026

Conserto da troca de conta no Antigravity (o segundo assistente que o Reveza atende): o login de uma conta não vai mais para o
lugar do de outra. Muda só o programa dos computadores. A troca do Claude, a regra de quem fica com cada conta, o lançador, o
painel e o banco da nuvem são os mesmos.

### O que muda

- **Entrar à mão em outra conta no Antigravity não apaga mais o login de nenhuma.** O Antigravity não diz de que conta é o login
  em uso. Se a pessoa entrava à mão numa conta que o Reveza não conhecia, a troca seguinte guardava esse login no nome da conta
  de antes, por cima do dela, e ele ia assim para o cofre. Agora, quando dá para saber de que conta é, ela entra no rodízio como
  no Claude, e a troca que a nuvem mandar segue valendo. Na dúvida, o Reveza não grava por cima de ninguém, guarda uma cópia do
  login antes de pôr outra conta no lugar e avisa uma vez, no `reveza status`. Vale também para uma sessão antiga, que ficou
  aberta e regravou o login dela: ele não toma o lugar do de outra conta, nem do novo, e o da conta em uso volta sozinho.
- **Entrar de novo na conta em uso passa a valer na hora.** Antes, o login velho voltava para o lugar, e a troca seguinte ainda o
  gravava por cima do novo.
- **Com um login do Antigravity aberto pelo painel, a troca de conta espera ele terminar**, mesmo quando ele começa no meio dela.
- **A conta do Antigravity removida no painel sai do disco**, com o login dela, passados os 10 minutos de desfazer. Antes, ela
  saía da lista e o login ficava, embora o registro dissesse que tinha sido apagado. O que uma versão anterior já deixou no disco
  fica onde está, em `~/.reveza/contas-agy`.
- **Detalhes.** A conta que pedia login deixa de pedir assim que a pessoa entra de novo. O aviso de que não há conta livre não some
  mais por causa do aviso de posse, nem o contrário. A pasta que não sai do disco aparece uma vez no registro. A conta que
  chegava do cofre sem nome ganha o dela. E o login pedido pelo painel confere de novo, na hora de começar, se há uma sessão do
  Antigravity aberta.

Se uma versão anterior já misturou dois logins, entre de novo, pelo painel, na conta que ficou com o login errado.

## 0.33.5 · 25/12/2026

Conserto do fim do login no Antigravity (o segundo assistente que o Reveza atende), igual ao que a 0.33.3 fez no Claude. Mudam
o programa dos computadores e um detalhe do painel, que no Entrar de novo do Antigravity passa a dizer também qual é a conta. A
regra de quem fica com cada conta, o lançador e o banco da nuvem são os mesmos.

### O que muda

- **Entrar numa conta do Antigravity não se perde mais por uma falha de um instante.** Se o arquivo do login não abria bem na
  hora em que ele terminava, ou se o cadastro da conta falhava, o Reveza devolvia o login de antes por cima do novo, e o novo
  sumia. Agora ele guarda o novo à parte, avisa que não precisa entrar de novo e tenta sozinho a cada minuto, mesmo que o
  Reveza religue no meio.
- **A conta que estava em uso no Antigravity volta sempre.** Antes, se o Reveza parasse no meio de um login, ela não voltava.
- **A conferência que ficou para depois segue as mesmas regras.** Outro e-mail não entra. Um login cancelado, ou de uma conta
  removida no painel, não volta sozinho. A exceção é a mesma do Claude: a conta que só existia na nuvem e foi pedida pelo
  Conectar, com o e-mail digitado. E, numa conta que já está neste computador, ele não toma o lugar de um login mais novo feito
  em outro.
- **O registro ficou mais curto e mais claro.** A conta de um projeto que não entra porque o cofre de senhas não respondeu
  aparece uma vez, com o nome do projeto, e não uma vez por minuto. E, no Mac, o registro diz quando o chaveiro não apagou um
  login que devia sair.

### Quem precisa fazer alguma coisa

- Ninguém: os computadores se atualizam sozinhos. A exceção é a da 0.33.1: o computador que parou de se atualizar sozinho
  precisa de um clique em Atualizar, em Computadores, no painel.

## 0.33.4 · 25/12/2026

Um comando do Claude Code deixa de esperar conta à toa. Muda uma palavra no lançador (o arquivo que abre o Claude Code nos
computadores que separam as contas por projeto). O agente, o painel e a nuvem são os mesmos.

### O que muda

- **O `claude accept-program` roda na hora, também numa pasta de projeto sem conta livre.** Ele só libera um programa que foi
  movido ou instalado agora, e não abre conversa. O Reveza o tratava como conversa: podia esperar até 12 minutos por uma conta
  do projeto e, sem ela, sair sem rodar.

### Quem precisa fazer alguma coisa

- Ninguém: os computadores se atualizam sozinhos. A exceção é a da 0.33.1: o computador que parou de se atualizar sozinho
  precisa de um clique em Atualizar, em Computadores, no painel.

## 0.33.3 · 25/12/2026

Conserto de um defeito antigo no fim do login. Mudam o programa dos computadores e um detalhe do painel, que no Entrar de novo
passa a dizer também qual é a conta. A regra de quem fica com cada conta e o banco da nuvem são os mesmos.

### O que muda

- **Entrar numa conta não se perde mais quando o cofre de senhas do computador não responde na hora.** O Reveza dizia "o login
  não terminou" e apagava a pasta, às vezes com o login dentro. Agora ele diz que o cofre não respondeu, guarda tudo e confere
  sozinho a cada minuto. Se o login deu certo, a conta aparece, mesmo que o Reveza religue no meio.
- **O Reveza que para no meio de um login também não esquece o que foi pedido.** Ao religar, ele confere a mesma conta. Antes,
  um login feito só para aquele computador podia entrar como o comum, e uma conta errada podia entrar no lugar da pedida.
- **No Mac, o Reveza lê o login também onde o Claude Code o guarda quando o chaveiro está trancado:** um arquivo na pasta da
  conta. Antes ele só olhava o chaveiro, e um login que tinha dado certo parecia não existir.
- **A conferência que ficou para depois segue as mesmas regras.** Se a pessoa entrou com outro e-mail, a conta errada não
  entra. O login feito só para aquele computador continua só dele. Isso vale também quando a internet falha bem na hora de
  saber de quem é o login: antes, essa conta entrava sem a conferência do e-mail. Um login cancelado, ou de uma conta
  removida no painel, não volta sozinho depois. A exceção é a conta que só existia na nuvem e foi pedida pelo Conectar, com
  o e-mail digitado.
- **Se o login vence enquanto espera, o Reveza o renova antes de usar.** Se não conseguir, avisa uma vez que é preciso entrar
  de novo, sem apagar nada. E, numa conta que já está neste computador, ele não toma o lugar de um login mais novo feito em
  outro.
- **O login antigo de uma conta só sai quando o novo está guardado de verdade.** O Reveza relê o novo antes de trocar.
- **A conta parada do Antigravity não pede mais para entrar de novo** quando o arquivo dela só não abriu naquele momento.
- **Um arquivo de login cortado não segura mais a conta no computador.** Ele era tratado como falta de resposta, e a conta
  nunca terminava de sair.
- **O registro diz uma vez que o cofre de senhas não respondeu**, e não uma vez por tentativa, na leitura das contas e na
  troca pedida pela nuvem.

### Quem precisa fazer alguma coisa

- Ninguém: os computadores se atualizam sozinhos. A exceção é a da 0.33.1: o computador que parou de se atualizar sozinho
  precisa de um clique em Atualizar, em Computadores, no painel.

## 0.33.2 · 25/12/2026

Conserto de um defeito antigo que podia trocar o login bom de uma conta por um velho. Mudam o programa dos computadores, os
prazos do instalador e os da nuvem. A regra de quem fica com cada conta, o painel e o banco da nuvem são os mesmos.

### O que muda

- **Se o cofre de senhas do computador não responder, o login guardado aqui não é mais trocado pelo da nuvem.** O Reveza
  entendia o silêncio como "não há login" e gravava por cima. Se o da nuvem fosse o de antes, a conta pedia para entrar de
  novo. Agora ele não mexe em nada e tenta outra vez: em cerca de 1 minuto numa troca, em 5 na leitura de uma conta parada.
- **O silêncio também não vira mais "entre de novo nesta conta".** Isso valia na troca, na leitura de uso e na conta que chega
  da nuvem pela primeira vez. E ele não apaga mais nenhum login na arrumação das pastas nem na conta que chega da nuvem.
- **Um erro nessa hora não deixa mais a conta presa ao computador.** Ela é solta e pode ir para outro. A cópia que não se
  conferiu não sobe para a nuvem. Se o login foi renovado aqui e ainda não subiu, o Reveza manda o novo antes de soltar.
- **Trocar com `--local` e o botão Corrigir dizem o motivo** quando o login guardado não se leu, em vez de dizer que a conta
  está com outro computador.
- **A cópia do login que o Reveza guarda à parte some quando já não faz falta.** Ela é feita quando você entra em outra conta
  por fora e o cofre de senhas não responde. O Reveza só a apaga depois de reler a pasta da conta e achar lá o mesmo login,
  ou um mais novo. Nos outros casos, ela fica.
- **O instalador, os avisos e a atualização da nuvem não ficam mais esperando sem fim** um endereço de fora que aceita a
  conexão e não responde. O botão que testa um aviso também.

### Quem precisa fazer alguma coisa

- Ninguém: os computadores e a nuvem se atualizam sozinhos. A exceção é a da 0.33.1: o computador que parou de se atualizar
  sozinho precisa de um clique em Atualizar, em Computadores, no painel.

## 0.33.1 · 24/12/2026

Conserto de um defeito que deixava um computador sem se atualizar sozinho. Muda só o programa dos computadores. A regra de
quem fica com cada conta, o painel e o banco da nuvem são os mesmos.

### O que muda

- **Uma conta que não termina de sair de uso não segura mais a atualização do computador.** O Reveza espera até 30 minutos
  por ela e segue. A espera recomeçava a cada poucos segundos e nunca acabava. Acontecia em qualquer computador ligado à
  nuvem, mesmo sem usar o Antigravity.
- **Uma leitura que não termina não para mais o resto.** O Reveza lê o uso de uma conta por vez. Se uma não voltava, ele
  deixava de ler as outras até alguém reiniciar o serviço. Agora larga a leitura em até 20 minutos, devolve a conta e segue.
  O tempo com o computador dormindo não conta.
- **Os prazos valem de verdade.** A leitura de uso volta em 20 segundos mesmo se a rede não avisar que caiu, e um programa
  que deixa outro aberto não prende mais o Reveza: passado o prazo, ele espera 5 segundos e segue.
- **Entrar em outra conta por fora do Reveza não troca mais o login da conta de antes por um mais velho.** Se o chaveiro não
  responde naquela hora, o Reveza guarda uma cópia e espera o chaveiro, por até 3 minutos, antes de mudar qualquer coisa.
- **Computador que dorme no meio de uma renovação pergunta de novo** se a conta ainda é dele antes de tentar outra vez.
- **O registro diz o que está segurando uma conta** que passa de 10 minutos saindo de uso.

### Quem precisa fazer alguma coisa

- Quem tem um computador que parou de se atualizar sozinho: clique uma vez em Atualizar, em Computadores, no painel. Esse
  botão não espera a conta sair. Os outros se atualizam sozinhos.

## 0.33.0 · 24/12/2026

Conserto de defeitos anotados nas versões anteriores. Mudam o programa dos computadores, o instalador e um texto do painel.
A regra de quem fica com cada conta e o banco da nuvem são os mesmos.

### O que muda

- **Computador que acorda não renova mais o login de uma conta que já foi para outro.** O Reveza lembrava que a conta era
  dele sem lembrar até quando. Depois de dormir, ou de alguém trocar a conta por fora dele, podia renovar um login que
  outro computador já usava, e os dois ficavam sem login. Agora ele pergunta à nuvem antes.
- **Conta trocada por fora do Reveza volta a ficar livre.** Quem entrava em outra conta pelo `/login` deixava a de antes
  presa àquele computador até o próximo reinício. Agora o login dela sobe ao cofre e ela é solta em menos de um minuto.
- **Reinício com a internet caindo não solta mais uma conta com login velho no cofre.** O Reveza tenta por até 10 minutos
  mandar o login mais novo, e só solta a conta com ele guardado.
- **Conversa que começa com muito texto volta sozinha depois da troca.** O Reveza procurava a pasta da conversa só no
  começo do arquivo dela; quando havia um anexo grande antes, desistia. O registro do agente também diz agora o motivo
  certo quando não há conversa a retomar.
- **`npx reveza --doctor` e a configuração dos alertas não ficam mais parados** diante de um endereço que não responde:
  desistem em 15 segundos e dizem que não houve resposta.
- **O dia do resumo semanal no painel está certo:** ele sai à meia-noite de domingo para segunda no horário universal, que
  em Brasília é domingo às 21h. O texto dizia "às segundas". O horário do envio é o mesmo.

### Para quem contribui

- O ensaio (`node scripts/ensaio.mjs`) mostra o nome de cada teste que falhou e roda os testes da nuvem até quatro ao mesmo
  tempo, conforme o computador.

### Quem precisa fazer alguma coisa

- Ninguém. Os computadores e o painel se atualizam sozinhos.

## 0.32.0 · 24/12/2026

Um computador parado ou dormindo pode soltar a conta que tem folga para outro que bateu no limite. A opção nasce desligada,
também para quem atualiza: sem ligar, a troca de contas segue igual à da 0.31.0.

### O que muda

- **Opção nova em Troca, Mais ajustes: "Emprestar a conta de um computador fora do ar".** Com ela ligada, quando um bate no
  limite e não há nenhuma conta livre, ele recebe a de outro que está sem dar notícia há mais de 15 minutos e sem uso há
  uma hora. Entre vários, sai a conta com mais folga na semana.
- **Quem não cede.** O computador com login próprio, com projeto usando a conta, com conta escolhida à mão nas últimas 24
  horas, ou que saiu do ar no meio do trabalho (até uns 3 minutos depois da última resposta). Neste último caso, o painel
  diz por que a conta não saiu.
- **O computador que volta não derruba o login de quem recebeu.** Com a opção ligada, quem renova o login da conta em uso é
  o Reveza, e não as sessões do Claude Code. Ao acordar, ele pergunta à nuvem antes de renovar. Se a conta foi para outro,
  recebe uma livre em até um minuto; sem nenhuma livre, o painel avisa. O preço de ligar: com o Reveza parado, ou sem a
  nuvem na hora de renovar, as sessões pedem login quando o acesso vence, e o `/login` resolve.
- **Comando novo: `reveza login devolver`.** Devolve o login inteiro às sessões na hora. Serve para quem vai voltar a uma
  versão anterior com a opção ligada; a desinstalação e o `reveza servico remover` já fazem isso sozinhos.
- **Pacotes de terceiros atualizados**, com as correções de segurança publicadas por quem os mantém.

### Quem precisa fazer alguma coisa

- Ninguém. A nuvem, o painel e os computadores se atualizam sozinhos. A migração 0076 só acrescenta: nenhuma conta, projeto
  ou número de uso muda.
- Para usar, ligue a opção depois que todos os computadores estiverem na 0.32.0. Computador com versão anterior não cede a
  conta dele, mas pode receber.

## 0.31.0 · 23/12/2026

Conserto do que prendia uma conta ou derrubava um login quando a internet falhava, uma troca não dava certo ou uma
atualização parava no meio. Mudam o programa dos computadores, a nuvem e o painel. A regra de quem fica com cada conta é
a mesma.

### O que muda

- **A conta em uso não escapa quando a troca falha.** Se a conta nova não entrava, a que as sessões seguiam usando ficava
  livre depois de 2 minutos, e outro computador podia pegá-la e trocar o login por baixo delas. Agora ela segue com o
  computador até a nova entrar. Vale também para os projetos separados e para o segundo assistente.
- **A internet que cai na hora de soltar uma conta não a prende mais.** O computador pede de novo até a nuvem confirmar e,
  enquanto isso, não mexe no login dela.
- **A nuvem que não responde não para o programa.** Cada pedido espera no máximo 30 segundos. Antes, cada um
  podia prender o programa por 5 minutos, sem trocar de conta nesse tempo.
- **Login vencido que não renova.** Num computador sem sessões abertas, o mesmo login vencido era posto de volta de 10 em
  10 minutos, sem fim e sem aviso. Agora ele volta uma vez; se não renovar, o painel avisa e, depois de 3 horas, pede para
  entrar de novo.
- **Conta boa não pede login à toa.** Se a conta responde, mas a leitura de uso falha, ela não é mais marcada como "precisa
  entrar de novo". E, quando um login cai sozinho, o registro do computador passa a dizer o tipo do motivo.
- **Entrar de novo no computador certo.** A tela mostra em qual computador a janela do login vai abrir e já marca o que está
  com a conta. Com mais de um e nada que diga qual, você escolhe; antes, vinha marcado o primeiro da lista. E, se o login
  da conta ainda vale, a tela diz isso antes.
- **Histórico de uso sem número fantasma.** A conta que passava por outro computador e voltava podia mostrar no histórico
  99%, 0%, 99%, 0%. Agora cada leitura conta uma vez, na hora em que foi feita. O que já foi gravado fica como está.
- **Projetos no painel.** Apagar um projeto espera a sessão que está abrindo nele naquele instante. O aviso de falta de
  conta não aparece mais quando o próprio computador já está usando uma que serve. E, quando só a prioridade é recusada, a
  tela diz "Salvo em parte".
- **A espera por prioridade aparece no status.** O `/reveza` diz quando os projetos de prioridade baixa estão esperando e se
  a sessão em que você está é uma delas.
- **Atualização da nuvem que parou no meio** continua de onde parou, e o instalador refaz a lista das mudanças já aplicadas
  se ela sumir ou ficar pela metade.

### Quem precisa fazer alguma coisa

- Ninguém. A nuvem, o painel e os computadores se atualizam sozinhos. A migração 0075 só troca funções; nenhuma conta,
  projeto ou número de uso muda.
- Computador que ainda não atualizou segue funcionando com a nuvem nova, e o painel novo, com a nuvem de antes.

## 0.30.1 · 22/12/2026

Correção do login guardado na nuvem. Num computador parado, o login da conta em uso era renovado e a cópia da nuvem
ficava com o anterior, que já não vale: o próximo computador a receber aquela conta podia ter de pedir login de novo.
Muda só o programa dos computadores.

### O que muda

- **O login renovado sempre vai à nuvem.** Antes, só a renovação feita pelas sessões abertas subia. Agora sobe também a
  que o próprio Reveza faz: ao pôr de volta a conta num computador sem sessões, ao trocar para uma conta com o login
  perto de vencer, no botão Corrigir, na conta que chega da nuvem e na conta de um projeto separado. Se a internet
  falhar na hora, ele tenta de novo um minuto depois.
- **O login velho não apaga o novo.** Quando um computador dormia e outro renovava a mesma conta, o primeiro podia
  mandar a cópia velha por cima ao trocar de conta ou ao reiniciar o serviço. Agora ele compara os dois e fica o mais novo.
- **Cada login no nome da conta certa.** Quem entra em outra conta à mão troca o login antes de o Reveza perceber.
  Agora ele confere de quem é o login antes de guardar na nuvem; sem resposta, espera.
- **Renovação com a internet falhando.** Uma conta que chegava da nuvem com o login vencido e era renovada podia perder
  o login novo se a conferência de quem é ela falhasse logo depois. O login novo volta à nuvem.
- **Aviso velho no status.** A conta que está com outro computador mostrava, ao lado do número certo, o erro da última
  leitura feita neste. O erro velho não aparece mais; o pedido de login continua aparecendo.

- **Custo do modelo novo no Uso.** O modelo lançado agora em dezembro era contado com o nome e o preço de um mais antigo,
  e o valor equivalente saía cerca de uma vez e meia o certo. Agora ele tem nome e preço próprios, e uma versão que o
  Reveza ainda não conhece não é mais confundida com a anterior. O que já foi gravado antes da atualização fica como está.

### Para atualizar

- **Computadores**: no painel, Computadores, Atualizar (ou `npx github:dantaspaulo/reveza --atualizar` no terminal de
  cada um). Quem deixou a atualização automática ligada não precisa fazer nada.
- **Nuvem e painel**: sem mudança; só acompanham o número da versão.

## 0.30.0 · 18/12/2026

O Uso do painel passa a somar os outros assistentes de programação além do Claude Code: o OpenAI pelo Codex e o Gemini
pelo Antigravity, no total e separados por assistente. E trocar o período do Uso mostra os números novos sem precisar
recarregar a página. Mudam a nuvem, o painel e o programa dos computadores.

### O que muda

- **Todos os assistentes no Uso.** Cada computador conta também o que o Codex e o Antigravity gastaram, lendo os
  registros que eles já gravam no computador (`~/.codex` e `~/.gemini`; no Mac, também as contas desses assistentes
  dentro do OpenBot). Nada é enviado além dos números por hora: tokens, respostas, modelo, projeto e pasta, como já vai
  o do Claude.
- **Total e separação.** O Uso ganhou o quadro "Por assistente", com os tokens, o custo equivalente e a parte de cada
  um no período, e um filtro por assistente ao lado do período. Tocar num assistente do quadro filtra a tela inteira;
  tocar de novo volta a todos. O gráfico por dia ganha uma linha para cada assistente, o ranking ganha a aba
  "Assistente" e a planilha exportada ganha a coluna "assistente". Na tela, o Claude Code aparece como "Assistente de
  código", como nas outras telas do painel, e os outros pelo nome: OpenAI e Gemini.
- **Custo equivalente estimado.** O custo do OpenAI e do Gemini sai da tabela pública de preço por milhão de tokens de
  cada modelo, como o do Claude. Quem usa por assinatura não paga esse valor: ele serve para comparar.
- **Desde quando.** Na primeira volta, cada computador conta tudo o que ainda estiver nos registros desses assistentes
  (até 400 dias). O que o assistente já apagou do computador não volta.
- **O filtro que não atualizava.** Trocar o período (7, 30 ou 90 dias) às vezes mudava só o rótulo e deixava na tela os
  números do período anterior, e só recarregar a página resolvia. A causa: a leitura de 90 dias era feita em 32 pedidos
  seguidos à nuvem; quando um demorava demais, a leitura falhava calada e a tela seguia com os números velhos. Agora o
  uso do período vem num pedido só, a tela mostra "carregando" até os números novos chegarem e, se a leitura falhar,
  diz isso com o botão "Tentar de novo", em vez de mostrar números de outro período.
- **A tabela de contas rola para o lado.** Com muitas contas, a tabela passava da tela: Semana, Projeto e o botão
  "Usar agora" ficavam cortados, e a barra de rolar para o lado só aparecia no fim da lista. Agora a tabela vai até
  a altura da tela e rola nos dois sentidos, com a barra sempre à vista e o cabeçalho parado em cima; a nota do
  Estado quebra a linha em vez de alargar a coluna.
- **O que segue só do Claude.** Sessões, agentes, contas, alertas, o resumo da semana e o relatório por empresa
  continuam contando só o Claude Code, porque dependem da conta de cada hora, que os outros assistentes não informam. A
  tela diz isso.

### Quem precisa fazer alguma coisa

- Ninguém. A nuvem, o painel e os computadores se atualizam sozinhos. As migrações 0073 e 0074 só acrescentam: a 0073
  cria a tabela do uso dos outros assistentes e a 0074, as funções; nenhum dado do Claude muda.
- Computador que ainda não atualizou segue mandando só o uso do Claude; o painel novo funciona com a nuvem de antes, e
  o painel de antes, com a nuvem nova.

## 0.29.0 · 17/12/2026

Depois de reiniciar, o Mac volta com o OpenBot ligado ao lançador do Reveza, sem ninguém precisar fechar e abrir à mão.
Muda só o programa dos computadores, e só no Mac; a nuvem e o painel são os mesmos.

### O que muda

- **O OpenBot volta ligado depois do reinício.** As conversas do OpenBot só seguem os projetos separados quando ele abre
  pelo lançador do Reveza, e essa ligação se perdia a cada reinício do Mac, porque o OpenBot abre antes dela. Com a
  opção nova ligada (`reveza openbot ligar`), o programa põe a ligação no sistema assim que sobe e, se o OpenBot abriu
  sem ela e ainda não começou nada, fecha e abre o OpenBot uma vez, já ligado.
- **Nunca fecha um OpenBot trabalhando.** Ele só fecha nos primeiros minutos: o OpenBot aberto há 5 minutos ou menos, o
  Mac ligado há 10 minutos ou menos, nenhuma conversa rodando e nada novo no histórico dele desde que abriu, tudo
  conferido duas vezes, com 3 segundos entre elas. No máximo uma vez por reinício, e sem forçar: se o OpenBot não fechar
  sozinho, fica aberto. Em qualquer dúvida, não fecha e avisa uma vez no painel o que fazer.
- **Combina com quem já reabria.** A marca de "já reabri neste reinício" pode ser respeitada por outros roteiros que
  façam o mesmo: quem chega primeiro fecha, o outro só confere.
- **A Saúde mostra a ligação.** O `reveza doctor` e a Saúde do painel dizem se o OpenBot aberto está ligado ao
  lançador, para quem usa a opção ou já tinha a ligação no sistema. O comando `reveza openbot estado` mostra o mesmo.
- **Limite conhecido.** Uma rotina do OpenBot marcada para os poucos segundos em que ele está fechado pode não rodar
  naquela vez.

### Quem precisa fazer alguma coisa

- Quem usa projetos separados no OpenBot de um Mac: rode `reveza openbot ligar` uma vez nesse Mac (vem desligada de
  fábrica). Windows e Linux: nada muda. O `reveza servico remover` desliga a opção junto.

## 0.28.1 · 17/12/2026

A troca à mão não se perde mais quando a conta ainda está com a sessão de um projeto, e os avisos dizem por que a folga
de um projeto não está sendo usada. Mudam a nuvem e o painel; o programa dos computadores é o mesmo.

### O que muda

- **Trocar agora que espera.** A conta que acabou de sair de um projeto ainda fica alguns minutos com a sessão dele. Antes,
  o Trocar e o Usar agora recusavam, pediam para tirar do projeto a conta que já tinha saído e perdiam o pedido. Agora o
  pedido fica guardado por 30 minutos, o painel diz isso, e a troca sai sozinha assim que a conta soltar. Se não sair, ou
  se a conta deixar de poder entrar nesse meio tempo, chega um aviso com o motivo.
- **Conta solta mais cedo.** Projeto desligado, tirado do computador ou sem aquela conta: ela solta cerca de 8 minutos
  antes do que soltava. O programa do computador ainda a segura por uns 10 minutos depois da última sessão.
- **A lista mostra quem está com a conta.** Em Contas, a conta em uso por um projeto diz qual projeto e em qual
  computador, mesmo depois de sair dele. Antes ela parecia livre.
- **Projeto rodando na conta errada.** Se as conversas de um projeto separado rodam na conta do computador, porque o
  programa abriu sem o lançador do Reveza, chega um aviso com o que fazer: fechar e abrir de novo esse programa. Ele vai
  para quem recebe o aviso de falta de conta, no máximo um a cada 6 horas por projeto. No Windows ainda não.
- **Aviso que diz o que fazer.** A conta marcada para um projeto que usa só as contas dele não vai para a conta
  principal de um computador, mesmo com o projeto parado. Quando as outras contas acabavam, o aviso dizia só "Nenhuma
  conta livre para trocar", e parecia falha da troca automática. Agora ele conta as contas do projeto com folga (5
  pontos ou mais), diz de qual projeto são e pede para tirar uma delas do projeto no painel. O painel e os avisos em
  inglês mostram o mesmo.
- **A escolha automática não muda.** Nenhuma conta de projeto passa para a principal sozinha; sem conta reservada, o
  aviso é o mesmo de antes. A troca pela API segue recusando na hora.

### Quem precisa fazer alguma coisa

- Ninguém. A nuvem e o painel se atualizam sozinhos, e as migrações 0070, 0071 e 0072 não mudam nenhum dado.

## 0.28.0 · 14/12/2026

A mesma conta pode ficar em uso em dois computadores ao mesmo tempo, quando a pessoa escolhe isso pelo painel. Cada
computador faz o próprio login da conta; o login de um nunca é copiado para o outro. Mudam a nuvem, o painel e o
programa dos computadores.

### O que muda

- **Entrar numa conta só neste computador.** Quando a conta escolhida no painel (Usar agora, em Contas, ou Trocar, em
  Computadores) já está em uso em outro computador, o painel oferece "Entrar neste computador". O login feito ali fica
  só naquele computador: a cópia cifrada dele mora num cofre separado, por conta e por computador, que só ele grava e
  que nenhum outro computador recebe. O login de sempre da conta, o que viaja entre os computadores, não muda.
- **A escolha à mão põe a conta nos dois.** Com esse login feito, o Usar agora e o Trocar aceitam a conta mesmo em uso
  em outro computador. O uso dos dois soma na mesma cota da conta, que segue uma só.
- **A troca automática nunca compartilha.** O rodízio, o socorro, a cessão e a troca pela API continuam como antes:
  uma conta em uso num computador fica fora da escolha automática dos outros.
- **Login que cai fica no computador dele.** Se o login próprio de um computador cai, só ele sai da conta e o painel
  pede o Entrar de novo ali (a troca automática não volta a dar a conta a ele até lá); o outro computador segue usando
  a conta. Se o login de sempre da conta cai, quem usa o login próprio dela continua nela. O "Entrar de novo" do login
  de sempre não aparece no computador que usa o login próprio da conta.
- **Login de outra organização não entra.** O login próprio que volta de outra organização com o mesmo e-mail é
  descartado, no computador e na nuvem.
- **Compatível com o que já está instalado.** Sem nenhum login próprio feito, tudo funciona como na 0.27.0. O botão
  "Entrar neste computador" só aparece para computadores com o programa na 0.28.0 ou mais nova.

## 0.27.0 · 14/12/2026

Quem escolhe uma conta pelo painel passa por cima do limite da semana definido para ela, e a troca de socorro deixa de
ir para uma conta quase cheia. Mudam a nuvem, o painel e o programa dos computadores.

### O que muda

- **A escolha à mão passa do limite da semana.** O limite da semana de uma conta organiza a escolha automática. Quem
  escolhe a conta pelo painel (Usar agora, em Contas, ou Trocar, em Computadores) agora pode escolher a conta acima
  desse limite, sem mudar o limite. A troca automática não a desfaz por causa dele até a semana dela renovar; quando o
  computador troca de conta, a exceção fica para trás. A agenda da conta, a janela de 100% esgotada, a pausa, o login,
  o projeto e a conta em uso em outro computador continuam valendo. A troca pela API segue respeitando o limite.
- **O painel diz por que uma conta não pode ser escolhida.** Quando a conta aparece livre mas não pode ir para
  computador nenhum, a lista de contas mostra o motivo (fora da agenda, em uso em outro computador, computador sem o
  agy), e a conta que passou do limite da semana ganha a nota de que a troca automática não a escolhe, mas a escolha à
  mão sim. A tela de Computadores usa as mesmas regras na escolha da conta.
- **A recusa por projeto diz qual projeto.** Quando a conta é só de projetos separados ou está na trilha de um projeto,
  o painel mostra o nome dele.
- **A troca de socorro pede 5 pontos de folga.** Com a conta em uso cheia (ou pausada, ou sem login) e nenhuma outra
  abaixo do gatilho de troca, a conta nova precisa estar abaixo de 95%. Antes valia qualquer uma abaixo de 100%: com o
  gatilho em 99, um computador trocou para uma conta em 99%, que encheu em 1 minuto, e de novo; cada troca cortava
  sessões. Sem conta com essa folga, o computador fica na conta e o painel avisa que não há conta livre. Vale na nuvem
  e no programa dos computadores (o mesmo número nos dois).

## 0.26.1 · 07/12/2026

Menos leitura e escrita no banco da nuvem. No plano grátis do Supabase o banco tem pouca memória, e cada leitura a
mais pesa no orçamento diário de disco; uma instalação com 3 computadores e o painel aberto o dia todo recebeu o aviso
de que esse orçamento estava acabando. O tamanho dos dados não era o problema: era a quantidade de chamadas. Mudam o
programa dos computadores, a nuvem e o painel.

### O que muda

- **A conta parada que pede login é lida de 5 em 5 minutos, como as outras paradas.** Antes, a conta sem login
  guardado (ou com o login morto) voltava a cada 15 s em cada computador ligado, pegando e soltando a posse na nuvem,
  e com o login morto o assistente tentava renovar duas vezes a cada vez. O login que volta pelo cofre (alguém entrou
  de novo em outro computador) chega na leitura seguinte; o Corrigir do painel lê na hora, como antes.
- **O painel não relê a nuvem com a aba escondida.** Ele relê uma vez quando a pessoa volta para a aba. Com a aba
  visível, o aviso do tempo real continua relendo no máximo a cada 15 s; a rede de segurança relê a cada 5 minutos com
  o tempo real ligado (antes, a cada 30 s) e a cada 30 s com ele caído, como antes. O conselheiro de contas e o uso de
  hoje seguem a mesma regra.
- **O registro da agenda se limpa sozinho.** O pg_cron grava uma linha por execução e nunca apaga (umas 5 mil por dia).
  Uma tarefa nova (`reveza-limpeza-registro`, todo dia às 04:37 UTC, migração 0063) apaga as execuções terminadas há
  mais de 3 dias das tarefas do Reveza. O registro de tarefas de outros sistemas no mesmo banco fica.

### Dica

- O "Tempo de atualização" de Troca, Ajustes é a frequência com que cada computador consulta a nuvem. Em 30 s, ele
  pesa metade de 15 s; em troca, a conta nova pode levar até 15 s a mais para entrar.

## 0.26.0 · 06/12/2026

O limite da semana e a agenda de cada conta passam a valer também para a conta que já está em uso. Antes eles só
filtravam a escolha da próxima conta: a conta que passava do limite da semana definido para ela seguia em uso até o
gatilho de troca (uma conta com limite de 50% chegou a 94%). Mudam a nuvem e o painel; no programa dos computadores,
só a espera por memória livre reconhece os motivos novos.

### O que muda

- **A conta em uso sai quando passa do limite da semana dela ou sai da agenda dela.** Com a troca automática ligada,
  depois da espera entre trocas, o computador passa para a melhor conta livre abaixo do gatilho (a reserva por último),
  com o motivo "a conta em uso passou do limite da semana dela" ou "a conta em uso está fora da agenda dela". Sem outra
  livre, fica nela e o painel mostra um aviso (um a cada 5 h por conta), que não sai pelos canais e não cala o aviso
  de uso alto da mesma conta. Acima do gatilho de
  troca, decide o gatilho, como antes. Vale para o Claude e para o agy, nas trilhas dos projetos e no ensaio em sombra.
- **A troca à mão recusa a conta fora da regra dela.** O Trocar agora do painel e a troca pela API recusam a conta que
  passou do limite da semana dela ou está fora da agenda dela (a decisão a tiraria em seguida). No painel, o Usar agora
  e a escolha em Computadores mostram o motivo e não deixam escolher; para usar a conta, suba o limite dela ou mude a
  agenda. A recusa à mão vale também com a troca automática desligada: o limite e a agenda são os que a pessoa
  definiu, como na conta esgotada.
- **A troca pela regra espera memória livre**, como a troca por uso alto: com o computador sem memória, ela espera até
  15 min antes de trocar. O programa de antes da 0.26.0 troca na hora.
- **O simulador da página Como funciona** mostra os casos novos.

### Correções

- A troca pela API (`api_trocar`) ficou com as mesmas recusas do Trocar agora do painel: conta esgotada, conta do agy
  em computador sem o agy e as de projeto só para conta do Claude. Desde a 0.25.0 só o painel recusava esses casos.

### Para quem já usa

- Migração 0062, reaplicável (só funções). Nada muda em tabela nem na configuração. Quem não definiu limite da semana
  nem agenda em nenhuma conta não sente diferença.
- Conta em uso que já está acima do limite da semana dela sai na primeira volta depois da atualização da nuvem, se houver
  outra livre abaixo do gatilho.

## 0.25.0 · 01/12/2026

Segundo assistente: além do Claude Code, o Reveza troca e renova as contas do **agy** (o Antigravity CLI, do Google),
com as mesmas ideias de sempre. Contribuição de @xdouglasrj (PR 8), revisada e adaptada a esta versão. Quem não usa o
agy não sente nada: conta sem provedor é do Claude, como sempre foi, e as trocas do Claude não mudam. O guia completo,
com o que foi provado e o que não foi, está em `docs/AGY.md`.

### O que muda

- **O agy como segundo provedor (agente).** Credencial em arquivo (`~/.gemini/antigravity-cli`), uso pelo `/usage` do
  próprio agy (janelas de 5 horas e da semana), troca e renovação pelo mesmo motor do Claude, cofre e posse por
  provedor, e o cadastro pela pasta de tokens (`reveza agy importar`). Linux e servidor são o caminho provado; Mac e
  Windows dependem de o agy guardar o login em arquivo.
- **Conectar conta do agy pelo painel.** Em Contas, Conectar, conta nova escolhe o assistente; Entrar de novo usa o
  da conta. O login pelo painel foi testado com um agy simulado, não com o programa de verdade.
- **Conta do agy só em computador que tem o agy.** O computador diz à nuvem quais assistentes roda
  (`computadores.provedores`); só quem declarou o agy recebe conta dele. Computador sem o agy, ou com agente antigo,
  não recebe nem segura conta do agy.
- **Avisos por assistente.** O "sem conta livre" do agy tem texto e trava de 1 h próprios (antes um calava o outro), e
  o conselheiro de contas olha só as do Claude.
- **O uso de agora das contas que estão em outro computador.** Quem lê o uso de uma conta é o computador que está com
  ela; os outros guardavam a última leitura deles mesmos, e o `reveza status` mostrava um número de horas atrás. Agora
  cada computador traz da nuvem, a cada 2 minutos, o uso que ela tem de cada conta do Claude (função nova, migração
  0061) e o status mostra "(em uso no X, leitura da nuvem)". É só para mostrar: a troca, o histórico e o que o
  computador grava seguem com a leitura dele. Nuvem antiga, sem a função: nada muda na tela.

### Correções da revisão (antes de sair)

- O lado do Claude não pega mais conta do agy: decidir e escolher a próxima sem nuvem, o laço do aviso, o Corrigir
  contas, o Corrigir da credencial sem nuvem, o `reveza doctor`, `reveza trocar <email>`, o reconhecimento da conta
  pelo perfil (dos dois lados), a importação do roteador antigo e a folga usada pelas críticas e pela prioridade.
  Uma guarda nova exige que todo laço sobre a lista de contas filtre o assistente ou diga por que vale para os dois.
- O computador que atualiza antes da nuvem segue registrando as contas do Claude (o provedor só vai para conta do agy).
- `reveza status` com o agente parado mostra a do agy em uso como em uso.
- Na nuvem (0060): a trilha do projeto e o ensaio em sombra escolhem só contas do Claude; o aviso "folga acabando" e o
  alerta de uso estranho contam só as do Claude; e o estado pela API (`/api/estado`) não cai mais com um computador que
  tem uma conta de cada assistente: `conta` segue a do Claude, `conta_agy` é nova e cada conta traz o `provedor`. Uma
  guarda nova exige que toda função que lê as contas ou a atribuição olhe o assistente ou diga por que vale para os dois.
- No painel: o aviso de conta livre para o trabalho fora dos projetos não conta a do agy, e o projeto não oferece conta
  do agy para marcar (a já marcada fica, para dar para desmarcar).
- No painel, o cartão do conselheiro de contas também deixa a conta do agy de fora (ela aparecia num grupo "Plano não
  informado", com "pouca leitura", e somava nos grupos do Claude quando tinha o mesmo plano).
- O comando novo do Claude Code 2.1.337 (`claude accept-program`) entrou na classificação do lançador como as versões
  anteriores já o tratavam (conversa): o lançador não muda nesta versão.

### Para quem já usa

- Migrações 0056 a 0060 (as do PR, renumeradas depois das da 0.23.1 e da 0.24.0; a 0059 do conselheiro por provedor;
  a 0060 com o assistente nas trilhas, nos avisos e no estado pela API). Quem instalou o PR antes recebe as três de novo pelo nome novo, sem efeito: a 0056 é idempotente e a 0057
  e a 0058 são reaplicáveis.

## 0.24.0 · 30/11/2026

Oito melhorias numa versão: três avisos novos no painel (gasto à toa, uso estranho e resumo da semana), a atualização
sozinha em etapas, um treino diário da troca de conta, a conta à vista na barra do Mac e numa ilha flutuante, e a
instalação conversando com o Claude Code. Nada muda o que o Reveza decide: os avisos só apontam e a barra só lê. E uma
correção no Entrar de novo: o código do e-mail colado no painel não deixa mais o login parado em silêncio.

### O que muda

- **Possível gasto à toa (painel, Uso).** Um cartão aponta, nas sessões do período, a rotina que roda muitas vezes
  (20 ou mais sessões curtas em 3 dias ou mais), a conversa que relê demais (50 ou mais respostas com 300 mil tokens
  ou mais cada, em média) e a sessão muito acima do normal do próprio projeto (5 vezes a mediana). Mostra o número e
  diz "confira": nunca afirma desperdício como fato e não faz consulta nova.
- **Uso estranho (alerta).** A nuvem avisa quando uma conta sobe 10 pontos ou mais na janela de 5 h sem nenhuma
  resposta pelo Reveza (uso pelo site, pelo aplicativo ou por um computador sem ele). Pela mediana das leituras limpas,
  julgando a hora só depois de os computadores ativos naquela hora darem notícia (um computador desligado deixa de
  segurar o aviso em até 3 h); um aviso por conta a cada 24 h. Evento novo
  `uso_estranho` em Alertas e Integrações (canal e webhook antigos não ganham sozinhos: marque no painel).
- **Resumo da semana.** Às segundas, para os canais que marcarem `resumo_semana`: custo dos últimos 7 dias contra os 7
  anteriores, trocas, os 5 projetos que mais gastaram e os avisos por motivo. Se falhar, o resumo do dia sai igual.
- **Atualização sozinha em etapas.** Com versão nova, o primeiro computador que chega nela roda sozinho por um tempo
  antes dos outros (60 min de fábrica, contando só quando ele dá notícia; em Computadores, "Antes dos outros", de 15 min
  a 24 h, ou "Não esperar"). Se nele uma troca de conta não firmar ou ele voltar para a versão anterior, a atualização
  sozinha para e sai o alerta dizendo qual computador e por quê; o Retomar recomeça a observação. Se o primeiro ficar
  mais de 6 h sem dar notícia (desligado, tampa fechada), ele não segura os outros: o próximo vira o primeiro, e o
  painel avisa. O instalador também
  volta para a versão anterior quando o agente novo não fala com a nuvem em 2 min e o de antes falava. O Atualizar do
  painel segue indo direto.
- **Treino da troca.** Uma vez por dia, num momento calmo, o agente confere que a troca andaria agora: a chave do cofre
  deste computador é a da instalação (só lendo a impressão, sem pegar conta) e o lugar dos logins (o Chaveiro no macOS,
  arquivo nos outros) grava, lê e apaga um login de mentira com nome próprio. Nunca toca o login em uso nem o de outra
  conta e não gasta franquia. O resultado aparece no `reveza doctor` e em Saúde; o `reveza doctor` (sem `--so-ver`)
  treina na hora.
- **A conta à vista no Mac (`reveza barra ligar`).** Um ícone na barra do Mac com a % de 5 h da conta em uso e, no
  menu, as contas e os agentes do OpenBot com a conta de cada um (a do projeto da pasta dele, quando há). Uma ilha
  flutuante na lateral direita, por cima de tudo e em todas as mesas, abre e fecha com um clique (dá para esconder pelo
  menu). A barra só lê um retrato que o agente grava (sem login, token nem chave) e diz "agente parado" quando ele para
  de atualizar. Desligada de fábrica; precisa das ferramentas de linha de comando da Apple (`xcode-select --install`).
  `reveza barra desligar` tira; desinstalar o Reveza tira junto. Só no macOS. A primeira montagem pode levar alguns
  minutos; o `reveza doctor` só pede ligar de novo quando o app da barra muda numa versão nova, não a cada versão.
- **Instalar conversando.** O plugin do Reveza traz a habilidade `reveza-instalar`: no Claude Code, peça "instala o
  Reveza" e ele confere o computador, pergunta o jeito, instala o jeito sem segredo e confere no fim. O passo que pede
  token ou código de acesso fica sempre no seu terminal, nunca no chat.
- **Correção: o código do e-mail no Entrar de novo.** O login da conta manda um código por e-mail, que vai na página
  do login, no navegador; o campo do painel é para o código comprido que a página mostra no fim. Colado no painel, o
  código do e-mail ia ao login, que respondia "isso é um código de verificação" e seguia esperando, e o painel só
  dizia "enviado": parecia que nada acontecia. Agora o painel reconhece o código curto (só números) e diz onde ele vai,
  e mostra embaixo do campo a resposta do login a cada código (conectada, recusado e por quê, ou "recebido"). O agente
  novo também recusa o código do e-mail e devolve a resposta do login, sem nunca repetir o código; o
  `reveza contas conectar` pergunta de novo quando o código é recusado.
- **Atualizar.** A nuvem ganha duas migrações (0054, avisos e resumo; 0055, etapas), aplicadas pela atualização da
  nuvem; o cartão, os eventos, a opção "Antes dos outros" e o resumo chegam com a atualização completa (funções e
  painel); o treino, o retrato da barra, a conferência nova do instalador e a resposta do login ao código chegam ao atualizar
  cada computador (o aviso do código do e-mail no painel vale já, com qualquer agente).

## 0.23.1 · 30/11/2026

Conselheiro de contas: pelas últimas 4 semanas de uso, quantas contas de cada plano a instalação precisa, quais parecem
sobrar e quando vale comprar mais. É só sugestão e só no painel: nada muda no que o Reveza decide.

### O que muda

- **Onde ver.** Na tela Contas, o cartão **Conselheiro de contas**, um bloco por tipo de plano (plano e nível da conta;
  planos diferentes nunca se somam), com um selo: Comprar mais, Reativar, Sem folga, Pode sobrar, Sobra em espera, Em
  dia, Pouca leitura, Leitura irregular ou Sem uso.
- **Como conta.** A nuvem separa o uso de cada conta em semanas, pela virada da semana que a própria conta mostra (a
  queda do uso ou a hora da renovação). O uso do grupo numa semana é a soma do pico de cada conta sobre o teto dela, em
  "contas cheias". O cartão mostra a semana mais cheia e a mediana das últimas 4 e quantas contas o grupo precisa com
  15% de folga.
- **Comprar mais.** Quando faltou conta em 2 dias ou mais dos últimos 14, ou quando a semana mais cheia passou de 90%
  das contas em uso. Antes de comprar, o cartão manda reativar as contas pausadas ou que precisam entrar de novo. A
  conta de reserva conta como capacidade, porque o Reveza já a usa sozinho quando falta outra.
- **O que pode sobrar.** Só contas ativas que servem a todos, as de menor uso, sem deixar o grupo abaixo do que precisa.
  Nunca a conta presa a um projeto com contas separadas, nem a única de um projeto desses, nem a reserva. Nada é
  sugerido para sair quando faltou conta nos últimos 14 dias, quando uma conta foi removida nas últimas 4 semanas
  (o histórico dela some junto) ou com menos de 3 semanas de leitura boa: o cartão diz "Sobra em espera" e o motivo.
- **Sem afirmar mais do que o dado prova.** Leitura irregular (pontos que destoam, poucos pontos ou semana longa demais)
  fica fora da conta e é dita. Conta que chegou ao limite numa semana perto da mais cheia, ou remoção de conta na
  janela, faz o uso aparecer como "pelo menos". Com pouca leitura (instalação ou conta nova), o cartão diz quantos dias
  faltam para o primeiro conselho.
- **Leitura.** O cartão lê ao abrir a tela e depois no máximo de hora em hora (a conta é de semanas). Se uma releitura
  falhar, o conselho anterior continua na tela com a hora dele.
- **Painel novo com nuvem velha.** Sem a migração nova, o cartão pede para atualizar a nuvem, sem erro vermelho.
- **Atualização da nuvem curta.** Esta versão roda na nuvem só a migração nova (0053, uma função de leitura) e as
  permissões. Nada muda nos computadores.

## 0.23.0 · 29/11/2026

Relatório do mês por projeto: quanto cada projeto usou no mês, para precificar ou cobrar, com a prova de que o trabalho
ficou nas contas do projeto. É só leitura e só no painel: nada muda no que o Reveza decide.

### O que muda

- **Onde abrir.** Na tela de Uso, o botão **Relatório do mês**, ao lado dos números por projeto. Escolha o mês (os
  últimos 12) e um projeto ou todos. O mês vai da 0h do dia 1 à 0h do dia 1 seguinte, no fuso do navegador; o mês
  atual vai até agora e diz "mês em andamento".
- **O que mostra.** Por projeto: custo equivalente (pela tabela de preço da API, também em real pela PTAX, como na tela
  de Uso; não é cobrança), tokens, respostas, sessões, agentes, computadores, a parte do custo do mês, as contas usadas
  com o custo de cada uma e as pastas. As contas são as mesmas da tela de Uso: no mesmo período, o total bate. Com um
  projeto escolhido, o total do mês não aparece, só a parte dele em %.
- **Repartir o que você paga.** O campo opcional "Quanto você paga por mês pelas contas" fica só no navegador e reparte
  o valor pela parte de cada projeto; a soma das partes bate com o valor digitado.
- **Planilha e impressão.** Baixe a planilha (CSV; célula que começa com `=`, `+`, `-` ou `@` sai neutralizada) ou
  imprima só o relatório, legível também no tema escuro (o navegador salva em PDF).
- **Prova de separação.** Nos projetos com as contas separadas, cada conta usada no mês ganha uma etiqueta pelas regras
  de hoje do projeto: conta do projeto, transbordo permitido, fora das regras de hoje ou sem conta registrada (uso de
  antes do agente ou de conta removida). A conta de cada hora é a que o Reveza registrou no computador naquela hora; as
  regras são as mesmas que a nuvem usa para escolher a conta (o modo real de cada parte do projeto, com a herança do
  subprojeto).
- **Quando sai o selo.** O selo "todo o uso registrado ficou nas contas do projeto ou no transbordo permitido" só sai
  com uso no mês, nenhuma hora fora das regras nem sem conta, e o cadastro de projetos e contas parado do dia 1 até
  agora. Qualquer mudança de cadastro nesse intervalo, de qualquer projeto ou conta, tira o selo, porque as regras de
  hoje já não seriam as do mês inteiro; o relatório mostra quantas e quando, só com data e tipo. O histórico do
  cadastro só é lido por administrador: para os outros, e quando a leitura falha ou não chega ao dia 1, a prova sai sem
  o selo. Sem o selo, o texto sempre diz o motivo.
- **Uso de fora.** Se as contas só deste projeto serviram a outro uso, o relatório mostra em quantas horas e quanto
  custou, sem o nome dos outros projetos (o relatório pode ir ao cliente).
- **Nada muda na nuvem nem nos computadores.** Sem migração nova: o relatório lê o que o painel já lê. Funciona também
  no modo demonstração, com dados de exemplo.

## 0.22.4 · 28/11/2026

Prioridade por projeto: quando as contas estão curtas, as conversas dos projetos de prioridade baixa esperam primeiro,
para sobrar conta para os outros. Todo projeto nasce Normal: nada muda para quem não escolher.

### O que muda

- **Alta, Normal ou Baixa em cada projeto.** No painel, em Projetos, cada projeto ganha a escolha "Prioridade quando
  as contas estão curtas". O subprojeto pode também ficar "Igual ao projeto" (é o que vem marcado).
- **Quem espera.** A conta vale para o computador inteiro, então o único jeito de guardar folga para quem importa é a
  conversa de menos importância esperar antes. A de prioridade baixa espera quando nenhuma conta está abaixo do
  gatilho da prioridade baixa (30 a 95, 75 de fábrica, em Troca automática, cartão "Prioridade dos projetos") e
  continua sozinha quando uma conta volta a ter folga. A Normal segue a regra de sempre (e a das sessões críticas, se
  estiver ligada). A Alta nunca espera, nem quando as sessões críticas seguram as comuns. Uma conversa marcada como
  crítica (`/reveza critica`) não espera, em qualquer projeto.
- **Onde vale.** Nas conversas do assistente com o plugin do Reveza ligado e que usam as contas do computador; não nas
  de um projeto com contas separadas. A espera usa o mesmo caminho das sessões críticas: o prompt e a ação da conversa
  são recusados com um aviso próprio, em português ou inglês, e ela volta sozinha.
- **Computador com versão antiga.** O painel avisa em que computadores, vistos nas últimas 24 horas, a prioridade
  ainda não vale (abaixo da 0.22.4). Um computador antigo recebe da nuvem a mesma resposta de sempre, e uma conversa
  com o plugin antigo também.
- **Painel novo com nuvem velha.** Sem a migração nova na nuvem, a escolha e o cartão não aparecem.
- **Correção de passagem.** O aviso da espera das sessões críticas aparecia no histórico como "nenhuma chegou a 0%";
  agora mostra o texto certo.
- **Atualização da nuvem curta.** Esta versão roda na nuvem só a migração nova (0052) e as permissões.

## 0.22.3 · 28/11/2026

Opção nova na troca de conta: usar primeiro a conta cuja semana vai renovar com sobra. Vem desligada: nada muda para
quem não ligar.

### O que muda

- **Usar primeiro a conta que vai renovar.** A semana de cada conta renova num dia diferente, e o que sobra quando ela
  renova se perde. A ordem de sempre escolhe a conta menos usada, que costuma ser justamente a que tem mais tempo até
  renovar. Com a opção ligada, na hora de trocar, a conta que renova a semana dentro do prazo escolhido (12 a 168
  horas, 48 de fábrica) e ainda está pelo menos 20 pontos abaixo do ponto de troca (e do teto da semana dela, quando
  há) vem antes das outras livres; se duas entram, vem a que renova antes.
- **O que continua na frente.** A conta preferida do computador continua primeiro, a de reserva continua por último e
  a preferida de outro computador continua depois das outras. A opção passa na frente da ordem manual das contas e da troca dentro
  da mesma organização: a sobra perdida pesa mais que o reenvio das conversas abertas numa troca.
- **O socorro não muda.** Com todas as contas acima do aviso, a troca segue pela de mais folga, como antes, também nos
  projetos e na sombra.
- **Onde ligar.** Com nuvem, no painel, em Troca automática, cartão "Sobra que vai renovar". Sem nuvem, pela linha de
  comando: `reveza aproveitar ligar [horas]`, `reveza aproveitar desligar` e `reveza aproveitar` para ver como está.
- **Painel novo com nuvem velha.** Se o painel chegar antes da nuvem, ligar a opção mostra que a nuvem ainda não tem
  essa função e manda conferir a versão em Computadores.
- **Atualização da nuvem curta.** Esta versão roda na nuvem só a migração nova (0051) e as permissões. Migração que já
  saiu não muda mais: antes, acrescentar uma chave de configuração editava migrações antigas, e a nuvem em uso rodava
  de novo dezenas delas, uma por uma, com a troca automática funcionando no meio.

## 0.22.2 · 27/11/2026

Correção no agente: uma conta parada que perdeu o login não segura mais a atualização do computador. Nada muda na
nuvem, no painel nem nas trocas de conta.

### O que muda

- **Conta sem login renovável sai da lista de saída.** Quando a renovação de uma conta parada é recusada, o login dela
  fica vazio no computador. O agente tentava devolver esse login ao cofre a cada busca, a devolução era recusada em
  silêncio e a conta ficava para sempre na lista de saída. Com ela lá, o computador nunca achava um momento calmo: a
  atualização sozinha, a publicação e a conferência do assistente paravam sem aviso. Agora o agente vê que não há login
  renovável para devolver, anota isso no registro uma vez, solta a conta e a tira da lista. O cofre segue com a cópia
  dele.
- **Saída presa segura a calma só por 30 minutos.** Uma conta que outro computador está usando continua tentando sair
  a cada 5 minutos, como antes, mas deixa de segurar a atualização depois de 30 minutos.
- **A lista de saída sobrevive a um reinício.** As contas que estavam saindo quando o agente parou voltam à lista na
  partida, e o agente pede a posse de verdade para devolvê-las.
- **O agente diz por que espera.** Um momento sem calma que passa de 10 minutos vai ao registro com o motivo (conta
  saindo de uso, troca esperando memória, sessão na fila, conta em uso no limite, troca recente ou agente ocupado), e a
  volta também. O diagnóstico leva o motivo (`calma`).
- **Aviso na nuvem.** A atualização sozinha que espera um momento calmo por 6 horas somadas gera um evento do
  computador, com o motivo, uma vez por espera.

### Para quem já está preso

O computador na 0.21.2 ou anterior que parou de se atualizar sozinho por esse defeito só chega a esta versão pelo
Atualizar do painel (Computadores), porque a trava antiga ainda o segura.

### Fica para depois

- O painel ainda não mostra o motivo da espera nem o evento da calma.

## 0.22.1 · 27/11/2026

Melhoria só no painel, para quem separa as contas por projeto: ligar um projeto passa por uma checagem automática, no
lugar de um ensaio feito à mão. Nada muda no agente, na nuvem nem no que cada conversa recebe hoje.

### O que muda em Projetos

- **O Salvar recusa ligar um projeto que não teria como rodar.** Quando nenhuma conta do projeto pode rodar agora
  (saindo, sem login, pausada ou removida do Reveza), o painel não grava nada, diz isso e mostra quais contas e por
  quê. Conta esgotada
  não recusa: ela volta sozinha, e as conversas esperam por ela.
- **Computador que ainda não espera uma conta voltar.** Ligar um projeto, ou pôr no "Roda em" de um projeto já ligado
  um computador visto nas últimas 24 horas que está abaixo da 0.21.0, também é recusado, com o nome e a versão do
  computador. Antes da 0.21.0, o agente falha a conversa em vez de esperar uma conta do projeto voltar.
- **O que muda para as conversas ao salvar.** Antes de salvar, um quadro mostra em quais computadores as conversas do projeto vão sair da
  conta que usam hoje e avisa quando todas as contas que podem rodar estão esgotadas (aí as conversas esperam uma
  conta voltar).
- **Como a nuvem conta os computadores.** Computador removido, nunca visto ou parado há mais de um dia não entra na
  checagem. Projeto cujo "Roda em" só tem computadores removidos não roda em lugar nenhum: ligar assim é recusado,
  com o pedido de escolher um computador.

### Fica para depois

- Projeto já ligado que perde contas no rascunho não é checado de novo (a nuvem segue com a recusa dela).
- A checagem olha todos os computadores do "Roda em", mesmo aquele onde o projeto não tem pasta nem regra, e não
  confere o computador que já estava no "Roda em" quando o projeto ganha uma pasta nele.
- A checagem é uma aproximação da escolha da nuvem: não vê a conta em uso em outro computador, a leitura de uso velha,
  a agenda nem o teto da semana.
- Prioridade por projeto e usar primeiro a franquia que vai vencer.

## 0.22.0 · 26/11/2026

Recurso novo para quem separa as contas por projeto e usa o OpenBot no Mac: o projeto pode pegar os agentes de uma
pasta da barra lateral do OpenBot, com as subpastas dela. Mudam o agente, a nuvem e o painel. Quem não escolher
nenhuma pasta do OpenBot num projeto não vê mudança no que cada conversa recebe.

### O que muda em Projetos

- **Escolher uma pasta do OpenBot.** No editor do projeto e do subprojeto, em cada computador, a lista das pastas da
  barra lateral do OpenBot daquele computador, com o caminho (pasta e subpasta) e quantos agentes caem em cada uma.
  Escolher uma pasta põe no projeto as conversas dos agentes dela e das subpastas, só naquele computador. Agente que
  muda de pasta no OpenBot segue a pasta nova sem mexer no projeto.
- **Uma pasta, um projeto.** A pasta que já está em outro projeto no mesmo computador aparece na lista com o nome dele
  e não pode ser escolhida de novo.
- **Pasta que sumiu.** Se a pasta for apagada no OpenBot, a regra continua no projeto, marcada como pasta que sumiu,
  para você tirar.
- **Quando a lista aparece.** Só para o computador onde o projeto roda e que já está na 0.22.0. Computador ainda em
  versão anterior mostra o aviso de que precisa atualizar, e a nuvem não aplica a regra a ele até ele subir.

### Qual regra vale

Regras mais específicas continuam na frente: a pasta de trabalho do agente (exata ou mais funda) e o nome da pasta vêm
antes da pasta do OpenBot; a pasta do OpenBot vem antes do texto do título e da pasta de trabalho de um nível acima.
Entre uma pasta e a subpasta dela, vale a subpasta. O agente, a nuvem e o painel seguem a mesma ordem.

### Quando a barra do OpenBot não pode ser lida

- **Nenhuma leitura que falha tira um agente do projeto.** A nuvem guarda as pastas que estavam; o agente guarda a
  última leitura boa no disco (`~/.reveza/openbot-barra.json`) e, ao ligar de novo, já sabe as pastas.
- **A dúvida vale só para quem ela atinge.** Se a barra não pode ser lida agora, só o agente cuja pasta o Reveza não
  conhece fica em dúvida. A conversa dele espera no máximo 3 minutos por uma leitura boa e depois abre pelas outras
  regras do projeto, com um aviso no painel no máximo uma vez por hora. A retomada depois do limite espera do mesmo
  jeito.
- **O `reveza doctor`** avisa quando o arquivo da barra sumiu e o Reveza segue com as pastas guardadas.

### Fica para depois

- Criar projetos a partir das pastas do OpenBot de uma vez.
- Ler a barra do OpenBot fora do macOS.
- Os itens que a 0.21.0 deixou para depois.

## 0.21.2 · 26/11/2026

Melhoria no painel para quem separa as contas por projeto: escolher os agentes do OpenBot de cada computador num
projeto ou subprojeto, e saber antes de salvar quando ligar um projeto deixa um computador sem conta livre. Mudam o
painel e a nuvem (a gravação do cadastro passa a conferir que nada mudou desde a leitura); o agente e o lançador sobem
de número, sem mudança no funcionamento.

### O que muda em Projetos

- **Os agentes do OpenBot de cada computador.** No projeto e no subprojeto, a lista dos agentes do OpenBot daquele
  computador, com busca e com o projeto previsto pelas regras. Marcar grava a regra da pasta naquele computador: todos
  os agentes que usam a mesma pasta seguem juntos. A lista pode conter agentes antigos. Quem entra por uma regra mais
  larga aparece marcado, com a regra que o pega. Nada muda antes de Salvar.
- **Regra pelo nome.** "Nome ou título contém" pega os agentes do computador com aquele texto no nome ou no título,
  inclusive os criados depois, com a prévia de quantos e quais casam.
- **Sugestão de pasta com o nome do agente.** A pasta de um agente aparece com o nome dele nas sugestões.
- **Aviso de conta livre.** Com um projeto ligado, a tela avisa, antes de salvar, quando não sobra conta (ou conta com
  folga) para as conversas que ficam fora dos projetos ligados. O aviso usa as informações disponíveis no painel e
  não garante disponibilidade futura.
- **O mesmo texto em dois projetos no mesmo computador** é recusado na tela, com mensagem própria (antes, só a nuvem
  recusava, ao salvar, com uma mensagem que falava em pasta).
- **O agente que sai de um projeto mostra de onde saiu.** Enquanto a edição não é salva, a linha dele diz "Estava em
  Alfa antes desta edição", com o botão **Devolver**, que o põe de volta lá com a regra como estava. Vale para marcar
  em outro projeto, desmarcar, tirar a linha da pasta ou apagar o projeto novo em que ele foi marcado. Nada volta
  sozinho.
- **Recuperação depois de salvar.** A edição espera uma leitura nova do cadastro, começada depois da gravação. Se a
  leitura falhar, a tela deixa tentar de novo, só a leitura, sem repetir a gravação. Se a resposta da gravação se
  perder, o cadastro de projetos fica bloqueado para edição nesta aba, também no **Alocar** da tela Contas e depois de
  sair da tela e voltar, e a tela oferece o botão **Recarregar a página**, para conferir o que foi salvo antes de mudar
  de novo. Enquanto uma gravação feita antes não responde, a edição espera por ela. Recusa que o banco comprova, como
  um campo que falta, continua devolvendo o rascunho para corrigir na hora.
- **A nuvem confere antes de gravar.** O painel lê a revisão do cadastro junto com ele e a manda ao salvar, no Alocar
  e ao apagar um projeto; se o cadastro mudou desde a leitura (uma gravação que se perdeu e terminou depois, outra aba,
  outro computador), a nuvem recusa sem mudar nada. No salvar, a tela mantém o rascunho para você ver e pede para
  descartar e fazer de novo; no apagar, a tela é atualizada e basta conferir e apagar de novo. Apagar um projeto salvo
  pede antes salvar ou descartar as mudanças em aberto. Painel aberto de versão anterior continua gravando como antes
  até a página ser recarregada.

### Correção na troca manual

- O **Trocar agora**, em Computadores, mostrava "Não deu certo. Tente de novo em instantes." quando a nuvem recusava a
  troca por um motivo conhecido: conta reservada a um projeto ligado, conta esgotada ou sessão de projeto rodando na
  conta em uso. Agora mostra o motivo e o que fazer.

### Fica para depois

- Escolher no projeto uma pasta da barra lateral do OpenBot, com as subpastas, e os agentes que estiverem nela.
- Os itens que a 0.21.0 deixou para depois.

## 0.21.1 · 25/11/2026

Correção para quem usa mais de um computador: o computador que bate o limite sem conta livre recebe a conta de outro
computador que está parado. Muda a nuvem, e o painel ganha os textos da troca nova; o agente e o lançador só sobem de
número.

### O que muda

- **A conta parada vai para quem trabalha.** Antes, a conta atribuída a um computador ficava com ele mesmo parado, e o
  computador que batia o limite esperava a própria conta renovar, com uma conta de folga parada no computador ao lado.
  Agora, sem conta livre, a nuvem procura um computador parado (ligado há mais de 60 minutos, sem sessão e sem limite
  nesse tempo, com a conta há mais de 30 minutos e o uso dela sem subir), leva esse computador para a conta mais gasta
  entre as sem dono (a preferida de outro computador só quando não houver outra) e passa a conta dele a quem parou. A
  conta chega assim que o computador parado a solta, em geral no minuto seguinte.
- **Sem troca direta entre os dois.** Cada agente pega a conta nova antes de soltar a antiga; por isso a troca passa
  sempre por uma terceira conta, sem dono. Sem ela, nada muda e sai o alerta de sempre.
- **Quem pede precisa estar trabalhando:** a conta em uso está cheia, ou acima do ponto de troca e passada a espera
  entre trocas, e ele bateu o limite (nessa conta, nas últimas 5 horas) ou tem sessão nela com atividade nos últimos 15
  minutos. A falta do modelo da sessão não conta como limite, e sessão de projeto, que roda em outra conta, também não.
  Dois computadores parados não trocam entre si, e quem bateu o limite na própria conta não a cede, nem logo depois que
  ela renova. O computador que cedeu fica nessa conta enquanto estiver parado, sem as trocas da regra (ponto de troca,
  preferida, rodízio) nem o aviso de 90%; quando volta a trabalhar e bate o limite, troca como sempre.
- **Fica como estava:** conta escolhida à mão (painel ou API), computador fora do ar, conta presa a uma sessão de
  projeto e a troca automática desligada.
- **No painel:** as duas trocas novas aparecem com o motivo nos dois idiomas, também nos alertas em inglês, e o Como
  funciona diz o que acontece sem conta livre.
- **Limite conhecido:** uma sessão que espera mais de 60 minutos sem escrever nada parece parada. Ela segue na conta
  nova e, se bater o limite, troca pelo caminho normal.

## 0.21.0 · 24/11/2026

Melhoria para quem separa as contas por projeto: a conversa de um projeto sem conta livre espera a conta dele em vez de
falhar, e a conta em uso do computador, quando esgotada, não recebe conversa nova de projeto. Mudam o agente e o
lançador; a nuvem e o painel só sobem de número.

### O que muda para quem usa projetos

- **A conversa espera a conta do projeto.** Antes, com o projeto ligado e nenhuma conta dele livre, o lançador recusava a
  conversa na hora (saída 78). Agora ele espera até 12 minutos, perguntando ao agente a cada 15 segundos, e abre assim
  que uma conta do projeto fica livre. Passado o prazo, sai 78 com o motivo, como antes. `REVEZA_ESPERA_S=0` volta ao
  jeito antigo.
- **Só uma resposta certa tira da espera:** a pasta de login do projeto, ou a confirmação de que a conta em uso no
  computador é do projeto e ficou presa a ele. Erro, agente sem responder ou resposta sem certeza não abrem a conversa em
  outra conta: a espera continua.
- **A conta em uso esgotada fica de fora.** Esgotada é a conta com uma janela que decide a troca (a de 5 horas ou uma
  das semanais que decidem) em 100% e ainda sem renovar, o mesmo critério do Trocar agora do painel. Quando é a conta
  em uso do computador, a conversa nova de projeto não abre nela e espera, e `reveza trocar` (sem nuvem ou com
  `--local`) recusa trocar para qualquer conta esgotada. Quem já está numa conta que encheu fica até a troca: nada
  derruba conversa aberta. A conta da própria trilha do projeto ainda não passa por esse teste (fica para a 0.21.1).
- **Comando que não conversa não segura conta:** `--version`, `doctor`, `mcp`, `config` e afins rodam sem esperar: o
  agente responde pelo que já sabe, sem pedir conta à nuvem nem marcar a trilha como pedida.
  `auth` e `setup-token` abertos numa pasta de projeto usam o login normal do computador, não a pasta de login do
  projeto. `agents`, `attach`, `respawn`, `ultrareview` e `gateway` contam como conversa.
- **O lançador novo entra sem atrapalhar quem espera:** a instalação grava o arquivo novo ao lado e troca de uma vez, e
  a pergunta usa a pasta real (sem atalhos), para a mesma pasta não valer como duas.

### Correções que vieram junto

- O agente não recebia o número do processo do lançador desde a 0.18.0, e a trava da conta em uso não sabia de qual
  conversa era. Só afetava projeto ligado.
- A falha ao ler os agentes do OpenBot não vira mais uma lista vazia: o agente mantém a última lista e tenta de novo em
  30 segundos.
- O roteiro de testes do agente para quando o filtro não acha nenhum teste compilado, em vez de passar sem rodar nada.
- A conversa que perguntou duas vezes (a primeira resposta passou do prazo) e abriu na trilha não segura mais a conta
  em uso do computador pela vida toda.

### Fica para a 0.21.1

- A troca pela API, a escolha da conta de uma trilha nova e a trilha que já tem conta também vão recusar a conta
  esgotada (uma mudança na nuvem, com o cuidado do projeto sem transbordo).
- A espera do lançador no Windows.

## 0.20.2 · 24/11/2026

Correção no painel: a tela Contas mostra em qual projeto cada conta está, e o projeto novo nasce num computador, nunca
em todos. Só o painel muda: a nuvem e o agente sobem de número, sem mudança no funcionamento.

### O que muda no painel

- **Contas ganhou a coluna Projeto, no lugar da prioridade.** Cada conta mostra os projetos em que está, onde cada um
  roda e se está ligado, desligado ou em teste. O botão **Alocar** põe ou tira a conta de um projeto ali mesmo, com a
  mesma conferência da tela Projetos: não deixa um projeto ligado sem conta e, quando um computador vai sair da conta,
  pergunta antes. Subprojeto continua na tela Projetos, onde se vê quais contas ele herda do projeto. A conta que está
  saindo do Reveza não se aloca.
- **A prioridade saiu da tabela** (a ordem da lista já é a da prioridade) e continua em **Editar regras**. A coluna mostra
  só as regras fora do padrão: sem créditos, reserva, pausada, teto da semana, modelo e agenda.
- **Projeto novo, por computador:** o botão diz onde ele nasce ("Novo projeto em Notebook", pelo computador da aba).
  **Roda em** não oferece mais "Todos": cada projeto roda nos computadores que você marcar. O projeto antigo, que roda em
  todos, mostra "Todos" marcado e em destaque; tocar nele ou num computador deixa o projeto só onde você escolher.
- **Aviso dos projetos que rodam em todos os computadores**, com os nomes e como separar. Aparece só com mais de um
  computador.

## 0.20.1 · 24/11/2026

Correção: a empresa cadastrada valia em todos os computadores. Agora ela se chama **projeto** e vale só nos computadores
que você escolher. Precisa da nuvem na 0.20.1.

### O que muda no painel

- **Empresas virou Projetos**, e o nível de dentro virou **subprojeto**. O endereço antigo continua abrindo a tela.
- **Cada computador mostra só os projetos dele.** O projeto novo nasce no computador em que você está. Em **Roda em** você
  escolhe outros computadores ou todos, e **Trazer de outro computador** coloca aqui um projeto que já existe.
- **A lista de contas mostra o que importa para escolher:** se a conta está livre ou em uso, em qual computador e
  projeto, e os limites de 5 horas, da semana e do Fable, com a hora em que voltam.
- **Antes de salvar, a conta avisa quem sai dela.** Uma conta fica em um login por vez: ao marcá-la num projeto ligado, o
  computador que está nela passa para outra, se houver uma livre.
- **As recusas do cadastro dizem o motivo** (escolher um computador, um subprojeto que usa a conta do projeto), em vez de
  pedir para tentar de novo.

### O que muda no funcionamento

- **O projeto só vale onde roda.** Em outro computador ele não pega sessão, não manda as regras de pasta e não pede conta.
  O filtro é na nuvem, então um computador que ainda não atualizou já recebe certo.
- **O que já existe segue igual:** o projeto antigo vale em todos os computadores. A exceção é quem tinha todas as pastas
  presas a computadores: ele passa a rodar nesses computadores.
- **Conta de um projeto de outro computador:** o computador que está nela passa para uma conta livre. Sem nenhuma, vai
  para uma conta de um projeto dele; sem essa também, fica onde está e o painel avisa uma vez por hora.
- **Só os computadores do projeto contam para ligar:** um computador antigo que não roda o projeto não impede mais. Levar
  para um computador antigo um projeto que tem subprojeto ligado também pede para atualizar antes.
- **Menos desgaste do disco:** o registro de uso era a maior parte do que o agente escrevia. Agora vai ao disco a cada 10
  minutos, e `reveza uso` diz a hora da última gravação. Depois de o agente reiniciar, o uso só vai à nuvem quando a
  primeira leitura das conversas termina, para o painel não mostrar um número menor por alguns minutos.

## 0.20.0 · 23/11/2026

Empresas virou um cadastro. A ordem é a do trabalho: o **computador**, a **empresa**, os **projetos** dentro dela e a
**conta** de cada um. A conta da empresa vale para todos os projetos que não têm a sua. Precisa da nuvem na 0.20.0.

### O que muda no painel

- **Empresas** agora fica em **Operação**, logo depois de Computadores, e tem só o cadastro. Os números por empresa e
  projeto foram para a tela de **Uso**.
- Você escolhe o computador, a empresa numa lista à esquerda e edita tudo à direita, sem janela por cima: nome, contas,
  pasta naquele computador (ou em todos) e os projetos. Cada projeto usa a conta da empresa ou uma própria.
- Uma linha mostra o que acontece quando a conta enche: espera ela voltar ou troca só entre as contas marcadas.

### O que muda no funcionamento

- **Só naquela conta:** a empresa ou o projeto salvo pelo cadastro novo roda só nas contas marcadas, sem transbordo e sem
  cair na conta do computador. Se a conta em uso no computador já é uma das marcadas, a sessão abre nela. Sem conta
  livre, a sessão não abre e diz o motivo.
- **A troca respeita a sessão aberta:** enquanto uma sessão de empresa ou projeto roda na conta em uso do computador, essa
  conta não sai dali. Se ela encher, as sessões desse computador esperam ela voltar e o painel avisa uma vez por hora; a
  troca à mão é recusada até a sessão fechar. Isso vale também para conta pausada, sem login ou marcada para sair: ela
  só sai depois que a sessão fechar, e o painel avisa.
- **Sessão retomada segue a mesma regra:** a sessão que parou volta numa conta da empresa ou do projeto, ou espera na
  fila. Comandos que não abrem conversa (versão, login, ajuda) continuam funcionando com a conta ocupada.
- **Computador que dormiu ou religou** segue as últimas regras até a nuvem responder e não entrega a conta de uma sessão
  aberta. Com a nuvem lenta, a sessão nova é recusada em vez de abrir na conta errada.
- **Salvar é tudo ou nada:** se uma parte for recusada, nada do que você editou fica gravado pela metade.
- **Atualize os computadores antes:** o painel não deixa ligar uma empresa ou projeto enquanto um computador visto nas
  últimas 24 horas estiver abaixo da 0.20.0, e diz qual é.
- **Uma conta pode servir a várias empresas** no mesmo computador. Em computadores diferentes, ela atende um por vez,
  porque o login da conta gira.
- **Cada pasta pode valer só num computador:** a mesma pasta pode ser de empresas diferentes em computadores diferentes.
- **Ligar a empresa liga junto** os projetos dela que têm conta própria, e eles também passam a rodar só nas contas deles.
- **Conta dividida entre empresas:** se você mudar a lista de uma delas, a troca automática só vai para uma conta que sirva
  a todas que podem ter sessão aberta naquele login, até essas sessões fecharem.
- **Sessão sem tela esperando a conta** volta se a conta soltar dentro do prazo da fila (2 horas, ou 6 no OpenBot). Depois
  disso ela não reabre sozinha, e o painel avisa.
- Quem já usa empresas segue como antes até salvar pelo cadastro novo.

## 0.19.0 · 23/11/2026

Projetos dentro da empresa e um modo de teste. A empresa agora pode ter **projetos**, cada um com as contas dele (ou as
da empresa) e o seu próprio **modo de revezamento**: desligado, em teste ou ligado. Vem tudo **desligado**: sem
empresa ou projeto ligado, as contas giram juntas em todos os computadores, como antes. Precisa da nuvem na 0.19.0 (o
instalador atualiza a nuvem; cada computador se atualiza sozinho, ou pelo painel em **Computadores → Atualizar**).

### O que muda no painel (Empresas)

- **Projetos:** em cada empresa, **Novo projeto**. O nome é único dentro da empresa. O projeto usa as contas marcadas
  para ele; sem nenhuma, usa as da empresa. As regras de pasta dele vencem as da empresa (a pasta mais específica
  ganha), então `~/clientes/loja/site` pode ir para o projeto "Site" e o resto de `~/clientes/loja` para a empresa.
- **Modo de cada empresa e projeto**, no lugar da chave "Separar as contas":
  - **Desligado:** as sessões giram junto com todas as contas (o de fábrica).
  - **Em teste:** nada muda nas sessões. De minuto em minuto a nuvem decide qual conta a empresa ou o projeto usaria
    em cada computador com sessão aberta nas pastas dele, e o painel mostra "usaria X, e hoje usa Y", com as trocas
    que teria feito. Serve para conferir antes de ligar. Nas sessões, a empresa em teste fica como desligada, e o
    projeto em teste segue o modo de verdade da empresa dele.
  - **Ligado:** como a "Separar as contas" da 0.18.0: as sessões abertas pelo lançador nas pastas dele usam só as
    contas dele (e o transbordo).
  - O projeto pode seguir o modo da empresa (o de fábrica) ou ter o seu. Um projeto desligado dentro de uma empresa
    ligada volta para o revezamento de todas as contas. Uma empresa desligada não tira pasta nenhuma do revezamento,
    como na 0.18.0.
- **Transbordo do projeto:** quando as contas do projeto acabam, ele usa as da empresa e depois o transbordo dela (o de
  fábrica), ou tem um transbordo próprio.
- **Revezamento:** o quadro do topo diz se as contas giram todas juntas ou por empresa e projeto, quantas estão ligadas
  e quantas em teste.
- **Números por projeto:** custo, tokens, trocas, sessões e contas de cada projeto, ou somados na empresa (a chave
  "Números por").
- **Conta compartilhada:** a conta marcada para mais de uma empresa ou projeto ganha um aviso de que o uso de um pode
  consumir a cota dos outros.

### Computadores em versões diferentes

- O agente da 0.18.0 não sabe mandar uma subpasta de volta para o revezamento de todas as contas. Enquanto um
  computador estiver antes da 0.19.0, a nuvem não manda a ele a empresa que ele erraria: a empresa ligada com um
  projeto desligado que tem regra de pasta, e a empresa ligada cuja regra pode cruzar com a de um projeto desligado de
  outra empresa (regra por nome de pasta conta sempre; por caminho, quando um está dentro do outro). Lá essa empresa
  fica como antes de ser ligada, sem conta errada e sem sessão interrompida. O painel lista quais computadores estão
  atrás e o que não vale neles. Ao se atualizar, o computador passa a receber tudo.
- Com a nuvem fora do ar, o agente que segue rodando continua usando as últimas regras que recebeu (passados 10
  minutos, a resposta ao lançador vem marcada como vencida, e o registro avisa uma vez a cada 10 minutos). Nada volta
  para o revezamento de todas as contas só porque a nuvem demorou a responder. Se o agente reiniciar com a nuvem
  fora do ar, as sessões novas vão para o revezamento de todas as contas até a nuvem voltar.

### Por baixo

- Nuvem: `empresas.pai`, `empresas.modo` e `empresas.herdar_transbordo` (0040), a tabela `trilhas_sombra` (só
  leitura para membros) e as funções na 0041; a agenda do teste (0042) roda de minuto em minuto e, sem nada em
  teste, só apaga linhas paradas. O índice do nome da empresa passa a valer dentro da mesma empresa (nenhum dado
  sai).
- O modo "em teste" não troca posse, atribuição nem login: só grava o que faria.

### Limites desta versão

- O projeto não muda de empresa (crie outro e mova as regras).
- O modo em teste só olha as sessões que o computador relatou nos últimos 10 minutos.
- Os limites da 0.18.0 seguem: a sessão já aberta não muda de empresa, o login de servidor MCP com OAuth é pedido de
  novo dentro de uma trilha, e o Windows segue sem lançador.

## 0.18.0 · 21/11/2026

Cada empresa nas contas dela. Na 0.17.0 as marcas só separavam os números; agora a empresa pode **separar as contas**:
as sessões abertas nas pastas dela usam só as contas marcadas para ela, e o transbordo escolhido diz o que fazer quando
elas acabam. Vem **desligado**: nada muda até alguém ligar a chave numa empresa e abrir as sessões pelo lançador do
Reveza. Precisa da nuvem e do computador na 0.18.0 (o instalador atualiza a nuvem; cada computador se atualiza
sozinho, ou pelo painel em **Computadores → Atualizar**). macOS e Linux; no Windows segue como na 0.17.0.

### Como ligar

1. No painel, em **Empresas**, edite a empresa e ligue **Separar as contas desta empresa**. Confira, na aba
   **Contas**, que ela tem contas marcadas, e escolha o transbordo.
2. Abra as sessões pelo lançador `~/.reveza/lancador/claude` (no terminal, um alias ou o PATH; em outro programa, a
   opção dele de caminho do assistente). Ele pergunta ao agente qual é a empresa da pasta e abre a sessão no login
   dela; pasta sem dono ou empresa sem separar segue na conta da vez, como antes.

### O que acontece por baixo

- **Uma trilha por empresa em cada computador:** um lugar de login só dela (`~/.reveza/trilhas/<empresa>`), com uma
  conta escolhida pela nuvem entre as da empresa. A mesma conta nunca está em duas trilhas nem na trilha e na conta da
  vez ao mesmo tempo, e a conta só de empresas separadas não vai para as outras sessões.
- **Limite e troca na trilha:** o uso e o limite da sessão vão para a conta da trilha; no limite a nuvem escolhe outra
  conta da empresa (ou do transbordo), e a sessão parada continua na conta nova. As sessões das outras empresas e as
  sem dono não são tocadas.
- **Login devolvido:** quando a conta sai da trilha (a empresa parou de usar por 10 min, ou a conta foi para outra), o
  login renovado volta para o cofre, para o próximo uso não pedir para entrar de novo.
- **Sem conta para a empresa:** a sessão abre na conta da vez e o agente grava um aviso, no máximo um a cada 10 min.
- **No painel:** a chave por empresa (some com a nuvem de antes da 0.18.0) e, em cada empresa separada, a conta em uso
  em cada computador. Empresa com sessão na trilha só sai depois de desligar a chave e as sessões terminarem.

### Limites desta versão

- A sessão que já está aberta não muda de empresa: vale para as abertas depois de ligar.
- O login de servidor MCP com OAuth mora junto com o login da conta: dentro de uma trilha ele é pedido de novo.
- Windows: sem lançador.

## 0.17.0 · 21/11/2026

O uso separado por empresa ou projeto. Quem usa as mesmas contas para trabalhos diferentes (clientes, empresas,
projetos pessoais) agora vê, no painel, quanto cada um gastou, em quais contas e em quais pastas. Nesta versão nada
muda na troca: as marcas só organizam os números, e a escolha de conta por empresa vem numa próxima versão, já
aproveitando o que for marcado agora. Precisa da nuvem e dos computadores na 0.17.0 (o instalador atualiza a nuvem; cada
computador se atualiza sozinho, ou pelo painel em **Computadores → Atualizar**).

### Tela nova: Empresas

- **Números por empresa** no período (7, 30 ou 90 dias), por dia ou por semana: custo, tokens (entrada, saída e
  cache), trocas de conta, sessões, agentes, as contas que trabalharam e as pastas, com o gráfico empilhado por empresa.
  O uso que nenhuma regra pegou fica em "Sem dono".
- **Empresas de cada conta:** marque quais empresas cada conta atende (conta sem marca atende todas) e veja onde cada
  conta trabalhou no período.
- **De quem é cada pasta:** uma regra por caminho (a pasta e tudo dentro dela), por nome (qualquer pasta com esse nome)
  ou pelo título do agente do OpenBot. A lista "Pastas sem dono" mostra o que falta classificar, da mais cara para a
  mais barata, e cria a regra com um clique. A classificação é feita na leitura: mudar uma regra reorganiza também o
  passado, e o uso nunca é apagado. A pasta pessoal ou a raiz do disco inteira não viram regra (pegariam o uso de
  todas as empresas), e o caminho do Windows com a letra do disco (`D:/...`) vale como os outros.
- **Transbordo:** para cada empresa, o que fazer quando as contas dela acabarem (esperar, usar qualquer outra ou só as
  escolhidas). Fica gravado para a escolha de conta por empresa.
- **Sugestão pelo domínio do e-mail:** sem nenhuma empresa criada, o painel propõe uma por domínio das contas, com as
  contas já marcadas; nada é criado sem o clique.

### O agente conta a pasta de cada uso

- **O que acontecia:** o uso era guardado só pelo nome curto da pasta, então dois projetos com o mesmo nome em lugares
  diferentes se misturavam.
- **Agora:** cada linha de uso e cada sessão levam a pasta inteira (a raiz do repositório git, relativa à pasta
  pessoal; uma árvore de trabalho conta como o repositório dela). O computador também relata os agentes do OpenBot que
  encontra (pasta, nome e título, lidos do banco dele só para leitura), para a regra por título.
- **Trocas sem contar duas vezes:** o evento de troca do agente passa a levar o id da conta na nuvem; o painel conta a
  troca uma vez, e os eventos antigos são reconhecidos pelo texto.

## 0.16.4 · 16/11/2026

A troca automática voltou a funcionar no computador que não conseguia ler a própria conta. A nuvem decide a troca
pelo consumo que cada computador conta a ela, e um computador contava um número velho como se fosse novo; ao mesmo
tempo, o login da conta em uso dele tinha morrido, e um login novo, feito em outro computador, não chegava ao cofre.
Precisa dos computadores na 0.16.4 (cada um se atualiza sozinho, ou pelo painel em **Computadores → Atualizar**); a
nuvem e o painel não mudam.

### O consumo velho não vai mais à nuvem como se fosse novo

- **O que acontecia:** o computador mandava à nuvem, a cada minuto, o último consumo que conhecia das contas que tinha
  em mãos, sem dizer de quando era a leitura, e a nuvem o gravava como lido agora. Quando a leitura parava de dar certo,
  a nuvem seguia vendo o número de horas antes: num caso, 57% por 7 horas numa conta que já estava em 100%, e nenhuma
  troca saiu.
- **Agora:** só vai à nuvem a leitura dos últimos 15 minutos. E quando a conta em uso passa 15 minutos sem leitura (nem
  da conta nem das sessões), sai um alerta no painel, uma vez, com o motivo: sem esse número, a troca automática não
  sabe quando trocar.

### Login da conta em uso que morreu

- **O que acontecia:** o login da conta em uso venceu e as sessões não conseguiam renovar (o provedor recusava). O
  agente esperava "as sessões renovarem na próxima chamada" para sempre: sem ler o uso, sem trocar, com o assistente
  pedindo login.
- **Agora:** vencido, recusado pelo provedor e sem renovação por 15 minutos, ele vale como assistente sem login: a
  conta volta pela cópia do cofre (se outro computador entrou de novo nela, é a cópia viva) e, se ela também estiver
  morta, a nuvem fica sabendo e manda outra conta.

### Login cancelado que parecia válido

- **O que acontecia:** a troca só renovava o login de destino quando ele estava perto de vencer pelo relógio. Um login
  que o provedor já tinha cancelado, mas com o horário ainda válido, ia para o assistente, ele o apagava ao tentar
  renovar, e a reposição punha a mesma cópia de volta a cada 10 minutos, sem a nuvem saber.
- **Agora:** sem leitura de uso recente com aquele login, a troca confere o perfil da conta antes; recusado, renova; e
  o login que não renova volta como "precisa entrar de novo", com a nuvem avisada na hora.

### Login novo que não chegava ao cofre

- **O que acontecia:** o computador guardava na memória uma posse de conta que a nuvem já tinha vencido. Ao entrar de
  novo numa conta, ele não pedia posse nova, a nuvem recusava a gravação no cofre, e ele repetia a mesma recusa a cada
  15 segundos, o dia todo (2.274 vezes num computador). Os outros computadores seguiam recebendo a cópia morta.
- **Agora:** a recusa por falta de posse tira a posse da lista, a próxima volta pede outra, e o login sobe. Com outro
  computador usando a conta, ele tenta de novo a cada 5 minutos, sem desistir. O erro sai no registro uma vez.

### A cópia mais nova é a que vence depois

- **O que acontecia:** entre a cópia do login guardada no computador e a do cofre, valia a de versão maior. Um
  computador que largava a conta devolvia a cópia morta dele com versão maior, e a próxima sincronização trocaria o
  login vivo pelo morto.
- **Agora:** vale a cópia emitida por último (a que vence depois): é a única que ainda renova, porque a renovação gira.
  A cópia local mais nova fica e sobe ao cofre.

### Conversas do OpenBot sem o mod

- **O que acontecia:** o OpenBot só carrega a configuração do assistente (onde mora o mod do Reveza) com a opção
  **Usar minha configuração do Claude Code** ligada, e ela vem desligada. Sem o mod, o Reveza não vê o limite nem o
  uso ao vivo dessas conversas.
- **Agora:** a Saúde do computador (e o `reveza doctor`) mostra "Conversas do OpenBot" com aviso quando a opção está
  desligada, dizendo onde ligar.

Conta sem janela de 5 horas (há planos que não têm): o provedor manda essa janela vazia, e a decisão usa só as janelas
que existem. Nada muda para elas.

Dica para quem usa o OpenBot: quando a conta bate o limite, o próprio OpenBot segura os agentes e só confere de novo
de 15 em 15 minutos (às vezes até a hora em que a conta antiga renova), mesmo com o Reveza já em outra conta. Mandar
uma mensagem ao agente solta na hora. Isso é do OpenBot, e o pedido para ele perceber a troca já foi feito à equipe
dele.

## 0.16.3 · 12/11/2026

A mesma pessoa em dois planos do Claude (Team e Pro individual) agora são duas contas no Reveza, cada uma com o seu
login e o seu consumo. Antes, a segunda substituía a primeira: o e-mail sozinho era a identidade da conta.

### Duas contas com o mesmo e-mail, uma em cada plano

- **O que acontecia:** a conta do Team foi registrada no cofre. Quando a mesma conta foi conectada no plano individual,
  o registro encontrou a linha pelo e-mail e gravou por cima: a conta do Team sumiu do painel, o login dela foi
  substituído pelo do plano individual e o computador entrava em troca a cada ciclo, porque as duas apontavam para a
  mesma conta da nuvem.
- **Agora:** a identidade da conta é o e-mail **e** a organização do Claude. As duas linhas coexistem, cada uma com o
  seu cofre, o seu consumo e a sua prioridade. O computador confere as contas locais na primeira conversa com a nuvem
  e separa as que estavam fundidas: a linha antiga, sem o uuid da organização, é adotada pelo registro da mesma
  organização textual, e as outras são criadas com o login que já está no computador. Agente antigo não registra por
  cima de um e-mail com duas contas: a nuvem recusa e pede a atualização.

## 0.16.2 · 10/11/2026

A retomada depois do limite ficou certa: conversa de agente do OpenBot cortada continua uma vez, pelo próprio OpenBot;
sessão sem tela que ainda roda não ganha cópia; as sessões sem tela voltam uma por vez; e passada antiga de uma rotina
não volta. Precisa dos computadores na 0.16.2 (cada um se atualiza sozinho, ou pelo painel em **Computadores →
Atualizar**); a nuvem e o painel não mudam.

### Conversa de agente do OpenBot continua depois do limite

- **O que acontecia:** a 0.16.1 parou de abrir cópia dessas conversas, supondo que o OpenBot as reabria. Não reabre: o
  turno cortado pelo limite ficava cortado até alguém mandar mensagem de novo.
- **Agora:** com o OpenBot no computador (por enquanto no macOS), quando o crédito volta (pela troca de conta ou pela
  janela que renova), o Reveza manda ao chat principal do agente, pelo comando do próprio OpenBot, um pedido curto para
  continuar de onde parou, uma vez por corte, uma conversa por vez e com 60 s entre elas. Não manda quando a conversa já
  seguiu sozinha, quando ela é uma rodada de rotina (a próxima rodada cuida) nem quando o turno cortado era uma mensagem
  automática que o remetente repete (lista em `~/.reveza/retomar-ignorar.txt`). O banco do OpenBot é só lido.

### Uma retomada sem tela por vez, e passada antiga não volta

- **O que acontecia:** numa troca, o Reveza reabriu 13 sessões sem tela no mesmo segundo, 9 delas passadas antigas de
  uma rotina de 5 em 5 minutos que já tinha seguido. Gastaram crédito à toa e repetiram registros.
- **Agora:** as sessões sem tela voltam uma por vez: a próxima espera a anterior sair. Quem roda `claude -p` de tempos
  em tempos pode pôr `REVEZA_ROTINA=<nome>` no ambiente da passada: da mesma rotina só a mais nova volta, e nenhuma se
  outra passada dela já começou. Sem a marca, nada muda nesse ponto. A sessão sem tela que parou com a troca já feita
  volta já, e, sem conta livre para trocar, volta quando a própria conta renova.

### Sessão sem tela que ainda roda não ganha cópia

Quando a conta trocava, a retomada abria `claude --resume -p` na sessão que bateu o limite mesmo com o processo dela
ainda vivo, e na troca seguinte abria outra por cima da primeira.

- **O que acontecia:** o processo que bate o limite pode seguir vivo, relendo o login e trabalhando na conta nova. Um
  `claude -p` agendado foi reaberto duas vezes, em duas trocas seguidas, com o processo original ainda vivo: as cópias
  fizeram o mesmo trabalho de novo, e registros e avisos saíram em dobro.
- **Agora:** antes de retomar, o Reveza procura um processo da conversa no computador (pela linha de comando e pelo
  registro de sessões do próprio assistente). Com processo vivo, a sessão espera na fila e não ganha cópia, nem na troca
  seguinte. Quando ele sai, ela volta uma vez, e só se a conversa parou no limite; se ele seguiu na conta nova até o
  fim, a fila diz que ela voltou a trabalhar sozinha e nada reabre. O **retomar** do painel com processo vivo responde
  que a sessão ainda roda.

## 0.16.1 · 10/11/2026

Conversa de outro programa não é mais reaberta em dobro. Quando a conta trocava, a retomada das sessões sem tela
reabria com `claude --resume -p` também a conversa que outro programa tinha aberto (um agente do OpenBot, um app pelo
SDK do Claude), e o programa reabria a dele na conta nova. Precisa dos computadores na 0.16.1 (cada um se atualiza
sozinho, ou pelo painel em **Computadores → Atualizar**); a nuvem e o painel não mudam.

- **O que acontecia:** ficavam duas cópias trabalhando juntas, na mesma conversa e nas mesmas pastas, e a resposta da
  cópia do Reveza ia para o registro dele, não para quem conversava. Um envio no meio da tarefa podia sair em dobro.
- **Agora:** a retomada lê, no começo da transcrição, quem abriu a conversa e só reabre a do próprio assistente (o
  terminal e o `claude -p`). A de outro programa, ou a que roda numa pasta de agente do OpenBot
  (`~/OpenBot/Agents/<agente>`), fica de fora: na fila ela aparece como descartada, com um evento dizendo de quem ela é,
  e o **retomar** do painel responde que o programa a reabre sozinho.

## 0.16.0 · 10/11/2026

Correção do login que caía e a semana do Fable no painel. O computador ficava pedindo login, com o Corrigir dizendo
que tinha corrigido; a conta removida não saía; conta esgotada ainda dava para usar à mão; e o painel não mostrava a
semana do Fable. Pedidos do Paulo: "fica dizendo que precisa fazer login... tem 9 de 10 e botão corrigir, mas não
corrigi nada. A IA não responde lá", "tá marcado para sair do reveza e não sai", "Contas esgotadas não pode ser usadas,
o botão de usar agora nem deve ficar ativo" e "não mostra o do fable". Precisa da nuvem na 0.16.0 (migração 0034: a
nuvem se atualiza sozinha, ou pelo **Atualizar a nuvem**), do painel novo e dos computadores na 0.16.0 (cada um se
atualiza sozinho, ou pelo painel em **Computadores → Atualizar**).

- **A semana do Fable no painel.** Em **Contas** e no cartão de cada computador da **Visão geral**, uma barra **Fable**
  embaixo da semana mostra o quanto já se usou do Fable incluso no plano na semana (passou de 100%, ele só segue com
  créditos de uso). Não é cota a mais: o Fable gasta também a semana da conta e, com ela cheia, para junto. O próprio
  Claude Code diz isso no "reset do Fable", que devolve à semana o que o Fable gastou. Antes ela aparecia só como uma
  linha pequena nas regras da conta.
- **Correção: o custo equivalente do Fable 5.2.** O preço dele não estava na tabela, e a leitura de cache saía 5 vezes
  acima, como a do Fable 5. Agora vale o preço da 5.2.

- **O que aconteceu.** Um computador pegou com `reveza trocar --local` a conta que estava com outro. Ao renovar o
  login, ele invalidou a cópia do outro computador e a do cofre. O assistente do outro apagou o login que não renovava
  e passou a pedir login; o Corrigir punha de volta o mesmo login morto (que o assistente apagava em segundos) e dizia
  "corrigido"; e a nuvem seguia mandando a mesma conta, porque nenhum computador contava a ela que o login tinha
  morrido.
- **O Corrigir testa o login antes de pôr.** Login vencido é renovado antes de entrar no assistente, também o da conta
  que já estava em uso quando o assistente saiu dela. Se ele não renova mais, a conta fica marcada para entrar de novo
  (**Contas → Entrar de novo**), a nuvem fica sabendo na hora e manda outra conta, que entra em segundos. O Corrigir diz
  isso, em vez de "corrigido".
- **Sem esperar o Corrigir.** O assistente que fica mais de 2 minutos sem login recebe de volta a conta deste
  computador, renovada, no máximo uma vez a cada 10 minutos; com o login morto, vale o item acima.
- **A nuvem fica sabendo do login morto das contas paradas.** O computador que descobre, ao ler o uso, que o login de
  uma conta parada morreu avisa a nuvem enquanto ainda está com ela. Antes avisava depois de soltá-la, a nuvem recusava,
  e a conta seguia sendo mandada a outros computadores.
- **`reveza trocar --local` não pega a conta de outro computador.** Com a nuvem ligada, a conta atribuída a outro
  computador, ou com ele naquele momento, é recusada: os dois renovariam o mesmo login, e um deles ficaria sem.
- **"Voltou a ter login" só com prova.** O computador que tinha nas mãos uma conta com o login morto contava à nuvem
  que ela estava boa, apagando a marca posta por outro; a nuvem a mandou a outro computador, que ficou sem login. Agora
  ele só diz isso com o login de pé no assistente ou com uma leitura de uso que deu certo há pouco.
- **A conta removida sai de verdade, e a vigia da nuvem voltou.** O uso de tokens da conta removida batia no de outra
  conta já removida, na mesma hora, e a remoção falhava inteira: desde 07/11 a vigia da nuvem parou (1.559 falhas em dois
  dias), e com ela os alertas de computador parado e de conta sem login e o aviso de folga. Agora o uso dessa hora soma
  no que já estava guardado, e cada passo da vigia corre à parte: um que falhe vira um erro nos eventos, no máximo um
  por hora, sem segurar os outros.
- **O Corrigir também cuida das contas que pedem login.** O item **Contas** do diagnóstico seguia acusando contas que
  acabavam de ser reconectadas em outro computador, e o Corrigir não mexia nele ("10 de 11" para sempre). Agora ele traz
  do cofre o login novo dessas contas e confere se abre; diz quais voltaram, quais estão com outro computador naquele
  momento e quais precisam mesmo entrar de novo.
- **Conta esgotada não entra à mão.** Com 100% na janela de 5 horas ou na semana, e a janela ainda sem renovar, o
  **Usar agora** (Contas) e o **Trocar conta agora** (Computadores) ficam desativados, com o motivo, e a nuvem recusa o
  pedido. A troca automática já não as escolhia.

## 0.15.0 · 07/11/2026

Sessões críticas: quando as contas ficam sem folga, só o que não pode parar continua. E a troca para de escolher
conta com a semana cheia e passa a preferir a mesma organização. Pedidos do Paulo: "todas as contas esgotaram e tudo
parou... tenho sessões de monitoramento e erros que não podem jamais parar" e "tivemos em 24h 50 trocas de contas...
isso não é bom né?". Precisa da nuvem na 0.15.0 (migração 0033: a nuvem se atualiza sozinha, ou pelo **Atualizar a
nuvem**), do painel novo e dos computadores na 0.15.0 (o mod novo vale nas sessões abertas depois da atualização).

- **Sessões críticas** (desligadas de fábrica). Em **Troca automática**, ligue **Sessões críticas** e escolha o gatilho
  (75% de fábrica). Quando nenhuma conta estiver abaixo dele, as sessões comuns esperam: o prompt e as ações delas são
  recusados com um aviso, e a que estava no meio de uma tarefa continua sozinha quando uma conta voltar a ter folga. As
  críticas seguem, gastando o que sobra; nenhuma conta fica parada esperando. Para marcar: `/reveza critica` dentro da
  sessão (de novo desmarca, e a marca vale quando a sessão é retomada), `REVEZA_CRITICA=1` antes do comando nas rotinas
  abertas por script, ou `reveza criticas marcar <sessão>` no terminal. A **Visão geral** mostra a faixa "Só as sessões
  críticas seguem agora", e o começo e o fim da espera ficam nos eventos. Sem nuvem, `reveza criticas ligar 75` liga.
- **Correção: a troca escolhia conta com a semana cheia.** Quando a leitura de uso ficava velha (o provedor limita as
  leituras), a nuvem deixava a semana de fora e a janela de 5 horas já renovada contava como zero: uma conta com a
  semana em 100% aparecia em 0%. Medido no Mac mini em 07/11 (das 10h49 de 06/11 às 10h49 de 07/11): 14 das 33 trocas
  foram para uma conta em 94% ou mais, e 3 voltaram em 16 segundos. Agora a última leitura de uma janela que ainda não
  renovou vale como piso.
- **A troca prefere a mesma organização.** O que a conversa já tem guardado vale só na organização da conta. Trocar
  para outra fez 67% das sessões abertas mandarem a conversa inteira de novo (17% na mesma organização), cerca de 11%
  do gasto de 48 h. Entre as contas livres, a da mesma organização da conta em uso vem antes, se ainda tiver 30 pontos
  de folga até a troca. A conta preferida do computador e a ordem das reservas continuam valendo antes disso.

## 0.14.0 · 06/11/2026

O computador novo ganha nome na hora de gerar o código. Pedido do Paulo: "deve ter um jeito de adicionar novo pc na
conta colocando o nome da máquina nova e gerar um código". Só o painel muda: no painel, **Computadores → Atualizar** na
linha Nuvem e painel; a nuvem e os computadores não precisam mudar.

- **Nome do computador novo:** em **Computadores → Ligar computador novo**, o primeiro campo é o nome da máquina (até
  60 caracteres). O código sai com esse nome: o computador já aparece assim na lista enquanto espera e continua assim
  depois de entrar. Vazio, fica o nome que o sistema dele manda, como antes.
- O painel avisa antes de gerar se o nome já é de outro computador, inclusive de um código gerado antes e ainda sem
  uso (aí é escolher outro nome ou revogar aquele na lista).
- Enquanto o computador novo entra, a janela mostra "Ligando" com o nome dado.
- A lista da janela agora diz o que ela escolhe: qual computador seu vai **aprovar** o novo (a janela do código abre
  nele). Antes ela se chamava "Onde você vai digitar o código" e parecia a lista do computador a adicionar.

## 0.13.0 · 06/11/2026

Remover conta passa a ter **Desfazer**, a nuvem avisa **antes** de faltar conta, as barras de uso mudam de cor perto do
limite, e a tela **Plano da semana** sai do menu. Pedidos do Paulo: uma conta saiu por engano e o computador apagou a
cópia do login dela dois minutos depois; e "falta algo mais inteligente sobre o uso das contas, aviso de que já está
chegando no limite, mudar cores para vermelho". Precisa da nuvem na 0.13.0 (no painel, **Computadores → Atualizar** na
linha Nuvem e painel); nos computadores nada muda, e atualizar deixa todos na mesma versão.

- **Desfazer o Remover conta.** A conta removida fica pausada por 10 minutos e mostra, na tela **Contas**, quando sai
  e o botão **Desfazer** (também no aviso que aparece logo depois de remover). Nesse tempo nada se apaga: o login, as
  janelas e o histórico ficam, e nenhum computador apaga a cópia do login. Desfeita, a conta volta como estava, com a
  pausa de antes. Passado o prazo, a remoção segue como na 0.12.0. Enquanto ela sai, a pausa não muda pelo painel
  (desfazer é o caminho).
- **Aviso de folga acabando.** Com duas ou mais contas em atividade e no máximo uma abaixo do aviso, a nuvem manda o
  alerta "Folga acabando" com a conta que libera primeiro e a hora (no máximo um a cada 6 horas). Antes, o único aviso
  era o "nenhuma conta livre", que chega quando a troca já não acha para onde ir. Os canais que já recebiam esse aviso
  passam a receber também a folga acabando; dá para tirar em **Alertas**. A **Visão geral** mostra a mesma faixa.
- **Cores por nível nas barras de uso.** A barra fica âmbar dos 15 pontos antes do aviso até ele (75% a 90% com o
  aviso em 90%) e vermelha do aviso para cima; o número ao lado muda junto. Antes, só a conta esgotada mudava de cor.
- **A tela Plano da semana saiu do menu.** O que ela tinha de útil, o ritmo da semana, virou o selo **Gastando rápido**
  em cada conta que, nesse ritmo, acaba antes de renovar (passe o mouse para ver quando). A previsão de esgotar segue
  na Visão geral e no Uso, e o endereço antigo (`/plano`) abre Contas.
- **Eventos com nome.** A conta saindo, a remoção desfeita e a conta que saiu de vez aparecem com o e-mail na lista de
  eventos (antes, a remoção aparecia como "Aviso do sistema").

## 0.12.0 · 06/11/2026

A troca não fica mais presa numa conta cheia, a conta pausada sai de uso na hora, e o painel ganha **Usar agora** e
**Remover conta**. Relato do Paulo: a conta em uso chegou ao limite e o Reveza não trocou, porque todas as outras
estavam acima do aviso; as sessões ficaram paradas por 47 minutos. Precisa da nuvem e dos computadores na 0.12.0 (no
painel, **Computadores → Atualizar** na linha Nuvem e painel e em cada computador).

- **A troca acha a conta com mais folga.** A nuvem só aceitava conta abaixo do aviso (85% na instalação do relato):
  com todas as outras entre 85% e 93% (várias só pela semana), respondia "nenhuma conta livre" e o computador ficava
  na conta em 100%. Agora, sem conta abaixo do aviso, a troca vai para a com mais folga abaixo do gatilho; com a conta
  em uso cheia, para a com mais folga abaixo de 100%. As regras de cada conta continuam valendo (pausada, agenda, teto
  da semana, conta sem o modelo, e a de reserva só depois das outras), e a troca da conta cheia não espera a espera
  entre trocas. A conta que não roda o modelo da sessão não conta como cheia: sem outra abaixo do gatilho, a sessão
  segue no modelo padrão nela, como antes.
- **O limite volta a chegar ao Reveza nas contas Team e Enterprise.** Nessas organizações o Claude Code põe um plugin
  de segurança próprio (cc-plugin-sec-default) na frente dos plugins que a pessoa instala, e ele não deixa os eventos
  clássicos chegarem a eles: o aviso "a sessão bateu o limite" do mod nunca rodava ("its classic.StopFailure hook was
  skipped"), a troca dependia só da leitura de uso, e a sessão não voltava sozinha depois da troca. O mod passa a ler
  também o fim do turno com erro, que chega para todos, e reconhece o limite pela última mensagem da sessão ou pelo
  uso em 100% que a resposta recusada trouxe. Provado com o Claude Code 2.1.312 numa sessão isolada, com o evento
  clássico bloqueado.
- **Conta pausada sai de uso na hora.** Pausar a conta em uso passa o computador para a melhor que houver, mesmo com a
  troca automática desligada (antes, ele seguia nela até a próxima troca).
- **Usar agora**, em cada conta da tela **Contas**: um clique escolhe a conta e o computador (com um computador só,
  ele já vem escolhido). A janela mostra o uso de 5 horas e da semana; conta pausada, sem login ou em uso em outro
  computador aparece travada, com o motivo. Na tela **Computadores**, o **Trocar agora** também mostra a semana e
  trava as contas pausadas (antes dava para escolher, e a nuvem recusava).
- **Remover conta**, no menu de cada conta (segure para confirmar): o computador que usa a conta passa antes para
  outra (sem outra para ele, a remoção é recusada); o login sai da nuvem e de todos os computadores (cada um apaga a
  cópia que guarda, também o que estava desligado na hora); o histórico de uso da conta sai; o uso em tokens fica nos
  relatórios, sem o nome da conta. Para usar de novo, é só conectar a conta outra vez.
- **Atualizar o assistente de código pelo painel agora atualiza.** Com o assistente instalado pelo npm e o serviço do
  Reveza rodando com outro Node (o do Homebrew, por exemplo), o `claude update` instalava a versão nova na pasta desse
  outro Node, e o assistente em uso seguia na versão antiga: o botão girava e o computador voltava a aparecer
  atrasado. Agora o agente atualiza na pasta do assistente em uso e, quando o painel pede a versão do computador mais
  adiantado (outro computador pode estar num canal à frente), instala essa versão. Se não chegar nela, o painel
  mostra onde parou. Quem clicou em Atualizar antes desta versão pode ter sobrado com uma cópia do assistente na pasta
  do outro Node: ela não é a que roda e pode ser apagada.
- **Limite semanal das contas Team**, conferido na API de uso em 06/11/2026: as contas Team 5x lidas (inclusive as do
  programa para startups) vêm com a janela de 5 horas e a semanal, com aviso a partir de 85%. O assento padrão do Team
  tem uma janela de 5 horas bem menor (numa delas, de 0% a 100% em menos de 15 minutos): vale marcar como reserva.

## 0.11.0 · 03/11/2026

A tela **Uso** revisada, com os agentes contados direito, o custo também em real, leituras do período e um cartão
para os stories. Pedido do Paulo: "Será que tá contabilizando mesmo os agents usados? será que tá correto?". Precisa
da nuvem e dos computadores na 0.11.0 (no painel, **Computadores → Atualizar** na linha Nuvem e painel e em cada
computador).

- **Agentes contados pela hora em que começaram.** O painel somava os agentes das sessões que começaram no período, e a
  sessão do editor fica aberta por semanas: no Mac do Paulo, em 30 dias, a tela mostrava 1.089 agentes, e o registro
  do próprio Mac tinha 1.615 (as sessões mais usadas estavam abertas desde julho, agosto e setembro). Agora cada linha
  de uso por hora leva os agentes que começaram nela, e o agente atualizado reenvia o que já tinha visto.
- **Sessões com uso no período**, também as que começaram antes e seguem abertas (o rodapé diz quantas são novas); o
  gráfico por dia mostra as sessões novas e os agentes de cada dia; **Sessões mais caras** passa a incluir as sessões
  longas, com o custo desde que começaram.
- **Custo também em real**, abaixo do valor em dólar, pela PTAX de venda do Banco Central (a data e a cotação ficam no
  ícone de informação). Só no painel em português.
- **Tokens:** o cache aparece separado entre gravado e relido (no Mac do Paulo, 98% dos tokens são a conversa relida
  a cada resposta).
- **Leituras do período:** tendência contra o período anterior, quanto do uso é releitura de cache, sessões abertas há
  mais de uma semana, execuções automáticas curtas, modelo e projeto que mais pesaram, dia mais intenso e horário de
  pico.
- **Cartão para os stories:** em **Uso → Compartilhar**, escolha o número (tokens, custo em dólar ou real, respostas,
  agentes, sessões) e baixe um JPG de 1080 x 1920 com troféu e a marca reveza.ia.br; no celular, o botão
  **Compartilhar** abre a folha de compartilhar. Vai só o número agregado: nada de conta, e-mail ou projeto.
- **A linha de status não se repete mais.** O mod refazia a linha a cada leitura de 30 s, mesmo sem mudança; no
  terminal ela se redesenha no lugar, mas no Chat do Orca (o assistente pelo SDK) cada vez virava um bloco novo
  ("conta contato · 5h 25%" sem parar, relato do Paulo). Agora a linha só é refeita quando o texto muda.
- O alerta do Dependabot do minimatch (negação de serviço por padrões, abaixo da 11.0.1) fecha: ele só vinha pelas
  ferramentas de lint do painel, que ainda pedem a 10, e o painel passa a forçar a 11 (o lint inteiro passa nela); um
  teste recusa a versão vulnerável de volta no package-lock.json.
- O custo equivalente foi conferido contra a tabela de preços da API (Opus 5.5 a US$ 4 e 20 por milhão, cache lido a
  US$ 0,20, gravado a 1,25 e 2 vezes a entrada): os números batem. O Haiku 5.5 passa a usar a faixa mais cara acima de
  100 mil tokens no pedido.

## 0.10.7 · 30/10/2026

A espera por memória na troca só vale para quem usa a extensão do assistente no editor. Pergunta do Paulo: como fica
para quem pega o Reveza do GitHub e usa só o terminal? Precisa dos computadores na 0.10.7 (no painel, **Computadores →
Atualizar**); a nuvem e o painel não mudam.

- **O que acontecia na 0.10.6:** a conta da leva pegava todo processo do assistente, inclusive as sessões de terminal e
  o `claude -p`, que não abrem processo nenhum na troca. Com a memória baixa, a troca de quem usa só o terminal
  esperava sem motivo, até 15 minutos ou até a conta chegar a 98%.
- **Agora:** só contam as sessões abertas pela extensão do editor (VS Code e os derivados dele), reconhecidas pela forma
  como ela inicia o assistente (`--input-format stream-json`), no macOS, no Linux e no Windows. Sem sessão de editor, a
  troca nunca espera, como antes da 0.10.6. Com editor, nada muda.
- No Windows a contagem vai pelo PowerShell; se ela falhar, a troca não espera.

## 0.10.6 · 30/10/2026

A troca automática espera sobrar memória no computador. Relato do Paulo: o Mac dele travou logo depois de trocas de
conta. Precisa dos computadores na 0.10.6 (no painel, **Computadores → Atualizar**); a nuvem e o painel não mudam.

- **O que acontecia:** nos editores (VS Code e os derivados dele), a extensão do assistente vigia o `~/.claude.json`.
  Quando o Reveza troca a conta, ela vê outra conta ali e atualiza todos os painéis, e cada painel abre um processo do
  assistente só para reler a configuração. Medido num Mac de 16 GB com 16 painéis: 16 processos em 1 segundo, 3,8 GB a
  mais e pressão de memória crítica. Com a máquina já apertada, essa leva travou a tela; em quatro travamentos, a troca
  veio de 3 a 8 minutos antes.
- **Agora:** a troca automática (no gatilho ou no rodízio) espera sobrar memória para a leva. O agente conta os
  processos do assistente abertos (cada um pode abrir outro, de até 250 MB; a conta vai até 20% da memória) e só troca
  se, depois deles, ficarem 10% da memória livres. Na prática, a troca espera quando há menos de 30% livres.
- **A espera tem fim:** com a conta em uso em 98%, ou depois de 15 minutos, troca assim mesmo. Não esperam a troca do
  limite da sessão, a do painel, a da API, nem a que vem com uma sessão parada à espera de conta.
- Com a nuvem, a conta em uso continua com o computador enquanto a troca espera: outro computador não a pega, e o login
  dela segue indo ao cofre.
- Quando segura, sai um aviso nos eventos do painel, e o log do agente diz quando a espera acabou. Enquanto ela dura, o
  agente não começa atualização nenhuma.
- Vale no macOS, no Linux e no Windows.

## 0.10.5 · 29/10/2026

A sessão que ficou na conta anterior depois da troca volta sozinha. Relato do Paulo: "quando bateu o limite, ele não
trocou e mostrou a msg: You've hit your 5-hour limit · resets 3:50pm (America/Fortaleza) e parou". Precisa dos
computadores na 0.10.5 (no painel, **Computadores → Atualizar**) e de sessões abertas depois da atualização (o mod
novo); a nuvem não muda.

- **O que aconteceu:** o Reveza trocou de conta às 11:43, com a anterior em 95%. Quatro minutos depois a tela do Mac
  travou e a sessão gráfica fechou; os processos das sessões do editor que sobraram seguiram trabalhando na conta
  anterior por 7 a 11 minutos, até ela chegar a 100%. A 0.10.3 só reconhecia a conta anterior nos 2 primeiros minutos
  depois da troca: depois disso, o limite dessas sessões era tratado como de um login de fora (o do app de desktop), e
  elas paravam sem voltar.
- **Agora:** a sessão numa conta deste computador que não é a em uso, a qualquer tempo depois da troca, é tratada como
  atrasada. No limite, a conta dela fica marcada como cheia (e não a em uso), a sessão entra na fila e o mod a manda
  continuar depois de 35 segundos, o tempo de o assistente reler o login (no Mac ele relê a cada 30 s, medido). A sessão
  de terminal volta na hora, num processo novo.
- **Se mesmo assim ela não pegar a troca** (voltou e bateu de novo na mesma conta duas vezes), o mod diz em que conta a
  sessão ficou e pede para fechar e abrir a sessão, e sai um aviso nos eventos do painel, em vez de insistir.
- O app de desktop, que tem login próprio, segue como na 0.10.3: o limite dele avisa na hora que a sessão está noutra
  conta, sem esperar.
- No limite, o mod lê a conta da sessão na hora (antes usava a lida até 30 minutos antes), e o log do agente diz em que
  conta está cada sessão fora da em uso.

## 0.10.4 · 23/10/2026

A troca que não vale nas sessões do Windows passa a ser avisada. Relato de um usuário: "mesmo eu trocando de conta no
reveza ele usa o limite da conta que está conectada no computador". Precisa dos computadores na 0.10.4 (no painel,
**Computadores → Atualizar**); a nuvem não muda.

- **Windows com o login no Gerenciador de Credenciais:** o assistente de código passou a poder guardar o login no
  Gerenciador de Credenciais do Windows (um recurso novo dele, que liga aos poucos). Ligado, o arquivo de credenciais que
  o Reveza troca vira só a reserva, e a troca não chega às sessões. Agora o agente confere isso de 10 em 10 minutos e
  avisa nos eventos do painel quando liga, e o `reveza doctor` (e a Saúde) mostra "Onde o assistente guarda o login". O
  suporte a esse lugar vem numa próxima versão.
- **Onde a troca vale**, no README: no terminal e nas extensões de editor (VS Code, JetBrains). O app de desktop, o site
  e o app do celular têm login próprio, que o Reveza não troca; desde a 0.10.3, o uso deles não entra na conta em uso.

## 0.10.3 · 23/10/2026

Duas correções de um relato de usuário (Windows, duas contas Pro, o app de desktop aberto junto com o terminal).
Precisa dos computadores na 0.10.3 (no painel, **Computadores → Atualizar**) e de sessões abertas depois da atualização
(o mod novo); a nuvem não muda.

- **O uso de outra conta não vai mais para a conta em uso.** O app de desktop tem login próprio e ficava sempre na conta
  A; as sessões dele carregavam o mod, e o uso da conta A era gravado na conta B, a em uso (o painel mostrava 48% numa
  conta que estava em 1%, e a troca automática decidia com esse número). Agora o mod lê a conta da sessão com a
  credencial dela (o segredo fica no assistente; vai ao agente só o identificador da conta) e o agente só usa o número
  da sessão que está na conta em uso. Sessão noutra conta mostra isso na linha de status, e o limite dela não troca a
  conta em uso nem enche a conta errada. Sessão sem como dizer a conta segue como antes.
- **Desligamento brusco não apaga mais a lista de contas.** Uma queda de energia deixou o `estado.json` com bytes nulos,
  e o agente subiu só com a conta em uso, sem avisar. Agora a gravação vai ao disco antes de trocar o arquivo; se ele
  ainda assim voltar ilegível, fica guardado (`estado.json.estragado-<data>`), volta a cópia boa (`estado.json.bom`) e
  sai um aviso nos eventos do painel. Uma conta que sumiu da lista volta pela pasta dela mesmo com o login vencido, e a
  pasta de uma conta sem login não é mais apagada.

## 0.10.2 · 22/10/2026

O painel que não acompanha a nuvem passa a dizer isso em toda tela, e o que fazer. Relato de um usuário: ele atualizou a
nuvem pelo botão e o painel ficou na 0.7, procurando um botão que levasse o painel junto. A nuvem (o banco) se atualiza
sem token nenhum; as funções e o painel precisam dos tokens do Supabase e da Vercel, e só vão sozinhos com a
**atualização completa** ligada. O aviso da 0.10.0 dizia que o painel ia junto com a nuvem: só vai com ela.

- **No menu, em toda tela:** com o painel atrás da instalação, o rodapé do menu mostra "Painel vX · a instalação já está
  na vY" e leva ao cartão de Atualizações. Antes, o painel só comparava com a versão dos computadores; agora compara
  também com a da nuvem.
- **No cartão de Atualizações:** o passo manual diz o que ficou para trás e mostra os dois caminhos, com o botão de
  copiar: ligar a atualização completa uma vez, em qualquer computador da instalação (`reveza atualizacao-completa
  ligar`; o que falta vai ao ar em alguns minutos, e as próximas versões também), ou, só desta vez, o instalador no
  computador que criou a instalação. A dica do **Atualizar a nuvem** diz que funções e painel só vão junto com a
  atualização completa. A tela Saúde mostra o mesmo.
- **No terminal:** `reveza atualizacao-completa ligar` avisa que o que já está faltando vai ao ar em alguns minutos, e o
  `--atualizar` num computador ligado diz o comando da atualização completa.
- **Para quem mantém o projeto:** `node scripts/versao.mjs para-atualizar` monta o "Para atualizar" do aviso de cada
  versão pelas partes que mudaram (nuvem, funções, painel, computadores), e o `lancar` imprime no fim.

Estas telas novas só aparecem depois que o painel novo for ao ar: quem está com o painel parado precisa de um dos dois
caminhos acima uma vez.

## 0.10.1 · 22/10/2026

Conta marcada como "precisa entrar de novo" sem precisar. Relato do Paulo: um computador mostrava "precisam entrar de
novo" numa conta que seguia funcionando, inclusive nos outros computadores, que usam o mesmo login. A causa: uma única
renovação que tropeçou (a conta estava parada, o login venceu, e a renovação não deu certo naquela vez) já marcava a
conta. Precisa dos computadores na 0.10.1 (no painel, **Computadores → Atualizar**); a nuvem não muda.

- **Tropeço não é login vencido:** quando a renovação falha sem o assistente dizer que o login acabou (rede, limite de
  pedidos, demora), o computador tenta de novo em 30 minutos e só pede para entrar de novo se passar 3 horas assim.
- **Login que acabou de verdade** (o assistente pede `/login`, diz que não há login, ou o acesso foi revogado) continua
  sendo marcado na hora, como antes.
- **A renovação não perde a vez no meio:** o computador segurava a conta por 90 segundos para renovar, e a renovação pode
  levar até 4 minutos. Foi o que aconteceu no dia 21: a renovação terminou depois da hora, e o cofre recusou o login
  novo. Agora a conta fica com o computador por 5 minutos (e é solta assim que termina), e outro computador não renova o
  mesmo login ao mesmo tempo.
- Uma leitura que dá certo zera a contagem, e a marca de quem já estava assim some na próxima leitura boa.

## 0.10.0 · 22/10/2026

Renomear os computadores no painel. Pedido de um usuário: o nome que o sistema manda vira coisa como "BOOK 124183127"
ou o IP, e fica difícil saber qual é aquela máquina. Precisa da nuvem atualizada (migração 0029: a nuvem se atualiza
sozinha, ou pelo **Atualizar a nuvem**) e do painel novo; os computadores não precisam mudar.

- **Renomear:** em **Computadores**, o lápis ao lado do nome abre o campo (até 60 caracteres). Vale também para o
  computador novo que ainda espera o primeiro contato: ele já entra com o nome que você deu.
- **O nome fica:** antes, o agente regravava o nome do sistema a cada conexão. Agora o nome dado no painel fica até você
  mudar. Deixar o campo vazio volta ao nome do sistema na próxima conexão.
- Dois computadores ativos não ficam com o mesmo nome. Só quem administra renomeia, e fica na auditoria.

## 0.9.0 · 22/10/2026

Duas correções de um relato do Paulo: a troca para uma conta que não roda o Fable parou as sessões, e a tela Plano da
semana ficou quase vazia. Precisa da nuvem atualizada (migração 0028: a nuvem se atualiza sozinha, ou pelo
**Atualizar a nuvem**), dos computadores na 0.9.0 e do mod novo (vem junto com a atualização de cada computador; vale
nas sessões abertas depois).

- **Conta que não roda o modelo da sessão:** o Reveza trocou um computador com sessões no Fable 5.1 para uma conta de
  plano Team, em que o Fable só roda com créditos de uso, e as sessões pararam com "Fable 5.1 requires usage credits".
  Agora o mod reconhece esse aviso (e o "Fable limit reached"), o Reveza tira essa conta das escolhas daquele computador
  por 6 horas, troca na hora para outra e a sessão continua sozinha, ainda no Fable. Sem outra conta livre em 2
  minutos, ou se a conta nova também não rodar, a sessão segue no modelo padrão, sem ficar presa.
- **O painel mostra a marca:** em **Contas**, "sem o Fable 5.1 em <computador> até <hora>".
- **A semana do Fable:** a API de uso passou a mandar as cotas numa lista nova, com a semana de cada modelo à parte. O
  Reveza lê a lista e mostra em **Contas** a semana do Fable. Ela não entra no percentual que decide a troca: quem usa
  outro modelo não troca de conta porque a semana do Fable encheu.
- **Plano da semana:** várias contas deixaram de informar a cota semanal geral (6 de 8 contas Max numa leitura de
  22/10). Sem ela, o cartão mostra a semana do Fable, com o aviso de que ela só conta para o Fable; sem semana nenhuma,
  diz que a conta não informa cota semanal agora, em vez de "ainda não tem leitura".

## 0.8.0 · 15/10/2026

A versão do assistente de código (o Claude Code) em cada computador, no painel, e a escolha de como ele se atualiza.
Veio de um caso real: dois computadores da mesma instalação em versões diferentes do assistente. Precisa da nuvem
atualizada (migração 0027: a nuvem se atualiza sozinha, ou pelo **Atualizar a nuvem**) e dos computadores na 0.8.0
(pelo painel, ou com `npx github:dantaspaulo/reveza --atualizar` em cada um).

- **Cartão Assistente de código** em **Computadores**: a versão de cada computador lado a lado, qual é a mais nova
  entre eles e quem está atrás, o **Atualizar** de cada um e o **Atualizar os atrasados**. Sessões abertas seguem na
  versão em que começaram; a nova vale nas próximas. Computador com o agente de antes da 0.8.0 mostra a versão, mas só
  atualiza pelo painel depois de atualizar o agente.
- **Como o assistente se atualiza**, para a instalação toda:
  - **Do jeito do assistente** (o padrão): o Reveza não mexe, como antes.
  - **Sempre a mais nova**: cada computador roda a atualização do assistente a cada 6 horas, num momento calmo, mesmo
    sem sessão aberta. Mantém todos na mesma versão.
  - **Só pelo painel**: o Reveza desliga a atualização automática do assistente (`DISABLE_AUTOUPDATER` no
    `~/.claude/settings.json`) e a versão só muda pelo **Atualizar**. Serve para segurar todos numa versão que funciona.
- **O que é seu fica:** um `DISABLE_AUTOUPDATER` (ou `DISABLE_UPDATES`) que você escreveu à mão não é tocado, e o painel
  avisa que a atualização automática foi desligada à mão naquele computador. A desinstalação devolve o que o Reveza
  desligou (`reveza assistente liberar`).
- **Se a atualização falhar** (sem rede, ou instalação pelo apt, dnf ou apk, que precisa de root), o painel mostra o
  erro na linha do computador.

## 0.7.1 · 15/10/2026

Correção do alerta de segurança do GitHub sobre o pacote `braces` ([GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)):
padrões muito aninhados estouram a pilha e derrubam o processo Node. Não há versão corrigida do `braces`, então ele
saiu do painel. Nada muda no que se vê: o painel construído sai idêntico, arquivo por arquivo. Chega na próxima vez que
o painel for publicado (com a atualização completa ligada, sozinho; ou com `npx github:dantaspaulo/reveza --atualizar`
no computador que criou a instalação).

- **Painel sem a linha de comando do shadcn/ui:** ela só entrava na instalação por um arquivo de CSS (variantes e
  utilitários), e trazia mais 250 pacotes, entre eles o `braces`. O CSS foi copiado sem mudança para
  `painel/src/shadcn-tailwind.css`, com a licença MIT. A instalação do painel fica mais leve.
- **O código vulnerável nunca rodava no Reveza:** o `braces` só era usado por essa linha de comando, que nem o
  instalador nem o painel executam. O alerta era de pacote instalado, não de falha alcançável.
- **Teste novo** (`painel/src/dependencias.test.ts`): recusa a linha de comando do shadcn de volta nas dependências e
  qualquer `braces` até a 3.0.3 no `package-lock.json` do painel.

## 0.7.0 · 15/10/2026

O Reveza AI em inglês, contribuição de [@andrefrd](https://github.com/andrefrd) ([#3](https://github.com/dantaspaulo/reveza/pull/3)).
O instalador pergunta o idioma logo no começo e a escolha vale para o agente, os comandos do Claude Code e os alertas
da nuvem; o painel segue o idioma do aparelho. Quem já usa continua em português. Atualize os computadores pelo painel
(ou com `npx github:dantaspaulo/reveza --atualizar` em cada um); a nuvem se atualiza sozinha (ou pelo **Atualizar a
nuvem**).

- **Idioma no primeiro passo do instalador:** português ou inglês, com a sugestão pelo idioma do terminal.
  `--idioma pt|en` pula a pergunta; com `--sim` (ou sem terminal) fica em português, salvo `--idioma en`. A escolha fica
  gravada na instalação. Quem já usa o Reveza e atualiza pelo terminal ouve a pergunta uma vez; pela atualização do
  painel, segue em português sem pergunta.
- **Agente e Claude Code:** a linha de comando, o `doctor`, a linha de status, os avisos, o `/reveza` e a retomada da
  sessão falam o idioma da instalação.
- **Alertas pelos canais** (celular, e-mail, Telegram, webhook) no idioma da instalação: vale o do último computador
  que atualizou a nuvem.
- **Painel:** sem escolha feita, segue o primeiro idioma do aparelho. O aviso do celular que chega sem texto segue a
  mesma regra.
- **Documentação em inglês:** `README.en.md` e `docs/ARQUITETURA.en.md`, com o seletor de idioma no topo.
- **Só as 2 cópias mais novas:** antes de atualizar, o instalador guarda uma cópia do estado em `~/.reveza/copias`.
  Ficavam 5, de dezenas de MB cada; agora ficam as 2 mais novas.
- **Ainda em português:** algumas mensagens de erro do agente, como as de quando o download de uma atualização falha
  ou o chaveiro não responde. Ficam para a próxima passada de tradução.

## 0.6.3 · 15/10/2026

Painel sem o aviso **Neste navegador**. Era o único aviso que dependia da aba aberta, e passava a impressão de que a
vigilância dos computadores dependia do navegador. Não depende: o serviço de cada computador troca de conta sozinho e
conversa com a nuvem, e a nuvem manda todos os alertas com o painel fechado. Só o painel muda; os computadores não
mudam nesta versão. Para receber: em **Computadores → Atualizações**, **Atualizar a nuvem** e depois publicar o painel,
sozinho com a atualização completa ligada ou com `npx github:dantaspaulo/reveza --atualizar` no computador que criou a
instalação (o painel mostra o passo).

- **Saiu o cartão Neste navegador** (em Alertas e em Minha conta) e o vigia que, com a aba aberta, transformava cada
  troca em notificação e sinal sonoro. O painel aberto não dispara mais nenhum aviso por conta própria.
- **Para ser avisado de cada troca:** em **Alertas**, num canal da nuvem (no celular, por e-mail, Telegram ou webhook),
  marque **Cada troca de conta**. Chega com o painel fechado.
- A tela de Alertas passa a dizer que os avisos chegam mesmo com o painel fechado. O botão de testar notificação em
  **Minha conta → Este aparelho** continua.

## 0.6.2 · 15/10/2026

Painel com a economia de memória do navegador (relato de usuário: com o Chrome no máximo de economia de memória, o
painel "fica desconectando"). Só o painel muda; os computadores não mudam nesta versão. Para receber: em
**Computadores → Atualizações**, **Atualizar a nuvem** e depois publicar o painel, sozinho com a atualização completa
ligada ou com `npx github:dantaspaulo/reveza --atualizar` no computador que criou a instalação (o painel mostra o passo).

- **Fechar o painel não para o Reveza.** O serviço de cada computador troca de conta sozinho, e a nuvem vigia os
  computadores e manda os alertas (no celular, por e-mail, Telegram ou webhook) com o painel fechado. Só o aviso
  **Neste navegador** depende da aba aberta, e o cartão dele passa a dizer isso.
- **O que estava errado:** o Chrome e o Edge, para poupar memória, pausam a aba parada ou a descartam e recarregam
  quando se volta a ela. Na aba pausada, a conexão em tempo real morria sem aviso e o cabeçalho seguia dizendo "ao
  vivo". Ao voltar, o relógio da tela andava antes de chegar a leitura nova, e computadores ligados apareciam por um
  instante como **parados**.
- **Agora:** quando a aba volta (retomada, restaurada do cache, visível de novo ou com a rede de volta), o painel relê
  tudo na hora e refaz a conexão em tempo real. O cabeçalho só diz "ao vivo" com leitura recente; com leitura velha ou
  falha na última, mostra **reconectando…** em âmbar, com a hora da última leitura.
- **Computador ligado não pisca como parado:** o estado de cada computador (e as faixas de alerta do topo) passa a
  contar o tempo a partir da última leitura, com 20 s de folga, e não do relógio da tela. A cegueira do painel não vira
  computador parado; quem já estava parado ou atrasado na leitura continua assim.
- **Aba recarregada pelo navegador:** quando o navegador descartou a aba para poupar memória, o painel avisa uma vez e
  explica como deixar o painel sempre ativo nas opções de desempenho do navegador. O **Entendi** guarda a escolha.
- **README:** "Painel fechado", no dia a dia, em português e em inglês.

## 0.6.1 · 14/10/2026

Duas correções de uma contribuição: Kaio Henrique (pilotaimoveis) achou as falhas num computador com WSL e mandou os
PRs #1 e #2. Atualize os computadores pelo painel; a nuvem não muda nesta versão.

- **Login no WSL:** o login pela tela do Reveza abre a janela anônima do navegador do Windows, e o WSL deixa de contar
  como Linux sem tela. Os discos do Windows saem da tabela de montagens do próprio WSL (WSL 1 e 2, qualquer letra) e do
  `root` do `[automount]` no `/etc/wsl.conf`, em vez de um `/mnt/c` fixo: quem mudou a pasta dos discos ou instalou o
  navegador em outro disco também é atendido. Sem navegador achado, vale o `explorer.exe` do Windows. A mensagem só diz
  que abriu quando o navegador abriu de fato: um Linux sem `xdg-open`, ou um WSL com a ponte para o Windows desligada,
  passa a ouvir que não deu para abrir, em vez de um "abri" que não aconteceu.
- **Computador sem `instalacao.json` volta a se atualizar:** o instalador só gravava esse arquivo no último passo, e
  uma instalação que parava depois de subir o agente deixava o computador funcionando e o **Atualizar** do painel
  recusando para sempre ("não há instalação para atualizar"). Agora o instalador grava o arquivo logo depois de subir
  o serviço, e de novo no fim. E, quando o arquivo falta, o instalador reconhece a instalação pelo que ela deixou no
  disco (o `ponte.json` que o agente grava ao subir e o comando `reveza`, que aponta para o programa) e pergunta ao
  programa novo o resto: se há serviço e se o gerenciador de serviços responde, o modo sombra e o endereço da nuvem
  (só o endereço e a chave pública, nada de segredo). Atualiza só o programa daquele computador, sem mexer na nuvem nem
  no painel. Como quem reconhece é o instalador, e todo agente chama o instalador novo no Atualizar, o computador que
  já está com a recusa também se atualiza por esta versão, venha de qual versão vier.
- **WSL sem systemd:** a unidade do serviço existe no disco, mas nunca roda. O instalador passa a perguntar se o
  gerenciador responde e, se não responde, segue sem serviço, em vez de instalar um serviço que derrubaria a
  atualização depois de 30 s.
- **O que muda junto:** uma instalação nova que parar depois de subir o serviço e for rodada de novo continua como
  atualização da mesma nuvem, em vez de criar outra. Os passos de contas e alertas, que só rodam na instalação nova,
  não se repetem nesse caso. Sem `ponte.json` nem programa no disco, a recusa de antes continua: não há o que atualizar.
- **Para quem contribui:** `reveza servico status --json` passa a dizer se o gerenciador de serviços respondeu e o modo
  sombra, e `reveza nuvem identidade` mostra o endereço da nuvem e a chave pública do computador.

## 0.6.0 · 13/10/2026

Modelo de cada conta e saída enxuta. Um usuário pediu para escolher no painel o modelo que cada conta usa e para ligar
ou desligar, por computador, a saída mais curta dos comandos de leitura. Atualize os computadores pelo painel; a nuvem
se atualiza sozinha (ou pelo **Atualizar a nuvem**). Os campos novos só valem nos computadores com o agente 0.6.0.

- **Modelo de cada conta:** em **Contas**, ao editar uma conta, o campo **Modelo do assistente** (`opus`, `sonnet`,
  `haiku`, `opusplan` ou outro nome, como no `/model`; `[1m]` no fim pede a janela de 1M). Quando um computador passa
  para a conta, o agente grava o modelo na chave `model` do `~/.claude/settings.json`; as sessões abertas depois
  começam nele. Mudar o modelo de uma conta no painel vale na hora para os computadores que estão nela. Quem trocar
  pelo `/model` fica com o seu até a próxima troca de conta. **Não mexer** (o padrão): o agente devolve o valor de
  antes, se foi ele que mudou, e senão não toca na chave. A gravação é atômica e só mexe nessa chave.
- **Saída enxuta:** em **Computadores**, a chave **Saída enxuta** de cada computador, desligada de fábrica. Ligada, o
  mod encurta o stdout de `git status`, `git diff` e `git show`, `ls`, `find`, `grep`, `rg` e `tree`: tira as dicas do
  `git status`, a linha `index` do diff, o `total` e o `.` e `..` do `ls -l`, junta embaixo do nome as linhas do mesmo
  arquivo no `grep` e no `find`, e corta listagem acima de 300 linhas (e arquivo de diff acima de 200) com aviso de
  quantas saíram. Comando com pipe, `;`, outro `&&` ou redirecionamento passa inteiro, por isso `| cat` no fim mostra
  tudo; formato de máquina e stderr ficam como vieram; erro no enxugar devolve a saída original. Medido em 13/10/2026,
  em 13 comandos de leitura em três repositórios de verdade: 34% menos texto no total (119.800 para 79.333
  caracteres), com `git status` de 51% a 59%, `find` com subpastas 48%, `grep -rn` de 17% a 20%, `ls -la` de 6% a 14%
  e `git diff` de 1% a 3%.
- **Nuvem:** migração 0025 (`contas.modelo`, com o formato conferido no banco; `computadores.enxugar`; a função
  `painel_computador_enxugar`; o `agente_ola` passa a levar o modelo da conta e a chave do computador). O painel só
  manda o modelo quando ele mudou, então editar conta numa nuvem ainda sem a 0025 continua funcionando.
- **Versão do mod:** o `plugin.json` do mod passa a andar com a versão do Reveza.

## 0.5.0 · 13/10/2026

Conta preferida de cada computador. Um usuário com uma conta de plano maior (20x) pediu para deixá-la como padrão no
computador principal: até aqui, a ordem das contas valia igual para todos os computadores, e a conta maior caía em
qualquer um. Atualize os computadores pelo painel; a nuvem se atualiza sozinha (ou pelo **Atualizar a nuvem**).

- **Onde escolher:** em **Computadores**, no cartão de cada computador, o campo **Conta preferida**. Uma conta é
  preferida de um computador só. Se ela estiver livre na hora, o computador já passa para ela.
- **Como a troca automática usa:** para o computador dono, a preferida vem antes de todas as outras (com as mesmas
  regras: livre, com login, dentro da agenda e abaixo do aviso). Quando ela fica livre de novo, ele volta para ela,
  depois da espera entre trocas. Troca pedida à mão pelo painel ou pela API não é desfeita: fica até a próxima troca
  da regra. No rodízio, o computador que está na preferida fica nela. No limite, troca como qualquer outra conta.
- **Os outros computadores:** enquanto o dono está ligado, a preferida dele vem depois das demais (só entra se não
  houver outra). Se outro computador estiver com ela e o dono ligado sem ela, o outro devolve e pega a melhor que
  sobrar, nunca uma reserva nem a preferida de um terceiro. Sem outra para pegar, fica como está. Com o dono fora do
  ar, ela volta à fila normal.
- **Histórico e Como funciona:** os motivos novos ("conta preferida deste computador" e "devolvendo a conta preferida
  de outro computador") aparecem traduzidos, e o simulador do Como funciona mostra a preferida na ordem.
- **Computador revogado** solta a preferida dele.

## 0.4.6 · 13/10/2026

Correção preventiva na atualização da nuvem. Três regras antigas do banco guardavam listas desatualizadas das opções de
configuração e dos tipos de alerta. Se uma delas precisasse rodar de novo numa nuvem em uso, a atualização da nuvem
pararia no meio e voltaria atrás sem atualizar. Até aqui isso não aconteceu: essas regras não tinham mudado. Atualize
os computadores pelo painel; a nuvem se atualiza sozinha (ou pelo **Atualizar a nuvem**) e, desta vez, roda de novo as
regras corrigidas.

- **Listas completas:** as três regras passam a ter as mesmas listas da regra mais nova, então rodar qualquer uma de novo
  aceita as configurações e os alertas que já existem.
- **Teste novo:** monta um banco com uma linha para cada valor que cada lista aceita, roda de novo, duas vezes e em
  ordem, todas as regras que a atualização pode rodar, e confere que nenhuma falha e que nenhum dado muda. Lista nova
  que o teste não sabe povoar faz o teste falhar, para não passar sem ser coberta.

## 0.4.5 · 13/10/2026

Troca de conta que não firmou vira alerta. Um usuário perguntou se o Reveza avisa quando a troca falha ou se segue sem
registro: até aqui, a falha ficava só nos eventos do painel. Agora ela sai pelos canais de alerta, como a falta de conta
livre. Atualize os computadores pelo painel: a nuvem se atualiza sozinha (ou pelo **Atualizar a nuvem**).

- **Alerta "Troca de conta que não firmou":** Telegram, e-mail, webhook e notificação no celular. O texto é escrito pela
  nuvem, com o nome do computador e os e-mails que ela conhece ("No computador X, a troca para Y não firmou: a conta em
  uso continua Z"); o que o computador escreve nunca vai para fora. No máximo um aviso por computador por hora.
- **Quando o computador avisa:** a troca não firmou depois de 3 tentativas (uma sessão regravou a conta antiga), ou a
  conta que a nuvem escolheu não entra há 5 minutos e 3 buscas (cofre vazio, posse recusada, credencial que não se
  grava). A mesma conta que não entra avisa uma vez; volta a avisar depois de uma troca que dá certo ou de a nuvem
  escolher outra conta.
- **Canais que já existem:** quem recebe "Sem conta livre" passa a receber também a troca que não firmou (só na
  atualização; tirar pelo painel vale para sempre). Canal novo já vem com ela marcada.
- **Webhooks:** a lista de eventos mostra só o que a nuvem manda de fato. "Aviso" e "Conexão" saíram (eram eventos do
  computador e nunca saíam); entraram "Troca que não firmou" e "Atualização parou". Webhook antigo que tenha os dois
  continua mostrando o nome.

## 0.4.4 · 13/10/2026

Os testes não deixam mais pastas na pasta temporária do computador. Em 13/10, com o disco do Mac mini quase cheio,
havia mais de mil pastas `reveza-*` deixadas por rodadas de teste e de ensaio. Só quem roda os testes do projeto é
afetado; o agente instalado não muda.

- **Testes do agente:** cada rodada usa uma pasta temporária só dela, apagada no fim, mesmo quando um teste esquece de
  limpar o que criou.
- **Teste de instalação de ponta a ponta:** as casas de teste (uns 40 MB cada, com o painel compilado) são apagadas no
  fim. `--manter` guarda as duas para olhar depois de uma falha.
- **Ensaio:** a pasta do ensaio era deixada para trás quando a criação do gist falhava.

## 0.4.3 · 13/10/2026

Problema no computador visto pelo painel, na hora (pedido do Paulo: acompanhar o Mac mini e o MacBook enquanto
funcionam). Em 13/10 o disco de um computador encheu por alguns minutos e o erro só ficou no log local. Atualize os
computadores pelo painel.

- **Erro do agente no painel:** o que o agente escreve como erro no log (disco cheio, arquivo que não se grava) também
  vai para os eventos, sem a pasta do usuário. O mesmo erro sobe uma vez a cada 30 minutos (números e nomes de arquivo
  temporário não contam como erro novo) e no máximo 10 por hora por computador.
- **O texto do erro aparece:** os eventos de erro mostravam só "Erro em <computador>"; agora mostram o que deu errado.
- **Disco no diagnóstico:** o `reveza doctor` e a tela Saúde conferem o espaço livre. Abaixo de 5 GB é aviso; abaixo de
  2 GB é falha, porque com o disco cheio o agente não grava o estado nem o uso das contas, e o assistente de código
  também para.
- **Gravação que falha não deixa lixo:** o arquivo temporário de uma gravação que não terminou (disco cheio no meio) é
  apagado, em vez de ficar ao lado do arquivo.

## 0.4.2 · 13/10/2026

Sessão que trava com "Prompt is too long" (pedido do Paulo, depois de duas sessões travadas no MacBook em 12 e 13/10).
Atualize os computadores pelo painel; o mod das sessões vai junto.

- **Resumo da conversa:** nas contas que não são 20x, o agente deixa o Claude Code resumir a conversa perto de 180 mil
  tokens. O automático dele, no Opus 5.5, é 1 milhão: uma sessão de dias chegou a 615 mil, travou e nem o `/compact`
  resolvia, porque para resumir ele manda a conversa inteira. Cada mensagem também manda a conversa inteira, então
  conversa menor faz a conta durar mais. Nas contas de 20x fica o automático. O valor acompanha a conta a cada troca.
- **No terminal:** `reveza resumo` mostra; `reveza resumo 300k` muda; `reveza resumo desligar` devolve o automático.
  Um `/autocompact` seu vale por cima, e um valor que você pôs à mão no settings.json o agente não mexe.
- **Sessão que travou:** o mod mostra como sair (`/rewind`, voltar algumas mensagens, `/compact`) e o tamanho da
  conversa fica nos eventos do painel, para saber por que travou.

## 0.4.1 · 13/10/2026

Sessão que trava com "prompt is too long" (relato do Paulo, 13/10/2026). Atualize os computadores pelo painel; o mod das
sessões vai junto.

- **O que acontece:** numa conta de equipe sem uso extra liberado, a conversa que passa de 200 mil tokens precisa de
  crédito para o contexto de 1 milhão. O Claude Code recusa com "Usage credits required for 1M context" e chama esse
  erro de `rate_limit`, o mesmo nome do limite de uso. O mod do Reveza entendia como limite da conta: marcava a conta
  como esgotada, trocava de conta à toa e mandava a sessão continuar, que batia no mesmo erro.
- **Agora:** o mod só avisa o agente quando é limite de uso de verdade ("You've hit your session limit", "weekly
  limit", "spend limit"). O erro do contexto de 1 milhão mostra o que fazer: `/compact`, ou outra sessão; trocar de
  conta não resolve. O 429 momentâneo ("this may be a temporary capacity issue") também não troca de conta.
- **Sessão que já travou:** rode `/compact`. Se ele também recusar, volte a uma mensagem anterior (Esc duas vezes) e
  rode `/compact` dali, ou comece outra sessão.

## 0.4.0 · 13/10/2026

Ligar um computador novo com um código que tem uma parte secreta. Sem mudança no banco: atualize os computadores pelo
botão do painel (Computadores → Atualizar) antes de ligar um computador novo.

- **Por quê:** a auditoria de segurança de 12/10/2026 (rodada 3) deixou um ponto em aberto. O código que aparece no
  computador novo saía inteiro da chave pública dele, que fica na nuvem. Quem escreve direto no banco (o dono do banco,
  ou quem tivesse a chave de serviço do Supabase) podia montar a entrega com uma chave do cofre DELE e trocar junto a
  impressão da instalação: o computador novo adotava essa chave e passava a mandar os logins cifrados com ela.
- **Agora o código tem 12 caracteres, `XXXX-XXXX-YYYY`.** Os 8 primeiros continuam saindo da chave pública: quem
  libera confere que vai entregar para o computador certo. Os 4 últimos são sorteados no computador novo, não vão à
  nuvem e entram na cifra da entrega: sem eles, ninguém monta uma entrega que o computador novo aceite, nem o banco.
- **No computador novo:** o código aparece em duas linhas de letras grandes. Não mande foto dele para ninguém: os 4
  últimos são o segredo.
- **No computador que libera:** a janela pede os 12 caracteres (`reveza ligar XXXX-XXXX-YYYY` sem tela). Ele precisa
  estar na 0.4.0; o painel só oferece esses e avisa quais atualizar. Um computador novo com o Reveza antigo (código de
  8) recebe a mensagem para instalar de novo.
- Dois testes que só quebravam no Windows ou com a variável do Supabase no ambiente (o do patch do ensaio e o da CSP
  do painel) passam em qualquer lugar.

## 0.3.4 · 12/10/2026

Conectar conta sem cair na conta errada e sem código para colar. A 0.3.3 explicava o atalho da janela anônima; esta
versão faz o computador abrir a janela anônima ele mesmo. Atualize os computadores pelo botão do painel; o painel novo
entra pela atualização da nuvem.

- **O que estava errado:** o Claude Code abre dois caminhos de login ao mesmo tempo. O navegador do computador recebe
  um endereço que termina sozinho; a tela mostra outro, que dá um código para colar. O navegador abria no perfil que
  estivesse aberto (com vários perfis do Chrome, na conta errada), e o painel mostrava o endereço do código.
- **Agora:** o computador abre o login numa **janela anônima** (Chrome, Edge, Brave, Chromium ou Firefox, o primeiro
  que tiver). Nela não há conta aberta: é o "sair e limpar antes" sem mexer no navegador de todo dia. Entrou na conta,
  o login termina sozinho, sem código.
- **No painel:** aparece onde o login abriu ("numa janela anônima do Google Chrome no computador X"). O endereço com
  código continua lá para quem está em outro aparelho.
- **No terminal:** `reveza contas conectar <e-mail>` diz o mesmo e aceita o código ali, para outro aparelho.
- **No Windows** o login segue abrindo no navegador padrão, e a conta pedida continua conferida no fim. Em Linux sem
  tela, o painel avisa que não deu para abrir e o login segue pelo código.

## 0.3.3 · 12/10/2026

Conectar conta quando o navegador não abre (relato de usuário: "diz que abriu e não abriu"). Atualize os computadores
pelo botão do painel; o painel novo entra pela atualização da nuvem.

- **O link do login volta a aparecer no painel.** O Claude Code passou a abrir o login em `claude.com` (antes,
  `claude.ai`), e o painel jogava esse endereço fora: aparecia "o computador abriu o login no navegador dele" sem nenhum
  botão. Agora aparecem **Abrir o login**, **Copiar o endereço** e o campo para colar o código que a página mostra.
- **Janela anônima:** o painel e o terminal explicam que, com outra conta já aberta no navegador (ou vários perfis do
  Chrome), o login entra na conta errada ou nem aparece; numa janela anônima não há conta aberta.
- **Pelo terminal:** `reveza contas conectar <e-mail>` mostra o endereço logo de cara e aceita o código da página ali
  mesmo (antes, só esperava o navegador).
- O painel não diz mais que o navegador abriu antes de saber.

## 0.3.2 · 12/10/2026

Correções da auditoria de segurança da 0.2.0 à 0.3.1 (skill da Cloudflare, rodada 3). Traz uma mudança pequena no banco:
a nuvem se atualiza sozinha (ou pelo Atualizar a nuvem do painel); os computadores, depois dela.

- **Atualização do banco:** quando uma migração antiga muda, as seguintes rodam de novo junto. Na subida da 0.3.0 para
  a 0.3.1 só a 0020 rodou, e uma função voltou ao corpo antigo (a vez de atualizar perdia o portão da publicação, que só
  vale com a atualização completa ligada). Esta versão devolve o corpo certo.
- **Instalador mais velho que a nuvem** não mexe mais nela nem no painel (antes, voltava migrações para trás).
- **Chave do cofre:** a impressão da chave é conferida a cada busca; um computador com chave diferente da instalação
  para de mandar login para o cofre e avisa. `reveza cofre iniciar` que perde a corrida para outro computador apaga a
  chave recém-criada.
- **Publicação automática:** sem ninguém olhando, o painel não troca o domínio próprio pelo endereço da Vercel quando o
  DNS não responde na hora; guardar os tokens de novo ou desligar não tira a vez de quem está publicando.
- **Revogar computador** com a atualização completa ligada avisa para trocar os tokens do Supabase e da Vercel.
- **Downloads da atualização** (nuvem e agente): só do repositório oficial, com o limite de tamanho valendo enquanto o
  pacote chega, e pacote com cabeçalho estragado recusado (um tamanho negativo travava o agente).
- **Windows e pastas com espaço ou acento:** seis scripts saíam calados sem fazer nada (inclusive o que gera os
  cabeçalhos de segurança do painel e as travas contra publicar segredo ou código do React Bits). Agora rodam.
- Para quem desenvolve: o ensaio do CI lê a mudança do evento (antes ela aparecia no log público).

## 0.3.1 · 12/10/2026

Correções da revisão de código da 0.2.1 e da 0.3.0. Traz uma mudança pequena no banco (a nuvem se atualiza sozinha, ou
pelo Atualizar a nuvem do painel); os computadores, pelo botão ou sozinhos, depois dela.

- **Trava de compatibilidade mais justa:** o computador compara também o conteúdo das migrações (o resumo), não só o
  nome. Uma versão que só muda as permissões (0099) ou uma função já não passa antes de a nuvem chegar nela.
- **Mudar "Atualizar sozinho" no meio de uma atualização** não tira mais a vez do computador que está atualizando
  (antes podiam ficar dois ao mesmo tempo, e a volta para a versão anterior não parava os outros).
- **Atualização sozinha parada** (um computador voltou para a anterior): o painel mostra "parada" e um botão Retomar,
  em vez de "esperando a vez" para sempre.
- **Verificar atualização** sem acesso ao GitHub diz que não deu para conferir, em vez de "Todos na versão mais nova".
- **Atualizar a nuvem** sem as duas etapas leva para a tela das duas etapas (antes, só um aviso genérico de falha).
- **Nuvem e painel:** uma atualização da nuvem que caiu no meio aparece como interrompida (o botão volta), em vez de
  girar para sempre ou mostrar "em dia" na versão antiga.
- **Salvar a tela Troca** grava só o que se mexeu nela: um rascunho antigo não volta mais o "Atualizar sozinho" (nem
  outro campo) que outra aba mudou.
- **Atualização completa:** no prazo, o build e a publicação que o instalador abriu morrem junto; e um segundo
  instalador no mesmo computador espera o primeiro em vez de publicar junto.
- **Windows:** as migrações (`.sql`) ficam sempre com fim de linha LF no clone (`.gitattributes`), e o resumo delas
  não depende mais do fim de linha: uma nuvem instalada de um clone no Windows não trava a atualização sozinha.
- **Domínio do painel:** `--dominio` aceita o ponto final (`contas.x.com.`) e acento (vira punycode).
- Para quem desenvolve: o ensaio (`node scripts/ensaio.mjs`) acha a própria execução no GitHub pelo id, leva arquivo
  binário no patch, manda mudança pequena sem gist, funciona em pasta com espaço ou acento e em worktree; o pre-push só
  aceita o ensaio da árvore de antes para o commit de versão; os scripts de versão usam o repositório do `origin`.

## 0.3.0 · 12/10/2026

A nuvem e o painel também se atualizam sozinhos. Esta versão traz mudança no banco e uma função nova da nuvem: atualize
UMA vez o computador que criou a instalação com `npx https://github.com/dantaspaulo/reveza/archive/refs/tags/v0.3.0.tar.gz --atualizar`
(com os tokens do Supabase e da Vercel); depois disso a nuvem se atualiza pelo painel, sem token, e os outros
computadores pelo botão.

- **Atualizar a nuvem** (Computadores → Atualizações → Nuvem e painel): a própria nuvem baixa a versão oficial mais
  nova e aplica só as migrações que faltam, cada uma inteira ou nada, sem guardar token nenhum. A linha mostra a versão
  da nuvem, das funções e do painel, e em que pé estão.
- **Na ordem, inclusive sozinho:** Atualizar sozinho (Desligada, De madrugada, Assim que sair) vale também para a
  nuvem: nuvem, depois funções e painel, depois os computadores. Um passo que falha para os seguintes, aparece no painel
  e manda o alerta "Atualização sozinha parou".
- **Atualização completa (opcional, desligada de fábrica):** `reveza atualizacao-completa ligar` guarda os tokens do
  Supabase e da Vercel na nuvem cifrados com a chave do cofre (a nuvem não consegue ler), e um computador da instalação
  publica sozinho as funções e o painel novos. Quem tem um computador da instalação passa a ter esses tokens: use
  tokens de alcance curto e com validade. Desliga com `reveza atualizacao-completa desligar` ou no painel. O fim da
  instalação oferece (padrão: não).
- Sem a atualização completa, o painel mostra o passo manual só quando a versão mexe nas funções ou no painel.
- **Domínio do painel:** `--dominio contas.meudominio.com` põe ou troca o subdomínio (na instalação ou no
  `--atualizar`) e `--dominio vercel` volta ao endereço gratuito da Vercel; o passo a passo do DNS vale para qualquer
  provedor. Sem escolher, o painel fica no endereço gratuito da Vercel (`<projeto>.vercel.app`, com HTTPS).
- O aviso da versão que precisa da nuvem primeiro aponta para o Atualizar a nuvem.

## 0.2.1 · 12/10/2026

Verificar atualização na hora e escolher como os computadores se atualizam sozinhos. Atualize primeiro o computador que
criou a instalação com `npx https://github.com/dantaspaulo/reveza/archive/refs/tags/v0.2.1.tar.gz --atualizar` (com os
tokens do Supabase e da Vercel: esta versão traz mudança no banco e o painel novo); os outros, pelo botão do painel.

- **Verificar atualização** (Computadores): cada computador ligado confere na hora a versão publicada, sem esperar as
  6 horas, e o painel mostra "Todos na versão mais nova" ou "Versão Y disponível", com Atualizar todos.
- **Atualizar sozinho vira uma escolha:** Desligada (o padrão), De madrugada (3h às 5h) ou **Assim que sair** (o
  computador se atualiza assim que acha a versão nova). Sempre um computador por vez e só com ele calmo (sem troca de
  conta em andamento nem sessão no limite); se um voltar para a versão anterior, os outros param e sai um alerta. Quem
  já tinha ligado continua de madrugada. O cartão mostra o andamento de cada computador.
- **Trava de compatibilidade:** um computador não troca o programa por uma versão que traz mudança na nuvem ainda não
  aplicada. O painel avisa: "A versão Y precisa da nuvem e do painel atualizados primeiro: rode a atualização no
  computador principal". Depois disso, eles seguem sozinhos.
- **Segurança (revisão de código da 0.2.0):** o computador novo recusa a chave do cofre quando a nuvem não tem a
  impressão da chave da instalação; quem libera grava a impressão antes de entregar. Quem escrevesse direto no banco
  poderia apagar a impressão e plantar uma chave dele no computador novo.
- **Nada sai sem passar antes nos três sistemas:** `node scripts/ensaio.mjs` roda os testes daqui e leva a mudança aos
  testes do GitHub (instalação em macOS, Linux e Windows, Windows de verdade e ponta a ponta) antes de publicar; o
  lançamento e o envio para a main recusam código sem esse ensaio verde. O teste do Windows tira o tamanho do código de
  ligação do próprio agente.
- Computadores numa versão anterior à 0.2.1 só se atualizam sozinhos de madrugada; com "Assim que sair", o painel deixa
  o Atualizar todos para eles.

## 0.2.0 · 12/10/2026

Computador novo sem segredo na tela, e instalação mais curta. Atualize primeiro o computador que criou a instalação
com `npx https://github.com/dantaspaulo/reveza/archive/refs/tags/v0.2.0.tar.gz --atualizar` (com os tokens do Supabase
e da Vercel: esta versão traz mudança no banco e o painel novo); os outros computadores, pelo botão Atualizar do painel
(ou o mesmo comando, que não pede token). O computador que libera um computador novo precisa estar na 0.2.0 (o painel
avisa).

- **Ligar computador novo sem segredo na tela** (achado 2 da revisão de segurança de 11/10/2026). O painel mostra um
  código de acesso (`rvzc_`) que só deixa o computador novo **pedir** para entrar: não abre o cofre. O computador novo
  mostra em letras grandes um código de 8 caracteres; você digita esse código na janela que abre no computador que já
  usa o Reveza (sem tela: `reveza ligar XXXX-XXXX`). A chave do cofre vai cifrada só para o computador novo (ECDH +
  HKDF-SHA256 + AES-256-GCM), a nuvem só vê texto cifrado e o apaga na primeira leitura. O pedido vale 10 minutos, um
  por vez (dois ao mesmo tempo são recusados), e três códigos errados recusam o pedido.
- A identidade de um computador novo só vira computador depois de receber a chave do cofre. O painel acompanha cada
  passo e mostra quem liberou; a janela abre na língua do painel.
- **A troca automática já vem ligada** na instalação nova, antes do limite (avisa em 90%, troca em 95%), sem perguntas.
  Uma linha diz isso e onde mudar (no painel, em Troca automática). Quem importa de outro gestor fica com a configuração
  de lá; atualizar não muda a troca de ninguém.
- **A página de criar cada token abre sozinha** no navegador (Supabase e Vercel), na hora em que o instalador pede. Não
  abre com `--sim`, sem terminal, por SSH sem tela nem com o token já no ambiente.
- **Etapas numeradas de 1 até o total do seu caminho** (antes eram sempre "de 8", com números pulados), e perguntas
  mais claras, cada uma dizendo para que serve.
- **Saiu:** o código `rvzl_` (levava a senha do computador e a frase do cofre) e o `rvzpc_`, que o instalador agora
  recusa pedindo um código novo; a frase cifrada para o navegador; e `reveza ligar --painel ligar` (liberar sem
  perguntar). A frase de 6 palavras fica só como emergência, para um computador já ligado que perdeu a chave
  (`reveza ligar --mostrar-frase` / `--frase`).

## 0.1.7 · 12/10/2026

Saúde que conserta, atualizar pelo painel, notificações e a tela de Alertas de volta. Atualize primeiro o computador que
criou a instalação com `npx https://github.com/dantaspaulo/reveza/archive/refs/tags/v0.1.7.tar.gz --atualizar` (com os
tokens do Supabase e da Vercel: esta versão traz mudanças no banco e o painel novo); nos outros computadores, o mesmo
comando, que não pede token; daqui em diante, o botão Atualizar do painel.

- **`reveza doctor` conserta o que tem conserto seguro:** serviço parado ou não instalado, mod ausente nas sessões e
  Claude Code sem login (põe a conta que a nuvem mandou, ou a melhor livre). Cada linha diz "corrigido" ou o que fazer;
  o que não tem conserto automático (entrar de novo numa conta, chave do cofre, relógio, Claude Code ausente ou velho)
  só explica. `reveza doctor --so-ver` só confere.
- **Corrigir na tela Saúde e no cartão do computador** (só administrador), com o resultado item a item. A tela diz que é
  o `reveza doctor` de cada computador, e o Rodar agora mostra na hora o que o computador mandou (antes mostrava o
  resultado guardado, de até 10 minutos antes).
- **Atualizar pelo painel:** "Versão X disponível · Atualizar" em cada computador e "Atualizar todos" em Computadores. O
  computador só aceita versão oficial publicada e mais nova que a dele, baixada do GitHub do projeto, e atualiza com a
  cópia conferida e a volta sozinha da 0.1.6. O painel e a nuvem continuam sendo atualizados pelo instalador no
  computador principal.
- **Atualizar sozinho de madrugada** (opção em Computadores, desligada de fábrica): com versão nova publicada, cada
  computador se atualiza entre 3h e 5h, sem troca de conta nem sessão no limite naquele momento, um por vez. Se um
  voltar para a versão anterior, os outros param e sai um alerta.
- **Tela de Alertas que abria quebrada depois de uma atualização do painel:** a aba aberta antes da versão nova pedia um
  pedaço do painel que não existe mais. Agora a página se recarrega sozinha; se alguma tela quebrar, a caixa de erro
  mostra a mensagem e tem "Copiar detalhes" (sem senha, token nem e-mail).
- **Notificação no celular de ponta a ponta:** crie o alerta em Alertas, o navegador pede a permissão e o aparelho passa
  a receber, com o texto do alerta (cifrado só para aquele aparelho). No iPhone e no iPad, só com o painel instalado
  na tela inicial.
- **Aviso de troca de conta no navegador:** em Alertas ou Minha conta, "Neste navegador" liga uma notificação e um sinal
  curto a cada troca de conta enquanto o painel está aberto.
- **O ntfy saiu dos canais de alerta** (painel, nuvem e instalador). A atualização da nuvem apaga algum alerta ntfy que
  tenha sobrado.
- A instalação e a atualização não acusam mais "nenhum login" enquanto a conta que a nuvem mandou está chegando.
- **Correção:** com o Claude Code sem login, a troca de conta podia gravar o vazio por cima do login guardado da conta
  que estava em uso (vinha da 0.1.4).

## 0.1.6 · 12/10/2026

Cores por workspace e atualização que não perde nada. Quem tem a 0.1.5 atualiza com
`npx https://github.com/dantaspaulo/reveza/archive/refs/tags/v0.1.6.tar.gz --atualizar` (no computador que criou a
instalação, com os tokens do Supabase e da Vercel para o painel subir junto).

- **Contas do mesmo workspace com a mesma cor.** O workspace é a organização da conta ou, sem ela, o domínio do e-mail
  (gmail.com, outlook.com e outros provedores públicos não juntam contas). A cor de cada workspace é a da conta mais
  antiga dele, e dois workspaces não dividem cor enquanto houver cor livre.
- **Nos gráficos, um tom por conta.** Em Uso por dia, na janela de 5 horas e nas sessões, cada conta aparece num tom da
  cor do workspace, e as do mesmo workspace ficam juntas na pilha e na legenda.
- **Trocar a cor vale para o workspace inteiro.** Na gaveta da conta, o campo virou "Cor do workspace", mostra o tom de
  cada conta e põe cadeado nas cores que já são de outro workspace.
- **Atualizar não perde nada.** Antes de mexer em qualquer coisa, o instalador copia contas, logins, uso, configuração e
  identidade para `~/.reveza/copias` e confere a cópia arquivo a arquivo (ficam as 5 mais novas). Depois de atualizar,
  confere que o agente da versão nova está rodando; se não estiver em 30 segundos, volta sozinho para a versão anterior,
  com a configuração da cópia, e as contas e os logins ficam como estavam.
- **Barra lateral do painel:** no topo, o que o Reveza é (antes aparecia o identificador do projeto no Supabase); a
  versão do painel fica embaixo, no rodapé.
- Demonstração e fotos do site com a versão de verdade do Reveza (antes apareciam 0.4.1 e 0.4.2 fixos).
- O teste de ponta a ponta da instalação roda no GitHub a cada envio, nos dois jeitos de instalar.

## 0.1.5 · 12/10/2026

Atualizar um computador ligado não pede mais token. Quem tem a 0.1.4 atualiza com
`npx https://github.com/dantaspaulo/reveza/archive/refs/tags/v0.1.5.tar.gz --atualizar`.

- **Computador novo, atualização sem perguntas:** no computador que entrou pelo código do painel, o `--atualizar`
  perguntava o token do Supabase e seguia como se fosse uma instalação nova. Agora ele atualiza só o programa daquele
  computador; a nuvem e o painel continuam com o computador que criou a instalação.
- No computador que criou a instalação, a pergunta do token avisa que deixar em branco atualiza só ele.
- O teste de ponta a ponta atualiza o segundo computador com os tokens no ambiente e confere que nada vai à nuvem.

## 0.1.4 · 12/10/2026

Windows de verdade e ligação de computador novo mais segura. Quem tem a 0.1.3 atualiza com
`npx github:dantaspaulo/reveza#v0.1.4 --atualizar` (no Windows sem o Git,
`npx https://github.com/dantaspaulo/reveza/archive/refs/tags/v0.1.4.tar.gz --atualizar`). Atualize também o painel (o
`--atualizar` com os tokens do Supabase e da Vercel): para ligar computador novo, painel e computador precisam estar os
dois na 0.1.4.

- **Segurança: um pedido de ligação por vez, e código de 6 caracteres.** Se dois pedidos de ligar computador novo chegam
  juntos, o computador recusa os dois (com som e aviso) e pede para gerar de novo no painel. O código que se digita na
  janela passou de 4 para 6 caracteres. Isso fecha o caso, achado na revisão de segurança, em que alguém com acesso
  direto ao banco da nuvem forjava um segundo pedido com o mesmo código do verdadeiro e levava a chave do cofre.
- **O computador novo recebe a conta mesmo com o Claude Code sem login.** Antes, a troca ficava adiada para sempre com
  "não consegui identificar a conta em uso".
- **Windows, provado num Windows de verdade a cada envio** (o GitHub instala, derruba, atualiza e desinstala o Reveza
  numa máquina Windows, com acento e espaço no caminho):
  - o serviço instala sem administrador (antes, num terminal comum, dava "Acesso negado" e o agente não subia);
  - o agente roda sem janela (antes abria um terminal na tela, e fechar a janela derrubava o agente);
  - não para depois de 3 dias, roda na bateria e não para ao tirar da tomada;
  - volta sozinho em até um minuto se cair, e o `--atualizar` troca o agente que está rodando (antes a versão antiga
    seguia rodando);
  - a janela de confirmação de computador novo aparece (antes ficava escondida, e o pedido era recusado em 90 s);
  - o agente acha o Claude Code instalado pelo npm (o pacote de hoje traz um `.exe`), para conectar, renovar e retomar;
  - o comando `reveza` funciona com acento no caminho (`C:\Users\João`), e o instalador oferece pôr o `reveza` no Path
    do usuário.
- **Linux: o `--atualizar` reinicia o agente** (antes a versão antiga seguia rodando até o computador reiniciar).
- Painel: a caixa de ligar computador novo mostra o comando e o código inteiros (antes cortava à direita).

## 0.1.3 · 11/10/2026

Computador novo em qualquer sistema. Quem tem a 0.1.2 atualiza com `npx github:dantaspaulo/reveza#v0.1.3 --atualizar`.

- **O painel mostra o passo a passo do sistema do computador novo** (macOS, Windows ou Linux), já aberto no sistema de
  quem está olhando: como abrir o terminal, o comando e o que precisa estar instalado.
- **Sem precisar do Git:** o comando do painel baixa o pacote da versão direto do GitHub
  (`npx https://github.com/dantaspaulo/reveza/archive/refs/tags/vX.Y.Z.tar.gz --ligar`). O `npx github:...` pedia o Git,
  que o Windows não traz, e o computador novo fica na mesma versão dos outros.
- **Instalação conferida de verdade nos três sistemas:** a cada envio, o GitHub instala o Reveza no macOS, no Linux e no
  Windows (de dentro de um `node_modules`, como o npx deixa) e roda os testes do agente em cada um.
- README: compartilhar no WhatsApp leva ao site, que tem a imagem de compartilhamento.

## 0.1.2 · 11/10/2026

Apoio ao projeto e versão num lugar só. Quem tem a 0.1.1 atualiza com `npx github:dantaspaulo/reveza#v0.1.2 --atualizar`.

- **Apoie o projeto:** no README, contribuição de R$ 100 pelo Asaas (Pix, cartão ou boleto), Pix direto para valores
  maiores e o botão de mandar o Reveza no WhatsApp.
- **Toda correção sai com versão:** `node scripts/versao.mjs lancar X.Y.Z` sobe a versão em todos os lugares (pacotes,
  travas, agente, README), publica, marca a tag e cria a release com o texto desta página. O `npm test` confere que
  tudo está na mesma versão, e o pre-push (`.githooks`) recusa empurrar para a main mudança no que se instala sem
  versão nova.

## 0.1.1 · 11/10/2026

Correção: computador novo instalado pelo `npx github:dantaspaulo/reveza` parava em "agente/package-lock.json ausente".
Pelo npx, o repositório chega dentro de uma pasta `node_modules`, e o filtro que deixa de fora as dependências olhava o
caminho inteiro e jogava fora tudo. Agora olha só o caminho dentro do programa, e o teste de ponta a ponta roda a
instalação de dentro de um `node_modules`, do mesmo jeito que o npx deixa.

**Para quem parou nesse erro:** rode de novo `npx github:dantaspaulo/reveza#v0.1.1 --ligar`.

## 0.1.0 · 11/10/2026

Primeira versão aberta. Várias contas do Claude Code, revezando sozinhas: o Reveza troca de conta antes do limite e a
sessão continua na conta nova.

- **Troca automática** por limiar (avisa em 90% e troca em 95%, o padrão), só no limite ou em rodízio ao longo do dia,
  com ordem de preferência, conta de reserva, agenda por horário e teto semanal. Perto do gatilho, a conta em uso é
  lida a cada 15 segundos.
- **A sessão continua:** as sessões abertas seguem na conta nova sem reiniciar; uma sessão sem ninguém que parou no
  limite é retomada sozinha na conta seguinte. A cada troca, o computador toca um som (`reveza som desligar` tira).
- **Cofre cifrado:** cada login é cifrado no computador (AES-256-GCM); a chave mora só no chaveiro do sistema e a
  nuvem guarda texto que não consegue ler.
- **Painel na sua nuvem** (Supabase e Vercel, planos grátis): visão geral, contas, computadores, troca, uso e custo
  equivalente, plano da semana, alertas (Telegram, ntfy, e-mail, webhook, celular), time com papéis e auditoria, API com
  chave pessoal e webhooks assinados. Em português e inglês, instala no celular, e tem modo demonstração.
- **Computador novo com um código só:** o painel gera o código; o computador que já tem a chave pede, numa janela, o
  código de 4 caracteres que o painel mostra; no computador novo, `npx github:dantaspaulo/reveza --ligar` e colar.
- **Instalador de um comando** (`npx github:dantaspaulo/reveza`), em macOS, Linux (inclusive VPS sem tela) e Windows,
  com Node 20.19 ou mais novo: cria a nuvem, publica o painel, conecta as contas, configura os alertas e faz a prova
  final. `--sem-nuvem`, `--demo`, `--sombra` e `--importar` para outros jeitos de começar.
- **Segurança:** auditoria completa com a skill de auditoria de segurança da Cloudflare, com os achados confirmados
  corrigidos; versões travadas e instalação sem scripts de terceiros; a trava do repositório recusa segredo, dado
  pessoal e componente do React Bits em todo commit.

**Instalar:** `npx github:dantaspaulo/reveza` · **atualizar:** `npx github:dantaspaulo/reveza --atualizar` (contas, uso
e configuração ficam).

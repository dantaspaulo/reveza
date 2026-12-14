import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banco } from './apoio.mjs';

async function preparar() {
  const b = await banco();
  const admin = { id: await b.usuario('admin', 'admin@exemplo.com'), aal: 'aal2' };
  const pc = await b.computador('mini');
  await b.config('auto', true);
  await b.config('modo', 'limiar');
  await b.config('troca', 95);
  const conta = await b.conta(pc, 'alfa@exemplo.com', 1);
  const outra = await b.conta(pc, 'beta@exemplo.com', 1);
  await b.sql("update public.contas set teto_semana=50 where id=$1", [conta]);
  await b.sql("insert into public.uso_janelas (conta_id,tipo,pct,reset_em,lido_em,fonte) values ($1,'seven_day',59,now()+interval '1 day',now(),'api')", [conta]);
  return {b, admin, pc, conta, outra};
}

const selecionar = (b, admin, pc, conta) => b.rpc(admin, 'painel_trocar_agora', {p_computador: pc.pc, p_conta: conta});

test('escolha manual passa do teto sem alterá-lo e decisão não a desfaz', async () => {
  const {b,admin,pc,conta} = await preparar();
  const r = await selecionar(b,admin,pc,conta);
  assert.equal(r.ok,true, 'o administrador pode escolher');
  await b.sql("update public.atribuicao set decidido_em=now()-interval '1 hour' where computador_id=$1", [pc.pc]);
  await b.sql('select public.decidir()');
  assert.equal(await b.atribuida(pc), conta);
  const [c] = await b.sql('select teto_semana from public.contas where id=$1',[conta]);
  assert.equal(Number(c.teto_semana),50);
});

test('o automático não escolhe conta acima do teto e atribuição antiga continua sujeita a ele', async () => {
  const {b,pc,conta,outra} = await preparar();
  const candidatas = await b.sql("select conta_id from public.rvz_candidatas($1,'preferencia','claude')",[pc.pc]);
  assert.ok(!candidatas.some(c => c.conta_id === conta));
  await b.sql("insert into public.atribuicao (computador_id,provedor,conta_id,motivo,decidido_em) values ($1,'claude',$2,'pedido pelo painel',now()-interval '1 hour')",[pc.pc,conta]);
  await b.sql('select public.decidir()');
  assert.equal(await b.atribuida(pc),outra, 'escolha antiga não ganha exceção automaticamente');
});

test('agenda fechada e limite real de 100% seguem bloqueando escolha manual', async () => {
  const {b,admin,pc,conta} = await preparar();
  await b.sql('update public.contas set agenda=$2::jsonb where id=$1',[conta,JSON.stringify([{dias:[1,2,3,4,5,6,7],de:'00:00',ate:'00:00'}])]);
  assert.equal((await selecionar(b,admin,pc,conta)).ok,false);
  await b.sql("update public.contas set agenda='[]'::jsonb where id=$1",[conta]);
  await b.sql("update public.uso_janelas set pct=100 where conta_id=$1 and tipo='five_hour'",[conta]);
  assert.equal((await selecionar(b,admin,pc,conta)).ok,false);
});

// A exceção é da escolha à mão de uma conta: a troca automática que vem depois (aqui, a escolhida encheu) não a leva
// para a conta nova, que segue a regra do limite da semana dela.
test('a troca automática seguinte não herda a exceção e o administrador continua necessário', async () => {
  const {b,admin,pc,conta,outra} = await preparar();
  assert.equal((await selecionar(b,admin,pc,conta)).ok,true);
  await b.sql("update public.uso_janelas set pct=100, lido_em=now() where conta_id=$1 and tipo='five_hour'",[conta]);
  await b.sql('select public.decidir()');
  assert.equal(await b.atribuida(pc),outra, 'a escolhida encheu: a troca automática vai para a outra');
  const [marca] = await b.sql('select teto_manual from public.atribuicao where computador_id=$1',[pc.pc]);
  assert.equal(marca.teto_manual,false, 'a marca ficou com a conta que saiu');
  await b.sql('update public.contas set teto_semana=1 where id=$1',[outra]);
  await b.sql("insert into public.uso_janelas (conta_id,tipo,pct,reset_em,lido_em,fonte) values ($1,'seven_day',5,now()+interval '1 day',now(),'api')",[outra]);
  await b.sql("update public.atribuicao set decidido_em=now()-interval '1 hour' where computador_id=$1",[pc.pc]);
  await b.sql('select public.decidir()');
  assert.equal(await b.atribuida(pc),outra, 'sem alternativa elegível, segue na conta');
  const [alerta] = await b.sql("select dados from public.eventos where tipo='aviso' and dados->>'regra'='teto' and dados->>'conta'=$1",[outra]);
  assert.ok(alerta, 'a troca seguinte não herda exceção');
  const leitor = {id: await b.usuario('leitura','leitor@exemplo.com'),aal:'aal2'};
  await assert.rejects(selecionar(b,leitor,pc,conta));
});

test('a exceção vale só até a renovação semanal observada na escolha', async () => {
  const {b,admin,pc,conta,outra} = await preparar();
  assert.equal((await selecionar(b,admin,pc,conta)).ok,true);
  await b.sql("update public.atribuicao set teto_manual_ate=now()-interval '1 second', decidido_em=now()-interval '1 hour' where computador_id=$1",[pc.pc]);
  await b.sql('select public.decidir()');
  assert.equal(await b.atribuida(pc),outra);
});

test('conta escolhida manualmente não ignora agenda que fecha depois, nem janela real cheia', async () => {
  for (const caso of ['agenda','cinco']) {
    const {b,admin,pc,conta,outra} = await preparar();
    assert.equal((await selecionar(b,admin,pc,conta)).ok,true);
    if (caso === 'agenda') await b.sql('update public.contas set agenda=$2::jsonb where id=$1',[conta,JSON.stringify([{dias:[1,2,3,4,5,6,7],de:'00:00',ate:'00:00'}])]);
    else await b.sql("update public.uso_janelas set pct=100 where conta_id=$1 and tipo='five_hour'",[conta]);
    await b.sql("update public.atribuicao set decidido_em=now()-interval '1 hour' where computador_id=$1",[pc.pc]);
    await b.sql('select public.decidir()');
    assert.equal(await b.atribuida(pc),outra,caso);
  }
});

test('outro computador não recebe a conta em uso e não altera o primeiro', async () => {
  const {b,admin,pc,conta} = await preparar();
  const outro = await b.computador('outro');
  assert.equal((await selecionar(b,admin,pc,conta)).ok,true);
  assert.equal((await selecionar(b,admin,outro,conta)).ok,false);
  assert.equal(await b.atribuida(pc),conta);
  assert.notEqual(await b.atribuida(outro),conta);
});

test('escolha à mão abaixo do teto: a conta passa dele depois e a decisão não a tira', async () => {
  const {b,admin,pc,conta} = await preparar();
  await b.sql("update public.uso_janelas set pct=40 where conta_id=$1 and tipo='seven_day'",[conta]);
  assert.equal((await selecionar(b,admin,pc,conta)).ok,true);
  await b.sql("update public.uso_janelas set pct=59 where conta_id=$1 and tipo='seven_day'",[conta]);
  await b.sql("update public.atribuicao set decidido_em=now()-interval '1 hour' where computador_id=$1",[pc.pc]);
  await b.sql('select public.decidir()');
  assert.equal(await b.atribuida(pc),conta, 'o mesmo teto não desfaz a escolha só porque ela chegou a ele depois');
  const [a] = await b.sql("select detalhes from public.auditoria where acao='trocar' order by em desc limit 1");
  assert.equal(a.detalhes.acima_do_teto,false, 'a auditoria diz que na hora ainda não tinha passado');
});

test('a auditoria marca a escolha que passou do teto', async () => {
  const {b,admin,pc,conta} = await preparar();
  assert.equal((await selecionar(b,admin,pc,conta)).ok,true);
  const [a] = await b.sql("select detalhes from public.auditoria where acao='trocar' order by em desc limit 1");
  assert.equal(a.detalhes.acima_do_teto,true);
  assert.equal(a.detalhes.computador,pc.pc);
});

test('regravar a mesma conta (o upsert do rvz_atribuir) não apaga a exceção; trocar de conta apaga', async () => {
  const {b,admin,pc,conta,outra} = await preparar();
  assert.equal((await selecionar(b,admin,pc,conta)).ok,true);
  await b.sql("select public.rvz_atribuir($1,$2,'teste')",[pc.pc,conta]);
  let [l] = await b.sql('select teto_manual from public.atribuicao where computador_id=$1',[pc.pc]);
  assert.equal(l.teto_manual,true, 'mesma conta: a marca fica');
  await b.sql("select public.rvz_atribuir($1,$2,'teste')",[pc.pc,outra]);
  [l] = await b.sql('select teto_manual, teto_manual_ate from public.atribuicao where computador_id=$1',[pc.pc]);
  assert.equal(l.teto_manual,false, 'outra conta: a marca sai');
  assert.equal(l.teto_manual_ate,null);
  await b.sql("select public.rvz_atribuir($1,$2,'teste')",[pc.pc,conta]);
  [l] = await b.sql('select teto_manual from public.atribuicao where computador_id=$1',[pc.pc]);
  assert.equal(l.teto_manual,false, 'voltar à conta pelo automático não traz a marca de volta');
});

test('a recusa por projeto diz o nome do projeto e mantém o texto de antes', async () => {
  const {b,admin,pc,conta,outra} = await preparar();
  const r0 = await b.rpc(admin,'painel_empresa',{p_id:null,p_campos:{nome:'Alfa',separar:true}});
  assert.equal(r0.ok,true,r0.erro);
  assert.equal((await b.rpc(admin,'painel_conta_empresas',{p_conta:outra,p_lista:[r0.id]})).ok,true);
  const r = await selecionar(b,admin,pc,outra);
  assert.equal(r.ok,false);
  // o texto é o mesmo de antes: o painel que ainda não atualizou reconhece a recusa (regex ancorada do supabase.ts)
  assert.equal(r.erro,'a conta é só de projetos separados ou está na trilha de um projeto');
  assert.equal(r.projeto,'Alfa');
  // subprojeto: o nome vem com o do projeto de cima
  const sub = await b.rpc(admin,'painel_empresa',{p_id:null,p_campos:{nome:'Site',pai:r0.id}});
  assert.equal(sub.ok,true,sub.erro);
  assert.equal((await b.rpc(admin,'painel_conta_empresas',{p_conta:outra,p_lista:[sub.id]})).ok,true);
  const [{ligada}] = await b.sql('select public.rvz_unidade_ligada($1) as ligada',[sub.id]);
  assert.equal(ligada,true, 'o subprojeto sem modo segue o projeto ligado');
  assert.equal((await selecionar(b,admin,pc,outra)).projeto,'Alfa / Site');
  // a API segue igual (sem o campo novo)
  const api = await b.rpc('servico','api_trocar',{p_user:admin.id,p_computador:pc.pc,p_conta:outra});
  assert.equal(api.ok,false);
  assert.equal(api.projeto,undefined);
  // a conta escolhida antes continua escolhível (nada mudou para quem não é de projeto)
  assert.equal((await selecionar(b,admin,pc,conta)).ok,true);
});

test('a recusa calada do rvz_atribuir (conta numa trilha) volta como recusa, não como sucesso', async () => {
  const {b,admin,pc,conta} = await preparar();
  // a função de troca é chamada com a conta numa trilha, por uma corrida depois das conferências: imitado direto
  await b.sql("create or replace function public.rvz_principal_pode(p_conta uuid) returns boolean language sql as 'select true'");
  const r0 = await b.rpc(admin,'painel_empresa',{p_id:null,p_campos:{nome:'Beta'}});
  await b.sql("insert into public.atribuicao_trilhas (computador_id, empresa_id, conta_id) values ($1,$2,$3)",[pc.pc,r0.id,conta]);
  const r = await selecionar(b,admin,pc,conta);
  assert.deepEqual(r,{ok:false, erro:'a conta não pôde ser atribuída'});
  const [{n}] = await b.sql("select count(*)::int n from public.auditoria where acao='trocar'");
  assert.equal(n,0, 'nada auditado como troca feita');
});

test('reaplicar a migração preserva escolha atual e leitor não pode gravar exceção', async () => {
  const {b,admin,pc,conta} = await preparar();
  assert.equal((await selecionar(b,admin,pc,conta)).ok,true);
  await b.migrarDe('0064');
  const [row] = await b.sql('select teto_manual, teto_manual_ate from public.atribuicao where computador_id=$1',[pc.pc]);
  assert.equal(row.teto_manual,true);
  assert.ok(row.teto_manual_ate);
  const leitor = {id: await b.usuario('leitura','leitor2@exemplo.com'),aal:'aal2'};
  await assert.rejects(b.como(leitor, 'update public.atribuicao set teto_manual=true'));
});

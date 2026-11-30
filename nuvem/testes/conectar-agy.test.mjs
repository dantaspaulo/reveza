// Conectar conta do agy pelo painel (0055): as ações do login dele entram na mesma fila de comandos das do
// Claude, com as mesmas validações — e a migração roda sobre um banco que parou na 0054, com comandos de
// verdade já na fila.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banco } from "./apoio.mjs";

test("painel_comando aceita as ações do login do agy e enfileira para o computador", async () => {
  const b = await banco();
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const pc = await b.computador();

  for (const acao of ["conectar_agy", "entrar_de_novo_agy"]) {
    const r = await b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: acao, p_corpo: { email: "nova@exemplo.com" } });
    assert.equal(r.ok, true, acao);
    const [cmd] = await b.sql("select acao, estado, corpo from public.comandos where id = $1", [r.id]);
    assert.equal(cmd.acao, acao);
    assert.equal(cmd.estado, "pendente");
    assert.equal(cmd.corpo.email, "nova@exemplo.com");
  }

  const login = await b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: "conectar_agy", p_corpo: { email: "nova@exemplo.com" } });
  const cod = await b.rpc(admin, "painel_comando", {
    p_computador: pc.pc, p_acao: "codigo_login_agy", p_corpo: { login_id: login.id.toString(16).padStart(8, "0"), codigo: "4/0AbCdEf" },
  });
  assert.equal(cod.ok, true);
  const canc = await b.rpc(admin, "painel_comando", {
    p_computador: pc.pc, p_acao: "cancelar_login_agy", p_corpo: { login_id: "a1b2c3d4" },
  });
  assert.equal(canc.ok, true);
});

test("as validações das ações do agy são as mesmas das do Claude", async () => {
  const b = await banco();
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const pc = await b.computador();

  await assert.rejects(
    b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: "conectar_agy", p_corpo: { email: "x" } }),
    /e-mail inválido/,
  );
  await assert.rejects(
    b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: "entrar_de_novo_agy", p_corpo: {} }),
    /e-mail inválido/,
  );
  await assert.rejects(
    b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: "codigo_login_agy", p_corpo: { codigo: "abc" } }),
    /login desconhecido/,
  );
  await assert.rejects(
    b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: "codigo_login_agy", p_corpo: { login_id: "a1b2c3d4", codigo: "a\nb" } }),
    /código inválido/,
  );
  await assert.rejects(
    b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: "cancelar_login_agy", p_corpo: { login_id: "zz" } }),
    /login desconhecido/,
  );
  // ação que não existe segue recusada pelo check da tabela
  await assert.rejects(
    b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: "conectar_agy2", p_corpo: { email: "nova@exemplo.com" } }),
  );
});

test("a 0055 sobre um banco na 0054: a fila existente fica e as ações novas entram", async () => {
  const b = await banco({ ate: "0054" });
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const pc = await b.computador();

  // um comando do Claude já na fila, como numa instalação de verdade antes da v4
  const antes = await b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: "conectar", p_corpo: { email: "velha@exemplo.com" } });
  assert.equal(antes.ok, true);
  // e a ação nova ainda não cabe
  await assert.rejects(
    b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: "conectar_agy", p_corpo: { email: "nova@exemplo.com" } }),
  );

  await b.migrarDe("0055");

  const [cmd] = await b.sql("select acao, estado from public.comandos where id = $1", [antes.id]);
  assert.equal(cmd.acao, "conectar", "o comando que já estava na fila não mudou");
  assert.equal(cmd.estado, "pendente");
  const depois = await b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: "conectar_agy", p_corpo: { email: "nova@exemplo.com" } });
  assert.equal(depois.ok, true, "depois da migração, a ação do agy entra");
});

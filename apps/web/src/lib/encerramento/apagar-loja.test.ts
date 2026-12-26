import assert from "node:assert/strict";
import { test } from "node:test";

import { SYSTEM_TENANT_ID } from "@/lib/billing/stripe-webhook";
import type { ConteudoDaLoja, ExclusaoAberta } from "@/lib/stores/exclusao-de-loja";

import { apagarLoja, avisoDosQueFaltaram, type DepsDoApagar, type QuemApaga } from "./apagar-loja";
import { APAGAR, GUARDAR, IMPEDE, SOZINHAS } from "./destinos";
import { mesmoNome } from "./mesmo-nome";
import { somarDias } from "./prazo";

/** A ordem e as recusas, com o banco e os parceiros de mentira. O caminho de verdade é o apagar-loja.banco-local.test.ts. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const AGORA = new Date("2026-12-25T12:00:00.000Z");
const ENCERRADA = new Date("2026-09-20T12:00:00.000Z");
const QUEM = { admin: ADMIN, nome: "Loja Exemplo" };
type Admin = Exclude<QuemApaga, "rotina">;

function bancada({ status = "canceled", aberta = null as ExclusaoAberta | null, existe = true } = {}) {
  const passos: string[] = [];
  const estado = {
    loja: { nome: "Loja Exemplo", status, suspensa: status !== "canceled", encerradaEm: status === "active" ? null : ENCERRADA },
    linhas: { leads: 3, orders: 2, organizations: 1 } as Record<string, number>,
    arquivos: 2,
    logins: ["login-1", "login-2"],
    aberta,
    fechada: null as { id: string; acessos: number } | null,
    acessos: 0,
  };
  const conteudo = (): ConteudoDaLoja => ({
    linhas: { ...estado.linhas, ...(estado.acessos && { access_records: estado.acessos }) },
    arquivos: estado.arquivos, bytes: estado.arquivos * 10, logins: estado.logins.length,
  });
  const deps: DepsDoApagar = {
    chaveLigada: async () => assert.fail("a chave não importa para quem digitou o nome"),
    loja: async () => (existe ? { ...estado.loja } : null),
    exclusaoAberta: async () => estado.aberta,
    conteudo: async () => ({ tabelas: [...APAGAR, ...Object.keys(SOZINHAS), ...Object.keys(GUARDAR), ...Object.keys(IMPEDE)], loja: conteudo() }),
    temPlano: async () => false,
    aindaCobra: async () => false,
    encerrar: async () => {
      passos.push("encerrar");
      return { error: null, assinaturas: 0, agendamentos: 0, envios: 0, planoDado: false, whatsappSaiu: true };
    },
    marcarEncerrada: async () => {
      passos.push("marcar");
      Object.assign(estado.loja, { status: "suspended", suspensa: true, encerradaEm: estado.loja.encerradaEm ?? AGORA });
    },
    numeros: async () => [],
    soltarParceiros: async () => {
      passos.push("parceiros");
      return { presos: [], faltaram: [] };
    },
    logins: async () => [...estado.logins],
    paginasNoCache: async () => ["pagina-1", "pagina-2"],
    tirarDoCache: (etiquetas) => void passos.push(`cache ${etiquetas.join()}`),
    abrirExclusao: async (i) => {
      passos.push(`abrir ${i.encerradaEm.toISOString()} ${i.pedidaPor}`);
      estado.aberta = { id: "registro", linhas: i.conteudo.linhas, arquivos: i.conteudo.arquivos, logins: i.conteudo.logins };
      return estado.aberta;
    },
    guardarAcessos: async (_loja, logins) => {
      passos.push(`acessos ${logins.join()}`);
      estado.acessos += logins.length;
      return logins.length;
    },
    apagarArquivos: async () => {
      passos.push("arquivos");
      estado.arquivos = 0;
    },
    apagarLogin: async (id) => {
      passos.push(`login ${id}`);
      estado.logins = estado.logins.filter((l) => l !== id);
    },
    apagarLinhas: async (tabela, _loja, linhas) => {
      passos.push(`linhas ${tabela} ${linhas}`);
      delete estado.linhas[tabela];
    },
    fecharExclusao: async (id, acessos) => {
      passos.push("fechar");
      estado.fechada = { id, acessos };
    },
  };
  // A página mostra a loja como ela está, a não ser que o teste diga outra coisa.
  const viuAtiva = status === "active";
  const pedido = (quem: Partial<Admin> | "rotina"): QuemApaga => (quem === "rotina" ? quem : { ...QUEM, viuAtiva, ...quem });
  return { deps, passos, estado, apagar: (quem: Partial<Admin> | "rotina" = QUEM, trocas: Partial<DepsDoApagar> = {}) => apagarLoja(LOJA, pedido(quem), { ...deps, ...trocas }, AGORA) };
}

const NADA_SAIU = /^(acessos|login|arquivos|linhas|abrir|fechar|cache)/;
const TUDO = { ok: true, linhas: 6, arquivos: 2, logins: 2, faltaram: [] };
const NAO_EXISTE = { ok: false, motivo: "nao_existe", mensagem: "Loja não encontrada.", faltaram: [] };
const calado = (t: import("node:test").TestContext) => t.mock.method(console, "error", () => {});

test("apaga na ordem: desliga, registra, copia os acessos antes de cada login, tira os arquivos e as tabelas, e a loja por último", async () => {
  const b = bancada();
  assert.deepEqual(await b.apagar(), TUDO);
  assert.deepEqual(b.passos, [
    "encerrar", "parceiros", `abrir ${ENCERRADA.toISOString()} ${ADMIN}`,
    "acessos login-1", "login login-1", "acessos login-2", "login login-2",
    "arquivos", "linhas orders 2", "linhas leads 3", "linhas organizations 1", "cache pagina-1,pagina-2", "fechar",
  ]);
  assert.deepEqual(b.estado.fechada, { id: "registro", acessos: 2 });
});

test("parceiro que não trava e não respondeu: quem apagou fica sabendo, tenha a loja saído, parado no meio ou ficado", async (t) => {
  calado(t);
  const soltarParceiros = async () => ({ presos: [], faltaram: ["a Yampi", "o Bling"] });
  const saiu = bancada();
  assert.deepEqual(await saiu.apagar(QUEM, { soltarParceiros }), { ...TUDO, faltaram: ["a Yampi", "o Bling"] });
  const parou = await bancada().apagar(QUEM, { soltarParceiros, apagarArquivos: async () => { throw new Error("Storage fora"); } });
  const ficou = await bancada().apagar(QUEM, { soltarParceiros, abrirExclusao: async () => null });
  assert.deepEqual([parou.ok, parou.faltaram, ficou.ok, ficou.faltaram], [false, ["a Yampi", "o Bling"], false, ["a Yampi", "o Bling"]]);
  assert.equal(avisoDosQueFaltaram(parou.faltaram), " Não consegui desligar a Yampi nem o Bling: confira por lá.");
  assert.equal(avisoDosQueFaltaram([]), "");
});

test("loja ainda ativa: encerra na hora, e a data do registro é a de agora", async () => {
  const b = bancada({ status: "active" });
  assert.equal((await b.apagar()).ok, true);
  assert.deepEqual(b.passos.slice(0, 4), ["encerrar", "marcar", "parceiros", `abrir ${AGORA.toISOString()} ${ADMIN}`]);
});

test("recusa sem mexer em nada: nome errado, plano valendo, assinatura no Stripe, loja dona dos planos e tabela sem destino", async () => {
  const comConteudo = (linhas: Record<string, number>, tabelas: string[] = []) => async () => ({ tabelas: [...APAGAR, ...tabelas], loja: { linhas, arquivos: 0, bytes: 0, logins: 0 } });
  const casos: [string, RegExp, Partial<DepsDoApagar>, typeof QUEM][] = [
    ["nome_errado", /não é o desta loja/, {}, { ...QUEM, nome: "Loja Exempl" }],
    ["nome_errado", /não é o desta loja/, {}, { ...QUEM, nome: "" }],
    ["recusada", /plano valendo\. Revogue o plano na página dela/, { temPlano: async () => true }, QUEM],
    ["recusada", /assinatura no Stripe\. Cancele por lá antes\./, { aindaCobra: async () => true }, QUEM],
    ["recusada", /dona dos planos/, { conteudo: comConteudo({ plans: 1 }) }, QUEM],
    ["recusada", /o que acontece com tabela_nova/, { conteudo: comConteudo({}, ["tabela_nova"]) }, QUEM],
  ];
  for (const [motivo, mensagem, trocas, quem] of casos) {
    const b = bancada();
    const r = await b.apagar(quem, trocas);
    assert.ok(!r.ok, motivo);
    assert.equal(r.motivo, motivo);
    assert.match(r.mensagem, mensagem);
    assert.match(r.mensagem, /Nada foi apagado\.$/);
    assert.deepEqual(b.passos, [], `${motivo}: mexeu em alguma coisa`);
  }
  assert.deepEqual(await bancada({ existe: false }).apagar(), NAO_EXISTE);
});

test("plano ou assinatura valendo: diz como tirar conforme a loja está, porque suspender o que já está suspenso não existe", async () => {
  const sim = async () => true;
  const aberta = { id: "antigo", linhas: {}, arquivos: 0, logins: 0 };
  for (const [estado, trocas, comoTirar] of [
    [{ status: "active" }, { temPlano: sim }, /Suspenda a loja antes, que o plano é cancelado junto\. Nada foi apagado\.$/],
    [{ status: "suspended" }, { temPlano: sim }, /Revogue o plano na página dela, ou cancele a assinatura no Stripe\. Nada foi apagado\.$/],
    [{ status: "suspended", aberta }, { temPlano: sim }, /ou cancele a assinatura no Stripe\. A exclusão já tinha começado/],
    [{ status: "active" }, { aindaCobra: sim }, /assinatura no Stripe\. Suspenda a loja antes, que ela é cancelada junto\. Nada foi apagado\.$/],
    [{ status: "suspended" }, { aindaCobra: sim }, /assinatura no Stripe\. Cancele por lá antes\. Nada foi apagado\.$/],
  ] as const) {
    const r = await bancada(estado).apagar(QUEM, trocas);
    assert.ok(!r.ok);
    assert.match(r.mensagem, comoTirar);
  }
});

test("a página dizia encerrada, e a loja voltou depois que ela abriu: recusa sem mexer em nada; a que alguém suspendeu no meio segue", async () => {
  const voltou = bancada({ status: "active" });
  assert.deepEqual(await voltou.apagar({ viuAtiva: false }), {
    ok: false, motivo: "recusada", faltaram: [],
    mensagem: "Esta loja está ativa, e a página que você abriu dizia que não. Atualize a página e confira. Nada foi apagado.",
  });
  assert.deepEqual(voltou.passos, []);
  assert.equal((await bancada({ status: "suspended" }).apagar({ viuAtiva: true })).ok, true);
});

test("voltou, ou ganhou plano ou cobrança, enquanto eu a desligava: nenhum dado sai", async () => {
  type Bancada = ReturnType<typeof bancada>;
  const voltou = (b: Bancada) => void (b.estado.loja.status = "active");
  const REATIVADA = /^Esta loja foi reativada enquanto eu a desligava, .* ela precisa ligar de novo\. Nada foi apagado\.$/;
  // Em cada passo demorado, com a loja que já estava encerrada e com a que nós acabamos de suspender.
  for (const status of ["canceled", "suspended", "active"]) {
    for (const passo of ["conteudo", "encerrar", "numeros", "soltarParceiros"] as const) {
      const b = bancada({ status });
      const deVerdade = b.deps[passo] as (loja: string) => Promise<never>;
      const r = await b.apagar(QUEM, { [passo]: async (loja: string) => {
        const feito = await deVerdade(loja);
        voltou(b);
        return feito;
      } });
      // A que estava ativa quando comecei é suspensa por mim depois do `encerrar`: reativar antes disso não muda nada.
      const pegou = status !== "active" || passo === "numeros" || passo === "soltarParceiros";
      assert.equal(r.ok, !pegou, `${status}, durante ${passo}`);
      if (r.ok) continue;
      assert.equal(r.motivo, "recusada");
      assert.match(r.mensagem, REATIVADA);
      assert.equal(b.passos.some((p) => NADA_SAIU.test(p)), false, `${status}, durante ${passo}`);
    }
  }

  // O Stripe demora: a loja é relida depois dele. E entre reler e o registro, quem segura é o banco.
  for (const trocas of [
    (b: Bancada) => ({ aindaCobra: async () => (b.passos.includes("parceiros") && voltou(b), false) }),
    () => ({ abrirExclusao: async () => null }),
  ] as ((b: Bancada) => Partial<DepsDoApagar>)[]) {
    const naUltimaHora = bancada();
    const r = await naUltimaHora.apagar(QUEM, trocas(naUltimaHora));
    assert.ok(!r.ok);
    assert.match(r.mensagem, REATIVADA);
    assert.equal(naUltimaHora.passos.some((p) => NADA_SAIU.test(p)), false);
  }

  // Aqui a loja já foi desligada por nós, e a mensagem não pode esconder isso.
  for (const [mensagem, trocas] of [
    [/plano valendo\. Revogue .* A loja já está encerrada e sem os parceiros\. Nada foi apagado\.$/, (depois: () => boolean) => ({ temPlano: async () => depois() })],
    [/assinatura no Stripe\. Cancele por lá antes\. A loja já está encerrada e sem os parceiros\. Nada foi apagado\.$/, (depois: () => boolean) => ({ aindaCobra: async () => depois() })],
  ] as [RegExp, (depois: () => boolean) => Partial<DepsDoApagar>][]) {
    const b = bancada();
    const r = await b.apagar(QUEM, trocas(() => b.passos.includes("parceiros")));
    assert.ok(!r.ok, String(mensagem));
    assert.match(r.mensagem, mensagem);
    assert.equal(b.passos.some((p) => NADA_SAIU.test(p)), false, String(mensagem));
  }
});

test("o plano dado enquanto eu contava e perguntava ao Stripe: recusa antes de cancelar qualquer coisa", async () => {
  for (const passo of ["conteudo", "aindaCobra"] as const) {
    const b = bancada();
    let plano = false;
    const deVerdade = b.deps[passo] as (loja: string) => Promise<never>;
    const r = await b.apagar(QUEM, { temPlano: async () => plano, [passo]: async (loja: string) => {
      plano = true;
      return deVerdade(loja);
    } });
    assert.ok(!r.ok, passo);
    assert.match(r.mensagem, /plano valendo.* Nada foi apagado\.$/, passo);
    assert.deepEqual(b.passos, [], passo);
  }
});

test("alguém assinou bem na hora em que eu a desligava: a assinatura caiu junto, nenhum dado sai, e agora só outro toque a apaga", async () => {
  for (const status of ["canceled", "active"]) {
    const b = bancada({ status });
    const r = await b.apagar(QUEM, { encerrar: async (loja) => {
      const feito = await b.deps.encerrar(loja);
      return { ...feito, assinaturas: 1 } as typeof feito;
    } });
    assert.ok(!r.ok, status);
    assert.equal(r.motivo, "recusada");
    assert.match(r.mensagem, /^A loja está encerrada, mas alguém assinou .* Confira a cobrança no Stripe antes de tentar de novo\. Nada foi apagado\.$/);
    assert.deepEqual([b.passos, b.estado.loja.suspensa], [["encerrar", "marcar"], true], status);
  }
});

test("a loja do sistema nunca sai, mesmo sem plano nenhum nela, nem pela rotina", async () => {
  for (const quem of [{ ...QUEM, viuAtiva: true }, "rotina"] as const) {
    const b = bancada();
    const r = await apagarLoja(SYSTEM_TENANT_ID, quem, { ...b.deps, chaveLigada: async () => true }, AGORA);
    assert.ok(!r.ok);
    assert.deepEqual([r.motivo, b.passos], ["recusada", []]);
    assert.match(r.mensagem, /loja do sistema/);
  }
});

test("recusou quem tentava continuar: diz que a exclusão já tinha começado, e não que nada saiu", async () => {
  const aberta = { id: "antigo", linhas: { leads: 7 }, arquivos: 5, logins: 1 };
  for (const [quem, trocas] of [[{ ...QUEM, nome: "outra" }, {}], [QUEM, { encerrar: async () => ({ error: "Stripe fora" }) }]] as [typeof QUEM, Partial<DepsDoApagar>][]) {
    const r = await bancada({ aberta }).apagar(quem, trocas);
    assert.ok(!r.ok);
    assert.match(r.mensagem, /já tinha começado, e o que saiu não volta\.$/);
    assert.doesNotMatch(r.mensagem, /Nada foi apagado/);
  }
});

test("outro toque terminou enquanto este desligava os parceiros, ou logo antes do registro: não abre um segundo", async () => {
  // Na segunda leitura a loja já saiu; ou ainda estava lá, e quem recusa é o banco.
  for (const [leituras, trocas] of [[1, {}], [2, { abrirExclusao: async () => null }]] as [number, Partial<DepsDoApagar>][]) {
    const b = bancada();
    let vezes = 0;
    const r = await b.apagar(QUEM, { ...trocas, loja: async (id) => (++vezes <= leituras ? b.deps.loja(id) : null) });
    assert.deepEqual(r, NAO_EXISTE);
    assert.equal(b.passos.some((p) => NADA_SAIU.test(p)), false);
  }
});

test("cobrança, WhatsApp oficial ou parceiro que não saiu: a loja encerra, mas nenhum dado sai", async () => {
  const encerrou = { error: null, assinaturas: 0, agendamentos: 0, envios: 0, planoDado: false };
  const casos: [string, RegExp, Partial<DepsDoApagar>][] = [
    ["falhou", /^Stripe fora\. Nada foi apagado\.$/, { encerrar: async () => ({ error: "Stripe fora" }) }],
    ["falhou", /número oficial do WhatsApp não desligou/, { encerrar: async () => ({ ...encerrou, whatsappSaiu: false }) }],
    ["recusada", /Volte amanhã/, { numeros: async () => [{}] as Awaited<ReturnType<DepsDoApagar["numeros"]>> }],
    ["falhou", /não consegui desligar o Instagram nem os anúncios da Meta/, { soltarParceiros: async () => ({ presos: ["o Instagram", "os anúncios da Meta"], faltaram: [] }) }],
  ];
  for (const [motivo, mensagem, trocas] of casos) {
    const b = bancada();
    const r = await b.apagar(QUEM, trocas);
    assert.ok(!r.ok, String(mensagem));
    assert.equal(r.motivo, motivo);
    assert.match(r.mensagem, mensagem);
    assert.equal(b.passos.some((p) => NADA_SAIU.test(p)), false, String(mensagem));
  }
});

test("quem entrou em outra loja no meio do caminho fica com o login", async () => {
  const b = bancada();
  const r = await b.apagar(QUEM, {
    apagarLogin: async (id) => {
      b.passos.push(`login ${id}`);
      b.estado.logins = []; // a segunda aceitou o convite de outra loja enquanto a primeira saía
    },
  });
  assert.equal(r.ok, true);
  assert.deepEqual(b.passos.filter((p) => p.startsWith("login")), ["login login-1"]);
});

test("parou no meio: diz que parou, não fecha o registro, e tentar de novo continua a mesma exclusão", async (t) => {
  calado(t);
  const b = bancada();
  const r = await b.apagar(QUEM, { apagarArquivos: async () => { throw new Error("Storage fora"); } });
  assert.ok(!r.ok);
  assert.deepEqual([r.motivo, b.estado.fechada], ["falhou", null]);
  assert.match(r.mensagem, /parou no meio.*Storage fora/);
  assert.equal(b.passos.at(-1), "cache pagina-1,pagina-2", "na próxima vez o endereço delas pode já ter saído do banco");

  b.passos.length = 0;
  assert.deepEqual(await b.apagar(), TUDO, "a conta é a de quando começou");
  assert.equal(b.passos.some((p) => p.startsWith("abrir")), false);
  assert.deepEqual(b.estado.fechada, { id: "registro", acessos: 2 });
});

test("a rotina, com a chave ligada: só a loja que o dono encerrou, do dia 87 em diante, e o registro diz que foi ela", async () => {
  const ligada = { chaveLigada: async () => true };
  const encerradaHa = (dias: number, status = "canceled", suspensa = false) =>
    ({ loja: async () => ({ nome: "Loja Exemplo", status, suspensa, encerradaEm: somarDias(AGORA, -dias) }) });
  const b = bancada();
  assert.equal((await b.apagar("rotina", { ...ligada, ...encerradaHa(87) })).ok, true);
  assert.ok(b.passos.includes(`abrir ${somarDias(AGORA, -87).toISOString()} null`), b.passos.join());

  const casos: [string, RegExp, Partial<DepsDoApagar>][] = [
    ["chave desligada", /chave de apagar sem o toque está desligada/, { chaveLigada: async () => false }],
    ["no dia 86", /só sai com o toque/, encerradaHa(86)],
    ["suspensa", /só sai com o toque/, encerradaHa(900, "suspended", true)],
    ["suspensa por nós, e o dono apagou a conta depois", /só sai com o toque/, encerradaHa(900, "canceled", true)],
    ["ativa", /só sai com o toque/, { loja: async () => ({ nome: "Loja Exemplo", status: "active", suspensa: true, encerradaEm: null }) }],
    ["com plano", /plano valendo/, { temPlano: async () => true }],
    ["com assinatura no Stripe", /assinatura no Stripe/, { aindaCobra: async () => true }],
  ];
  for (const [caso, mensagem, trocas] of casos) {
    const parada = bancada();
    const r = await parada.apagar("rotina", { ...ligada, ...encerradaHa(95), ...trocas });
    assert.ok(!r.ok, caso);
    assert.equal(r.motivo, "recusada", caso);
    assert.match(r.mensagem, mensagem, caso);
    assert.deepEqual(parada.passos, [], `${caso}: mexeu em alguma coisa`);
  }
});

test("a rotina confere de novo depois de desligar: a chave, quem encerrou e a data", async () => {
  const velha = { nome: "Loja Exemplo", status: "canceled", suspensa: false, encerradaEm: somarDias(AGORA, -95) };
  const casos: [string, RegExp, Partial<typeof velha>, boolean][] = [
    ["desligaram a chave", /chave de apagar sem o toque está desligada/, {}, false],
    ["nós a suspendemos", /só sai com o toque/, { status: "suspended", suspensa: true }, true],
    ["voltou, e o dono encerrou de novo hoje", /só sai com o toque/, { encerradaEm: AGORA }, true],
  ];
  for (const [caso, mensagem, mudou, chaveDepois] of casos) {
    const b = bancada();
    const desligou = () => b.passos.includes("parceiros");
    const r = await b.apagar("rotina", { chaveLigada: async () => !desligou() || chaveDepois, loja: async () => ({ ...velha, ...(desligou() && mudou) }) });
    assert.ok(!r.ok, caso);
    assert.match(r.mensagem, mensagem, caso);
    assert.equal(b.passos.some((p) => NADA_SAIU.test(p)), false, caso);
  }
});

test("a rotina só termina a exclusão de uma loja que já saiu com a chave ligada", async () => {
  const aberta = { id: "antigo", linhas: { leads: 7 }, arquivos: 0, logins: 0 };
  const parada = bancada({ existe: false, aberta });
  assert.equal((await parada.apagar("rotina", { chaveLigada: async () => false })).ok, false);
  assert.deepEqual(parada.passos, []);
  assert.equal((await bancada({ existe: false, aberta }).apagar("rotina", { chaveLigada: async () => true })).ok, true);
});

test("a loja já tinha saído e só faltava conferir: termina sem pedir nome nem chamar parceiro", async () => {
  const b = bancada({ existe: false, aberta: { id: "antigo", linhas: { leads: 7, organizations: 1, access_records: 4 }, arquivos: 5, logins: 1 } });
  Object.assign(b.estado, { linhas: { group_participants: 2 }, arquivos: 0, logins: [] });
  assert.deepEqual(await b.apagar({ ...QUEM, nome: "" }), { ok: true, linhas: 8, arquivos: 5, logins: 1, faltaram: [] }, "registro de acesso não conta como apagado");
  assert.deepEqual(b.passos, ["arquivos", "linhas group_participants 2", "cache pagina-1,pagina-2", "fechar"]);
  assert.equal(b.estado.fechada?.id, "antigo");
});

test("o que chega no meio também sai, e o que nunca sai é defeito: não fecha", async (t) => {
  calado(t);
  const b = bancada();
  let chegou = false;
  const apagarLinhas: DepsDoApagar["apagarLinhas"] = async (tabela, ...resto) => {
    await b.deps.apagarLinhas(tabela, ...resto);
    if (tabela === "leads" && !chegou) {
      chegou = true;
      b.estado.linhas.orders = 1;
    }
  };
  assert.equal((await b.apagar(QUEM, { apagarLinhas })).ok, true);
  assert.deepEqual(b.passos.filter((p) => p.startsWith("linhas orders")), ["linhas orders 2", "linhas orders 1"]);

  const teimosa = bancada();
  const r = await teimosa.apagar(QUEM, { apagarLinhas: async () => {} });
  assert.ok(!r.ok);
  assert.match(r.mensagem, /ainda há dado em leads, orders, organizations/);
  assert.equal(teimosa.estado.fechada, null);

  const comArquivo = bancada();
  const arquivo = await comArquivo.apagar(QUEM, { apagarArquivos: async () => {} });
  assert.ok(!arquivo.ok);
  assert.match(arquivo.mensagem, /ainda há dado em arquivos/);
  assert.equal(comArquivo.estado.fechada, null);

  const presa = bancada();
  const preso = await presa.apagar(QUEM, { apagarLogin: async () => {} });
  assert.ok(!preso.ok);
  assert.match(preso.mensagem, /login: respondeu que apagou/);
});

test("caiu antes de tirar qualquer dado: diz só o que pode ter mudado", async (t) => {
  calado(t);
  const cai = (oQue: string) => async () => { throw new Error(`${oQue}: fora`); };
  for (const [oQue, mensagem] of [
    // Pode ser uma que já tinha começado a sair: só dá para falar desta vez.
    ["loja", "Nada foi apagado agora."],
    ["conteudo", "Nada foi apagado agora."],
    ["aindaCobra", "Nada foi apagado agora."],
    ["numeros", "Nenhum dado saiu, mas a loja pode já estar encerrada e sem os parceiros. Tente de novo."],
    ["abrirExclusao", "Nenhum dado saiu, mas a loja pode já estar encerrada e sem os parceiros. Tente de novo."],
  ] as const) {
    const b = bancada();
    assert.deepEqual(await b.apagar(QUEM, { [oQue]: cai(oQue) }), { ok: false, motivo: "falhou", mensagem: `${mensagem} (${oQue}: fora)`, faltaram: [] });
    assert.equal(b.passos.some((p) => NADA_SAIU.test(p)), false, oQue);
  }
});

test("cada tabela tem um destino só, e a loja sai por último", () => {
  const todas = [...APAGAR, ...Object.keys(SOZINHAS), ...Object.keys(GUARDAR), ...Object.keys(IMPEDE)];
  assert.deepEqual(todas.filter((t, i) => todas.indexOf(t) !== i), []);
  assert.equal(APAGAR.at(-1), "organizations");
});

test("mesmoNome: o nome inteiro, como a tela mostra", () => {
  assert.equal(mesmoNome("  Loja  da Ana ", "Loja da Ana"), true);
  assert.equal(mesmoNome("Açaí", "Açaí".normalize("NFD")), true);
  for (const errado of ["loja da ana", "Loja da An", "Loja", "", "   "]) assert.equal(mesmoNome(errado, "Loja da Ana"), false, errado);
  assert.equal(mesmoNome("", ""), false);
  assert.equal(mesmoNome(" ", "  "), false);
});

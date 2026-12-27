import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActiveDomain } from "@/lib/stores/custom-domains";
import { verifySiteDomain, type VerifySiteDeps } from "./verify";
import { VercelApiError, type DomainConfig, type ProjectDomain } from "./vercel";

const RAIZ = "loja-exemplo.com.br";
const WWW = `www.${RAIZ}`;
const DOMINIO = { tenantId: "loja-a", hostname: RAIZ, aliasHostname: WWW, verificationToken: "tok", frontPaths: null };
const PRONTO: DomainConfig = { misconfigured: false, ipv4: "203.0.113.7", cname: "alvo.exemplo-dns.com" };

/** Um projeto Vercel de mentira: guarda os hosts e o log do que foi pedido. */
function vercel(o: { txt?: string[]; hosts?: ProjectDomain[]; ativos?: ActiveDomain[]; config?: Record<string, DomainConfig> } = {}) {
  const log: string[] = [];
  const hosts = new Map((o.hosts ?? []).map((h) => [h.name, h]));
  const por = (name: string, redirect: string | null | undefined): ProjectDomain => {
    const d: ProjectDomain = { name, verified: true, verification: [], ...(redirect ? { redirect } : {}) };
    hosts.set(name, d);
    return d;
  };
  const deps: VerifySiteDeps = {
    txtRecords: async (nome) => (log.push(`txt ${nome}`), o.txt ?? ["v=spf1 ~all", "girumo-verify=tok"]),
    activeDomainsAt: async () => o.ativos ?? [],
    getProjectDomain: async (name) => (log.push(`get ${name}`), hosts.get(name) ?? null),
    addProjectDomain: async (name, para) => (log.push(`add ${name} ${para ?? "-"}`), por(name, para)),
    setProjectDomainRedirect: async (name, para) => (log.push(`patch ${name} ${para ?? "-"}`), por(name, para)),
    verifyProjectDomain: async (name) => (log.push(`verify ${name}`), hosts.get(name)!),
    getDomainConfig: async (name) => (log.push(`config ${name}`), o.config?.[name] ?? PRONTO),
  };
  return { log, hosts, deps };
}

test("sem o TXT na raiz não fala com a Vercel", async () => {
  const v = vercel({ txt: ["girumo-verify=de-outra-conta"] });
  assert.deepEqual(await verifySiteDomain(DOMINIO, v.deps), { active: false, problem: "txt", challenges: [] });
  assert.deepEqual(v.log, [`txt _girumo-verify.${RAIZ}`]);
});

test("tudo certo: o principal serve, o par redireciona, ativo", async () => {
  const v = vercel();
  assert.deepEqual(await verifySiteDomain(DOMINIO, v.deps), { active: true });
  assert.deepEqual(v.log.filter((l) => /^(add|patch)/.test(l)), [`add ${RAIZ} -`, `add ${WWW} ${RAIZ}`]);
});

test("com o site da loja na frente a posse basta: sem ela não ativa; com ela, ativa sem tocar na Vercel", async () => {
  const ativo: ActiveDomain = { tenantId: "loja-b", purpose: "site", hostname: RAIZ, aliasHostname: WWW };
  for (const frontPaths of [[], ["/comprar"]]) {
    const domain = { ...DOMINIO, frontPaths };
    const semTxt = vercel({ txt: ["girumo-verify=de-outra-conta"] });
    assert.deepEqual(await verifySiteDomain(domain, semTxt.deps), { active: false, problem: "txt", challenges: [] });
    const v = vercel();
    assert.deepEqual(await verifySiteDomain(domain, v.deps), { active: true });
    const ocupado = vercel({ ativos: [ativo] });
    assert.deepEqual(await verifySiteDomain(domain, ocupado.deps), { active: false, problem: "em-uso", challenges: [] });
    for (const { log } of [semTxt, v, ocupado]) assert.deepEqual(log, [`txt _girumo-verify.${RAIZ}`]);
  }
});

test("quem escolheu o www: ele serve, a raiz redireciona, e a posse é na raiz", async () => {
  const v = vercel();
  const r = await verifySiteDomain({ ...DOMINIO, hostname: WWW, aliasHostname: RAIZ }, v.deps);
  assert.deepEqual(r, { active: true });
  assert.equal(v.log[0], `txt _girumo-verify.${RAIZ}`);
  assert.deepEqual(v.log.filter((l) => l.startsWith("add")), [`add ${WWW} -`, `add ${RAIZ} ${WWW}`]);
});

test("endereço ativo em outro lugar, até o de links da própria loja: em-uso, sem tocar na Vercel", async () => {
  for (const tenantId of ["loja-a", "loja-b"]) {
    const v = vercel({ ativos: [{ tenantId, purpose: "links", hostname: WWW, aliasHostname: null }] });
    assert.deepEqual(await verifySiteDomain(DOMINIO, v.deps), { active: false, problem: "em-uso", challenges: [] });
    assert.equal(v.log.length, 1);
  }
});

test("o par ativado em outro uso durante a verificação não é redirecionado", async () => {
  const v = vercel();
  const ativo: ActiveDomain = { tenantId: "loja-a", purpose: "links", hostname: WWW, aliasHostname: null };
  const r = await verifySiteDomain(DOMINIO, { ...v.deps, activeDomainsAt: async (n) => (n === WWW ? [ativo] : []) });
  assert.equal(!r.active && r.problem, "em-uso");
  assert.ok(!v.log.some((l) => l.includes(WWW)));
});

test("sobra de cadastro antigo com o redirecionamento ao contrário é corrigida, sem laço", async () => {
  const v = vercel({
    hosts: [
      { name: RAIZ, verified: true, verification: [], redirect: WWW },
      { name: WWW, verified: true, verification: [] },
    ],
  });
  assert.deepEqual(await verifySiteDomain(DOMINIO, v.deps), { active: true });
  assert.deepEqual(v.log.filter((l) => /^(add|patch)/.test(l)), [`patch ${RAIZ} -`, `patch ${WWW} ${RAIZ}`]);
});

test("DNS por trocar: diz só o registro que falta, com o valor que a Vercel deu", async () => {
  const falta = (ipv4: string | null, cname: string | null): DomainConfig => ({ misconfigured: true, ipv4, cname });
  const a = { tipo: "A", nome: RAIZ, valor: "203.0.113.7" };
  const cname = { tipo: "CNAME", nome: WWW, valor: "alvo.exemplo-dns.com" };
  const casos = [
    [{ [RAIZ]: falta("203.0.113.7", "x"), [WWW]: falta("x", "alvo.exemplo-dns.com") }, [a, cname]],
    [{ [WWW]: falta("x", "alvo.exemplo-dns.com") }, [cname]],
    [{ [RAIZ]: falta("203.0.113.7", "x") }, [a]],
  ] as const;
  for (const [config, challenges] of casos) {
    for (const d of [DOMINIO, { ...DOMINIO, hostname: WWW, aliasHostname: RAIZ }]) {
      assert.deepEqual(await verifySiteDomain(d, vercel({ config }).deps), { active: false, problem: "dns", challenges });
    }
  }
});

test("Vercel sem o valor do registro: vercel-erro, nunca um registro vazio", async (t) => {
  t.mock.method(console, "error", () => {});
  const v = vercel({ config: { [RAIZ]: { misconfigured: true, ipv4: null, cname: null } } });
  assert.deepEqual(await verifySiteDomain(DOMINIO, v.deps), { active: false, problem: "vercel-erro", challenges: [] });
});

test("desafio da Vercel: um host por vez, e o par só entra depois do principal", async () => {
  const preso = (name: string): ProjectDomain => ({
    name, verified: false, verification: [{ type: "TXT", domain: `_vercel.${RAIZ}`, value: `vc=${name}`, reason: "r" }],
    ...(name === WWW ? { redirect: RAIZ } : {}),
  });
  const v = vercel({ hosts: [preso(RAIZ), preso(WWW)] });
  assert.deepEqual(await verifySiteDomain(DOMINIO, v.deps), {
    active: false,
    problem: "vercel-verificacao",
    challenges: [{ tipo: "TXT", nome: `_vercel.${RAIZ}`, valor: `vc=${RAIZ}` }],
  });
  assert.ok(!v.log.some((l) => l.includes(WWW)));

  const soOPar = vercel({ hosts: [{ name: RAIZ, verified: true, verification: [] }, preso(WWW)] });
  const r = await verifySiteDomain(DOMINIO, soOPar.deps);
  assert.deepEqual(!r.active && r.challenges.map((c) => c.valor), [`vc=${WWW}`]);
});

test("host preso a outro projeto (409): em-uso; outra falha: vercel-erro", async (t) => {
  t.mock.method(console, "error", () => {});
  const com = (e: Error) => ({ ...vercel().deps, addProjectDomain: async () => { throw e; } });
  const preso = await verifySiteDomain(DOMINIO, com(new VercelApiError(409, "domain_already_in_use", "x")));
  assert.equal(!preso.active && preso.problem, "em-uso");
  const caiu = await verifySiteDomain(DOMINIO, com(new Error("rede caiu")));
  assert.equal(!caiu.active && caiu.problem, "vercel-erro");
});

/**
 * Os públicos da Meta pela Zernio, de mentira, no formato do SDK oficial (@zernio/node 0.4.485): a Zernio aceita o pedido, e a
 * Meta o aplica depois (`processar`). Guarda quem está em cada lista, sempre pelo hash, para o teste dizer quem ficou.
 */
import { sha256Hex } from "@/lib/meta/dados-do-cliente";

type Linha = { email?: string; phone?: string };
type Lista = { id: string | null; conta: string; nome: string; dentro: Set<string>; fila: (() => void)[]; apagada: boolean; reconhecidas: number | null };
export type Pedido = { method: string; path: string; query: Record<string, string>; corpo: Record<string, unknown> | null };
type Recusa = { status: number; corpo: Record<string, unknown> };

export const recusaDaMeta = (code: number, error_subcode?: number, status = 400): Recusa => ({
  status, corpo: { error: "mensagem-do-provedor +5511912340001", type: "platform_error", code: "platform_api_error", platform: "meta", platformError: { code, error_subcode, message: "mensagem-do-provedor" } },
});

const HASH = /^[0-9a-f]{64}$/;
const contato = (l: Linha): string => {
  if (l.email !== undefined) return `em:${HASH.test(l.email) ? l.email : sha256Hex(l.email.trim().toLowerCase())}`;
  const v = l.phone ?? "";
  return `ph:${HASH.test(v) ? v : sha256Hex(v.replace(/\D/g, ""))}`;
};

export function zernioFalsa() {
  const listas: Lista[] = [];
  const pedidos: Pedido[] = [];
  const z = {
    listas, pedidos,
    conexoes: [{ id: "con1", sadia: true }], contas: ["act_1", "act_2"],
    /** Fora do ar: nada chega. */
    cai: false,
    /** Chega e faz, e a resposta se perde, no próximo pedido que casar. */
    perde: null as RegExp | null,
    recusa: null as { em: RegExp; r: Recusa } | null,
    /** A Meta não termina de processar. */
    presa: false,
    invalidas: 0,
  };
  const publico = (id: string) => listas.find((l) => l.id === id);
  function responder(p: Pedido): Recusa {
    const chave = `${p.method} ${p.path}`;
    if (z.recusa?.em.test(chave)) return z.recusa.r;
    if (chave === "GET v1/accounts") {
      return { status: 200, corpo: { accounts: z.conexoes.map((c) => ({ _id: c.id, platform: "metaads", profileId: p.query.profileId, isActive: c.sadia })) } };
    }
    if (chave === "GET v1/ads/accounts") return { status: 200, corpo: { accounts: z.contas.map((id) => ({ id, name: "Conta Exemplo", currency: "BRL" })) } };
    if (chave === "GET v1/ads/audiences") {
      return { status: 200, corpo: { audiences: listas.filter((l) => !l.apagada && l.conta === p.query.adAccountId).map((l) => ({ id: l.id, name: l.nome, type: "customer_list", size: 0 })) } };
    }
    if (chave === "POST v1/ads/audiences") {
      const c = p.corpo as { name: string; adAccountId: string };
      const l: Lista = { id: `zer${listas.length + 1}`, conta: c.adAccountId, nome: c.name, dentro: new Set(), fila: [], apagada: false, reconhecidas: null };
      listas.push(l);
      return { status: 201, corpo: { audience: { id: l.id, platformAudienceId: `2300${listas.length}`, name: l.nome, type: "customer_list" } } };
    }
    const [, id, users] = /^v1\/ads\/audiences\/([^/]+)(\/users)?$/.exec(p.path) ?? [];
    const l = publico(id ?? "");
    if (!l) return { status: 404, corpo: { error: "x", code: "audience_not_found" } };
    if (!users) {
      return { status: 200, corpo: {
        audience: { id: l.id, name: l.nome },
        platformData: l.apagada ? null : {
          approximate_count_lower_bound: l.reconhecidas ?? l.dentro.size, operation_status: { code: l.fila.length > 0 ? 441 : 200 }, delivery_status: { code: 200 },
        },
      } };
    }
    if (l.apagada) return recusaDaMeta(100, 33);
    const linhas = (p.corpo as { users: Linha[] }).users;
    if (linhas.length > 10_000) return { status: 400, corpo: { error: "x", code: "invalid_field_value" } };
    const hashes = linhas.map(contato);
    l.fila.push(() => hashes.forEach((h) => (p.method === "DELETE" ? l.dentro.delete(h) : l.dentro.add(h))));
    return { status: 200, corpo: { message: "ok", numReceived: linhas.length, numInvalid: z.invalidas } };
  }
  const fetchImpl = (async (url: URL | string, init: RequestInit) => {
    const u = new URL(url);
    const p: Pedido = { method: init.method ?? "GET", path: u.pathname.replace("/api/", ""), query: Object.fromEntries(u.searchParams), corpo: init.body ? JSON.parse(String(init.body)) : null };
    if (z.cai) throw new Error("fora do ar");
    pedidos.push(p);
    const r = responder(p);
    if (z.perde?.test(`${p.method} ${p.path}`)) {
      z.perde = null;
      throw new Error("a resposta se perdeu");
    }
    return Response.json(r.corpo, { status: r.status });
  }) as unknown as typeof fetch;
  /** A Meta aplica o que aceitou, na ordem. */
  const processar = () => { if (!z.presa) for (const l of listas) for (const f of l.fila.splice(0)) f(); };
  /** Só o que muda alguma coisa lá: `+3` linhas, `-1`, `criar`. */
  const escritas = () => pedidos.flatMap((p) => (p.method === "GET" ? [] : p.path.endsWith("/users") ? [`${p.method === "DELETE" ? "-" : "+"}${(p.corpo as { users: unknown[] }).users.length}`] : [p.method === "POST" ? "criar" : "apagar"]));
  return Object.assign(z, { fetchImpl, processar, escritas });
}
export type ZernioFalsa = ReturnType<typeof zernioFalsa>;

/**
 * Um PostgREST de mentira que guarda o que gravam: insert, upsert, update e delete valem para a leitura seguinte. Para a
 * regra que passa por várias telas e eventos na mesma loja. Só a rede é trocada: a query é a de produção.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before } from "node:test";

import { filtrar, type Linha } from "./postgrest-filtrante";

export type BancoEmMemoria = {
  tabelas: Record<string, Linha[]>;
  /** Toda escrita, na ordem. */
  escritas: { metodo: string; tabela: string; corpo: unknown }[];
  /** Devolve true para o pedido falhar com 500. */
  falhar: ((metodo: string, tabela: string) => boolean) | null;
  /** O que nasce em cada linha nova da tabela. */
  padrao: Record<string, () => Linha>;
  /** Duas linhas que não podem existir juntas (índice único parcial). */
  conflito: Record<string, (a: Linha, b: Linha) => boolean>;
};

export function servirBanco(padrao: BancoEmMemoria["padrao"] = {}, conflito: BancoEmMemoria["conflito"] = {}): BancoEmMemoria {
  const banco: BancoEmMemoria = { tabelas: {}, escritas: [], falhar: null, padrao, conflito };
  let relogio = 0;
  const carimbo = (): string => new Date(Date.now() + ++relogio).toISOString();
  const nova = (tabela: string, linha: Linha): Linha => ({ id: randomUUID(), updated_at: carimbo(), ...padrao[tabela]?.(), ...linha });

  function responder(...pedido: Parameters<typeof fazer>): { status: number; corpo: unknown } {
    try {
      return fazer(...pedido);
    } catch (e) {
      // Sem resposta, o teste ficaria esperando para sempre.
      return { status: 500, corpo: { message: `banco-em-memoria: ${(e as Error).message}` } };
    }
  }

  function fazer(metodo: string, tabela: string, url: URL, corpo: unknown, ignorar: boolean): { status: number; corpo: unknown } {
    if (banco.falhar?.(metodo, tabela)) return { status: 500, corpo: { code: "XX000", message: "banco fora" } };
    const linhas = banco.tabelas[tabela];
    if (!linhas) return { status: 500, corpo: { message: `tabela que o teste não tem: ${metodo} ${tabela}` } };
    if (metodo === "GET" || metodo === "HEAD") return { status: 200, corpo: filtrar(linhas, url) };
    banco.escritas.push({ metodo, tabela, corpo });
    if (metodo === "POST") {
      const chave = url.searchParams.get("on_conflict");
      const saida: Linha[] = [];
      for (const linha of [corpo].flat() as Linha[]) {
        const atual = chave ? linhas.find((l) => l[chave] === linha[chave]) : undefined;
        if (atual && ignorar) continue;
        if (atual) {
          saida.push(Object.assign(atual, linha, { updated_at: carimbo() }));
          continue;
        }
        const criada = nova(tabela, linha);
        if (linhas.some((l) => banco.conflito[tabela]?.(l, criada))) return { status: 409, corpo: { code: "23505", message: "duplicate key" } };
        linhas.push(criada);
        saida.push(criada);
      }
      return { status: 201, corpo: saida };
    }
    const alvo = filtrar(linhas, url);
    if (metodo === "PATCH") for (const l of alvo) Object.assign(l, corpo, { updated_at: carimbo() });
    if (metodo === "DELETE") banco.tabelas[tabela] = linhas.filter((l) => !alvo.includes(l));
    return { status: 200, corpo: alvo };
  }

  const servidor = createServer((req, res) => {
    let bruto = "";
    req.on("data", (parte: Buffer) => (bruto += parte));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://banco.falso");
      const login = /^\/auth\/v1\/admin\/users\/(.+)$/.exec(url.pathname);
      const { status, corpo } = login
        ? { status: 200, corpo: banco.tabelas["auth.users"]?.find((u) => u.id === login[1]) ?? {} }
        : responder(req.method ?? "", url.pathname.replace("/rest/v1/", ""), url, bruto ? JSON.parse(bruto) : undefined, String(req.headers.prefer).includes("ignore-duplicates"));
      const umSo = Array.isArray(corpo) && String(req.headers.accept).includes("vnd.pgrst.object");
      res.setHeader("Content-Type", "application/json");
      res.statusCode = umSo && corpo.length !== 1 ? 406 : status;
      res.end(JSON.stringify(umSo ? (corpo.length === 1 ? corpo[0] : { code: "PGRST116", message: "linhas demais ou de menos" }) : corpo));
    });
  });
  before(async () => {
    await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
    process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  });
  after(() => void servidor.close());
  return banco;
}

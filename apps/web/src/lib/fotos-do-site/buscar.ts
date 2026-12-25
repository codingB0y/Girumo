import "server-only";
import { lookup } from "node:dns/promises";
import type { ClientRequest, IncomingMessage } from "node:http";
import { request } from "node:https";
import type { LookupFunction } from "node:net";

import { EXT_MIME } from "@/lib/media-mime";

import { ipPublico } from "./endereco";

type Endereco = { address: string; family: number };

export type DepsDeBusca = {
  resolver: (host: string) => Promise<Endereco[]>;
  pedir: typeof request;
  porta: number;
  publico: (ip: string) => boolean;
};

export type Busca = { ok: true; bytes: Buffer } | { ok: false; erro: string; repetir: boolean };

const PRAZO_MS = 20_000;
const STATUS_PASSAGEIRO = new Set([408, 425, 429]);

const falha = (erro: string, repetir: boolean): Busca => ({ ok: false, erro, repetir });

/**
 * Baixa uma foto de um endereço já conferido, com um prazo só para DNS, conexão e corpo. A conexão usa exatamente os IPs
 * que foram conferidos (um segundo DNS poderia responder outro), e redirecionamento nunca é seguido. O erro é um código:
 * não leva endereço nem mensagem.
 */
export function buscarFoto(
  url: URL,
  { tetoBytes, ext, prazoMs = PRAZO_MS }: { tetoBytes: number; ext: string; prazoMs?: number },
  deps: Partial<DepsDeBusca> = {},
): Promise<Busca> {
  const {
    resolver = (host: string) => lookup(host, { all: true, verbatim: true }),
    pedir = request,
    porta = 443,
    publico = ipPublico,
  } = deps;

  return new Promise((entregar) => {
    let feito = false;
    let pedido: ClientRequest | undefined;
    // O `dns.lookup` não se cancela: o prazo corre por fora, e a resposta atrasada é ignorada.
    const prazo = setTimeout(() => acabar(falha("demora", true)), prazoMs);
    function acabar(resultado: Busca) {
      if (feito) return;
      feito = true;
      clearTimeout(prazo);
      pedido?.destroy();
      entregar(resultado);
    }
    const caiu = () => acabar(falha("conexao", true));
    let respondeu = false;

    function receber(res: IncomingMessage) {
      respondeu = true;
      res.on("error", caiu);
      res.on("aborted", caiu);
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) return acabar(falha("redirecionamento", false));
      if (status !== 200) return acabar(falha(`http_${status}`, STATUS_PASSAGEIRO.has(status) || status >= 500));
      if (Number(res.headers["content-length"] ?? 0) > tetoBytes) return acabar(falha("grande_demais", false));
      // Um buffer só, do tamanho do teto: guardar os pedaços deixaria um site que manda de byte em byte gastar gigabytes.
      const corpo = Buffer.allocUnsafe(tetoBytes);
      let total = 0;
      res.on("data", (parte: Buffer) => {
        if (feito) return;
        if (total + parte.length > tetoBytes) return acabar(falha("grande_demais", false));
        total += parte.copy(corpo, total);
      });
      res.on("end", () => (res.complete ? acabar({ ok: true, bytes: Buffer.from(corpo.subarray(0, total)) }) : caiu()));
    }

    function conectar(enderecos: Endereco[]) {
      const conferidos: LookupFunction = (_host, opcoes, responder) => {
        if (opcoes.all) responder(null, enderecos);
        else responder(null, enderecos[0].address, enderecos[0].family);
      };
      try {
        pedido = pedir(
          {
            host: url.hostname,
            servername: url.hostname,
            port: porta,
            path: `${url.pathname}${url.search}`,
            method: "GET",
            headers: { accept: `${EXT_MIME[ext]}, */*;q=0.1`, "accept-encoding": "identity" },
            agent: false,
            lookup: conferidos,
          },
          receber,
        );
        pedido.on("error", caiu);
        pedido.on("close", () => {
          if (!respondeu) caiu();
        });
        pedido.end();
      } catch {
        caiu();
      }
    }

    resolver(url.hostname).then(
      (enderecos) => {
        if (feito) return;
        if (enderecos.length === 0) return acabar(falha("dns", true));
        if (!enderecos.every((e) => publico(e.address))) return acabar(falha("host_interno", false));
        conectar(enderecos);
      },
      () => acabar(falha("dns", true)),
    );
  });
}

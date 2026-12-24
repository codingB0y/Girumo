"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { BuscaDePessoas, PessoaNaLista, RespostaDePessoas } from "@/lib/jornada/pessoas";
import { ehRespostaDePessoas, juntarPessoas } from "@/lib/jornada/tela-clientes";
import { mensagemDoErro } from "@/lib/jornada/tela-funil";

/** A loja desligou a Jornada com a tela aberta. */
export const jornadaDesligada = (status: number, corpo: unknown): boolean =>
  status === 403 && (corpo as { code?: unknown } | null)?.code === "jornada_desligada";

export type Falha = { mensagem: string | null; desligada: boolean };

/** A busca vai no corpo: nome e telefone não andam em endereço. */
export async function buscarPessoas(corpo: BuscaDePessoas | Pick<BuscaDePessoas, "q" | "limite">): Promise<RespostaDePessoas | Falha> {
  try {
    const r = await fetch("/api/jornada/pessoas", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    const lido: unknown = await r.json().catch(() => null);
    if (r.ok && ehRespostaDePessoas(lido)) return lido;
    return { mensagem: mensagemDoErro(r.status, lido), desligada: jornadaDesligada(r.status, lido) };
  } catch {
    return { mensagem: null, desligada: false };
  }
}

type Carregada = { pedido: string; pessoas: PessoaNaLista[]; proxima: string | null };

/**
 * A lista, um pedido por vez. `pedido` é o corpo em JSON (sem `depois`): muda com período, funil, filtro e busca.
 * Só a resposta do pedido mais novo escreve na tela, e a anterior continua desenhada enquanto a nova não chega.
 */
export function usePessoas(pedido: string, versao: number, aoDesligar: () => void) {
  const [dados, setDados] = useState<Carregada | null>(null);
  const [estado, setEstado] = useState<"carregando" | "ok" | "erro">("carregando");
  const [erro, setErro] = useState<string | null>(null);
  const [mais, setMais] = useState({ carregando: false, erro: false });
  const vez = useRef(0);
  const pedindoMais = useRef(false);

  const carregar = useCallback(() => {
    const esta = ++vez.current;
    pedindoMais.current = false;
    setMais({ carregando: false, erro: false });
    setEstado("carregando");
    void buscarPessoas(JSON.parse(pedido) as BuscaDePessoas).then((r) => {
      if (esta !== vez.current) return;
      if ("pessoas" in r) {
        setDados({ pedido, pessoas: r.pessoas, proxima: r.proxima });
        setEstado("ok");
        return;
      }
      if (r.desligada) return aoDesligar();
      setErro(r.mensagem);
      setEstado("erro");
    });
  }, [pedido, aoDesligar]);

  useEffect(() => {
    carregar();
  }, [carregar, versao]);

  const carregarMais = useCallback(() => {
    if (pedindoMais.current || !dados?.proxima || dados.pedido !== pedido) return;
    const esta = vez.current;
    pedindoMais.current = true;
    setMais({ carregando: true, erro: false });
    void buscarPessoas({ ...(JSON.parse(pedido) as BuscaDePessoas), depois: dados.proxima }).then((r) => {
      if (esta !== vez.current) return;
      pedindoMais.current = false;
      if (!("pessoas" in r)) {
        if (r.desligada) return aoDesligar();
        setMais({ carregando: false, erro: true });
        return;
      }
      setMais({ carregando: false, erro: false });
      setDados({ pedido, pessoas: juntarPessoas(dados.pessoas, r.pessoas), proxima: r.proxima });
    });
  }, [dados, pedido, aoDesligar]);

  return {
    /** O pedido das pessoas na tela, que pode ainda não ser o de agora. */
    pedidoNaTela: dados?.pedido ?? null,
    pessoas: dados?.pessoas ?? [],
    temMais: Boolean(dados?.proxima),
    estado,
    erro,
    carregandoMais: mais.carregando,
    erroAoCarregarMais: mais.erro,
    carregarMais,
    carregar,
  };
}

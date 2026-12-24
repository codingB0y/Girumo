"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { FichaDaPessoa } from "@/lib/jornada/pessoas";
import { ehRespostaDaFicha } from "@/lib/jornada/tela-clientes";

import { jornadaDesligada } from "./use-pessoas";

export type LeituraDaFicha =
  | { ficha: FichaDaPessoa }
  | { falha: "nao_achei" | "erro" | "desligada" };

export async function lerFichaDaRota(id: string): Promise<LeituraDaFicha> {
  try {
    const r = await fetch(`/api/jornada/pessoas/${id}`, { cache: "no-store" });
    const corpo: unknown = await r.json().catch(() => null);
    if (r.ok && ehRespostaDaFicha(corpo)) return { ficha: corpo.pessoa };
    if (r.status === 404) return { falha: "nao_achei" };
    return { falha: jornadaDesligada(r.status, corpo) ? "desligada" : "erro" };
  } catch {
    return { falha: "erro" };
  }
}

type Estado = { id: string } & ({ carga: "ok"; ficha: FichaDaPessoa } | { carga: "erro" | "nao_achei" });

/**
 * A ficha de quem está aberta. Só a resposta do pedido mais novo escreve. `aoTrocarId` avisa quando o servidor devolve
 * outra pessoa (a que foi unida abre a que ficou).
 */
export function useFicha(pessoa: string | null, aoTrocarId: (id: string) => void, aoDesligar: () => void) {
  const [estado, setEstado] = useState<Estado | null>(null);
  const vez = useRef(0);
  /** Quem já foi pedida: trocar o endereço para o id devolvido não pede de novo. */
  const pedida = useRef<string | null>(null);

  const carregar = useCallback(
    async (id: string): Promise<boolean> => {
      const esta = ++vez.current;
      pedida.current = id;
      const lido = await lerFichaDaRota(id);
      if (esta !== vez.current) return false;
      if ("ficha" in lido) {
        pedida.current = lido.ficha.id;
        setEstado({ id: lido.ficha.id, carga: "ok", ficha: lido.ficha });
        if (lido.ficha.id !== id) aoTrocarId(lido.ficha.id);
        return true;
      }
      if (lido.falha === "desligada") aoDesligar();
      // Recarga que falhou não apaga a ficha que já está na tela.
      else setEstado((antes) => (antes?.id === id && antes.carga === "ok" && lido.falha === "erro" ? antes : { id, carga: lido.falha as "erro" | "nao_achei" }));
      return false;
    },
    [aoTrocarId, aoDesligar],
  );

  useEffect(() => {
    if (pessoa === null) {
      vez.current++;
      pedida.current = null;
      setEstado(null);
    } else if (pedida.current !== pessoa) {
      void carregar(pessoa);
    }
  }, [pessoa, carregar]);

  /** Quem está aberta agora: uma ação que demorou ainda carrega a de quando começou. */
  const aberta = useRef(pessoa);
  useEffect(() => {
    aberta.current = pessoa;
  }, [pessoa]);

  const atual = estado && estado.id === pessoa ? estado : null;
  const tentarDeNovo = useCallback(() => {
    if (!pessoa) return;
    setEstado(null);
    void carregar(pessoa);
  }, [pessoa, carregar]);
  /** Para quem já não está aberta não há o que atualizar: responde `true` sem pedir nada. */
  const recarregar = useCallback(
    () => (pessoa && pessoa === aberta.current ? carregar(pessoa) : Promise.resolve(true)),
    [pessoa, carregar],
  );

  return { atual, tentarDeNovo, recarregar };
}

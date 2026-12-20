"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { numerosValidos, type Dias, type Numeros } from "@/lib/ig/numeros";
import { buscar } from "@/lib/painel/carregar";
import type { Carga } from "@/lib/painel/types";

/** Só busca com o fluxo publicado: antes disso ninguém passou por ele. */
export function useNumeros(id: string, publicado: boolean) {
  const [dias, setDias] = useState<Dias>(30);
  const [numeros, setNumeros] = useState<Numeros | null>(null);
  const [carga, setCarga] = useState<Carga>("carregando");
  const vez = useRef(0);

  const carregar = useCallback(() => {
    // A resposta do período anterior pode chegar depois: só a última busca escreve na tela.
    const minha = ++vez.current;
    const seFor = <T,>(fn: (v: T) => void) => (v: T) => { if (vez.current === minha) fn(v); };
    void buscar(`/api/ig/flows/${id}/numeros?dias=${dias}`, numerosValidos, seFor(setNumeros), seFor(setCarga));
  }, [id, dias]);

  useEffect(() => {
    if (publicado) carregar();
  }, [publicado, carregar]);

  // Com falha na troca de período, o número velho não fica com a etiqueta do período novo.
  return { dias, setDias, carga, numeros: carga === "ok" ? numeros : null, carregar };
}

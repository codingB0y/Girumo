"use client";

import { useCallback, useEffect, useState } from "react";

import { perguntarEstado, type EstadoDaTela } from "@/lib/jornada/estado-da-tela";

/** A loja tem a Jornada? `estado` é `null` enquanto pergunta. Sem resposta vale desligada: a tela fica a de sempre. */
export function useJornada() {
  const [resposta, setResposta] = useState<{ estado: EstadoDaTela; falhou: boolean } | null>(null);
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let cancelado = false;
    void perguntarEstado().then((r) => {
      if (!cancelado) setResposta(r);
    });
    return () => {
      cancelado = true;
    };
  }, [vez]);
  const falhou = resposta?.falhou === true;
  /** Só quando a pergunta falhou: loja que respondeu não volta ao esqueleto. */
  const perguntarDeNovo = useCallback(() => {
    if (!falhou) return;
    setResposta(null);
    setVez((v) => v + 1);
  }, [falhou]);
  return { estado: resposta?.estado ?? null, falhou, perguntarDeNovo };
}

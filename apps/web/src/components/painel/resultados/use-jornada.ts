"use client";

import { useEffect, useState } from "react";

import { ehEstadoDaJornada, type EstadoDaTela } from "@/lib/jornada/tela-funil";
import { buscar } from "@/lib/painel/carregar";

/** A loja tem a Jornada? `null` enquanto pergunta. Sem resposta vale desligada: a tela fica a de sempre. */
export function useJornada(): EstadoDaTela | null {
  const [estado, setEstado] = useState<EstadoDaTela | null>(null);
  useEffect(() => {
    void buscar("/api/jornada/status", ehEstadoDaJornada, setEstado, (carga) => {
      if (carga === "erro") setEstado({ enabled: false });
    });
  }, []);
  return estado;
}

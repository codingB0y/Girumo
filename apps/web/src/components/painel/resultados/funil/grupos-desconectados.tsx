"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";

import { quandoFoi } from "@/lib/jornada/fonte-parada";
import type { LinhaDaFonte } from "@/lib/jornada/fontes";

/** Só desenha: a faixa do funil Grupo VIP quando o WhatsApp dos grupos está desconectado. */
export function FaixaDosGrupos({ desde }: { desde: string | null }) {
  return (
    <div role="status" className="pn-aviso flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[var(--radius-control)] px-4 py-2">
      <p className="text-15">
        O WhatsApp dos grupos está desconectado. As entradas nos grupos não são contadas
        {desde ? ` desde ${quandoFoi(desde)}` : ""}.
      </p>
      <Link href="/painel/conectar" className="inline-flex min-h-11 items-center font-semibold underline">
        Conectar de novo
      </Link>
    </div>
  );
}

/** Lê a mesma linha "Grupos" da tela Rastreamento. Falhou a leitura: sem faixa. */
export function GruposDesconectados() {
  const [grupos, setGrupos] = useState<LinhaDaFonte | null>(null);
  useEffect(() => {
    const cancelar = new AbortController();
    void fetch("/api/jornada/fontes", { cache: "no-store", signal: cancelar.signal })
      .then(async (r) => {
        const corpo = (await r.json()) as { fontes?: LinhaDaFonte[] };
        setGrupos(corpo.fontes?.find((f) => f.id === "grupos") ?? null);
      })
      .catch(() => {});
    return () => cancelar.abort();
  }, []);
  return grupos?.situacao === "parada" ? <FaixaDosGrupos desde={grupos.sinalEm} /> : null;
}

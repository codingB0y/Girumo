"use client";

import React, { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Check, Copy } from "lucide-react";

import { cn } from "@/lib/utils";

import { BOTAO, CARTAO } from "../funil/alternar";

export const TITULO = "font-brand text-16 font-bold text-volt-950";
export const AJUDA = "text-13 text-slate-600";
export const CAMPO =
  "min-h-11 w-full rounded-lg border border-line-200 bg-paper-0 px-3 text-15 text-volt-950 placeholder:text-slate-600 focus-visible:outline-2 focus-visible:outline-cobalt-500";
export const PRINCIPAL =
  "inline-flex min-h-11 items-center rounded-lg bg-volt-950 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-volt-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500 disabled:opacity-60";
export const VALE_NO_SITE = "Salvo. Os sites passam a ver a mudança em até 10 minutos.";

export function Cartao({ titulo, ajuda, children, className }: { titulo: string; ajuda?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={titulo} className={cn(CARTAO, "min-w-0 space-y-3 p-4 sm:p-5", className)}>
      <div>
        <h2 className={TITULO}>{titulo}</h2>
        {ajuda && <p className={cn(AJUDA, "mt-0.5")}>{ajuda}</p>}
      </div>
      {children}
    </section>
  );
}

export type Leitura<T> = { dados: T | null; falhou: boolean; carregar: () => void; trocar: (dados: T) => void };

/** Uma rota por bloco: a falha de uma não apaga as outras. Só a resposta do último pedido escreve. */
export function useLeitura<T>(url: string, valido: (v: unknown) => v is T): Leitura<T> {
  const [dados, setDados] = useState<T | null>(null);
  const [falhou, setFalhou] = useState(false);
  const ultima = useRef(0);
  const carregar = useCallback(() => {
    const esta = ++ultima.current;
    setFalhou(false);
    void fetch(url, { cache: "no-store" })
      .then(async (r) => {
        const corpo: unknown = await r.json();
        if (!r.ok || !valido(corpo)) throw new Error("resposta");
        if (esta === ultima.current) setDados(corpo);
      })
      .catch(() => {
        if (esta === ultima.current) setFalhou(true);
      });
  }, [url, valido]);
  useEffect(() => {
    carregar();
  }, [carregar]);
  return { dados, falhou, carregar, trocar: setDados };
}

export type Gravado = { ok: true; corpo: unknown } | { ok: false; erro: string };

export async function gravar(url: string, corpo: unknown): Promise<Gravado> {
  try {
    const r = await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    const lido = (await r.json().catch(() => null)) as { error?: unknown } | null;
    if (r.ok) return { ok: true, corpo: lido };
    return { ok: false, erro: typeof lido?.error === "string" ? lido.error : "Não deu para salvar. Tente de novo." };
  } catch {
    return { ok: false, erro: "Sem conexão. Tente de novo." };
  }
}

export type Recado = { erro: boolean; texto: string } | null;

export function Aviso({ recado }: { recado: Recado }) {
  if (!recado) return null;
  return (
    <p role={recado.erro ? "alert" : "status"} className={cn("text-13", recado.erro ? "text-danger-700" : "text-success-700")}>
      {recado.texto}
    </p>
  );
}

export function Copiar({ valor, rotulo }: { valor: string; rotulo: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    } catch {
      // Sem área de transferência, o texto continua na tela para copiar à mão.
    }
  }
  return (
    <button type="button" onClick={copiar} aria-label={rotulo} className={cn(BOTAO, "gap-2 text-13")}>
      {copiado ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
      {copiado ? "Copiado" : "Copiar"}
    </button>
  );
}

export const CODIGO = "font-data block whitespace-pre-wrap break-all rounded-lg border border-line-200 bg-canvas-100 p-3 text-12 text-volt-950";

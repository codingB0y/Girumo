"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { DnsRecord } from "@/lib/custom-domains/hostname";

/** O que os dois cartões de domínio (o de links e o do site) têm em comum. */

export const INPUT =
  "min-h-11 w-full rounded-[var(--radius-control)] border border-line-200 bg-paper-0 px-4 text-15 text-volt-950 outline-none transition-colors placeholder:text-slate-600 focus:border-cobalt-500";
export const PRIMARIO =
  "inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] px-4 text-15 font-semibold text-paper-0 transition-colors";
export const SECUNDARIO =
  "inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-line-200 px-4 text-15 font-semibold text-volt-950 transition-colors hover:bg-canvas-100";

export async function erroDa(res: Response): Promise<string> {
  const corpo = (await res.json().catch(() => ({}))) as { error?: string };
  return corpo.error || "Não deu certo. Tente de novo.";
}

/** Valor de registro DNS com botão de copiar (o `CopyLink` prefixaria https://). */
function Copiavel({ valor, rotulo }: { valor: string; rotulo: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    } catch {
      /* clipboard indisponível — o valor continua na tela para copiar à mão */
    }
  }
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="font-data min-w-0 break-all text-13 text-volt-950">{valor}</span>
      <button
        type="button"
        onClick={copiar}
        aria-label={`Copiar ${rotulo}`}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-600 transition hover:bg-cobalt-500/10 hover:text-cobalt-700"
      >
        {copiado ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
      </button>
    </span>
  );
}

export function Registros({ registros }: { registros: DnsRecord[] }) {
  return (
    <table className="mt-4 w-full table-fixed border-collapse text-left">
      <thead>
        <tr className="text-12 text-slate-600">
          <th scope="col" className="w-20 pb-2 font-normal">Tipo</th>
          <th scope="col" className="pb-2 font-normal">Nome</th>
          <th scope="col" className="pb-2 font-normal">Valor</th>
        </tr>
      </thead>
      <tbody>
        {registros.map((r) => (
          <tr key={`${r.tipo}-${r.nome}-${r.valor}`} className="border-t border-line-200 align-top">
            <td className="font-data py-3 text-13 text-volt-950">{r.tipo}</td>
            <td className="py-3 pr-3"><Copiavel valor={r.nome} rotulo={`nome do registro ${r.tipo}`} /></td>
            <td className="py-3"><Copiavel valor={r.valor} rotulo={`valor do registro ${r.tipo}`} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

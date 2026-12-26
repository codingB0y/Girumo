"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useCasca } from "@/components/painel/casca-context";
import { useRecarga } from "@/components/painel/home/ao-vivo/use-recarga";
import { AVISO_DE_ABERTURA, O_QUE_VAI_FAZER, TITULO } from "./ativar-conteudo";

const ESPERA_MS = 3_000;
/** Depois disso, a espera pelo webhook ganha o aviso de que está demorando (a busca continua). */
const ESPERA_LONGA_MS = 90_000;

/**
 * Loja sem o Recuperar: a venda está fechada, então a tela só avisa que ele ainda não está
 * pronto. Quem volta do pagamento (`?assinado=1`) espera o webhook do Stripe liberar: a
 * tela pergunta o status de novo até ligar.
 */
export function AtivarRecuperar() {
  const assinado = useSearchParams().get("assinado") === "1";
  const { recarregarRecuperar } = useCasca();
  const idTitulo = useId();
  const [demorando, setDemorando] = useState(false);

  useRecarga(recarregarRecuperar, ESPERA_MS, assinado);
  useEffect(() => {
    if (!assinado) return;
    const t = setTimeout(() => setDemorando(true), ESPERA_LONGA_MS);
    return () => {
      clearTimeout(t);
      setDemorando(false);
    };
  }, [assinado]);

  return (
    <div className="px-5 py-6 lg:px-8">
      <section aria-labelledby={idTitulo} className="pn-card flex flex-col gap-3 rounded-[var(--radius-porta)] p-6 lg:p-7">
        <h1 id={idTitulo} className="max-w-[620px] font-brand text-28 font-extrabold tracking-[-0.02em] text-volt-950 lg:text-32">
          {TITULO}
        </h1>
        <p className="max-w-[620px] text-15 text-slate-600">{O_QUE_VAI_FAZER}</p>
        {assinado ? (
          // O aviso de demora entra dentro da mesma região viva: um role="status" novo, já com
          // texto, não seria anunciado.
          <div role="status" className="space-y-1 text-sm text-volt-950">
            <p className="font-medium">Pagamento recebido. Liberando o Recuperar da loja…</p>
            {demorando && <p>Está demorando mais que o normal. Se você pagou, fale com a Girumo.</p>}
          </div>
        ) : (
          <p className="text-15 font-semibold text-volt-950">{AVISO_DE_ABERTURA}</p>
        )}
      </section>
    </div>
  );
}

import Link from "next/link";
import React from "react";

import { setupDeadline } from "@/lib/billing/setup-order-rule";
import { ITENS_DA_MONTAGEM, type ItemDaMontagem } from "@/lib/montagem/itens";

const ESTADO = {
  pronto: { chip: "Pronto", classe: "text-success-700" },
  falta: { chip: "Falta", classe: "text-slate-600" },
  sem_leitura: { chip: "Sem leitura", classe: "text-danger-700" },
} as const;

/** A lista que a dona confere antes do ok. */
export function TelaDaMontagem({ venceEm, itens, ok }: { venceEm: string; itens: readonly ItemDaMontagem[]; ok?: React.ReactNode }) {
  const prazo = setupDeadline(venceEm);
  const prontos = itens.filter((i) => i.estado === "pronto").length;
  return (
    <div data-testid="montagem" className="mx-auto max-w-[760px] space-y-6 px-4 py-6 sm:px-8 lg:py-8">
      <header>
        <h1 className="font-display text-2xl font-extrabold text-volt-950">Sua loja montada</h1>
        <p className="mt-2 text-15 text-slate-600">
          {prontos === itens.length ? "Está tudo pronto." : `${prontos} de ${itens.length} prontos.`} Abra cada linha e confira com calma.
        </p>
      </header>

      <ul className="pn-card divide-y divide-line-200 rounded-[var(--radius-control)]" aria-label="O que está montado">
        {ITENS_DA_MONTAGEM.map((item) => {
          const estado = itens.find((i) => i.id === item.id)?.estado ?? "sem_leitura";
          return (
            <li key={item.id}>
              <Link href={item.ver} className="flex min-h-14 items-center justify-between gap-4 px-4 py-3 hover:bg-canvas-100">
                <span className="min-w-0">
                  <span className="block text-15 font-semibold text-volt-950">{item.titulo}</span>
                  <span className="block text-13 text-slate-600">
                    {estado === "sem_leitura" ? "Não deu para conferir agora. Atualize a página." : item[estado]}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className={`pn-chip ${ESTADO[estado].classe}`}>{ESTADO[estado].chip}</span>
                  <span className="text-13 text-cobalt-500">Ver</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <section className="pn-card rounded-[var(--radius-control)] p-5" aria-label="Seu ok">
        <h2 className="text-15 font-semibold text-volt-950">Você tem até {prazo} para dar o ok</h2>
        <p className="mt-1 text-15 text-slate-600">
          A primeira cobrança só vem depois que você conferir a lista e der o seu ok. Sem ok até {prazo}, acabou, sem cobrança.
        </p>
        {ok}
      </section>
    </div>
  );
}

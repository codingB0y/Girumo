"use client";

import { useRouter } from "next/navigation";
import React, { useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { reprocessarTudo } from "@/lib/jornada/reprocessar-admin";

import { AVISO_DE_TIRAR_A_META } from "./tenant-meta-ads";

/** Liga e desliga a Jornada por loja. `enabled === null`: a leitura falhou. `situacao`, dos 90 dias de antes: idem. */
export function TenantJornada({ tenantId, enabled, situacao }: { tenantId: string; enabled: boolean | null; situacao: string | null }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [rodando, setRodando] = useState(false);
  const [feito, setFeito] = useState<{ ok: boolean; texto: string } | null>(null);
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();

  async function reprocessar() {
    setRodando(true);
    setFeito(null);
    setFeito(await reprocessarTudo(tenantId));
    setRodando(false);
    router.refresh();
  }

  async function alternar() {
    if (enabled === null) return;
    if (
      enabled &&
      !(await pedirConfirmacao({
        titulo: "Desligar a Jornada",
        texto: `Desligar a Jornada desconecta os anúncios da Meta. ${AVISO_DE_TIRAR_A_META}`,
        rotulo: "Desligar e desconectar",
        destrutivo: true,
      }))
    ) {
      return;
    }
    setLoading(true);
    setErro(null);
    try {
      const r = await fetch(`/api/admin/tenants/${tenantId}/jornada`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !enabled }),
      });
      const corpo = (await r.json().catch(() => null)) as { error?: string } | null;
      if (!r.ok) {
        setErro(corpo?.error ?? "Não deu certo. Tente de novo.");
        return;
      }
      router.refresh();
    } catch {
      setErro("Sem conexão. Tente de novo.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="pn-card p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-15 font-semibold">Jornada</h2>
          <p className="mt-1 text-13 text-neutral-600">
            Mede de onde vem cada visita nos sites e páginas da loja. Ligar ou desligar leva até dez minutos para valer; ao desligar, nada mais é medido e o que já foi medido fica guardado.
          </p>
          {enabled === null && <p className="mt-2 text-13 text-danger-700">Não deu para ler o estado.</p>}
          {erro && (
            <p role="alert" className="mt-2 text-13 text-danger-700">
              {erro}
            </p>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled === true}
          aria-label="Jornada ligada"
          disabled={enabled === null || loading}
          onClick={alternar}
          className="pn-interruptor shrink-0"
        >
          <span className="pn-interruptor__bolinha" />
        </button>
      </div>
      {enabled === true && (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line-200 pt-3">
          <button
            type="button"
            disabled={rodando}
            onClick={reprocessar}
            className="inline-flex min-h-11 items-center rounded-[var(--radius-control)] border border-line-200 px-4 text-15 font-semibold disabled:opacity-60"
          >
            {rodando ? "Refazendo" : "Refazer os 90 dias"}
          </button>
          <p className="text-13 text-neutral-600">Os 90 dias de antes entram sozinhos logo depois de ligar.</p>
          {situacao && <p className="w-full text-13 text-neutral-600">{situacao}</p>}
          {feito && (
            <p role={feito.ok ? "status" : "alert"} className={feito.ok ? "w-full text-13 text-success-700" : "w-full text-13 text-danger-700"}>
              {feito.texto}
            </p>
          )}
        </div>
      )}
      {folhaDeConfirmacao}
    </section>
  );
}

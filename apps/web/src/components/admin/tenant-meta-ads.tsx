"use client";

import { useRouter } from "next/navigation";
import React, { useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";

/** O que desligar a Meta deixa para trás. A Jornada usa o mesmo, porque desligá-la também desconecta. */
export const AVISO_DE_TIRAR_A_META =
  "A conexão da loja é apagada. As listas de públicos que já estão na Meta continuam lá, e não conseguimos mais tirar ninguém delas. Se a loja não quiser isso, precisa apagá-las antes no Gerenciador de Anúncios, em Públicos.";

/** Libera a conexão de anúncios da Meta por loja (só com a Jornada ligada). `enabled === null`: a leitura falhou. */
export function TenantMetaAds({ tenantId, enabled }: { tenantId: string; enabled: boolean | null }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();

  async function alternar() {
    if (enabled === null) return;
    // Tirar desconecta, e o admin não vê as listas da loja: o aviso vai sempre.
    if (
      enabled &&
      !(await pedirConfirmacao({
        titulo: "Tirar os anúncios da Meta",
        texto: AVISO_DE_TIRAR_A_META,
        rotulo: "Desconectar",
        destrutivo: true,
      }))
    ) {
      return;
    }
    setLoading(true);
    setErro(null);
    try {
      const r = await fetch(`/api/admin/tenants/${tenantId}/meta-ads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !enabled }),
      });
      const corpo = (await r.json().catch(() => null)) as { error?: string; desconectou?: boolean } | null;
      if (!r.ok) {
        setErro(corpo?.error ?? "Não deu certo. Tente de novo.");
        return;
      }
      if (corpo?.desconectou === false) {
        setErro("A liberação saiu, mas a conexão não foi apagada no serviço de anúncios. Ligue e desligue de novo.");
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
          <h2 className="text-15 font-semibold">Anúncios da Meta</h2>
          <p className="mt-1 text-13 text-neutral-600">
            Deixa a loja conectar os anúncios da Meta, só para leitura do gasto. Cada conexão custa para a Girumo. Precisa da Jornada ligada; desligar apaga a conexão e o gasto já lido fica guardado.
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
          aria-label="Anúncios da Meta liberados"
          disabled={enabled === null || loading}
          onClick={alternar}
          className="pn-interruptor shrink-0"
        >
          <span className="pn-interruptor__bolinha" />
        </button>
      </div>
      {folhaDeConfirmacao}
    </section>
  );
}

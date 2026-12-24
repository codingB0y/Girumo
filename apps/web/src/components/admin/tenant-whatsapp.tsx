"use client";

import { useRouter } from "next/navigation";
import React, { useState } from "react";

/** Libera o WhatsApp do atendimento pela API oficial, por loja (só com a Jornada ligada). `enabled === null`: a leitura falhou. */
export function TenantWhatsapp({ tenantId, enabled }: { tenantId: string; enabled: boolean | null }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function alternar() {
    if (enabled === null) return;
    setLoading(true);
    setErro(null);
    try {
      const r = await fetch(`/api/admin/tenants/${tenantId}/whatsapp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !enabled }),
      });
      const corpo = (await r.json().catch(() => null)) as { error?: string; desligou?: boolean } | null;
      if (!r.ok) {
        setErro(corpo?.error ?? "Não deu certo. Tente de novo.");
        return;
      }
      if (corpo?.desligou === false) {
        setErro("A liberação saiu, mas algum número não foi desligado na Zernio. A conferência tenta de novo em até 6 horas.");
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
          <h2 className="text-15 font-semibold">WhatsApp do atendimento</h2>
          <p className="mt-1 text-13 text-neutral-600">
            Deixa a loja conectar os números do atendimento pela API oficial, só para contar as conversas. Cada número conta como uma conta conectada na Zernio: US$ 6 por mês nas primeiras, menos depois. Precisa da Jornada ligada; desligar solta todos os números da loja, e as conversas já contadas ficam.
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
          aria-label="WhatsApp do atendimento liberado"
          disabled={enabled === null || loading}
          onClick={alternar}
          className="pn-interruptor shrink-0"
        >
          <span className="pn-interruptor__bolinha" />
        </button>
      </div>
    </section>
  );
}

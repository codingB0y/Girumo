"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { OkDaMontagem } from "@/components/painel/montagem/ok-da-montagem";
import { TelaDaMontagem } from "@/components/painel/montagem/tela-da-montagem";
import type { ItemDaMontagem } from "@/lib/montagem/itens";
import { authenticatedFetch } from "@/lib/supabase/client";

type Montagem = { venceEm: string; itens: ItemDaMontagem[] };

/** /painel/montagem: a lista do G montado, para a dona conferir. Sem montagem aberta, leva a Configurações › Plano. */
export default function PainelMontagem() {
  const router = useRouter();
  const [montagem, setMontagem] = useState<Montagem | null>(null);
  const [falhou, setFalhou] = useState(false);

  const carregar = useCallback(async () => {
    setFalhou(false);
    try {
      const r = await authenticatedFetch("/api/billing/montagem?lista=1");
      // Quem não cuida da cobrança também não tem o que ver aqui.
      if (r.status === 403) return router.replace("/painel");
      if (!r.ok) return setFalhou(true);
      const { montagem: aberta } = (await r.json()) as { montagem: Montagem | null };
      if (!aberta) return router.replace("/painel/configuracoes?secao=plano");
      setMontagem(aberta);
    } catch {
      setFalhou(true);
    }
  }, [router]);
  useEffect(() => void carregar(), [carregar]);

  if (falhou) {
    return (
      <div className="mx-auto max-w-[760px] px-4 py-6 sm:px-8 lg:py-8">
        <ErroDeCarga titulo="Não deu para abrir a sua lista." aoTentarDeNovo={() => void carregar()} />
      </div>
    );
  }
  if (!montagem) {
    return (
      <div role="status" aria-label="Carregando a lista" className="mx-auto max-w-[760px] px-4 py-6 sm:px-8 lg:py-8">
        <div className="pn-skeleton h-96 rounded-xl" data-testid="painel-skeleton" />
      </div>
    );
  }
  return <TelaDaMontagem {...montagem} ok={<OkDaMontagem />} />;
}

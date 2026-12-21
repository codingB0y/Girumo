// apps/web/src/components/painel/configuracoes/google-ads-retorno.tsx
"use client";

import { type JSX, useEffect, useState } from "react";

import { motivoDaVolta, TEXTO_DO_GOOGLE_ADS } from "@/lib/chat/google-ads-tela";

/**
 * Volta do Google sem chat de origem (`?googleads=`): avisa uma vez e tira o parâmetro da URL. O `secao` fica,
 * para um F5 continuar em Integrações sem repetir o aviso. Molde: o `?melhorenvio=` do Melhor Envio.
 */
export function GoogleAdsRetorno(): JSX.Element {
  const [texto, setTexto] = useState<string | null>(null);

  useEffect(() => {
    const busca = new URLSearchParams(window.location.search);
    const bruto = busca.get("googleads");
    if (bruto === null) return;
    const volta = motivoDaVolta(bruto);
    if (volta) setTexto(volta.motivo === "conectado" ? TEXTO_DO_GOOGLE_ADS.integracoesConectado : TEXTO_DO_GOOGLE_ADS.integracoesNaoTerminou);
    busca.delete("googleads");
    const resto = busca.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${resto ? `?${resto}` : ""}${window.location.hash}`);
  }, []);

  // Região montada antes do texto: a mensagem entra numa região que já existe e é lida.
  return (
    <div aria-live="polite" aria-atomic="true">
      {texto && <p className="pn-aviso rounded-xl p-3 text-13 font-medium">{texto}</p>}
    </div>
  );
}

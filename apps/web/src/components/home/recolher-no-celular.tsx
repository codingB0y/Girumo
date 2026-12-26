"use client";

import { useEffect } from "react";

/**
 * No celular, o romaneio e as dúvidas chegam fechados: abertos, são metade da página. O servidor manda tudo aberto, para o
 * computador, para quem não tem script e para a busca. Quem veio por um endereço com `#` acha aberto o que procurou.
 */
export function RecolherNoCelular() {
  useEffect(() => {
    if (!matchMedia("(max-width:900px)").matches) return;
    const alvo = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
    document.querySelectorAll<HTMLDetailsElement>("details[data-recolhe]").forEach((bloco) => {
      if (!alvo || !(alvo.contains(bloco) || bloco.contains(alvo))) bloco.open = false;
    });
  }, []);
  return null;
}

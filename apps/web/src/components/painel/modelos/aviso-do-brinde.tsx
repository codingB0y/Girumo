import React from "react";

import type { MotivoIgnorado } from "@/lib/yampi/brinde";

const OUTRA_REGRA = "A regra dele na Yampi é de um tipo que a página ainda não mostra.";

const FRASES: Record<MotivoIgnorado, string> = {
  desativado: "mas ele está desligado lá. Ligue na Yampi: se as datas, o estoque e a regra deixarem, ele aparece aqui.",
  prazo: "mas as datas dele não deixam mostrar hoje: ainda não começou, já acabou ou acaba hoje. Confira lá.",
  produto: "mas o produto dele está esgotado ou saiu do catálogo. Confira o estoque na Yampi.",
  regra: OUTRA_REGRA,
  quantidade: OUTRA_REGRA,
  tipo: OUTRA_REGRA,
  valor: OUTRA_REGRA,
  restricao: OUTRA_REGRA,
};

/** As partes que falam do brinde: o bilhete (Loja) e a sacola. */
const PARTES_DO_BRINDE = ["brinde", "gaveta"];

/** Por que o brinde cadastrado na Yampi não aparece. Só no editor: a página pública não muda. */
export function AvisoDoBrinde({ parte, motivo }: { parte: string; motivo: MotivoIgnorado | undefined }) {
  if (!motivo || !PARTES_DO_BRINDE.includes(parte)) return null;
  const frase = FRASES[motivo];
  return (
    <p className="pn-aviso mt-3 break-words rounded-[var(--radius-control)]">
      Tem um brinde cadastrado na Yampi{frase === OUTRA_REGRA ? `. ${frase}` : `, ${frase}`}
    </p>
  );
}

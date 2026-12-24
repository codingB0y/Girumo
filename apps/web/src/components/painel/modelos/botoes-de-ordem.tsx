import React from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";

import { focarDepois, SECUNDARIO } from "./formulario";

/**
 * Subir, descer e tirar. `nome` completa o nome acessível ("Subir benefício 2"); `base` é o prefixo dos ids, para o foco
 * acompanhar o item que mudou de posição.
 */
export function BotoesDeOrdem({
  nome, base, posicao, total, podeTirar, mover, tirar, depoisDeTirar,
}: {
  nome: string;
  base: string;
  posicao: number;
  total: number;
  podeTirar: boolean;
  mover: (passo: -1 | 1) => void;
  tirar: () => void;
  depoisDeTirar: string;
}) {
  function levar(passo: -1 | 1) {
    mover(passo);
    const nova = posicao + passo;
    // Na ponta o botão do mesmo sentido fica desligado: o foco vai para o outro.
    const sobe = passo === -1 ? nova > 0 : nova === total - 1;
    focarDepois(`${base}-${sobe ? "subir" : "descer"}-${nova}`);
  }
  return (
    <div className="flex gap-1">
      <button type="button" id={`${base}-subir-${posicao}`} className={SECUNDARIO} disabled={posicao === 0} onClick={() => levar(-1)} aria-label={`Subir ${nome}`}>
        <ArrowUp className="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" id={`${base}-descer-${posicao}`} className={SECUNDARIO} disabled={posicao === total - 1} onClick={() => levar(1)} aria-label={`Descer ${nome}`}>
        <ArrowDown className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        className={SECUNDARIO}
        disabled={!podeTirar}
        onClick={() => {
          tirar();
          focarDepois(depoisDeTirar);
        }}
        aria-label={`Tirar ${nome}`}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

import React from "react";

import type { SituacaoDaPagina } from "@/lib/stores/site-paginas";
import { cn } from "@/lib/utils";

import { PRIMARIO, SECUNDARIO } from "./formulario";
import { MotivoDoModelo } from "./motivo-do-modelo";
import { ID_PUBLICAR, ID_VOLTAR_AO_AR } from "./use-publicacao";

type Props = {
  versao: number | null;
  situacao: SituacaoDaPagina;
  /** Só com o rascunho salvo e nada no ar. */
  podePublicar: boolean;
  podeAgir: boolean;
  publicando: boolean;
  /** O plano não dá este modelo: publicar fica desligado, com o motivo ao lado. */
  foraDoPlano?: boolean;
  podePedir?: boolean;
  aoPublicar: () => void;
  aoVerVersoes: () => void;
  aoPausar: () => void;
  aoVoltarAoAr: () => void;
};

/** Os botões de publicação do cabeçalho. */
export function AcoesDePublicacao(p: Props) {
  return (
    <>
      {p.versao !== null && (
        <>
          <button type="button" className={SECUNDARIO} disabled={!p.podeAgir} onClick={p.aoVerVersoes}>
            Versões
          </button>
          {p.situacao === "pausada" ? (
            <button type="button" id={ID_VOLTAR_AO_AR} className={SECUNDARIO} disabled={!p.podeAgir} onClick={p.aoVoltarAoAr}>
              Voltar ao ar
            </button>
          ) : (
            <button type="button" className={SECUNDARIO} disabled={!p.podeAgir} onClick={p.aoPausar}>
              Pausar
            </button>
          )}
        </>
      )}
      {p.foraDoPlano && <MotivoDoModelo podePedir={p.podePedir} />}
      <button type="button" id={ID_PUBLICAR} className={cn(PRIMARIO)} disabled={!p.podePublicar || p.foraDoPlano} onClick={p.aoPublicar}>
        {p.publicando ? "Publicando…" : p.versao === null ? "Publicar" : "Publicar mudanças"}
      </button>
    </>
  );
}

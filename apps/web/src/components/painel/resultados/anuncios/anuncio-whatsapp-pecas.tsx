"use client";

// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de cartao-meta.tsx).
import React, { useEffect, useRef, useState } from "react";

import { mensagemComCodigo, type Plataforma } from "@/lib/jornada/anuncio-codigo";
import { cn } from "@/lib/utils";

import { BOTAO } from "../funil/alternar";

export const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
export const PRIMARIO = `inline-flex min-h-11 items-center justify-center rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 aria-disabled:opacity-45 ${FOCO}`;
export const SECUNDARIO = cn(BOTAO, "justify-center aria-disabled:opacity-45");
export const CAMPO = `min-h-11 w-full min-w-0 rounded-lg border border-line-200 bg-paper-0 px-3 text-[16px] font-normal text-volt-950 ${FOCO}`;
export const ROTULO = "grid min-w-0 gap-1 text-13 font-semibold text-volt-950";
export const LINK = `inline-flex min-h-11 items-center text-13 font-semibold text-cobalt-500 underline ${FOCO}`;

export const NOME_DA_PLATAFORMA: Record<Plataforma, string> = { meta: "Meta", google: "Google", tiktok: "TikTok", outra: "Outra" };
export const AJUDA_DA_META = "https://www.facebook.com/business/help/687252309996046";

/** Copia o texto inteiro. Sem área de transferência, avisa: o texto continua na tela para selecionar. */
export function Copiar({ texto, rotulo, descricao, className }: { texto: string; rotulo: string; descricao?: string; className?: string }) {
  const [estado, setEstado] = useState<"parado" | "copiado" | "falhou">("parado");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function copiar() {
    let feito: "copiado" | "falhou" = "copiado";
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      feito = "falhou";
    }
    setEstado(feito);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setEstado("parado"), 3000);
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={copiar} aria-label={descricao} className={cn(SECUNDARIO, className)}>
        {estado === "copiado" ? "Copiado" : rotulo}
      </button>
      <span role="status" className="text-13 text-danger-700 empty:hidden">
        {estado === "falhou" ? "Não deu para copiar. Selecione o texto e copie." : ""}
      </span>
    </span>
  );
}

/** A mensagem com o código no fim, o botão de copiar e onde colar. */
export function MensagemParaOAnuncio({ plataforma, mensagem, codigo }: { plataforma: Plataforma; mensagem: string | null; codigo: string }) {
  const texto = mensagemComCodigo(mensagem, codigo);
  return (
    <div className="grid min-w-0 gap-2">
      <p data-testid="mensagem-do-anuncio" className="whitespace-pre-wrap rounded-lg bg-canvas-100 px-3 py-2.5 text-15 text-volt-950 [overflow-wrap:anywhere]">
        {texto}
      </p>
      <div>
        <Copiar texto={texto} rotulo="Copiar mensagem" descricao={`Copiar a mensagem do código ${codigo}`} />
      </div>
      {plataforma === "meta" ? (
        <div className="text-13 text-slate-600">
          <p>
            <strong className="text-volt-950">Onde colar:</strong> no Gerenciador de Anúncios, abra o anúncio e procure o modelo de mensagem.
            Cole este texto como a mensagem que a cliente já vem escrevendo.
          </p>
          <a href={AJUDA_DA_META} target="_blank" rel="noopener" className={LINK}>
            Ver o passo a passo na ajuda da Meta
          </a>
          <p className="font-semibold text-volt-950">
            Mudar a mensagem manda o anúncio para análise de novo. Melhor fazer com o anúncio pausado.
          </p>
        </div>
      ) : (
        <p className="text-13 text-slate-600">
          <strong className="text-volt-950">Onde colar:</strong> na plataforma do anúncio, na mensagem pronta que a cliente já vem escrevendo quando o
          WhatsApp abre.
        </p>
      )}
    </div>
  );
}

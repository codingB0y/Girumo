"use client";

import React, { useEffect, useRef, useState } from "react";

import {
  ehPronto,
  mensagemDeAparencia,
  mensagensDoInicio,
  origemDaPrevia,
  TAMANHO_DA_PREVIA,
} from "@/lib/chat/aparencia-painel";
import type { Aparencia } from "@/lib/chat/tipos";

import { pedirConversaDeTeste } from "./conversa-de-teste";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 ${FOCO}`;

/**
 * A prévia de verdade: o documento de teste do chat (`www`) num iframe. O painel faz o papel do
 * carregador: espera o `pronto`, manda `ola` e `abrir`, e a cada edição manda a aparência nova
 * (`aparencia`, que a conversa só aceita no teste e só da origem do painel). O roteiro é o salvo.
 */
export function PreviaDoChat({ chatId, aparencia }: { chatId: string; aparencia: Aparencia }) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const ultima = useRef(aparencia);
  const [url, setUrl] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [pronto, setPronto] = useState(false);
  const [rodada, setRodada] = useState(0);

  // Um token de teste por montagem (30 min). Outra aba e volta: token novo.
  useEffect(() => {
    let cancelado = false;
    setUrl(null);
    setFalhou(false);
    setPronto(false);
    void pedirConversaDeTeste(chatId).then((u) => {
      if (cancelado) return;
      if (u) setUrl(u);
      else setFalhou(true);
    });
    return () => {
      cancelado = true;
    };
  }, [chatId, rodada]);

  // Só o iframe da prévia, da origem dele, fala aqui; a resposta vai para a mesma origem, nunca "*".
  useEffect(() => {
    const origem = url ? origemDaPrevia(url, window.location.href) : null;
    if (!origem) return;
    function ouvir(e: MessageEvent) {
      const janela = quadro.current?.contentWindow;
      if (!janela || e.source !== janela || e.origin !== origem || !ehPronto(e.data)) return;
      for (const m of mensagensDoInicio(ultima.current)) janela.postMessage(m, origem as string);
      setPronto(true);
    }
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, [url]);

  // Cada edição vai para a prévia na hora; nada é salvo.
  useEffect(() => {
    ultima.current = aparencia;
    const origem = url ? origemDaPrevia(url, window.location.href) : null;
    if (pronto && origem) quadro.current?.contentWindow?.postMessage(mensagemDeAparencia(aparencia), origem);
  }, [aparencia, pronto, url]);

  if (falhou) {
    return (
      <div className="grid justify-items-start gap-3 rounded-xl border border-line-200 bg-canvas-100 p-4">
        <p className="text-15 text-slate-600">Não deu pra abrir a prévia.</p>
        <button type="button" onClick={() => setRodada((n) => n + 1)} className={SECUNDARIO}>
          Tentar de novo
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-full overflow-x-auto rounded-xl bg-canvas-100">
      {url ? (
        <iframe
          ref={quadro}
          src={url}
          title="Prévia do chat"
          width={TAMANHO_DA_PREVIA.largura}
          height={TAMANHO_DA_PREVIA.altura}
          // Sem `allow-top-navigation`: a prévia nunca tira o painel da tela.
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          className="block border-0"
        />
      ) : (
        <div
          aria-hidden="true"
          className="pn-skeleton rounded-xl"
          style={{ width: TAMANHO_DA_PREVIA.largura, height: TAMANHO_DA_PREVIA.altura }}
        />
      )}
    </div>
  );
}

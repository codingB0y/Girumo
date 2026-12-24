"use client";

import { useEffect, type Dispatch, type SetStateAction } from "react";

import { CANAL_DADOS_DA_LOJA } from "@/lib/modelos/canal-dados-da-loja";
import type { RespostaDoEditor } from "@/lib/modelos/painel-api";
import { authenticatedFetch } from "@/lib/supabase/client";

type DaLoja = Pick<RespostaDoEditor, "marca" | "endereco" | "paginas" | "redirecionamentos">;

/** Troca só o que é da loja, não da página aberta. Sem mudança, devolve o mesmo objeto para a prévia não redesenhar. */
export function comMarcaNova(atual: RespostaDoEditor, nova: DaLoja): RespostaDoEditor {
  const daLoja = ({ marca, endereco, paginas, redirecionamentos }: DaLoja): DaLoja => ({ marca, endereco, paginas, redirecionamentos });
  return JSON.stringify(daLoja(atual)) === JSON.stringify(daLoja(nova)) ? atual : { ...atual, ...daLoja(nova) };
}

/** Relê os dados da loja quando eles são salvos ou a janela volta ao foco. Não toca no rascunho nem no salvar. */
export function useMarcaAoVivo(url: string, setResposta: Dispatch<SetStateAction<RespostaDoEditor | null>>): void {
  useEffect(() => {
    let vale = true;
    async function atualizar() {
      try {
        const r = await authenticatedFetch(url, { cache: "no-store" });
        if (!r.ok) return;
        const nova = (await r.json()) as RespostaDoEditor;
        if (vale) setResposta((atual) => atual && comMarcaNova(atual, nova));
      } catch {
        // Sem resposta, a prévia segue com o que já tinha.
      }
    }
    const aoAvisar = () => void atualizar();
    window.addEventListener("focus", aoAvisar);
    const canal = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CANAL_DADOS_DA_LOJA);
    if (canal) canal.onmessage = aoAvisar;
    return () => {
      vale = false;
      window.removeEventListener("focus", aoAvisar);
      canal?.close();
    };
  }, [url, setResposta]);
}

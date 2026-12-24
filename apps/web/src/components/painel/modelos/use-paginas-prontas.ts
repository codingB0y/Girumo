"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { authenticatedFetch } from "@/lib/supabase/client";

import { lerRespostaDoSite, type LidaDoSite, type Prontas } from "./prontas";

const NAO_CRIOU = "Não deu pra criar a página. Tente de novo.";

/** `GET /api/site` e a criação de página a partir de um modelo. `null` = nada a mostrar. */
export function usePaginasProntas(): Prontas | null {
  const router = useRouter();
  const [lida, setLida] = useState<LidaDoSite>(null);
  const [criando, setCriando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const emVoo = useRef(false);

  const carregar = useCallback(async () => {
    try {
      const r = await authenticatedFetch("/api/site", { cache: "no-store" });
      setLida(lerRespostaDoSite(r.status, await r.json().catch(() => null)));
    } catch {
      // Sem resposta não dá para saber se a loja tem as páginas: a tela fica como era.
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function usar(modelo: string) {
    if (emVoo.current) return;
    emVoo.current = true;
    setCriando(modelo);
    setErro(null);
    try {
      const r = await authenticatedFetch("/api/site/paginas", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ modelo }),
      });
      const corpo = (await r.json().catch(() => null)) as { id?: unknown; error?: unknown } | null;
      if (r.status !== 201 || typeof corpo?.id !== "string") {
        throw new Error(typeof corpo?.error === "string" ? corpo.error : NAO_CRIOU);
      }
      // Os botões seguem travados até a tela do editor abrir.
      router.push(`/painel/pages/site/${corpo.id}`);
    } catch (e) {
      setErro(e instanceof Error && !(e instanceof TypeError) ? e.message : NAO_CRIOU);
      setCriando(null);
      emVoo.current = false;
    }
  }

  if (lida?.tipo === "ok") {
    return { tipo: "ok", modelos: lida.modelos, paginas: lida.paginas, marca: lida.marca, criando, erro, aoUsar: (m) => void usar(m) };
  }
  return lida ? { tipo: "falhou", aoTentarDeNovo: () => void carregar() } : null;
}

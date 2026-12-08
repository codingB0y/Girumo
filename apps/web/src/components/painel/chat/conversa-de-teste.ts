"use client";

import { authenticatedFetch } from "@/lib/supabase/client";

/**
 * A conversa de teste de um chat (PR 9; a rota é do PR 8): `POST /api/chat-do-site/[id]/teste` →
 * `{ url }`, o documento do `www` com token de teste de 30 min. Desenha o que está SALVO. `null` quando
 * não deu (sessão, rede, módulo desligado).
 */
export async function pedirConversaDeTeste(id: string): Promise<string | null> {
  try {
    const r = await authenticatedFetch(`/api/chat-do-site/${encodeURIComponent(id)}/teste`, { method: "POST" });
    if (!r.ok) return null;
    const corpo = (await r.json().catch(() => null)) as { url?: unknown } | null;
    return typeof corpo?.url === "string" && corpo.url !== "" ? corpo.url : null;
  } catch {
    return null;
  }
}

/**
 * Abre a conversa de teste numa aba nova. A aba abre ANTES do pedido, ainda no clique: aberta depois de
 * um `await`, o navegador trata como pop-up e barra. `antes` roda no meio (salvar o que mudou); se der
 * `false`, a aba fecha. Devolve se abriu.
 */
export async function abrirConversaDeTeste(id: string, antes: () => Promise<boolean>): Promise<boolean> {
  const aba = window.open("", "_blank");
  const url = (await antes()) ? await pedirConversaDeTeste(id) : null;
  if (!url) {
    aba?.close();
    return false;
  }
  if (aba) {
    aba.opener = null;
    aba.location.href = url;
  } else {
    window.open(url, "_blank", "noopener");
  }
  return true;
}

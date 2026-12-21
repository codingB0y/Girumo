// apps/web/src/app/painel/chat-do-site/[id]/page.tsx
"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";

import { EditorDoChatDoSite } from "@/components/painel/chat/editor";
import { abaDoChat, type AbaDoChat } from "@/lib/chat/painel";

/** `useSearchParams` pede uma fronteira de Suspense (molde: `app/painel/configuracoes/page.tsx`). */
function Editor() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const busca = useSearchParams();
  // A volta do Google de uma rota antiga chega com `googleads=` e sem `aba`: abre a Instalar, onde mora o bloco.
  const aba = busca.get("aba") === null && busca.get("googleads") !== null ? "instalar" : abaDoChat(busca.get("aba"));
  const escolher = useCallback(
    (nova: AbaDoChat) => {
      const base = `/painel/chat-do-site/${encodeURIComponent(id)}`;
      router.replace(nova === "roteiro" ? base : `${base}?aba=${nova}`, { scroll: false });
    },
    [id, router],
  );
  return <EditorDoChatDoSite id={id} aba={aba} aoEscolherAba={escolher} />;
}

/** Editor de um chat do site (PR 7: a casca com as abas; os PRs 8, 9 e 10 enchem cada aba). */
export default function PainelChatDoSiteEditor() {
  return (
    <Suspense fallback={null}>
      <Editor />
    </Suspense>
  );
}

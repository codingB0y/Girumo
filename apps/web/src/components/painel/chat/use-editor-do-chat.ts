// apps/web/src/components/painel/chat/use-editor-do-chat.ts
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useToast } from "@/components/toast";
import {
  aplicarSalvo,
  edicaoDe,
  estaSujo,
  FALHA_AO_SALVAR,
  mudancaDe,
  resultadoDoSalvar,
  type EdicaoDoChat,
} from "@/lib/chat/editor";
import type { ChatDoPainel, CorpoDoPatchDoChat, ErroDoChat, RespostaDoChat } from "@/lib/chat/painel";
import type { Pendencia } from "@/lib/chat/tipos";
import { authenticatedFetch } from "@/lib/supabase/client";

export type CargaDoChat = "carregando" | "ok" | "erro" | "desligado" | "nao-encontrado";

/** Erro do último salvar. `campo` leva para a aba dona; `recarregar` é o 409 de `rev` (outra pessoa salvou). */
export type ErroDoEditor = { campo: string | null; mensagem: string; recarregar: boolean };

/** Tudo o que a casca e as abas leem e fazem. As abas recebem isto inteiro (`PropsDaAba`). */
export type EditorDoChat = {
  carga: CargaDoChat;
  /** Última versão gravada, com `rev`. */
  salvo: ChatDoPainel | null;
  /** O que a tela mostra e as abas editam. */
  edicao: EdicaoDoChat | null;
  /** Pendências do rascunho salvo, do último `GET`. */
  pendencias: Pendencia[];
  sujo: boolean;
  salvando: boolean;
  erro: ErroDoEditor | null;
  mudar: (f: (e: EdicaoDoChat) => EdicaoDoChat) => void;
  descartar: () => void;
  /** Manda só os pedaços que mudaram. `true` = gravado (ou nada a gravar). */
  salvar: () => Promise<boolean>;
  /** `published` ↔ `paused`. Só com o chat já publicado. */
  alternarPausa: () => Promise<boolean>;
  /** Só rascunho nunca publicado. `true` = apagado; quem chama sai da tela. */
  excluir: () => Promise<boolean>;
  /** Refaz o `GET` e descarta a edição local. */
  recarregar: () => void;
  /** Depois de uma ação que já gravou do lado do servidor (publicar, PR 8). */
  atualizarSalvo: (f: (c: ChatDoPainel) => ChatDoPainel) => void;
  limparErro: () => void;
};

function urlDoChat(id: string): string {
  return `/api/chat-do-site/${encodeURIComponent(id)}`;
}

function ehRespostaDoChat(v: unknown): v is RespostaDoChat {
  const c = (v as { chat?: { id?: unknown; rev?: unknown } } | null)?.chat;
  return typeof c?.id === "string" && Number.isInteger(c.rev) && Array.isArray((v as { pendencias?: unknown }).pendencias);
}

/**
 * Estado do editor de um chat (PR 7; as abas dos PRs 8, 9 e 10 usam). Salvar é explícito, com trava
 * otimista por `rev` (409 → Recarregar). Fala com a API por `authenticatedFetch`: quem entrou pelo
 * Google só tem Bearer.
 */
export function useEditorDoChat(id: string): EditorDoChat {
  const toast = useToast();
  const [carga, setCarga] = useState<CargaDoChat>("carregando");
  const [salvo, setSalvo] = useState<ChatDoPainel | null>(null);
  const [edicao, setEdicao] = useState<EdicaoDoChat | null>(null);
  const [pendencias, setPendencias] = useState<Pendencia[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<ErroDoEditor | null>(null);
  const [rodada, setRodada] = useState(0);
  // O salvo de agora para as ações assíncronas (o estado da closure pode estar velho).
  const atual = useRef<ChatDoPainel | null>(null);
  useEffect(() => {
    atual.current = salvo;
  }, [salvo]);

  useEffect(() => {
    let cancelado = false;
    setCarga("carregando");
    void (async () => {
      try {
        const r = await authenticatedFetch(urlDoChat(id), { cache: "no-store" });
        const corpo: unknown = await r.json().catch(() => null);
        if (cancelado) return;
        if (r.status === 404) return setCarga("nao-encontrado");
        if (r.status === 403 && (corpo as ErroDoChat | null)?.code === "chat_disabled") return setCarga("desligado");
        if (!r.ok || !ehRespostaDoChat(corpo)) return setCarga("erro");
        setSalvo(corpo.chat);
        setEdicao(edicaoDe(corpo.chat));
        setPendencias(corpo.pendencias);
        setErro(null);
        setCarga("ok");
      } catch {
        if (!cancelado) setCarga("erro");
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [id, rodada]);

  const mudar = useCallback((f: (e: EdicaoDoChat) => EdicaoDoChat) => {
    setEdicao((e) => (e ? f(e) : e));
  }, []);

  const descartar = useCallback(() => {
    if (!atual.current) return;
    setEdicao(edicaoDe(atual.current));
    setErro(null);
    toast("Alterações descartadas.");
  }, [toast]);

  /** Um `PATCH` com `rev`; aplica no salvo o que foi mandado. */
  const enviar = useCallback(
    async (pedacos: Omit<CorpoDoPatchDoChat, "rev">): Promise<boolean> => {
      const base = atual.current;
      if (!base) return false;
      setSalvando(true);
      try {
        const r = await authenticatedFetch(urlDoChat(id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rev: base.rev, ...pedacos } satisfies CorpoDoPatchDoChat),
        });
        const resultado = resultadoDoSalvar(r.status, await r.json().catch(() => null));
        if (resultado.tipo === "ok") {
          const novo = aplicarSalvo(base, pedacos, resultado.rev, new Date().toISOString());
          atual.current = novo;
          setSalvo(novo);
          setErro(null);
          return true;
        }
        if (resultado.tipo === "rev") setErro({ campo: null, mensagem: resultado.mensagem, recarregar: true });
        else if (resultado.tipo === "campo") setErro({ campo: resultado.campo, mensagem: resultado.mensagem, recarregar: false });
        else toast(resultado.mensagem, "error");
        return false;
      } catch {
        toast(FALHA_AO_SALVAR, "error");
        return false;
      } finally {
        setSalvando(false);
      }
    },
    [id, toast],
  );

  const salvar = useCallback(async (): Promise<boolean> => {
    if (!atual.current || !edicao) return false;
    const pedacos = mudancaDe(atual.current, edicao);
    if (Object.keys(pedacos).length === 0) return true;
    const ok = await enviar(pedacos);
    if (ok) toast("Chat salvo.");
    return ok;
  }, [edicao, enviar, toast]);

  const alternarPausa = useCallback(async (): Promise<boolean> => {
    const base = atual.current;
    if (!base || base.versaoPublicada === null) return false;
    const pausar = base.situacao === "published";
    const ok = await enviar({ pausado: pausar });
    if (ok) toast(pausar ? "Chat pausado. Pode levar alguns minutos para sumir dos sites." : "Chat no ar de novo.");
    return ok;
  }, [enviar, toast]);

  const excluir = useCallback(async (): Promise<boolean> => {
    try {
      const r = await authenticatedFetch(urlDoChat(id), { method: "DELETE" });
      if (r.ok) {
        toast("Rascunho apagado.");
        return true;
      }
      const corpo = (await r.json().catch(() => null)) as ErroDoChat | null;
      toast(corpo?.error ?? "Não deu pra apagar. Tente de novo.", "error");
      return false;
    } catch {
      toast("Não deu pra apagar. Tente de novo.", "error");
      return false;
    }
  }, [id, toast]);

  const recarregar = useCallback(() => setRodada((n) => n + 1), []);
  const atualizarSalvo = useCallback((f: (c: ChatDoPainel) => ChatDoPainel) => {
    setSalvo((c) => {
      const novo = c ? f(c) : c;
      atual.current = novo;
      return novo;
    });
  }, []);
  const limparErro = useCallback(() => setErro(null), []);

  return {
    carga,
    salvo,
    edicao,
    pendencias,
    sujo: salvo !== null && edicao !== null && estaSujo(salvo, edicao),
    salvando,
    erro,
    mudar,
    descartar,
    salvar,
    alternarPausa,
    excluir,
    recarregar,
    atualizarSalvo,
    limparErro,
  };
}

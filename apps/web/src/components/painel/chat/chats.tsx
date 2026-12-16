// apps/web/src/components/painel/chat/chats.tsx
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useState } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { useToast } from "@/components/toast";
import { MODELOS, type ChaveDoModelo } from "@/lib/chat/modelos";
import {
  instaladoEm,
  linhaDoChat,
  numerosDaLinha,
  ROTULO_DA_SITUACAO,
  type ErroDoChat,
  type RespostaDaListaDeChats,
  type RespostaDoNovoChat,
  type ResumoDoChat,
} from "@/lib/chat/painel";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const PRIMARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const COLUNA = "mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-5 lg:py-8";
const TH = "px-3 py-2 text-left text-13 font-semibold text-slate-600";
const TD = "px-3 py-3 align-top text-15 text-volt-950";

export type CargaDaLista = "carregando" | "ok" | "erro" | "desligado";

export type PropsDaTelaDosChats = {
  carga: CargaDaLista;
  chats: ResumoDoChat[];
  agora: Date;
  /** O modelo que está sendo criado agora; `null` = nenhum. */
  criando: ChaveDoModelo | null;
  aoCriar: (modelo: ChaveDoModelo) => void;
  aoTentarDeNovo: () => void;
};

/** Lista "Seus chats" e "Começar por um modelo" (PR 7). Liga a API à `TelaDosChats`. */
export function ChatsDoSite() {
  const router = useRouter();
  const toast = useToast();
  const [carga, setCarga] = useState<CargaDaLista>("carregando");
  const [chats, setChats] = useState<ResumoDoChat[]>([]);
  const [criando, setCriando] = useState<ChaveDoModelo | null>(null);
  const [rodada, setRodada] = useState(0);

  useEffect(() => {
    let cancelado = false;
    void (async () => {
      try {
        const r = await authenticatedFetch("/api/chat-do-site", { cache: "no-store" });
        const corpo: unknown = await r.json().catch(() => null);
        if (cancelado) return;
        if (r.status === 403 && (corpo as ErroDoChat | null)?.code === "chat_disabled") return setCarga("desligado");
        const lista = (corpo as RespostaDaListaDeChats | null)?.chats;
        if (!r.ok || !Array.isArray(lista)) return setCarga("erro");
        setChats(lista);
        setCarga("ok");
      } catch {
        if (!cancelado) setCarga("erro");
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [rodada]);

  const criar = useCallback(
    async (modelo: ChaveDoModelo) => {
      setCriando(modelo);
      try {
        const r = await authenticatedFetch("/api/chat-do-site", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ modelo }),
        });
        const corpo = (await r.json().catch(() => null)) as (RespostaDoNovoChat & ErroDoChat) | null;
        if (r.status === 201 && corpo?.id) {
          router.push(`/painel/chat-do-site/${corpo.id}`);
          return;
        }
        toast(corpo?.error ?? "Não deu pra criar o chat. Tente de novo.", "error");
      } catch {
        toast("Não deu pra criar o chat. Tente de novo.", "error");
      }
      setCriando(null);
    },
    [router, toast],
  );

  return (
    <TelaDosChats
      carga={carga}
      chats={chats}
      agora={new Date()}
      criando={criando}
      aoCriar={(m) => void criar(m)}
      aoTentarDeNovo={() => {
        setCarga("carregando");
        setRodada((n) => n + 1);
      }}
    />
  );
}

function ChipDaSituacao({ situacao }: { situacao: ResumoDoChat["situacao"] }) {
  return (
    <span className={cn("pn-chip", situacao === "published" && "bg-success-700/10 text-success-700")}>{ROTULO_DA_SITUACAO[situacao]}</span>
  );
}

function TabelaDeChats({ chats, agora }: { chats: ResumoDoChat[]; agora: Date }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse">
        <thead>
          <tr className="border-b border-line-200">
            <th scope="col" className={TH}>Chat</th>
            <th scope="col" className={TH}>Instalado em</th>
            <th scope="col" className={TH}>Situação</th>
            <th scope="col" className={TH}>Conversas</th>
            <th scope="col" className={TH}>Qualificados</th>
            <th scope="col" className={TH}>Passam</th>
            <th scope="col" className={TH}>Última conversa</th>
            <th scope="col" className={TH}>Ações</th>
          </tr>
        </thead>
        <tbody>
          {chats.map((c) => {
            const n = numerosDaLinha(c.numeros, agora);
            return (
              <tr key={c.id} className="border-b border-line-200 last:border-b-0">
                <td className={TD}>
                  <p className="font-semibold">{c.nome}</p>
                  <p className="text-13 text-slate-600">{linhaDoChat(c)}</p>
                </td>
                <td className={cn(TD, "font-data text-13", c.dominios.length === 0 && "text-slate-600")}>{instaladoEm(c.dominios)}</td>
                <td className={TD}>
                  <ChipDaSituacao situacao={c.situacao} />
                </td>
                <td className={cn(TD, "font-data")}>{n.conversas}</td>
                <td className={cn(TD, "font-data")}>{n.qualificados}</td>
                <td className={cn(TD, "font-data")}>{n.passam}</td>
                <td className={cn(TD, "text-13")}>{n.ultimaConversa}</td>
                <td className={TD}>
                  <Link href={`/painel/chat-do-site/${c.id}`} className={cn(SECUNDARIO, "min-h-10 px-3")}>
                    Abrir<span className="sr-only"> {c.nome}</span>
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CartoesDeModelo({ criando, aoCriar }: { criando: ChaveDoModelo | null; aoCriar: (m: ChaveDoModelo) => void }) {
  return (
    <section id="modelos" aria-labelledby="modelos-titulo" className="scroll-mt-20">
      <h2 id="modelos-titulo" className="font-brand text-20 font-bold text-volt-950">
        Começar por um modelo
      </h2>
      <p className="mt-1 max-w-[60ch] text-15 text-slate-600">
        O modelo já vem com perguntas, finais e textos. Você troca o que quiser antes de publicar.
      </p>
      <ul className="mt-4 grid gap-4 lg:grid-cols-3">
        {MODELOS.map((m) => (
          <li key={m.chave} className="pn-card flex flex-col rounded-xl p-5">
            <h3 className="text-15 font-semibold text-volt-950">{m.nome}</h3>
            <p className="mt-1 text-15 text-slate-600">{m.descricao}</p>
            <ol className="mt-3 flex-1 list-decimal space-y-1 pl-5 text-13 text-volt-950">
              {m.passos.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => aoCriar(m.chave)}
              disabled={criando !== null}
              className={cn(m.chave === "em-branco" ? SECUNDARIO : PRIMARIO, "mt-4")}
            >
              {criando === m.chave ? "Criando…" : m.chave === "em-branco" ? "Começar em branco" : "Usar este modelo"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A tela, sem estado próprio: o teste monta com dados de mentira. */
export function TelaDosChats({ carga, chats, agora, criando, aoCriar, aoTentarDeNovo }: PropsDaTelaDosChats) {
  return (
    <div className={COLUNA}>
      <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">Chat do site</h1>
          <p className="mt-1 max-w-[70ch] text-15 text-slate-600">
            Um pré-atendimento que você instala em qualquer site com uma linha. Ele faz as suas perguntas, separa quem
            serve de quem não serve e entrega o lead pronto no WhatsApp.
          </p>
        </div>
        {carga !== "desligado" && (
          <a href="#modelos" className={cn(PRIMARIO, "self-start")}>
            Novo chat
          </a>
        )}
      </header>

      {carga === "desligado" ? (
        <p className="text-sm text-neutral-700">O Chat do site ainda não foi liberado para a sua loja.</p>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            <p className="pn-card rounded-xl p-4 text-15 text-slate-600">
              <strong className="text-volt-950">Qualificado</strong> vira lead: entra em Anúncios, conta no pixel e cruza com o Bling.
            </p>
            <p className="pn-card rounded-xl p-4 text-15 text-slate-600">
              <strong className="text-volt-950">Desqualificado</strong> não vira lead: fica só na contagem, sem nome nem número.
            </p>
          </div>

          <section aria-labelledby="chats-titulo" className="pn-card rounded-xl p-4 lg:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="chats-titulo" className="font-brand text-20 font-bold text-volt-950">
                Seus chats
              </h2>
              <span className="text-13 text-slate-600">Últimos 7 dias</span>
            </div>
            <div className="mt-3">
              {carga === "carregando" ? (
                <div role="status" className="space-y-2">
                  <span className="sr-only">Carregando os chats…</span>
                  <div aria-hidden="true" className="pn-skeleton h-12 rounded-xl" />
                  <div aria-hidden="true" className="pn-skeleton h-12 rounded-xl" />
                </div>
              ) : carga === "erro" ? (
                <ErroDeCarga titulo="Não deu pra carregar os chats." aoTentarDeNovo={aoTentarDeNovo} />
              ) : chats.length === 0 ? (
                <p className="text-15 text-slate-600">Nenhum chat ainda. Comece por um modelo aqui embaixo.</p>
              ) : (
                <TabelaDeChats chats={chats} agora={agora} />
              )}
            </div>
          </section>

          <CartoesDeModelo criando={criando} aoCriar={aoCriar} />
        </>
      )}
    </div>
  );
}

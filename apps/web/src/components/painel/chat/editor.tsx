// apps/web/src/components/painel/chat/editor.tsx
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useRef } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { abaDoCampo } from "@/lib/chat/editor";
import { ROTULO_DA_SITUACAO, situacaoNoCabecalho, type AbaDoChat } from "@/lib/chat/painel";
import { cn } from "@/lib/utils";

import { AbaAparencia } from "./aba-aparencia";
import { AbaConversas } from "./aba-conversas";
import { AbaInstalar } from "./aba-instalar";
import { AbaRoteiro } from "./aba-roteiro";
import { BarraDeAbas, type PropsDaAba } from "./abas";
import { BotoesDePublicar } from "./publicar";
import { useEditorDoChat, type EditorDoChat } from "./use-editor-do-chat";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const PRIMARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const FANTASMA = `inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg px-3 text-15 font-semibold text-slate-600 transition-colors hover:text-volt-950 ${FOCO}`;
const COLUNA = "mx-auto flex w-full max-w-5xl flex-col px-4 py-5 lg:py-8";

/** A aba de cada `?aba=`. Os PRs 8, 9 e 10 trocam o arquivo da aba, não este mapa. */
export const ABA_DO_EDITOR: Record<AbaDoChat, (p: PropsDaAba) => React.JSX.Element> = {
  roteiro: AbaRoteiro,
  aparencia: AbaAparencia,
  instalar: AbaInstalar,
  conversas: AbaConversas,
};

/** O editor de um chat: liga o estado (`useEditorDoChat`) à tela e leva o erro de campo para a aba dona. */
export function EditorDoChatDoSite({ id, aba, aoEscolherAba }: { id: string; aba: AbaDoChat; aoEscolherAba: (aba: AbaDoChat) => void }) {
  const editor = useEditorDoChat(id);
  const router = useRouter();
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();

  const dona = editor.erro?.campo ? abaDoCampo(editor.erro.campo) : null;
  // Leva para a aba dona só quando o erro muda: a pessoa pode sair da aba depois e não deve ser puxada de volta.
  const erroTratado = useRef<unknown>(null);
  useEffect(() => {
    if (editor.erro === erroTratado.current) return;
    erroTratado.current = editor.erro;
    if (dona && dona !== aba) aoEscolherAba(dona);
  }, [editor.erro, dona, aba, aoEscolherAba]);

  // Fechar ou recarregar a aba com alteração não salva pede confirmação do navegador (navegação interna do Next não é barrada).
  const sujo = editor.sujo;
  useEffect(() => {
    if (!sujo) return;
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [sujo]);

  async function excluir() {
    const ok = await pedirConfirmacao({
      titulo: "Apagar este rascunho?",
      texto: "O chat ainda não foi publicado, então nenhum site usa. Não dá para desfazer.",
      rotulo: "Apagar rascunho",
      destrutivo: true,
    });
    if (ok && (await editor.excluir())) router.push("/painel/chat-do-site");
  }

  return (
    <>
      <TelaDoEditorDoChat editor={editor} aba={aba} aoEscolherAba={aoEscolherAba} aoExcluir={() => void excluir()} />
      {folhaDeConfirmacao}
    </>
  );
}

function ChipDaSituacao({ situacao }: { situacao: keyof typeof ROTULO_DA_SITUACAO }) {
  return (
    <span className={cn("pn-chip", situacao === "published" && "bg-success-700/10 text-success-700")}>{ROTULO_DA_SITUACAO[situacao]}</span>
  );
}

/** Salvar, testar, publicar, pausar, apagar. */
function AcoesDoChat({ editor, aoExcluir }: { editor: EditorDoChat; aoExcluir: () => void }) {
  const salvo = editor.salvo;
  if (!salvo) return null;
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {editor.sujo && (
        <>
          <span className="inline-flex items-center gap-2 text-13 text-slate-600">
            <span aria-hidden="true" className="h-2 w-2 flex-none rounded-full bg-quase" />
            Alterações não salvas
          </span>
          <button type="button" onClick={editor.descartar} className={FANTASMA}>
            Descartar
          </button>
          <button type="button" onClick={() => void editor.salvar()} disabled={editor.salvando} className={PRIMARIO}>
            {editor.salvando ? "Salvando…" : "Salvar"}
          </button>
        </>
      )}
      <BotoesDePublicar editor={editor} />
      {salvo.versaoPublicada !== null ? (
        <button type="button" onClick={() => void editor.alternarPausa()} disabled={editor.salvando} className={SECUNDARIO}>
          {salvo.situacao === "paused" ? "Retomar" : "Pausar"}
        </button>
      ) : (
        <button type="button" onClick={aoExcluir} disabled={editor.salvando} className={FANTASMA}>
          Apagar rascunho
        </button>
      )}
    </div>
  );
}

function Caminho({ nome }: { nome?: string }) {
  return (
    <nav aria-label="Caminho" className="text-13 text-slate-600">
      <Link href="/painel/chat-do-site" className={cn("font-semibold hover:text-volt-950", FOCO)}>
        Chat do site
      </Link>
      {nome && <span aria-hidden="true"> › </span>}
      {nome && <span>{nome}</span>}
    </nav>
  );
}

/** A tela, sem estado próprio: o teste monta com um `EditorDoChat` de mentira. */
export function TelaDoEditorDoChat({
  editor,
  aba,
  aoEscolherAba,
  aoExcluir,
}: {
  editor: EditorDoChat;
  aba: AbaDoChat;
  aoEscolherAba: (aba: AbaDoChat) => void;
  aoExcluir: () => void;
}) {
  const { salvo } = editor;

  if (editor.carga === "carregando") {
    return (
      <div className={COLUNA}>
        <Caminho />
        <div role="status" className="mt-6 space-y-3">
          <span className="sr-only">Carregando o chat…</span>
          <div aria-hidden="true" className="pn-skeleton h-12 rounded-xl" />
          <div aria-hidden="true" className="pn-skeleton h-72 rounded-xl" />
        </div>
      </div>
    );
  }
  if (editor.carga === "desligado") {
    return (
      <div className={COLUNA}>
        <Caminho />
        <p className="mt-6 text-sm text-neutral-700">O Chat do site ainda não foi liberado para a sua loja.</p>
      </div>
    );
  }
  if (editor.carga === "nao-encontrado") {
    return (
      <div className={COLUNA}>
        <Caminho />
        <p className="mt-6 text-15 text-volt-950">Chat não encontrado.</p>
        <Link href="/painel/chat-do-site" className={cn(SECUNDARIO, "mt-4 self-start")}>
          Ver os chats da loja
        </Link>
      </div>
    );
  }
  if (editor.carga === "erro" || !salvo) {
    return (
      <div className={COLUNA}>
        <Caminho />
        <div className="mt-6">
          <ErroDeCarga titulo="Não deu pra abrir o chat." aoTentarDeNovo={editor.recarregar} />
        </div>
      </div>
    );
  }

  const Aba = ABA_DO_EDITOR[aba];
  return (
    <div className={COLUNA}>
      <Caminho nome={salvo.nome} />
      <header className="mt-2 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">{salvo.nome}</h1>
            <ChipDaSituacao situacao={salvo.situacao} />
          </div>
          <p className="mt-1 text-15 text-slate-600">{situacaoNoCabecalho(salvo)}</p>
        </div>
        <AcoesDoChat editor={editor} aoExcluir={aoExcluir} />
      </header>

      {editor.erro && (
        <div role="alert" className="pn-aviso mt-4 flex flex-wrap items-center gap-3 rounded-[var(--radius-control)]">
          <p className="min-w-0 flex-1 text-15">{editor.erro.mensagem}</p>
          {editor.erro.recarregar && (
            <button type="button" onClick={editor.recarregar} className={SECUNDARIO}>
              Recarregar
            </button>
          )}
        </div>
      )}

      <BarraDeAbas ativa={aba} aoEscolher={aoEscolherAba} />
      <div role="tabpanel" id="painel-da-aba" aria-labelledby={`aba-${aba}`}>
        <Aba editor={editor} />
      </div>
    </div>
  );
}

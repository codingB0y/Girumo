// apps/web/src/components/painel/chat/aba-aparencia.tsx
"use client";

import React, { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";

import { useToast } from "@/components/toast";
import { corDoSeletor } from "@/lib/bio/editor-aparencia";
import { FOTO_ACEITA, problemaDaImagem } from "@/lib/bio/editor-perfil";
import {
  ABRIR_SOZINHO_PADRAO,
  avisoDeContraste,
  fotoNoPainel,
  iniciais,
  ROTULO_DA_LETRA,
  textoDoAbrirSozinho,
  urlDaFoto,
} from "@/lib/chat/aparencia-painel";
import { LETRAS_DO_CHAT, LIMITES_DA_APARENCIA } from "@/lib/chat/schema";
import type { Ajustes, Aparencia } from "@/lib/chat/tipos";
import { uploadMediaFile } from "@/lib/media-upload-client";
import { cn } from "@/lib/utils";

import type { PropsDaAba } from "./abas";
import { PreviaDoChat } from "./previa-do-chat";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const CAMPO =
  "min-h-11 w-full rounded-lg border border-line-200 bg-paper-0 px-3 py-2.5 text-[16px] leading-snug text-volt-950 aria-invalid:border-danger-700 focus-visible:outline-2 focus-visible:outline-cobalt-500";
const ROTULO = "text-15 font-semibold text-volt-950";
const AJUDA = "text-13 text-slate-600";
const AVISO = "text-13 font-medium text-danger-700";
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const PRIMARIO = `inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg bg-cobalt-500 px-5 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const CARTAO = "pn-card grid gap-4 rounded-xl p-4 lg:p-5";
const TITULO = "font-brand text-15 font-bold text-volt-950";
const CAIXA = "flex min-h-11 items-start gap-3 text-15 text-volt-950";
const MARCA = "mt-0.5 h-5 w-5 flex-none accent-cobalt-500";

/** Seletor de cor + o código (#RRGGBB), como na bio; avisa quando o texto em cima fica ilegível. */
function CampoDeCor({ id, rotulo, valor, aoMudar }: { id: string; rotulo: string; valor: string; aoMudar: (cor: string) => void }) {
  const [texto, setTexto] = useState(valor);
  const [valorVisto, setValorVisto] = useState(valor);
  if (valor !== valorVisto) {
    setValorVisto(valor);
    setTexto(valor);
  }
  const aviso = avisoDeContraste(valor);
  function mudar(entrada: string) {
    const cor = corDoSeletor(entrada);
    if (cor) aoMudar(cor);
  }
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={ROTULO}>
        {rotulo}
      </label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          id={id}
          value={valor.toLowerCase()}
          aria-describedby={aviso ? `${id}-aviso` : undefined}
          onChange={(e) => mudar(e.target.value)}
          className={cn("h-11 w-14 flex-none cursor-pointer rounded-lg border border-line-200 bg-paper-0 p-1", FOCO)}
        />
        <input
          type="text"
          aria-label={`${rotulo}, código da cor`}
          value={texto}
          maxLength={7}
          spellCheck={false}
          aria-invalid={corDoSeletor(texto) === null ? true : undefined}
          onChange={(e) => {
            setTexto(e.target.value);
            mudar(e.target.value);
          }}
          onBlur={() => setTexto(valor)}
          className={cn(CAMPO, "w-32 font-data")}
        />
      </div>
      {aviso && (
        <p id={`${id}-aviso`} className={AVISO}>
          {aviso}
        </p>
      )}
    </div>
  );
}

/** Caixa de marcar com o texto ao lado (os interruptores do mockup são caixas). */
function Caixa({ marcada, aoMudar, children, ajuda }: { marcada: boolean; aoMudar: (v: boolean) => void; children: string; ajuda?: string }) {
  return (
    <label className={CAIXA}>
      <input type="checkbox" checked={marcada} onChange={(e) => aoMudar(e.target.checked)} className={MARCA} />
      <span className="grid gap-0.5">
        <span>{children}</span>
        {ajuda && <span className={AJUDA}>{ajuda}</span>}
      </span>
    </label>
  );
}

/** Aba Aparência (PR 9): quem fala, cores e letra, balão, o depois do lead e a prévia de verdade. */
/** Texto livre enquanto digita; só limita e envia quando o número é válido, e acerta no blur. */
function CampoDeSegundos({ valor, aoMudar }: { valor: number; aoMudar: (n: number) => void }) {
  const { abrirSozinhoMin: min, abrirSozinhoMax: max } = LIMITES_DA_APARENCIA;
  const [texto, setTexto] = useState<string | null>(null);
  const limitar = (n: number) => Math.min(max, Math.max(min, Math.round(n)));
  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={texto ?? String(valor)}
      onChange={(e) => {
        setTexto(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value !== "" && Number.isFinite(n) && n >= min && n <= max) aoMudar(Math.round(n));
      }}
      onBlur={(e) => {
        const n = Number(e.target.value);
        aoMudar(limitar(e.target.value === "" || !Number.isFinite(n) ? valor : n));
        setTexto(null);
      }}
      className={cn(CAMPO, "font-data")}
    />
  );
}

export function AbaAparencia({ editor }: PropsDaAba) {
  const toast = useToast();
  const arquivo = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const { edicao, salvo } = editor;
  if (!edicao || !salvo) return <></>;
  const a = edicao.aparencia;
  const ajustes = edicao.ajustes;
  const erro = editor.erro?.campo?.startsWith("aparencia") ? editor.erro.mensagem : null;

  function mudarAparencia(f: (atual: Aparencia) => Aparencia) {
    if (editor.erro?.campo) editor.limparErro();
    editor.mudar((e) => ({ ...e, aparencia: f(e.aparencia) }));
  }
  function mudarBalao(mudanca: Partial<Aparencia["balao"]>) {
    mudarAparencia((x) => ({ ...x, balao: { ...x.balao, ...mudanca } }));
  }
  function mudarCor(chave: keyof Aparencia["cores"], cor: string) {
    mudarAparencia((x) => ({ ...x, cores: { ...x.cores, [chave]: cor } }));
  }
  function mudarAjustes(mudanca: Partial<Ajustes>) {
    if (editor.erro?.campo) editor.limparErro();
    editor.mudar((e) => ({ ...e, ajustes: { ...e.ajustes, ...mudanca } }));
  }

  async function enviarFoto(f: File) {
    const problema = problemaDaImagem(f, "lp-logo");
    if (problema) return toast(problema, "error");
    setEnviando(true);
    try {
      // O upload da bio: direto para o Storage, na loja aberta; o arquivo sai em /api/p/media/<id> no www.
      const { id } = await uploadMediaFile(f, "lp-logo", { naLojaAberta: true });
      mudarAparencia((x) => ({ ...x, foto: urlDaFoto(id) }));
    } catch (e) {
      toast((e as Error).message || "Não deu pra enviar a foto.", "error");
    } finally {
      setEnviando(false);
    }
  }

  const miniatura = fotoNoPainel(a.foto);
  const segundos = a.balao.abrirSozinhoSeg;

  return (
    <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="grid gap-4">
        {erro && (
          <p role="alert" className="rounded-lg border border-danger-700 bg-paper-0 p-3 text-15 text-danger-700">
            {erro}
          </p>
        )}

        <section aria-labelledby="chat-quem-titulo" className={CARTAO}>
          <h2 id="chat-quem-titulo" className={TITULO}>
            Quem fala no chat
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5">
              <span className={ROTULO}>Nome que aparece no topo</span>
              <input
                type="text"
                value={a.nome}
                maxLength={LIMITES_DA_APARENCIA.nome}
                placeholder="Nome da loja"
                onChange={(e) => mudarAparencia((x) => ({ ...x, nome: e.target.value }))}
                className={CAMPO}
              />
            </label>
            <label className="grid gap-1.5">
              <span className={ROTULO}>Linha de baixo</span>
              <input
                type="text"
                value={a.linha}
                maxLength={LIMITES_DA_APARENCIA.linha}
                onChange={(e) => mudarAparencia((x) => ({ ...x, linha: e.target.value }))}
                className={CAMPO}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-14 w-14 flex-none items-center justify-center overflow-hidden rounded-full font-brand text-20 font-bold text-paper-0"
              style={{ backgroundColor: a.cores.topo }}
            >
              {miniatura ? (
                // eslint-disable-next-line @next/next/no-img-element -- miniatura de 56 px; a conversa usa o mesmo endereço sem otimizador
                <img src={miniatura} alt="" className="h-full w-full object-cover" />
              ) : (
                iniciais(a.nome || salvo.nome)
              )}
            </span>
            <input
              ref={arquivo}
              type="file"
              accept={FOTO_ACEITA.join(",")}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void enviarFoto(f);
              }}
            />
            <button type="button" disabled={enviando} onClick={() => arquivo.current?.click()} className={SECUNDARIO}>
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              {enviando ? "Enviando…" : a.foto ? "Trocar a foto" : "Enviar foto ou logo"}
            </button>
            {a.foto && (
              <button type="button" onClick={() => mudarAparencia((x) => ({ ...x, foto: null }))} className={SECUNDARIO}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Tirar a foto
              </button>
            )}
            <p className={cn(AJUDA, "basis-full")}>Sem foto, o chat mostra as iniciais.</p>
          </div>
        </section>

        <section aria-labelledby="chat-cores-titulo" className={CARTAO}>
          <h2 id="chat-cores-titulo" className={TITULO}>
            Cores e letra
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <CampoDeCor id="chat-cor-topo" rotulo="Topo" valor={a.cores.topo} aoMudar={(c) => mudarCor("topo", c)} />
            <CampoDeCor id="chat-cor-botoes" rotulo="Botões" valor={a.cores.botoes} aoMudar={(c) => mudarCor("botoes", c)} />
            <CampoDeCor
              id="chat-cor-respostas"
              rotulo="Respostas do visitante"
              valor={a.cores.respostas}
              aoMudar={(c) => mudarCor("respostas", c)}
            />
          </div>
          <label className="grid max-w-xs gap-1.5">
            <span className={ROTULO}>Letra</span>
            <select
              value={a.letra}
              onChange={(e) => mudarAparencia((x) => ({ ...x, letra: e.target.value as Aparencia["letra"] }))}
              className={CAMPO}
            >
              {LETRAS_DO_CHAT.map((l) => (
                <option key={l} value={l}>
                  {ROTULO_DA_LETRA[l]}
                </option>
              ))}
            </select>
          </label>
        </section>

        <section aria-labelledby="chat-balao-titulo" className={CARTAO}>
          <h2 id="chat-balao-titulo" className={TITULO}>
            Balão flutuante
          </h2>
          <label className="grid gap-1.5">
            <span className={ROTULO}>Texto ao lado do balão</span>
            <input
              type="text"
              value={a.balao.texto}
              maxLength={LIMITES_DA_APARENCIA.textoDoBalao}
              onChange={(e) => mudarBalao({ texto: e.target.value })}
              className={CAMPO}
            />
            <span className={AJUDA}>Deixe vazio para mostrar só o círculo.</span>
          </label>
          <fieldset className="grid gap-1.5">
            <legend className={ROTULO}>Lado da tela</legend>
            <div className="mt-1.5 flex gap-2">
              {(["direita", "esquerda"] as const).map((lado) => (
                <button
                  key={lado}
                  type="button"
                  aria-pressed={a.balao.lado === lado}
                  onClick={() => mudarBalao({ lado })}
                  className={cn(SECUNDARIO, a.balao.lado === lado && "border-2 border-volt-950")}
                >
                  {lado === "direita" ? "Direita" : "Esquerda"}
                </button>
              ))}
            </div>
          </fieldset>
          <Caixa
            marcada={segundos !== null}
            aoMudar={(v) => mudarBalao({ abrirSozinhoSeg: v ? ABRIR_SOZINHO_PADRAO : null })}
          >
            {textoDoAbrirSozinho(segundos)}
          </Caixa>
          {segundos !== null && (
            <label className="ml-8 grid max-w-[12rem] gap-1.5">
              <span className={ROTULO}>Segundos na página antes de abrir</span>
              <CampoDeSegundos valor={segundos} aoMudar={(n) => mudarBalao({ abrirSozinhoSeg: n })} />
            </label>
          )}
          <Caixa marcada={a.balao.telaCheiaNoCelular} aoMudar={(v) => mudarBalao({ telaCheiaNoCelular: v })}>
            No celular, abrir em tela cheia
          </Caixa>
        </section>

        <section aria-labelledby="chat-depois-titulo" className={CARTAO}>
          <h2 id="chat-depois-titulo" className={TITULO}>
            Depois que o lead passa
          </h2>
          <label className="grid gap-1.5">
            <span className={ROTULO}>Horário de atendimento (aparece no final)</span>
            <input
              type="text"
              value={ajustes.horario}
              maxLength={LIMITES_DA_APARENCIA.horario}
              placeholder="Ex.: “A vendedora responde de segunda a sexta, das 8h às 18h.”"
              onChange={(e) => mudarAjustes({ horario: e.target.value })}
              className={CAMPO}
            />
          </label>
          <Caixa marcada={ajustes.abrirWhatsappSozinho} aoMudar={(v) => mudarAjustes({ abrirWhatsappSozinho: v })}>
            Abrir o WhatsApp sozinho depois de 3 segundos
          </Caixa>
          <Caixa marcada={ajustes.reconhecerRetorno} aoMudar={(v) => mudarAjustes({ reconhecerRetorno: v })}>
            Reconhecer quem já respondeu neste aparelho e ir direto ao WhatsApp
          </Caixa>
          <Caixa
            marcada={ajustes.deepLink}
            aoMudar={(v) => mudarAjustes({ deepLink: v })}
            ajuda="Se o aplicativo não abrir, o chat tenta o link normal e o botão continua na tela. É o mesmo jeito dos links de grupo."
          >
            No celular, abrir direto o aplicativo do WhatsApp
          </Caixa>
        </section>

        <div className="flex justify-end">
          <button type="button" disabled={!editor.sujo || editor.salvando} onClick={() => void editor.salvar()} className={PRIMARIO}>
            {editor.salvando ? "Salvando…" : "Salvar aparência"}
          </button>
        </div>
      </div>

      <section aria-labelledby="chat-previa-titulo" className={cn(CARTAO, "lg:sticky lg:top-4 lg:w-[440px]")}>
        <h2 id="chat-previa-titulo" className={TITULO}>
          Como fica no site
        </h2>
        <PreviaDoChat chatId={salvo.id} aparencia={a} />
        <p className={AJUDA}>
          O chat roda dentro de uma moldura própria: as cores e a letra daqui não mexem no site do cliente, e o estilo do site não
          quebra o chat.
        </p>
        <p className={AJUDA}>A prévia usa o roteiro salvo. Para ir até o WhatsApp, use “Abrir conversa de teste” na aba Instalar.</p>
      </section>
    </div>
  );
}

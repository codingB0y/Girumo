// apps/web/src/components/painel/chat/aba-conversas.tsx
"use client";

import React, { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { useToast } from "@/components/toast";
import {
  AVISO_SEM_CONTATO,
  FILTRO_PADRAO,
  horaDoEvento,
  PERIODOS_DAS_CONVERSAS,
  quandoDaConversa,
  ROTULO_DO_PERIODO,
  rotuloDoAnuncio,
  type AnuncioDaVisita,
  type ContadoresDasConversas,
  type CursorDasConversas,
  type DetalheDaConversa,
  type FiltroDasConversas,
  type FiltroDePedido,
  type LinhaDaConversa,
  type OpcoesDasConversas,
  type PeriodoDasConversas,
  type RespostaDasConversas,
  type RespostaDoDetalheDaConversa,
  type SituacaoDaConversa,
  type SituacaoDoFiltro,
} from "@/lib/chat/conversas";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import { AbaEmBreve, type PropsDaAba } from "./abas";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const PRIMARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const SELECT = `min-h-11 rounded-lg border border-line-200 bg-paper-0 px-3 text-15 text-volt-950 disabled:opacity-45 ${FOCO}`;
const TH = "px-3 py-2 text-left text-13 font-semibold text-slate-600";
const TD = "px-3 py-3 align-top text-15 text-volt-950";

const ROTULO_DO_CONTADOR: Record<SituacaoDoFiltro, string> = {
  qualificado: "Qualificados",
  desqualificado: "Desqualificados",
  largou: "Largaram no meio",
};
const CHAVE_DO_CONTADOR: Record<SituacaoDoFiltro, keyof ContadoresDasConversas> = {
  qualificado: "qualificados",
  desqualificado: "desqualificados",
  largou: "largaram",
};
const ROTULO_DA_SITUACAO_DA_CONVERSA: Record<SituacaoDaConversa, string> = {
  qualificado: "Qualificada",
  desqualificado: "Desqualificada",
  largou: "Largou no meio",
  andamento: "Em andamento",
};
const ROTULO_DO_PEDIDO: Record<FiltroDePedido, string> = { todos: "Com e sem pedido", com: "Com pedido", sem: "Sem pedido" };
const SEM_PEDIDO_AINDA = "Pedido no Bling: ainda não. Quando a pessoa comprar com este número, o pedido aparece aqui e em Anúncios.";
const FALHA_DA_PLANILHA = "Não deu pra gerar a planilha. Tente de novo.";

export type CargaDasConversas = "carregando" | "ok" | "erro";

export type PropsDaTelaDasConversas = {
  carga: CargaDasConversas;
  filtro: FiltroDasConversas;
  contadores: ContadoresDasConversas | null;
  opcoes: OpcoesDasConversas | null;
  linhas: LinhaDaConversa[];
  temMais: boolean;
  carregandoMais: boolean;
  baixando: boolean;
  aberta: string | null;
  agora: Date;
  aoFiltrar: (mudanca: Partial<FiltroDasConversas>) => void;
  aoAbrir: (id: string) => void;
  aoCarregarMais: () => void;
  aoBaixar: () => void;
  aoTentarDeNovo: () => void;
  /** O painel de detalhe da linha aberta (ou nada). */
  detalhe: ReactNode;
};

const valorDoAnuncio = (a: AnuncioDaVisita | null) => (a ? JSON.stringify([a.campanha, a.conjunto, a.anuncio]) : "");

function anuncioDoValor(v: string): AnuncioDaVisita | null {
  if (!v) return null;
  const [campanha, conjunto, anuncio] = JSON.parse(v) as [string | null, string | null, string | null];
  return { campanha, conjunto, anuncio };
}

function textoDoAnuncio(a: AnuncioDaVisita): string {
  const r = rotuloDoAnuncio(a);
  return r.detalhe ? `${r.titulo} · ${r.detalhe}` : r.titulo;
}

/** A aba inteira, sem rede nem relógio (testável com `renderToStaticMarkup`). */
export function TelaDasConversas(p: PropsDaTelaDasConversas) {
  const qualificados = p.filtro.situacao === "qualificado";
  return (
    <section aria-labelledby="conversas-titulo" className="mt-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="conversas-titulo" className="font-brand text-20 font-bold text-volt-950">
          Conversas
        </h2>
        <button type="button" className={SECUNDARIO} onClick={p.aoBaixar} disabled={p.baixando}>
          {p.baixando ? "Gerando a planilha…" : "Baixar planilha"}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="group" aria-label="Situação das conversas">
        {(["qualificado", "desqualificado", "largou"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={p.filtro.situacao === s}
            onClick={() => p.aoFiltrar({ situacao: s })}
            className={cn(
              "pn-card rounded-xl p-4 text-left transition-colors",
              p.filtro.situacao === s ? "border-2 border-cobalt-500" : "border border-line-200",
              FOCO,
            )}
          >
            <span className="block text-13 font-semibold text-slate-600">{ROTULO_DO_CONTADOR[s]}</span>
            <span className="font-brand block text-28 font-bold tabular-nums text-volt-950">
              {p.contadores ? p.contadores[CHAVE_DO_CONTADOR[s]].toLocaleString("pt-BR") : "—"}
            </span>
          </button>
        ))}
      </div>
      <p className="text-13 text-slate-600">{ROTULO_DO_PERIODO[p.filtro.periodo]}</p>

      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1 text-13 font-semibold text-slate-600">
          Período
          <select
            className={SELECT}
            value={p.filtro.periodo}
            onChange={(e) => p.aoFiltrar({ periodo: e.target.value as PeriodoDasConversas })}
          >
            {PERIODOS_DAS_CONVERSAS.map((v) => (
              <option key={v} value={v}>
                {ROTULO_DO_PERIODO[v]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-13 font-semibold text-slate-600">
          Etiqueta
          <select
            className={SELECT}
            value={p.filtro.etiqueta ?? ""}
            disabled={!qualificados}
            onChange={(e) => p.aoFiltrar({ etiqueta: e.target.value || null })}
          >
            <option value="">Todas</option>
            {(p.opcoes?.etiquetas ?? []).map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-13 font-semibold text-slate-600">
          Anúncio
          <select
            className={cn(SELECT, "max-w-[22rem]")}
            value={valorDoAnuncio(p.filtro.anuncio)}
            onChange={(e) => p.aoFiltrar({ anuncio: anuncioDoValor(e.target.value) })}
          >
            <option value="">Todos</option>
            {(p.opcoes?.anuncios ?? []).map((a) => (
              <option key={valorDoAnuncio(a)} value={valorDoAnuncio(a)}>
                {textoDoAnuncio(a)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-13 font-semibold text-slate-600">
          Pedido no Bling
          <select
            className={SELECT}
            value={p.filtro.pedido}
            disabled={!qualificados}
            onChange={(e) => p.aoFiltrar({ pedido: e.target.value as FiltroDePedido })}
          >
            {(["todos", "com", "sem"] as const).map((v) => (
              <option key={v} value={v}>
                {ROTULO_DO_PEDIDO[v]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!qualificados && <p className="rounded-lg bg-canvas-100 px-4 py-3 text-13 text-slate-600">{AVISO_SEM_CONTATO}</p>}

      {p.carga === "erro" ? (
        <ErroDeCarga titulo="Não deu pra carregar as conversas." aoTentarDeNovo={p.aoTentarDeNovo} />
      ) : p.carga === "carregando" ? (
        <p className="text-15 text-slate-600" role="status">
          Carregando as conversas…
        </p>
      ) : p.linhas.length === 0 ? (
        <div className="pn-card rounded-xl p-6 text-15 text-slate-600">
          <p>Nenhuma conversa neste período.</p>
          {p.temMais && (
            <button type="button" className={cn(SECUNDARIO, "mt-3")} onClick={p.aoCarregarMais} disabled={p.carregandoMais}>
              {p.carregandoMais ? "Carregando…" : "Carregar mais"}
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse">
              <thead>
                <tr className="border-b border-line-200">
                  <th scope="col" className={TH}>Quando</th>
                  <th scope="col" className={TH}>Lead</th>
                  <th scope="col" className={TH}>Etiqueta</th>
                  <th scope="col" className={TH}>Origem</th>
                  <th scope="col" className={TH}>Pedido no Bling</th>
                </tr>
              </thead>
              <tbody>
                {p.linhas.map((l) => (
                  <LinhaDaTabela key={l.id} linha={l} agora={p.agora} aberta={p.aberta === l.id} aoAbrir={p.aoAbrir} />
                ))}
              </tbody>
            </table>
            {p.temMais && (
              <button type="button" className={cn(SECUNDARIO, "mt-3")} onClick={p.aoCarregarMais} disabled={p.carregandoMais}>
                {p.carregandoMais ? "Carregando…" : "Carregar mais"}
              </button>
            )}
          </div>
          {p.detalhe}
        </div>
      )}
    </section>
  );
}

function LinhaDaTabela({
  linha,
  agora,
  aberta,
  aoAbrir,
}: {
  linha: LinhaDaConversa;
  agora: Date;
  aberta: boolean;
  aoAbrir: (id: string) => void;
}) {
  const qualificada = linha.situacao === "qualificado";
  return (
    <tr className={cn("border-b border-line-200 last:border-b-0", aberta && "bg-canvas-100")}>
      <td className={cn(TD, "whitespace-nowrap text-13")}>{quandoDaConversa(linha.quando, agora)}</td>
      <td className={TD}>
        <button
          type="button"
          onClick={() => aoAbrir(linha.id)}
          aria-expanded={aberta}
          className={cn("text-left underline-offset-2 hover:underline", FOCO)}
        >
          {linha.lead ? (
            <>
              <span className="block font-semibold">{linha.lead.nome}</span>
              <span className="font-data block text-13 text-slate-600">{linha.lead.telefone}</span>
            </>
          ) : (
            <span className="block text-slate-600">Sem nome nem número · ver respostas</span>
          )}
        </button>
      </td>
      <td className={cn(TD, "text-13")}>
        {qualificada ? (linha.etiqueta ?? "—") : linha.situacao === "desqualificado" ? (linha.motivo ?? "Desqualificada") : ROTULO_DA_SITUACAO_DA_CONVERSA[linha.situacao]}
      </td>
      <td className={TD}>
        <span className="block text-13 font-semibold">{linha.origem}</span>
        {linha.anuncio && <span className="block text-13">{linha.anuncio.titulo}</span>}
        {linha.anuncio?.detalhe && <span className="block text-13 text-slate-600">{linha.anuncio.detalhe}</span>}
      </td>
      <td className={cn(TD, "text-13")}>
        {!qualificada ? (
          "—"
        ) : linha.pedido ? (
          <>
            <span className="block font-semibold">{linha.pedido.valor}</span>
            <span className="block text-slate-600">{linha.pedido.quando}</span>
          </>
        ) : (
          <span className="text-slate-600">ainda não</span>
        )}
      </td>
    </tr>
  );
}

function Par({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex justify-between gap-3 py-1">
      <dt className="text-13 text-slate-600">{rotulo}</dt>
      <dd className="text-right text-13 font-semibold text-volt-950">{valor}</dd>
    </div>
  );
}

/** O detalhe de uma conversa. Contato e botões só na qualificada. */
export function PainelDaConversa({ conversa, aoFechar }: { conversa: DetalheDaConversa; aoFechar: () => void }) {
  const [verContato, setVerContato] = useState(false);
  const lead = conversa.lead;
  const titulo = lead ? (lead.nome ?? "Sem nome") : ROTULO_DA_SITUACAO_DA_CONVERSA[conversa.situacao];
  const o = conversa.origem;
  return (
    <aside aria-labelledby="conversa-titulo" className="pn-card w-full rounded-xl p-5 lg:w-[22rem]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 id="conversa-titulo" className="font-brand text-17 font-bold text-volt-950">
            {titulo}
          </h3>
          <p className="text-13 text-slate-600">
            {[ROTULO_DA_SITUACAO_DA_CONVERSA[conversa.situacao], conversa.etiqueta, conversa.motivo].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button type="button" onClick={aoFechar} className={cn("min-h-11 px-2 text-13 text-slate-600", FOCO)}>
          Fechar
        </button>
      </div>

      <h4 className="mt-4 text-13 font-semibold text-volt-950">Respostas</h4>
      <dl>
        {conversa.respostas.map((r, i) => (
          <Par key={`${r.rotulo}-${i}`} rotulo={r.rotulo} valor={r.valor} />
        ))}
        {conversa.email && <Par rotulo="E-mail" valor={conversa.email === "deu" ? "deu o e-mail" : "pulou"} />}
      </dl>

      <h4 className="mt-4 text-13 font-semibold text-volt-950">De onde veio</h4>
      <dl>
        <Par rotulo="Origem" valor={o.rotulo} />
      </dl>
      {o.tipo === "indefinido" && ["Meta", "Instagram", "Facebook", "Threads"].includes(o.rotulo) && (
        <p className="text-13 text-slate-600">
          O link veio de um app do Meta sem UTM de anúncio. Não dá para saber se foi anúncio ou publicação.
        </p>
      )}
      <dl>
        <Par rotulo="Campanha" valor={o.campanha ?? "—"} />
        <Par rotulo="Conjunto" valor={o.conjunto ?? "—"} />
        <Par rotulo="Anúncio" valor={o.anuncio ?? "—"} />
        <Par rotulo="Página de entrada" valor={o.pagina ?? "—"} />
        <Par rotulo="Veio do site" valor={o.site ?? "—"} />
        <Par rotulo="Clique do Meta guardado" valor={o.cliqueDoMeta ? "sim" : "não"} />
        <Par rotulo="Clique do Google guardado" valor={o.cliqueDoGoogle ? "sim" : "não"} />
        <Par
          rotulo="Conversão enviada ao Google Ads"
          valor={o.conversaoGoogleEm ? horaDoEvento(o.conversaoGoogleEm, conversa.comecouEm) : "não"}
        />
      </dl>

      <h4 className="mt-4 text-13 font-semibold text-volt-950">Linha do tempo</h4>
      <ol className="mt-1 flex flex-col gap-1">
        {conversa.linhaDoTempo.map((e, i) => (
          <li key={`${e.em}-${i}`} className="flex gap-3 text-13">
            <span className="font-data w-20 shrink-0 text-slate-600">{horaDoEvento(e.em, conversa.comecouEm)}</span>
            <span className="text-volt-950">{e.texto}</span>
          </li>
        ))}
      </ol>

      {lead && (
        <>
          <p className="mt-4 text-13 text-volt-950">
            {conversa.pedido ? `Pedido no Bling: ${conversa.pedido.valor}, ${conversa.pedido.quando}.` : SEM_PEDIDO_AINDA}
          </p>
          {verContato && <p className="font-data mt-3 text-15 font-semibold text-volt-950">{lead.whatsapp ?? lead.mascarado}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {lead.chamar && (
              <a href={lead.chamar} target="_blank" rel="noopener noreferrer" className={PRIMARIO}>
                Chamar no WhatsApp
              </a>
            )}
            <button type="button" className={SECUNDARIO} aria-pressed={verContato} onClick={() => setVerContato((v) => !v)}>
              {verContato ? "Esconder contato" : "Ver contato"}
            </button>
          </div>
        </>
      )}
    </aside>
  );
}

async function lerJson<T>(r: Response): Promise<T | null> {
  if (!r.ok) return null;
  return (await r.json().catch(() => null)) as T | null;
}

/** O estado e a rede da aba (um chat já publicado). */
function Conversas({ id }: { id: string }) {
  const toast = useToast();
  const base = `/api/chat-do-site/${encodeURIComponent(id)}/conversas`;
  const [filtro, setFiltro] = useState<FiltroDasConversas>(FILTRO_PADRAO);
  const [carga, setCarga] = useState<CargaDasConversas>("carregando");
  const [contadores, setContadores] = useState<ContadoresDasConversas | null>(null);
  const [opcoes, setOpcoes] = useState<OpcoesDasConversas | null>(null);
  const [linhas, setLinhas] = useState<LinhaDaConversa[]>([]);
  const [cursor, setCursor] = useState<CursorDasConversas | null>(null);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  const [detalhe, setDetalhe] = useState<DetalheDaConversa | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const ultima = useRef(0);
  /** A conversa pedida por último: resposta de um clique anterior não abre por cima. */
  const pedidaPorUltimo = useRef<string | null>(null);
  const agora = new Date();

  const pedir = useCallback(
    async (f: FiltroDasConversas) =>
      lerJson<RespostaDasConversas>(
        await authenticatedFetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) }),
      ),
    [base],
  );

  useEffect(() => {
    const esta = ++ultima.current;
    setCarga("carregando");
    setAberta(null);
    setDetalhe(null);
    pedir(filtro)
      .then((r) => {
        if (esta !== ultima.current) return;
        if (!r) return setCarga("erro");
        setContadores(r.contadores);
        setOpcoes(r.opcoes);
        setLinhas(r.linhas);
        setCursor(r.cursor);
        setCarga("ok");
      })
      .catch(() => {
        if (esta === ultima.current) setCarga("erro");
      });
  }, [filtro, pedir, tentativa]);

  const filtrar = (m: Partial<FiltroDasConversas>) =>
    setFiltro((f) => {
      const novo = { ...f, ...m, cursor: null };
      // Etiqueta e pedido só existem para quem passou.
      return novo.situacao === "qualificado" ? novo : { ...novo, etiqueta: null, pedido: "todos" };
    });

  const carregarMais = async () => {
    if (!cursor) return;
    const esta = ultima.current;
    setCarregandoMais(true);
    try {
      const r = await pedir({ ...filtro, cursor });
      if (esta !== ultima.current) return;
      if (!r) return toast("Não deu pra carregar mais conversas.", "error");
      setLinhas((ls) => [...ls, ...r.linhas.filter((l) => !ls.some((x) => x.id === l.id))]);
      setCursor(r.cursor);
    } catch {
      toast("Não deu pra carregar mais conversas.", "error");
    } finally {
      setCarregandoMais(false);
    }
  };

  const abrir = async (sessao: string) => {
    if (aberta === sessao) {
      pedidaPorUltimo.current = null;
      setAberta(null);
      setDetalhe(null);
      return;
    }
    pedidaPorUltimo.current = sessao;
    setAberta(sessao);
    setDetalhe(null);
    try {
      const r = await lerJson<RespostaDoDetalheDaConversa>(await authenticatedFetch(`${base}/${encodeURIComponent(sessao)}`));
      if (pedidaPorUltimo.current !== sessao) return;
      if (!r) return toast("Não deu pra abrir a conversa.", "error");
      setDetalhe(r.conversa);
    } catch {
      toast("Não deu pra abrir a conversa.", "error");
    }
  };

  const baixar = async () => {
    setBaixando(true);
    try {
      const r = await authenticatedFetch(`${base}/planilha`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...filtro, cursor: null }),
      });
      if (r.status === 401) return toast("Sua sessão expirou. Entre de novo para baixar a planilha.", "error");
      if (r.status === 429) return toast("Muitos downloads seguidos. Espere um minuto e tente de novo.", "error");
      if (!r.ok) return toast(FALHA_DA_PLANILHA, "error");
      const nome = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "conversas-do-chat.csv";
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = nome;
      document.body.appendChild(a);
      try {
        a.click();
      } finally {
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
      if (r.headers.get("x-planilha-cortada") === "sim") toast("A planilha saiu com as 2.000 conversas mais novas do filtro.");
    } catch {
      toast(FALHA_DA_PLANILHA, "error");
    } finally {
      setBaixando(false);
    }
  };

  return (
    <TelaDasConversas
      carga={carga}
      filtro={filtro}
      contadores={contadores}
      opcoes={opcoes}
      linhas={linhas}
      temMais={cursor !== null}
      carregandoMais={carregandoMais}
      baixando={baixando}
      aberta={aberta}
      agora={agora}
      aoFiltrar={filtrar}
      aoAbrir={abrir}
      aoCarregarMais={carregarMais}
      aoBaixar={baixar}
      aoTentarDeNovo={() => setTentativa((t) => t + 1)}
      detalhe={
        aberta && detalhe?.id === aberta ? (
          <PainelDaConversa
            key={detalhe.id}
            conversa={detalhe}
            aoFechar={() => {
              pedidaPorUltimo.current = null;
              setAberta(null);
              setDetalhe(null);
            }}
          />
        ) : null
      }
    />
  );
}

/** Aba Conversas (PR 10). Chat nunca publicado ainda não tem conversa. */
export function AbaConversas({ editor }: PropsDaAba) {
  const chat = editor.salvo;
  if (!chat) return <AbaEmBreve titulo="Conversas" texto="Carregando o chat…" />;
  if (chat.versaoPublicada === null) {
    return (
      <AbaEmBreve
        titulo="Conversas"
        texto="Publique o chat para começar a receber conversas. Elas aparecem aqui com as respostas e a origem de cada uma."
      />
    );
  }
  return <Conversas id={chat.id} />;
}

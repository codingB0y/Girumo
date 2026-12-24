// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de aba-plano.tsx).
import React from "react";

import Link from "next/link";
import type { ReactNode } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { HREF_DA_BUSCA } from "@/lib/jornada/busca/aviso";
import {
  celulas, linhasDoTipo, NOME_DO_TIPO_DE_PALAVRA, notaDoQueFalta,
  type FiltroDeTipo, type LinhaDePalavra, type Recomendacao, type RespostaDasPalavras, type TipoDaPalavra,
} from "@/lib/jornada/palavras";
import { ROTULO_DO_CREDITO } from "@/lib/jornada/tela-funil";
import { CREDITOS, type ModeloDeCredito } from "@/lib/jornada/relatorio";
import type { Carga } from "@/lib/painel/types";
import { contagem, dinheiro, ROTULO_DO_ATALHO } from "@/lib/resultados/anuncios-tela";
import { ATALHOS, type AtalhoDoPeriodo } from "@/lib/resultados/periodo-anuncios";
import { cn } from "@/lib/utils";

import { Alternar, BOTAO, CARTAO } from "../funil/alternar";
import { Esqueleto } from "../funil/avisos";
import { SecoesDoResultados } from "../secoes-do-resultados";

const HREF_DO_GOOGLE = "/painel/resultados/rastreamento#fonte-google";
const LINK = "inline-flex min-h-11 items-center font-semibold text-cobalt-500 underline md:min-h-9";
const COR: Record<TipoDaPalavra, string> = { anuncio: "#2E66FF", graca: "#12A594" };
const TIPOS: readonly (readonly [FiltroDeTipo, string])[] = [["todas", "Todas"], ["anuncio", "No anúncio"], ["graca", "De graça"]];

export type PropsDaAbaPalavras = {
  atalho: AtalhoDoPeriodo;
  credito: ModeloDeCredito;
  tipo: FiltroDeTipo;
  aoMudar: (muda: { atalho?: AtalhoDoPeriodo; credito?: ModeloDeCredito }) => void;
  aoFiltrar: (tipo: FiltroDeTipo) => void;
  carga: Carga;
  resposta: RespostaDasPalavras | null;
  erro?: string | null;
  aoTentarDeNovo: () => void;
  planilha: string;
  /** "A etiqueta ainda não mandou visita", quando for o caso. */
  aviso?: ReactNode;
  /** O botão da recomendação de página: só quem tem as páginas liberadas vê. */
  botaoDoBlog?: ReactNode;
};

/** Resultados › Palavras. Só desenha: a leitura vem de `GET /api/jornada/palavras`. */
export function AbaPalavras(p: PropsDaAbaPalavras) {
  const r = p.resposta;
  return (
    <div className="mx-auto max-w-[1100px] space-y-5 px-4 py-6 sm:px-8 lg:py-8">
      <div>
        <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">Resultados</h1>
        <p className="mt-1 text-15 text-slate-600">
          O que as pessoas digitam no Google e quanto cada palavra vende, no anúncio e na busca de graça.
        </p>
      </div>
      <div className="border-b border-line-200">
        <SecoesDoResultados atual="palavras" jornada />
      </div>
      <div className="flex flex-wrap gap-2">
        <Alternar rotulo="Período" opcoes={ATALHOS.map((a) => [a, ROTULO_DO_ATALHO[a]] as const)} atual={p.atalho}
          aoEscolher={(atalho) => p.aoMudar({ atalho })} />
        <Alternar rotulo="A venda vai para" opcoes={CREDITOS.map((c) => [c, ROTULO_DO_CREDITO[c]] as const)} atual={p.credito}
          aoEscolher={(credito) => p.aoMudar({ credito })} />
      </div>
      {p.aviso}

      {p.carga === "erro" ? (
        <ErroDeCarga titulo={p.erro ?? "Não deu para carregar as palavras."} aoTentarDeNovo={p.aoTentarDeNovo} />
      ) : !r ? (
        <Esqueleto />
      ) : (
        <div aria-busy={p.carga === "carregando"} className={cn("space-y-5", p.carga === "carregando" && "opacity-60")}>
          <Conexoes r={r} />
          <Resumo r={r} />
          <Tabela r={r} tipo={p.tipo} aoFiltrar={p.aoFiltrar} planilha={p.planilha} />
          <OQueFazer recomendacoes={r.recomendacoes} botaoDoBlog={p.botaoDoBlog} />
        </div>
      )}
    </div>
  );
}

function Conexoes({ r }: { r: RespostaDasPalavras }) {
  if (r.google.ligada && r.busca.ligada) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {!r.google.ligada && (
        <section className={cn(CARTAO, "space-y-2 p-4")}>
          <p className="text-15 text-volt-950">Sem o Google Ads não dá para saber quanto cada palavra custa.</p>
          <Link href={HREF_DO_GOOGLE} className={BOTAO}>Ligar o Google Ads</Link>
        </section>
      )}
      {!r.busca.ligada && (
        <section className={cn(CARTAO, "space-y-2 p-4")}>
          <p className="text-15 text-volt-950">Sem o Search Console não dá para saber as palavras da busca de graça.</p>
          <Link href={HREF_DA_BUSCA} className={BOTAO}>Ligar a busca de graça</Link>
        </section>
      )}
    </div>
  );
}

const numeroBR = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function Resumo({ r }: { r: RespostaDasPalavras }) {
  const { paga, graca, posicao } = r.resumo;
  const pedidos = (x: { pedidos: number; pagos: number }) => `${contagem(x.pedidos, "pedido", "pedidos")}, ${contagem(x.pagos, "pago", "pagos")}.`;
  const melhorou = posicao.agora !== null && posicao.antes !== null && posicao.agora < posicao.antes;
  return (
    <section aria-label="Resumo" className="grid gap-3 sm:grid-cols-3">
      <Numero rotulo="Vendas pela busca paga" valor={dinheiro(paga.vendido)}
        nota={`${pedidos(paga)} ${paga.semPalavra > 0 ? `${contagem(paga.semPalavra, "sem palavra", "sem palavra")}.` : paga.pedidos > 0 ? "Palavra certa em cada clique." : ""}`} />
      <Numero rotulo="Vendas pela busca de graça" valor={dinheiro(graca.vendido)}
        nota={`${pedidos(graca)} A venda é certa, a palavra é estimada.`} />
      <Numero
        rotulo="Posição média na busca de graça"
        valor={posicao.agora === null ? "–" : numeroBR(posicao.agora)}
        nota={
          posicao.agora !== null && posicao.antes !== null
            ? `Era ${numeroBR(posicao.antes)} há 30 dias. Quanto menor, melhor.`
            : !r.busca.ligada ? "Ligue a busca de graça." : "Quanto menor, melhor."
        }
        destaque={melhorou}
      />
    </section>
  );
}

function Numero({ rotulo, valor, nota, destaque }: { rotulo: string; valor: string; nota: string; destaque?: boolean }) {
  return (
    <div className={cn(CARTAO, "px-4 py-4")}>
      <p className="text-13 text-slate-600">{rotulo}</p>
      <p className="font-brand mt-1 text-28 font-bold tabular-nums text-volt-950">{valor}</p>
      <p className={cn("text-13", destaque ? "text-success-700" : "text-slate-600")}>{nota}</p>
    </div>
  );
}

const dia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

function Gasto({ l, r, texto }: { l: LinhaDePalavra; r: RespostaDasPalavras; texto: string }) {
  // Sem gasto lido não é zero: é o convite para ligar.
  if (l.tipo === "anuncio" && l.resto === null && l.gasto === null && !r.google.lidoAte && !r.google.ligada) {
    return <Link href={HREF_DO_GOOGLE} className="font-semibold text-cobalt-500 underline">ligar o Google Ads</Link>;
  }
  return <>{texto}</>;
}

function Nome({ l }: { l: LinhaDePalavra }) {
  return (
    <span className={cn("min-w-0 [overflow-wrap:anywhere]", l.resto && "font-normal text-slate-600")}>
      {l.nome}
      {l.pagina && <span className="block font-normal text-slate-600">entrou por {l.pagina}</span>}
    </span>
  );
}

function Tipo({ tipo }: { tipo: TipoDaPalavra }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden="true" className="h-2.5 w-2.5 flex-none rounded-[3px]" style={{ background: COR[tipo] }} />
      {NOME_DO_TIPO_DE_PALAVRA[tipo]}
    </span>
  );
}

function Tabela({ r, tipo, aoFiltrar, planilha }: {
  r: RespostaDasPalavras; tipo: FiltroDeTipo; aoFiltrar: (t: FiltroDeTipo) => void; planilha: string;
}) {
  const linhas = linhasDoTipo(r.linhas, tipo);
  const colunas = ["Posição", "Cliques", "Contatos", "Vendido", ...(r.veGasto ? ["Gasto", "Retorno"] : [])];
  const valores = (l: LinhaDePalavra): ReactNode[] => {
    const c = celulas(l);
    return [c.posicao, c.cliques, c.contatos, c.vendido, ...(r.veGasto ? [<Gasto key="g" l={l} r={r} texto={c.gasto} />, c.retorno] : [])];
  };
  const mostradas = (t: TipoDaPalavra) => r.linhas.filter((l) => l.tipo === t && l.resto === null).length;
  const cortadas = (["anuncio", "graca"] as const).filter((t) => (tipo === "todas" || tipo === t) && r.totais[t] > mostradas(t));
  const falta = notaDoQueFalta(r.semPalavra);

  return (
    <section aria-label="Palavras" className={cn(CARTAO, "pt-4")}>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 pb-3 sm:px-5">
        <h2 className="font-brand text-16 font-bold text-volt-950">Palavras</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Alternar rotulo="Tipo de busca" opcoes={TIPOS} atual={tipo} aoEscolher={aoFiltrar} />
          <a href={`${planilha}&tipo=${tipo}`} download className={BOTAO}>Baixar planilha</a>
        </div>
      </div>
      {linhas.length === 0 ? (
        <p className="border-t border-line-200 px-4 py-6 text-13 text-slate-600 sm:px-5">Nada para mostrar neste período.</p>
      ) : (
        <>
          <table className="hidden w-full border-collapse text-13 md:table">
            <thead>
              <tr className="border-b border-line-200 text-slate-600">
                <th scope="col" className="px-5 py-2 text-left font-medium">Palavra</th>
                <th scope="col" className="px-2 py-2 text-left font-medium">Tipo</th>
                {colunas.map((c) => (
                  <th key={c} scope="col" className="px-2 py-2 text-right font-medium last:pr-5">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id} className="border-b border-line-200 last:border-b-0 hover:bg-hover-ficha">
                  <th scope="row" className="px-5 py-2.5 text-left font-medium text-volt-950"><Nome l={l} /></th>
                  <td className="px-2 py-2.5"><Tipo tipo={l.tipo} /></td>
                  {valores(l).map((v, n) => (
                    <td key={colunas[n]} className="whitespace-nowrap px-2 py-2.5 text-right font-data tabular-nums text-volt-950 last:pr-5">{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="md:hidden">
            {linhas.map((l) => (
              <li key={l.id} className="space-y-2 border-t border-line-200 px-4 py-3 text-13 font-medium text-volt-950">
                <div className="flex items-start justify-between gap-3">
                  <Nome l={l} />
                  <span className="font-normal text-slate-600"><Tipo tipo={l.tipo} /></span>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {valores(l).map((v, n) => (
                    <div key={colunas[n]} className="flex justify-between gap-2">
                      <dt className="font-normal text-slate-600">{colunas[n]}</dt>
                      <dd className="min-w-0 text-right font-data tabular-nums [overflow-wrap:anywhere]">{v}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="space-y-1 border-t border-line-200 px-4 py-3 text-13 text-slate-600 sm:px-5">
        <p>
          ≈ é estimativa. Na busca de graça o Google informa quantos cliques cada palavra deu em cada página, mas não diz quem
          clicou. A Girumo divide as vendas de cada página de entrada pelas palavras que levaram até ela.
        </p>
        {r.busca.lidoAte && <p>Busca de graça lida até {dia(r.busca.lidoAte)}: o Google fecha cada dia com 2 a 3 dias de atraso.</p>}
        {r.google.lidoAte && <p>Google Ads lido até {dia(r.google.lidoAte)}.</p>}
        {falta && <p>{falta}</p>}
        {cortadas.map((t) => (
          <p key={t}>
            {NOME_DO_TIPO_DE_PALAVRA[t]}: mostrando {mostradas(t).toLocaleString("pt-BR")} de {r.totais[t].toLocaleString("pt-BR")} palavras.
          </p>
        ))}
      </div>
    </section>
  );
}

function OQueFazer({ recomendacoes, botaoDoBlog }: { recomendacoes: Recomendacao[]; botaoDoBlog?: ReactNode }) {
  if (recomendacoes.length === 0) return null;
  return (
    <section aria-label="O que fazer com isso">
      <h2 className="font-brand mb-2.5 text-20 font-bold text-volt-950">O que fazer com isso</h2>
      <div className="grid gap-3 md:grid-cols-3">
        {recomendacoes.map((x) => (
          <div key={x.tipo} className={cn(CARTAO, "flex flex-col gap-2 p-4")}>
            <h3 className="text-15 font-semibold text-volt-950">{x.titulo}</h3>
            <p className="text-15 text-slate-600">{x.texto}</p>
            <div className="mt-auto">
              {x.tipo === "verba" && (
                <a href="https://ads.google.com/" target="_blank" rel="noreferrer" className={LINK}>Abrir no Google Ads</a>
              )}
              {x.tipo === "pagina" && botaoDoBlog}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

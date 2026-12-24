"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { montarContexto } from "@/lib/modelos/contexto";
import { renderPagina } from "@/lib/modelos/render";
import type { RespostaDoEditor } from "@/lib/modelos/painel-api";
import type { Conteudo, Modelo } from "@/lib/modelos/tipos";

import { produtosVisiveis, type ProdutoDoEditor } from "./formulario";
import { alturaDoDocumento, escalaDaPrevia, pontoNoIframe, retanguloNaCaixa, type Retangulo } from "./geometria";

export type Largura = "celular" | "computador";
/** `daLista` sobe a cada escolha feita na lista de partes: é quando a prévia rola até a parte. */
export type Selecao = { parte: string; daLista: number };

type Props = {
  modelo: Modelo;
  resposta: RespostaDoEditor;
  conteudo: Conteudo;
  escondidas: readonly string[];
  produtos: readonly ProdutoDoEditor[] | null;
  largura: Largura;
  selecao: Selecao;
  aoEscolherParte: (parte: string) => void;
};

const BASE: Record<Largura, number> = { celular: 390, computador: 1280 };
/** Altura com que a página é medida: `vh` do CSS vale sobre ela e não cresce sem fim. */
const ALTURA_BASE = 780;
const ESPERA_MS = 300;

function htmlDaPrevia(p: Pick<Props, "modelo" | "resposta" | "conteudo" | "escondidas" | "produtos">): string {
  const { modelo, resposta, conteudo, escondidas } = p;
  const contexto = montarContexto({
    modelo,
    modo: "previa",
    conteudo,
    marca: resposta.marca,
    lugar: { uso: "girumo", loja: resposta.endereco ?? "loja" },
    escondidas,
    produtos: produtosVisiveis(p.produtos),
    caminho: resposta.pagina.caminho,
    moldura: resposta.blog?.moldura,
    artigos: resposta.blog?.artigos,
    grupos: Object.fromEntries(resposta.campanhas.flatMap((c) => (c.slug ? [[c.id, c.slug]] : []))),
  });
  const busca = { titulo: resposta.pagina.nome, descricao: "", imagem: null, indexar: false, canonica: null };
  return renderPagina({ modelo, contexto, busca, medidor: null, rastreio: { pixel: null, ga4: null } }, { modo: "previa", nonce: null });
}

/**
 * A página no iframe, com a MESMA função da pública. `allow-same-origin` e nunca `allow-scripts`: nada roda lá dentro.
 * O iframe tem a altura do conteúdo, quem rola é a caixa de fora, e o clique cai numa camada por cima (sem listener
 * dentro do iframe, que o Safari não entrega).
 */
export function Previa({ modelo, resposta, conteudo, escondidas, produtos, largura, selecao, aoEscolherParte }: Props) {
  const dados = useMemo(() => ({ modelo, resposta, conteudo, escondidas, produtos }), [modelo, resposta, conteudo, escondidas, produtos]);
  const [mostrados, setMostrados] = useState(dados);
  useEffect(() => {
    if (mostrados === dados) return;
    const espera = setTimeout(() => setMostrados(dados), ESPERA_MS);
    return () => clearTimeout(espera);
  }, [dados, mostrados]);
  const html = useMemo(() => htmlDaPrevia(mostrados), [mostrados]);

  const coluna = useRef<HTMLDivElement>(null);
  const rolagem = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const [larguraDaColuna, setLarguraDaColuna] = useState(0);
  const [altura, setAltura] = useState(ALTURA_BASE);
  const [destaque, setDestaque] = useState<Retangulo | null>(null);
  /** Sobe a cada medição: o destaque é refeito sem que escolher outra parte meça a página de novo. */
  const [medicoes, setMedicoes] = useState(0);
  const base = BASE[largura];
  const escala = escalaDaPrevia(larguraDaColuna, base);
  const visivel = escala > 0;

  useEffect(() => {
    const alvo = coluna.current;
    if (!alvo) return;
    const observador = new ResizeObserver(([e]) => setLarguraDaColuna(e.contentRect.width));
    observador.observe(alvo);
    return () => observador.disconnect();
  }, []);

  const elementoDaParte = useCallback(
    (parte: string) => iframe.current?.contentDocument?.querySelector(`[data-parte="${CSS.escape(parte)}"]`) ?? null,
    [],
  );
  const destacar = useCallback(() => {
    const r = elementoDaParte(selecao.parte)?.getBoundingClientRect();
    setDestaque(r ? { left: r.left, top: r.top, width: r.width, height: r.height } : null);
  }, [elementoDaParte, selecao.parte]);

  /** Uma vez por carga. Escondido (aba fechada no celular) mede 0: mede de novo quando aparecer. */
  const medir = useCallback(() => {
    const quadro = iframe.current;
    const documento = quadro?.contentDocument;
    if (!quadro || !documento || !quadro.clientWidth) return;
    const ajustar = () => {
      quadro.style.height = `${ALTURA_BASE}px`;
      const rolagemDoDocumento = alturaDoDocumento(documento);
      if (rolagemDoDocumento === null) return;
      const medida = Math.max(ALTURA_BASE, rolagemDoDocumento);
      quadro.style.height = `${medida}px`;
      setAltura(medida);
      setMedicoes((n) => n + 1);
    };
    ajustar();
    // A fonte da página pode chegar depois do `load` e mudar a altura: mede de novo quando ela estiver pronta.
    void documento.fonts?.ready.then(() => {
      if (quadro.contentDocument === documento && quadro.clientWidth) ajustar();
    });
  }, []);

  useEffect(() => {
    if (visivel) medir();
  }, [visivel, medir]);
  useEffect(destacar, [destacar, medicoes]);

  const vista = useRef(selecao.daLista);
  useEffect(() => {
    // Sem medição a caixa ainda tem a altura base, e a rolagem pararia no meio.
    if (selecao.daLista === vista.current || !visivel || !medicoes) return;
    vista.current = selecao.daLista;
    const r = elementoDaParte(selecao.parte)?.getBoundingClientRect();
    if (r) rolagem.current?.scrollTo({ top: Math.max(0, r.top * escala - 12), behavior: "smooth" });
  }, [selecao, escala, visivel, medicoes, elementoDaParte]);

  function aoClicar(e: React.MouseEvent<HTMLDivElement>) {
    const ponto = pontoNoIframe({ x: e.clientX, y: e.clientY }, e.currentTarget.getBoundingClientRect(), escala);
    const alvo = ponto && iframe.current?.contentDocument?.elementFromPoint(ponto.x, ponto.y)?.closest("[data-parte]");
    const parte = alvo?.getAttribute("data-parte");
    if (parte) aoEscolherParte(parte);
  }

  const caixa = destaque && retanguloNaCaixa(destaque, escala);
  return (
    <div className="grid justify-items-center gap-2">
      <div ref={coluna} className="w-full">
        <div
          className="mx-auto overflow-hidden rounded-xl bg-paper-0 shadow-[0_18px_40px_-26px_rgb(7_25_35/0.45)] ring-1 ring-line-200"
          style={{ width: base * escala }}
        >
          <div ref={rolagem} className="h-[min(720px,calc(100dvh-220px))] min-h-[420px] overflow-y-auto overflow-x-hidden">
            <div className="relative overflow-hidden" style={{ height: altura * escala }}>
              <iframe
                // Trocar de largura recarrega: a altura é medida de novo.
                key={largura}
                ref={iframe}
                title="Prévia da página"
                srcDoc={html}
                sandbox="allow-same-origin"
                tabIndex={-1}
                onLoad={medir}
                className="absolute left-0 top-0 block origin-top-left border-0"
                style={{ width: base, transform: `scale(${escala})` }}
              />
              {/* Só mouse e toque: pelo teclado, a lista de partes faz o mesmo. */}
              <div aria-hidden="true" className="absolute inset-0 cursor-pointer" onClick={aoClicar} />
              {caixa && <div aria-hidden="true" className="pointer-events-none absolute rounded-sm outline outline-2 -outline-offset-2 outline-cobalt-500" style={caixa} />}
            </div>
          </div>
        </div>
      </div>
      <p className="text-center text-13 text-slate-600">Role para ver tudo. Escreva ao lado e veja mudar aqui.</p>
    </div>
  );
}

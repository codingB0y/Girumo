"use client";

import { createContext, useContext, useEffect, useReducer, type Dispatch, type ReactNode } from "react";
import { reais } from "@/components/home/reais";
import {
  chegamCem,
  CLIENTES,
  comecaLotacao,
  comecaVendas,
  entre,
  POST_DE_EXEMPLO,
  type Chaves,
  type Lotacao,
  type Numeros,
  type Vendas,
} from "./contas";
import { k } from "./css";
import { FOTOS } from "./imagens";

/**
 * Tudo o que a visitante escolhe mora aqui, só na memória desta página: nada vai para armazenamento, endereço,
 * medição ou requisição (é o que a página promete). O nome da loja só sai na mensagem do WhatsApp que ela abre.
 */
export interface Estado extends Chaves {
  loja: string;
  texto: string;
  /** "" enquanto é a foto de partida; "minha" é a que ela escolheu do aparelho. */
  foto: string;
  fotoSrc: string;
  fotoAlt: string;
  grupos: number;
  posts: number;
  minutos: number;
  fase: "exemplo" | "escrevendo" | "postando" | "saiu";
  feitos: number;
  /** O último grupo acabou de receber: é o que ganha a animação. */
  novo: boolean;
  pausa: number;
  /** Horas em segundos do dia. O primeiro HTML tem hora fixa, para não divergir do navegador. */
  inicio: number;
  agora: number;
  passo: number;
  escolhendo: boolean;
  lotacao: Lotacao;
  vendas: Vendas;
}

const INICIAL: Estado = {
  loja: "",
  texto: POST_DE_EXEMPLO,
  foto: "",
  fotoSrc: FOTOS[0].src,
  fotoAlt: FOTOS[0].alt,
  grupos: 36,
  posts: 2,
  minutos: 1,
  anuncio: false,
  insta: false,
  bling: false,
  monta: false,
  fase: "exemplo",
  feitos: 22,
  novo: false,
  pausa: 0,
  inicio: 14 * 3600 + 28 * 60 + 20,
  agora: 14 * 3600 + 43 * 60,
  passo: 1200,
  escolhendo: false,
  lotacao: comecaLotacao(36),
  vendas: comecaVendas(36),
};

export type Acao =
  | { tipo: "escrever"; agora: number }
  | { tipo: "loja"; valor: string; agora: number }
  | { tipo: "texto"; valor: string; agora: number }
  | { tipo: "texto-vazio" }
  | { tipo: "escolher"; aberto: boolean }
  | { tipo: "foto"; foto: string; src: string; alt: string }
  | { tipo: "grupos"; valor: number; agora: number }
  | { tipo: "conta"; qual: "posts" | "minutos"; passo: number }
  | { tipo: "chave"; qual: keyof Chaves; ligada: boolean }
  | { tipo: "exemplo"; parado?: boolean }
  | { tipo: "postar"; agora: number; parado: boolean }
  | { tipo: "tique" }
  | { tipo: "acabou" }
  | { tipo: "chegam" }
  | { tipo: "comprou"; cliente: number; valor: number }
  | { tipo: "soma"; cliente: number; valor: number }
  | { tipo: "relogio"; agora: number };

/** Mexeu em algo do post: o exemplo para e a lista volta a ficar na fila. */
function escrevendo(e: Estado, agora: number): Estado {
  if (e.fase === "escrevendo" || e.fase === "postando") return e;
  return { ...e, fase: "escrevendo", feitos: 0, novo: false, agora };
}

function reduz(e: Estado, a: Acao, numeros: Numeros): Estado {
  switch (a.tipo) {
    case "escrever":
      return escrevendo(e, a.agora);
    case "loja":
      return { ...escrevendo(e, a.agora), loja: a.valor };
    case "texto":
      return { ...escrevendo(e, a.agora), texto: a.valor };
    case "texto-vazio":
      return e.texto.trim() ? e : { ...e, texto: POST_DE_EXEMPLO };
    case "escolher":
      return { ...e, escolhendo: a.aberto };
    case "foto":
      return { ...e, foto: a.foto, fotoSrc: a.src, fotoAlt: a.alt, escolhendo: false };
    case "grupos": {
      const grupos = entre(a.valor, numeros.limites.grupos);
      if (e.fase === "postando" || grupos === e.grupos) return e;
      return { ...escrevendo(e, a.agora), grupos, lotacao: comecaLotacao(grupos), vendas: comecaVendas(grupos) };
    }
    case "conta":
      return { ...e, [a.qual]: entre(e[a.qual] + a.passo, numeros.limites[a.qual]) };
    case "chave":
      return { ...e, [a.qual]: a.ligada };
    case "exemplo": {
      if (e.fase !== "exemplo") return e;
      if (a.parado) return { ...e, feitos: e.grupos, novo: false };
      if (e.feitos < e.grupos) return { ...e, feitos: e.feitos + 1, novo: true };
      const pausa = e.pausa + 1;
      return pausa > 4 ? { ...e, pausa: 0, feitos: 0, novo: false } : { ...e, pausa };
    }
    case "postar": {
      if (e.fase === "postando") return e;
      const passo = Math.min(620, Math.max(130, 8800 / e.grupos));
      const base = { ...e, inicio: a.agora, agora: a.agora, passo, escolhendo: false, novo: false };
      return a.parado ? { ...base, fase: "saiu", feitos: e.grupos } : { ...base, fase: "postando", feitos: 0 };
    }
    case "tique":
      return e.fase === "postando" && e.feitos < e.grupos ? { ...e, feitos: e.feitos + 1, novo: true } : e;
    case "acabou":
      return e.fase === "postando" ? { ...e, fase: "saiu", feitos: e.grupos, novo: false } : e;
    case "chegam":
      return { ...e, lotacao: chegamCem(e.lotacao, e.grupos, numeros) };
    case "comprou": {
      const { g } = e.vendas.clientes[a.cliente];
      const achou = `${CLIENTES[a.cliente].nome} está no VIP ${g}. ${reais(a.valor)} somados lá.`;
      return { ...e, vendas: { ...e.vendas, achou } };
    }
    case "soma": {
      const { g } = e.vendas.clientes[a.cliente];
      const grupos = e.vendas.grupos.map((x) => (x.g === g ? { ...x, v: x.v + a.valor } : x));
      return { ...e, vendas: { ...e.vendas, grupos, subiu: g } };
    }
    case "relogio":
      return { ...e, agora: a.agora };
  }
}

export function agoraEmSegundos(): number {
  const d = new Date();
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
}

export const parado = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const pequena = () => window.innerWidth < 700;
export const comoRolar = (): ScrollBehavior => (parado() ? "instant" : "smooth");

const Contexto = createContext<{ estado: Estado; faz: Dispatch<Acao>; visto: boolean; numeros: Numeros } | null>(null);

export function useEstado() {
  const contexto = useContext(Contexto);
  if (!contexto) throw new Error("useEstado fora de <Pagina>");
  return contexto;
}

/** A raiz da página: guarda o estado, roda o relógio do post e marca o que está na tela. */
export function Pagina({ numeros, children }: { numeros: Numeros; children: ReactNode }) {
  const [estado, faz] = useReducer((e: Estado, a: Acao) => reduz(e, a, numeros), INICIAL);
  const [tela, marca] = useReducer(
    (a: { visto: boolean; noFim: boolean; rodape: boolean }, b: Partial<typeof a>) => ({ ...a, ...b }),
    { visto: true, noFim: false, rodape: false },
  );
  const { fase, feitos, grupos, passo, fotoSrc } = estado;

  useEffect(() => {
    faz({ tipo: "relogio", agora: agoraEmSegundos() });
    const observar = (seletor: string, opcoes: IntersectionObserverInit, achou: (vista: boolean) => void) => {
      const alvo = document.querySelector(seletor);
      const olho = new IntersectionObserver((es) => achou(es[es.length - 1].isIntersecting), opcoes);
      if (alvo) olho.observe(alvo);
      return olho;
    };
    const olhos = [
      observar("#topo", { rootMargin: "-120px 0px -30% 0px" }, (visto) => marca({ visto })),
      observar("#fim", { threshold: 0.25 }, (noFim) => marca({ noFim })),
      observar("footer", {}, (rodape) => marca({ rodape })),
    ];
    return () => olhos.forEach((olho) => olho.disconnect());
  }, []);

  useEffect(() => {
    if (fase !== "exemplo") return;
    if (parado()) {
      faz({ tipo: "exemplo", parado: true });
      return;
    }
    const relogio = window.setInterval(() => {
      if (tela.visto && !document.hidden) faz({ tipo: "exemplo" });
    }, 1200);
    return () => window.clearInterval(relogio);
  }, [fase, tela.visto]);

  // Um intervalo só para o post inteiro: reagendar a cada grupo somaria o tempo de desenho.
  useEffect(() => {
    if (fase !== "postando") return;
    const relogio = window.setInterval(() => faz({ tipo: "tique" }), passo);
    return () => window.clearInterval(relogio);
  }, [fase, passo]);

  const chegouEmTodos = fase === "postando" && feitos >= grupos;
  useEffect(() => {
    if (!chegouEmTodos) return;
    const fim = window.setTimeout(() => faz({ tipo: "acabou" }), 700);
    return () => window.clearTimeout(fim);
  }, [chegouEmTodos]);

  // A foto dela é liberada quando troca e quando a página sai.
  useEffect(() => {
    if (!fotoSrc.startsWith("blob:")) return;
    return () => URL.revokeObjectURL(fotoSrc);
  }, [fotoSrc]);

  return (
    <Contexto.Provider value={{ estado, faz, visto: tela.visto, numeros }}>
      <div
        className={k("pg")}
        data-longe={tela.visto ? undefined : ""}
        data-saiu={fase === "saiu" ? "" : undefined}
        data-nofim={tela.noFim || tela.rodape ? "" : undefined}
      >
        {children}
      </div>
    </Contexto.Provider>
  );
}

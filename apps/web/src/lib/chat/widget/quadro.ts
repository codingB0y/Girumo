/**
 * Decisões do carregador que não precisam do navegador (PR 6): de onde veio o script, quais mensagens valem,
 * que tamanho e lugar o iframe ocupa, e como abrir o WhatsApp na página de cima. O `carregador.ts` só
 * aplica o que sai daqui.
 */
import { planoDeAbertura, ehCelular, type Abertura } from "./abrir-whatsapp";
import { lerDaConversa, type DaConversa } from "./mensagens";

/** Sem `pronto` neste tempo (site fora da lista, rede caída), o iframe sai da página em silêncio. */
export const DESISTE_MS = 15_000;
/** Altura do encaixado quando `data-altura` falta ou está fora de 320 a 2000. */
export const ALTURA_DO_ENCAIXE = 640;
/** Acima de quase tudo que um site põe na tela. */
export const CAMADA = 2147483000;
/** Marca o iframe do chat na página do cliente (e2e e conferência no DevTools). */
export const ATRIBUTO_DO_QUADRO = "data-girumo-chat-quadro";

export type Tamanho = Extract<DaConversa, { tipo: "tamanho" }>;
/** A janela da página de cima: largura do layout, altura e topo do `visualViewport` (o teclado entra aqui). */
export type Vista = { largura: number; altura: number; topo: number };
/** Propriedades CSS do iframe. Sempre as mesmas nove chaves, para a troca de modo não deixar resto. */
export type Estilo = Record<string, string>;

/** Origem do `src` do `w.js`: a base do iframe e o único destino do `postMessage`. */
export function baseDoScript(src: string, pagina: string): string | null {
  try {
    const u = new URL(src, pagina);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** Só vale mensagem do NOSSO iframe (`source`) e da origem do script (`origin`), com a forma do contrato. */
export function mensagemDoQuadro(
  e: { source: unknown; origin: string; data: unknown },
  quadro: { janela: unknown; base: string },
): DaConversa | null {
  if (!quadro.janela || e.source !== quadro.janela || e.origin !== quadro.base) return null;
  return lerDaConversa(e.data);
}

export function alturaDoEncaixe(atributo: string | null): number {
  const n = atributo ? parseInt(atributo, 10) : NaN;
  return n >= 320 && n <= 2000 ? n : ALTURA_DO_ENCAIXE;
}

function caixa(
  position: string,
  lugar: { top: string; right: string; bottom: string; left: string },
  width: string,
  height: string,
  visivel: boolean,
): Estilo {
  return {
    position,
    top: lugar.top,
    right: lugar.right,
    bottom: lugar.bottom,
    left: lugar.left,
    width,
    height,
    visibility: visivel ? "visible" : "hidden",
    "pointer-events": visivel ? "auto" : "none",
  };
}

const SOLTO = { top: "auto", right: "auto", bottom: "auto", left: "auto" };

/**
 * Onde e de que tamanho fica o iframe. `t` é o último `tamanho` (ou `null` antes do `pronto`); `encaixe` é a
 * altura do bloco `[data-girumo-chat-inline]`, quando o iframe está nele. Escondido é tamanho 0 e
 * `visibility: hidden`, nunca `display: none` (a conversa mede o balão). `balao` e `painel` encostam no
 * canto: a borda de 16 px já vem dentro do tamanho pedido. A altura nunca passa da janela.
 */
export function estiloDoQuadro(t: Tamanho | null, vista: Vista, encaixe: number | null, semBalao: boolean): Estilo {
  if (encaixe !== null) {
    const visivel = t !== null && t.modo !== "oculto";
    return caixa("relative", SOLTO, "100%", visivel ? `${encaixe}px` : "0", visivel);
  }
  const canto = { top: "auto", right: "0", bottom: "0", left: "auto" };
  if (t === null || t.modo === "oculto" || t.modo === "inline" || (t.modo === "balao" && semBalao)) {
    return caixa("fixed", canto, "0", "0", false);
  }
  if (t.modo === "tela") {
    return caixa("fixed", { top: `${vista.topo}px`, right: "auto", bottom: "auto", left: "0" }, "100%", `${vista.altura}px`, true);
  }
  const lado = t.lado === "esquerda" ? { top: "auto", right: "auto", bottom: "0", left: "0" } : canto;
  const largura = Math.min(t.largura, vista.largura);
  const altura = Math.min(t.altura, vista.altura);
  return caixa("fixed", lado, `${largura}px`, `${altura}px`, true);
}

/**
 * Como a página de cima abre o destino. `sozinho` (a contagem de 3 s) só vale no celular: no computador nada
 * abre sem clique (Review Focus 7). O resto é o `planoDeAbertura` do PR 5.
 */
export function aberturaPedida(m: { https: string; deep: string | null; sozinho: boolean }, ua: string): Abertura | null {
  if (m.sozinho && !ehCelular(ua)) return null;
  // Defesa além do `lerDaConversa`: o que vai para o `location` é https de verdade, sem credencial no
  // endereço. O host fica livre de propósito (o link `/r/` da campanha pode estar no domínio da loja).
  try {
    const u = new URL(m.https);
    if (u.protocol !== "https:" || u.username || u.password) return null;
  } catch {
    return null;
  }
  if (m.deep !== null && m.deep.indexOf("whatsapp://send?") !== 0) return null;
  return planoDeAbertura({ ua, https: m.https, deep: m.deep });
}

/**
 * Aba nova no computador. Sem `noopener` na chamada porque com ele o `open` sempre devolve `null` e não dá
 * para saber se o navegador barrou; o `opener` é cortado logo em seguida. Barrado (o Safari pode tratar o
 * clique que veio do iframe como pop-up): abre na mesma aba, para a visita não ficar sem saída.
 */
export function abrirEmAba(
  w: { open(url: string, alvo: string): { opener: unknown } | null; location: { href: string } },
  url: string,
): "aba" | "mesma-aba" {
  const aba = w.open(url, "_blank");
  if (aba) {
    try {
      aba.opener = null;
    } catch {
      // Já é de outra origem: nada a cortar.
    }
    return "aba";
  }
  w.location.href = url;
  return "mesma-aba";
}

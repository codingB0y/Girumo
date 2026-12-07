/**
 * Abrir o WhatsApp (ou o link do grupo) a partir do fim qualificado. Usado pelos DOIS pacotes: pela
 * conversa quando aberta direto (`/chat/<id>` fora de iframe) e pelo carregador (PR 6), que navega a
 * página do cliente quando a conversa embutida pede (`whatsapp`).
 *
 * Mesma receita da tela de entrada dos grupos (`lib/campaigns/entry-page.ts`): no celular tenta o
 * esquema `whatsapp://` e, se a página continua visível depois de 1200 ms (o app não abriu), cai no
 * `https`. No computador o esquema abre nada ou pede confirmação: vai direto o `https`, em aba nova.
 * Iframe de outra origem não abre esquema externo com segurança: por isso, embutido, quem chama isto é
 * a página de cima.
 */

/** A regra de `isMobileUa` (`lib/links/deep-link.ts`), repetida para o pacote não sair de `lib/chat` (o teste trava as duas iguais). */
export const CELULAR_RE = /Android|iPhone|iPad|iPod/i;

/** Depois do esquema, quanto esperar antes de cair no `https`. */
export const ESPERA_DO_DEEP_MS = 1200;

export type Abertura = { primeiro: string; depois: string | null; esperaMs: number; novaAba: boolean };

export function ehCelular(ua: string): boolean {
  return CELULAR_RE.test(ua);
}

/** Decide sem tocar no navegador (testável). */
export function planoDeAbertura(a: { ua: string; https: string; deep: string | null }): Abertura {
  if (!ehCelular(a.ua)) return { primeiro: a.https, depois: null, esperaMs: 0, novaAba: true };
  if (a.deep) return { primeiro: a.deep, depois: a.https, esperaMs: ESPERA_DO_DEEP_MS, novaAba: false };
  return { primeiro: a.https, depois: null, esperaMs: 0, novaAba: false };
}

export function abrirWhatsapp(a: { https: string; deep: string | null }, w: Window = window): void {
  const p = planoDeAbertura({ ua: w.navigator.userAgent, https: a.https, deep: a.deep });
  if (p.novaAba) {
    w.open(p.primeiro, "_blank", "noopener");
    return;
  }
  w.location.href = p.primeiro;
  const depois = p.depois;
  if (depois) {
    w.setTimeout(() => {
      // Página ainda na frente: o app não abriu (não instalado, ou o navegador do Instagram segurou).
      if (w.document.visibilityState === "visible") w.location.href = depois;
    }, p.esperaMs);
  }
}

/**
 * A barra do aviso de cookies (`/j/a.js`), que a etiqueta baixa só quando falta a resposta. No topo, para não cobrir o
 * botão de comprar nem o chat, e um degrau abaixo deles (2147483000). Estilo só por `style.cssText`: a CSP de muito site não aceita `<style>`.
 * Os lados contam o recorte da câmera, com o celular deitado: nas páginas-modelo, a página vai até a borda.
 */
import type { JanelaDoAviso } from "./aviso";

/** Os dois iguais, de propósito: recusar tem o mesmo peso de aceitar. */
const BOTAO =
  "flex:1 1 0;min-width:0;min-height:44px;box-sizing:border-box;padding:8px;background:#fff;color:#111;border:1px solid #111;border-radius:6px;font:inherit;cursor:pointer";

let aberto: (() => void) | undefined;

(window as unknown as JanelaDoAviso).GirumoAviso = (texto, link, escolher, voltar) => {
  if (aberto) return aberto;
  const { body } = document;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, dentro?: string): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    e.style.cssText = css;
    if (dentro) e.textContent = dentro;
    return e;
  };
  const host = el("div", "display:block");
  const barra = el(
    "div",
    "position:fixed;top:0;left:0;right:0;z-index:2147482999;max-height:60vh;overflow:auto;box-sizing:border-box;padding:12px max(12px,env(safe-area-inset-right,0px)) 12px max(12px,env(safe-area-inset-left,0px));background:#fff;color:#111;border-bottom:1px solid #111;font-family:system-ui,-apple-system,sans-serif;font-size:14px;line-height:1.4;text-align:left",
  );
  barra.setAttribute("role", "region");
  barra.setAttribute("aria-label", "Aviso de cookies");
  // Só quem pediu para reabrir é levado até a barra; na abertura sozinha o foco fica onde está.
  if (voltar) barra.setAttribute("tabindex", "-1");
  barra.appendChild(el("div", "", texto));
  if (link && link.indexOf("https://") === 0) {
    const a = el("a", "display:inline-block;padding:4px 0;color:#111;text-decoration:underline", "Política de privacidade");
    a.href = link;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    barra.appendChild(a);
  }

  const antes = body.style.paddingTop;
  const fechar = (): void => {
    if (aberto !== fechar) return;
    aberto = undefined;
    const dentro = document.activeElement === host;
    host.remove();
    body.style.paddingTop = antes;
    if (voltar && dentro) voltar.focus();
  };
  const linha = el("div", "display:flex;gap:8px;margin-top:8px");
  (
    [
      ["pode", "Pode"],
      ["so_medir", "Só medir a visita"],
    ] as const
  ).forEach(([resposta, rotulo]) => {
    const b = el("button", BOTAO, rotulo);
    b.type = "button";
    b.onclick = () => {
      fechar();
      escolher(resposta);
    };
    linha.appendChild(b);
  });
  barra.appendChild(linha);
  barra.onkeydown = (e) => {
    if (e.key === "Escape") fechar();
  };

  host.attachShadow({ mode: "open" }).appendChild(barra);
  body.insertBefore(host, body.firstChild);
  body.style.paddingTop = `${(parseFloat(getComputedStyle(body).paddingTop) || 0) + barra.offsetHeight}px`;
  if (voltar) barra.focus();
  return (aberto = fechar);
};

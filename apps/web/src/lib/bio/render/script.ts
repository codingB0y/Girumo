/**
 * O JS inline da página do link da bio, devolvido sem a tag (o `index.ts` o
 * embrulha em `<script nonce>`). Nenhum texto do lojista entra aqui: o script
 * só lê `data-*` que o renderizador emite (uuid da página e do link, tipo de
 * lista fechada, CNPJ sem pontuação, só [0-9A-Z]) e, com rastreio, os dois ids que passam nas
 * regras abaixo. A exceção é a Jornada: os endereços dos links, em JSON sem "<".
 * PR 3a: "Abrindo…", balanço do toque e "Copiado"; PR 4b: o
 * beacon do toque; PR 7: Pixel da Meta (PageView, Contact, BioToque) e GA4
 * (page_view, bio_toque) — nunca Lead, que é do /r/ (spec §4, §14.8).
 */

/** As regras do §4 de novo: o documento já passou pelo zod no salvar, mas só id que passa AQUI entra no JS (spec §10). */
const ID_PIXEL = /^\d{5,20}$/;
const ID_GA4 = /^G-[A-Z0-9]{4,28}$/; // teto de 30 caracteres no total, o max(30) do zod

/** O snippet oficial do Pixel, o mesmo do /r/ (`entry-page.ts`) e das LPs, com o `d` (document) da página. */
const SNIPPET_DO_PIXEL =
  "!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,d,'script','https://connect.facebook.net/en_US/fbevents.js');";

/**
 * O aviso de cookies da loja, ausente sem aviso (o JS sai byte a byte como sempre). Sem `pode`, o Pixel e o GA4 nascem com
 * a permissão negada; a etiqueta a concede depois, pelo `window.fbq` e pelo `window.gtag`.
 */
export type PermissaoDaPagina = { pode: boolean };

/** Ao abrir: Pixel (PageView) e GA4 (o `config` manda o page_view). Cada um no seu try: um não derruba o outro nem a página. */
function aoAbrir(pixel: string, ga4: string, aviso?: PermissaoDaPagina): string {
  const nega = !!aviso && !aviso.pode;
  const revoga = nega ? 'window.fbq("consent","revoke");' : "";
  const padrao = nega
    ? 'gt("consent","default",{ad_storage:"denied",analytics_storage:"denied",ad_user_data:"denied",ad_personalization:"denied"});'
    : "";
  const meta = pixel
    ? `try{${SNIPPET_DO_PIXEL}${revoga}window.fbq("set","autoConfig",false,${JSON.stringify(pixel)});window.fbq("init",${JSON.stringify(pixel)});window.fbq("track","PageView")}catch(x){}`
    : "";
  const google = ga4
    ? `try{var w=window,gt=${aviso ? "w.gtag=" : ""}function(){w.dataLayer.push(arguments)};w.dataLayer=w.dataLayer||[];${padrao}gt("js",new Date());gt("config",${JSON.stringify(ga4)});var g=d.createElement("script");g.async=!0;g.src=${JSON.stringify(`https://www.googletagmanager.com/gtag/js?id=${ga4}`)};d.head.appendChild(g)}catch(x){}`
    : "";
  return meta || google ? `;${meta}${google}` : "";
}

/**
 * No toque de um botão (`k` = data-tipo): Contact no WhatsApp e BioToque nos outros; bio_toque no GA4.
 * Nunca Lead. O "Como chegar" só conta quando o <details> abre — a mesma regra do beacon do 4b (no clique
 * o `open` ainda é o de antes): se o 4b mudar a dele, mudar esta junto.
 */
function noToque(pixel: string, ga4: string): string {
  const meta = pixel
    ? 'try{if(k==="whatsapp")window.fbq("track","Contact");else window.fbq("trackCustom","BioToque",{botao:k})}catch(x){}'
    : "";
  const google = ga4 ? 'try{gt("event","bio_toque",{botao:k})}catch(x){}' : "";
  return meta || google ? `;if(k&&(a.tagName!=="SUMMARY"||!a.parentNode.open)){${meta}${google}}` : "";
}

/**
 * Fechar o `<details>` esconde o vídeo mas não para o som: pausa o arquivo e recarrega o player
 * (YouTube/Vimeo não pausam sem a API deles). O `toggle` não borbulha, por isso a captura.
 */
const PARA_O_VIDEO =
  ';d.addEventListener("toggle",function(e){var t=e.target,v;if(t.open||!t.querySelector)return;if((v=t.querySelector("video")))v.pause();if((v=t.querySelector("iframe")))v.src=v.src},!0)';

/** `toque` e `fim` vazios = o JS de antes do PR 7, byte a byte (o JS é ES5 e sem "<": nunca fecha o <script>). */
function montar(toque: string, fim: string): string {
  return [
    "(function(){",
    'var d=document,s=d.getElementById("lk-status"),t=0,q=0,',
    'M={whatsapp:"Abrindo o WhatsApp…",grupo:"Abrindo o grupo…",link:"Abrindo…"};',
    'function diz(x){if(!s)return;s.textContent=x;clearTimeout(t);if(x)t=setTimeout(function(){s.textContent=""},3000)}',
    'd.addEventListener("click",function(e){',
    'var a=e.target&&e.target.closest?e.target.closest("[data-link],[data-copiar]"):null;if(!a)return;',
    'var c=a.getAttribute("data-copiar");',
    // Copiar CNPJ: `q` é o timer do "Copiado", um só (outro toque recomeça os 2,2 s); recusado ou sem a API, `f` avisa.
    'if(c!==null){var n=navigator.clipboard,f=function(){diz("Não foi possível copiar o CNPJ.")};',
    "if(n&&n.writeText)n.writeText(c).then(function(){",
    'a.textContent="Copiado";diz("CNPJ copiado.");clearTimeout(q);q=setTimeout(function(){a.textContent="Copiar CNPJ"},2200)},f);else f();return}',
    'a.classList.remove("lk-toque");void a.offsetWidth;a.classList.add("lk-toque");',
    'setTimeout(function(){a.classList.remove("lk-toque")},1600);',
    // Beacon (PR 4b). No clique o `open` do <details> ainda é o de antes: aberto = este toque fecha, não conta.
    // Sempre `navigator.sendBeacon(…)`: a função solta (`var b=navigator.sendBeacon`) dá "Illegal invocation".
    'var p=d.body.getAttribute("data-pagina");',
    'if(p&&navigator.sendBeacon&&(a.tagName!=="SUMMARY"||!a.parentNode.open))navigator.sendBeacon("/api/p/bio/toque",JSON.stringify({p:p,l:a.getAttribute("data-link")}));',
    'var k=a.getAttribute("data-tipo");if(k&&M.hasOwnProperty(k))diz(M[k])',
    toque, // PR 7: eventos do toque (vazio sem rastreio)
    "});",
    'addEventListener("pageshow",function(){diz("")})',
    fim, // PR 7: Pixel e GA4 ao abrir (vazio sem rastreio)
    "})();",
  ].join("");
}

/** A visita da Jornada: o endereço de cada link que muda com ela, por id do link, e se a URL da página trouxe `gv`. */
export type JornadaDaPagina = { links: Record<string, string>; tirarGv: boolean };

/** No toque, e não no HTML: o `gv` vale 2 minutos, e a página fica aberta mais que isso. */
function comVisita(links: Record<string, string>): string {
  if (Object.keys(links).length === 0) return "";
  const mapa = JSON.stringify(links).replace(/</g, "\\u003c");
  return `;var h=(${mapa})[a.getAttribute("data-link")];if(h)a.href=h.replace(/([?&]gv=\\w{26}\\.\\w{26}\\.)\\w+/,function(x,y){return y+Math.floor(Date.now()/6e4).toString(36)})`;
}

/** O `gv` da Girumo (o formato do `GV_RE` de `medidor/links.ts`) sai do endereço; o resto da busca fica byte a byte. */
const TIRA_O_GV =
  ';try{var l=location,b=l.search.slice(1).split("&").filter(function(p){return!/^gv=[0-9a-hjkmnp-tv-z]{26}\\.[0-9a-hjkmnp-tv-z]{26}\\.[0-9a-z]{1,8}\\.[\\w-]+$/.test(p)}).join("&");history.replaceState(null,"",l.pathname+(b?"?"+b:"")+l.hash)}catch(x){}';

export function scriptDaPagina(o: {
  rastreio: { metaPixelId: string; ga4Id: string } | null;
  video?: boolean;
  jornada?: JornadaDaPagina;
  aviso?: PermissaoDaPagina;
}): string {
  const r = o.rastreio;
  // typeof: o RegExp.test converte array/número em string e deixaria passar um valor que não é texto.
  const pixel = r && typeof r.metaPixelId === "string" && ID_PIXEL.test(r.metaPixelId) ? r.metaPixelId : "";
  const ga4 = r && typeof r.ga4Id === "string" && ID_GA4.test(r.ga4Id) ? r.ga4Id : "";
  return montar(
    `${comVisita(o.jornada?.links ?? {})}${noToque(pixel, ga4)}`,
    // Antes do Pixel e do GA4, que mandam o endereço da página.
    `${o.video ? PARA_O_VIDEO : ""}${o.jornada?.tirarGv ? TIRA_O_GV : ""}${aoAbrir(pixel, ga4, o.aviso)}`,
  );
}

/** Só o Pixel (PageView) e o GA4 (page_view) ao abrir, para as páginas-modelo (`lib/modelos/render.ts`); "" sem id válido. */
export function scriptDeRastreio(r: { pixel: string | null; ga4: string | null }, aviso?: PermissaoDaPagina): string {
  const pixel = typeof r.pixel === "string" && ID_PIXEL.test(r.pixel) ? r.pixel : "";
  const ga4 = typeof r.ga4 === "string" && ID_GA4.test(r.ga4) ? r.ga4 : "";
  const abrir = aoAbrir(pixel, ga4, aviso);
  return abrir ? `(function(){var d=document${abrir}})()` : "";
}

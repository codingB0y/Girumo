/**
 * A gaveta com as contas (M10b): linha por produto, CEP à vista, entrega escolhida e produtos + frete = total. Sobre a
 * gaveta do M9a: o script da sacola desenha e avisa (`girumo:desenho`, `girumo:opcoes`), este aqui só redesenha.
 *
 * Quem liga: `CSS_DA_SACOLA + CSS_DA_GAVETA_COMPLETA` no `css` (com as cores da Loja), `SCRIPT_DA_SACOLA` e depois
 * `SCRIPT_DA_GAVETA` no `script`, `gavetaCompleta(c)` no fim do `corpo` e `PARTE_DA_GAVETA` nos campos.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { dinheiroDoBrinde, ICONE_DO_BRINDE, textoOuPadrao } from "../brinde";
import { textoCru } from "../partes";
import { QUANTIDADE_MAX, ITENS_MAX } from "../sacola/guardada";
import { gavetaDaSacola } from "../sacola/marcacao";
import type { ContextoDaPagina, Parte } from "../tipos";
import { CSS_DA_GAVETA } from "./css";

/** Os textos que o script escreve: o campo é `sacola_<chave>` e vale o da direita quando a loja deixa em branco. */
const TEXTOS = {
  pagar: ["Botão de pagar", 30, "Fechar o pedido"],
  vazia: ["Sacola vazia", 140, "Nada por aqui ainda. Escolha um produto e ele aparece aqui."],
  cada: ["Depois do preço de cada um", 20, "cada"],
  cep: ["Pergunta do CEP", 40, "Para onde vai a entrega?"],
  produtos: ["Linha dos produtos", 20, "Produtos"],
  frete: ["Linha do frete", 20, "Entrega"],
  total: ["Linha do total", 20, "Total"],
  sem_cep: ["Frete antes do CEP", 30, "informe o CEP"],
  no_pagamento: ["Frete sem entrega escolhida", 30, "no pagamento"],
  mais_frete: ["Depois do total sem frete", 20, "+ frete"],
  gratis: ["Frete sem custo", 20, "Grátis"],
  prazo: ["Prazo de cada entrega ({prazo} vira os dias)", 40, "Entrega em {prazo}"],
} as const;

/** A meta do brinde (F3). Fora de `TEXTOS`: sem brinde, a página não leva nada disto. */
const TEXTOS_DO_BRINDE = [
  { id: "falta", nome: "Brinde: enquanto falta", max: 90, promessa: true, ajuda: "{falta} é quanto falta, {brinde} é o brinde e {minimo}, o valor da compra." },
  { id: "ganhou", nome: "Brinde: depois de ganhar", max: 90, promessa: true, ajuda: "{brinde} é o brinde. Sem valor mínimo, é a frase que aparece sempre." },
  { id: "curto", nome: "Brinde: nome curto", max: 24, ajuda: "Vai embaixo da barra e nas contas. Em branco, o nome do produto." },
  { id: "mais", nome: "Brinde: segunda linha do botão de pôr mais um", max: 50, promessa: true },
] as const;

export const PARTE_DA_GAVETA: Parte = {
  id: "gaveta", nome: "Sacola",
  campos: [
    { id: "sacola_titulo", nome: "Título", tipo: "texto", max: 30, opcional: true },
    { id: "sacola_nota", nome: "Observação embaixo do total", tipo: "texto", max: 200, promessa: true, opcional: true },
    { id: "sacola_continuar", nome: "Botão de voltar", tipo: "texto", max: 30, opcional: true },
    ...Object.entries(TEXTOS).map(([id, [nome, max]]) => ({ id: `sacola_${id}`, nome, tipo: "texto" as const, max, opcional: true as const })),
    ...TEXTOS_DO_BRINDE.map(({ id, ...t }) => ({ ...t, id: `sacola_brinde_${id}`, tipo: "texto" as const, opcional: true as const })),
  ],
};

/** Para o `exemplo` do modelo: os textos já vêm escritos no editor. */
export const EXEMPLO_DA_GAVETA = Object.fromEntries(Object.entries(TEXTOS).map(([id, [, , texto]]) => [`sacola_${id}`, texto]));

/** A caixa da meta, vazia e escondida: quem a preenche é o script, com o total que o servidor confirmou. "" sem brinde. */
function metaDoBrinde(c: ContextoDaPagina): string {
  const b = c.brinde;
  if (!b) return "";
  const meu = (id: (typeof TEXTOS_DO_BRINDE)[number]["id"]) => textoCru(c.conteudo, `sacola_brinde_${id}`);
  const semMinimo = b.minimo === null;
  const links = c.venda?.links ?? {};
  const dados = {
    nome: b.nome,
    minimo: b.minimo,
    curto: (meu("curto") || "{brinde}").replaceAll("{brinde}", () => b.nome),
    falta: textoOuPadrao(meu("falta"), "Faltam {falta} para ganhar {brinde}", semMinimo ? ["minimo", "falta"] : []),
    ganhou: textoOuPadrao(meu("ganhou"), semMinimo ? "Todo pedido leva {brinde}" : "Você ganhou {brinde}!", semMinimo ? ["minimo", "falta"] : ["falta"]),
    mais: textoOuPadrao(meu("mais"), "e o brinde vai junto", semMinimo ? ["minimo", "falta"] : []),
    // Os nomes do que o botão de pôr mais um pode oferecer: o que tem link de pagamento e estoque.
    nomes: semMinimo ? {} : Object.fromEntries(c.produtos.filter((p) => p.temEstoque && Object.hasOwn(links, p.sku)).map((p) => [p.sku, p.nome])),
  };
  const barra = b.minimo === null
    ? ""
    : `<div class="gs-barra" aria-hidden="true"><i></i><b></b></div><p class="gs-marca" aria-hidden="true"><span>${escapeHtml(dados.curto)}</span><small>${dinheiroDoBrinde(b.minimo)}</small></p>`;
  return (
    `<div class="gs-meta" data-brinde="${escapeHtml(JSON.stringify(dados))}" hidden>${ICONE_DO_BRINDE}<p class="gs-frase" tabindex="-1"></p>` +
    `${barra}<button type="button" class="gs-um" hidden></button></div>`
  );
}

export function gavetaCompleta(c: ContextoDaPagina): string {
  const contas = Object.fromEntries(Object.entries(TEXTOS).map(([id, [, , padrao]]) => [id, textoCru(c.conteudo, `sacola_${id}`) || padrao]));
  return gavetaDaSacola(c, {
    titulo: textoCru(c.conteudo, "sacola_titulo"), nota: textoCru(c.conteudo, "sacola_nota"), continuar: textoCru(c.conteudo, "sacola_continuar"), contas,
    meta: metaDoBrinde(c),
  });
}

/** A gaveta rola inteira: o topo gruda em cima e as contas embaixo. Entra depois do CSS da sacola. */
const SO_DAS_CONTAS = `
.gs.gs-c{overflow-y:auto;overscroll-behavior:contain;line-height:1.5;scroll-padding-top:60px}
.gs.gs-c>*{flex:none}
.gs.gs-c .gs-topo{position:sticky;top:0;z-index:2;height:auto;padding:12px 16px}
.gs.gs-c .gs-topo h2{line-height:1.5}
.gs.gs-c .gs-topo .gs-fechar{position:absolute;top:10px;right:10px;height:44px;margin:0;padding:0;font-size:0}
.gs-c .gs-fechar::after{content:"\\2715";font-size:18px}
.gs-c .gs-aviso.gs-ok{position:absolute;width:1px;height:1px;margin:0;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.gs.gs-c .gs-aviso:not(.gs-ok):not(:empty){position:sticky;top:60px;z-index:2;background:var(--papel)}
.gs.gs-c .gs-itens{overflow:visible;padding:6px 16px 0}
.gs.gs-c .gs-itens li{align-items:center;border-bottom:1px solid var(--fio)}
.gs.gs-c .gs-itens li+li{border-top:0}
.gs.gs-c .gs-itens li.gs-vazia{display:block;padding:28px 0;border:0;color:var(--tinta-2)}
.gs-c .gs-nome small{display:block;margin-top:2px;font-size:13px;font-weight:400;line-height:1.5;color:var(--tinta-2)}
.gs.gs-c .gs-preco{align-self:start;line-height:1.5}
.gs.gs-c .gs-mexe{display:contents}
.gs-c .gs-qtd{grid-column:1;justify-self:start;display:inline-flex;align-items:center;border:2px solid var(--fio);border-radius:12px;background:var(--branco)}
.gs.gs-c .gs-qtd button{width:44px;min-width:44px;height:44px;min-height:44px;padding:0;border:0;border-radius:0;background:none;font-size:20px;font-weight:700}
.gs.gs-c .gs-qtd button[aria-disabled=true]{opacity:1;color:color-mix(in srgb,var(--tinta) 30%,transparent)}
.gs-c .gs-qtd .gs-n{display:block;min-width:26px;height:auto;border:0;background:none;text-align:center;font-variant-numeric:tabular-nums}
.gs.gs-c .gs-mexe .gs-tirar{grid-column:2;justify-self:end;min-width:44px;min-height:44px;margin:0;padding:0;text-align:right}
.gs.gs-c .gf{display:block;max-height:none;overflow:visible;margin:16px 16px 0;line-height:1.5}
.gs.gs-c .gf[hidden]{display:none}
.gs-c .gf>label{display:block;margin:0 0 8px;font-size:14px;font-weight:700}
.gs.gs-c .gf input{height:48px;border:2px solid color-mix(in srgb,var(--tinta) 22%,transparent);border-radius:12px;background:var(--papel);color:var(--tinta);font-size:17px;letter-spacing:.04em}
.gs.gs-c .gf input:focus{border-color:var(--azul)}
.gs.gs-c .gf-linha input:focus-visible{outline:2px solid transparent;outline-offset:0}
.gs.gs-c .gf button{flex:none;height:48px;border-radius:12px}
.gs-c .gf .gf-erro:not(:empty),.gs-c .gf-resultado:not(:empty){margin-top:8px;font-size:13.5px;font-weight:400;color:var(--tinta-2)}
.gs-c .gf-resultado ul,.gs-c .gf-resultado p{display:none}
.gs-c .gf-so{margin:-4px 0 12px;font-size:13.5px;font-weight:400;color:var(--tinta-2)}
.gs-c .gf-opcoes{margin:12px 0 0;padding:0;border:0;min-width:0}
.gs-c .gf-opcao{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center;margin:0 0 8px;padding:12px;border:2px solid var(--fio);border-radius:12px;cursor:pointer;font-size:14.5px;font-weight:600}
.gs-c .gf-opcao:has(input:checked){border-color:var(--azul);background:color-mix(in srgb,var(--azul) 6%,transparent)}
.gs.gs-c .gf-opcao input{width:20px;height:20px;min-height:0;margin:0;padding:0;accent-color:var(--azul)}
.gs-c .gf-opcao small{display:block;font-size:12.5px;font-weight:500;color:var(--tinta-2)}
.gs-c .gf-opcao b{font-variant-numeric:tabular-nums}
.gs-c .gs-pe{position:sticky;bottom:0;z-index:1;margin-top:auto;padding:14px 16px calc(16px + env(safe-area-inset-bottom,0px));background:var(--papel);box-shadow:0 -12px 24px -18px rgb(8 22 40 / .5)}
.gs-c .gs-pe[hidden]{display:none}
.gs.gs-c .gs-fim{margin:0;padding:0;box-shadow:none}
.gs-c .gs-contas{margin:0 0 12px}
.gs-c .gs-contas div{display:flex;justify-content:space-between;gap:12px;padding:3px 0;font-size:14.5px}
.gs-c .gs-contas dt{color:var(--tinta-2)}
.gs-c .gs-contas dd{margin:0;text-align:right;font-weight:700;font-variant-numeric:tabular-nums}
.gs-c .gs-contas .gs-soma{margin-top:4px;padding-top:8px;border-top:2px dashed color-mix(in srgb,var(--tinta) 25%,transparent);font-size:18px}
.gs-c .gs-contas .gs-soma dt{color:var(--tinta);font-weight:800}
.gs-c .gs-contas .gs-soma dd{font-weight:900;color:var(--tinta-2)}
.gs.gs-c .gs-pagar{gap:10px;margin:0;padding:0 20px;line-height:1.15;letter-spacing:-.01em;box-shadow:0 6px 0 var(--laranja-escuro),0 18px 30px -12px rgb(8 22 40 / .65)}
.gs.gs-c .gs-pagar+.gs-pagar,.gs.gs-c .gs-fim p+a,.gs.gs-c .gs-fim a+p{margin-top:12px}
.gs-c .gs-pagar i{font-style:normal;font-size:20px}
.gs.gs-c .gs-rodape{padding:0}
.gs.gs-c .gs-continuar{margin-top:8px}
@media (max-height:600px){.gs-c .gs-pe{position:static}}
.gs-c .gs-meta{position:relative;overflow:hidden;display:grid;grid-template-columns:28px minmax(0,1fr);gap:0 10px;align-items:center;margin:14px 16px 2px;padding:14px 14px 10px;border-radius:16px;background:var(--kraft);box-shadow:inset 0 0 0 1px rgb(215 168 90 / .55)}
.gs-c .gs-meta>svg{width:28px;height:28px;color:var(--carimbo)}
.gs-c .gs-frase{font-size:14.5px;font-weight:600;line-height:1.35}
.gs-c .gs-frase b{font-weight:800}
.gs-c .gs-frase:focus{outline:none}
.gs-c .gs-frase:focus-visible{outline:3px solid;outline-offset:2px}
.gs-c .gs-barra{grid-column:1/-1;position:relative;height:10px;margin:14px 30px 0;border-radius:5px;background:color-mix(in srgb,var(--tinta) 14%,transparent)}
.gs-c .gs-barra i{display:block;width:0;height:100%;border-radius:5px;background:var(--carimbo)}
.gs-c .gs-barra b{position:absolute;top:-3px;right:-8px;width:16px;height:16px;border-radius:50%;background:var(--branco);box-shadow:inset 0 0 0 2px color-mix(in srgb,var(--tinta) 30%,transparent)}
.gs-c .gs-meta.gs-cheia .gs-barra b{background:var(--carimbo);box-shadow:inset 0 0 0 3px var(--branco),0 0 0 2px var(--carimbo)}
.gs-c .gs-marca{grid-column:1/-1;margin:8px 0 0;padding:0 8px;text-align:right;line-height:1.25}
.gs-c .gs-marca span{display:block;font-size:12px;font-weight:700}
.gs-c .gs-marca small{display:block;font-size:11px;color:var(--tinta-2)}
.gs.gs-c .gs-um{grid-column:1/-1;width:100%;min-height:48px;margin-top:10px;padding:8px 12px;border:2px solid var(--carimbo);border-radius:12px;background:var(--branco);color:var(--tinta);font-size:14.5px;font-weight:800;line-height:1.3}
.gs-c .gs-um small{display:block;font-size:12.5px;font-weight:500;color:var(--tinta-2)}
@media (prefers-reduced-motion:no-preference){.gs-c .gs-barra i{transition:width .7s ease-out}.gs-c .gs-brilha::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(100deg,transparent 35%,rgb(255 255 255 / .8) 50%,transparent 65%);animation:gs-brilho 1.1s ease-out both}@keyframes gs-brilho{from{transform:translateX(-100%)}to{transform:translateX(100%)}}}
`.replace(/\n/g, "");

export const CSS_DA_GAVETA_COMPLETA = CSS_DA_GAVETA + SO_DAS_CONTAS;

/**
 * Vai depois do `SCRIPT_DA_SACOLA`. Os valores saem da última conferência do servidor (`girumo:desenho`) e a entrega, das
 * opções que ainda valem (`girumo:opcoes`); nada é lido do texto da tela.
 */
export const SCRIPT_DA_GAVETA = `(function () {
  var d = document, g = d.querySelector("dialog[data-sacola-textos]");
  if (!g) return;
  var t = JSON.parse(g.getAttribute("data-sacola-textos"));
  function q(s) { return g.querySelector(s); }
  function el(tag, cls, txt) { var e = d.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function reais(v) {
    var casas = Math.round(v * 100) % 100 ? 2 : 0;
    return "R$\\u00a0" + v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
  }
  var lista = q("[data-sacola-itens]"), fim = q("[data-sacola-fim]"), pe = q(".gs-pe"), aviso = q("[data-sacola-aviso]");
  var frete = q("[data-sacola-frete]"), sacola = null, opcoes = null, escolha = 0, contas = null, dito = "";
  var falado = el("p", "gs-sr");
  falado.setAttribute("aria-live", "polite");
  g.appendChild(falado);
  var meta = q(".gs-meta"), m = meta && JSON.parse(meta.getAttribute("data-brinde")), premio = false;
  var antes, toque = 0, brilhou = false, semMais = {}, ditoDoBrinde = "", tocou = 0, voz, frase, um;
  if (meta) {
    frase = meta.querySelector(".gs-frase");
    um = meta.querySelector(".gs-um");
    voz = el("p", "gs-sr");
    voz.setAttribute("aria-live", "polite");
    g.appendChild(voz);
    // Quem pôs algo agora há pouco: só um toque da pessoa faz a caixa brilhar.
    d.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("[data-sacola-por],[data-acao=mais]");
      if (a) toque = Number(a.getAttribute("data-sacola-preco")) || 1;
    }, true);
    // Um toque duplo no botão da caixa não pode pôr dois: espera a sacola ser desenhada de novo.
    um.addEventListener("click", function (e) {
      if (Date.now() - tocou < 8000) { e.preventDefault(); e.stopPropagation(); }
      else tocou = Date.now();
    });
    meta.addEventListener("animationend", function () { meta.classList.remove("gs-brilha"); });
    // O foco já lê a frase: a região viva não precisa repetir.
    frase.addEventListener("focus", function () { ditoDoBrinde = frase.textContent; });
  }

  function escrever(onde, modelo, falta) {
    onde.textContent = "";
    modelo.split(/(\{brinde\}|\{falta\}|\{minimo\})/).forEach(function (x) {
      if (x === "{brinde}") onde.appendChild(el("b", "", m.nome));
      else if (x === "{falta}") onde.appendChild(el("b", "", reais(falta / 100)));
      else onde.appendChild(d.createTextNode(x === "{minimo}" ? reais(m.minimo) : x));
    });
  }

  /** O mais barato que sozinho fecha a diferença (em centavos): o que já está na sacola ganha o empate. */
  function sugestao(itens, falta) {
    var melhor = null, tem = {};
    // A Yampi só soma no mesmo pedido o que se paga no mesmo endereço.
    var caixa = new URL(sacola.pagamentos[0].url).host;
    function ver(sku, nome, preco, naSacola) {
      var c = Math.round(preco * 100);
      if (c >= falta && (!melhor || c < melhor.c)) melhor = { sku: sku, nome: nome, preco: preco, c: c, naSacola: naSacola };
    }
    itens.forEach(function (i) {
      tem[i.sku] = 1;
      if (i.quantidade < ${QUANTIDADE_MAX} && !semMais[i.sku]) ver(i.sku, i.nome, i.preco, true);
    });
    if (itens.length < ${ITENS_MAX}) {
      [].forEach.call(d.querySelectorAll("[data-sacola-por]"), function (a) {
        var sku = a.getAttribute("data-sacola-por");
        if (!g.contains(a) && !tem[sku] && !semMais[sku] && m.nomes[sku] && a.host === caixa) ver(sku, m.nomes[sku], Number(a.getAttribute("data-sacola-preco")), false);
      });
    }
    return melhor;
  }

  function oferecer(o, falta) {
    if (!o) {
      var comFoco = d.activeElement === um;
      um.hidden = true;
      um.removeAttribute("data-sacola-por");
      um.textContent = "";
      if (comFoco) frase.focus();
      return;
    }
    um.hidden = false;
    um.setAttribute("data-sacola-por", o.sku);
    um.setAttribute("data-sacola-preco", o.preco);
    um.setAttribute("data-girumo-produto", o.sku);
    um.setAttribute("data-girumo-evento", "sacola");
    um.textContent = (o.naSacola ? "Pôr mais um: " : "Pôr ") + o.nome + " (" + reais(o.preco) + ")";
    var segunda = el("small");
    escrever(segunda, m.mais, falta);
    um.appendChild(segunda);
  }

  function medir() {
    premio = false;
    if (!meta) return;
    // Na hora do toque a quantidade é a da tela: comemorar, só com a resposta do servidor.
    var cedo = sacola && sacola.provisoria;
    if (!cedo) tocou = 0;
    var itens = [];
    (sacola ? sacola.itens : []).forEach(function (i) {
      // O que já voltou com menos (ou acabou) não se oferece de novo.
      if (i.situacao !== "ok") semMais[i.sku] = 1;
      if ("preco" in i) itens.push(i);
    });
    // Com dois pagamentos, cada pedido é um: o total junto não diz se algum deles chega ao mínimo.
    var vale = itens.length && (m.minimo === null || sacola.pagamentos.length === 1);
    if (!vale) {
      var dentro = meta.contains(d.activeElement);
      meta.hidden = true;
      um.hidden = true;
      um.removeAttribute("data-sacola-por");
      if (dentro) g.querySelector("h2").focus();
      if (sacola) antes = false;
      else ditoDoBrinde = voz.textContent = "";
      return;
    }
    var falta = m.minimo === null ? 0 : Math.round(m.minimo * 100) - Math.round(sacola.total * 100);
    premio = falta <= 0;
    // Ainda sem resposta, o prêmio que não estava confirmado espera: a caixa fica como estava.
    if (cedo && premio && !antes) {
      premio = false;
      return;
    }
    meta.hidden = false;
    escrever(frase, premio ? m.ganhou : m.falta, falta);
    meta.classList.toggle("gs-cheia", premio);
    var barra = meta.querySelector(".gs-barra i");
    if (barra) barra.style.width = Math.min(100, sacola.total / m.minimo * 100) + "%";
    oferecer(premio ? null : sugestao(itens, falta), falta);
    if (cedo) {
      if (!premio) antes = false;
      return;
    }
    if (premio && m.minimo !== null && !brilhou && toque && (antes === false || antes === undefined && sacola.total - toque < m.minimo)) {
      brilhou = true;
      meta.classList.add("gs-brilha");
    }
    antes = premio;
    toque = 0;
    if (frase.textContent !== ditoDoBrinde) voz.textContent = ditoDoBrinde = frase.textContent;
  }

  frete.querySelector("label").textContent = t.cep;
  frete.querySelector("input").placeholder = "00000-000";

  var SO_RETIRADA = "O frete para o seu endereço aparece no pagamento. Retirar na loja é grátis.";
  function soRetirada() { return !!opcoes && opcoes.length > 0 && opcoes.every(function (o) { return o.retirada; }); }
  function entrega() { return sacola && sacola.pagamentos.length === 1 && opcoes && opcoes[escolha] || null; }
  function somar() {
    if (!contas) return;
    var e = entrega(), produtos = sacola.total;
    var total = e ? (Math.round(produtos * 100) + Math.round(e.preco * 100)) / 100 : produtos;
    var valorDoFrete = e ? (e.preco ? reais(e.preco) : t.gratis) : opcoes || sacola.pagamentos.length > 1 ? t.no_pagamento : t.sem_cep;
    var escrito = reais(total) + (e ? "" : " " + t.mais_frete);
    contas.textContent = "";
    var linhas = [[t.produtos, reais(produtos)], [t.frete, valorDoFrete], [t.total, escrito, "gs-soma"]];
    if (premio) linhas.splice(2, 0, ["Brinde", m.curto, "gs-premio"]);
    linhas.forEach(function (l) {
      var linha = el("div", l[2]);
      linha.appendChild(el("dt", "", l[0]));
      linha.appendChild(el("dd", "", l[1]));
      contas.appendChild(linha);
    });
    // A frase da gaveta não é região viva: quem ouve a tela a recebe junto com o total.
    var frase = (!e && soRetirada() ? SO_RETIRADA + " " : "") + t.total + ": " + escrito + (e ? " (" + e.nome + ")" : "");
    if (frase !== dito) falado.textContent = dito = frase;
  }

  function linha(li, item) {
    var nome = li.querySelector(".gs-nome"), preco = li.querySelector(".gs-preco"), n = li.querySelector(".gs-n");
    var mexe = li.querySelector(".gs-mexe"), qtd = el("div", "gs-qtd"), antes = preco.querySelector("s");
    nome.appendChild(el("small", "", reais(item.preco) + " " + t.cada));
    preco.textContent = "";
    if (antes) {
      preco.appendChild(el("span", "gs-sr", "De "));
      preco.appendChild(el("s", "", reais(item.precoCheio * item.quantidade)));
      preco.appendChild(el("span", "gs-sr", " por "));
    }
    preco.appendChild(d.createTextNode(reais(Math.round(item.preco * 100) * item.quantidade / 100)));
    [mexe.querySelector("[data-acao=menos]"), n, mexe.querySelector("[data-acao=mais]")].forEach(function (x) { qtd.appendChild(x); });
    mexe.insertBefore(qtd, mexe.firstChild);
  }

  g.addEventListener("girumo:desenho", function (ev) {
    sacola = ev.detail;
    contas = null;
    if (!sacola) dito = falado.textContent = "";
    var vazia = lista.querySelector(".gs-vazia");
    if (vazia) {
      vazia.textContent = "";
      t.vazia.split("**").forEach(function (parte, i) { vazia.appendChild(i % 2 ? el("b", "", parte) : d.createTextNode(parte)); });
    }
    [].forEach.call(lista.querySelectorAll("li"), function (li) {
      var botao = li.querySelector("[data-acao=tirar]");
      if (!botao) return;
      var sku = botao.getAttribute("data-de");
      var item = sacola.itens.filter(function (i) { return i.sku === sku; })[0];
      linha(li, item);
    });
    medir();
    var total = fim.querySelector(".gs-total");
    if (total) {
      contas = el("dl", "gs-contas");
      fim.replaceChild(contas, total);
      somar();
      [].forEach.call(fim.querySelectorAll(".gs-pagar"), function (a) {
        if (sacola.pagamentos.length === 1) a.textContent = t.pagar;
        else a.textContent = a.textContent.replace(/,00$/, "");
        var seta = el("i", "", "\\u2192");
        seta.setAttribute("aria-hidden", "true");
        a.appendChild(seta);
      });
    }
    escolhas();
    pe.hidden = !fim.firstChild;
    // Quem anda pelo teclado não pode parar atrás das contas, que ficam grudadas embaixo.
    g.style.scrollPaddingBottom = pe.offsetHeight + "px";
  });

  // As opções podem chegar antes da sacola conferida: quem vier depois as desenha.
  function escolhas() {
    var velhas = frete.querySelector("fieldset");
    var cabem = opcoes && opcoes.length && sacola && sacola.pagamentos.length === 1;
    if (velhas && !cabem) frete.removeChild(velhas);
    if (cabem && !velhas) {
      var campos = el("fieldset", "gf-opcoes");
      campos.appendChild(el("legend", "gs-sr", t.frete));
      if (soRetirada()) campos.appendChild(el("p", "gf-so", SO_RETIRADA));
      opcoes.forEach(function (o, i) {
        var rotulo = el("label", "gf-opcao"), radio = el("input"), texto = el("span", "", o.nome);
        radio.type = "radio";
        radio.name = "gs-entrega";
        radio.checked = i === escolha;
        radio.addEventListener("change", function () { escolha = i; somar(); });
        if (o.prazo) texto.appendChild(el("small", "", !o.retirada && /^\\d+ dias?( úteis| útil)?$/.test(o.prazo) ? t.prazo.replace("{prazo}", o.prazo) : o.prazo));
        rotulo.appendChild(radio);
        rotulo.appendChild(texto);
        rotulo.appendChild(el("b", "", o.preco ? reais(o.preco) : t.gratis));
        campos.appendChild(rotulo);
      });
      frete.appendChild(campos);
    }
  }

  frete.addEventListener("girumo:opcoes", function (ev) {
    opcoes = ev.detail;
    // A retirada vem primeiro; a marcada é a primeira entrega (-1 = nenhuma: só há a retirada).
    if (opcoes) opcoes = opcoes.filter(function (o) { return o.retirada; }).concat(opcoes.filter(function (o) { return !o.retirada; }));
    escolha = opcoes ? opcoes.map(function (o) { return !!o.retirada; }).indexOf(false) : 0;
    var velhas = frete.querySelector("fieldset");
    if (velhas) frete.removeChild(velhas);
    escolhas();
    somar();
  });

  // O recado de que deu certo continua para quem ouve a tela, sem ocupar lugar; o que há a dizer aparece.
  new MutationObserver(function () {
    var frase = aviso.textContent;
    aviso.classList.toggle("gs-ok", frase === "Produto adicionado." || (/^[^\\n]*(: \\d+ no pedido| saiu do pedido)\\.$/.test(frase) && !/acabou e saiu/.test(frase)));
  }).observe(aviso, { childList: true });
})();`.replace(/^ +/gm, "");

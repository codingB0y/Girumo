/**
 * A gaveta com as contas (M10b): linha por produto, CEP à vista, entrega escolhida e produtos + frete = total. Sobre a
 * gaveta do M9a: o script da sacola desenha e avisa (`girumo:desenho`, `girumo:opcoes`), este aqui só redesenha.
 *
 * Quem liga: `CSS_DA_SACOLA + CSS_DA_GAVETA_COMPLETA` no `css` (com as cores da Loja), `SCRIPT_DA_SACOLA` e depois
 * `SCRIPT_DA_GAVETA` no `script`, `gavetaCompleta(c)` no fim do `corpo` e `PARTE_DA_GAVETA` nos campos.
 */
import { textoCru } from "../partes";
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

export const PARTE_DA_GAVETA: Parte = {
  id: "gaveta", nome: "Sacola",
  campos: [
    { id: "sacola_titulo", nome: "Título", tipo: "texto", max: 30, opcional: true },
    { id: "sacola_nota", nome: "Observação embaixo do total", tipo: "texto", max: 200, promessa: true, opcional: true },
    { id: "sacola_continuar", nome: "Botão de voltar", tipo: "texto", max: 30, opcional: true },
    ...Object.entries(TEXTOS).map(([id, [nome, max]]) => ({ id: `sacola_${id}`, nome, tipo: "texto" as const, max, opcional: true as const })),
  ],
};

/** Para o `exemplo` do modelo: os textos já vêm escritos no editor. */
export const EXEMPLO_DA_GAVETA = Object.fromEntries(Object.entries(TEXTOS).map(([id, [, , texto]]) => [`sacola_${id}`, texto]));

export function gavetaCompleta(c: ContextoDaPagina): string {
  const contas = Object.fromEntries(Object.entries(TEXTOS).map(([id, [, , padrao]]) => [id, textoCru(c.conteudo, `sacola_${id}`) || padrao]));
  return gavetaDaSacola(c, {
    titulo: textoCru(c.conteudo, "sacola_titulo"), nota: textoCru(c.conteudo, "sacola_nota"), continuar: textoCru(c.conteudo, "sacola_continuar"), contas,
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
.gs.gs-c .gs-qtd button{width:42px;min-width:0;height:40px;min-height:0;padding:0;border:0;border-radius:0;background:none;font-size:20px;font-weight:700}
.gs.gs-c .gs-qtd button[aria-disabled=true]{opacity:1;color:color-mix(in srgb,var(--tinta) 30%,transparent)}
.gs-c .gs-qtd .gs-n{display:block;min-width:26px;height:auto;border:0;background:none;text-align:center;font-variant-numeric:tabular-nums}
.gs.gs-c .gs-mexe .gs-tirar{grid-column:2;justify-self:end;min-width:0;min-height:32px;margin:0;padding:0}
.gs.gs-c .gf{display:block;max-height:none;overflow:visible;margin:16px 16px 0;line-height:1.5}
.gs.gs-c .gf[hidden]{display:none}
.gs-c .gf>label{display:block;margin:0 0 8px;font-size:14px;font-weight:700}
.gs.gs-c .gf input{height:48px;border:2px solid color-mix(in srgb,var(--tinta) 22%,transparent);border-radius:12px;background:var(--papel);color:var(--tinta);font-size:17px;letter-spacing:.04em}
.gs.gs-c .gf input:focus{border-color:var(--azul)}
.gs.gs-c .gf button{flex:none;height:48px;border-radius:12px}
.gs-c .gf .gf-erro:not(:empty),.gs-c .gf-resultado:not(:empty){margin-top:8px;font-size:13.5px;font-weight:400;color:var(--tinta-2)}
.gs-c .gf-resultado ul{display:none}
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
.gs-c .gs-contas dd{margin:0;font-weight:700;font-variant-numeric:tabular-nums}
.gs-c .gs-contas .gs-soma{margin-top:4px;padding-top:8px;border-top:2px dashed color-mix(in srgb,var(--tinta) 25%,transparent);font-size:18px}
.gs-c .gs-contas .gs-soma dt{color:var(--tinta);font-weight:800}
.gs-c .gs-contas .gs-soma dd{font-weight:900;color:var(--tinta-2)}
.gs.gs-c .gs-pagar{gap:10px;margin:0;padding:0 20px;line-height:1.15;letter-spacing:-.01em;box-shadow:0 6px 0 var(--laranja-escuro),0 18px 30px -12px rgb(8 22 40 / .65)}
.gs.gs-c .gs-pagar+.gs-pagar,.gs.gs-c .gs-fim p+a,.gs.gs-c .gs-fim a+p{margin-top:12px}
.gs-c .gs-pagar i{font-style:normal;font-size:20px}
.gs.gs-c .gs-rodape{padding:0}
.gs.gs-c .gs-continuar{margin-top:8px}
@media (max-height:600px){.gs-c .gs-pe{position:static}}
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
  frete.querySelector("label").textContent = t.cep;
  frete.querySelector("input").placeholder = "00000-000";

  function entrega() { return sacola && sacola.pagamentos.length === 1 && opcoes && opcoes[escolha] || null; }
  function somar() {
    if (!contas) return;
    var e = entrega(), produtos = sacola.total;
    var total = e ? (Math.round(produtos * 100) + Math.round(e.preco * 100)) / 100 : produtos;
    var valorDoFrete = e ? (e.preco ? reais(e.preco) : t.gratis) : opcoes || sacola.pagamentos.length > 1 ? t.no_pagamento : t.sem_cep;
    var escrito = reais(total) + (e ? "" : " " + t.mais_frete);
    contas.textContent = "";
    [[t.produtos, reais(produtos)], [t.frete, valorDoFrete], [t.total, escrito, "gs-soma"]].forEach(function (l) {
      var linha = el("div", l[2]);
      linha.appendChild(el("dt", "", l[0]));
      linha.appendChild(el("dd", "", l[1]));
      contas.appendChild(linha);
    });
    var frase = t.total + ": " + escrito + (e ? " (" + e.nome + ")" : "");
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
      opcoes.forEach(function (o, i) {
        var rotulo = el("label", "gf-opcao"), radio = el("input"), texto = el("span", "", o.nome);
        radio.type = "radio";
        radio.name = "gs-entrega";
        radio.checked = i === escolha;
        radio.addEventListener("change", function () { escolha = i; somar(); });
        if (o.prazo) texto.appendChild(el("small", "", t.prazo.replace("{prazo}", o.prazo)));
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
    escolha = 0;
    var velhas = frete.querySelector("fieldset");
    if (velhas) frete.removeChild(velhas);
    escolhas();
    somar();
  });

  // O recado de que deu certo continua para quem ouve a tela, sem ocupar lugar; o que há a dizer aparece.
  new MutationObserver(function () {
    var frase = aviso.textContent;
    aviso.classList.toggle("gs-ok", frase === "Produto na sacola." || (/^[^\\n]*(: \\d+ peças?| saiu da sacola)\\.$/.test(frase) && !/acabou e saiu/.test(frase)));
  }).observe(aviso, { childList: true });
})();`.replace(/^ +/gm, "");

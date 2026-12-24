/**
 * A sacola no navegador. Vira `script.gerado.ts` (`npm run chat:build`) e vai com nonce só na página que tem sacola.
 *
 * - Guarda só SKU e quantidade. Preço, nome, foto, estoque e link vêm do servidor a cada abertura e antes de pagar.
 * - O botão de pagar é um `<a href>`. Primeiro confere; só então segue o link, e é esse segundo clique que a etiqueta
 *   conta como `checkout` e decora com o visitante.
 * - Sem `localStorage`, vale até fechar a página.
 */
import type { ItemConferido, SacolaConferida } from "./conferir";
import { escreverSacola, lerSacola, mudar, noTeto, QUANTIDADE_MAX, quantos, type ItemGuardado } from "./guardada";
import { comQuantidade } from "./link";

type ItemAVenda = Extract<ItemConferido, { preco: number }>;
type Resultado = "igual" | "mudou" | "falhou" | "velha";
type Filho = Node | string;

const ESPERA_MS = 8000;
/** Antes de pagar: servidor lento não segura a venda, a Yampi confere de novo. */
const ESPERA_DO_PAGAMENTO_MS = 4000;
const TOQUES_SEGUIDOS_MS = 300;
/** Enquanto o link não foi conferido, a etiqueta conta o toque como clique com este nome, e não como `checkout`. */
const CONFERINDO = "ir_para_pagamento";

const doc = document;
const reais = (v: number): string => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pecas = (n: number): string => (n === 1 ? "1 peça" : `${n} peças`);

function el(tag: string, atributos: Record<string, string>, ...filhos: Filho[]): HTMLElement {
  const e = doc.createElement(tag);
  for (const nome in atributos) e.setAttribute(nome, atributos[nome]);
  filhos.forEach((f) => e.appendChild(typeof f === "string" ? doc.createTextNode(f) : f));
  return e;
}

function ligar(gaveta: HTMLDialogElement): void {
  const chave = gaveta.getAttribute("data-girumo-sacola") || "";
  const parte = (nome: string): HTMLElement => gaveta.querySelector(`[data-sacola-${nome}]`) as HTMLElement;
  const aviso = parte("aviso");
  const lista = parte("itens");
  const fim = parte("fim");

  /** Só depois de o navegador negar a gravação: até lá, quem manda é o que está guardado, que outra aba também muda. */
  let memoria: ItemGuardado[] | null = null;
  let conferida: SacolaConferida | null = null;
  /** O último preço que a pessoa viu nesta página. Não vai para o navegador. */
  const vistos: Record<string, number> = {};
  /** Só a conferência mais nova vale. */
  let vez = 0;
  let relogio = 0;
  /** A conferida é da sacola de agora. */
  let emDia = false;
  let indo = false;
  let quemAbriu: HTMLElement | null = null;
  let abertaEm = 0;

  function ler(): ItemGuardado[] {
    if (memoria) return memoria;
    try {
      return lerSacola(localStorage.getItem(chave));
    } catch {
      return [];
    }
  }

  function gravar(itens: ItemGuardado[]): void {
    if (!memoria) {
      try {
        localStorage.setItem(chave, escreverSacola(itens));
      } catch {
        memoria = itens;
      }
    } else memoria = itens;
    contar();
  }

  function contar(): void {
    const n = quantos(ler());
    doc.querySelectorAll<HTMLElement>("[data-sacola-conta]").forEach((c) => {
      c.textContent = n ? String(n) : "";
      c.hidden = !n;
    });
  }

  const dizer = (texto: string): void => {
    if (aviso.textContent !== texto) aviso.textContent = texto;
  };

  function botao(acao: string, sku: string, rotulo: string, texto: string, travado?: boolean): HTMLElement {
    const b = el("button", { type: "button", "data-acao": acao, "data-de": sku, "aria-label": rotulo }, texto);
    if (acao === "tirar") b.className = "gs-tirar";
    // Sem `disabled`: o botão que trava com o foco nele o perderia.
    if (travado) b.setAttribute("aria-disabled", "true");
    return b;
  }

  function linha(i: ItemAVenda): HTMLElement {
    const preco = el("p", { class: "gs-preco" });
    if (i.precoCheio) preco.appendChild(el("s", { "aria-label": `De ${reais(i.precoCheio)} por` }, reais(i.precoCheio)));
    preco.appendChild(doc.createTextNode(reais(i.preco)));
    const li = el("li", {});
    li.appendChild(i.foto ? el("img", { class: "gs-foto", src: i.foto, alt: "", width: "72", height: "90", decoding: "async" }) : el("span", { class: "gs-foto" }));
    li.appendChild(el("p", { class: "gs-nome" }, i.nome));
    li.appendChild(preco);
    li.appendChild(
      el(
        "div",
        { class: "gs-mexe" },
        botao("menos", i.sku, `Diminuir ${i.nome}`, "\u2212", i.quantidade < 2),
        el("span", { class: "gs-n" }, String(i.quantidade)),
        botao("mais", i.sku, `Aumentar ${i.nome}`, "+", i.quantidade >= QUANTIDADE_MAX),
        botao("tirar", i.sku, `Tirar ${i.nome}`, "Tirar"),
      ),
    );
    return li;
  }

  const aVenda = (r: SacolaConferida): ItemAVenda[] => r.itens.filter((i): i is ItemAVenda => "preco" in i);

  /** Troca o conteúdo e devolve o foco ao mesmo botão, que é outro elemento. */
  function trocar(itens: Filho[], pe: Filho[]): void {
    const foco = doc.activeElement;
    const [acao, de] = foco && gaveta.contains(foco) ? [foco.getAttribute("data-acao"), foco.getAttribute("data-de")] : [];
    [[lista, itens], [fim, pe]].forEach(([onde, filhos]) => {
      const lugar = onde as HTMLElement;
      lugar.textContent = "";
      (filhos as Node[]).forEach((f) => lugar.appendChild(f));
    });
    if (!acao) return;
    const mesmo = Array.from(gaveta.querySelectorAll<HTMLElement>("[data-acao]")).filter((b) => b.getAttribute("data-acao") === acao && b.getAttribute("data-de") === de)[0];
    (mesmo || (gaveta.querySelector("h2") as HTMLElement)).focus();
  }

  function desenhar(r: SacolaConferida): void {
    const itens = aVenda(r);
    if (!itens.length) return vazia();
    const varios = r.pagamentos.length > 1;
    const pe: Filho[] = [el("p", { class: "gs-total" }, el("span", {}, "Total"), el("span", {}, reais(r.total)))];
    if (varios) pe.push(el("p", {}, `Esta compra tem ${r.pagamentos.length} pagamentos separados. Faça um e volte aqui para o outro.`));
    r.pagamentos.forEach((p, n) => {
      const nomes = itens.filter((i) => p.skus.indexOf(i.sku) >= 0).map((i) => i.nome).join(", ");
      if (varios) pe.push(el("p", {}, `${n + 1}. ${nomes}`));
      pe.push(
        el(
          "a",
          // Um evento tem um produto só: com vários, vai o primeiro. Os outros já contaram ao entrar na sacola.
          { class: "gs-pagar", href: p.url, "data-acao": "pagar", "data-de": p.skus.join(), "data-girumo-evento": CONFERINDO, "data-girumo-produto": p.skus[0] },
          varios ? `Pagar ${n + 1} de ${r.pagamentos.length}: ${reais(p.total)}` : "Ir para o pagamento",
        ),
      );
    });
    trocar(itens.map(linha), pe);
  }

  function vazia(): void {
    trocar([el("li", {}, "Sua sacola está vazia.")], []);
  }

  /** O que mudou desde o que a pessoa viu, uma frase por item, e a sacola já acertada. */
  function acertar(r: SacolaConferida): string[] {
    const frases: string[] = [];
    let itens = ler();
    let sumiram = 0;
    r.itens.forEach((i) => {
      if ("preco" in i) {
        if (i.situacao === "menos") {
          frases.push(`${i.nome}: só temos ${pecas(i.quantidade)}. Ajustamos a quantidade.`);
          itens = mudar(itens, i.sku, i.quantidade) || itens;
        }
        const antes = vistos[i.sku];
        if (antes !== undefined && antes !== i.preco) frases.push(`${i.nome}: o preço mudou de ${reais(antes)} para ${reais(i.preco)}.`);
        vistos[i.sku] = i.preco;
        return;
      }
      if (i.situacao === "acabou") frases.push(`${i.nome}: acabou e saiu da sacola.`);
      else sumiram++;
      itens = mudar(itens, i.sku, 0) || itens;
    });
    if (sumiram) frases.push(sumiram === 1 ? "Um produto saiu do catálogo e foi tirado da sacola." : `${sumiram} produtos saíram do catálogo e foram tirados da sacola.`);
    if (escreverSacola(itens) !== escreverSacola(ler())) gravar(itens);
    return frases;
  }

  /** `cheia`: a frase quando nada mudou (o que acabou de acontecer). */
  function conferir(espera: number, cheia: string): Promise<Resultado> {
    clearTimeout(relogio);
    const minha = ++vez;
    const itens = ler();
    emDia = false;
    if (!itens.length) {
      conferida = null;
      dizer(cheia);
      vazia();
      avisarModelo();
      return Promise.resolve("mudou");
    }
    const corte = new AbortController();
    const prazo = setTimeout(() => corte.abort(), espera);
    return fetch("/api/p/site/sacola", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pagina: location.origin + location.pathname, itens }),
      signal: corte.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<SacolaConferida>) : Promise.reject(res.status)))
      .then(
        (r): Resultado => {
          if (minha !== vez) return "velha";
          // Outra aba mexeu enquanto o servidor respondia, e o aviso dela ainda não chegou.
          if (escreverSacola(ler()) !== escreverSacola(itens)) {
            depois(cheia);
            return "velha";
          }
          conferida = r;
          emDia = true;
          const frases = acertar(r);
          desenhar(r);
          dizer(frases.join("\n") || cheia);
          avisarModelo();
          return frases.length ? "mudou" : "igual";
        },
        (): Resultado => {
          if (minha !== vez) return "velha";
          if (!conferida) trocar([el("li", {}, "Não conseguimos abrir sua sacola agora. Os produtos continuam guardados.")], [el("button", { type: "button", class: "gs-pagar", "data-acao": "de-novo", "data-de": "" }, "Tentar de novo")]);
          else dizer("Não conseguimos atualizar a sacola agora.");
          return "falhou";
        },
      )
      .then((r) => {
        clearTimeout(prazo);
        return r;
      });
  }

  /** Quem está na gaveta (o frete, M9b) sabe por aqui que ela mudou. */
  function avisarModelo(): void {
    gaveta.dispatchEvent(new CustomEvent("girumo:sacola", { detail: { itens: ler(), total: conferida ? conferida.total : 0 } }));
  }

  /** Vários toques no "+" viram um pedido só. */
  function depois(frase: string): void {
    clearTimeout(relogio);
    vez++;
    emDia = false;
    relogio = window.setTimeout(() => void conferir(ESPERA_MS, frase), TOQUES_SEGUIDOS_MS);
  }

  function abrir(quem: HTMLElement, frase: string): void {
    if (!gaveta.open) {
      quemAbriu = quem;
      abertaEm = Date.now();
      conferida = null;
      dizer("");
      trocar([el("li", {}, "Abrindo sua sacola…")], []);
      // Navegador antigo, sem janela modal: abre por cima, e o Tab e o Esc são os daqui.
      if (gaveta.showModal) gaveta.showModal();
      else gaveta.setAttribute("open", "");
      (gaveta.querySelector("h2") as HTMLElement).focus();
    }
    void conferir(ESPERA_MS, frase);
  }

  /** Também quando o navegador fecha sozinho (Esc, voltar do Android). */
  function fechou(): void {
    clearTimeout(relogio);
    vez++;
    indo = false;
    // Sem isto, o SKU do link de pagamento passaria pelo produto da página.
    lista.textContent = fim.textContent = "";
    if (quemAbriu) quemAbriu.focus();
    quemAbriu = null;
  }

  function fechar(): void {
    if (gaveta.close) gaveta.close();
    else {
      gaveta.removeAttribute("open");
      fechou();
    }
  }

  function mexer(sku: string, passo: number): void {
    const atual = ler().filter((i) => i.sku === sku)[0];
    if (!atual) return depois("");
    const nova = passo ? noTeto(atual.quantidade + passo) : 0;
    if (nova === atual.quantidade) return;
    gravar(mudar(ler(), sku, nova) || ler());
    const item = conferida && aVenda(conferida).filter((i) => i.sku === sku)[0];
    if (item) {
      item.quantidade = nova;
      if (!nova && conferida) conferida.itens = conferida.itens.filter((i) => i !== item);
      const numero = Array.from(lista.querySelectorAll<HTMLElement>("[data-acao=mais]")).filter((b) => b.getAttribute("data-de") === sku)[0];
      if (nova && numero && numero.previousSibling) numero.previousSibling.textContent = String(nova);
    }
    const nome = item ? item.nome : "Produto";
    const frase = nova ? `${nome}: ${pecas(nova)}.` : `${nome} saiu da sacola.`;
    if (nova) depois(frase);
    else void conferir(ESPERA_MS, frase);
  }

  /** Segue o link de verdade, com o `href` da última conferência. */
  function seguir(skus: string): void {
    const a = Array.from(fim.querySelectorAll<HTMLElement>("[data-acao=pagar]")).filter((p) => p.getAttribute("data-de") === skus)[0];
    if (!a) return;
    soltar(a);
    a.click();
  }

  /** Sem o nome, a etiqueta lê o link: `checkout`. Volta depois, para quem volta da Yampi. */
  function soltar(a: HTMLElement): void {
    a.removeAttribute("data-girumo-evento");
    setTimeout(() => a.setAttribute("data-girumo-evento", CONFERINDO), 1000);
  }

  function pagar(e: MouseEvent, a: HTMLElement): void {
    if (!a.hasAttribute("data-girumo-evento")) return;
    // Outra aba: não há como conferir antes sem o navegador barrar a janela.
    if ((e.ctrlKey || e.metaKey || e.shiftKey) && emDia) return soltar(a);
    e.preventDefault();
    if (indo) return;
    indo = true;
    a.setAttribute("aria-busy", "true");
    const skus = a.getAttribute("data-de") || "";
    const podia = emDia;
    void conferir(ESPERA_DO_PAGAMENTO_MS, "").then((r) => {
      const segue = indo && (r === "igual" || (r === "falhou" && podia));
      indo = false;
      fim.querySelectorAll("[aria-busy]").forEach((b) => b.removeAttribute("aria-busy"));
      if (!segue) return;
      if (r === "falhou") emDia = true;
      dizer("Abrindo o pagamento…");
      seguir(skus);
    });
  }

  function por(a: HTMLElement): void {
    const sku = a.getAttribute("data-sacola-por") || "";
    const preco = Number(a.getAttribute("data-sacola-preco"));
    if (vistos[sku] === undefined && preco > 0) vistos[sku] = preco;
    const atual = ler();
    const tinha = atual.filter((i) => i.sku === sku)[0];
    const nova = mudar(atual, sku, (tinha ? tinha.quantidade : 0) + quantidadeDaFicha(a));
    if (nova) gravar(nova);
    abrir(a, nova ? "Produto na sacola." : "Sua sacola está cheia. Tire um produto para pôr outro.");
  }

  gaveta.addEventListener("click", (e) => {
    const alvo = e.target as HTMLElement;
    // O fundo é a própria gaveta, fora da caixa dela. O segundo toque de um toque duplo no "Comprar" cai nele.
    if (alvo === gaveta) {
      const { left, right } = gaveta.getBoundingClientRect();
      if ((e.clientX < left || e.clientX > right) && Date.now() - abertaEm > 500) fechar();
      return;
    }
    if (alvo.closest("[data-sacola-fechar]")) return fechar();
    const b = alvo.closest<HTMLElement>("[data-acao]");
    if (!b) return;
    const acao = b.getAttribute("data-acao");
    const sku = b.getAttribute("data-de") || "";
    if (acao === "pagar") pagar(e, b);
    else if (acao === "de-novo") void conferir(ESPERA_MS, "");
    else if (acao === "tirar") mexer(sku, 0);
    else if (b.getAttribute("aria-disabled") !== "true") mexer(sku, acao === "mais" ? 1 : -1);
  });
  gaveta.addEventListener("close", fechou);
  gaveta.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !gaveta.showModal) fechar();
    if (e.key !== "Tab") return;
    const focaveis = Array.from(gaveta.querySelectorAll<HTMLElement>("a[href],button,input,select")).filter((f) => f.getClientRects().length);
    const [primeiro, ultimo] = [focaveis[0], focaveis[focaveis.length - 1]];
    const aqui = doc.activeElement;
    if (e.shiftKey ? aqui !== primeiro && focaveis.indexOf(aqui as HTMLElement) >= 0 : aqui !== ultimo) return;
    e.preventDefault();
    (e.shiftKey ? ultimo : primeiro).focus();
  });

  doc.addEventListener("click", (e) => {
    const alvo = e.target as HTMLElement;
    const a = alvo.closest<HTMLElement>("[data-sacola-por],[data-sacola-abrir]");
    if (!a) return;
    e.preventDefault();
    if (a.hasAttribute("data-sacola-por")) por(a);
    else abrir(a, "");
  });
  doc.querySelectorAll<HTMLElement>("[data-sacola-abrir]").forEach((b) => (b.hidden = false));
  // Com a sacola, o "Comprar" deixa de levar a outro lugar: é um botão, e a barra de espaço o aciona.
  doc.querySelectorAll<HTMLElement>("[data-sacola-por]").forEach((a) => a.setAttribute("role", "button"));
  doc.addEventListener("keydown", (e) => {
    const a = e.target as HTMLElement;
    if (e.key !== " " || !a.hasAttribute || !a.hasAttribute("data-sacola-por")) return;
    e.preventDefault();
    if (!e.repeat) a.click();
  });

  // Outra aba mexeu (`key` nula: o navegador foi limpo), ou a página voltou do pagamento como estava.
  window.addEventListener("storage", (e) => {
    if (e.key !== chave && e.key !== null) return;
    contar();
    if (gaveta.open) depois("");
  });
  window.addEventListener("pageshow", (e) => {
    contar();
    if (e.persisted && gaveta.open) void conferir(ESPERA_MS, "");
  });
  contar();
}

function quantidadeDaFicha(a: Element): number {
  const ficha = a.closest("[data-sacola-ficha]");
  const campo = ficha && ficha.querySelector<HTMLInputElement>("[data-sacola-quantidade]");
  return noTeto(campo ? Number(campo.value) : 1);
}

/** Compra direta: o link acompanha a quantidade da ficha. Vale também na página sem gaveta. */
function acompanhar(e: Event): void {
  const alvo = e.target as Element;
  const ficha = alvo.matches && alvo.matches("[data-sacola-quantidade]") && alvo.closest("[data-sacola-ficha]");
  if (!ficha) return;
  ficha.querySelectorAll("[data-sacola-direto]").forEach((a) => a.setAttribute("href", comQuantidade(a.getAttribute("href") || "", quantidadeDaFicha(a))));
}
doc.addEventListener("input", acompanhar);
doc.addEventListener("change", acompanhar);
// O navegador pode devolver o campo preenchido ao recarregar ou voltar.
window.addEventListener("pageshow", () => doc.querySelectorAll("[data-sacola-quantidade]").forEach((c) => acompanhar({ target: c } as unknown as Event)));

const gaveta = doc.querySelector<HTMLDialogElement>("dialog[data-girumo-sacola]");
if (gaveta) ligar(gaveta);

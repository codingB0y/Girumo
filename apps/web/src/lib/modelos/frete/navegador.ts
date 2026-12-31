/**
 * O cálculo de frete no navegador (M9b): a mesma peça na gaveta da sacola e na ficha de um produto. Vai dentro do
 * `script` da sacola.
 *
 * - O CEP fica só na memória desta página: nem armazenamento, nem endereço, nem evento. Vai no corpo do `POST`.
 * - Nunca mexe no botão de pagar nem no valor dele. Sem resposta boa, "O frete aparece na tela de pagamento".
 * - No bloco da página (`data-frete-sku`) saem as três entregas mais baratas e a retirada; a gaveta mostra todas.
 * - O preço vale para aqueles itens: mudou, apaga na hora e refaz; resposta atrasada é jogada fora.
 */
import type { ItemGuardado } from "../sacola/guardada";

type Opcao = { nome: string; preco: number; prazo: string | null; retirada?: boolean };

const ESPERA_MS = 8000;
const NO_PAGAMENTO = "O frete aparece na tela de pagamento, antes de você pagar.";
/** A rota ou a rede falhou: não é a lista vazia. */
const FALHOU = `Não deu para calcular agora. ${NO_PAGAMENTO}`;

const doc = document;
/** O último CEP enviado na página: só o valor inicial de uma peça em que ninguém mexeu. */
let ultimo = "";
let pecas = 0;

export type Frete = {
  /** A conferência da sacola falhou e não há frete escrito: diz o texto, em vez de ficar em branco. */
  desistir(): void;
  /** Os itens mudaram (ou `preco`, que não vai na consulta): o que está escrito deixa de valer, já. */
  esquecer(preco?: boolean): void;
  /** Consulta o que ainda não foi consultado. `trocou`: a peça acabou de aparecer e vale o último CEP da página. */
  ver(trocou?: boolean): void;
};

export function calculoDeFrete(onde: HTMLElement, itens: () => ItemGuardado[], pergunta = "Calcular frete", exemplo = "CEP"): Frete {
  const id = `gf-${++pecas}`;
  const criar = <K extends keyof HTMLElementTagNameMap>(tag: K, atributos: Record<string, string>, texto = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    for (const nome in atributos) e.setAttribute(nome, atributos[nome]);
    e.textContent = texto;
    return e;
  };
  const naPagina = onde.hasAttribute("data-frete-sku");
  const rotulo = criar("label", { for: id }, pergunta);
  const campo = criar("input", { id, type: "text", inputmode: "numeric", autocomplete: "postal-code", placeholder: exemplo, "aria-describedby": `${id}-erro` });
  const botao = criar("button", { type: "button" }, "Calcular");
  const linha = criar("div", { class: "gf-linha" });
  const erro = criar("p", { class: "gf-erro", id: `${id}-erro`, role: "alert" });
  const resultado = criar("div", { class: "gf-resultado", "aria-live": "polite" });
  linha.append(campo, botao);
  onde.classList.add("gf");
  // O site da loja que fica na frente da página tira o balão do chat de cima do que está em `.fb`.
  if (naPagina) onde.classList.add("fb");
  onde.prepend(rotulo);
  onde.append(linha, erro, resultado);

  /** O CEP desta peça: o último que ela enviou, e só enquanto o campo o mostra. */
  let cep = "";
  let mexida = false;
  let vez = 0;
  let corte: AbortController | null = null;
  /** CEP e itens do que está escrito ou a caminho. */
  let de = "";
  /** O último resultado contado como evento. */
  let contado = "";

  const chave = (): string => `${cep}|${JSON.stringify(itens())}`;

  /** A gaveta com contas soma a entrega escolhida: `null` quando o que estava escrito deixou de valer. */
  const avisar = (opcoes: Opcao[] | null): void => void onde.dispatchEvent(new CustomEvent("girumo:opcoes", { detail: opcoes }));

  /** Apaga o que está escrito e joga fora o que está a caminho. */
  function limpar(): void {
    vez++;
    if (corte) corte.abort();
    de = resultado.textContent = "";
    avisar(null);
  }

  function esquecer(preco?: boolean): void {
    if (de && (preco || de !== chave())) limpar();
  }

  function escrever(opcoes: Opcao[] | null | undefined): void {
    resultado.textContent = "";
    avisar(opcoes || []);
    if (!opcoes?.length) {
      resultado.textContent = opcoes ? NO_PAGAMENTO : FALHOU;
      return;
    }
    const entregas = opcoes.filter((o) => !o.retirada);
    const lista = criar("ul", {});
    (naPagina ? [...entregas].sort((a, b) => a.preco - b.preco).slice(0, 3).concat(opcoes.filter((o) => o.retirada)) : opcoes).forEach((o) => {
      const valor = o.preco ? o.preco.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "Grátis";
      const nome = criar("span", {}, o.nome);
      // Só o número de dias (corridos ou úteis) ganha a frase; o texto livre sai como veio.
      if (o.prazo) nome.append(criar("small", {}, !o.retirada && /^\d+ dias?( úteis| útil)?$/.test(o.prazo) ? `Chega em até ${o.prazo}` : o.prazo));
      const item = criar("li", {});
      item.append(nome, criar("strong", {}, valor));
      lista.append(item);
    });
    const frase = !entregas.length ? NO_PAGAMENTO : naPagina ? "Você escolhe a entrega na hora de pagar." : "";
    if (frase) resultado.append(criar("p", { class: "gf-frase" }, frase));
    resultado.append(lista);
    // O evento leva a entrega mais barata; só com a retirada, não há o que contar.
    if (!entregas.length) return;
    const agora = `${de}|${JSON.stringify(opcoes)}`;
    if (agora === contado) return;
    contado = agora;
    const g = (window as unknown as { Girumo?: { evento(nome: string, dados: { valor: number }): void } }).Girumo;
    g?.evento("frete", { valor: Math.min(...entregas.map((o) => o.preco)) });
  }

  function ver(): void {
    const lista = itens();
    onde.hidden = !lista.length;
    if (!cep || !lista.length || de === chave()) return esquecer();
    const minha = ++vez;
    if (corte) corte.abort();
    const meu = (corte = new AbortController());
    const prazo = setTimeout(() => meu.abort(), ESPERA_MS);
    const pedida = (de = chave());
    resultado.textContent = "Calculando o frete…";
    avisar(null);
    fetch("/api/p/site/frete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pagina: location.origin + location.pathname, cep, itens: lista }),
      signal: meu.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ opcoes: Opcao[] }>) : Promise.reject(res.status)))
      .then((r) => r.opcoes)
      .catch(() => null)
      .then((opcoes) => {
        clearTimeout(prazo);
        if (minha !== vez) return;
        // Mudou sem ninguém avisar: apaga e espera o aviso.
        if (pedida !== chave()) return esquecer();
        escrever(opcoes);
        // Sem entrega nenhuma (só a retirada pode ser cotação que falhou), o próximo toque ou conferência tenta de novo.
        if (!opcoes?.some((o) => !o.retirada)) de = "";
      });
  }

  const comTraco = (d: string): string => `${d.slice(0, 5)}-${d.slice(5)}`;

  function calcular(): void {
    mexida = true;
    const digitos = campo.value.replace(/\D/g, "");
    const certo = digitos.length === 8;
    erro.textContent = certo ? "" : "Digite os 8 números do CEP.";
    campo.setAttribute("aria-invalid", String(!certo));
    cep = certo ? digitos : "";
    limpar();
    if (!certo) return campo.focus();
    ultimo = digitos;
    ver();
  }

  botao.addEventListener("click", calcular);
  campo.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    calcular();
  });
  campo.addEventListener("input", () => {
    mexida = true;
    const d = campo.value.replace(/\D/g, "");
    // CEP mudado e não enviado: o preço de antes não é deste.
    if (cep && d !== cep) {
      cep = "";
      limpar();
    }
    // Só formata quem está escrevendo no fim; colar um texto maior fica como veio.
    if (d.length <= 8 && campo.selectionStart === campo.value.length) campo.value = d.length > 5 ? comTraco(d) : d;
  });
  return {
    esquecer,
    desistir: () => {
      if (!cep || de) return;
      resultado.textContent = FALHOU;
      avisar([]);
    },
    ver: (trocou) => {
      // O CEP enviado noutra peça aparece na que ninguém tocou, e na que passou a valer numa troca de variação.
      if (ultimo && (trocou || (!mexida && !campo.value))) {
        campo.value = comTraco((cep = ultimo));
        erro.textContent = "";
        campo.removeAttribute("aria-invalid");
      }
      ver();
    },
  };
}

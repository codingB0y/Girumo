/**
 * O cálculo de frete no navegador (M9b): a mesma peça na gaveta da sacola e na ficha de um produto. Vai dentro do
 * `script` da sacola.
 *
 * - O CEP fica só na memória desta página: nem armazenamento, nem endereço, nem evento. Vai no corpo do `POST`.
 * - Nunca mexe no botão de pagar nem no valor dele. Sem resposta boa, "O frete aparece no pagamento".
 * - O preço vale para aqueles itens: mudou, apaga na hora e refaz; resposta atrasada é jogada fora.
 */
import type { ItemGuardado } from "../sacola/guardada";

type Opcao = { nome: string; preco: number; prazo: string | null };

const ESPERA_MS = 8000;
const NO_PAGAMENTO = "O frete aparece no pagamento.";

const doc = document;
/** Um CEP só para a página: digitado na ficha, a gaveta já abre com ele. */
let cep = "";
let pecas = 0;

export type Frete = {
  /** Os itens mudaram: o que está escrito deixa de valer, já. */
  esquecer(): void;
  /** Consulta o que ainda não foi consultado. */
  ver(): void;
};

export function calculoDeFrete(onde: HTMLElement, itens: () => ItemGuardado[]): Frete {
  const id = `gf-${++pecas}`;
  const criar = <K extends keyof HTMLElementTagNameMap>(tag: K, atributos: Record<string, string>, texto = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    for (const nome in atributos) e.setAttribute(nome, atributos[nome]);
    e.textContent = texto;
    return e;
  };
  const rotulo = criar("label", { for: id }, "Calcular frete");
  const campo = criar("input", { id, type: "text", inputmode: "numeric", autocomplete: "postal-code", placeholder: "CEP", "aria-describedby": `${id}-erro` });
  const botao = criar("button", { type: "button" }, "Calcular");
  const linha = criar("div", { class: "gf-linha" });
  const erro = criar("p", { class: "gf-erro", id: `${id}-erro`, role: "alert" });
  const resultado = criar("div", { class: "gf-resultado", "aria-live": "polite" });
  linha.append(campo, botao);
  onde.classList.add("gf");
  onde.append(rotulo, linha, erro, resultado);

  let vez = 0;
  let corte: AbortController | null = null;
  /** CEP e itens do que está escrito ou a caminho. */
  let de = "";
  /** O último resultado contado como evento. */
  let contado = "";

  const chave = (): string => `${cep}|${JSON.stringify(itens())}`;

  function esquecer(): void {
    if (!de || de === chave()) return;
    vez++;
    if (corte) corte.abort();
    de = resultado.textContent = "";
  }

  function escrever(opcoes: Opcao[]): void {
    resultado.textContent = "";
    if (!opcoes.length) {
      resultado.textContent = NO_PAGAMENTO;
      return;
    }
    const lista = criar("ul", {});
    opcoes.forEach((o) => {
      const valor = o.preco ? o.preco.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "Frete grátis";
      const item = criar("li", {});
      item.append(criar("span", {}, o.prazo ? `${o.nome} (${o.prazo})` : o.nome), criar("strong", {}, valor));
      lista.append(item);
    });
    resultado.append(lista);
    const agora = `${de}|${JSON.stringify(opcoes)}`;
    if (agora === contado) return;
    contado = agora;
    const g = (window as unknown as { Girumo?: { evento(nome: string, dados: { valor: number }): void } }).Girumo;
    g?.evento("frete", { valor: Math.min(...opcoes.map((o) => o.preco)) });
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
    fetch("/api/p/site/frete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pagina: location.origin + location.pathname, cep, itens: lista }),
      signal: meu.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ opcoes: Opcao[] }>) : Promise.reject(res.status)))
      .then((r) => r.opcoes)
      .catch((): Opcao[] => [])
      .then((opcoes) => {
        clearTimeout(prazo);
        if (minha !== vez) return;
        // Mudou sem ninguém avisar: apaga e espera o aviso.
        if (pedida !== chave()) return esquecer();
        escrever(opcoes);
        // Sem opção nenhuma, o próximo toque ou a próxima conferência tenta de novo.
        if (!opcoes.length) de = "";
      });
  }

  function calcular(): void {
    const digitos = campo.value.replace(/\D/g, "");
    const certo = digitos.length === 8;
    erro.textContent = certo ? "" : "Digite o CEP com 8 números.";
    campo.setAttribute("aria-invalid", String(!certo));
    cep = certo ? digitos : "";
    de = resultado.textContent = "";
    vez++;
    if (corte) corte.abort();
    if (!certo) return campo.focus();
    ver();
  }

  botao.addEventListener("click", calcular);
  campo.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    calcular();
  });
  campo.addEventListener("input", () => {
    const d = campo.value.replace(/\D/g, "");
    // Só formata quem está escrevendo no fim; colar um texto maior fica como veio.
    if (d.length <= 8 && campo.selectionStart === campo.value.length) campo.value = d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
  });
  // O CEP digitado noutra peça aparece aqui.
  const preencher = (): void => {
    if (cep && !campo.value) campo.value = `${cep.slice(0, 5)}-${cep.slice(5)}`;
  };

  return {
    esquecer,
    ver: () => {
      preencher();
      ver();
    },
  };
}

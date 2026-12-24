import type { ChatFlow, ChatNode, LinhaDoResumo, NoFim, Respostas, Resumo } from "./tipos";

/**
 * O resumo da conversa: as linhas que o chat mostra no cartão "Vai assim pro WhatsApp da
 * vendedora" e o texto que abre no WhatsApp dela. PURO: o navegador monta a prévia e o
 * servidor (`/api/chat/concluir`) monta o que vale, com as mesmas respostas.
 *
 * `linhas` e `texto` dizem sempre a mesma coisa: o que foi cortado ou tirado para caber no
 * teto sai dos dois.
 */

/** O texto que vai no link do WhatsApp cabe aqui. */
export const TETO_DO_RESUMO = 1000;

const NOME_MAX = 80;
const INTERESSE_MAX = 120;
const ROTULO_MAX = 40;
/** O texto livre encolhe até este tamanho antes de alguma linha cair. */
const LIVRE_MIN = 40;

type Item = LinhaDoResumo & { tipo: "pergunta" | "livre" | "email" | "interesse" };

/** Uma linha só: quebra de linha e espaço dobrado viram um espaço. */
function emUmaLinha(texto: string): string {
  return texto.replace(/\s+/g, " ").trim();
}

/** Corta em `max` caracteres, com reticências, sem partir um emoji ao meio. */
function cortar(texto: string, max: number): string {
  if (texto.length <= max) return texto;
  let ate = Math.max(0, max - 1);
  const ultimo = texto.charCodeAt(ate - 1);
  // Metade de cima de um par (emoji): sozinha, quebraria o encodeURIComponent do link.
  if (ultimo >= 0xd800 && ultimo <= 0xdbff) ate -= 1;
  return `${texto.slice(0, ate).trim()}…`;
}

/** O `label` do nó; sem ele, o próprio texto da pergunta, sem a interrogação. */
function rotuloDe(label: string, texto: string): string {
  const escrito = emUmaLinha(label);
  if (escrito) return escrito;
  return cortar(emUmaLinha(texto).replace(/[?:\s]+$/, ""), ROTULO_MAX) || "Resposta";
}

/** `teto` menor que o padrão: quem chama ainda vai acrescentar algo ao texto. */
export function montarResumo(
  flow: ChatFlow,
  trilha: string[],
  r: Respostas,
  fim: NoFim,
  contexto: string | null,
  teto: number = TETO_DO_RESUMO,
): Resumo {
  const nos = new Map<string, ChatNode>();
  for (const no of flow.nodes) if (!nos.has(no.id)) nos.set(no.id, no);

  let nome = "";
  const perguntas: Item[] = [];
  const campos: Item[] = [];
  // Só o que está na trilha: resposta de outro caminho não entra no resumo.
  for (const id of trilha) {
    const no = nos.get(id);
    if (!no) continue;
    if (no.type === "pergunta") {
      const escolha = r.escolhas[no.id];
      const opcao = no.options.find((o) => o.id === escolha);
      if (opcao) perguntas.push({ tipo: "pergunta", rotulo: rotuloDe(no.label, no.text), valor: emUmaLinha(opcao.text) });
    } else if (no.type === "campo") {
      const digitado = r.campos[no.id];
      const valor = typeof digitado === "string" ? emUmaLinha(digitado) : "";
      if (!valor) continue;
      if (no.field === "nome") {
        if (!nome) nome = cortar(valor, NOME_MAX);
      } else if (no.field === "texto") {
        campos.push({ tipo: "livre", rotulo: rotuloDe(no.label, no.text), valor });
      } else if (no.field === "email") {
        campos.push({ tipo: "email", rotulo: rotuloDe(no.label, no.text), valor });
      }
      // `whatsapp` fica fora: a vendedora já vê o número de quem escreveu.
    }
  }

  const itens: Item[] = [...perguntas, ...campos];
  const interesse = contexto ? cortar(emUmaLinha(contexto), INTERESSE_MAX) : "";
  if (interesse) itens.push({ tipo: "interesse", rotulo: "Interesse", valor: interesse });
  const codigo = emUmaLinha(fim.code ?? "");

  const saudacao = nome ? `Oi! Meu nome é ${nome}. Vim pela página da loja.` : "Oi! Vim pela página da loja.";
  const escrever = (): string =>
    [saudacao, ...itens.map((i) => `${i.rotulo}: ${i.valor}`), ...(codigo ? [`Código ${codigo}`] : [])].join("\n");

  let texto = escrever();

  // Passou do teto: primeiro encolhe o texto livre, do maior para o menor.
  while (texto.length > teto) {
    let maior: Item | null = null;
    for (const item of itens) {
      if (item.tipo === "livre" && item.valor.length > LIVRE_MIN && (!maior || item.valor.length > maior.valor.length)) maior = item;
    }
    if (!maior) break;
    const sobra = texto.length - teto;
    maior.valor = cortar(maior.valor, Math.max(LIVRE_MIN, maior.valor.length - sobra));
    texto = escrever();
  }

  // Ainda não coube: caem linhas inteiras, da última para a primeira, e o interesse por último.
  while (texto.length > teto && itens.length > 0) {
    let cai = itens.length - 1;
    while (cai >= 0 && itens[cai].tipo === "interesse") cai -= 1;
    itens.splice(cai < 0 ? itens.length - 1 : cai, 1);
    texto = escrever();
  }

  const linhas: LinhaDoResumo[] = [
    ...(nome ? [{ rotulo: "Nome", valor: nome }] : []),
    ...itens.map((i) => ({ rotulo: i.rotulo, valor: i.valor })),
    ...(codigo ? [{ rotulo: "Código", valor: codigo }] : []),
  ];
  return { linhas, texto };
}

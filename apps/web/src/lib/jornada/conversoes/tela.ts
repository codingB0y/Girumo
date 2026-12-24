/** Regras puras do cartão dos avisos de venda (tela Públicos, Jornada C5). */
import { conversoes, type Conversoes } from "./config";
import type { Evento } from "./decidir";
import type { OpcoesDasConversoes, ResultadoDoTeste } from "./painel";

export const AVISOS_DA_TELA: readonly { evento: Evento; nome: string; quando: string; valor: string }[] = [
  { evento: "contato", nome: "Deixou contato", quando: "A pessoa deixou o contato no chat ou numa página.", valor: "sem valor" },
  {
    evento: "contato_bom", nome: "Contato bom", valor: "sem valor",
    quando: "Terminou o chat ou o quiz, pôs na sacola, calculou o frete ou voltou em outro dia. No máximo uma vez a cada 30 dias.",
  },
  { evento: "pedido", nome: "Pedido aberto", quando: "O pedido foi aberto.", valor: "R$ do pedido" },
  { evento: "venda", nome: "Venda paga", quando: "O pagamento foi confirmado.", valor: "R$ pago" },
];

export const valorDoAviso = (v: number | null): string =>
  v === null ? "sem valor" : `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type SimOuNao = "" | "sim" | "nao";
export type FormularioDoEnvio = { campanha: string; google: "nao" | "conta"; contatoBom: string; venda: string; yampiMeta: SimOuNao; yampiGoogle: SimOuNao };

const resposta = (v: boolean | undefined): SimOuNao => (v === undefined ? "" : v ? "sim" : "nao");

export function formularioDaEscolha(c: Conversoes | null): FormularioDoEnvio {
  return {
    campanha: c?.meta_campaign_id ?? "",
    google: c?.google ? "conta" : "nao",
    contatoBom: c?.google?.contato_bom ?? "",
    venda: c?.google?.venda ?? "",
    yampiMeta: resposta(c?.yampi_ja_avisa.meta),
    yampiGoogle: resposta(c?.yampi_ja_avisa.google),
  };
}

export function escolhaDoFormulario(f: FormularioDoEnvio, opcoes: OpcoesDasConversoes): { conversoes: Conversoes } | { falta: string } {
  if (!f.yampiMeta || !f.yampiGoogle) return { falta: "Responda as duas perguntas sobre a Yampi." };
  const comGoogle = f.google === "conta" && opcoes.google.situacao === "ok" && !!opcoes.google.conta;
  if (comGoogle && f.venda && f.venda === f.contatoBom) return { falta: "Contato bom e Venda paga precisam de ações diferentes." };
  const lida = conversoes.safeParse({
    yampi_ja_avisa: { meta: f.yampiMeta === "sim", google: f.yampiGoogle === "sim" },
    meta_campaign_id: f.campanha || null,
    google: comGoogle ? { account_id: opcoes.google.conta, contato_bom: f.contatoBom || null, venda: f.venda || null } : null,
  });
  return lida.success ? { conversoes: lida.data } : { falta: "Confira o que foi escolhido." };
}

export const semDestino = (o: OpcoesDasConversoes): boolean => o.pixels.length === 0 && o.google.situacao !== "ok";

/** O teste vale só para o que foi testado. Loja sem pixel não tem o que testar na Meta. */
export function testePassou(r: ResultadoDoTeste | null, testado: string | null, atual: string, temPixel: boolean): boolean {
  return !!r && testado === atual && r.google.ok && (!temPixel || r.meta.ok);
}

export function confirmacaoDoEnvio(c: Conversoes, opcoes: OpcoesDasConversoes): string[] {
  const pixel = opcoes.pixels.find((p) => p.campanhaId === c.meta_campaign_id) ?? (opcoes.pixels.length === 1 ? opcoes.pixels[0] : null);
  const destinos = [
    opcoes.pixels.length > 0 && `para a Meta, no pixel ${pixel ? pixel.pixelId : "da loja"}`,
    c.google && `para o Google, na conta ${c.google.account_id}`,
  ].filter(Boolean);
  return [
    "Vai: venda, pedido e contato, com o valor quando há, e o telefone e o e-mail embaralhados (ninguém lê de volta).",
    `Para onde: ${destinos.length > 0 ? destinos.join("; e ") : "nenhum destino"}.`,
    "O que muda: o Lead do site e a compra do Bling passam a sair pela fila da Girumo. Nada de antes de ligar é mandado.",
    "A primeira passada é em até 5 minutos.",
  ];
}

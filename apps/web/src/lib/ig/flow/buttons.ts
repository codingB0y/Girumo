import { MAX_BUTTON_LABEL, MAX_BUTTONS, type ButtonAction, type FlowNode, type MessageNode } from "./types";

/** Número do WhatsApp só com dígitos, com DDI (55…): 10 a 15 dígitos, como o wa.me pede. */
export const telefoneDoWhatsApp = (phone: string): string => phone.replace(/\D/g, "");
const TELEFONE_OK = /^\d{10,15}$/;
const MAX_URL = 2000;
const MAX_TEXTO_PRONTO = 500;

/** O link do WhatsApp com a mensagem pronta. */
export function linkDoWhatsApp(phone: string, text: string): string {
  const base = `https://wa.me/${telefoneDoWhatsApp(phone)}`;
  return text.trim() ? `${base}?text=${encodeURIComponent(text.trim())}` : base;
}

/** Endereço que o Instagram abre: só http(s), sem espaço. `null` se não serve. */
export function urlValida(url: string): string | null {
  const limpo = url.trim();
  if (!limpo || limpo.length > MAX_URL || /\s/.test(limpo)) return null;
  try {
    const u = new URL(limpo);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

type AddIssue = (code: "botao_vazio" | "botoes_invalidos" | "sem_campanha" | "campanha_inexistente" | "botao_sem_espera", nodeId: string, text: string) => void;

/** Regras da mensagem com botões: 1 a 3, rótulo de até 20, link que abre, e espera quando algum botão volta ao robô. */
export function validateButtons(node: MessageNode, campaignSlugs: readonly string[] | null, add: AddIssue): void {
  const buttons = node.buttons;
  if (!buttons) return;
  if (buttons.length === 0 || buttons.length > MAX_BUTTONS) add("botoes_invalidos", node.id, `Uma mensagem tem de 1 a ${MAX_BUTTONS} botões.`);
  if (node.button !== null || (node.choices?.length ?? 0) > 0) add("botoes_invalidos", node.id, "Mensagem com botões não tem escolhas nem o botão de responder: use só a lista de botões.");
  buttons.forEach((b, i) => {
    const qual = `Botão ${i + 1}`;
    if (b.label.trim() === "") add("botao_vazio", node.id, `${qual}: escreva o texto do botão.`);
    else if ([...b.label].length > MAX_BUTTON_LABEL) add("botoes_invalidos", node.id, `${qual}: o texto vai até ${MAX_BUTTON_LABEL} caracteres.`);
    validarAcao(b.action, qual, node.id, campaignSlugs, add);
  });
  if (buttons.some((b) => b.action.kind === "goto") && !node.wait) add("botao_sem_espera", node.id, "O botão que leva a outro bloco só funciona numa mensagem que espera o toque.");
}

function validarAcao(a: ButtonAction, qual: string, nodeId: string, campaignSlugs: readonly string[] | null, add: AddIssue): void {
  if (a.kind === "group") {
    if (a.campaignSlug === null) add("sem_campanha", nodeId, `${qual}: escolha a campanha do grupo.`);
    else if (campaignSlugs && !campaignSlugs.includes(a.campaignSlug)) add("campanha_inexistente", nodeId, `${qual}: a campanha escolhida não existe mais.`);
  }
  if (a.kind === "whatsapp") {
    if (!TELEFONE_OK.test(telefoneDoWhatsApp(a.phone))) add("botoes_invalidos", nodeId, `${qual}: o número do WhatsApp vai com DDI e DDD, como 55 11 91234-5678.`);
    if ([...a.text].length > MAX_TEXTO_PRONTO) add("botoes_invalidos", nodeId, `${qual}: a mensagem pronta vai até ${MAX_TEXTO_PRONTO} caracteres.`);
  }
  if (a.kind === "url" && !urlValida(a.url)) add("botoes_invalidos", nodeId, `${qual}: o link precisa começar com https:// e não ter espaço.`);
}

/** Este bloco manda o link do grupo? Só nele faz sentido contar clique. */
export function levaLinkDoGrupo(node: FlowNode): boolean {
  return node.type === "invite" || (node.type === "message" && !!node.buttons?.some((b) => b.action.kind === "group"));
}

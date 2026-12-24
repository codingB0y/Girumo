import { normalizeForMatch } from "@/lib/ig/match-keyword";
import { levaLinkDoGrupo } from "./buttons";
import { alternativesOf } from "./choices";
import { TAG_RE, isValidFieldKey } from "./names";
import { utf8Bytes } from "./bytes";
import { MAX_BUTTON_LABEL, MAX_CHOICE_LENGTH, MAX_CHOICES, MAX_MESSAGE_BYTES, MAX_TEXT_WITH_BUTTON, MAX_WAIT_MINUTES, botaoDoLembrete, type ConditionNode, type FlowOut, type HandoffNode, type MessageNode, type TagNode } from "./types";
import type { IssueCode } from "./validate";

export type AddIssue = (code: IssueCode, nodeId: string | null, text: string) => void;

/** Um valor de "Se… campo" compara o texto inteiro da ficha, que pode ser resposta livre (até 200). */
const MAX_VALUE_LENGTH = 200;

/** Regras comuns de uma lista de escolhas/valores: vazia, longa, repetida, demais. `alternativas` = vírgula separa. */
function listaProblemas(lista: readonly string[], max: number, alternativas: boolean): string | null {
  if (lista.length > MAX_CHOICES) return `No máximo ${MAX_CHOICES} escolhas.`;
  const inteiros = new Set<string>();
  const alts = new Set<string>();
  for (const item of lista) {
    const normal = normalizeForMatch(item);
    if (!normal || (alternativas && alternativesOf(item).length === 0)) return "Tem escolha vazia.";
    if ([...item].length > max) return `Cada escolha vai até ${max} caracteres.`;
    if (inteiros.has(normal)) return `“${item}” aparece mais de uma vez.`;
    inteiros.add(normal);
    if (alternativas) {
      for (const alt of alternativesOf(item)) {
        const n = normalizeForMatch(alt);
        if (alts.has(n)) return `“${alt}” aparece em mais de uma escolha.`;
        alts.add(n);
      }
    }
  }
  return null;
}

export function validateChoices(node: MessageNode, add: AddIssue): void {
  const choices = node.choices ?? [];
  if (choices.length > 0) {
    const problema = listaProblemas(choices, MAX_CHOICE_LENGTH, true);
    if (problema) add("escolhas_invalidas", node.id, problema);
    if (node.button !== null) add("escolhas_invalidas", node.id, "Pergunta com escolhas não tem botão: a escolha já é o toque. Tire o botão.");
    if (!node.wait) add("botao_sem_espera", node.id, "As escolhas só funcionam num direct que espera a resposta.");
  }
  if (node.saveTo != null && !isValidFieldKey(node.saveTo)) {
    add("campo_invalido", node.id, "O campo da ficha usa letras minúsculas, números e _, começando por letra.");
  }
}

/** O lembrete leva os botões do bloco, ou um próprio, então obedece aos mesmos limites de texto. `ligadas` = as saídas do bloco que levam a algum lugar. */
export function validateReminder(node: MessageNode, ligadas: readonly FlowOut[], add: AddIssue): void {
  if (!node.reminder || (!node.wait && !levaLinkDoGrupo(node))) return;
  const { minutes, text } = node.reminder;
  if (text.trim() === "") add("texto_vazio", node.id, "Escreva a mensagem do lembrete ou desligue a opção.");
  if (!node.wait) {
    if (ligadas.length > 0) add("lembrete_no_meio", node.id, "O lembrete de quem não clicar só funciona no último bloco do caminho. Desligue o lembrete ou tire o que vem depois.");
    if (minutes > MAX_WAIT_MINUTES) add("espera_longa", node.id, "O lembrete vai de 1 minuto a 23 horas.");
  } else if (minutes >= node.wait.minutes) add("espera_longa", node.id, "O lembrete tem que sair antes de acabar a espera pela resposta.");
  const proprio = botaoDoLembrete(node);
  if (proprio !== null) {
    if (proprio.trim() === "") add("botao_vazio", node.id, "Escreva o texto do botão do lembrete ou desligue o botão.");
    else if ([...proprio].length > MAX_BUTTON_LABEL) add("botoes_invalidos", node.id, `O botão do lembrete vai até ${MAX_BUTTON_LABEL} caracteres.`);
    if (!ligadas.includes("reminder")) add("botoes_invalidos", node.id, "Escolha para onde vai o botão do lembrete.");
  }
  const comBotao = proprio !== null || node.button !== null || (node.buttons?.length ?? 0) > 0;
  if (comBotao && [...text].length > MAX_TEXT_WITH_BUTTON) add("texto_longo", node.id, `Com botão, o lembrete vai até ${MAX_TEXT_WITH_BUTTON} caracteres.`);
  else if (utf8Bytes(text) > MAX_MESSAGE_BYTES) add("texto_longo", node.id, `Lembrete longo demais: ${utf8Bytes(text)} de ${MAX_MESSAGE_BYTES} bytes.`);
}

export function validateTag(node: TagNode, add: AddIssue): void {
  if (node.add.length === 0 && node.remove.length === 0) add("etiqueta_invalida", node.id, "Escolha uma etiqueta para pôr ou tirar.");
  const todas = [...node.add, ...node.remove];
  if (new Set(todas).size !== todas.length) add("etiqueta_invalida", node.id, "Etiqueta repetida: ela não pode aparecer duas vezes, nem em pôr e tirar.");
  for (const tag of todas) {
    if (!TAG_RE.test(tag)) add("etiqueta_invalida", node.id, `“${tag}” não é uma etiqueta válida: minúsculas, números e hífen, até 40.`);
  }
}

export function validateCondition(node: ConditionNode, add: AddIssue): void {
  if (node.check === "field") {
    if (!node.field) add("condicao_incompleta", node.id, "Escolha o campo da ficha que o Se… confere.");
    else if (!isValidFieldKey(node.field)) add("campo_invalido", node.id, "O campo da ficha usa letras minúsculas, números e _, começando por letra.");
    const values = node.values ?? [];
    if (values.length === 0) add("condicao_incompleta", node.id, "Escolha pelo menos um valor para conferir.");
    else {
      const problema = listaProblemas(values, MAX_VALUE_LENGTH, false);
      if (problema) add("escolhas_invalidas", node.id, problema);
    }
  }
  if (node.check === "tag") {
    if (!node.tag) add("condicao_incompleta", node.id, "Escolha a etiqueta que o Se… confere.");
    else if (!TAG_RE.test(node.tag)) add("etiqueta_invalida", node.id, `“${node.tag}” não é uma etiqueta válida.`);
  }
}

/** O texto é opcional; se existe, não pode ser em branco nem passar do limite de um direct. */
export function validateHandoff(node: HandoffNode, add: AddIssue): void {
  if (node.text === null) return;
  if (node.text.trim() === "") add("texto_vazio", node.id, "Escreva a mensagem ou tire o texto: o bloco também funciona sem mensagem.");
  else if (utf8Bytes(node.text) > MAX_MESSAGE_BYTES) add("texto_longo", node.id, `Mensagem longa demais: ${utf8Bytes(node.text)} de ${MAX_MESSAGE_BYTES} bytes.`);
}

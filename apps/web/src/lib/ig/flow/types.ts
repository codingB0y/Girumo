/**
 * O fluxo do Instagram como dado: um grafo pequeno, guardado em jsonb
 * (`ig_flows.draft` / `ig_flows.published`). Spec §6.
 *
 * Tudo nesta pasta é PURO (sem I/O): painel e servidor validam com a mesma
 * função, e as duas visões saem do mesmo grafo.
 */
/** Uma saída por escolha de pergunta (ou valor de "Se…"), na ordem: `v0` … `v12`. */
export type ChoiceOut = "v0" | "v1" | "v2" | "v3" | "v4" | "v5" | "v6" | "v7" | "v8" | "v9" | "v10" | "v11" | "v12";
/** Uma saída por botão "vai para outro bloco" de uma mensagem com botões, na ordem: `b0` … `b2`. */
export type ButtonOut = "b0" | "b1" | "b2";
export type FlowOut = "next" | "replied" | "timeout" | "yes" | "no" | "clicked" | "not_clicked" | "other" | "reminder" | ChoiceOut | ButtonOut;

export const MAX_CHOICES = 13;
export const MAX_CHOICE_LENGTH = 20;
/** O Instagram aceita até 3 botões por mensagem, com rótulo de até 20 caracteres. */
export const MAX_BUTTONS = 3;

export const buttonOut = (i: number): FlowOut => `b${i}` as FlowOut;

/** O índice do botão que a saída `b<i>` representa; `null` para qualquer outra saída. */
export function buttonIndex(out: FlowOut): number | null {
  const m = /^b(\d)$/.exec(out);
  return m && Number(m[1]) < MAX_BUTTONS ? Number(m[1]) : null;
}

/**
 * O que um botão faz ao ser tocado. `goto` volta ao robô (postback) e leva ao bloco ligado na saída `b<i>`;
 * os outros abrem um link fora do Instagram e não avisam o robô do toque.
 */
export type ButtonAction =
  | { kind: "goto" }
  | { kind: "group"; campaignSlug: string | null }
  | { kind: "whatsapp"; phone: string; text: string }
  | { kind: "url"; url: string };
export type FlowButton = { label: string; action: ButtonAction };

export function choiceOut(i: number): FlowOut {
  return `v${i}` as FlowOut;
}

/** O índice da escolha que a saída `v<i>` representa; `null` para qualquer outra saída. */
export function choiceIndex(out: FlowOut): number | null {
  const m = /^v(\d{1,2})$/.exec(out);
  return m && Number(m[1]) < MAX_CHOICES ? Number(m[1]) : null;
}

/** Saída sem aresta = o fluxo para ali. Não existe bloco "fim". */
export type FlowEdge = { from: string; out: FlowOut; to: string };

export type TriggerNode = {
  id: string;
  type: "trigger";
  on: "comment" | "dm";
  keywords: string[];
  /** Só `comment`. `null` = qualquer post ou reel. */
  postId: string | null;
  /** Só `comment`. Resposta pública no comentário; `null` = não responde. */
  publicReply: string | null;
  /** Só `dm`. Resposta a story também dispara. */
  storyReplies: boolean;
  /**
   * Só `dm`. Qualquer mensagem dispara e as palavras não contam. Entra só quando nenhum fluxo com palavra
   * casou e a conversa estava parada há 24 h (não atropela atendimento). Ausente = `false`.
   */
  anyMessage?: boolean;
};

export type MessageNode = {
  id: string;
  type: "message";
  text: string;
  /** Rótulo do botão (o toque conta como resposta). Proibido no primeiro direct depois de comentário. */
  button: string | null;
  /**
   * Espera a resposta (ou o toque) da pessoa. `null` = segue direto.
   * `keywords`: só uma resposta com uma delas libera o próximo bloco; vazio ou ausente = qualquer resposta.
   */
  wait: { minutes: number; keywords?: string[] } | null;
  /**
   * Pergunta com escolhas (1 a 13, até 20 caracteres): sempre espera, sem botão. Cada escolha tem a
   * própria saída (`v0` …) e há `other` para o que não casar. Vírgula separa alternativas ("Sim, quero").
   */
  choices?: string[];
  /** Campo da ficha onde a resposta fica. */
  saveTo?: string | null;
  /**
   * Mensagem com botões (1 a 3): cada um vai para outro bloco (saída `b<i>`) ou abre um link. Sem `button` nem
   * `choices` junto. Com botão de ir, espera o toque; `other` pega quem digita em vez de tocar.
   */
  buttons?: FlowButton[];
  /**
   * Recebe `text` uma vez, `minutes` depois, com os mesmos botões ou escolhas: com `wait`, quem não respondeu (e o
   * bloco segue esperando); sem `wait`, no último bloco do caminho e com botão do grupo, quem não clicou no link.
   * Nos outros não vale. Um lembrete por atendimento. Ausente ou `null` = sem lembrete.
   * `button` (só com `wait`): o lembrete sai com este botão no lugar dos da pergunta, e o toque leva à saída `reminder`.
   * A pergunta continua esperando: os botões dela, mais acima na conversa, ainda valem.
   */
  reminder?: { minutes: number; text: string; button?: string | null } | null;
};

export type InviteNode = {
  id: string;
  type: "invite";
  text: string;
  /** Link mestre da campanha (`/r/<slug>`), acrescentado no fim do texto. */
  campaignSlug: string | null;
  /** Rótulo do botão que abre o link (no lugar do link no fim do texto). Ausente em fluxo antigo = sem botão. */
  button?: string | null;
  /** Depois de quanto tempo sem clique a saída `not_clicked` dispara. */
  remindAfterMinutes: number | null;
};

/** Põe e tira etiquetas da pessoa. Não manda mensagem, então pode vir em qualquer lugar. */
export type TagNode = { id: string; type: "tag"; add: string[]; remove: string[] };

export type ConditionNode = {
  id: string;
  type: "condition";
  check: "follows" | "clicked" | "field" | "tag";
  /** `field`: o campo da ficha comparado. */
  field?: string;
  /** `field`: um valor por saída (`v0` …); o valor inteiro é comparado. */
  values?: string[];
  /** `tag`: a etiqueta conferida. */
  tag?: string;
};

/** Fim de caminho: manda o texto (se houver), põe a conversa em Aguardando você e pausa o robô com a pessoa por 24 h. Sem saída. */
export type HandoffNode = { id: string; type: "handoff"; text: string | null };

/** Manda uma foto ou um vídeo da loja e segue. `name` é o nome do arquivo, para achar o bloco; `null` = ainda sem arquivo. */
export type MediaNode = { id: string; type: "media"; mediaId: string | null; kind: "image" | "video" | null; name: string };

export type FlowNode = TriggerNode | MessageNode | InviteNode | TagNode | ConditionNode | HandoffNode | MediaNode;

export type FlowDef = { v: 1; nodes: FlowNode[]; edges: FlowEdge[] };

/** As saídas que a trilha principal segue, em ordem de preferência (o 1º botão de ir é o caminho principal). */
export const MAIN_OUTS: readonly FlowOut[] = ["next", "replied", "v0", "yes", "clicked", "b0", "b1", "b2"];

/** Os índices dos botões que voltam ao robô (cada um com a sua saída `b<i>`). */
export const gotoButtons = (node: MessageNode): number[] =>
  (node.buttons ?? []).flatMap((b, i) => (b.action.kind === "goto" && i < MAX_BUTTONS ? [i] : []));

const choiceOuts = (n: number): FlowOut[] => Array.from({ length: Math.min(n, MAX_CHOICES) }, (_, i) => choiceOut(i));

/** O botão próprio do lembrete; `null` quando ele repete os botões da pergunta. Texto vazio conta: o lojista ainda está escrevendo. */
export const botaoDoLembrete = (node: FlowNode): string | null => (node.type === "message" && node.wait ? (node.reminder?.button ?? null) : null);

/** O que sobra para quem não respondeu: o botão do lembrete e o fim da espera. */
const outsDaEspera = (node: MessageNode): FlowOut[] => (node.wait ? [...(botaoDoLembrete(node) !== null ? (["reminder"] as const) : []), "timeout"] : []);

export function outsOf(node: FlowNode): FlowOut[] {
  switch (node.type) {
    case "trigger":
      return ["next"];
    case "message":
      if (node.choices && node.choices.length > 0) return [...choiceOuts(node.choices.length), "other", ...outsDaEspera(node)];
      // Só com botão de ir há o que esperar; só com links a mensagem segue direto.
      if (gotoButtons(node).length > 0) return [...gotoButtons(node).map(buttonOut), "other", ...outsDaEspera(node)];
      return node.wait ? ["replied", ...outsDaEspera(node)] : ["next"];
    case "invite":
      return ["clicked", "not_clicked"];
    case "tag":
    case "media":
      return ["next"];
    case "handoff":
      return [];
    case "condition":
      if (node.check === "field") return [...choiceOuts(node.values?.length ?? 0), "other"];
      return ["yes", "no"];
  }
}

/** A janela da Meta é de 24 h; paramos em 23 pra não disputar o último minuto. */
export const MAX_WAIT_MINUTES = 1380;
/** Limite da Meta para um direct, em BYTES UTF-8 (emoji custa 4). */
export const MAX_MESSAGE_BYTES = 1000;
/** Espaço guardado para o link que o convite acrescenta no fim do texto. */
export const LINK_RESERVE_BYTES = 120;
export const MAX_TEXT_WITH_BUTTON = 640;
export const MAX_BUTTON_LABEL = 20;
export const MAX_KEYWORDS = 10;
export const MAX_KEYWORD_LENGTH = 40;
export const MAX_PUBLIC_REPLY = 300;
/** Um catálogo inteiro em vídeo pede dois blocos por kit (vídeo e texto). */
export const MAX_NODES = 150;
/**
 * Vídeos que saem em seguida, sem esperar a pessoa. Cada um leva até uns 31 s para o Instagram aceitar e o envio todo
 * cabe nos 300 s do webhook (`maxDuration`): mais que isso, ele seria cortado no meio, sem aviso.
 */
export const MAX_VIDEOS_SEGUIDOS = 8;
/** Uma pergunta cheia tem 13 escolhas + `other` + `timeout`. */
export const MAX_EDGES = MAX_NODES * (MAX_CHOICES + 2);

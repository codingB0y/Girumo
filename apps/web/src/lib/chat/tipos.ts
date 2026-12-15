/**
 * Tipos do chat do site: o roteiro (grafo), as respostas, a aparência e os ajustes.
 *
 * Arquivo PURO: sem `server-only`, sem zod e sem import de fora de `lib/chat`. Entra no pacote
 * do navegador (`/chat/c.js` e `/chat/w.js`). O JSON guardado em `chat_flows.draft`,
 * `chat_flow_versions.flow`, `appearance` e `settings` é exatamente estes tipos.
 */
export type Opcao = { id: string; text: string };

export type NoMensagem = { id: string; type: "mensagem"; text: string };
export type NoPergunta = { id: string; type: "pergunta"; text: string; label: string; options: Opcao[] };
export type TipoDeCampo = "nome" | "whatsapp" | "email" | "texto";
/** `opcional`: a pessoa pode pular (botão "Pular"). Nunca em campo `whatsapp`. */
export type NoCampo = { id: string; type: "campo"; field: TipoDeCampo; text: string; label: string; opcional?: boolean };
/** A resposta da pergunta `node` é uma das opções `in`. */
export type Teste = { node: string; in: string[] };
/** E de OUs: todo grupo de `all` precisa de pelo menos um `any` verdadeiro. */
export type Condicao = { all: { any: Teste[] }[] };
export type NoSe = { id: string; type: "se"; when: Condicao };
export type SaidaDoFim = { label: string; url: string };
export type NoFim = {
  id: string;
  type: "fim";
  result: "qualificado" | "desqualificado";
  /** Nome interno. No desqualificado é o MOTIVO que aparece nos relatórios ("Só pra família"). */
  name: string;
  /** O que o chat diz no final. `{nome}` vira o primeiro nome, se já souber. */
  text: string;
  /** Qualificado: etiqueta do lead ("quente"). */
  tag?: string;
  /** Qualificado: código que vai no texto do WhatsApp ("AT-Q"). */
  code?: string;
  /** Desqualificado: botão de saída ("Entrar no grupo VIP"). */
  exit?: SaidaDoFim;
};
export type ChatNode = NoMensagem | NoPergunta | NoCampo | NoSe | NoFim;

/** Saídas: mensagem e campo → "next"; pergunta → id da opção; se → "sim" | "nao"; fim → nenhuma. */
export type Aresta = { from: string; out: string; to: string };
export type ChatFlow = { v: 1; start: string; nodes: ChatNode[]; edges: Aresta[] };

/**
 * `escolhas`: id da pergunta → id da opção. `campos`: id do campo → valor (navegador) ou `true` (servidor no passo).
 * Valor `""` = a pessoa pulou; só vale em campo `opcional`.
 */
export type Respostas = { escolhas: Record<string, string>; campos: Record<string, string | true> };

export type Andamento =
  | { tipo: "aguardando"; no: NoPergunta | NoCampo; trilha: string[] }
  | { tipo: "fim"; no: NoFim; trilha: string[] }
  | { tipo: "quebrado"; em: string; trilha: string[] };

export type Aparencia = {
  /** Topo do chat. Vazio → nome da loja. */
  nome: string;
  /** Linha de baixo do topo ("Atendimento"). */
  linha: string;
  /** URL https da foto no Storage; `null` → iniciais. */
  foto: string | null;
  cores: { topo: string; botoes: string; respostas: string };
  letra: "sistema" | "lexend" | "manrope" | "jost";
  balao: {
    ligado: boolean;
    /** Vazio → só o círculo. */
    texto: string;
    lado: "direita" | "esquerda";
    /** `null` → não abre sozinho. */
    abrirSozinhoSeg: number | null;
    telaCheiaNoCelular: boolean;
  };
};

export type Destino =
  | { tipo: "whatsapp"; numero: string }
  | { tipo: "grupo"; trackedLinkId: string }
  | { tipo: "mensagem" };

export type Ajustes = {
  destino: Destino;
  /** No celular, tentar `whatsapp://` antes do `https://wa.me`. */
  deepLink: boolean;
  /** Contar 3 s e abrir o WhatsApp sem toque (só celular). */
  abrirWhatsappSozinho: boolean;
  /** Quem já passou neste aparelho vê direto o botão do WhatsApp. */
  reconhecerRetorno: boolean;
  /** Frase do horário de atendimento, mostrada no fim qualificado. */
  horario: string;
  pixel: { navegador: boolean; servidor: boolean };
  /** Conversão do Google Ads pelo servidor. SÓ do servidor: nunca entra no documento público nem no widget. */
  googleAds: { conta: string | null; conversao: string | null };
  /** Política de privacidade da loja (aviso antes do número). */
  privacidadeUrl: string | null;
};

export type Pendencia = { nivel: "erro" | "aviso"; codigo: string; no: string | null; texto: string };
export type LinhaDoResumo = { rotulo: string; valor: string };
export type Resumo = { linhas: LinhaDoResumo[]; texto: string };

/** De onde a visita veio. O carregador monta, a conversa repassa, o servidor grava na sessão. */
export type OrigemDaVisita = {
  pagina: string | null; entrada: string | null; referrer: string | null;
  utm: { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null };
  fbclid: string | null; gclid: string | null; fbc: string | null; fbp: string | null;
};

/** Bloco `<script type="application/json" id="gw-dados">` do documento (PR 4 escreve, PR 5 lê). */
export type DadosDoChat = {
  chat: string;                 // id público
  versao: number;               // 0 no teste
  token: string;
  teste: boolean;
  roteiro: ChatFlow;
  aparencia: Aparencia;         // já com os padrões
  loja: string;                 // nome do topo quando `aparencia.nome` é vazio
  destino: "whatsapp" | "grupo" | "mensagem";   // só o tipo; número nunca
  abrirWhatsappSozinho: boolean;
  reconhecerRetorno: boolean;
  horario: string;
  pixel: boolean;               // ajustes.pixel.navegador
  privacidadeUrl: string | null;
};

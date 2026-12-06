# Chat do site — PR 2: Núcleo puro (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar pronto, testado e sem I/O tudo o que os outros PRs do chat importam: os tipos do roteiro, a forma (zod) do que o painel grava, o motor `andar()` que roda igual no navegador e no servidor, a validação dos campos, as pendências que barram o "Publicar", o resumo que vai para o WhatsApp da vendedora, os três roteiros-modelo, a regra dos sites autorizados e o par de links do WhatsApp. Nenhuma rota, nenhuma tela, nenhuma migração.

**Architecture:** Oito arquivos em `apps/web/src/lib/chat/`, cada um com o seu teste, e uma função nova em `lib/links/deep-link.ts`. O roteiro é um grafo `{ v, start, nodes, edges }`. Cinco arquivos (`tipos.ts`, `motor.ts`, `campos.ts`, `resumo.ts`, `dominios.ts`) entram no pacote do navegador dos PRs 5 e 6: não têm `server-only`, `node:`, zod nem import com efeito, e um teste lê os fontes e trava isso. `schema.ts` (zod) e `validar.ts` ficam no servidor e no painel. O roteiro tem dois níveis de regra: a **forma** (`roteiroSchema`: chaves estritas, ids, teto folgado) deixa salvar rascunho incompleto; as **pendências** (`pendenciasDoRoteiro`: grafo e `LIMITES`) barram a publicação. Toda análise do grafo é busca em largura ou em profundidade, com custo linear em nós e arestas: nenhuma enumera caminhos.

**Tech Stack:** TypeScript estrito (alvo ES2017), zod 4.4 (`z.strictObject`, `.default`, `.prefault`), `node:test` via `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (Fase 1: roteiro, motor, regras de publicação).
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Contrato ("Tipos" e "Núcleo puro"), Global Constraints e Review Focus do índice valem aqui, inclusive "Ambiente do worktree" e a verificação TS.

## Constantes deste PR (exatas)

- `LIMITES` (`schema.ts`): `nos 60`, `opcoes 8`, `fins 10`, `textoDoNo 600`, `textoDaOpcao 80`, `label 40`, `name 60`, `tag 24`, `code 12`, `rotuloDaSaida 40`, `url 500`, `bytesDoRoteiro 65536`. O `roteiroSchema` aceita até o **dobro** de cada um (rascunho salva acima do limite; a pendência `limite` barra a publicação) e 960 arestas.
- Ids: `ID_DO_ROTEIRO_RE = /^[a-z0-9_]{1,24}$/` para nó, opção e saída; `__proto__` e `constructor` recusados; opção diferente de `next`, `sim`, `nao` (`SAIDAS_RESERVADAS`). `ID_PUBLICO_RE = /^gw_[a-z0-9]{16}$/`.
- `LIMITES_DA_APARENCIA`: `nome 60`, `linha 60`, `textoDoBalao 40`, `abrirSozinhoMin 3`, `abrirSozinhoMax 120`, `horario 160`, `url 500`.
- `APARENCIA_PADRAO`: `nome ""`, `linha "Atendimento"`, `foto null`, cores `topo #173F68`, `botoes #E98B2B`, `respostas #D6E6F6`, `letra "sistema"`, balão `ligado true`, `texto "Fale com a gente"`, `lado "direita"`, `abrirSozinhoSeg null`, `telaCheiaNoCelular true`.
- `AJUSTES_PADRAO`: `destino { tipo: "mensagem" }`, `deepLink true`, `abrirWhatsappSozinho true`, `reconhecerRetorno true`, `horario ""`, `pixel { navegador: true, servidor: true }`, `privacidadeUrl null`.
- Campos (`campos.ts`): nome 2 a 80; e-mail até 254; texto até 500; WhatsApp por `normalizeWhatsappBR`.
- Resumo (`resumo.ts`): `TETO_DO_RESUMO = 1000` caracteres; rótulos fixos `Nome`, `Interesse`, `Código`; saudação `Oi! Meu nome é {nome}. Vim pela página da loja.` e, sem nome, `Oi! Vim pela página da loja.`.
- Modelos (`modelos.ts`), nesta ordem: `pre-atendimento-atacado`, `simples`, `em-branco`. Nenhum `fim` de modelo tem `exit`.
- Códigos de pendência: `inicio`, `aresta`, `saida-solta`, `ciclo`, `sem-qualificado`, `sem-whatsapp`, `se-orfao`, `texto-vazio`, `limite` (erro); `inalcancavel`, `contato-antes-de-parar` (aviso).

## Review Focus deste PR

Os itens do Review Focus do índice que caem aqui, com a task que cobre:

1. **Resultado forjado (item 2).** O motor trata opção que não existe, campo vazio e chave herdada de `Object.prototype` como "sem resposta", e o `se` só olha resposta de pergunta do próprio caminho (Task 3). Nenhum roteiro publica com caminho até um fim qualificado que pule o campo `whatsapp` (Task 5, `sem-whatsapp`).
2. **Dado pessoal de quem não passou (item 3).** O modelo de atacado pede o WhatsApp depois da última pergunta que para a conversa, e as três respostas que param terminam sem passar por ele (Task 7). Roteiro que pede contato antes de uma resposta que ainda pode parar ganha o aviso `contato-antes-de-parar` (Task 5).
3. **Site não autorizado (item 1).** `ancestraisDoChat` só devolve host que passa de novo por `normalizarDominio` (nada do banco chega cru no cabeçalho da CSP) e `origemAutorizada` compara a origem inteira, com `https` e sem porta (Task 8).
4. **WhatsApp que não abre (item 7).** `whatsappSendLinks` devolve o par `https`/`deep` com o mesmo número e o mesmo texto, e não quebra com emoji cortado ao meio (Task 9).
5. **Abuso (item 8).** Zod estrito em todo nível, teto de nós, opções, arestas e bytes na forma; URL de saída, foto e política só `https` (Task 2).
6. **Pacote do navegador.** Os cinco arquivos que vão para o `c.js`/`w.js` não importam zod, `server-only`, `node:` nem `schema.ts`/`validar.ts` (Task 10).

**Antes de começar** (raiz do checkout principal, PowerShell):

```powershell
git fetch origin main
git ls-tree --name-only origin/main apps/web/src/lib/pages/phone.ts apps/web/src/lib/custom-domains/host.ts apps/web/src/lib/links/deep-link.ts apps/web/src/lib/links/deep-link.test.ts
git ls-tree --name-only origin/main apps/web/src/lib/chat/
git worktree add .claude/worktrees/chat-pr2-nucleo -b feat/chat-pr2-nucleo origin/main
```

Expected: o primeiro `ls-tree` lista os 4 caminhos (o código de `main` em que este PR se apoia); faltou um, parar. O segundo não lista nada: `lib/chat` nasce neste PR (se listar, outro PR da série já criou a pasta: parar e conferir o que existe). Este PR não depende de nenhum outro da série. `node_modules` por junction (índice, "Ambiente do worktree"). Os comandos de teste abaixo rodam em `apps/web` do worktree.

| Arquivo | Responsabilidade |
|---|---|
| `apps/web/src/lib/chat/tipos.ts` (+ `tipos.test.ts`) | os tipos do contrato; o teste trava as chaves do JSON e o pacote do navegador |
| `apps/web/src/lib/chat/schema.ts` (+ `schema.test.ts`) | `LIMITES`, forma do roteiro, aparência e ajustes com padrão em todo campo |
| `apps/web/src/lib/chat/motor.ts` (+ `motor.test.ts`) | `andar`, `comNome`, `primeiroNome` |
| `apps/web/src/lib/chat/campos.ts` (+ `campos.test.ts`) | `validarCampo`, `TEXTO_DO_ERRO` |
| `apps/web/src/lib/chat/validar.ts` (+ `validar.test.ts`) | `pendenciasDoRoteiro`, `podePublicar` |
| `apps/web/src/lib/chat/resumo.ts` (+ `resumo.test.ts`) | `montarResumo` |
| `apps/web/src/lib/chat/modelos.ts` (+ `modelos.test.ts`) | `MODELOS` e as regras do roteiro de atacado |
| `apps/web/src/lib/chat/dominios.ts` (+ `dominios.test.ts`) | `normalizarDominio`, `ancestraisDoChat`, `origemAutorizada` |
| `apps/web/src/lib/links/deep-link.ts` (+ `deep-link.test.ts`, modifica) | `whatsappSendLinks` |

18 arquivos, 16 novos. Passa de 10 porque cada módulo leva o próprio teste; é uma coisa só (o núcleo), sem rota, tela ou banco.

---

### Task 1: Tipos do contrato (`tipos.ts`)

**Files:** Create `apps/web/src/lib/chat/tipos.ts`. Test: `apps/web/src/lib/chat/tipos.test.ts`.

**Interfaces:**
- Consumes: nada.
- Produces: todos os tipos de "Tipos" do índice, com os mesmos nomes e chaves: `Opcao`, `NoMensagem`, `NoPergunta`, `TipoDeCampo`, `NoCampo`, `Teste`, `Condicao`, `NoSe`, `SaidaDoFim`, `NoFim`, `ChatNode`, `Aresta`, `ChatFlow`, `Respostas`, `Andamento`, `Aparencia`, `Destino`, `Ajustes`, `Pendencia`, `LinhaDoResumo`, `Resumo`, `OrigemDaVisita`, `DadosDoChat`.

O arquivo só tem tipos, e `tsx --test` apaga `import type` sem conferir nada. Por isso o teste que falha primeiro é o `tsc`, não o `tsx`: os exemplos do teste só compilam se o contrato existir com estas chaves.

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/tipos.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import type { Ajustes, Andamento, Aparencia, ChatFlow, ChatNode, DadosDoChat, OrigemDaVisita, Pendencia, Respostas, Resumo } from "./tipos";

// `tsx --test` não confere tipo: quem trava o contrato deste arquivo é o `tsc` do gate, que
// compila estes exemplos. O que roda aqui confere as chaves que viram JSON no banco e no documento.

const ROTEIRO: ChatFlow = {
  v: 1,
  start: "oi",
  nodes: [
    { id: "oi", type: "mensagem", text: "Oi!" },
    { id: "uso", type: "pergunta", text: "Você compra pra quê?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja física" }] },
    { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "regra", type: "se", when: { all: [{ any: [{ node: "uso", in: ["loja"] }] }] } },
    { id: "passou", type: "fim", result: "qualificado", name: "Passou", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
    { id: "parou", type: "fim", result: "desqualificado", name: "Parou", text: "Até mais.", exit: { label: "Ver o site", url: "https://loja-exemplo.com.br" } },
  ],
  edges: [{ from: "oi", out: "next", to: "uso" }],
};

/** Saídas de cada tipo de nó. O `never` do fim quebra o `tsc` se entrar um tipo novo sem tratar aqui. */
function saidas(no: ChatNode): string[] {
  switch (no.type) {
    case "mensagem":
    case "campo":
      return ["next"];
    case "pergunta":
      return no.options.map((o) => o.id);
    case "se":
      return ["sim", "nao"];
    case "fim":
      return [];
    default: {
      const nunca: never = no;
      return nunca;
    }
  }
}

test("cada tipo de nó tem as saídas do contrato", () => {
  assert.deepEqual(ROTEIRO.nodes.map(saidas), [["next"], ["loja"], ["next"], ["sim", "nao"], [], []]);
});

test("as chaves que viram JSON são as do contrato, sem snake_case", () => {
  const origem: OrigemDaVisita = {
    pagina: "https://loja-exemplo.com.br/kits",
    entrada: "https://loja-exemplo.com.br/",
    referrer: null,
    utm: { source: "meta", medium: "cpc", campaign: "atacado", content: "video-1", term: "conjunto-a" },
    fbclid: null,
    gclid: null,
    fbc: null,
    fbp: null,
  };
  const aparencia: Aparencia = {
    nome: "",
    linha: "Atendimento",
    foto: null,
    cores: { topo: "#173F68", botoes: "#E98B2B", respostas: "#D6E6F6" },
    letra: "sistema",
    balao: { ligado: true, texto: "Fale com a gente", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
  };
  const ajustes: Ajustes = {
    destino: { tipo: "whatsapp", numero: "+5511900000000" },
    deepLink: true,
    abrirWhatsappSozinho: true,
    reconhecerRetorno: true,
    horario: "",
    pixel: { navegador: true, servidor: true },
    privacidadeUrl: null,
  };
  const dados: DadosDoChat = {
    chat: "gw_0123456789abcdef",
    versao: 1,
    token: "t",
    teste: false,
    roteiro: ROTEIRO,
    aparencia,
    loja: "Loja Exemplo",
    destino: ajustes.destino.tipo,
    abrirWhatsappSozinho: ajustes.abrirWhatsappSozinho,
    reconhecerRetorno: ajustes.reconhecerRetorno,
    horario: ajustes.horario,
    pixel: ajustes.pixel.navegador,
    privacidadeUrl: ajustes.privacidadeUrl,
  };
  assert.deepEqual(Object.keys(dados), [
    "chat", "versao", "token", "teste", "roteiro", "aparencia", "loja", "destino",
    "abrirWhatsappSozinho", "reconhecerRetorno", "horario", "pixel", "privacidadeUrl",
  ]);
  assert.deepEqual(Object.keys(origem), ["pagina", "entrada", "referrer", "utm", "fbclid", "gclid", "fbc", "fbp"]);
  assert.deepEqual(Object.keys(ROTEIRO), ["v", "start", "nodes", "edges"]);
  assert.deepEqual(JSON.parse(JSON.stringify(dados)), dados);
});

test("respostas, andamento, pendência e resumo têm a forma que os outros PRs consomem", () => {
  const respostas: Respostas = { escolhas: { uso: "loja" }, campos: { zap: true } };
  const andamentos: Andamento[] = [
    { tipo: "aguardando", no: { id: "zap", type: "campo", field: "whatsapp", text: "", label: "" }, trilha: ["oi", "uso", "zap"] },
    { tipo: "fim", no: { id: "parou", type: "fim", result: "desqualificado", name: "Parou", text: "" }, trilha: ["oi", "uso", "parou"] },
    { tipo: "quebrado", em: "oi", trilha: ["oi"] },
  ];
  const pendencia: Pendencia = { nivel: "erro", codigo: "ciclo", no: "oi", texto: "x" };
  const resumo: Resumo = { linhas: [{ rotulo: "Nome", valor: "Ana" }], texto: "Oi!" };
  assert.deepEqual(andamentos.map((a) => a.tipo), ["aguardando", "fim", "quebrado"]);
  assert.deepEqual(Object.keys(respostas), ["escolhas", "campos"]);
  assert.deepEqual(Object.keys(pendencia), ["nivel", "codigo", "no", "texto"]);
  assert.deepEqual(Object.keys(resumo), ["linhas", "texto"]);
});
```

- [ ] **Step 2: Rodar e ver falhar** — na raiz do worktree: `npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json` → FAIL: `src/lib/chat/tipos.test.ts: error TS2307: Cannot find module './tipos'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/tipos.ts` (o bloco de "Tipos" do índice, sem mudar nome nem chave):

```ts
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
export type NoCampo = { id: string; type: "campo"; field: TipoDeCampo; text: string; label: string };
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

/** `escolhas`: id da pergunta → id da opção. `campos`: id do campo → valor (navegador) ou `true` (servidor no passo). */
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
```

- [ ] **Step 4: Rodar e ver passar** — o `tsc` do Step 2 → sem erro; em `apps/web`: `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/tipos.test.ts"` → PASS (3 testes).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/tipos.ts apps/web/src/lib/chat/tipos.test.ts`; `git commit -m "feat(chat): contract types for the site chat flow"`.

### Task 2: Forma do que o painel grava (`schema.ts`)

**Files:** Create `apps/web/src/lib/chat/schema.ts`. Test: `apps/web/src/lib/chat/schema.test.ts`.

**Interfaces:**
- Consumes: `ChatFlow`, `Aparencia`, `Ajustes` (Task 1); `zod` 4.
- Produces:

  ```ts
  export const LIMITES: { nos: 60; opcoes: 8; fins: 10; textoDoNo: 600; textoDaOpcao: 80; label: 40; name: 60; tag: 24; code: 12; rotuloDaSaida: 40; url: 500; bytesDoRoteiro: 65536 };
  export const ID_PUBLICO_RE: RegExp;            // /^gw_[a-z0-9]{16}$/
  export const ID_DO_ROTEIRO_RE: RegExp;         // /^[a-z0-9_]{1,24}$/
  export const SAIDAS_RESERVADAS: readonly string[];   // ["next", "sim", "nao"]
  export const LETRAS_DO_CHAT: readonly ["sistema", "lexend", "manrope", "jost"];
  export const LIMITES_DA_APARENCIA: { nome: 60; linha: 60; textoDoBalao: 40; abrirSozinhoMin: 3; abrirSozinhoMax: 120; horario: 160; url: 500 };
  export function bytesDoRoteiro(flow: unknown): number;
  export const roteiroSchema: z.ZodType<ChatFlow>;
  export const APARENCIA_PADRAO: Aparencia;
  export const AJUSTES_PADRAO: Ajustes;
  export const aparenciaSchema: z.ZodType<Aparencia>;   // parse({}) → APARENCIA_PADRAO
  export const ajustesSchema: z.ZodType<Ajustes>;       // parse({}) → AJUSTES_PADRAO
  ```

Decisões desta task (o índice dá os nomes; o detalhe é daqui):

- **Forma × pendência.** `roteiroSchema` recusa o que o editor nunca deveria produzir (chave a mais, tipo desconhecido, id fora do formato ou repetido, URL que não é `https`) e aceita o que o lojista ainda vai arrumar (texto vazio, pergunta sem opção, `start` que não existe, tamanho até o dobro de `LIMITES`). Assim o PATCH do rascunho (PR 7) salva e devolve as pendências, em vez de responder 400 a quem está no meio da edição.
- **`z.ZodType<…>` na declaração.** O compilador confere que a saída do schema é o tipo do contrato, e quem chama `safeParse` recebe `ChatFlow`/`Aparencia`/`Ajustes` direto.
- **`.prefault({})` nos objetos de dentro** (`cores`, `balao`, `pixel`): no zod 4 o `.default()` devolve o valor sem validar; o `.prefault({})` passa o `{}` pelo schema de dentro, que então preenche campo a campo.
- **Destino incompleto é forma válida** (`numero: ""`, `trackedLinkId: ""`): o lojista escolhe "WhatsApp" e digita o número depois. Quem cobra o número é a tela de publicar (PR 8).
- **Id `__proto__` e `constructor` recusados:** viram chave de `respostas.escolhas`/`campos`, e todo objeto já tem essas duas.

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/schema.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AJUSTES_PADRAO,
  APARENCIA_PADRAO,
  ID_PUBLICO_RE,
  LETRAS_DO_CHAT,
  LIMITES,
  ajustesSchema,
  aparenciaSchema,
  bytesDoRoteiro,
  roteiroSchema,
} from "./schema";
import type { ChatFlow } from "./tipos";

function roteiro(): ChatFlow {
  return {
    v: 1,
    start: "oi",
    nodes: [
      { id: "oi", type: "mensagem", text: "Oi!" },
      {
        id: "uso",
        type: "pergunta",
        text: "Você compra pra quê?",
        label: "Pra quê",
        options: [
          { id: "loja", text: "Tenho loja física" },
          { id: "familia", text: "É pra minha família" },
        ],
      },
      { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
      { id: "regra", type: "se", when: { all: [{ any: [{ node: "uso", in: ["loja"] }] }] } },
      { id: "quente", type: "fim", result: "qualificado", name: "Lead quente", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
      { id: "morna", type: "fim", result: "qualificado", name: "Lead morno", text: "Pronto!" },
      {
        id: "parou",
        type: "fim",
        result: "desqualificado",
        name: "Só pra família",
        text: "Por aqui é só pra quem revende.",
        exit: { label: "Entrar no grupo VIP", url: "https://loja-exemplo.com.br/vip" },
      },
    ],
    edges: [
      { from: "oi", out: "next", to: "uso" },
      { from: "uso", out: "loja", to: "zap" },
      { from: "uso", out: "familia", to: "parou" },
      { from: "zap", out: "next", to: "regra" },
      { from: "regra", out: "sim", to: "quente" },
      { from: "regra", out: "nao", to: "morna" },
    ],
  };
}

/** Cópia do roteiro com uma mudança (o teste mexe no JSON como o painel mandaria). */
function mudado(mexer: (r: any) => void): unknown {
  const copia = JSON.parse(JSON.stringify(roteiro()));
  mexer(copia);
  return copia;
}

test("o roteiro completo passa e volta igual", () => {
  const lido = roteiroSchema.safeParse(roteiro());
  assert.equal(lido.success, true);
  if (lido.success) assert.deepEqual(lido.data, roteiro());
});

test("chave a mais é erro em todo nível", () => {
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.extra = 1))).success, false);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[0].cor = "red"))).success, false);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[1].options[0].peso = 2))).success, false);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.edges[0].rotulo = "x"))).success, false);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[6].exit.alvo = "_blank"))).success, false);
});

test("versão, tipo de nó e tipo de campo desconhecidos são erro", () => {
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.v = 2))).success, false);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[0].type = "audio"))).success, false);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[2].field = "cpf"))).success, false);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[4].result = "talvez"))).success, false);
});

test("id: formato, repetido, reservado e chave de Object.prototype", () => {
  for (const ruim of ["", "Oi", "com-hifen", "com espaço", "a".repeat(25), "__proto__", "constructor"]) {
    assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[0].id = ruim))).success, false, JSON.stringify(ruim));
  }
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[2].id = "oi"))).success, false, "nó repetido");
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[1].options[1].id = "loja"))).success, false, "opção repetida");
  for (const reservado of ["next", "sim", "nao"]) {
    assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[1].options[0].id = reservado))).success, false, reservado);
  }
  // A mesma opção em perguntas diferentes pode: o id só precisa ser único dentro da pergunta.
  assert.equal(
    roteiroSchema.safeParse(
      mudado((r) => r.nodes.push({ id: "outra", type: "pergunta", text: "", label: "", options: [{ id: "loja", text: "" }] })),
    ).success,
    true,
  );
});

test("rascunho incompleto salva: texto vazio, pergunta sem opção, início que não existe", () => {
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[0].text = ""))).success, true);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[1].options = []))).success, true);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.start = "sumiu"))).success, true);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[6].exit = { label: "", url: "" }))).success, true);
  assert.equal(roteiroSchema.safeParse({ v: 1, start: "a", nodes: [], edges: [] }).success, true);
});

test("acima do limite salva (vira pendência), acima do dobro não", () => {
  const texto = (n: number) => mudado((r) => (r.nodes[0].text = "x".repeat(n)));
  assert.equal(roteiroSchema.safeParse(texto(LIMITES.textoDoNo + 1)).success, true);
  assert.equal(roteiroSchema.safeParse(texto(LIMITES.textoDoNo * 2 + 1)).success, false);

  const opcoes = (n: number) =>
    mudado((r) => (r.nodes[1].options = Array.from({ length: n }, (_, i) => ({ id: `o${i}`, text: "x" }))));
  assert.equal(roteiroSchema.safeParse(opcoes(LIMITES.opcoes + 1)).success, true);
  assert.equal(roteiroSchema.safeParse(opcoes(LIMITES.opcoes * 2 + 1)).success, false);

  const nos = (n: number) => ({
    v: 1,
    start: "n0",
    nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, type: "mensagem", text: "x" })),
    edges: [],
  });
  assert.equal(roteiroSchema.safeParse(nos(LIMITES.nos + 1)).success, true);
  assert.equal(roteiroSchema.safeParse(nos(LIMITES.nos * 2 + 1)).success, false);
});

test("roteiro acima de 128 KB não salva; os bytes contam em UTF-8", () => {
  assert.equal(bytesDoRoteiro({ a: "é" }), 10); // {"a":"é"}: 9 caracteres, e o "é" ocupa 2 bytes
  const grande = {
    v: 1,
    start: "n0",
    nodes: Array.from({ length: 120 }, (_, i) => ({ id: `n${i}`, type: "mensagem", text: "ã".repeat(600) })),
    edges: [],
  };
  assert.ok(bytesDoRoteiro(grande) > LIMITES.bytesDoRoteiro * 2);
  assert.equal(roteiroSchema.safeParse(grande).success, false);
});

test("botão de saída: só https, ou vazio enquanto edita", () => {
  const com = (url: string) => roteiroSchema.safeParse(mudado((r) => (r.nodes[6].exit.url = url))).success;
  assert.equal(com("https://www.instagram.com/lojaexemplo"), true);
  assert.equal(com(""), true);
  for (const ruim of ["javascript:alert(1)", "http://loja-exemplo.com.br", "//loja-exemplo.com.br", "loja-exemplo.com.br", "https://"]) {
    assert.equal(com(ruim), false, ruim);
  }
});

test("regra do `se`: grupos e testes vazios são erro de forma", () => {
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[3].when = { all: [] }))).success, false);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[3].when = { all: [{ any: [] }] }))).success, false);
  assert.equal(roteiroSchema.safeParse(mudado((r) => (r.nodes[3].when.all[0].any[0].in = []))).success, false);
});

test("aparência: {} devolve os padrões do mockup genérico", () => {
  assert.deepEqual(aparenciaSchema.parse({}), {
    nome: "",
    linha: "Atendimento",
    foto: null,
    cores: { topo: "#173F68", botoes: "#E98B2B", respostas: "#D6E6F6" },
    letra: "sistema",
    balao: { ligado: true, texto: "Fale com a gente", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
  });
  assert.deepEqual(aparenciaSchema.parse({}), APARENCIA_PADRAO);
  assert.deepEqual([...LETRAS_DO_CHAT], ["sistema", "lexend", "manrope", "jost"]);
});

test("aparência: o que veio fica, o resto ganha o padrão", () => {
  const lida = aparenciaSchema.parse({ nome: "Loja Exemplo", cores: { topo: "#000000" }, balao: { lado: "esquerda", abrirSozinhoSeg: 20 } });
  assert.equal(lida.nome, "Loja Exemplo");
  assert.deepEqual(lida.cores, { topo: "#000000", botoes: "#E98B2B", respostas: "#D6E6F6" });
  assert.deepEqual(lida.balao, { ligado: true, texto: "Fale com a gente", lado: "esquerda", abrirSozinhoSeg: 20, telaCheiaNoCelular: true });
});

test("aparência: cor só #RRGGBB, foto só https, letra da lista, chave a mais é erro", () => {
  for (const ruim of ["red", "#fff", "#12345G", "#173F68;}body{display:none", "rgb(0,0,0)"]) {
    assert.equal(aparenciaSchema.safeParse({ cores: { topo: ruim } }).success, false, ruim);
  }
  assert.equal(aparenciaSchema.safeParse({ foto: "https://abc.supabase.co/storage/v1/object/public/chat/foto.png" }).success, true);
  assert.equal(aparenciaSchema.safeParse({ foto: "http://loja-exemplo.com.br/foto.png" }).success, false);
  assert.equal(aparenciaSchema.safeParse({ foto: "data:image/png;base64,AAAA" }).success, false);
  assert.equal(aparenciaSchema.safeParse({ letra: "comic" }).success, false);
  assert.equal(aparenciaSchema.safeParse({ tema: "escuro" }).success, false);
  assert.equal(aparenciaSchema.safeParse({ balao: { abrirSozinhoSeg: 1 } }).success, false);
  assert.equal(aparenciaSchema.safeParse({ balao: { abrirSozinhoSeg: 2.5 } }).success, false);
});

test("ajustes: {} devolve os padrões", () => {
  assert.deepEqual(ajustesSchema.parse({}), {
    destino: { tipo: "mensagem" },
    deepLink: true,
    abrirWhatsappSozinho: true,
    reconhecerRetorno: true,
    horario: "",
    pixel: { navegador: true, servidor: true },
    privacidadeUrl: null,
  });
  assert.deepEqual(ajustesSchema.parse({}), AJUSTES_PADRAO);
  assert.deepEqual(ajustesSchema.parse({ pixel: { servidor: false } }).pixel, { navegador: true, servidor: false });
});

test("ajustes: destino com número em dígitos (ou vazio) e link de campanha em uuid (ou vazio)", () => {
  const destino = (d: unknown) => ajustesSchema.safeParse({ destino: d }).success;
  assert.equal(destino({ tipo: "whatsapp", numero: "+5511900000000" }), true);
  assert.equal(destino({ tipo: "whatsapp", numero: "5511900000000" }), true);
  assert.equal(destino({ tipo: "whatsapp", numero: "" }), true);
  assert.equal(destino({ tipo: "whatsapp", numero: "(11) 90000-0000" }), false);
  assert.equal(destino({ tipo: "whatsapp" }), false);
  assert.equal(destino({ tipo: "grupo", trackedLinkId: "8d0f7d58-3b6f-4c4e-9d3a-1f2e3a4b5c6d" }), true);
  assert.equal(destino({ tipo: "grupo", trackedLinkId: "" }), true);
  assert.equal(destino({ tipo: "grupo", trackedLinkId: "vip" }), false);
  assert.equal(destino({ tipo: "mensagem" }), true);
  assert.equal(destino({ tipo: "mensagem", numero: "+5511900000000" }), false);
  assert.equal(destino({ tipo: "url", url: "https://loja-exemplo.com.br" }), false);
});

test("ajustes: política de privacidade só https; chave a mais é erro", () => {
  assert.equal(ajustesSchema.safeParse({ privacidadeUrl: "https://loja-exemplo.com.br/privacidade" }).success, true);
  assert.equal(ajustesSchema.safeParse({ privacidadeUrl: "javascript:alert(1)" }).success, false);
  assert.equal(ajustesSchema.safeParse({ horario: "x".repeat(161) }).success, false);
  assert.equal(ajustesSchema.safeParse({ pixelId: "000000000000000" }).success, false);
});

test("id público: gw_ e 16 caracteres minúsculos", () => {
  assert.equal(ID_PUBLICO_RE.test("gw_0123456789abcdef"), true);
  for (const ruim of ["gw_0123456789abcde", "gw_0123456789abcdefg", "gw_0123456789ABCDEF", "gk_0123456789abcdef", " gw_0123456789abcdef"]) {
    assert.equal(ID_PUBLICO_RE.test(ruim), false, ruim);
  }
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/schema.test.ts"` → FAIL: `Cannot find module './schema'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/schema.ts`:

```ts
import { z } from "zod";

import type { Ajustes, Aparencia, ChatFlow } from "./tipos";

/**
 * Forma do que o painel grava em `chat_flows` (roteiro, aparência e ajustes).
 *
 * Só no servidor e no painel: este arquivo importa zod e NÃO entra no pacote do navegador
 * (`/chat/c.js` e `/chat/w.js`). O que roda na página do cliente importa de `tipos.ts`,
 * `motor.ts`, `campos.ts`, `resumo.ts` e `dominios.ts`.
 *
 * O roteiro tem dois níveis de regra. Aqui fica a FORMA: chaves, tipos, formato dos ids e
 * um teto folgado (o dobro de `LIMITES`), porque o lojista precisa SALVAR um rascunho
 * incompleto ou acima do limite e ver o que falta. O que barra o "Publicar" é
 * `pendenciasDoRoteiro` (`validar.ts`), que confere o grafo e os `LIMITES`.
 */

/** Limites de publicação. Passou de um deles → pendência `limite` (erro). */
export const LIMITES = {
  nos: 60,
  opcoes: 8,
  fins: 10,
  textoDoNo: 600,
  textoDaOpcao: 80,
  label: 40,
  name: 60,
  tag: 24,
  code: 12,
  rotuloDaSaida: 40,
  url: 500,
  bytesDoRoteiro: 64 * 1024,
} as const;

/** Id público do chat, o que vai na linha de instalação (`data-girumo-chat`). */
export const ID_PUBLICO_RE = /^gw_[a-z0-9]{16}$/;

/** Id de nó e de opção. */
export const ID_DO_ROTEIRO_RE = /^[a-z0-9_]{1,24}$/;

/** Saídas que não são opção: uma opção com um destes ids se confundiria com elas. */
export const SAIDAS_RESERVADAS: readonly string[] = ["next", "sim", "nao"];

/** Letras do chat. `sistema` é a do aparelho; as outras o `c.css` carrega. */
export const LETRAS_DO_CHAT = ["sistema", "lexend", "manrope", "jost"] as const;

/** Tetos dos textos de aparência e ajustes (o painel usa nos campos). */
export const LIMITES_DA_APARENCIA = {
  nome: 60,
  linha: 60,
  textoDoBalao: 40,
  abrirSozinhoMin: 3,
  abrirSozinhoMax: 120,
  horario: 160,
  url: 500,
} as const;

/** O rascunho salva com até o dobro do limite; a pendência `limite` cobra o resto. */
const FOLGA = 2;

// Chaves que todo objeto já tem: `respostas.campos["constructor"]` devolveria uma função.
const IDS_PROIBIDOS = new Set(["__proto__", "constructor"]);

const id = z
  .string()
  .regex(ID_DO_ROTEIRO_RE)
  .refine((v) => !IDS_PROIBIDOS.has(v), "id reservado");

function ehHttps(texto: string): boolean {
  try {
    return new URL(texto).protocol === "https:";
  } catch {
    return false;
  }
}

/** Vazio (ainda não preenchido) ou https. Nunca `javascript:` nem `http:`: vira `href` na conversa. */
const urlHttpsOuVazia = z
  .string()
  .max(LIMITES.url * FOLGA)
  .refine((v) => v === "" || ehHttps(v), "só https");

const textoDoNo = z.string().max(LIMITES.textoDoNo * FOLGA);
const label = z.string().max(LIMITES.label * FOLGA);

const opcao = z.strictObject({ id, text: z.string().max(LIMITES.textoDaOpcao * FOLGA) });

const teste = z.strictObject({ node: id, in: z.array(id).min(1).max(LIMITES.opcoes * FOLGA) });
const condicao = z.strictObject({
  all: z.array(z.strictObject({ any: z.array(teste).min(1).max(8) })).min(1).max(8),
});

const noMensagem = z.strictObject({ id, type: z.literal("mensagem"), text: textoDoNo });
const noPergunta = z.strictObject({
  id,
  type: z.literal("pergunta"),
  text: textoDoNo,
  label,
  options: z.array(opcao).max(LIMITES.opcoes * FOLGA),
});
const noCampo = z.strictObject({
  id,
  type: z.literal("campo"),
  field: z.enum(["nome", "whatsapp", "email", "texto"]),
  text: textoDoNo,
  label,
});
const noSe = z.strictObject({ id, type: z.literal("se"), when: condicao });
const noFim = z.strictObject({
  id,
  type: z.literal("fim"),
  result: z.enum(["qualificado", "desqualificado"]),
  name: z.string().max(LIMITES.name * FOLGA),
  text: textoDoNo,
  tag: z.string().max(LIMITES.tag * FOLGA).optional(),
  code: z.string().max(LIMITES.code * FOLGA).optional(),
  exit: z
    .strictObject({ label: z.string().max(LIMITES.rotuloDaSaida * FOLGA), url: urlHttpsOuVazia })
    .optional(),
});

const no = z.discriminatedUnion("type", [noMensagem, noPergunta, noCampo, noSe, noFim]);
const aresta = z.strictObject({ from: id, out: id, to: id });

/** Bytes em UTF-8 do JSON do roteiro (o que vai para o banco e para o documento do chat). */
export function bytesDoRoteiro(flow: unknown): number {
  return new TextEncoder().encode(JSON.stringify(flow)).length;
}

/**
 * Forma do roteiro. Ids únicos (nó no roteiro, opção na pergunta) e opção fora das saídas
 * reservadas também são forma: o motor e a validação indexam por id.
 */
export const roteiroSchema: z.ZodType<ChatFlow> = z
  .strictObject({
    v: z.literal(1),
    start: id,
    nodes: z.array(no).max(LIMITES.nos * FOLGA),
    edges: z.array(aresta).max(LIMITES.nos * LIMITES.opcoes * FOLGA),
  })
  .superRefine((flow, ctx) => {
    const vistos = new Set<string>();
    flow.nodes.forEach((n, i) => {
      if (vistos.has(n.id)) ctx.addIssue({ code: "custom", message: "id de nó repetido", path: ["nodes", i, "id"] });
      vistos.add(n.id);
      if (n.type !== "pergunta") return;
      const opcoes = new Set<string>();
      n.options.forEach((o, j) => {
        if (opcoes.has(o.id) || SAIDAS_RESERVADAS.indexOf(o.id) >= 0) {
          ctx.addIssue({ code: "custom", message: "id de opção repetido ou reservado", path: ["nodes", i, "options", j, "id"] });
        }
        opcoes.add(o.id);
      });
    });
    if (bytesDoRoteiro(flow) > LIMITES.bytesDoRoteiro * FOLGA) {
      ctx.addIssue({ code: "custom", message: "roteiro grande demais", path: [] });
    }
  });

/** Chat novo: o banco guarda `'{}'` e a leitura devolve isto. Cores do mockup genérico. */
export const APARENCIA_PADRAO: Aparencia = {
  nome: "",
  linha: "Atendimento",
  foto: null,
  cores: { topo: "#173F68", botoes: "#E98B2B", respostas: "#D6E6F6" },
  letra: "sistema",
  balao: { ligado: true, texto: "Fale com a gente", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
};

export const AJUSTES_PADRAO: Ajustes = {
  destino: { tipo: "mensagem" },
  deepLink: true,
  abrirWhatsappSozinho: true,
  reconhecerRetorno: true,
  horario: "",
  pixel: { navegador: true, servidor: true },
  privacidadeUrl: null,
};

// Só #RRGGBB: a cor entra por CSSOM na conversa e nunca como texto de estilo.
const cor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const urlHttps = z.string().max(LIMITES_DA_APARENCIA.url).refine(ehHttps, "só https");

/** Padrão em todo campo: `aparenciaSchema.parse({})` devolve `APARENCIA_PADRAO`. */
export const aparenciaSchema: z.ZodType<Aparencia> = z.strictObject({
  nome: z.string().max(LIMITES_DA_APARENCIA.nome).default(APARENCIA_PADRAO.nome),
  linha: z.string().max(LIMITES_DA_APARENCIA.linha).default(APARENCIA_PADRAO.linha),
  foto: urlHttps.nullable().default(APARENCIA_PADRAO.foto),
  cores: z
    .strictObject({
      topo: cor.default(APARENCIA_PADRAO.cores.topo),
      botoes: cor.default(APARENCIA_PADRAO.cores.botoes),
      respostas: cor.default(APARENCIA_PADRAO.cores.respostas),
    })
    .prefault({}),
  letra: z.enum(LETRAS_DO_CHAT).default(APARENCIA_PADRAO.letra),
  balao: z
    .strictObject({
      ligado: z.boolean().default(APARENCIA_PADRAO.balao.ligado),
      texto: z.string().max(LIMITES_DA_APARENCIA.textoDoBalao).default(APARENCIA_PADRAO.balao.texto),
      lado: z.enum(["direita", "esquerda"]).default(APARENCIA_PADRAO.balao.lado),
      abrirSozinhoSeg: z
        .number()
        .int()
        .min(LIMITES_DA_APARENCIA.abrirSozinhoMin)
        .max(LIMITES_DA_APARENCIA.abrirSozinhoMax)
        .nullable()
        .default(APARENCIA_PADRAO.balao.abrirSozinhoSeg),
      telaCheiaNoCelular: z.boolean().default(APARENCIA_PADRAO.balao.telaCheiaNoCelular),
    })
    .prefault({}),
});

// Número e link vazios são forma válida: o lojista escolhe o destino e preenche depois.
// Quem cobra o preenchimento é a tela de publicar (PR 8).
const destino = z.discriminatedUnion("tipo", [
  z.strictObject({ tipo: z.literal("whatsapp"), numero: z.string().regex(/^(?:\+?[0-9]{10,15})?$/) }),
  z.strictObject({ tipo: z.literal("grupo"), trackedLinkId: z.union([z.literal(""), z.uuid()]) }),
  z.strictObject({ tipo: z.literal("mensagem") }),
]);

/** Padrão em todo campo: `ajustesSchema.parse({})` devolve `AJUSTES_PADRAO`. */
export const ajustesSchema: z.ZodType<Ajustes> = z.strictObject({
  destino: destino.default(AJUSTES_PADRAO.destino),
  deepLink: z.boolean().default(AJUSTES_PADRAO.deepLink),
  abrirWhatsappSozinho: z.boolean().default(AJUSTES_PADRAO.abrirWhatsappSozinho),
  reconhecerRetorno: z.boolean().default(AJUSTES_PADRAO.reconhecerRetorno),
  horario: z.string().max(LIMITES_DA_APARENCIA.horario).default(AJUSTES_PADRAO.horario),
  pixel: z
    .strictObject({
      navegador: z.boolean().default(AJUSTES_PADRAO.pixel.navegador),
      servidor: z.boolean().default(AJUSTES_PADRAO.pixel.servidor),
    })
    .prefault({}),
  privacidadeUrl: urlHttps.nullable().default(AJUSTES_PADRAO.privacidadeUrl),
});
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS (16 testes).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/schema.ts apps/web/src/lib/chat/schema.test.ts`; `git commit -m "feat(chat): strict schemas and limits for flow, appearance and settings"`.

### Task 3: O motor (`motor.ts`)

**Files:** Create `apps/web/src/lib/chat/motor.ts`. Test: `apps/web/src/lib/chat/motor.test.ts`.

**Interfaces:**
- Consumes: `ChatFlow`, `ChatNode`, `Condicao`, `Respostas`, `Andamento` (Task 1).
- Produces: `andar(flow: ChatFlow, r: Respostas): Andamento`; `comNome(texto: string, nome: string | null): string`; `primeiroNome(nome: string): string`.

Regras (as do índice, mais o que o código precisa decidir):

- `quebrado.em`: o id que não existe (início ou destino de aresta), o nó cuja saída não tem aresta, ou o nó em que o teto de passos estourou.
- Campo conta como preenchido com `true` ou texto não vazio. Pergunta conta como respondida com o id de uma opção que existe nela. Qualquer outra coisa (inclusive `escolhas.constructor`, que todo objeto tem) é "sem resposta".
- O `se` só considera resposta de pergunta **visitada neste caminho**. Resposta que sobrou de outro caminho (a visita voltou e mudou uma escolha) não vale: é o "pergunta sem resposta no teste = falso" do índice.
- `comNome` sem nome tira a marca junto com a vírgula; no começo da frase, tira e põe maiúscula no que sobrou.

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/motor.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { andar, comNome, primeiroNome } from "./motor";
import type { ChatFlow, Respostas } from "./tipos";

/**
 * oi → nome → uso ─ loja/casa ─→ quando ─ semana/mes ─→ zap → regra ─ sim → quente
 *              └─ familia → parou_familia      └─ pesquisa → parou_pesquisa   └─ nao → morna
 */
const ROTEIRO: ChatFlow = {
  v: 1,
  start: "oi",
  nodes: [
    { id: "oi", type: "mensagem", text: "Oi!" },
    { id: "nome", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
    {
      id: "uso",
      type: "pergunta",
      text: "Você compra pra quê?",
      label: "Pra quê",
      options: [
        { id: "loja", text: "Tenho loja física" },
        { id: "casa", text: "Revendo em casa" },
        { id: "familia", text: "É pra minha família" },
      ],
    },
    {
      id: "quando",
      type: "pergunta",
      text: "Quando você quer pedir?",
      label: "Quando",
      options: [
        { id: "semana", text: "Essa semana" },
        { id: "mes", text: "Ainda este mês" },
        { id: "pesquisa", text: "Só tô pesquisando" },
      ],
    },
    { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    {
      id: "regra",
      type: "se",
      when: { all: [{ any: [{ node: "quando", in: ["semana"] }] }, { any: [{ node: "uso", in: ["loja"] }] }] },
    },
    { id: "quente", type: "fim", result: "qualificado", name: "Lead quente", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
    { id: "morna", type: "fim", result: "qualificado", name: "Lead morno", text: "Pronto, {nome}!", tag: "morna", code: "AT-M" },
    { id: "parou_familia", type: "fim", result: "desqualificado", name: "Só pra família", text: "Por aqui é só pra quem revende." },
    { id: "parou_pesquisa", type: "fim", result: "desqualificado", name: "Só pesquisando", text: "Sem pressa." },
  ],
  edges: [
    { from: "oi", out: "next", to: "nome" },
    { from: "nome", out: "next", to: "uso" },
    { from: "uso", out: "loja", to: "quando" },
    { from: "uso", out: "casa", to: "quando" },
    { from: "uso", out: "familia", to: "parou_familia" },
    { from: "quando", out: "semana", to: "zap" },
    { from: "quando", out: "mes", to: "zap" },
    { from: "quando", out: "pesquisa", to: "parou_pesquisa" },
    { from: "zap", out: "next", to: "regra" },
    { from: "regra", out: "sim", to: "quente" },
    { from: "regra", out: "nao", to: "morna" },
  ],
};

const r = (escolhas: Record<string, string> = {}, campos: Record<string, string | true> = {}): Respostas => ({ escolhas, campos });

test("sem resposta nenhuma: passa pela mensagem e espera o primeiro campo", () => {
  const a = andar(ROTEIRO, r());
  assert.equal(a.tipo, "aguardando");
  if (a.tipo === "aguardando") assert.equal(a.no.id, "nome");
  assert.deepEqual(a.trilha, ["oi", "nome"]);
});

test("a trilha traz as mensagens e os nós na ordem da conversa", () => {
  const a = andar(ROTEIRO, r({ uso: "loja" }, { nome: "Ana" }));
  assert.equal(a.tipo, "aguardando");
  if (a.tipo === "aguardando") assert.equal(a.no.id, "quando");
  assert.deepEqual(a.trilha, ["oi", "nome", "uso", "quando"]);
});

test("resposta que para: fim desqualificado sem passar pelo campo do WhatsApp", () => {
  const a = andar(ROTEIRO, r({ uso: "familia" }, { nome: "Ana" }));
  assert.equal(a.tipo, "fim");
  if (a.tipo === "fim") {
    assert.equal(a.no.result, "desqualificado");
    assert.equal(a.no.name, "Só pra família");
  }
  assert.deepEqual(a.trilha, ["oi", "nome", "uso", "parou_familia"]);
});

test("o `se` escolhe o fim: sim quando todo grupo tem um teste verdadeiro, senão não", () => {
  const quente = andar(ROTEIRO, r({ uso: "loja", quando: "semana" }, { nome: "Ana", zap: "+5511900000000" }));
  assert.equal(quente.tipo, "fim");
  if (quente.tipo === "fim") assert.equal(quente.no.id, "quente");
  assert.deepEqual(quente.trilha, ["oi", "nome", "uso", "quando", "zap", "regra", "quente"]);

  for (const escolhas of [{ uso: "casa", quando: "semana" }, { uso: "loja", quando: "mes" }]) {
    const morna = andar(ROTEIRO, r(escolhas, { nome: "Ana", zap: "+5511900000000" }));
    assert.equal(morna.tipo === "fim" && morna.no.id, "morna", JSON.stringify(escolhas));
  }
});

test("no servidor o campo vem como `true` (o passo não leva valor) e anda igual", () => {
  const a = andar(ROTEIRO, r({ uso: "loja", quando: "semana" }, { nome: true, zap: true }));
  assert.equal(a.tipo === "fim" && a.no.id, "quente");
});

test("opção que não existe, campo vazio e chave herdada não contam como resposta", () => {
  const opcaoFalsa = andar(ROTEIRO, r({ uso: "atacadao" }, { nome: "Ana" }));
  assert.equal(opcaoFalsa.tipo === "aguardando" && opcaoFalsa.no.id, "uso");

  const campoVazio = andar(ROTEIRO, r({}, { nome: "" }));
  assert.equal(campoVazio.tipo === "aguardando" && campoVazio.no.id, "nome");

  // Nó com id `constructor`: `respostas.campos.constructor` existe em todo objeto e não é resposta.
  const herdado: ChatFlow = {
    v: 1,
    start: "constructor",
    nodes: [
      { id: "constructor", type: "campo", field: "texto", text: "?", label: "" },
      { id: "fim", type: "fim", result: "qualificado", name: "Fim", text: "" },
    ],
    edges: [{ from: "constructor", out: "next", to: "fim" }],
  };
  const a = andar(herdado, r());
  assert.equal(a.tipo === "aguardando" && a.no.id, "constructor");
});

test("o `se` só olha resposta de pergunta que este caminho respondeu", () => {
  // A regra testa `extra`, que não está no caminho: a resposta que sobrou de outro caminho não vale.
  const flow: ChatFlow = {
    v: 1,
    start: "regra",
    nodes: [
      { id: "regra", type: "se", when: { all: [{ any: [{ node: "extra", in: ["sim_quero"] }] }] } },
      { id: "extra", type: "pergunta", text: "?", label: "", options: [{ id: "sim_quero", text: "Sim" }, { id: "nao_quero", text: "Não" }] },
      { id: "a", type: "fim", result: "qualificado", name: "A", text: "" },
      { id: "b", type: "fim", result: "qualificado", name: "B", text: "" },
    ],
    edges: [
      { from: "regra", out: "sim", to: "a" },
      { from: "regra", out: "nao", to: "b" },
    ],
  };
  const a = andar(flow, r({ extra: "sim_quero" }));
  assert.equal(a.tipo === "fim" && a.no.id, "b");
});

test("quebrado: início que não existe, saída sem aresta, aresta para nó que não existe", () => {
  assert.deepEqual(andar({ ...ROTEIRO, start: "sumiu" }, r()), { tipo: "quebrado", em: "sumiu", trilha: [] });

  const semAresta = { ...ROTEIRO, edges: ROTEIRO.edges.filter((e) => !(e.from === "nome" && e.out === "next")) };
  assert.deepEqual(andar(semAresta, r({}, { nome: "Ana" })), { tipo: "quebrado", em: "nome", trilha: ["oi", "nome"] });

  const paraNada = { ...ROTEIRO, edges: ROTEIRO.edges.map((e) => (e.from === "oi" ? { ...e, to: "sumiu" } : e)) };
  assert.deepEqual(andar(paraNada, r()), { tipo: "quebrado", em: "sumiu", trilha: ["oi"] });
});

test("ciclo: para no teto de passos em vez de rodar para sempre", () => {
  const volta: ChatFlow = {
    v: 1,
    start: "a",
    nodes: [
      { id: "a", type: "mensagem", text: "a" },
      { id: "b", type: "mensagem", text: "b" },
    ],
    edges: [
      { from: "a", out: "next", to: "b" },
      { from: "b", out: "next", to: "a" },
    ],
  };
  const a = andar(volta, r());
  assert.equal(a.tipo, "quebrado");
  assert.equal(a.trilha.length, volta.nodes.length + 1);
});

test("o motor não valida o valor do campo: qualquer texto não vazio segue", () => {
  const a = andar(ROTEIRO, r({ uso: "loja", quando: "semana" }, { nome: "x", zap: "não é número" }));
  assert.equal(a.tipo, "fim");
});

test("andar não muda o roteiro nem as respostas", () => {
  const respostas = r({ uso: "loja", quando: "semana" }, { nome: "Ana", zap: "+5511900000000" });
  const antes = JSON.stringify([ROTEIRO, respostas]);
  andar(ROTEIRO, respostas);
  assert.equal(JSON.stringify([ROTEIRO, respostas]), antes);
});

test("primeiroNome: a primeira palavra, com a inicial maiúscula", () => {
  assert.equal(primeiroNome("marina souza"), "Marina");
  assert.equal(primeiroNome("  Ana Paula  "), "Ana");
  assert.equal(primeiroNome("ÉRICA"), "ÉRICA");
  assert.equal(primeiroNome("érica lima"), "Érica");
  assert.equal(primeiroNome(""), "");
  assert.equal(primeiroNome("   "), "");
});

test("comNome: troca {nome} pelo primeiro nome", () => {
  assert.equal(comNome("Pronto, {nome}! Tudo certo.", "marina souza"), "Pronto, Marina! Tudo certo.");
  assert.equal(comNome("{nome}, falta pouco. Certo, {nome}?", "Ana"), "Ana, falta pouco. Certo, Ana?");
  assert.equal(comNome("Sem marca nenhuma.", "Ana"), "Sem marca nenhuma.");
});

test("comNome sem nome: a marca some com a vírgula e a frase continua de pé", () => {
  assert.equal(comNome("Pronto, {nome}! Tudo certo.", null), "Pronto! Tudo certo.");
  assert.equal(comNome("Pronto, {nome}! Tudo certo.", "   "), "Pronto! Tudo certo.");
  assert.equal(comNome("{nome}, falta pouco.", null), "Falta pouco.");
  assert.equal(comNome("Oi {nome}, tudo bem?", null), "Oi, tudo bem?");
  assert.equal(comNome("Obrigada, {nome}.", null), "Obrigada.");
  assert.equal(comNome("Sem marca nenhuma.", null), "Sem marca nenhuma.");
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/motor.test.ts"` → FAIL: `Cannot find module './motor'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/motor.ts`:

```ts
import type { Andamento, ChatFlow, ChatNode, Condicao, Respostas } from "./tipos";

/**
 * O motor do chat: anda no roteiro com as respostas que existem e diz onde a conversa está.
 *
 * PURO e sem dependência: roda igual no navegador (`/chat/c.js`, para não esperar rede a cada
 * toque) e no servidor, que refaz o caminho com as respostas recebidas e decide o resultado.
 * O motor não valida o valor de um campo: quem valida é `validarCampo` (`campos.ts`).
 */

// Id não tem espaço (`^[a-z0-9_]{1,24}$`), então o espaço separa sem colisão.
function chave(de: string, saida: string): string {
  return `${de} ${saida}`;
}

/** E de OUs. Só vale resposta de pergunta que este caminho já respondeu: o que sobrou de outro caminho não conta. */
function vale(quando: Condicao, escolhas: Record<string, string>, respondidas: Set<string>): boolean {
  return quando.all.every((grupo) =>
    grupo.any.some((t) => respondidas.has(t.node) && t.in.indexOf(escolhas[t.node]) >= 0),
  );
}

export function andar(flow: ChatFlow, r: Respostas): Andamento {
  const nos = new Map<string, ChatNode>();
  for (const no of flow.nodes) if (!nos.has(no.id)) nos.set(no.id, no);
  const destinos = new Map<string, string>();
  for (const a of flow.edges) if (!destinos.has(chave(a.from, a.out))) destinos.set(chave(a.from, a.out), a.to);

  const trilha: string[] = [];
  const respondidas = new Set<string>();
  // Sem ciclo, um caminho visita cada nó no máximo uma vez. Passou do teto: o roteiro dá voltas.
  const teto = flow.nodes.length + 1;
  let atual = flow.start;

  for (let passos = 0; passos < teto; passos++) {
    const no = nos.get(atual);
    if (!no) return { tipo: "quebrado", em: atual, trilha };
    trilha.push(no.id);

    let saida: string;
    if (no.type === "fim") return { tipo: "fim", no, trilha };
    if (no.type === "mensagem") {
      saida = "next";
    } else if (no.type === "pergunta") {
      // `typeof` e não só "existe": `escolhas.constructor` existe em todo objeto.
      const escolha = r.escolhas[no.id];
      if (typeof escolha !== "string" || !no.options.some((o) => o.id === escolha)) {
        return { tipo: "aguardando", no, trilha };
      }
      respondidas.add(no.id);
      saida = escolha;
    } else if (no.type === "campo") {
      const valor = r.campos[no.id];
      const preenchido = valor === true || (typeof valor === "string" && valor !== "");
      if (!preenchido) return { tipo: "aguardando", no, trilha };
      saida = "next";
    } else {
      saida = vale(no.when, r.escolhas, respondidas) ? "sim" : "nao";
    }

    const proximo = destinos.get(chave(no.id, saida));
    if (proximo === undefined) return { tipo: "quebrado", em: no.id, trilha };
    atual = proximo;
  }
  return { tipo: "quebrado", em: atual, trilha };
}

/** A primeira palavra do nome, com a inicial maiúscula ("marina souza" → "Marina"). */
export function primeiroNome(nome: string): string {
  const primeira = nome.trim().split(/\s+/)[0] ?? "";
  return primeira.charAt(0).toUpperCase() + primeira.slice(1);
}

/**
 * Troca `{nome}` pelo primeiro nome. Sem nome, a marca some junto com a vírgula que a
 * acompanha: "Pronto, {nome}! Tudo certo." → "Pronto! Tudo certo.".
 */
export function comNome(texto: string, nome: string | null): string {
  const primeiro = nome ? primeiroNome(nome) : "";
  if (primeiro) return texto.split("{nome}").join(primeiro);
  let limpo = texto.replace(/^\s*\{nome\}\s*[,!:]?\s*/, "");
  if (limpo !== texto) limpo = limpo.charAt(0).toUpperCase() + limpo.slice(1);
  return limpo
    .replace(/,?\s*\{nome\}/g, "")
    .replace(/ {2,}/g, " ")
    .trim();
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS (14 testes).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/motor.ts apps/web/src/lib/chat/motor.test.ts`; `git commit -m "feat(chat): pure flow engine shared by browser and server"`.

### Task 4: Validação dos campos (`campos.ts`)

**Files:** Create `apps/web/src/lib/chat/campos.ts`. Test: `apps/web/src/lib/chat/campos.test.ts`.

**Interfaces:**
- Consumes: `TipoDeCampo` (Task 1); `normalizeWhatsappBR(raw: string): string | null` de `@/lib/pages/phone` (puro, sem import: pode ir para o navegador).
- Produces: `type MotivoDoCampo = "vazio" | "curto" | "longo" | "formato"`; `type CampoValidado = { ok: true; valor: string } | { ok: false; motivo: MotivoDoCampo }`; `validarCampo(field: TipoDeCampo, bruto: string): CampoValidado`; `TEXTO_DO_ERRO: Record<TipoDeCampo, string>`.

O `valor` devolvido é o que se guarda e o que vai para o resumo: nome com um espaço só entre as palavras, WhatsApp em E.164 com `+`, e-mail em minúsculas, texto sem espaço nas pontas. No WhatsApp, o motivo sai da contagem de dígitos: menos de 10 é `curto`, mais de 13 é `longo`, o resto (DDD que não existe) é `formato`.

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/campos.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { TEXTO_DO_ERRO, validarCampo } from "./campos";

test("nome: 2 a 80 caracteres, sem espaço nas pontas nem dobrado no meio", () => {
  assert.deepEqual(validarCampo("nome", "  Ana   Paula \n"), { ok: true, valor: "Ana Paula" });
  assert.deepEqual(validarCampo("nome", "Jô"), { ok: true, valor: "Jô" });
  assert.deepEqual(validarCampo("nome", "a".repeat(80)), { ok: true, valor: "a".repeat(80) });
  assert.deepEqual(validarCampo("nome", ""), { ok: false, motivo: "vazio" });
  assert.deepEqual(validarCampo("nome", "   "), { ok: false, motivo: "vazio" });
  assert.deepEqual(validarCampo("nome", "A"), { ok: false, motivo: "curto" });
  assert.deepEqual(validarCampo("nome", "a".repeat(81)), { ok: false, motivo: "longo" });
});

test("whatsapp: o valor é o E.164 com +, do jeito que a pessoa digitar", () => {
  for (const digitado of ["(11) 90000-0000", "11900000000", "5511900000000", "+55 11 90000-0000", " 11 9 0000 0000 "]) {
    assert.deepEqual(validarCampo("whatsapp", digitado), { ok: true, valor: "+5511900000000" }, digitado);
  }
  assert.deepEqual(validarCampo("whatsapp", "(11) 3000-0000"), { ok: true, valor: "+551130000000" });
});

test("whatsapp: vazio, curto, longo e DDD que não existe", () => {
  assert.deepEqual(validarCampo("whatsapp", ""), { ok: false, motivo: "vazio" });
  assert.deepEqual(validarCampo("whatsapp", "90000-0000"), { ok: false, motivo: "curto" });
  assert.deepEqual(validarCampo("whatsapp", "meu número"), { ok: false, motivo: "curto" });
  assert.deepEqual(validarCampo("whatsapp", "11 90000-0000 e 11 3000-0000"), { ok: false, motivo: "longo" });
  assert.deepEqual(validarCampo("whatsapp", "(09) 90000-0000"), { ok: false, motivo: "formato" });
  assert.deepEqual(validarCampo("whatsapp", "119000000001"), { ok: false, motivo: "formato" });
});

test("email: minúsculo, até 254, formato x@y.z", () => {
  assert.deepEqual(validarCampo("email", "  Ana@Loja-Exemplo.com.br "), { ok: true, valor: "ana@loja-exemplo.com.br" });
  assert.deepEqual(validarCampo("email", ""), { ok: false, motivo: "vazio" });
  for (const ruim of ["ana", "ana@", "@loja-exemplo.com.br", "ana@loja", "ana @loja-exemplo.com.br", "ana@loja-exemplo.com.br, outra@loja-exemplo.com.br"]) {
    assert.deepEqual(validarCampo("email", ruim), { ok: false, motivo: "formato" }, ruim);
  }
  const longo = `${"a".repeat(245)}@exemplo.com`;
  assert.equal(longo.length, 257);
  assert.deepEqual(validarCampo("email", longo), { ok: false, motivo: "longo" });
});

test("texto: 1 a 500 caracteres, quebra de linha fica", () => {
  assert.deepEqual(validarCampo("texto", "  Quero 3 kits.\nEntrega em Goiânia?  "), { ok: true, valor: "Quero 3 kits.\nEntrega em Goiânia?" });
  assert.deepEqual(validarCampo("texto", "x".repeat(500)), { ok: true, valor: "x".repeat(500) });
  assert.deepEqual(validarCampo("texto", " \n "), { ok: false, motivo: "vazio" });
  assert.deepEqual(validarCampo("texto", "x".repeat(501)), { ok: false, motivo: "longo" });
});

test("todo tipo de campo tem a frase de erro", () => {
  assert.deepEqual(Object.keys(TEXTO_DO_ERRO).sort(), ["email", "nome", "texto", "whatsapp"]);
  for (const frase of Object.values(TEXTO_DO_ERRO)) assert.ok(frase.length > 10 && frase.length <= 120, frase);
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/campos.test.ts"` → FAIL: `Cannot find module './campos'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/campos.ts`:

```ts
import { normalizeWhatsappBR } from "@/lib/pages/phone";

import type { TipoDeCampo } from "./tipos";

/**
 * Validação do que a visita digita num `campo`. PURO: roda no navegador (ao enviar o campo) e
 * no servidor (`/api/chat/concluir`), com a mesma regra. `valor` é o que se guarda e o que
 * vai para o resumo: sempre sem espaço nas pontas.
 */

export type MotivoDoCampo = "vazio" | "curto" | "longo" | "formato";
export type CampoValidado = { ok: true; valor: string } | { ok: false; motivo: MotivoDoCampo };

const NOME_MIN = 2;
const NOME_MAX = 80;
const EMAIL_MAX = 254;
const TEXTO_MAX = 500;
// Simples de propósito (x@y.z): quem confirma um e-mail é a entrega, não a expressão.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const erro = (motivo: MotivoDoCampo): CampoValidado => ({ ok: false, motivo });

export function validarCampo(field: TipoDeCampo, bruto: string): CampoValidado {
  const texto = bruto.trim();
  if (!texto) return erro("vazio");

  if (field === "nome") {
    const nome = texto.replace(/\s+/g, " ");
    if (nome.length < NOME_MIN) return erro("curto");
    if (nome.length > NOME_MAX) return erro("longo");
    return { ok: true, valor: nome };
  }

  if (field === "whatsapp") {
    const numero = normalizeWhatsappBR(texto);
    if (numero) return { ok: true, valor: numero };
    const digitos = texto.replace(/\D/g, "").length;
    return erro(digitos < 10 ? "curto" : digitos > 13 ? "longo" : "formato");
  }

  if (field === "email") {
    const email = texto.toLowerCase();
    if (email.length > EMAIL_MAX) return erro("longo");
    return EMAIL_RE.test(email) ? { ok: true, valor: email } : erro("formato");
  }

  if (texto.length > TEXTO_MAX) return erro("longo");
  return { ok: true, valor: texto };
}

/** O que o chat responde quando o campo não passa. Uma frase por campo, na voz da conversa. */
export const TEXTO_DO_ERRO: Record<TipoDeCampo, string> = {
  nome: "Não peguei o seu nome. Escreve de novo?",
  whatsapp: "Confere o número e manda com o DDD, assim: (11) 90000-0000.",
  email: "Esse e-mail não parece certo. Confere e manda de novo?",
  texto: "Escreve em poucas palavras, até 500 letras.",
};
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS (6 testes).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/campos.ts apps/web/src/lib/chat/campos.test.ts`; `git commit -m "feat(chat): field validation for name, WhatsApp, e-mail and free text"`.

### Task 5: Pendências de publicação (`validar.ts`)

**Files:** Create `apps/web/src/lib/chat/validar.ts`. Test: `apps/web/src/lib/chat/validar.test.ts`.

**Interfaces:**
- Consumes: `ChatFlow`, `ChatNode`, `Pendencia` (Task 1); `LIMITES`, `bytesDoRoteiro` (Task 2).
- Produces: `pendenciasDoRoteiro(flow: ChatFlow): Pendencia[]` (erros primeiro, avisos depois; sem repetição); `podePublicar(p: Pendencia[]): boolean` (`true` quando não há `erro`).

Como cada regra do índice vira código, sem enumerar caminhos:

| Código | Como é conferido |
|---|---|
| `inicio` | `start` fora do mapa de nós. Sem início, as análises de caminho não rodam (todo nó sairia como inalcançável) |
| `aresta` | uma passada nas arestas: origem que não existe (`no: null`), saída que o nó não tem, saída repetida, destino que não existe |
| `saida-solta` | uma passada nos nós: saída sem aresta. Aresta para destino que não existe já é `aresta` e não conta de novo aqui |
| `ciclo` | busca em profundidade sem recursão no grafo inteiro; aresta para um nó ainda aberto é uma volta. `no` = o nó de onde a volta sai |
| `sem-qualificado` | busca em largura a partir de `start`: nenhum `fim` qualificado alcançado |
| `sem-whatsapp` | a mesma busca **sem entrar** em `campo` `whatsapp`: `fim` qualificado que continua alcançável tem caminho que pula o campo |
| `se-orfao` | pergunta ou opção que não existe (ou nó que não é pergunta); e, por pergunta testada, a busca sem entrar nela: se o `se` continua alcançável, algum caminho chega nele sem a pergunta |
| `texto-vazio` | texto só com espaço, pergunta com menos de 2 opções, opção sem texto, `fim` sem nome, e `exit` sem rótulo ou sem URL |
| `limite` | contagens e tamanhos de `LIMITES`, inclusive os 64 KB do JSON |
| `inalcancavel` | nó fora da busca a partir de `start` |
| `contato-antes-de-parar` | busca de trás para a frente a partir dos `fim` desqualificados: `campo` `whatsapp`/`email` alcançável que chega em algum deles |

Toda busca visita cada nó e cada aresta uma vez. A do `se-orfao` repete uma vez por pergunta testada em alguma regra (no modelo de atacado, três). O último teste desta task monta 28 perguntas em fila com 2 opções cada (2²⁸ caminhos) e exige resposta em menos de 1 s.

O `texto` de cada pendência é o que a lista do editor mostra (PR 8). Ele fala "este bloco" porque a tela aponta o bloco pelo `no`.

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/validar.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { LIMITES } from "./schema";
import type { Aresta, ChatFlow, ChatNode, NoFim, TipoDeCampo } from "./tipos";
import { pendenciasDoRoteiro, podePublicar } from "./validar";

// Grafos pequenos, escritos à mão. Os construtores só poupam digitação.
const msg = (id: string, text = "Oi!"): ChatNode => ({ id, type: "mensagem", text });
const perg = (id: string, ...opcoes: string[]): ChatNode => ({
  id,
  type: "pergunta",
  text: "Pergunta?",
  label: "Rótulo",
  options: opcoes.map((o) => ({ id: o, text: `Opção ${o}` })),
});
const campo = (id: string, field: TipoDeCampo): ChatNode => ({ id, type: "campo", field, text: "Digite:", label: "Campo" });
const se = (id: string, ...testes: [string, string[]][]): ChatNode => ({
  id,
  type: "se",
  when: { all: [{ any: testes.map(([node, opcoes]) => ({ node, in: opcoes })) }] },
});
const fim = (id: string, result: NoFim["result"], extra: Partial<NoFim> = {}): ChatNode => ({
  id,
  type: "fim",
  result,
  name: `Final ${id}`,
  text: "Até mais.",
  ...extra,
});
const liga = (from: string, out: string, to: string): Aresta => ({ from, out, to });
const fluxo = (start: string, nodes: ChatNode[], edges: Aresta[]): ChatFlow => ({ v: 1, start, nodes, edges });

/** `codigo:no` de cada pendência, na ordem. */
const codigos = (flow: ChatFlow): string[] => pendenciasDoRoteiro(flow).map((p) => `${p.codigo}:${p.no ?? "-"}`);

/**
 * oi → uso ─ loja ─→ zap → passou (qualificado)
 *          └─ familia → parou (desqualificado)
 */
const NOS_BONS = (): ChatNode[] => [
  msg("oi"),
  perg("uso", "loja", "familia"),
  campo("zap", "whatsapp"),
  fim("passou", "qualificado"),
  fim("parou", "desqualificado"),
];
const ARESTAS_BOAS = (): Aresta[] => [
  liga("oi", "next", "uso"),
  liga("uso", "loja", "zap"),
  liga("uso", "familia", "parou"),
  liga("zap", "next", "passou"),
];
const BOM = (): ChatFlow => fluxo("oi", NOS_BONS(), ARESTAS_BOAS());

test("roteiro certo: nenhuma pendência, pode publicar", () => {
  assert.deepEqual(pendenciasDoRoteiro(BOM()), []);
  assert.equal(podePublicar([]), true);
});

test("inicio: `start` que não é um nó (e as análises de caminho nem rodam)", () => {
  const p = pendenciasDoRoteiro({ ...BOM(), start: "sumiu" });
  assert.deepEqual(p, [{ nivel: "erro", codigo: "inicio", no: null, texto: "O roteiro está sem o primeiro bloco." }]);
  assert.equal(podePublicar(p), false);
});

test("aresta: para nó que não existe, de nó que não existe, de saída que não existe, saída com duas, saída de fim", () => {
  const trocando = (de: string, saida: string, nova: Aresta) =>
    fluxo("oi", NOS_BONS(), ARESTAS_BOAS().map((a) => (a.from === de && a.out === saida ? nova : a)));

  assert.deepEqual(codigos(trocando("zap", "next", liga("zap", "next", "sumiu"))), ["aresta:zap", "sem-qualificado:-", "inalcancavel:passou"]);
  assert.deepEqual(codigos(fluxo("oi", NOS_BONS(), [...ARESTAS_BOAS(), liga("sumiu", "next", "oi")])), ["aresta:-"]);
  assert.deepEqual(codigos(fluxo("oi", NOS_BONS(), [...ARESTAS_BOAS(), liga("uso", "atacado", "zap")])), ["aresta:uso"]);
  assert.deepEqual(codigos(fluxo("oi", NOS_BONS(), [...ARESTAS_BOAS(), liga("uso", "loja", "parou")])), ["aresta:uso"]);
  assert.deepEqual(codigos(fluxo("oi", NOS_BONS(), [...ARESTAS_BOAS(), liga("passou", "next", "oi")])), ["aresta:passou"]);
});

test("saida-solta: opção, `next` e `sim`/`nao` sem aresta", () => {
  const sem = (de: string, saida: string) => fluxo("oi", NOS_BONS(), ARESTAS_BOAS().filter((a) => !(a.from === de && a.out === saida)));

  const opcao = pendenciasDoRoteiro(sem("uso", "familia"));
  assert.deepEqual(opcao[0], { nivel: "erro", codigo: "saida-solta", no: "uso", texto: 'A opção "Opção familia" não leva a lugar nenhum.' });

  assert.equal(codigos(sem("oi", "next"))[0], "saida-solta:oi");
  assert.equal(codigos(sem("zap", "next"))[0], "saida-solta:zap");

  const comRegra = fluxo(
    "uso",
    [perg("uso", "loja", "casa"), campo("zap", "whatsapp"), se("regra", ["uso", ["loja"]]), fim("quente", "qualificado"), fim("morna", "qualificado")],
    [liga("uso", "loja", "zap"), liga("uso", "casa", "zap"), liga("zap", "next", "regra"), liga("regra", "sim", "quente")],
  );
  const p = pendenciasDoRoteiro(comRegra);
  assert.deepEqual(p[0], { nivel: "erro", codigo: "saida-solta", no: "regra", texto: 'A regra não diz para onde ir quando a resposta é "não".' });
  assert.deepEqual(p.map((x) => x.codigo), ["saida-solta", "inalcancavel"]);
});

test("ciclo: volta para um bloco anterior, laço no próprio bloco e ciclo em parte solta", () => {
  // uso.familia volta para o começo em vez de parar.
  const volta = fluxo(
    "oi",
    [msg("oi"), perg("uso", "loja", "familia"), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [liga("oi", "next", "uso"), liga("uso", "loja", "zap"), liga("uso", "familia", "oi"), liga("zap", "next", "passou")],
  );
  assert.deepEqual(codigos(volta), ["ciclo:uso"]);

  const laco = fluxo("m", [msg("m")], [liga("m", "next", "m")]);
  assert.deepEqual(codigos(laco), ["ciclo:m", "sem-qualificado:-"]);

  const solto = fluxo("oi", [...NOS_BONS(), msg("x"), msg("y")], [...ARESTAS_BOAS(), liga("x", "next", "y"), liga("y", "next", "x")]);
  assert.deepEqual(codigos(solto), ["ciclo:y", "inalcancavel:x", "inalcancavel:y"]);
});

test("dois caminhos que se juntam não são ciclo", () => {
  const losango = fluxo(
    "uso",
    [perg("uso", "loja", "casa"), msg("a"), msg("b"), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [liga("uso", "loja", "a"), liga("uso", "casa", "b"), liga("a", "next", "zap"), liga("b", "next", "zap"), liga("zap", "next", "passou")],
  );
  assert.deepEqual(codigos(losango), []);
});

test("sem-qualificado: só final desqualificado no caminho", () => {
  const soPara = fluxo("oi", [msg("oi"), fim("parou", "desqualificado")], [liga("oi", "next", "parou")]);
  assert.deepEqual(codigos(soPara), ["sem-qualificado:-"]);

  // O qualificado existe, mas nenhum caminho chega nele.
  const longe = fluxo("oi", [msg("oi"), fim("parou", "desqualificado"), fim("passou", "qualificado")], [liga("oi", "next", "parou")]);
  assert.deepEqual(codigos(longe), ["sem-qualificado:-", "inalcancavel:passou"]);
});

test("sem-whatsapp: um caminho chega no qualificado sem passar pelo campo do WhatsApp", () => {
  // loja passa pelo campo; casa vai direto.
  const atalho = fluxo(
    "uso",
    [perg("uso", "loja", "casa"), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [liga("uso", "loja", "zap"), liga("uso", "casa", "passou"), liga("zap", "next", "passou")],
  );
  const p = pendenciasDoRoteiro(atalho);
  assert.deepEqual(p, [
    { nivel: "erro", codigo: "sem-whatsapp", no: "passou", texto: "Dá para chegar neste final qualificado sem passar pelo campo do WhatsApp." },
  ]);

  // E-mail não vale como WhatsApp.
  const soEmail = fluxo("mail", [campo("mail", "email"), fim("passou", "qualificado")], [liga("mail", "next", "passou")]);
  assert.deepEqual(codigos(soEmail), ["sem-whatsapp:passou"]);

  // Um campo de WhatsApp em cada caminho resolve.
  const doisCampos = fluxo(
    "uso",
    [perg("uso", "loja", "casa"), campo("zap1", "whatsapp"), campo("zap2", "whatsapp"), fim("passou", "qualificado")],
    [liga("uso", "loja", "zap1"), liga("uso", "casa", "zap2"), liga("zap1", "next", "passou"), liga("zap2", "next", "passou")],
  );
  assert.deepEqual(codigos(doisCampos), []);
});

test("se-orfao: pergunta ou opção que não existe, nó que não é pergunta", () => {
  const com = (regra: ChatNode) =>
    fluxo(
      "uso",
      [perg("uso", "loja", "casa"), campo("zap", "whatsapp"), regra, fim("quente", "qualificado"), fim("morna", "qualificado")],
      [liga("uso", "loja", "zap"), liga("uso", "casa", "zap"), liga("zap", "next", "regra"), liga("regra", "sim", "quente"), liga("regra", "nao", "morna")],
    );
  assert.deepEqual(codigos(com(se("regra", ["uso", ["loja"]]))), []);
  assert.deepEqual(codigos(com(se("regra", ["sumiu", ["loja"]]))), ["se-orfao:regra"]);
  assert.deepEqual(codigos(com(se("regra", ["uso", ["loja", "atacado"]]))), ["se-orfao:regra"]);
  assert.deepEqual(codigos(com(se("regra", ["zap", ["loja"]]))), ["se-orfao:regra"]);
});

test("se-orfao: a pergunta testada não vem antes do `se` em todo caminho", () => {
  // Só quem responde `loja` passa pela pergunta `extra`; `casa` chega na regra sem ela.
  const desvio = fluxo(
    "uso",
    [perg("uso", "loja", "casa"), perg("extra", "a", "b"), campo("zap", "whatsapp"), se("regra", ["extra", ["a"]]), fim("quente", "qualificado"), fim("morna", "qualificado")],
    [
      liga("uso", "loja", "extra"),
      liga("uso", "casa", "zap"),
      liga("extra", "a", "zap"),
      liga("extra", "b", "zap"),
      liga("zap", "next", "regra"),
      liga("regra", "sim", "quente"),
      liga("regra", "nao", "morna"),
    ],
  );
  const p = pendenciasDoRoteiro(desvio);
  assert.deepEqual(p, [
    { nivel: "erro", codigo: "se-orfao", no: "regra", texto: "A regra olha a resposta de uma pergunta que nem todo caminho faz antes dela." },
  ]);

  // A pergunta vem DEPOIS da regra.
  const depois = fluxo(
    "regra",
    [se("regra", ["uso", ["loja"]]), perg("uso", "loja", "casa"), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [liga("regra", "sim", "uso"), liga("regra", "nao", "uso"), liga("uso", "loja", "zap"), liga("uso", "casa", "zap"), liga("zap", "next", "passou")],
  );
  assert.deepEqual(codigos(depois), ["se-orfao:regra"]);
});

test("texto-vazio: nó sem texto, pergunta com 1 opção, opção sem texto, final sem nome, botão sem endereço", () => {
  const trocando = (id: string, novo: ChatNode) => fluxo("oi", NOS_BONS().map((n) => (n.id === id ? novo : n)), ARESTAS_BOAS());

  assert.deepEqual(codigos(trocando("oi", msg("oi", "  \n "))), ["texto-vazio:oi"]);
  assert.deepEqual(codigos(trocando("parou", fim("parou", "desqualificado", { name: " " }))), ["texto-vazio:parou"]);
  assert.deepEqual(codigos(trocando("parou", fim("parou", "desqualificado", { text: "" }))), ["texto-vazio:parou"]);
  assert.deepEqual(codigos(trocando("parou", fim("parou", "desqualificado", { exit: { label: "Entrar no grupo VIP", url: "" } }))), ["texto-vazio:parou"]);
  assert.deepEqual(codigos(trocando("parou", fim("parou", "desqualificado", { exit: { label: "", url: "https://loja-exemplo.com.br/vip" } }))), ["texto-vazio:parou"]);
  assert.deepEqual(
    codigos(trocando("parou", fim("parou", "desqualificado", { exit: { label: "Entrar no grupo VIP", url: "https://loja-exemplo.com.br/vip" } }))),
    [],
  );

  const semTexto = perg("uso", "loja", "familia");
  if (semTexto.type === "pergunta") semTexto.options[1].text = "";
  assert.deepEqual(codigos(trocando("uso", semTexto)), ["texto-vazio:uso"]);

  const umaOpcao = fluxo(
    "uso",
    [perg("uso", "loja"), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [liga("uso", "loja", "zap"), liga("zap", "next", "passou")],
  );
  const p = pendenciasDoRoteiro(umaOpcao);
  assert.deepEqual(p, [{ nivel: "erro", codigo: "texto-vazio", no: "uso", texto: "A pergunta precisa de pelo menos 2 opções." }]);
});

test("limite: tamanho de cada texto", () => {
  const trocando = (id: string, novo: ChatNode) => fluxo("oi", NOS_BONS().map((n) => (n.id === id ? novo : n)), ARESTAS_BOAS());
  const x = (n: number) => "x".repeat(n);

  assert.deepEqual(codigos(trocando("oi", msg("oi", x(LIMITES.textoDoNo)))), []);
  assert.deepEqual(codigos(trocando("oi", msg("oi", x(LIMITES.textoDoNo + 1)))), ["limite:oi"]);
  assert.deepEqual(codigos(trocando("zap", { ...campo("zap", "whatsapp"), label: x(LIMITES.label + 1) } as ChatNode)), ["limite:zap"]);
  assert.deepEqual(codigos(trocando("passou", fim("passou", "qualificado", { name: x(LIMITES.name + 1) }))), ["limite:passou"]);
  assert.deepEqual(codigos(trocando("passou", fim("passou", "qualificado", { tag: x(LIMITES.tag + 1) }))), ["limite:passou"]);
  assert.deepEqual(codigos(trocando("passou", fim("passou", "qualificado", { code: x(LIMITES.code + 1) }))), ["limite:passou"]);
  assert.deepEqual(codigos(trocando("passou", fim("passou", "qualificado", { tag: x(LIMITES.tag), code: x(LIMITES.code) }))), []);
  assert.deepEqual(
    codigos(trocando("parou", fim("parou", "desqualificado", { exit: { label: x(LIMITES.rotuloDaSaida + 1), url: "https://loja-exemplo.com.br" } }))),
    ["limite:parou"],
  );
  assert.deepEqual(
    codigos(trocando("parou", fim("parou", "desqualificado", { exit: { label: "Ver", url: `https://loja-exemplo.com.br/${x(LIMITES.url)}` } }))),
    ["limite:parou"],
  );

  const opcaoLonga = perg("uso", "loja", "familia");
  if (opcaoLonga.type === "pergunta") opcaoLonga.options[0].text = x(LIMITES.textoDaOpcao + 1);
  assert.deepEqual(codigos(trocando("uso", opcaoLonga)), ["limite:uso"]);
});

test("limite: 9 opções, 61 blocos, 11 finais e roteiro acima de 64 KB", () => {
  const ids = Array.from({ length: LIMITES.opcoes + 1 }, (_, i) => `o${i}`);
  const muitasOpcoes = fluxo(
    "uso",
    [perg("uso", ...ids), campo("zap", "whatsapp"), fim("passou", "qualificado")],
    [...ids.map((o) => liga("uso", o, "zap")), liga("zap", "next", "passou")],
  );
  const p = pendenciasDoRoteiro(muitasOpcoes);
  assert.deepEqual(p, [{ nivel: "erro", codigo: "limite", no: "uso", texto: "A pergunta tem 9 opções. O limite é 8." }]);

  // m0 → m1 → … → zap → passou, com `mensagens` mensagens na fila.
  const fila = (mensagens: number, texto = "Oi!") => {
    const nodes: ChatNode[] = Array.from({ length: mensagens }, (_, i) => msg(`m${i}`, texto));
    const edges: Aresta[] = nodes.map((n, i) => liga(n.id, "next", i + 1 < mensagens ? `m${i + 1}` : "zap"));
    return fluxo("m0", [...nodes, campo("zap", "whatsapp"), fim("passou", "qualificado")], [...edges, liga("zap", "next", "passou")]);
  };
  assert.deepEqual(codigos(fila(LIMITES.nos - 2)), []);
  assert.deepEqual(pendenciasDoRoteiro(fila(LIMITES.nos - 1)), [
    { nivel: "erro", codigo: "limite", no: null, texto: "O roteiro tem 61 blocos. O limite é 60." },
  ]);

  // Cada texto está dentro do limite (600), mas 58 deles com letra acentuada passam de 64 KB.
  assert.deepEqual(codigos(fila(LIMITES.nos - 2, "ã".repeat(LIMITES.textoDoNo))), ["limite:-"]);

  // Uma pergunta de 8 opções, cada uma num final; mais 3 finais desqualificados numa segunda pergunta.
  const oito = Array.from({ length: 8 }, (_, i) => `a${i}`);
  const muitosFins = fluxo(
    "zap",
    [
      campo("zap", "whatsapp"),
      perg("p1", ...oito),
      perg("p2", "b0", "b1", "b2"),
      ...oito.slice(0, 7).map((o) => fim(`f_${o}`, "qualificado")),
      ...["b0", "b1", "b2"].map((o) => fim(`f_${o}`, "desqualificado")),
      fim("f_extra", "qualificado"),
    ],
    [
      liga("zap", "next", "p1"),
      ...oito.slice(0, 7).map((o) => liga("p1", o, `f_${o}`)),
      liga("p1", "a7", "p2"),
      liga("p2", "b0", "f_b0"),
      liga("p2", "b1", "f_b1"),
      liga("p2", "b2", "f_b2"),
    ],
  );
  const dosFins = pendenciasDoRoteiro(muitosFins);
  assert.deepEqual(dosFins[0], { nivel: "erro", codigo: "limite", no: null, texto: "O roteiro tem 11 finais. O limite é 10." });
});

test("inalcancavel é aviso: aparece, mas não barra a publicação", () => {
  const p = pendenciasDoRoteiro(fluxo("oi", [...NOS_BONS(), msg("solto")], [...ARESTAS_BOAS(), liga("solto", "next", "parou")]));
  assert.deepEqual(p, [{ nivel: "aviso", codigo: "inalcancavel", no: "solto", texto: "Nenhum caminho chega neste bloco." }]);
  assert.equal(podePublicar(p), true);
});

test("contato-antes-de-parar: WhatsApp ou e-mail pedido antes de uma resposta que ainda pode parar", () => {
  // zap → uso ─ loja → passou / familia → parou
  const cedo = (field: TipoDeCampo) =>
    fluxo(
      "contato",
      [campo("contato", field), perg("uso", "loja", "familia"), campo("zap", "whatsapp"), fim("passou", "qualificado"), fim("parou", "desqualificado")],
      [liga("contato", "next", "uso"), liga("uso", "loja", "zap"), liga("uso", "familia", "parou"), liga("zap", "next", "passou")],
    );
  assert.deepEqual(pendenciasDoRoteiro(cedo("whatsapp")), [
    { nivel: "aviso", codigo: "contato-antes-de-parar", no: "contato", texto: "O chat pede o contato antes de uma resposta que ainda pode encerrar a conversa." },
  ]);
  assert.deepEqual(codigos(cedo("email")), ["contato-antes-de-parar:contato"]);
  // Nome e texto livre não são contato.
  assert.deepEqual(codigos(cedo("nome")), []);
  assert.deepEqual(codigos(cedo("texto")), []);
  assert.equal(podePublicar(pendenciasDoRoteiro(cedo("whatsapp"))), true);
});

test("erro vem antes de aviso, e a mesma pendência não se repete", () => {
  // `solto` é inalcançável (aviso, achado cedo) e `oi` está sem texto (erro).
  const flow = fluxo("oi", [msg("solto"), ...NOS_BONS().map((n) => (n.id === "oi" ? msg("oi", "") : n))], [liga("solto", "next", "uso"), ...ARESTAS_BOAS()]);
  assert.deepEqual(codigos(flow), ["texto-vazio:oi", "inalcancavel:solto"]);

  // Duas arestas ruins iguais: uma pendência só.
  const repetida = fluxo("oi", NOS_BONS(), [...ARESTAS_BOAS(), liga("sumiu", "next", "oi"), liga("sumiu", "next", "uso")]);
  assert.deepEqual(codigos(repetida), ["aresta:-"]);
});

test("custo: 28 perguntas em fila com 2 opções cada (268 milhões de caminhos) valida na hora", () => {
  const perguntas = 28;
  const nodes: ChatNode[] = [];
  const edges: Aresta[] = [];
  for (let i = 0; i < perguntas; i++) {
    nodes.push(perg(`p${i}`, "a", "b"));
    const proximo = i + 1 < perguntas ? `p${i + 1}` : "zap";
    edges.push(liga(`p${i}`, "a", proximo), liga(`p${i}`, "b", proximo));
  }
  nodes.push(campo("zap", "whatsapp"), se("regra", ["p0", ["a"]], ["p27", ["b"]]), fim("quente", "qualificado"), fim("morna", "qualificado"));
  edges.push(liga("zap", "next", "regra"), liga("regra", "sim", "quente"), liga("regra", "nao", "morna"));

  const antes = Date.now();
  assert.deepEqual(pendenciasDoRoteiro(fluxo("p0", nodes, edges)), []);
  assert.ok(Date.now() - antes < 1000, "a validação não pode enumerar caminhos");
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/validar.test.ts"` → FAIL: `Cannot find module './validar'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/validar.ts`:

```ts
import { LIMITES, bytesDoRoteiro } from "./schema";
import type { ChatFlow, ChatNode, Pendencia } from "./tipos";

/**
 * O que falta para publicar um roteiro. Recebe um `ChatFlow` que já passou no `roteiroSchema`
 * (forma) e confere o grafo e os `LIMITES`. Nível `erro` barra o "Publicar"; `aviso` não.
 *
 * Servidor e painel (importa `schema.ts`, que tem zod): não entra no pacote do navegador.
 *
 * Custo: cada análise é uma busca no grafo (largura ou profundidade), linear em nós e
 * arestas. Nenhuma enumera caminhos, que num roteiro com desvios cresceriam em potência. A
 * única que repete a busca é a do `se`, uma vez por pergunta que alguma regra testa.
 */

/** Saídas de um nó: mensagem e campo → `next`; pergunta → o id de cada opção; se → `sim` e `nao`; fim → nenhuma. */
function saidasDe(no: ChatNode): string[] {
  if (no.type === "pergunta") return no.options.map((o) => o.id);
  if (no.type === "se") return ["sim", "nao"];
  if (no.type === "fim") return [];
  return ["next"];
}

// Id não tem espaço, então o espaço separa sem colisão.
const chave = (de: string, saida: string): string => `${de} ${saida}`;

const ehCampoDoWhatsapp = (no: ChatNode): boolean => no.type === "campo" && no.field === "whatsapp";

/** Os nós que dá para alcançar a partir de `inicio` sem entrar em nó barrado. Busca em largura. */
function alcancar(
  inicio: readonly string[],
  vizinhos: Map<string, string[]>,
  nos: Map<string, ChatNode>,
  barrado?: (no: ChatNode) => boolean,
): Set<string> {
  const vistos = new Set<string>();
  const fila: string[] = [];
  const entrar = (id: string) => {
    const no = nos.get(id);
    if (!no || vistos.has(id) || (barrado && barrado(no))) return;
    vistos.add(id);
    fila.push(id);
  };
  inicio.forEach(entrar);
  for (let i = 0; i < fila.length; i++) (vizinhos.get(fila[i]) ?? []).forEach(entrar);
  return vistos;
}

/**
 * Arestas que fecham um ciclo: busca em profundidade sem recursão, com o nó "aberto"
 * enquanto os filhos dele estão sendo visitados. Aresta para um nó aberto é uma volta.
 */
function voltas(ordem: readonly string[], filhos: Map<string, string[]>): string[] {
  const ABERTO = 1;
  const FECHADO = 2;
  const estado = new Map<string, number>();
  const deOndeVolta: string[] = [];
  for (const raiz of ordem) {
    if (estado.has(raiz)) continue;
    estado.set(raiz, ABERTO);
    const pilha: { id: string; proximo: number }[] = [{ id: raiz, proximo: 0 }];
    while (pilha.length > 0) {
      const topo = pilha[pilha.length - 1];
      const lista = filhos.get(topo.id) ?? [];
      if (topo.proximo >= lista.length) {
        estado.set(topo.id, FECHADO);
        pilha.pop();
        continue;
      }
      const filho = lista[topo.proximo++];
      const visto = estado.get(filho);
      if (visto === ABERTO) deOndeVolta.push(topo.id);
      else if (visto === undefined) {
        estado.set(filho, ABERTO);
        pilha.push({ id: filho, proximo: 0 });
      }
    }
  }
  return deOndeVolta;
}

export function pendenciasDoRoteiro(flow: ChatFlow): Pendencia[] {
  const achadas: Pendencia[] = [];
  const jaDitas = new Set<string>();
  const anotar = (nivel: Pendencia["nivel"], codigo: string, no: string | null, texto: string) => {
    const dita = `${codigo} ${no ?? ""} ${texto}`;
    if (jaDitas.has(dita)) return;
    jaDitas.add(dita);
    achadas.push({ nivel, codigo, no, texto });
  };

  const nos = new Map<string, ChatNode>();
  for (const no of flow.nodes) if (!nos.has(no.id)) nos.set(no.id, no);

  const temInicio = nos.has(flow.start);
  if (!temInicio) anotar("erro", "inicio", null, "O roteiro está sem o primeiro bloco.");

  // Arestas: as boas viram o grafo (`filhos` e `pais`); as outras viram pendência.
  const filhos = new Map<string, string[]>();
  const pais = new Map<string, string[]>();
  const ligadas = new Set<string>();
  const ligar = (mapa: Map<string, string[]>, de: string, para: string) => {
    const lista = mapa.get(de);
    if (lista) lista.push(para);
    else mapa.set(de, [para]);
  };
  for (const a of flow.edges) {
    const de = nos.get(a.from);
    if (!de) {
      anotar("erro", "aresta", null, "Uma ligação sai de um bloco que não existe mais.");
      continue;
    }
    if (saidasDe(de).indexOf(a.out) < 0) {
      anotar("erro", "aresta", de.id, "Uma ligação sai de uma opção que este bloco não tem mais.");
      continue;
    }
    if (ligadas.has(chave(de.id, a.out))) {
      anotar("erro", "aresta", de.id, "Uma saída deste bloco está ligada a dois lugares.");
      continue;
    }
    ligadas.add(chave(de.id, a.out));
    if (!nos.has(a.to)) {
      anotar("erro", "aresta", de.id, "Uma saída deste bloco aponta para um bloco que não existe mais.");
      continue;
    }
    ligar(filhos, de.id, a.to);
    ligar(pais, a.to, de.id);
  }

  // Tamanho do roteiro inteiro.
  if (flow.nodes.length > LIMITES.nos) {
    anotar("erro", "limite", null, `O roteiro tem ${flow.nodes.length} blocos. O limite é ${LIMITES.nos}.`);
  }
  const fins = flow.nodes.filter((n) => n.type === "fim").length;
  if (fins > LIMITES.fins) anotar("erro", "limite", null, `O roteiro tem ${fins} finais. O limite é ${LIMITES.fins}.`);
  if (bytesDoRoteiro(flow) > LIMITES.bytesDoRoteiro) {
    anotar("erro", "limite", null, "O roteiro ficou grande demais. Encurte os textos ou tire blocos.");
  }

  // Bloco a bloco: saída solta, texto vazio e tamanho.
  for (const no of flow.nodes) {
    for (const saida of saidasDe(no)) {
      if (ligadas.has(chave(no.id, saida))) continue;
      if (no.type === "pergunta") {
        const opcao = no.options.find((o) => o.id === saida);
        const nome = opcao && opcao.text.trim() ? `A opção "${opcao.text.trim()}"` : "Uma opção sem texto";
        anotar("erro", "saida-solta", no.id, `${nome} não leva a lugar nenhum.`);
      } else if (no.type === "se") {
        anotar("erro", "saida-solta", no.id, `A regra não diz para onde ir quando a resposta é "${saida === "sim" ? "sim" : "não"}".`);
      } else {
        anotar("erro", "saida-solta", no.id, "Depois deste bloco a conversa não leva a lugar nenhum.");
      }
    }

    if (no.type === "se") continue;
    if (!no.text.trim()) anotar("erro", "texto-vazio", no.id, "Este bloco está sem texto.");
    if (no.text.length > LIMITES.textoDoNo) {
      anotar("erro", "limite", no.id, `O texto deste bloco passa de ${LIMITES.textoDoNo} caracteres.`);
    }
    if ((no.type === "pergunta" || no.type === "campo") && no.label.length > LIMITES.label) {
      anotar("erro", "limite", no.id, `O nome no resumo passa de ${LIMITES.label} caracteres.`);
    }
    if (no.type === "pergunta") {
      if (no.options.length < 2) anotar("erro", "texto-vazio", no.id, "A pergunta precisa de pelo menos 2 opções.");
      if (no.options.some((o) => !o.text.trim())) anotar("erro", "texto-vazio", no.id, "Uma opção desta pergunta está sem texto.");
      if (no.options.length > LIMITES.opcoes) {
        anotar("erro", "limite", no.id, `A pergunta tem ${no.options.length} opções. O limite é ${LIMITES.opcoes}.`);
      }
      if (no.options.some((o) => o.text.length > LIMITES.textoDaOpcao)) {
        anotar("erro", "limite", no.id, `Uma opção desta pergunta passa de ${LIMITES.textoDaOpcao} caracteres.`);
      }
    }
    if (no.type === "fim") {
      if (!no.name.trim()) anotar("erro", "texto-vazio", no.id, "Este final está sem nome.");
      if (no.name.length > LIMITES.name) anotar("erro", "limite", no.id, `O nome deste final passa de ${LIMITES.name} caracteres.`);
      if ((no.tag ?? "").length > LIMITES.tag) anotar("erro", "limite", no.id, `A etiqueta deste final passa de ${LIMITES.tag} caracteres.`);
      if ((no.code ?? "").length > LIMITES.code) anotar("erro", "limite", no.id, `O código deste final passa de ${LIMITES.code} caracteres.`);
      if (no.exit) {
        if (!no.exit.label.trim() || !no.exit.url.trim()) {
          anotar("erro", "texto-vazio", no.id, "O botão deste final está sem texto ou sem endereço.");
        }
        if (no.exit.label.length > LIMITES.rotuloDaSaida) {
          anotar("erro", "limite", no.id, `O texto do botão deste final passa de ${LIMITES.rotuloDaSaida} caracteres.`);
        }
        if (no.exit.url.length > LIMITES.url) {
          anotar("erro", "limite", no.id, `O endereço do botão deste final passa de ${LIMITES.url} caracteres.`);
        }
      }
    }
  }

  // Ciclo: no grafo inteiro, alcançável ou não.
  for (const id of voltas(flow.nodes.map((n) => n.id), filhos)) {
    anotar("erro", "ciclo", id, "Este bloco leva de volta a um bloco anterior. A conversa ficaria dando voltas.");
  }

  // Regras do `se` que não dependem de caminho: a pergunta e as opções existem?
  for (const no of flow.nodes) {
    if (no.type !== "se") continue;
    for (const grupo of no.when.all) {
      for (const t of grupo.any) {
        const pergunta = nos.get(t.node);
        if (!pergunta || pergunta.type !== "pergunta") {
          anotar("erro", "se-orfao", no.id, "A regra olha a resposta de uma pergunta que não existe mais.");
        } else if (t.in.some((opcao) => !pergunta.options.some((o) => o.id === opcao))) {
          anotar("erro", "se-orfao", no.id, "A regra olha uma opção que a pergunta não tem mais.");
        }
      }
    }
  }

  // Daqui para baixo tudo depende de onde a conversa começa.
  if (temInicio) {
    const alcancaveis = alcancar([flow.start], filhos, nos);

    for (const no of flow.nodes) {
      if (!alcancaveis.has(no.id)) anotar("aviso", "inalcancavel", no.id, "Nenhum caminho chega neste bloco.");
    }

    const qualificados = flow.nodes.filter((n) => n.type === "fim" && n.result === "qualificado" && alcancaveis.has(n.id));
    if (qualificados.length === 0) {
      anotar("erro", "sem-qualificado", null, "Nenhum caminho termina num final qualificado.");
    }

    // Tirando os campos de WhatsApp do grafo, nenhum final qualificado pode continuar alcançável.
    const semWhatsapp = alcancar([flow.start], filhos, nos, ehCampoDoWhatsapp);
    for (const fim of qualificados) {
      if (semWhatsapp.has(fim.id)) {
        anotar("erro", "sem-whatsapp", fim.id, "Dá para chegar neste final qualificado sem passar pelo campo do WhatsApp.");
      }
    }

    // A pergunta vem antes do `se` em todo caminho quando, sem ela no grafo, o `se` fica inalcançável.
    const semAPergunta = new Map<string, Set<string>>();
    for (const no of flow.nodes) {
      if (no.type !== "se" || !alcancaveis.has(no.id)) continue;
      for (const grupo of no.when.all) {
        for (const t of grupo.any) {
          const pergunta = nos.get(t.node);
          if (!pergunta || pergunta.type !== "pergunta") continue;
          let sem = semAPergunta.get(pergunta.id);
          if (!sem) {
            sem = alcancar([flow.start], filhos, nos, (n) => n.id === pergunta.id);
            semAPergunta.set(pergunta.id, sem);
          }
          if (sem.has(no.id)) {
            anotar("erro", "se-orfao", no.id, "A regra olha a resposta de uma pergunta que nem todo caminho faz antes dela.");
          }
        }
      }
    }

    // Quem ainda pode parar: tudo que alcança um final desqualificado (busca de trás para a frente).
    const desqualificados = flow.nodes.filter((n) => n.type === "fim" && n.result === "desqualificado").map((n) => n.id);
    const podeParar = alcancar(desqualificados, pais, nos);
    for (const no of flow.nodes) {
      if (no.type !== "campo" || (no.field !== "whatsapp" && no.field !== "email")) continue;
      if (alcancaveis.has(no.id) && podeParar.has(no.id)) {
        anotar("aviso", "contato-antes-de-parar", no.id, "O chat pede o contato antes de uma resposta que ainda pode encerrar a conversa.");
      }
    }
  }

  // Erro primeiro, aviso depois; dentro de cada nível, a ordem em que apareceram.
  return [...achadas.filter((p) => p.nivel === "erro"), ...achadas.filter((p) => p.nivel === "aviso")];
}

export function podePublicar(p: Pendencia[]): boolean {
  return !p.some((x) => x.nivel === "erro");
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS (17 testes).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/validar.ts apps/web/src/lib/chat/validar.test.ts`; `git commit -m "feat(chat): publish checks over the flow graph in linear time"`.

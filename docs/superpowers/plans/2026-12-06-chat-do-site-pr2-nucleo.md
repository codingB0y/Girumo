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
- Campo que dá para pular: `opcional: true` no nó `campo`, nunca em `field: "whatsapp"` (a forma recusa). `Respostas.campos[id] === ""` quer dizer "pulou" e só passa no `andar` em campo `opcional`.
- Resumo (`resumo.ts`): `TETO_DO_RESUMO = 1000` caracteres; rótulos fixos `Nome`, `Interesse`, `Código`; saudação `Oi! Meu nome é {nome}. Vim pela página da loja.` e, sem nome, `Oi! Vim pela página da loja.`.
- Modelos (`modelos.ts`), nesta ordem: `pre-atendimento-atacado`, `simples`, `em-branco`. Nenhum `fim` de modelo tem `exit`. Os dois primeiros pedem o e-mail logo depois do WhatsApp, no nó `email` (`field: "email"`, `opcional: true`, `label` "E-mail").
- Códigos de pendência: `inicio`, `aresta`, `saida-solta`, `ciclo`, `sem-qualificado`, `sem-whatsapp`, `se-orfao`, `texto-vazio`, `limite` (erro); `inalcancavel`, `contato-antes-de-parar` (aviso).

## Review Focus deste PR

Os itens do Review Focus do índice que caem aqui, com a task que cobre:

1. **Resultado forjado (item 2).** O motor trata opção que não existe, campo vazio e chave herdada de `Object.prototype` como "sem resposta", e o `se` só olha resposta de pergunta do próprio caminho (Task 3). O `""` de "pulei" só passa em campo `opcional`, e o campo do WhatsApp nunca é `opcional` (Tasks 2 e 3): não dá para chegar num fim qualificado pulando o número. Nenhum roteiro publica com caminho até um fim qualificado que pule o campo `whatsapp` (Task 5, `sem-whatsapp`).
2. **Dado pessoal de quem não passou (item 3).** O modelo de atacado pede o WhatsApp e o e-mail depois da última pergunta que para a conversa, e as três respostas que param terminam sem passar por nenhum dos dois (Task 7). Roteiro que pede contato antes de uma resposta que ainda pode parar ganha o aviso `contato-antes-de-parar` (Task 5).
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
| `apps/web/src/lib/chat/tipos.ts` (+ `tipos.test.ts`) | os tipos do contrato; o teste trava as chaves que viram JSON |
| `apps/web/src/lib/chat/schema.ts` (+ `schema.test.ts`) | `LIMITES`, forma do roteiro, aparência e ajustes com padrão em todo campo |
| `apps/web/src/lib/chat/motor.ts` (+ `motor.test.ts`) | `andar`, `comNome`, `primeiroNome` |
| `apps/web/src/lib/chat/campos.ts` (+ `campos.test.ts`) | `validarCampo`, `TEXTO_DO_ERRO` |
| `apps/web/src/lib/chat/validar.ts` (+ `validar.test.ts`) | `pendenciasDoRoteiro`, `podePublicar` |
| `apps/web/src/lib/chat/resumo.ts` (+ `resumo.test.ts`) | `montarResumo` |
| `apps/web/src/lib/chat/modelos.ts` (+ `modelos.test.ts`) | `MODELOS` e as regras do roteiro de atacado |
| `apps/web/src/lib/chat/dominios.ts` (+ `dominios.test.ts`) | `normalizarDominio`, `ancestraisDoChat`, `origemAutorizada` |
| `apps/web/src/lib/chat/navegador.test.ts` | trava: os cinco arquivos do navegador não importam zod nem código de servidor |
| `apps/web/src/lib/links/deep-link.ts` (+ `deep-link.test.ts`, os dois modificados) | `whatsappSendLinks` |

19 arquivos, 17 novos. Passa de 10 porque cada módulo leva o próprio teste; é uma coisa só (o núcleo), sem rota, tela ou banco.

---

### Task 1: Tipos do contrato (`tipos.ts`)

**Files:** Create `apps/web/src/lib/chat/tipos.ts`. Test: `apps/web/src/lib/chat/tipos.test.ts`.

**Interfaces:**
- Consumes: nada.
- Produces: todos os tipos de "Tipos" do índice, com os mesmos nomes e chaves: `Opcao`, `NoMensagem`, `NoPergunta`, `TipoDeCampo`, `NoCampo`, `Teste`, `Condicao`, `NoSe`, `SaidaDoFim`, `NoFim`, `ChatNode`, `Aresta`, `ChatFlow`, `Respostas`, `Andamento`, `Aparencia`, `Destino`, `Ajustes`, `Pendencia`, `LinhaDoResumo`, `Resumo`, `OrigemDaVisita`, `DadosDoChat`.

`NoCampo.opcional` e o valor `""` em `Respostas.campos` (campo pulado) são do índice, "E-mail e segunda chave".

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
  // Campo que dá para pular: `opcional` no nó e `""` em `campos` ("pulou").
  const email: ChatNode = { id: "email", type: "campo", field: "email", text: "E o seu e-mail?", label: "E-mail", opcional: true };
  const pulou: Respostas = { escolhas: {}, campos: { zap: true, email: "" } };
  assert.deepEqual(Object.keys(email), ["id", "type", "field", "text", "label", "opcional"]);
  assert.equal(pulou.campos.email, "");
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
- **`opcional` no nó `campo`:** booleano que pode faltar. `opcional: true` em `field: "whatsapp"` é recusado, com o erro em `nodes[i].opcional`: sem o número não existe lead. `opcional: false` passa em qualquer campo (é o mesmo que não ter a chave, e é o que o editor grava ao desmarcar "Pode pular"). Sem a chave, o JSON guardado continua sem a chave.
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

/**
 * Cópia do roteiro com um valor trocado no caminho dado. O teste mexe no JSON como o painel
 * mandaria, inclusive com o que o tipo proíbe. Índice igual ao tamanho da lista acrescenta.
 */
function mudado(caminho: (string | number)[], valor: unknown): unknown {
  const copia: unknown = JSON.parse(JSON.stringify(roteiro()));
  let alvo = copia as Record<string | number, unknown>;
  for (const passo of caminho.slice(0, -1)) alvo = alvo[passo] as Record<string | number, unknown>;
  alvo[caminho[caminho.length - 1]] = valor;
  return copia;
}

test("o roteiro completo passa e volta igual", () => {
  const lido = roteiroSchema.safeParse(roteiro());
  assert.equal(lido.success, true);
  if (lido.success) assert.deepEqual(lido.data, roteiro());
});

test("chave a mais é erro em todo nível", () => {
  assert.equal(roteiroSchema.safeParse(mudado(["extra"], 1)).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 0, "cor"], "red")).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 1, "options", 0, "peso"], 2)).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["edges", 0, "rotulo"], "x")).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 6, "exit", "alvo"], "_blank")).success, false);
});

test("versão, tipo de nó e tipo de campo desconhecidos são erro", () => {
  assert.equal(roteiroSchema.safeParse(mudado(["v"], 2)).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 0, "type"], "audio")).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 2, "field"], "cpf")).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 4, "result"], "talvez")).success, false);
});

test("id: formato, repetido, reservado e chave de Object.prototype", () => {
  for (const ruim of ["", "Oi", "com-hifen", "com espaço", "a".repeat(25), "__proto__", "constructor"]) {
    assert.equal(roteiroSchema.safeParse(mudado(["nodes", 0, "id"], ruim)).success, false, JSON.stringify(ruim));
  }
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 2, "id"], "oi")).success, false, "nó repetido");
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 1, "options", 1, "id"], "loja")).success, false, "opção repetida");
  for (const reservado of ["next", "sim", "nao"]) {
    assert.equal(roteiroSchema.safeParse(mudado(["nodes", 1, "options", 0, "id"], reservado)).success, false, reservado);
  }
  // A mesma opção em perguntas diferentes pode: o id só precisa ser único dentro da pergunta.
  assert.equal(
    roteiroSchema.safeParse(
      mudado(["nodes", 7], { id: "outra", type: "pergunta", text: "", label: "", options: [{ id: "loja", text: "" }] }),
    ).success,
    true,
  );
});

test("rascunho incompleto salva: texto vazio, pergunta sem opção, início que não existe", () => {
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 0, "text"], "")).success, true);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 1, "options"], [])).success, true);
  assert.equal(roteiroSchema.safeParse(mudado(["start"], "sumiu")).success, true);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 6, "exit"], { label: "", url: "" })).success, true);
  assert.equal(roteiroSchema.safeParse({ v: 1, start: "a", nodes: [], edges: [] }).success, true);
});

test("acima do limite salva (vira pendência), acima do dobro não", () => {
  const texto = (n: number) => mudado(["nodes", 0, "text"], "x".repeat(n));
  assert.equal(roteiroSchema.safeParse(texto(LIMITES.textoDoNo + 1)).success, true);
  assert.equal(roteiroSchema.safeParse(texto(LIMITES.textoDoNo * 2 + 1)).success, false);

  const opcoes = (n: number) =>
    mudado(["nodes", 1, "options"], Array.from({ length: n }, (_, i) => ({ id: `o${i}`, text: "x" })));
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
  const com = (url: string) => roteiroSchema.safeParse(mudado(["nodes", 6, "exit", "url"], url)).success;
  assert.equal(com("https://www.instagram.com/lojaexemplo"), true);
  assert.equal(com(""), true);
  for (const ruim of ["javascript:alert(1)", "http://loja-exemplo.com.br", "//loja-exemplo.com.br", "loja-exemplo.com.br", "https://"]) {
    assert.equal(com(ruim), false, ruim);
  }
});

test("regra do `se`: grupos e testes vazios são erro de forma", () => {
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 3, "when"], { all: [] })).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 3, "when"], { all: [{ any: [] }] })).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 3, "when", "all", 0, "any", 0, "in"], [])).success, false);
});

test("campo que dá para pular: `opcional` é booleano e nunca vale no campo do WhatsApp", () => {
  const noLugarDoOi = (campo: Record<string, unknown>) =>
    roteiroSchema.safeParse(mudado(["nodes", 0], { id: "oi", type: "campo", text: "E o seu e-mail?", label: "E-mail", ...campo }));

  const pulavel = noLugarDoOi({ field: "email", opcional: true });
  assert.equal(pulavel.success, true);
  if (pulavel.success) assert.deepEqual(pulavel.data.nodes[0], { id: "oi", type: "campo", field: "email", text: "E o seu e-mail?", label: "E-mail", opcional: true });

  // Sem a chave continua sem a chave: o JSON guardado não ganha `opcional` sozinho.
  const obrigatorio = noLugarDoOi({ field: "email" });
  assert.equal(obrigatorio.success && "opcional" in obrigatorio.data.nodes[0], false);

  assert.equal(noLugarDoOi({ field: "email", opcional: false }).success, true);
  assert.equal(noLugarDoOi({ field: "nome", opcional: true }).success, true);
  assert.equal(noLugarDoOi({ field: "texto", opcional: true }).success, true);
  assert.equal(noLugarDoOi({ field: "email", opcional: "sim" }).success, false);

  // O nó 2 é o campo do WhatsApp: pular ele seria lead sem número.
  const zapPulavel = roteiroSchema.safeParse(mudado(["nodes", 2, "opcional"], true));
  assert.equal(zapPulavel.success, false);
  if (!zapPulavel.success) assert.deepEqual(zapPulavel.error.issues.map((i) => i.path), [["nodes", 2, "opcional"]]);
  assert.equal(noLugarDoOi({ field: "whatsapp", opcional: true }).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 2, "opcional"], false)).success, true);

  // Só o nó de campo tem a chave.
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 0, "opcional"], true)).success, false);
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
  // A pessoa pode pular. Em `whatsapp` nunca: o `superRefine` do roteiro recusa.
  opcional: z.boolean().optional(),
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
 * reservadas também são forma: o motor e a validação indexam por id. Campo `whatsapp` com
 * `opcional: true` também é recusado aqui, e por isso `sem-whatsapp` (`validar.ts`) não
 * precisa olhar `opcional`.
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
      // Sem o WhatsApp não existe lead: o campo dele não pode ser pulado.
      if (n.type === "campo" && n.field === "whatsapp" && n.opcional === true) {
        ctx.addIssue({ code: "custom", message: "o campo do WhatsApp não pode ser pulado", path: ["nodes", i, "opcional"] });
      }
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

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS (17 testes).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/schema.ts apps/web/src/lib/chat/schema.test.ts`; `git commit -m "feat(chat): strict schemas and limits for flow, appearance and settings"`.

### Task 3: O motor (`motor.ts`)

**Files:** Create `apps/web/src/lib/chat/motor.ts`. Test: `apps/web/src/lib/chat/motor.test.ts`.

**Interfaces:**
- Consumes: `ChatFlow`, `ChatNode`, `Condicao`, `Respostas`, `Andamento` (Task 1).
- Produces: `andar(flow: ChatFlow, r: Respostas): Andamento`; `comNome(texto: string, nome: string | null): string`; `primeiroNome(nome: string): string`.

Regras (as do índice, mais o que o código precisa decidir):

- `quebrado.em`: o id que não existe (início ou destino de aresta), o nó cuja saída não tem aresta, ou o nó em que o teto de passos estourou.
- Campo conta como preenchido com `true` ou texto não vazio. `""` é "pulou": passa só quando o nó tem `opcional: true`, e o nó pulado entra na `trilha` como qualquer outro. Em campo obrigatório (sem `opcional`, ou com `opcional: false`) `""` é sem resposta e o `andar` devolve `aguardando` nele. Pergunta conta como respondida com o id de uma opção que existe nela. Qualquer outra coisa (inclusive `escolhas.constructor`, que todo objeto tem) é "sem resposta".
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

/** nome → zap → email (dá para pular) → fim */
const COM_EMAIL: ChatFlow = {
  v: 1,
  start: "nome",
  nodes: [
    { id: "nome", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
    { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "email", type: "campo", field: "email", text: "E o seu e-mail?", label: "E-mail", opcional: true },
    { id: "fim", type: "fim", result: "qualificado", name: "Fim", text: "Pronto!" },
  ],
  edges: [
    { from: "nome", out: "next", to: "zap" },
    { from: "zap", out: "next", to: "email" },
    { from: "email", out: "next", to: "fim" },
  ],
};

test("campo que dá para pular: `\"\"` passa, valor passa, `true` passa e sem chave espera", () => {
  const base = { nome: "Ana", zap: "+5511900000000" };
  const pulou = andar(COM_EMAIL, r({}, { ...base, email: "" }));
  assert.equal(pulou.tipo, "fim");
  assert.deepEqual(pulou.trilha, ["nome", "zap", "email", "fim"]);

  assert.equal(andar(COM_EMAIL, r({}, { ...base, email: "ana@loja-exemplo.com.br" })).tipo, "fim");
  assert.equal(andar(COM_EMAIL, r({}, { nome: true, zap: true, email: true })).tipo, "fim");

  // Ainda não chegou no campo: nem preencheu nem pulou.
  const esperando = andar(COM_EMAIL, r({}, base));
  assert.equal(esperando.tipo === "aguardando" && esperando.no.id, "email");
});

test("`\"\"` em campo obrigatório é sem valor: não dá para pular o WhatsApp nem o nome", () => {
  const semZap = andar(COM_EMAIL, r({}, { nome: "Ana", zap: "", email: "" }));
  assert.equal(semZap.tipo === "aguardando" && semZap.no.id, "zap");
  assert.deepEqual(semZap.trilha, ["nome", "zap"]);

  const semNome = andar(COM_EMAIL, r({}, { nome: "", zap: "+5511900000000", email: "" }));
  assert.equal(semNome.tipo === "aguardando" && semNome.no.id, "nome");

  // `opcional: false` é o mesmo que não ter.
  const obrigatorio: ChatFlow = { ...COM_EMAIL, nodes: COM_EMAIL.nodes.map((n) => (n.id === "email" && n.type === "campo" ? { ...n, opcional: false } : n)) };
  const a = andar(obrigatorio, r({}, { nome: "Ana", zap: "+5511900000000", email: "" }));
  assert.equal(a.tipo === "aguardando" && a.no.id, "email");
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
 * Campo pulado (`""` em campo `opcional`) segue sem valor e não passa por `validarCampo`.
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
      // `""` é "pulou": só passa em campo que dá para pular. Em campo obrigatório é sem valor.
      const pulou = valor === "" && no.opcional === true;
      if (!preenchido && !pulou) return { tipo: "aguardando", no, trilha };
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

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS (16 testes).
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

`sem-whatsapp` não olha `opcional`: a forma (Task 2) recusa `opcional: true` em campo `whatsapp`, então todo campo `whatsapp` que chega aqui é obrigatório. `contato-antes-de-parar` vale igual para campo que dá para pular (o e-mail opcional antes de uma resposta que ainda para a conversa também ganha o aviso).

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

### Task 6: O resumo da vendedora (`resumo.ts`)

**Files:** Create `apps/web/src/lib/chat/resumo.ts`. Test: `apps/web/src/lib/chat/resumo.test.ts`.

**Interfaces:**
- Consumes: `ChatFlow`, `ChatNode`, `NoFim`, `Respostas`, `Resumo`, `LinhaDoResumo` (Task 1); no teste, `andar` (Task 3).
- Produces: `montarResumo(flow: ChatFlow, trilha: string[], r: Respostas, fim: NoFim, contexto: string | null): Resumo`; `TETO_DO_RESUMO = 1000`.

Formato (o do índice), com o que o código decide:

- `linhas`: `Nome`; cada pergunta respondida da trilha (`label` → texto da opção), na ordem da trilha; depois cada campo `texto` e `email` (`label` → valor), na ordem da trilha; `Interesse` (o contexto, até 120); `Código`.
- `texto`: a saudação com o nome, uma linha `{rótulo}: {valor}` por item (sem `Nome` e sem `Código`, que já estão na saudação e na última linha) e `Código {code}` no fim.
- Só entra nó da **trilha**, pergunta com opção que existe e campo com texto. Campo `true` (o que o servidor tem no `passo`), campo pulado (`""`) e o número do WhatsApp não entram. Nome pulado deixa a saudação sem nome.
- Valor digitado vira uma linha só. Pergunta sem `label` usa o próprio texto, sem a interrogação.
- Passou de 1.000: encolhe o texto livre (do maior para o menor, até 40 caracteres cada), sem partir emoji. Ainda passou: caem linhas inteiras da última para a primeira, o `Interesse` por último. A saudação e o código nunca caem. `linhas` e `texto` saem sempre iguais.

Quem chama no servidor (PR 3) passa em `r.campos` os valores já normalizados por `validarCampo`.

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/resumo.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { andar } from "./motor";
import { TETO_DO_RESUMO, montarResumo } from "./resumo";
import type { ChatFlow, ChatNode, NoFim, Respostas } from "./tipos";

/** nome → uso → verba → obs (texto) → mail → zap → passou */
const ROTEIRO: ChatFlow = {
  v: 1,
  start: "nome",
  nodes: [
    { id: "nome", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
    {
      id: "uso",
      type: "pergunta",
      text: "Você compra pra quê?",
      label: "Pra quê",
      options: [
        { id: "loja", text: "Tenho loja física" },
        { id: "casa", text: "Revendo em casa" },
      ],
    },
    {
      id: "verba",
      type: "pergunta",
      text: "Quanto você separou pro primeiro pedido?",
      label: "Primeiro pedido",
      options: [
        { id: "de500", text: "De R$ 500 a R$ 1.000" },
        { id: "de1000", text: "De R$ 1.000 a R$ 2.000" },
      ],
    },
    { id: "obs", type: "campo", field: "texto", text: "Quer contar mais alguma coisa?", label: "Recado" },
    { id: "mail", type: "campo", field: "email", text: "Qual o seu e-mail?", label: "E-mail" },
    { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "passou", type: "fim", result: "qualificado", name: "Lead quente", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
  ],
  edges: [
    { from: "nome", out: "next", to: "uso" },
    { from: "uso", out: "loja", to: "verba" },
    { from: "uso", out: "casa", to: "verba" },
    { from: "verba", out: "de500", to: "obs" },
    { from: "verba", out: "de1000", to: "obs" },
    { from: "obs", out: "next", to: "mail" },
    { from: "mail", out: "next", to: "zap" },
    { from: "zap", out: "next", to: "passou" },
  ],
};

const RESPOSTAS: Respostas = {
  escolhas: { uso: "loja", verba: "de1000" },
  campos: { nome: "Ana Souza", obs: "Quero kit de inverno.", mail: "ana@loja-exemplo.com.br", zap: "+5511900000000" },
};

/** Anda no roteiro e monta o resumo do fim em que chegou, como o servidor faz. */
function resumir(flow: ChatFlow, r: Respostas, contexto: string | null = null) {
  const a = andar(flow, r);
  assert.equal(a.tipo, "fim");
  if (a.tipo !== "fim") throw new Error("não chegou no fim");
  return montarResumo(flow, a.trilha, r, a.no, contexto);
}

test("com nome, contexto e código: as linhas na ordem e o texto que vai pro WhatsApp", () => {
  const resumo = resumir(ROTEIRO, RESPOSTAS, "Kit Verão");
  assert.deepEqual(resumo.linhas, [
    { rotulo: "Nome", valor: "Ana Souza" },
    { rotulo: "Pra quê", valor: "Tenho loja física" },
    { rotulo: "Primeiro pedido", valor: "De R$ 1.000 a R$ 2.000" },
    { rotulo: "Recado", valor: "Quero kit de inverno." },
    { rotulo: "E-mail", valor: "ana@loja-exemplo.com.br" },
    { rotulo: "Interesse", valor: "Kit Verão" },
    { rotulo: "Código", valor: "AT-Q" },
  ]);
  assert.equal(
    resumo.texto,
    [
      "Oi! Meu nome é Ana Souza. Vim pela página da loja.",
      "Pra quê: Tenho loja física",
      "Primeiro pedido: De R$ 1.000 a R$ 2.000",
      "Recado: Quero kit de inverno.",
      "E-mail: ana@loja-exemplo.com.br",
      "Interesse: Kit Verão",
      "Código AT-Q",
    ].join("\n"),
  );
});

test("o número do WhatsApp não entra no resumo", () => {
  const resumo = resumir(ROTEIRO, RESPOSTAS);
  assert.equal(resumo.texto.includes("5511900000000"), false);
  assert.equal(resumo.linhas.some((l) => l.rotulo === "WhatsApp"), false);
});

test("sem nome, sem contexto e sem código", () => {
  const flow: ChatFlow = {
    v: 1,
    start: "zap",
    nodes: [
      { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
      { id: "passou", type: "fim", result: "qualificado", name: "Deixou o contato", text: "Pronto!" },
    ],
    edges: [{ from: "zap", out: "next", to: "passou" }],
  };
  assert.deepEqual(resumir(flow, { escolhas: {}, campos: { zap: "+5511900000000" } }), {
    linhas: [],
    texto: "Oi! Vim pela página da loja.",
  });
  assert.deepEqual(resumir(flow, { escolhas: {}, campos: { zap: "+5511900000000" } }, "   "), {
    linhas: [],
    texto: "Oi! Vim pela página da loja.",
  });
});

test("campo pulado (`\"\"` em campo que dá para pular) não vira linha", () => {
  const pulaveis = ["nome", "obs", "mail"];
  const flow: ChatFlow = {
    ...ROTEIRO,
    nodes: ROTEIRO.nodes.map((n) => (n.type === "campo" && pulaveis.indexOf(n.id) >= 0 ? { ...n, opcional: true } : n)),
  };
  const pulou = resumir(flow, { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, obs: "", mail: "" } }, "Kit Verão");
  assert.deepEqual(pulou.linhas, [
    { rotulo: "Nome", valor: "Ana Souza" },
    { rotulo: "Pra quê", valor: "Tenho loja física" },
    { rotulo: "Primeiro pedido", valor: "De R$ 1.000 a R$ 2.000" },
    { rotulo: "Interesse", valor: "Kit Verão" },
    { rotulo: "Código", valor: "AT-Q" },
  ]);
  assert.equal(pulou.texto.includes("E-mail"), false);
  assert.equal(pulou.texto.includes("Recado"), false);

  // Preenchido, o mesmo campo aparece.
  assert.equal(resumir(flow, RESPOSTAS).linhas.some((l) => l.rotulo === "E-mail" && l.valor === "ana@loja-exemplo.com.br"), true);

  // Nome pulado: a saudação sai sem nome.
  const semNome = resumir(flow, { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, nome: "" } });
  assert.equal(semNome.texto.split("\n")[0], "Oi! Vim pela página da loja.");
  assert.equal(semNome.linhas.some((l) => l.rotulo === "Nome"), false);
});

test("só entra o que está na trilha, com resposta que existe e campo com texto", () => {
  const fim = ROTEIRO.nodes[6] as NoFim;
  // No `passo` o servidor só sabe que o campo foi preenchido (`true`): não há valor para mostrar.
  const r: Respostas = { escolhas: { uso: "atacadao", verba: "de500", fora: "x" }, campos: { nome: true, obs: "  ", mail: true } };
  const resumo = montarResumo(ROTEIRO, ["nome", "uso", "verba", "obs", "mail", "zap", "passou"], r, fim, null);
  assert.deepEqual(resumo.linhas, [
    { rotulo: "Primeiro pedido", valor: "De R$ 500 a R$ 1.000" },
    { rotulo: "Código", valor: "AT-Q" },
  ]);
  assert.equal(resumo.texto, "Oi! Vim pela página da loja.\nPrimeiro pedido: De R$ 500 a R$ 1.000\nCódigo AT-Q");

  // A mesma resposta, com `verba` fora da trilha: some do resumo.
  assert.deepEqual(montarResumo(ROTEIRO, ["nome", "uso", "passou"], r, fim, null).linhas, [{ rotulo: "Código", valor: "AT-Q" }]);
});

test("texto digitado vira uma linha só; pergunta sem `label` usa o próprio texto", () => {
  const nodes = ROTEIRO.nodes.map((n): ChatNode => (n.id === "uso" && n.type === "pergunta" ? { ...n, label: "  " } : n));
  const r: Respostas = { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, nome: "  Ana \n Souza ", obs: "Quero 3 kits.\n\nEntrega  em Goiânia?" } };
  const resumo = resumir({ ...ROTEIRO, nodes }, r);
  assert.deepEqual(resumo.linhas.slice(0, 2), [
    { rotulo: "Nome", valor: "Ana Souza" },
    { rotulo: "Você compra pra quê", valor: "Tenho loja física" },
  ]);
  assert.ok(resumo.texto.includes("\nRecado: Quero 3 kits. Entrega em Goiânia?\n"));
});

test("passou de 1.000 caracteres: o texto livre encolhe primeiro e o resto fica inteiro", () => {
  const r: Respostas = { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, obs: "palavra ".repeat(200) } };
  const resumo = resumir(ROTEIRO, r, "Kit Verão");
  assert.ok(resumo.texto.length <= TETO_DO_RESUMO, String(resumo.texto.length));
  assert.ok(resumo.texto.length > TETO_DO_RESUMO - 10, "corta só o que sobra");
  const recado = resumo.linhas.find((l) => l.rotulo === "Recado");
  assert.ok(recado && recado.valor.endsWith("…"));
  assert.ok(resumo.texto.includes(`\nRecado: ${recado?.valor}\n`), "as linhas dizem o mesmo que o texto");
  assert.ok(resumo.texto.includes("\nE-mail: ana@loja-exemplo.com.br\n"));
  assert.ok(resumo.texto.includes("\nInteresse: Kit Verão\n"));
  assert.ok(resumo.texto.endsWith("\nCódigo AT-Q"));
});

test("o corte não parte um emoji ao meio (o link do WhatsApp quebraria)", () => {
  const r: Respostas = { ...RESPOSTAS, campos: { ...RESPOSTAS.campos, obs: "😀".repeat(600) } };
  const resumo = resumir(ROTEIRO, r);
  assert.ok(resumo.texto.length <= TETO_DO_RESUMO);
  assert.doesNotThrow(() => encodeURIComponent(resumo.texto));
});

test("sem texto livre para encolher: caem as últimas linhas, e o interesse e o código ficam", () => {
  // 20 perguntas em fila, com rótulo e opção no tamanho máximo: uns 2.400 caracteres.
  const quantas = 20;
  const nodes: ChatNode[] = [];
  const escolhas: Record<string, string> = {};
  for (let i = 0; i < quantas; i++) {
    nodes.push({
      id: `p${i}`,
      type: "pergunta",
      text: "?",
      label: `Pergunta ${i} ${"r".repeat(28)}`,
      options: [
        { id: "a", text: `Resposta ${i} ${"v".repeat(68)}` },
        { id: "b", text: "Outra" },
      ],
    });
    escolhas[`p${i}`] = "a";
  }
  nodes.push({ id: "zap", type: "campo", field: "whatsapp", text: "?", label: "WhatsApp" });
  nodes.push({ id: "passou", type: "fim", result: "qualificado", name: "Passou", text: "Pronto!", code: "AT-Q" });
  const edges = nodes.slice(0, quantas).flatMap((n, i) => {
    const proximo = i + 1 < quantas ? `p${i + 1}` : "zap";
    return [
      { from: n.id, out: "a", to: proximo },
      { from: n.id, out: "b", to: proximo },
    ];
  });
  edges.push({ from: "zap", out: "next", to: "passou" });

  const resumo = resumir({ v: 1, start: "p0", nodes, edges }, { escolhas, campos: { zap: "+5511900000000" } }, "Kit Verão");
  assert.ok(resumo.texto.length <= TETO_DO_RESUMO, String(resumo.texto.length));
  const rotulos = resumo.linhas.map((l) => l.rotulo);
  assert.ok(rotulos[0].startsWith("Pergunta 0 "), "as primeiras respostas ficam");
  assert.ok(rotulos.length < quantas + 2, "caíram linhas");
  assert.deepEqual(rotulos.slice(-2), ["Interesse", "Código"]);
  assert.equal(resumo.texto.split("\n").length, resumo.linhas.length + 1, "uma linha de texto por item, mais a saudação");
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/resumo.test.ts"` → FAIL: `Cannot find module './resumo'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/resumo.ts`:

```ts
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

export function montarResumo(flow: ChatFlow, trilha: string[], r: Respostas, fim: NoFim, contexto: string | null): Resumo {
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
  while (texto.length > TETO_DO_RESUMO) {
    let maior: Item | null = null;
    for (const item of itens) {
      if (item.tipo === "livre" && item.valor.length > LIVRE_MIN && (!maior || item.valor.length > maior.valor.length)) maior = item;
    }
    if (!maior) break;
    const sobra = texto.length - TETO_DO_RESUMO;
    maior.valor = cortar(maior.valor, Math.max(LIVRE_MIN, maior.valor.length - sobra));
    texto = escrever();
  }

  // Ainda não coube: caem linhas inteiras, da última para a primeira, e o interesse por último.
  while (texto.length > TETO_DO_RESUMO && itens.length > 0) {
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
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS (9 testes).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/resumo.ts apps/web/src/lib/chat/resumo.test.ts`; `git commit -m "feat(chat): seller summary lines and WhatsApp text"`.

### Task 7: Roteiros-modelo (`modelos.ts`)

**Files:** Create `apps/web/src/lib/chat/modelos.ts`. Test: `apps/web/src/lib/chat/modelos.test.ts`.

**Interfaces:**
- Consumes: `ChatFlow`, `ChatNode`, `Aresta` (Task 1); no teste, `roteiroSchema` (Task 2), `andar`, `comNome` (Task 3), `pendenciasDoRoteiro` (Task 5), `montarResumo` (Task 6).
- Produces: `type ChaveDoModelo = "pre-atendimento-atacado" | "simples" | "em-branco"`; `type ModeloDeRoteiro = { chave: ChaveDoModelo; nome: string; descricao: string; passos: string[]; roteiro: ChatFlow }`; `MODELOS: readonly ModeloDeRoteiro[]`, nesta ordem.

O roteiro de atacado é o do mockup aprovado (quadros `Main`, `Chat-parou`, `Chat-passou`, `Editor-lista`), com textos genéricos e sem nome de loja:

```
oi → nome → uso ──────────→ idade → verba ─────────→ decide → quando ───────→ zap → email → regra ─ sim → fim_quente (quente, AT-Q)
             └ familia → fim_familia   └ ate500 → fim_verba          └ pesquisa → fim_pesquisa           └ nao → fim_morna  (morna, AT-M)
```

Ids do roteiro de atacado (o teste e a regra do `se` dependem deles): nós `oi`, `nome`, `uso`, `idade`, `verba`, `decide`, `quando`, `zap`, `email`, `regra`, `fim_quente`, `fim_morna`, `fim_familia`, `fim_verba`, `fim_pesquisa`; opções `uso`: `casa`, `loja`, `internet`, `comecar`, `familia`; `idade`: `bebe`, `de1a8`, `de10a16`, `tudo`; `verba`: `ate500`, `de500`, `de1000`, `mais2000`; `decide`: `eu`, `junto`, `outra`; `quando`: `semana`, `mes`, `pesquisa`.

O e-mail é a segunda chave do lead (índice, decisão 10): `pre-atendimento-atacado` e `simples` ganham o nó `email` (`field: "email"`, `opcional: true`, `label` "E-mail") logo depois do nó `zap`, com o texto "E o seu e-mail? Ajuda a gente a achar o seu cadastro quando você fechar o pedido.". No `simples` o caminho fica `oi → nome → zap → email → fim_contato`. O `em-branco` não muda: é o mínimo que publica. Quem pula o e-mail chega no mesmo fim, com a mesma etiqueta; só a linha "E-mail" do resumo deixa de existir.

Os modelos vêm sem `exit` nos finais (um botão sem endereço seria pendência `texto-vazio`). Os textos dos finais desqualificados são curtos e não prometem nada de uma loja específica; a loja troca o texto e acrescenta o botão (Instagram, grupo VIP) no editor. O texto do fim qualificado do atacado fala em abrir o WhatsApp da vendedora: quem escolhe outro destino na aba Instalar troca esse texto.

O teste das 720 combinações escreve a regra por extenso (quem para, na ordem das perguntas; de quem passa, quem é quente) e compara com o motor andando no grafo: é o que prova que o grafo do modelo e a regra do `se` dizem o mesmo que o roteiro aprovado. Metade das combinações anda com o e-mail preenchido e metade com o e-mail pulado, sem aumentar a conta: o resultado não pode mudar.

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/modelos.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { MODELOS } from "./modelos";
import { andar, comNome } from "./motor";
import { montarResumo } from "./resumo";
import { roteiroSchema } from "./schema";
import type { Andamento, ChatFlow, Respostas } from "./tipos";
import { pendenciasDoRoteiro } from "./validar";

const modelo = (chave: string): ChatFlow => {
  const achado = MODELOS.find((m) => m.chave === chave);
  if (!achado) throw new Error(`modelo ${chave} não existe`);
  return achado.roteiro;
};
const ATACADO = modelo("pre-atendimento-atacado");

type Visita = { escolhas: Record<string, string>; campos: Record<string, string> };

/**
 * A conversa como o navegador faz: anda, responde SÓ o que o chat pediu e anda de novo.
 * `pedidos` é a lista do que foi perguntado, na ordem. Campo com `""` na visita é o botão
 * "Pular", que só existe em campo que dá para pular.
 */
function conversar(flow: ChatFlow, visita: Visita): { fim: Andamento; pedidos: string[]; dadas: Respostas } {
  const dadas: Respostas = { escolhas: {}, campos: {} };
  const pedidos: string[] = [];
  for (let i = 0; i <= flow.nodes.length; i++) {
    const a = andar(flow, dadas);
    if (a.tipo !== "aguardando") return { fim: a, pedidos, dadas };
    pedidos.push(a.no.id);
    if (a.no.type === "pergunta") {
      const escolha = visita.escolhas[a.no.id];
      assert.ok(escolha, `a visita não tem resposta para ${a.no.id}`);
      dadas.escolhas[a.no.id] = escolha;
    } else {
      const valor = visita.campos[a.no.id];
      assert.equal(typeof valor, "string", `a visita não tem resposta para ${a.no.id}`);
      if (valor === "") assert.equal(a.no.opcional, true, `${a.no.id} não tem o botão Pular`);
      dadas.campos[a.no.id] = valor;
    }
  }
  throw new Error("a conversa não terminou");
}

/** Quem passa em tudo e sai quente: loja física, verba de R$ 1.000 a R$ 2.000, essa semana. */
const QUENTE: Visita = {
  escolhas: { uso: "loja", idade: "de1a8", verba: "de1000", decide: "eu", quando: "semana" },
  campos: { nome: "marina souza", zap: "+5511900000000", email: "marina@loja-exemplo.com.br" },
};
const com = (escolhas: Record<string, string>): Visita => ({ ...QUENTE, escolhas: { ...QUENTE.escolhas, ...escolhas } });

test("os três modelos, nesta ordem, com nome, descrição e passos", () => {
  assert.deepEqual(MODELOS.map((m) => m.chave), ["pre-atendimento-atacado", "simples", "em-branco"]);
  assert.deepEqual(MODELOS.map((m) => m.nome), ["Pré-atendimento atacado", "Simples: nome e WhatsApp", "Em branco"]);
  for (const m of MODELOS) {
    assert.ok(m.descricao.length > 20, m.chave);
    assert.ok(m.passos.length >= 3 && m.passos.every((p) => p.trim().length > 0), m.chave);
  }
});

test("todo modelo passa na forma e publica como está, sem pendência nenhuma", () => {
  for (const m of MODELOS) {
    const lido = roteiroSchema.safeParse(JSON.parse(JSON.stringify(m.roteiro)));
    assert.equal(lido.success, true, m.chave);
    if (lido.success) assert.deepEqual(lido.data, m.roteiro, m.chave);
    assert.deepEqual(pendenciasDoRoteiro(m.roteiro), [], m.chave);
  }
});

test("nenhum final de modelo traz botão de saída, e cada modelo tem o mínimo que publica", () => {
  for (const m of MODELOS) {
    for (const no of m.roteiro.nodes) if (no.type === "fim") assert.equal(no.exit, undefined, `${m.chave}/${no.id}`);
  }
  assert.deepEqual(modelo("simples").nodes.map((n) => (n.type === "campo" ? `campo:${n.field}` : n.type)), ["mensagem", "campo:nome", "campo:whatsapp", "campo:email", "fim"]);
  assert.deepEqual(modelo("em-branco").nodes.map((n) => (n.type === "campo" ? `campo:${n.field}` : n.type)), ["mensagem", "campo:whatsapp", "fim"]);
});

test("atacado e simples pedem o e-mail logo depois do WhatsApp, num campo que dá para pular", () => {
  for (const chave of ["pre-atendimento-atacado", "simples"]) {
    const flow = modelo(chave);
    const zap = flow.nodes.find((n) => n.type === "campo" && n.field === "whatsapp");
    const email = flow.nodes.find((n) => n.type === "campo" && n.field === "email");
    assert.ok(zap && email, chave);
    if (!zap || zap.type !== "campo" || !email || email.type !== "campo") continue;
    assert.equal(email.opcional, true, chave);
    assert.equal(zap.opcional, undefined, chave);
    assert.equal(email.label, "E-mail", chave);
    assert.equal(email.text, "E o seu e-mail? Ajuda a gente a achar o seu cadastro quando você fechar o pedido.", chave);
    assert.deepEqual(flow.edges.filter((a) => a.from === zap.id), [{ from: zap.id, out: "next", to: email.id }], chave);
  }
  // O modelo em branco fica no mínimo que publica: a loja acrescenta o e-mail no editor.
  assert.equal(modelo("em-branco").nodes.some((n) => n.type === "campo" && n.field === "email"), false);
  // Só o e-mail dá para pular: nome e WhatsApp são obrigatórios em todo modelo.
  for (const m of MODELOS) {
    for (const no of m.roteiro.nodes) if (no.type === "campo" && no.field !== "email") assert.equal(no.opcional, undefined, `${m.chave}/${no.id}`);
  }
});

test("atacado: as perguntas do roteiro aprovado, na ordem, com o rótulo do resumo", () => {
  const { pedidos } = conversar(ATACADO, QUENTE);
  assert.deepEqual(pedidos, ["nome", "uso", "idade", "verba", "decide", "quando", "zap", "email"]);

  const perguntas = ATACADO.nodes.filter((n) => n.type === "pergunta");
  assert.deepEqual(
    perguntas.map((p) => (p.type === "pergunta" ? [p.text, p.label, p.options.length] : null)),
    [
      ["Você compra pra quê?", "Pra quê", 5],
      ["Que idade sai mais aí?", "Idade que mais sai", 4],
      ["Quanto você separou pro primeiro pedido?", "Primeiro pedido", 4],
      ["Quem decide essa compra?", "Quem decide", 3],
      ["Quando você quer fazer o pedido?", "Quando", 3],
    ],
  );
  const textos = ATACADO.nodes.map((n) => (n.type === "se" ? "" : n.text));
  assert.equal(textos[0], "Oi! Que bom que você veio.");
  assert.equal(textos[1], "Antes de te passar pra vendedora, vou te fazer umas perguntas rapidinhas. Como posso te chamar?");
  assert.ok(textos.includes("Agora me passa o seu WhatsApp com DDD, que a vendedora te chama por lá."));
});

test("atacado: as três respostas que param não pedem WhatsApp nem e-mail e terminam desqualificadas com o motivo certo", () => {
  const param: [string, string, string][] = [
    ["uso", "familia", "Só pra família"],
    ["verba", "ate500", "Verba abaixo do mínimo"],
    ["quando", "pesquisa", "Só pesquisando"],
  ];
  for (const [pergunta, opcao, motivo] of param) {
    const { fim, pedidos, dadas } = conversar(ATACADO, com({ [pergunta]: opcao }));
    assert.equal(fim.tipo, "fim", motivo);
    if (fim.tipo !== "fim") continue;
    assert.equal(fim.no.result, "desqualificado", motivo);
    assert.equal(fim.no.name, motivo);
    assert.equal(fim.no.tag, undefined, motivo);
    assert.equal(pedidos[pedidos.length - 1], pergunta, "a conversa para na própria resposta");
    assert.equal(pedidos.includes("zap"), false, `${motivo}: pediu o WhatsApp`);
    assert.equal(pedidos.includes("email"), false, `${motivo}: pediu o e-mail`);
    assert.equal(fim.trilha.includes("zap") || fim.trilha.includes("email"), false, motivo);
    assert.deepEqual(Object.keys(dadas.campos), ["nome"], "o único campo digitado foi o nome");
    assert.ok(fim.no.text.length > 20 && !fim.no.text.includes("{nome}"), motivo);
  }
});

test("atacado: quente quando pede essa semana e tem verba a partir de R$ 1.000 ou loja física", () => {
  const quentes: Record<string, string>[] = [
    {},
    { verba: "mais2000" },
    { uso: "casa", verba: "de1000" },
    { uso: "internet", verba: "mais2000" },
    { uso: "loja", verba: "de500" },
  ];
  for (const escolhas of quentes) {
    const { fim } = conversar(ATACADO, com(escolhas));
    assert.equal(fim.tipo, "fim", JSON.stringify(escolhas));
    if (fim.tipo !== "fim") continue;
    assert.deepEqual([fim.no.result, fim.no.tag, fim.no.code], ["qualificado", "quente", "AT-Q"], JSON.stringify(escolhas));
  }
});

test("atacado: morna em todo o resto que passa", () => {
  const mornas: Record<string, string>[] = [
    { quando: "mes" },
    { quando: "mes", verba: "mais2000" },
    { uso: "casa", verba: "de500" },
    { uso: "comecar", verba: "de500", quando: "semana" },
  ];
  for (const escolhas of mornas) {
    const { fim } = conversar(ATACADO, com(escolhas));
    assert.equal(fim.tipo, "fim", JSON.stringify(escolhas));
    if (fim.tipo !== "fim") continue;
    assert.deepEqual([fim.no.result, fim.no.tag, fim.no.code], ["qualificado", "morna", "AT-M"], JSON.stringify(escolhas));
  }
});

test("atacado: as 720 combinações de resposta batem com a regra escrita por extenso", () => {
  const opcoes = (id: string): string[] => {
    const no = ATACADO.nodes.find((n) => n.id === id);
    return no && no.type === "pergunta" ? no.options.map((o) => o.id) : [];
  };
  /** A regra do roteiro, sem grafo: quem para (na ordem das perguntas) e, de quem passa, quem é quente. */
  const esperado = (e: Record<string, string>): string => {
    if (e.uso === "familia") return "Só pra família";
    if (e.verba === "ate500") return "Verba abaixo do mínimo";
    if (e.quando === "pesquisa") return "Só pesquisando";
    const verba = e.verba === "de1000" || e.verba === "mais2000";
    return e.quando === "semana" && (verba || e.uso === "loja") ? "quente" : "morna";
  };
  let conferidas = 0;
  for (const uso of opcoes("uso")) {
    for (const idade of opcoes("idade")) {
      for (const verba of opcoes("verba")) {
        for (const decide of opcoes("decide")) {
          for (const quando of opcoes("quando")) {
            const escolhas = { uso, idade, verba, decide, quando };
            // Metade das combinações com o e-mail preenchido, metade com o e-mail pulado: o resultado não muda.
            const email: string | true = conferidas % 2 === 0 ? true : "";
            const a = andar(ATACADO, { escolhas, campos: { nome: true, zap: true, email } });
            assert.equal(a.tipo, "fim");
            if (a.tipo !== "fim") continue;
            const obtido = a.no.result === "qualificado" ? a.no.tag : a.no.name;
            assert.equal(obtido, esperado(escolhas), JSON.stringify(escolhas));
            assert.equal(a.trilha.includes("zap"), a.no.result === "qualificado", "só quem passa chega no WhatsApp");
            assert.equal(a.trilha.includes("email"), a.no.result === "qualificado", "só quem passa chega no e-mail");
            conferidas += 1;
          }
        }
      }
    }
  }
  assert.equal(conferidas, 5 * 4 * 4 * 3 * 3);
});

test("atacado: com o e-mail ou pulando o e-mail o lead é o mesmo; só a linha do resumo muda", () => {
  const preencheu = conversar(ATACADO, QUENTE);
  const pulou = conversar(ATACADO, { ...QUENTE, campos: { ...QUENTE.campos, email: "" } });
  assert.deepEqual(pulou.pedidos, preencheu.pedidos);
  assert.equal(pulou.pedidos[pulou.pedidos.length - 1], "email");
  if (preencheu.fim.tipo !== "fim" || pulou.fim.tipo !== "fim") throw new Error("não chegou no fim");
  assert.equal(preencheu.fim.no.id, "fim_quente");
  assert.equal(pulou.fim.no.id, "fim_quente");
  assert.deepEqual(pulou.fim.trilha, preencheu.fim.trilha);

  const comEmail = montarResumo(ATACADO, preencheu.fim.trilha, preencheu.dadas, preencheu.fim.no, null);
  const semEmail = montarResumo(ATACADO, pulou.fim.trilha, pulou.dadas, pulou.fim.no, null);
  assert.ok(comEmail.texto.endsWith("Quando: Essa semana\nE-mail: marina@loja-exemplo.com.br\nCódigo AT-Q"));
  assert.ok(semEmail.texto.endsWith("Quando: Essa semana\nCódigo AT-Q"));
  assert.equal(semEmail.linhas.some((l) => l.rotulo === "E-mail"), false);

  // Sem resposta no e-mail a conversa espera nele; e não dá para pular o WhatsApp.
  const esperando = andar(ATACADO, { escolhas: QUENTE.escolhas, campos: { nome: "Marina", zap: "+5511900000000" } });
  assert.equal(esperando.tipo === "aguardando" && esperando.no.id, "email");
  const semZap = andar(ATACADO, { escolhas: QUENTE.escolhas, campos: { ...QUENTE.campos, zap: "" } });
  assert.equal(semZap.tipo === "aguardando" && semZap.no.id, "zap");
});

test("atacado: o resumo no formato do índice, com nome, contexto e código", () => {
  const { fim, dadas } = conversar(ATACADO, { ...QUENTE, campos: { ...QUENTE.campos, nome: "Marina" } });
  assert.equal(fim.tipo, "fim");
  if (fim.tipo !== "fim") return;

  const resumo = montarResumo(ATACADO, fim.trilha, dadas, fim.no, "Kit Verão");
  assert.equal(
    resumo.texto,
    [
      "Oi! Meu nome é Marina. Vim pela página da loja.",
      "Pra quê: Tenho loja física",
      "Idade que mais sai: 1 a 8 anos",
      "Primeiro pedido: De R$ 1.000 a R$ 2.000",
      "Quem decide: Eu mesma",
      "Quando: Essa semana",
      "E-mail: marina@loja-exemplo.com.br",
      "Interesse: Kit Verão",
      "Código AT-Q",
    ].join("\n"),
  );
  assert.deepEqual(resumo.linhas.map((l) => l.rotulo), ["Nome", "Pra quê", "Idade que mais sai", "Primeiro pedido", "Quem decide", "Quando", "E-mail", "Interesse", "Código"]);

  // Sem contexto, a linha do interesse não existe.
  const semContexto = montarResumo(ATACADO, fim.trilha, dadas, fim.no, null);
  assert.equal(semContexto.texto.includes("Interesse"), false);
  assert.ok(semContexto.texto.endsWith("Quando: Essa semana\nE-mail: marina@loja-exemplo.com.br\nCódigo AT-Q"));

  // O chat chama pelo primeiro nome no fim.
  assert.ok(comNome(fim.no.text, "marina souza").startsWith("Pronto, Marina! Você está no perfil que a vendedora atende."));
});

test("atacado: quem sai morna leva o código AT-M no texto", () => {
  const { fim, dadas } = conversar(ATACADO, com({ quando: "mes" }));
  assert.equal(fim.tipo, "fim");
  if (fim.tipo !== "fim") return;
  const resumo = montarResumo(ATACADO, fim.trilha, dadas, fim.no, null);
  assert.ok(resumo.texto.startsWith("Oi! Meu nome é marina souza. Vim pela página da loja.\n"));
  assert.ok(resumo.texto.endsWith("Quando: Ainda este mês\nE-mail: marina@loja-exemplo.com.br\nCódigo AT-M"));
});

test("resumo sem nome: o modelo em branco não pergunta o nome", () => {
  const { fim, dadas, pedidos } = conversar(modelo("em-branco"), { escolhas: {}, campos: { zap: "+5511900000000" } });
  assert.deepEqual(pedidos, ["zap"]);
  assert.equal(fim.tipo, "fim");
  if (fim.tipo !== "fim") return;
  assert.equal(fim.no.result, "qualificado");
  assert.deepEqual(montarResumo(modelo("em-branco"), fim.trilha, dadas, fim.no, null), { linhas: [], texto: "Oi! Vim pela página da loja." });
  assert.equal(comNome(fim.no.text, null), "Pronto! Já anotei o seu contato.");
});

test("simples: nome, WhatsApp e e-mail que dá para pular, todo mundo qualificado, sem etiqueta", () => {
  const { fim, dadas, pedidos } = conversar(modelo("simples"), { escolhas: {}, campos: { nome: "Ana", zap: "+5511900000000", email: "" } });
  assert.deepEqual(pedidos, ["nome", "zap", "email"]);
  assert.equal(fim.tipo, "fim");
  if (fim.tipo !== "fim") return;
  assert.deepEqual([fim.no.result, fim.no.tag, fim.no.code], ["qualificado", undefined, undefined]);
  assert.deepEqual(montarResumo(modelo("simples"), fim.trilha, dadas, fim.no, "Kit Verão"), {
    linhas: [
      { rotulo: "Nome", valor: "Ana" },
      { rotulo: "Interesse", valor: "Kit Verão" },
    ],
    texto: "Oi! Meu nome é Ana. Vim pela página da loja.\nInteresse: Kit Verão",
  });
  assert.equal(comNome(fim.no.text, "Ana"), "Pronto, Ana! Já anotei o seu contato.");
  assert.equal(comNome(fim.no.text, null), "Pronto! Já anotei o seu contato.");

  // Quem informa o e-mail chega no mesmo fim, e o e-mail vai no resumo.
  const comEmail = conversar(modelo("simples"), { escolhas: {}, campos: { nome: "Ana", zap: "+5511900000000", email: "ana@loja-exemplo.com.br" } });
  if (comEmail.fim.tipo !== "fim") throw new Error("não chegou no fim");
  assert.equal(comEmail.fim.no.id, fim.no.id);
  assert.equal(
    montarResumo(modelo("simples"), comEmail.fim.trilha, comEmail.dadas, comEmail.fim.no, null).texto,
    "Oi! Meu nome é Ana. Vim pela página da loja.\nE-mail: ana@loja-exemplo.com.br",
  );
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/modelos.test.ts"` → FAIL: `Cannot find module './modelos'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/modelos.ts`:

```ts
import type { Aresta, ChatFlow, ChatNode } from "./tipos";

/**
 * Roteiros-modelo: de onde um chat novo começa ("Começar por um modelo", no painel).
 *
 * Todo modelo publica como está: passa em `pendenciasDoRoteiro` sem pendência nenhuma
 * (`modelos.test.ts`). Por isso nenhum `fim` de modelo traz botão de saída (`exit`): o
 * endereço seria vazio. A loja acrescenta o botão no editor.
 *
 * Quem cria um chat a partir daqui COPIA o roteiro (o JSON vai para o banco): estes
 * objetos são compartilhados e não podem ser alterados.
 */

export type ChaveDoModelo = "pre-atendimento-atacado" | "simples" | "em-branco";

export type ModeloDeRoteiro = {
  chave: ChaveDoModelo;
  nome: string;
  descricao: string;
  /** O que o modelo faz, em linhas curtas, para o cartão da lista de modelos. */
  passos: string[];
  roteiro: ChatFlow;
};

const liga = (from: string, out: string, to: string): Aresta => ({ from, out, to });
/** Todas as opções listadas levam ao mesmo nó. */
const seguem = (from: string, opcoes: string[], to: string): Aresta[] => opcoes.map((o) => liga(from, o, to));

/** A segunda chave do lead, logo depois do WhatsApp. Dá para pular: quem não informa continua sendo lead. */
const PEDE_EMAIL = "E o seu e-mail? Ajuda a gente a achar o seu cadastro quando você fechar o pedido.";

const PASSOU =
  "Pronto, {nome}! Você está no perfil que a vendedora atende. Vou abrir o WhatsApp dela com o seu resumo já escrito: lá é só tocar em enviar.";

/**
 * Pré-atendimento de atacado: cinco perguntas antes da vendedora. Três respostas param a
 * conversa (família, verba abaixo do mínimo, só pesquisando) ANTES do campo do WhatsApp.
 * Quem passa dá o WhatsApp e, logo depois, o e-mail, num campo que dá para pular.
 * Quem passa é quente quando pede essa semana e tem verba (a partir de R$ 1.000) ou loja
 * física; nos outros casos, morna.
 */
const ATACADO_NOS: ChatNode[] = [
  { id: "oi", type: "mensagem", text: "Oi! Que bom que você veio." },
  {
    id: "nome",
    type: "campo",
    field: "nome",
    text: "Antes de te passar pra vendedora, vou te fazer umas perguntas rapidinhas. Como posso te chamar?",
    label: "Nome",
  },
  {
    id: "uso",
    type: "pergunta",
    text: "Você compra pra quê?",
    label: "Pra quê",
    options: [
      { id: "casa", text: "Revender em casa ou de porta em porta" },
      { id: "loja", text: "Tenho loja física" },
      { id: "internet", text: "Vendo pela internet" },
      { id: "comecar", text: "Quero começar a revender" },
      { id: "familia", text: "É pra minha família" },
    ],
  },
  {
    id: "idade",
    type: "pergunta",
    text: "Que idade sai mais aí?",
    label: "Idade que mais sai",
    options: [
      { id: "bebe", text: "Bebê, até 2 anos" },
      { id: "de1a8", text: "1 a 8 anos" },
      { id: "de10a16", text: "10 a 16 anos" },
      { id: "tudo", text: "De tudo um pouco" },
    ],
  },
  {
    id: "verba",
    type: "pergunta",
    text: "Quanto você separou pro primeiro pedido?",
    label: "Primeiro pedido",
    options: [
      { id: "ate500", text: "Menos de R$ 500" },
      { id: "de500", text: "De R$ 500 a R$ 1.000" },
      { id: "de1000", text: "De R$ 1.000 a R$ 2.000" },
      { id: "mais2000", text: "Mais de R$ 2.000" },
    ],
  },
  {
    id: "decide",
    type: "pergunta",
    text: "Quem decide essa compra?",
    label: "Quem decide",
    options: [
      { id: "eu", text: "Eu mesma" },
      { id: "junto", text: "Eu e mais alguém" },
      { id: "outra", text: "Tô vendo pra outra pessoa" },
    ],
  },
  {
    id: "quando",
    type: "pergunta",
    text: "Quando você quer fazer o pedido?",
    label: "Quando",
    options: [
      { id: "semana", text: "Essa semana" },
      { id: "mes", text: "Ainda este mês" },
      { id: "pesquisa", text: "Só tô pesquisando" },
    ],
  },
  {
    id: "zap",
    type: "campo",
    field: "whatsapp",
    text: "Agora me passa o seu WhatsApp com DDD, que a vendedora te chama por lá.",
    label: "WhatsApp",
  },
  { id: "email", type: "campo", field: "email", text: PEDE_EMAIL, label: "E-mail", opcional: true },
  {
    id: "regra",
    type: "se",
    when: {
      all: [
        { any: [{ node: "quando", in: ["semana"] }] },
        {
          any: [
            { node: "verba", in: ["de1000", "mais2000"] },
            { node: "uso", in: ["loja"] },
          ],
        },
      ],
    },
  },
  { id: "fim_quente", type: "fim", result: "qualificado", name: "Lead quente", text: PASSOU, tag: "quente", code: "AT-Q" },
  { id: "fim_morna", type: "fim", result: "qualificado", name: "Lead morno", text: PASSOU, tag: "morna", code: "AT-M" },
  {
    id: "fim_familia",
    type: "fim",
    result: "desqualificado",
    name: "Só pra família",
    text: "Por aqui o atendimento é só pra quem compra pra revender. Valeu por passar aqui!",
  },
  {
    id: "fim_verba",
    type: "fim",
    result: "desqualificado",
    name: "Verba abaixo do mínimo",
    text: "O atendimento com a vendedora é pra pedidos acima do mínimo. Quando for fazer um pedido maior, é só voltar aqui.",
  },
  {
    id: "fim_pesquisa",
    type: "fim",
    result: "desqualificado",
    name: "Só pesquisando",
    text: "Tranquilo, sem pressa. Quando decidir fazer o pedido, é só voltar aqui.",
  },
];

const ATACADO_ARESTAS: Aresta[] = [
  liga("oi", "next", "nome"),
  liga("nome", "next", "uso"),
  ...seguem("uso", ["casa", "loja", "internet", "comecar"], "idade"),
  liga("uso", "familia", "fim_familia"),
  ...seguem("idade", ["bebe", "de1a8", "de10a16", "tudo"], "verba"),
  liga("verba", "ate500", "fim_verba"),
  ...seguem("verba", ["de500", "de1000", "mais2000"], "decide"),
  ...seguem("decide", ["eu", "junto", "outra"], "quando"),
  ...seguem("quando", ["semana", "mes"], "zap"),
  liga("quando", "pesquisa", "fim_pesquisa"),
  liga("zap", "next", "email"),
  liga("email", "next", "regra"),
  liga("regra", "sim", "fim_quente"),
  liga("regra", "nao", "fim_morna"),
];

export const MODELOS: readonly ModeloDeRoteiro[] = [
  {
    chave: "pre-atendimento-atacado",
    nome: "Pré-atendimento atacado",
    descricao: "Cinco perguntas antes da vendedora. Só quem revende e tem verba chega nela.",
    passos: [
      "Pede o nome",
      "Pra quê compra · quem compra pra família para aqui",
      "Idade que mais sai",
      "Verba do primeiro pedido · abaixo do mínimo para aqui",
      "Quem decide",
      "Quando quer pedir · só pesquisando para aqui",
      "Pede o WhatsApp e o e-mail · o e-mail dá para pular",
      "Abre a conversa com a vendedora",
    ],
    roteiro: { v: 1, start: "oi", nodes: ATACADO_NOS, edges: ATACADO_ARESTAS },
  },
  {
    chave: "simples",
    nome: "Simples: nome e WhatsApp",
    descricao: "Sem perguntas. Todo mundo que deixa o número é lead qualificado. Bom para começar a medir os anúncios hoje.",
    passos: ["Pede o nome", "Pede o WhatsApp e o e-mail · o e-mail dá para pular", "Abre o WhatsApp da loja ou o grupo"],
    roteiro: {
      v: 1,
      start: "oi",
      nodes: [
        { id: "oi", type: "mensagem", text: "Oi! Que bom que você veio." },
        { id: "nome", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
        { id: "zap", type: "campo", field: "whatsapp", text: "Me passa o seu WhatsApp com DDD?", label: "WhatsApp" },
        { id: "email", type: "campo", field: "email", text: PEDE_EMAIL, label: "E-mail", opcional: true },
        { id: "fim_contato", type: "fim", result: "qualificado", name: "Deixou o contato", text: "Pronto, {nome}! Já anotei o seu contato." },
      ],
      edges: [liga("oi", "next", "nome"), liga("nome", "next", "zap"), liga("zap", "next", "email"), liga("email", "next", "fim_contato")],
    },
  },
  {
    chave: "em-branco",
    nome: "Em branco",
    descricao: "Monte do zero: mensagens, perguntas com opções e campos, com quantos finais você quiser.",
    passos: ["Mensagens, perguntas com opções e campos", "Quantos finais você quiser", "Cada final é qualificado ou desqualificado"],
    roteiro: {
      v: 1,
      start: "oi",
      nodes: [
        { id: "oi", type: "mensagem", text: "Oi! Que bom que você veio." },
        { id: "zap", type: "campo", field: "whatsapp", text: "Me passa o seu WhatsApp com DDD?", label: "WhatsApp" },
        { id: "fim_contato", type: "fim", result: "qualificado", name: "Deixou o contato", text: "Pronto! Já anotei o seu contato." },
      ],
      edges: [liga("oi", "next", "zap"), liga("zap", "next", "fim_contato")],
    },
  },
];
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS (14 testes).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/modelos.ts apps/web/src/lib/chat/modelos.test.ts`; `git commit -m "feat(chat): flow templates with the wholesale pre-sales rules under test"`.

### Task 8: Sites autorizados (`dominios.ts`)

**Files:** Create `apps/web/src/lib/chat/dominios.ts`. Test: `apps/web/src/lib/chat/dominios.test.ts`.

**Interfaces:**
- Consumes: `isFirstPartyHost(hostname: string): boolean` de `@/lib/custom-domains/host` (puro, roda no middleware Edge; já entra em pacote de cliente por `custom-domains/hostname.ts`).
- Produces: `normalizarDominio(bruto: string): string | null`; `ancestraisDoChat(dominios: readonly string[]): string[]`; `origemAutorizada(origin: string, dominios: readonly string[]): boolean`.

Decisões:

- **"Host do Girumo" é o que `isFirstPartyHost` diz:** `girumo.com.br`, `hubflow.com.br`, `vercel.app` (os previews) e os subdomínios deles, mais `localhost` e IP. É a mesma fronteira do middleware e do domínio próprio do lojista. Consequência: site de lojista hospedado em `*.vercel.app` não pode ser autorizado (ver "Decisões para conferir", no fim).
- **Mesma limpeza de `custom-domains/hostname.ts`** (esquema, caminho, porta e ponto final fora; rótulo só com letra, número e hífen; final só de letras ou punycode). Domínio com acento precisa vir em punycode. Diferente de lá, aqui a raiz (`loja.com.br`) é aceita: o chat roda no site principal da loja.
- **`ancestraisDoChat` normaliza de novo cada item.** O valor vai para o cabeçalho `Content-Security-Policy` do documento (PR 4): nada que não seja domínio limpo chega lá, mesmo que o banco tenha lixo.
- **`origemAutorizada` é comparação exata** com a lista de `ancestraisDoChat`: `http`, porta, barra no fim, maiúscula e subdomínio não listado ficam de fora. É o mesmo conjunto que o `frame-ancestors` libera.

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/dominios.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { ancestraisDoChat, normalizarDominio, origemAutorizada } from "./dominios";

test("normalizarDominio: aceita a URL colada e devolve só o host, em minúsculas", () => {
  assert.equal(normalizarDominio("https://www.loja-exemplo.com.br/pagina"), "www.loja-exemplo.com.br");
  assert.equal(normalizarDominio("loja-exemplo.com.br"), "loja-exemplo.com.br");
  assert.equal(normalizarDominio("  HTTP://Loja-Exemplo.com.br:8080/kits?utm_source=x#topo "), "loja-exemplo.com.br");
  assert.equal(normalizarDominio("loja-exemplo.com.br."), "loja-exemplo.com.br");
  assert.equal(normalizarDominio("atendimento.loja-exemplo.com.br"), "atendimento.loja-exemplo.com.br");
  assert.equal(normalizarDominio("xn--loja-exemplo-x9a.com.br"), "xn--loja-exemplo-x9a.com.br");
  assert.equal(normalizarDominio("lojaexemplo.shop"), "lojaexemplo.shop");
});

test("normalizarDominio: recusa vazio, IP, localhost e host sem ponto", () => {
  for (const ruim of ["", "   ", "https://", "localhost", "http://localhost:3000", "127.0.0.1", "http://192.168.0.10:3000/x", "[::1]", "http://[::1]:3000", "loja", "loja.localhost"]) {
    assert.equal(normalizarDominio(ruim), null, JSON.stringify(ruim));
  }
});

test("normalizarDominio: recusa todo host do Girumo, e só eles", () => {
  for (const nosso of ["girumo.com.br", "www.girumo.com.br", "https://app.girumo.com.br/painel", "hubflow.com.br", "app.hubflow.com.br", "girumo-git-main.vercel.app"]) {
    assert.equal(normalizarDominio(nosso), null, nosso);
  }
  assert.equal(normalizarDominio("minhagirumo.com.br"), "minhagirumo.com.br");
  assert.equal(normalizarDominio("girumo.com.br.loja-exemplo.com.br"), "girumo.com.br.loja-exemplo.com.br");
});

test("normalizarDominio: recusa o que não é domínio limpo (nada disso pode chegar no cabeçalho da CSP)", () => {
  const ruins = [
    "loja..com.br",
    "-loja.com.br",
    "loja-.com.br",
    "loja_exemplo.com.br",
    "*.loja-exemplo.com.br",
    "loja-exemplo.c0m",
    "lojação.com.br",
    "loja-exemplo.com.br; script-src *",
    "loja-exemplo.com.br 'unsafe-inline'",
    "loja-exemplo.com.br\nx-outro: 1",
    "https://www.girumo.com.br@loja-exemplo.com.br",
    "usuario:senha@loja-exemplo.com.br",
    `${"a".repeat(64)}.com.br`,
    `${"a.".repeat(130)}com.br`,
  ];
  for (const ruim of ruins) assert.equal(normalizarDominio(ruim), null, JSON.stringify(ruim));
});

test("ancestraisDoChat: https e o par com e sem www, sem repetir", () => {
  assert.deepEqual(ancestraisDoChat(["loja-exemplo.com.br"]), ["https://loja-exemplo.com.br", "https://www.loja-exemplo.com.br"]);
  assert.deepEqual(ancestraisDoChat(["www.loja-exemplo.com.br"]), ["https://www.loja-exemplo.com.br", "https://loja-exemplo.com.br"]);
  assert.deepEqual(ancestraisDoChat(["loja-exemplo.com.br", "www.loja-exemplo.com.br", "outra-loja.com.br"]), [
    "https://loja-exemplo.com.br",
    "https://www.loja-exemplo.com.br",
    "https://outra-loja.com.br",
    "https://www.outra-loja.com.br",
  ]);
  assert.deepEqual(ancestraisDoChat([]), []);
});

test("ancestraisDoChat: o que não é domínio limpo fica de fora, mesmo vindo do banco", () => {
  const sujos = ["loja-exemplo.com.br; script-src *", "app.girumo.com.br", "", "localhost", "https://outra-loja.com.br/pagina"];
  const origens = ancestraisDoChat(sujos);
  assert.deepEqual(origens, ["https://outra-loja.com.br", "https://www.outra-loja.com.br"]);
  for (const o of origens) assert.match(o, /^https:\/\/[a-z0-9.-]+$/);
  // `www.br` não tem par sem www (`br` não é domínio).
  assert.deepEqual(ancestraisDoChat(["www.br"]), ["https://www.br"]);
});

test("origemAutorizada: a origem inteira, com https e sem porta", () => {
  const dominios = ["loja-exemplo.com.br"];
  assert.equal(origemAutorizada("https://loja-exemplo.com.br", dominios), true);
  assert.equal(origemAutorizada("https://www.loja-exemplo.com.br", dominios), true);
  const fora = [
    "http://loja-exemplo.com.br",
    "https://loja-exemplo.com.br:8443",
    "https://loja-exemplo.com.br/",
    "https://LOJA-EXEMPLO.com.br",
    "https://outra.loja-exemplo.com.br",
    "https://loja-exemplo.com.br.site-falso.test",
    "https://site-falso.test",
    "loja-exemplo.com.br",
    "null",
    "",
  ];
  for (const origem of fora) assert.equal(origemAutorizada(origem, dominios), false, JSON.stringify(origem));
  assert.equal(origemAutorizada("https://loja-exemplo.com.br", []), false);
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/dominios.test.ts"` → FAIL: `Cannot find module './dominios'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/dominios.ts`:

```ts
import { isFirstPartyHost } from "@/lib/custom-domains/host";

/**
 * Sites autorizados de um chat (`chat_flows.allowed_domains`): só neles o iframe do chat abre.
 * PURO: o painel normaliza o que o lojista digita, o servidor monta o `frame-ancestors` do
 * documento e confere a origem que a conversa informa.
 */

// As mesmas regras de `lib/custom-domains/hostname.ts`. Sem lookbehind: o Safari antigo não parseia.
const ROTULO_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
// Final só de letras (ou punycode): IP nunca passa.
const FINAL_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * `https://www.loja.com.br/pagina` → `www.loja.com.br`: minúsculo, sem esquema, porta, caminho
 * nem ponto final. `null` para IP, `localhost`, host sem ponto, caractere fora de letra, número
 * e hífen, e qualquer host do Girumo. O que sai daqui é seguro para ir num cabeçalho.
 */
export function normalizarDominio(bruto: string): string | null {
  const host = bruto
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .split(/[/?#]/, 1)[0]
    .split(":", 1)[0]
    .replace(/\.$/, "");
  if (!host || host.length > 253) return null;
  const rotulos = host.split(".");
  if (rotulos.length < 2) return null;
  if (!rotulos.every((r) => ROTULO_RE.test(r)) || !FINAL_RE.test(rotulos[rotulos.length - 1])) return null;
  if (isFirstPartyHost(host)) return null;
  return host;
}

/**
 * As origens do `frame-ancestors`: por domínio, `https://<d>` e o par com/sem `www.`.
 * Cada item passa de novo por `normalizarDominio`: o que não for domínio limpo fica de fora,
 * mesmo vindo do banco. Lista vazia = `frame-ancestors 'none'` (quem monta a CSP decide).
 */
export function ancestraisDoChat(dominios: readonly string[]): string[] {
  const origens: string[] = [];
  for (const bruto of dominios) {
    const dominio = normalizarDominio(bruto);
    if (!dominio) continue;
    const par = normalizarDominio(dominio.indexOf("www.") === 0 ? dominio.slice(4) : `www.${dominio}`);
    for (const host of [dominio, par]) {
      if (host && origens.indexOf(`https://${host}`) < 0) origens.push(`https://${host}`);
    }
  }
  return origens;
}

/** A origem (`https://loja.com.br`, como o navegador escreve) é de um site autorizado? Comparação exata. */
export function origemAutorizada(origin: string, dominios: readonly string[]): boolean {
  return ancestraisDoChat(dominios).indexOf(origin) >= 0;
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS (7 testes).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/dominios.ts apps/web/src/lib/chat/dominios.test.ts`; `git commit -m "feat(chat): allowed sites normalization and frame-ancestors origins"`.

### Task 9: O par de links do WhatsApp (`whatsappSendLinks`)

**Files:** Modify `apps/web/src/lib/links/deep-link.ts`. Test: `apps/web/src/lib/links/deep-link.test.ts` (já existe; é de asserções soltas, sem `test()`, e termina num `console.log`).

**Interfaces:**
- Consumes: nada novo. O arquivo já tem `whatsappDeepLink` (convite de grupo) e `isMobileUa`, que continuam como estão.
- Produces: `whatsappSendLinks(numero: string, texto: string): { https: string; deep: string } | null`.

É a receita do deep link dos grupos (`lib/campaigns/entry-page.ts`: tenta o esquema, cai no `https` em 1200 ms, botão sempre visível), trocando o convite pelo número. Esta task entrega só o par de endereços; quem navega é o PR 5/6 (`abrir-whatsapp.ts`) e quem decide mandar o `deep` é o PR 3 (`ajustes.deepLink`).

- `numero`: dígitos, 10 a 15, com ou sem `+` (e espaço nas pontas). Máscara, letra ou tamanho fora disso → `null`. Quem guarda o número (`ajustes.destino.numero`) já guarda neste formato (Task 2).
- `texto` passa por `encodeURIComponent`. Metade de emoji solta faria o `encodeURIComponent` lançar `URIError`; ela vira `U+FFFD` antes. O `montarResumo` já não corta emoji ao meio (Task 6); esta é a segunda rede, para qualquer outro texto.

- [ ] **Step 1: Teste que falha** — em `apps/web/src/lib/links/deep-link.test.ts`, acrescentar `whatsappSendLinks` ao import (depois de `whatsappDeepLink`):

```ts
import {
  REMEMBER_MAX_AGE_S,
  inviteCode,
  isMobileUa,
  readCookie,
  rememberCookieHeader,
  rememberCookieName,
  whatsappDeepLink,
  whatsappSendLinks,
} from "./deep-link";
```

e, logo antes da última linha (`console.log("deep-link.test ok");`), o bloco:

```ts
// Conversa com um número (chat do site): o par https/deep com o mesmo número e o mesmo texto.
const RESUMO = "Oi! Meu nome é Ana. Vim pela página da loja.\nPra quê: Tenho loja física\nCódigo AT-Q";
const par = whatsappSendLinks("+5511900000000", RESUMO);
assert.deepEqual(par, {
  https: "https://wa.me/5511900000000?text=Oi!%20Meu%20nome%20%C3%A9%20Ana.%20Vim%20pela%20p%C3%A1gina%20da%20loja.%0APra%20qu%C3%AA%3A%20Tenho%20loja%20f%C3%ADsica%0AC%C3%B3digo%20AT-Q",
  deep: "whatsapp://send?phone=5511900000000&text=Oi!%20Meu%20nome%20%C3%A9%20Ana.%20Vim%20pela%20p%C3%A1gina%20da%20loja.%0APra%20qu%C3%AA%3A%20Tenho%20loja%20f%C3%ADsica%0AC%C3%B3digo%20AT-Q",
});
assert.equal(new URL(par!.https).searchParams.get("text"), RESUMO);
assert.equal(new URL(par!.deep).searchParams.get("phone"), "5511900000000");
assert.equal(new URL(par!.deep).searchParams.get("text"), RESUMO);
// Com ou sem +, de 10 a 15 dígitos; o texto pode ser vazio.
assert.deepEqual(whatsappSendLinks("5511900000000", ""), { https: "https://wa.me/5511900000000?text=", deep: "whatsapp://send?phone=5511900000000&text=" });
assert.equal(whatsappSendLinks(" +5511900000000 ", "oi")?.https, "https://wa.me/5511900000000?text=oi");
assert.ok(whatsappSendLinks("1130000000", "oi"));
assert.ok(whatsappSendLinks("123456789012345", "oi"));
// Fora do formato não vira link: máscara, letras, curto, longo, dois +, vazio.
for (const ruim of ["(11) 90000-0000", "11 90000-0000", "55119abc00000", "119000000", "1234567890123456", "++5511900000000", "5511900000000&text=x", ""]) {
  assert.equal(whatsappSendLinks(ruim, "oi"), null, ruim);
}
// O texto não escapa do parâmetro: & e # vão codificados.
assert.equal(whatsappSendLinks("5511900000000", "a&phone=1#x")?.deep, "whatsapp://send?phone=5511900000000&text=a%26phone%3D1%23x");
// Emoji inteiro passa; metade de emoji (texto cortado no meio) não derruba o link.
assert.equal(whatsappSendLinks("5511900000000", "oi 😀")?.https, "https://wa.me/5511900000000?text=oi%20%F0%9F%98%80");
assert.equal(whatsappSendLinks("5511900000000", "oi \uD83D")?.https, "https://wa.me/5511900000000?text=oi%20%EF%BF%BD");
assert.equal(whatsappSendLinks("5511900000000", "\uDE00 oi")?.https, "https://wa.me/5511900000000?text=%EF%BF%BD%20oi");
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/links/deep-link.test.ts"` → FAIL: `TypeError: (0 , import_deep_link.whatsappSendLinks) is not a function`.

- [ ] **Step 3: Implementar** — em `apps/web/src/lib/links/deep-link.ts`, entre `whatsappDeepLink` e o comentário `/** Só celular tenta o esquema: … */` de `isMobileUa`:

```ts
/**
 * Conversa com um número, com o texto já escrito: o destino do chat do site depois do fim
 * qualificado. O mesmo par do convite de grupo: `https` (wa.me) é o link que sempre funciona
 * e fica no botão; `deep` abre o app direto no celular, e quem navega para ele é a página.
 *
 * `numero`: só dígitos, 10 a 15, com ou sem `+` na frente. Fora disso → `null`.
 */
export function whatsappSendLinks(numero: string, texto: string): { https: string; deep: string } | null {
  const digitos = numero.trim().replace(/^\+/, "");
  if (!/^\d{10,15}$/.test(digitos)) return null;
  // Metade de emoji solta (texto cortado no meio do par) faz o encodeURIComponent lançar: vira U+FFFD.
  const inteiro = texto.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (par) => (par.length === 2 ? par : "\uFFFD"));
  const codificado = encodeURIComponent(inteiro);
  return {
    https: `https://wa.me/${digitos}?text=${codificado}`,
    deep: `whatsapp://send?phone=${digitos}&text=${codificado}`,
  };
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS (1 teste; a saída traz `deep-link.test ok`).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/links/deep-link.ts apps/web/src/lib/links/deep-link.test.ts`; `git commit -m "feat(links): WhatsApp send links (https and deep link) for a phone number"`.

### Task 10: Trava do pacote do navegador (`navegador.test.ts`)

**Files:** Create `apps/web/src/lib/chat/navegador.test.ts`.

**Interfaces:**
- Consumes: os fontes de `tipos.ts`, `motor.ts`, `campos.ts`, `resumo.ts`, `dominios.ts`, `schema.ts`, `validar.ts` (lidos como texto), `src/lib/pages/phone.ts` e `src/lib/custom-domains/host.ts`.
- Produces: a lista `DO_NAVEGADOR` dentro do teste. Os PRs 4 a 6 acrescentam nela os arquivos de `lib/chat` que o pacote passar a importar (os de `widget/` têm teste próprio).

Esta task não tem "ver falhar" por falta de módulo: o teste nasce verde, porque trava uma propriedade que o código das Tasks 1 a 8 já tem. A prova de que ele pega o erro é o Step 2.

- [ ] **Step 1: O teste** — `apps/web/src/lib/chat/navegador.test.ts`:

```ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * O pacote do navegador (`/chat/c.js` e `/chat/w.js`) importa estes arquivos de `lib/chat`.
 * Um import errado aqui leva zod, `server-only` ou código de servidor para a página do
 * cliente, e o pacote tem teto de tamanho. O teste lê os fontes: não depende do empacotador.
 */
const PASTA = dirname(fileURLToPath(import.meta.url));
const DO_NAVEGADOR = ["tipos.ts", "motor.ts", "campos.ts", "resumo.ts", "dominios.ts"];
/** De fora de `lib/chat` só entram estes dois, e eles não importam nada. */
const DE_FORA = ["@/lib/pages/phone", "@/lib/custom-domains/host"];

function importsDe(fonte: string): string[] {
  const achados: string[] = [];
  const re = /\bfrom\s+["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']|\brequire\(\s*["']([^"']+)["']/g;
  for (let m = re.exec(fonte); m; m = re.exec(fonte)) achados.push(m[1] ?? m[2] ?? m[3]);
  return achados;
}

const ler = (arquivo: string): string => readFileSync(join(PASTA, arquivo), "utf8");

test("os arquivos do navegador só importam uns aos outros e os dois puros de fora", () => {
  const permitidos = [...DO_NAVEGADOR.map((a) => `./${a.replace(/\.ts$/, "")}`), ...DE_FORA];
  for (const arquivo of DO_NAVEGADOR) {
    for (const origem of importsDe(ler(arquivo))) {
      assert.ok(permitidos.includes(origem), `${arquivo} importa ${origem}`);
    }
  }
});

test("nenhum deles cita zod, server-only ou módulo do Node", () => {
  for (const arquivo of DO_NAVEGADOR) {
    const origens = importsDe(ler(arquivo));
    assert.equal(origens.some((o) => o === "zod" || o === "server-only" || o.startsWith("node:")), false, arquivo);
    assert.equal(origens.includes("./schema") || origens.includes("./validar"), false, `${arquivo} puxaria o zod`);
  }
});

test("os dois de fora não importam nada: a cadeia acaba neles", () => {
  for (const origem of DE_FORA) {
    const fonte = readFileSync(join(process.cwd(), "src", `${origem.slice(2)}.ts`), "utf8");
    assert.deepEqual(importsDe(fonte), [], origem);
  }
});

test("schema.ts e validar.ts ficam no servidor e no painel: um importa zod, o outro importa o schema", () => {
  assert.ok(importsDe(ler("schema.ts")).includes("zod"));
  assert.ok(importsDe(ler("validar.ts")).includes("./schema"));
});
```

- [ ] **Step 2: Provar que a trava pega** — acrescentar na primeira linha de `apps/web/src/lib/chat/motor.ts` o texto `import { z } from "zod";` e rodar `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/navegador.test.ts"` → FAIL: `motor.ts importa zod`. Desfazer com `git checkout -- apps/web/src/lib/chat/motor.ts` e conferir `git status --short` (só o teste novo).
- [ ] **Step 3: Rodar e ver passar** — o mesmo comando → PASS (4 testes).
- [ ] **Step 4: Commit** — `git add apps/web/src/lib/chat/navegador.test.ts`; `git commit -m "test(chat): keep zod and server code out of the browser bundle files"`.

### Task 11: Gate, PR e fechamento

Sem rota e sem tela: nada em `apps/web/system/API_CONTRACTS.md` nem em `apps/web/system/NEXT.md`. Sem migração: nenhum job de banco muda. O índice não pede revisão de segurança dedicada para este PR (é para os PRs 1, 3, 4 e 6); a revisão normal confere o "Review Focus deste PR".

- [ ] **Step 1: Verificação do índice** (raiz do worktree, PowerShell):

```powershell
npm --workspace apps/web test
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json
npm --workspace apps/web run lint
```

Expected: tudo verde. Na saída do `test`, os arquivos deste PR somam 94 testes: `tipos` 3, `schema` 17, `motor` 16, `campos` 6, `validar` 17, `resumo` 9, `modelos` 14, `dominios` 7, `navegador` 4 e `deep-link` 1. O `chat:check` do índice só existe do PR 4 em diante. O lint não aceita `any` explícito: os testes deste plano não usam.

- [ ] **Step 2: Gate local e defasagem**

```powershell
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1
git fetch origin main
git log HEAD..origin/main --oneline
```

Expected: o script termina sem erro (ENOSPC no build: o CI valida); o `git log` não lista nada. Se listar, `git rebase origin/main` e repetir o Step 1. Se `main` já tiver mexido em `apps/web/src/lib/links/deep-link.ts`, manter o que veio de `main` e reaplicar a Task 9 por cima.

- [ ] **Step 3: Abrir o PR**

```powershell
git push -u origin feat/chat-pr2-nucleo
gh pr create --base main --title "feat(chat): pure core for the site chat (chat do site PR 2)" --body-file pr-body.md
```

`pr-body.md` (fora do repo, ou apagado depois; não commitar), com a linha de atribuição padrão da sessão no fim:

```markdown
## O que é

Núcleo puro do Chat do site (fase 1, PR 2 de 10). Sem rota, sem tela, sem migração.

- `lib/chat/tipos.ts`: os tipos do roteiro (grafo), respostas, aparência, ajustes e do bloco de dados do documento.
- `lib/chat/schema.ts`: forma estrita (zod) do roteiro, da aparência e dos ajustes, com padrão em todo campo, e os limites de publicação.
- `lib/chat/motor.ts`: `andar()`, o mesmo código no navegador e no servidor. Campo `opcional` pode ser pulado; o do WhatsApp nunca.
- `lib/chat/campos.ts`: validação de nome, WhatsApp, e-mail e texto livre.
- `lib/chat/validar.ts`: as pendências que barram o "Publicar" (ciclo, saída solta, caminho qualificado sem WhatsApp, regra órfã, limites), todas em busca linear no grafo.
- `lib/chat/resumo.ts`: as linhas e o texto que vão para o WhatsApp da vendedora.
- `lib/chat/modelos.ts`: três roteiros-modelo; o de atacado tem as regras cobertas por teste (720 combinações de resposta). O de atacado e o simples pedem o e-mail depois do WhatsApp, num campo que dá para pular.
- `lib/chat/dominios.ts`: sites autorizados e as origens do `frame-ancestors`.
- `lib/links/deep-link.ts`: `whatsappSendLinks` (par `https`/`whatsapp://` para um número).

## Por quê

Os PRs 3 a 10 importam estes nomes. Spec: `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md`. Plano: `docs/superpowers/plans/2026-12-06-chat-do-site-pr2-nucleo.md`. Contrato: `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`.

## Como foi testado

- `npm --workspace apps/web test`: 94 testes novos (node:test), sem rede e sem banco.
- Os dois `tsc` e o lint.
- `navegador.test.ts` lê os fontes e falha se um arquivo do pacote do navegador importar zod, `server-only` ou `node:`.

Nada muda para quem usa o app: nenhum código de produção importa estes arquivos ainda.
```

- [ ] **Step 4: Revisão** — sobre `git diff origin/main...HEAD`, conferir os seis itens de "Review Focus deste PR" e mais: nenhum nome diferente do índice; nenhum dado da loja-piloto em código ou teste (só "Loja Exemplo", `loja-exemplo.com.br`, `+5511900000000`); `deep-link.ts` só ganhou a função nova.
- [ ] **Step 5: Mergear** — `gh pr checks <N>` verde (cascata de 401/500 em specs alheios do e2e é corrida no banco de dev: `gh run rerun <id> --failed`) → `gh pr merge <N> --squash --delete-branch` → `git worktree remove .claude/worktrees/chat-pr2-nucleo`.
- [ ] **Step 6: Quadro** — o card `chat-do-site` nasce no PR 1. Em prod: `select key, status, blocker from public.board_features where key = 'chat-do-site';`. Se existir, reescrever o `blocker` (o card segue `em_construcao`, sem `move_card`):

```sql
update public.board_features
   set blocker = 'Fase 1 em construção. Em main: PR 2 (núcleo puro, PR #<N>)<+ os outros já mergeados>. Faltam: <os PRs da série ainda abertos>.'
 where key = 'chat-do-site';
```

Se ainda não existir (o PR 1 não começou), não criar aqui: o plano do PR 1 cria o card e cita este PR no `blocker`.

- [ ] **Step 7: Encerrar** — sugerir ao Igor o registro da decisão: `rag insert "decisão: o roteiro do chat do site tem dois níveis de regra. roteiroSchema (forma, zod estrito, teto de até o dobro de LIMITES) deixa salvar rascunho incompleto; pendenciasDoRoteiro (grafo e LIMITES, buscas lineares) barra a publicação. O motor andar() é puro e roda no navegador e no servidor; o servidor refaz o caminho." --source decisao-2026-12-06`. Reportar "PRs que deixei abertos: nenhum" (ou o número e o motivo).


---

## Interface com os outros PRs

**Consome de `main`** (nenhum PR da série): `normalizeWhatsappBR` de `@/lib/pages/phone`, `isFirstPartyHost` de `@/lib/custom-domains/host` e o arquivo `apps/web/src/lib/links/deep-link.ts`, que ganha uma função e não perde nada.

**Entrega:**

| Nome | Arquivo | Quem consome |
|---|---|---|
| Os tipos do índice (`ChatFlow`, `ChatNode`, `Respostas`, `Andamento`, `Aparencia`, `Ajustes`, `Destino`, `Pendencia`, `Resumo`, `OrigemDaVisita`, `DadosDoChat` e os demais) | `chat/tipos.ts` | todos |
| `roteiroSchema`, `aparenciaSchema`, `ajustesSchema`, `APARENCIA_PADRAO`, `AJUSTES_PADRAO` | `chat/schema.ts` | PR 3 (ler o que veio do banco), PR 7 (`PATCH`), PR 9 (abas) |
| `LIMITES`, `LIMITES_DA_APARENCIA`, `LETRAS_DO_CHAT`, `ID_DO_ROTEIRO_RE`, `SAIDAS_RESERVADAS`, `bytesDoRoteiro` | `chat/schema.ts` | PR 8 (tamanho dos campos do editor, id de bloco novo), PR 9 |
| `ID_PUBLICO_RE` | `chat/schema.ts` | PR 3 e PR 4 (rotas), PR 7 |
| `andar`, `comNome`, `primeiroNome` | `chat/motor.ts` | PR 3 (`passo` e `concluir`), PR 5 (`c.js`), PR 8 (conversa de teste) |
| `validarCampo`, `TEXTO_DO_ERRO`, tipos `CampoValidado` e `MotivoDoCampo` | `chat/campos.ts` | PR 3, PR 5 |
| `pendenciasDoRoteiro`, `podePublicar` | `chat/validar.ts` | PR 7 (`GET /api/chat-do-site/[id]`), PR 8 (publicar e tela) |
| `montarResumo`, `TETO_DO_RESUMO` | `chat/resumo.ts` | PR 3 (`concluir`), PR 5 (cartão do resumo) |
| `MODELOS`, tipos `ModeloDeRoteiro` e `ChaveDoModelo` | `chat/modelos.ts` | PR 7 (criar por modelo) |
| `normalizarDominio`, `ancestraisDoChat`, `origemAutorizada` | `chat/dominios.ts` | PR 3 (política de acesso), PR 4 (CSP), PR 7 (gravar `dominios`), PR 9 (aba Instalar) |
| `whatsappSendLinks` | `links/deep-link.ts` | PR 3 (`concluir`) |

**O que quem consome precisa saber:**

- **`roteiroSchema` antes de `pendenciasDoRoteiro`.** A validação do grafo supõe a forma aprovada (ids únicos, opção fora de `next`/`sim`/`nao`). O PR 7 grava o rascunho se a forma passa, mesmo com pendência; o PR 8 só publica com `podePublicar`. A lista vem com os erros antes dos avisos.
- **O motor não confia no valor do campo.** O servidor (PR 3) passa cada campo da trilha por `validarCampo` e guarda o `valor` devolvido (o WhatsApp em E.164 com `+`). `montarResumo` recebe esses valores já normalizados e a `trilha` que o `andar` devolveu.
- **Campo que dá para pular.** `campos[id] === ""` é "pulou". O `andar` só deixa passar quando o nó tem `opcional: true`; em campo obrigatório devolve `aguardando` nele (é o `409 incompleto` do `concluir`, PR 3). `true` e texto não vazio passam como antes. O nó pulado entra na `trilha`: quem precisa separar pulado de preenchido olha o valor, não a trilha. Campo pulado não passa por `validarCampo` (ele devolveria `vazio`) e não vira linha em `montarResumo`. O PR 5 mostra `Pular` quando `no.opcional === true`. O PR 8 não oferece "Pode pular" em campo `whatsapp`: a forma recusa `opcional: true` nele.
- **Nó `email` nos modelos.** `pre-atendimento-atacado` e `simples` trazem o nó `email` (`field: "email"`, `opcional: true`) logo depois de `zap`. `em-branco` não traz.
- **O resumo nunca leva o WhatsApp da visita** e nunca passa de `TETO_DO_RESUMO`. `linhas` e `texto` dizem a mesma coisa: o que foi cortado sai dos dois.
- **`MODELOS[i].roteiro` é compartilhado.** O PR 7 copia antes de gravar ou editar (`JSON.parse(JSON.stringify(roteiro))`).
- **`ancestraisDoChat([])` devolve `[]`.** Chat sem site autorizado: o PR 4 usa `frame-ancestors 'none'`.
- **`origemAutorizada` recebe o cabeçalho `Origin` cru** e compara com a lista de `ancestraisDoChat`. Vazio, `null`, `http:` ou com porta: `false`.
- **`whatsappSendLinks` devolve `null`** com número fora do formato. O PR 3 decide o que responder nesse caso; o PR 8 barra a publicação com destino `whatsapp` sem número (não é pendência do roteiro).
- **O pacote do navegador não importa de `schema.ts` nem de `validar.ts`** (traz o zod junto). `LIMITES` e `ID_PUBLICO_RE` moram em `schema.ts`, como no índice: se o `c.js` ou o `w.js` precisar de um deles, o valor vai pelo bloco de dados do documento ou a constante muda para um arquivo sem zod no PR que precisar, com o desvio registrado. O `navegador.test.ts` barra o import direto; os PRs 4 a 6 acrescentam em `DO_NAVEGADOR` os arquivos de `lib/chat` que o pacote passar a usar.
- **Alias `@/` no pacote.** `campos.ts` importa `@/lib/pages/phone` e `dominios.ts` importa `@/lib/custom-domains/host` (os dois puros, sem import nenhum). O `build-chat-widget.mjs` do PR 4 precisa resolver o alias. Não foi verificado aqui: este PR não empacota nada.

### Desvios do índice

Nenhum nome, assinatura ou arquivo do índice mudou. O que segue é o que o índice deixava em aberto e este PR fechou, e o que foi acrescentado.

1. **Forma e pendência são dois níveis.** O índice lista os tetos em `LIMITES` sem dizer quem cobra. Aqui: formato e unicidade dos ids e opção reservada são forma (`roteiroSchema` recusa); os tamanhos (nós, opções, finais, textos, bytes) viram pendência `limite`, e o `roteiroSchema` aceita até o dobro de cada um para o rascunho salvar. Sem isso a pendência `limite` nunca apareceria.
2. **Nomes das chaves de `LIMITES`** (o índice dá só os valores): `nos`, `opcoes`, `fins`, `textoDoNo`, `textoDaOpcao`, `label`, `name`, `tag`, `code`, `rotuloDaSaida`, `url`, `bytesDoRoteiro`.
3. **Exportados a mais:** `ID_DO_ROTEIRO_RE`, `SAIDAS_RESERVADAS`, `LIMITES_DA_APARENCIA`, `bytesDoRoteiro` (`schema.ts`); `MotivoDoCampo`, `CampoValidado` (`campos.ts`); `TETO_DO_RESUMO` (`resumo.ts`); `ChaveDoModelo` (`modelos.ts`).
4. **Arquivo a mais:** `apps/web/src/lib/chat/navegador.test.ts` (Task 10).
5. **Ids `__proto__` e `constructor` são recusados** na forma, além do formato do índice. O formato deixa passar `constructor`, e ele é chave de todo objeto.
6. **O `se` só conta resposta de pergunta que o próprio caminho respondeu.** O índice diz "pergunta sem resposta no teste = falso". Em roteiro publicado dá no mesmo (`se-orfao` garante que a pergunta vem antes); a diferença só aparece com resposta forjada para pergunta de outro caminho, que aqui não conta.
7. **`texto-vazio` cobre também o botão de saída** (`exit`) sem rótulo ou sem endereço. O índice lista nó, opção e nome do fim.
8. **Aresta para nó que não existe conta como saída ligada:** gera `aresta`, não gera `saida-solta` em cima. Sem `start` válido saem `inicio` e as pendências de nó, de aresta e de ciclo; as que dependem de caminho (`sem-qualificado`, `sem-whatsapp`, a ordem do `se-orfao`, `inalcancavel`, `contato-antes-de-parar`) não rodam.
9. **Resumo acima de 1.000 caracteres:** o índice diz "corta os valores de texto livre primeiro". Depois disso (texto livre já em 40 caracteres) caem linhas inteiras, da última para a primeira, e "Interesse" por último. A saudação com o nome e o código ficam sempre.
10. **Endereços só `https`:** `exit.url` (ou vazio, no rascunho), `foto` e `privacidadeUrl`. Cor só `#RRGGBB`. `abrirSozinhoSeg` de 3 a 120. Destino `whatsapp` aceita `numero` vazio e destino `grupo` aceita `trackedLinkId` vazio (o lojista escolhe o tipo e preenche depois).
11. **`whatsappSendLinks` também tira espaço das pontas do número e troca metade de emoji solta por U+FFFD** antes de codificar (o `encodeURIComponent` lança com ela).
12. **"Host do Girumo" em `normalizarDominio` é `isFirstPartyHost`**, que inclui `vercel.app` (ver abaixo).
13. **`opcional: false` em campo `whatsapp` passa na forma.** O índice diz "recusa `opcional` em campo `whatsapp`"; aqui a forma recusa só `opcional: true`. `false` é o mesmo que não ter a chave, e recusar faria o rascunho não salvar quando a loja troca o tipo de um campo desmarcado para WhatsApp.

### Decisões para conferir (Igor)

1. **Site de lojista em `*.vercel.app` não pode ser autorizado**, porque `isFirstPartyHost` trata `vercel.app` inteiro como nosso (são os previews). Se uma loja precisar, a saída é uma lista própria do chat em `dominios.ts`.
2. **Nome: só 2 a 80 caracteres.** Nenhuma outra regra (número no meio, letra repetida) e nenhuma maiúscula automática no valor guardado; `primeiroNome` põe a inicial maiúscula na hora de mostrar.
3. **Cinco textos de opção do modelo de atacado foram escritos aqui**, porque o mockup só mostra a opção escolhida: "Bebê, até 2 anos" e "10 a 16 anos" (idade), "Eu e mais alguém" e "Tô vendo pra outra pessoa" (quem decide), "Ainda este mês" (quando). "Bebê, até 2 anos" e "1 a 8 anos" se cruzam em 1 e 2 anos.
4. **Textos dos três finais que param** são genéricos e também foram escritos aqui (Task 7). Os modelos saem sem botão de saída.
5. **Ordem do resumo:** as perguntas na ordem da conversa ("Quem decide" antes de "Quando"), depois os campos de texto e e-mail, depois "Interesse" e "Código". No atacado a linha "E-mail" fica entre "Quando" e "Interesse".
6. **`em-branco` é o mínimo que publica** (mensagem, WhatsApp, um final qualificado), e a descrição dele fala só do que a fase 1 edita. Ele não pede o e-mail.
7. **Texto da pergunta do e-mail, escrito aqui:** "E o seu e-mail? Ajuda a gente a achar o seu cadastro quando você fechar o pedido.", igual no atacado e no simples, com o rótulo "E-mail". O cartão dos dois modelos passou a dizer "Pede o WhatsApp e o e-mail · o e-mail dá para pular". O modelo simples continua se chamando "Simples: nome e WhatsApp".

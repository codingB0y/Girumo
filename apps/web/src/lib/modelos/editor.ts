/**
 * Regras puras do editor das páginas-modelo no painel: abrir o rascunho, mudar campo e lista, desfazer e a situação do
 * salvamento. Roda no navegador e nos testes: nada de React, fetch ou servidor. A validação é o MESMO
 * `esquemaDoModelo` do PATCH.
 */
import { camposDoModelo, conteudoSeguro, esquemaDoModelo } from "./campos";
import { valorNoCaminho } from "./contexto";
import { conteudoNaVersao, type ModeloPronto } from "./registro";
import type { BlocoRico, Campo, Conteudo, ItemDeLista, Modelo, Parte, ValorDeCampo } from "./tipos";

export type CampoDaLista = Extract<Campo, { tipo: "lista" }>;
/** `campo` é o caminho (`beneficios.0.texto`); `nome` é o nome do campo na tela. */
export type CampoInvalido = { campo: string; nome: string };

function objeto(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

// ------------------------------------------------------------------- abrir

/** O que não passa vira o valor de `exemplo` e entra em `invalidos`. `null` é campo sem valor, não é erro. */
function abrirCampos(
  modelo: Modelo,
  campos: readonly Campo[],
  bruto: Record<string, unknown>,
  exemplo: ItemDeLista,
  onde: string,
  invalidos: CampoInvalido[],
): ItemDeLista {
  const aberto: ItemDeLista = {};
  for (const c of campos) {
    if (!Object.hasOwn(bruto, c.id)) continue;
    const v = bruto[c.id];
    if (v === null || v === undefined) {
      aberto[c.id] = null;
      continue;
    }
    const caminho = onde + c.id;
    const avisa = () => invalidos.push({ campo: caminho, nome: c.nome });
    if (c.tipo === "lista" && Array.isArray(v)) {
      const itens = v.map(objeto).filter((i) => i !== null).slice(0, c.max);
      if (itens.length !== v.length) avisa();
      const doExemplo = Array.isArray(exemplo[c.id]) ? (exemplo[c.id] as ItemDeLista[]) : [];
      aberto[c.id] = itens.map((item, i) =>
        abrirCampos(modelo, c.item, item, doExemplo[i] ?? doExemplo[0] ?? {}, `${caminho}.${i}.`, invalidos));
      continue;
    }
    // Um campo por vez, pela mesma leitura tolerante da página pública.
    const so: Modelo = { ...modelo, partes: [{ id: "", nome: "", campos: [c] }] };
    const lido = c.tipo === "lista" ? {} : conteudoSeguro(so, { [c.id]: v });
    if (Object.hasOwn(lido, c.id)) {
      aberto[c.id] = lido[c.id];
      // No texto em blocos só o bloco estragado cai: quem edita precisa saber antes de salvar por cima.
      if (c.tipo === "rico" && Array.isArray(v) && (lido[c.id] as unknown[]).length < v.length) avisa();
      continue;
    }
    avisa();
    if (Object.hasOwn(exemplo, c.id)) aberto[c.id] = structuredClone(exemplo[c.id]);
  }
  return aberto;
}

/** O rascunho do banco, pronto para o formulário. Sem passagem para a versão de hoje, vale o que está gravado. */
export function abrirConteudo(
  pronto: ModeloPronto,
  bruto: unknown,
  versaoDoModelo: number,
): { conteudo: Conteudo; invalidos: CampoInvalido[] } {
  const cru = objeto(bruto) ?? {};
  const invalidos: CampoInvalido[] = [];
  const { modelo } = pronto;
  const conteudo = abrirCampos(
    modelo, camposDoModelo(modelo), conteudoNaVersao(pronto, cru, versaoDoModelo) ?? cru, modelo.exemplo, "", invalidos,
  );
  return { conteudo, invalidos };
}

// ------------------------------------------------------------------- mudar

/** Item de lista reescrito (digitar na legenda) continua o mesmo item: a marca passa do antigo para o novo. */
const LINHAGENS = new WeakMap<ItemDeLista, object>();

/** A identidade de um item de lista: a mesma depois de digitar nele, subir, descer e desfazer. */
export function linhagem(item: ItemDeLista | null): object | null {
  if (!item) return null;
  const marca = LINHAGENS.get(item) ?? {};
  LINHAGENS.set(item, marca);
  return marca;
}

/** Troca o que está no caminho; devolve o MESMO objeto quando nada muda ou o caminho não existe. */
function trocar(dono: ItemDeLista, pedacos: readonly string[], muda: (v: ValorDeCampo | undefined) => ValorDeCampo): ItemDeLista {
  const [campo, posicao, ...resto] = pedacos;
  const atual = dono[campo];
  if (posicao === undefined) {
    const novo = muda(atual);
    return novo === atual ? dono : { ...dono, [campo]: novo };
  }
  const itens = Array.isArray(atual) ? (atual as ItemDeLista[]) : [];
  const item = itens[Number(posicao)];
  if (!item) return dono;
  const novo = trocar(item, resto, muda);
  if (novo === item) return dono;
  LINHAGENS.set(novo, linhagem(item)!);
  return { ...dono, [campo]: itens.map((i) => (i === item ? novo : i)) };
}

const CHAVES = new WeakMap<object, number>();
let ultimaChave = 0;

/** Chave de tela de um bloco: continua a mesma quando ele é reescrito ou muda de lugar. */
export function chaveDoBloco(bloco: object): number {
  const marca = linhagem(bloco as ItemDeLista)!;
  const chave = CHAVES.get(marca) ?? ++ultimaChave;
  CHAVES.set(marca, chave);
  return chave;
}

/**
 * Reescreve o bloco `i` de um campo `rico`. Não é `mudarCampo` porque chave opcional sai do bloco (o esquema recusa
 * `null`), e o bloco novo continua o mesmo para um envio de foto em curso.
 */
export function mudarBloco(conteudo: Conteudo, caminho: string, i: number, muda: (b: BlocoRico) => BlocoRico): Conteudo {
  return trocar(conteudo, caminho.split("."), (v) => {
    const blocos = (Array.isArray(v) ? v : []) as BlocoRico[];
    const antigo = blocos[i];
    if (!antigo) return v as ValorDeCampo;
    const novo = muda(antigo);
    if (novo === antigo) return v as ValorDeCampo;
    LINHAGENS.set(novo as ItemDeLista, linhagem(antigo as ItemDeLista)!);
    return blocos.map((b) => (b === antigo ? novo : b));
  });
}

/** `caminho` = `titulo` ou `beneficios.0.texto`. */
export function mudarCampo(conteudo: Conteudo, caminho: string, valor: ValorDeCampo | undefined): Conteudo {
  return trocar(conteudo, caminho.split("."), () => valor ?? null);
}

/** O item de lista que guarda o campo; null no campo solto da página. */
export function donoDoCampo(conteudo: Conteudo, caminho: string): ItemDeLista | null {
  const pedacos = caminho.split(".");
  if (pedacos.length < 3) return null;
  const [lista, posicao] = pedacos.slice(-3);
  const itens = valorNoCaminho(conteudo, [...pedacos.slice(0, -3), lista].join("."));
  return Array.isArray(itens) ? ((itens as ItemDeLista[])[Number(posicao)] ?? null) : null;
}

/** O que estava no campo quando um envio começou. */
export type Visto = { valor: ValorDeCampo | undefined; dono: ItemDeLista | null };

/** Mesma imagem, mesmo com o foco ou a descrição mudados depois. */
function mesmoValor(agora: unknown, visto: ValorDeCampo): boolean {
  if (agora === visto) return true;
  const a = objeto(agora);
  const v = objeto(visto);
  return !!a && !!v && (v.midia !== undefined || v.exemplo !== undefined) && a.midia === v.midia && a.exemplo === v.exemplo;
}

/** Como `mudarCampo`, mas só se o campo continua como foi visto; senão devolve o MESMO conteúdo. */
export function trocarSeIgual(conteudo: Conteudo, caminho: string, visto: Visto, valor: ValorDeCampo): Conteudo {
  const agora = valorNoCaminho(conteudo, caminho);
  // O valor não distingue do vizinho (vazio, ou a mesma foto): confere o item também.
  const igual =
    linhagem(donoDoCampo(conteudo, caminho)) === linhagem(visto.dono) &&
    (visto.valor == null ? agora == null : mesmoValor(agora, visto.valor));
  return igual ? mudarCampo(conteudo, caminho, valor) : conteudo;
}

function mudarLista(conteudo: Conteudo, caminho: string, muda: (itens: ItemDeLista[]) => ItemDeLista[] | null): Conteudo {
  return trocar(conteudo, caminho.split("."), (v) => {
    const novo = muda(Array.isArray(v) ? (v as ItemDeLista[]) : []);
    return novo ?? (v as ValorDeCampo);
  });
}

export function adicionarItem(conteudo: Conteudo, caminho: string, campo: CampoDaLista): Conteudo {
  const vazio: ItemDeLista = {};
  for (const c of campo.item) {
    if (c.tipo === "texto") vazio[c.id] = "";
    if (c.tipo === "liga") vazio[c.id] = false;
  }
  return mudarLista(conteudo, caminho, (itens) => (itens.length < campo.max ? [...itens, vazio] : null));
}

/** Só trava no mínimo de uma lista obrigatória: abaixo dele, tirar continua valendo. */
export const podeRemover = (campo: { min: number; opcional?: boolean }, quantos: number): boolean =>
  campo.opcional === true || quantos !== campo.min;

export function removerItem(conteudo: Conteudo, caminho: string, i: number, campo: CampoDaLista): Conteudo {
  return mudarLista(conteudo, caminho, (itens) =>
    podeRemover(campo, itens.length) && itens[i] ? itens.filter((_, n) => n !== i) : null);
}

export function moverItem(conteudo: Conteudo, caminho: string, i: number, passo: -1 | 1): Conteudo {
  return mudarLista(conteudo, caminho, (itens) => {
    if (!itens[i] || !itens[i + passo]) return null;
    const novo = [...itens];
    [novo[i], novo[i + passo]] = [novo[i + passo], novo[i]];
    return novo;
  });
}

export function mudarEscondida(escondidas: readonly string[], parteId: string): string[] {
  return escondidas.includes(parteId) ? escondidas.filter((id) => id !== parteId) : [...escondidas, parteId];
}

// ------------------------------------------------------------------- desfazer

export type Rascunho = { conteudo: Conteudo; escondidas: string[] };
export type Historico = { atual: Rascunho; passado: Rascunho[]; chave: string | null };

const PASSOS_MAX = 50;

export const iniciarHistorico = (atual: Rascunho): Historico => ({ atual, passado: [], chave: null });

/**
 * `chave` = caminho do campo que está sendo digitado: mudanças seguidas nele viram um passo só. `null` = mudança de
 * estrutura (item, ordem, esconder), sempre um passo próprio.
 */
export function registrar(h: Historico, proximo: Rascunho, chave: string | null): Historico {
  if (proximo.conteudo === h.atual.conteudo && proximo.escondidas === h.atual.escondidas) return h;
  const junta = chave !== null && chave === h.chave;
  return { atual: proximo, passado: junta ? h.passado : [...h.passado, h.atual].slice(-PASSOS_MAX), chave };
}

/** Depois de salvar: o que for digitado a seguir é outro passo, mesmo no mesmo campo. */
export const fecharPasso = (h: Historico): Historico => (h.chave === null ? h : { ...h, chave: null });

export function desfazer(h: Historico): Historico {
  const anterior = h.passado.at(-1);
  return anterior ? { atual: anterior, passado: h.passado.slice(0, -1), chave: null } : h;
}

// ------------------------------------------------------------------- tela

/**
 * O campo de um caminho do zod. O que passa dele (`botao.url`) fica no próprio campo (`botao`); no texto em blocos, o
 * bloco (`corpo.3`) é onde a tela aponta.
 */
export function campoDoErro(modelo: Modelo, pedacos: readonly PropertyKey[]): CampoInvalido {
  let campos: readonly Campo[] = camposDoModelo(modelo);
  const caminho: string[] = [];
  let nome = "";
  for (let i = 0; i < pedacos.length; i += 2) {
    const c = campos.find((x) => x.id === pedacos[i]);
    if (!c) break;
    if (i > 0) caminho.push(String(pedacos[i - 1]));
    caminho.push(c.id);
    nome = c.nome;
    const bloco = pedacos[i + 1];
    if (c.tipo === "rico" && typeof bloco === "number") {
      caminho.push(String(bloco));
      nome = `${c.nome}, bloco ${bloco + 1}`;
    }
    if (c.tipo !== "lista") break;
    campos = c.item;
  }
  return { campo: caminho.join("."), nome };
}

/** O que o PATCH recusaria, preso ao campo da tela. */
export function errosDoRascunho(modelo: Modelo, conteudo: Conteudo): (CampoInvalido & { mensagem: string })[] {
  // O `error` daqui só vale onde o esquema não tem frase própria: nada em inglês chega à tela.
  const r = esquemaDoModelo(modelo).safeParse(conteudo, { error: () => "Confira este campo." });
  return r.success ? [] : r.error.issues.map((i) => ({ ...campoDoErro(modelo, i.path), mensagem: i.message }));
}

const NOMES_DOS_TIPOS: Record<Campo["tipo"], readonly [string, string]> = {
  texto: ["texto", "textos"],
  rico: ["texto", "textos"],
  foto: ["foto", "fotos"],
  video: ["vídeo", "vídeos"],
  link: ["link", "links"],
  liga: ["opção", "opções"],
  escolha: ["opção", "opções"],
  lista: ["lista", "listas"],
  produtos: ["lista de produtos", "listas de produtos"],
  chat: ["chat", "chats"],
  campanha: ["campanha", "campanhas"],
};

export function resumoDaParte(parte: Parte, escondidas: readonly string[]): string {
  if (escondidas.includes(parte.id)) return "escondida";
  const quantos = new Map<readonly [string, string], number>();
  for (const c of parte.campos) {
    // `texto` e `rico` (e `liga` e `escolha`) contam juntos: a chave é o nome no singular.
    const nomes = [...quantos.keys()].find((n) => n[0] === NOMES_DOS_TIPOS[c.tipo][0]) ?? NOMES_DOS_TIPOS[c.tipo];
    quantos.set(nomes, (quantos.get(nomes) ?? 0) + 1);
  }
  const pedacos = [...quantos].map(([[um, varios], n]) => `${n} ${n === 1 ? um : varios}`);
  return pedacos.length > 1 ? `${pedacos.slice(0, -1).join(", ")} e ${pedacos.at(-1)}` : (pedacos[0] ?? "");
}

/** A parte que desenha o campo de um caminho (`beneficios.0.texto`). */
export function parteDoCampo(modelo: Modelo, caminho: string): Parte | undefined {
  const id = caminho.split(".")[0];
  return modelo.partes.find((p) => p.campos.some((c) => c.id === id));
}

/** Parte → quantos campos dela têm erro. */
export function errosPorParte(modelo: Modelo, erros: readonly { campo: string }[]): Map<string, number> {
  const quantos = new Map<string, number>();
  for (const campo of new Set(erros.map((e) => e.campo))) {
    const parte = parteDoCampo(modelo, campo);
    if (parte) quantos.set(parte.id, (quantos.get(parte.id) ?? 0) + 1);
  }
  return quantos;
}

export const idDoCampo = (caminho: string): string => `campo-${caminho.replaceAll(".", "-")}`;

// ------------------------------------------------------------------- salvar

export type SituacaoDoSalvar = "salvo" | "pendente" | "salvando" | "invalido" | "conflito" | "falhou";
export type EventoDoSalvar =
  /** `valido` = `errosDoRascunho` vazio. */
  | { tipo: "mudou"; valido: boolean }
  | { tipo: "enviar" }
  /** `emDia` = o que foi salvo é o que está na tela. */
  | { tipo: "salvou"; emDia: boolean; valido: boolean }
  | { tipo: "conflito" }
  | { tipo: "falhou" };

/** Um PATCH por vez (só sai de `pendente` ou `falhou`), e depois de um conflito nada mais é enviado. */
export function proximoSalvar(s: SituacaoDoSalvar, e: EventoDoSalvar): SituacaoDoSalvar {
  if (s === "conflito") return s;
  switch (e.tipo) {
    case "mudou":
      return s === "salvando" ? s : e.valido ? "pendente" : "invalido";
    case "enviar":
      return s === "pendente" || s === "falhou" ? "salvando" : s;
    case "salvou":
      return e.emDia ? "salvo" : e.valido ? "pendente" : "invalido";
    case "conflito":
    case "falhou":
      return e.tipo;
  }
}

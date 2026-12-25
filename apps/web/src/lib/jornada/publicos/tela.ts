/** Regras puras da tela Públicos (Jornada C5): a ordem, os textos e as contas. Sem React e sem relógio. */
import type { AjustesDaJornada } from "@/lib/jornada/ajustes";
import type { ResumoDasConversoes } from "@/lib/jornada/conversoes/painel";
import { FUNIS_PRONTOS } from "@/lib/jornada/funis";

import type { ConexaoDaMetaNosPublicos, EnvioDaMetaNaTela, EnvioNaTela, MetaNosPublicos, PublicoNaTela } from "./painel";
import { BASES, PRONTOS, regra as esquemaDaRegra, type Regra } from "./regra";

export type Plataforma = "meta" | "google";
export type PublicoDaTela = PublicoNaTela;

export const PLATAFORMA: Record<Plataforma, { nome: string; o: string }> = { meta: { nome: "Meta", o: "a Meta" }, google: { nome: "Google", o: "o Google" } };

export const NOME_DA_BASE: Record<Regra["base"], string> = {
  pagou: "Pagou",
  acima_de: "Fez um pedido a partir de um valor",
  contato_sem_compra: "Deixou contato e não comprou",
  sacola: "Largou a sacola",
  sumiu: "Comprou e sumiu",
  no_grupo: "Está no grupo",
  fora_do_perfil: "Fora do perfil",
  viu_produto: "Viu um produto",
  frete: "Calculou o frete",
};
export const NOME_DO_USO = { parecidas: "achar gente parecida", volta: "chamar de volta", fora: "tirar do anúncio" } as const;
export const FUNIS_DO_FILTRO = ["todos", "vip", "x1", "loja", "catalogo", "quiz", "bio"] as const;
export const nomeDoFunil = (chave: string): string =>
  chave === "todos" ? "Todos" : (FUNIS_PRONTOS.find((f) => f.chave === chave)?.nome ?? chave.replace(/^f_/, ""));

const numero = (n: number) => n.toLocaleString("pt-BR");
const diaDeSaoPaulo = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
export const dia = (iso: string): string => diaDeSaoPaulo.format(new Date(iso));

const periodo = (dias: number) => (dias === 1 ? "no último dia" : `nos últimos ${dias} dias`);

export function textoDaRegra(r: Regra): string {
  const base: Record<Regra["base"], string> = {
    pagou: `Pagou ${periodo(r.dias)}`,
    acima_de: `Pedido de R$ ${numero(r.valor ?? 0)} ou mais ${periodo(r.dias)}`,
    contato_sem_compra: `Deixou contato e não comprou ${periodo(r.dias)}`,
    sacola: `Largou a sacola ${periodo(r.dias)}`,
    sumiu: `Comprou há mais de ${r.dias} dias e não voltou`,
    no_grupo: "Quem está nos grupos hoje",
    fora_do_perfil: `Marcada como fora do perfil ${periodo(r.dias)}`,
    viu_produto: `Viu um produto ${periodo(r.dias)}`,
    frete: `Calculou o frete ${periodo(r.dias)}`,
  };
  const filtros = [
    r.produto && `produto “${r.produto}”`,
    r.funil && r.funil !== "todos" && `funil ${nomeDoFunil(r.funil)}`,
  ].filter(Boolean);
  return [base[r.base], ...filtros].join(" · ");
}

const VAZIA: Record<Regra["base"], string> = {
  pagou: "Ninguém pagou no período.",
  acima_de: "Nenhum pedido desse valor no período.",
  contato_sem_compra: "Ninguém deixou contato sem comprar no período.",
  sacola: "Ninguém largou a sacola no período.",
  sumiu: "Ninguém passou desse tempo sem comprar.",
  no_grupo: "Nenhum grupo administrado pela loja foi lido.",
  fora_do_perfil: "Ninguém foi marcado como fora do perfil.",
  viu_produto: "Ninguém viu o produto no período.",
  frete: "Ninguém calculou o frete no período.",
};
export const motivoDeVazia = (r: Regra): string => VAZIA[r.base];

const EXCLUSOES = ["no_grupo", "comprou_agora"];
const DAS_PRONTAS = PRONTOS.map((p) => p.chave);

function posto(p: PublicoDaTela): number {
  if (p.achadas === 0) return 1000;
  if (p.pronta === null) return 100;
  const exclusao = EXCLUSOES.indexOf(p.pronta);
  return exclusao >= 0 ? exclusao : 10 + DAS_PRONTAS.indexOf(p.pronta);
}

/** As exclusões primeiro, depois as prontas, as montadas e por último as vazias. "Fora do perfil" só com gente. */
export function ordenar(publicos: readonly PublicoDaTela[]): PublicoDaTela[] {
  return publicos.filter((p) => p.pronta !== "fora_do_perfil" || (p.achadas ?? 0) > 0).sort((a, b) => posto(a) - posto(b));
}

const PARADA = "parada: ninguém entra";
/** 0 é a faixa mais baixa que a plataforma informa: menos de 20%. */
const faixaReconhecida = (pct: number): string => (pct === 0 ? "menos de 20%" : `pelo menos ${pct}%`);

export function contagemDaLista(p: PublicoDaTela): string[] {
  if (p.achadas === null) return [p.ativa ? "ainda não contada (sai na próxima hora)" : PARADA];
  const linhas = [`${numero(p.achadas)} ${p.achadas === 1 ? "cumpre" : "cumprem"} a regra`];
  if (p.liberadas !== null) linhas.push(`${numero(p.liberadas)} ${p.liberadas === 1 ? "pode" : "podem"} ir`);
  if (p.google?.casadosAPartirDe != null) linhas.push(`o Google reconheceu ${faixaReconhecida(p.google.casadosAPartirDe)}`);
  if (p.contadaEm) linhas.push(`contada em ${dia(p.contadaEm)}`);
  return linhas;
}

type AvisoDaTela = Pick<AjustesDaJornada["aviso"], "ligado" | "vendaSemVisita" | "listaDeclaradaEm">;

/** A contagem gravada ainda não viu a declaração da loja. */
export const antesDaDeclaracao = (p: PublicoDaTela, declaradaEm: string): boolean => !!p.contadaEm && Date.parse(p.contadaEm) < Date.parse(declaradaEm);

/** Abaixo disto o Google e a Meta não usam a lista. */
export const MINIMO = 100;
/** Ligar zera `synced_at`: a próxima rodada reconta e já manda. */
const NA_PROXIMA = "Na próxima rodada contamos de novo";
const RECONTA_E_VAI = `${NA_PROXIMA} e, com ${MINIMO} ou mais, ela já vai.`;
const JA_NA_META = `A lista já está na Meta: quem entrou de novo vai na próxima rodada. A Meta só a usa com ${MINIMO} ou mais.`;
const jaNaMeta = (p: PublicoDaTela, plataforma?: Plataforma): boolean => plataforma === "meta" && !!p.meta?.jaExisteLa;

/** O que a folha de ligar diz do mínimo da plataforma. */
export function avisoDoMinimo(p: PublicoDaTela, plataforma: Plataforma): string {
  if (jaNaMeta(p, plataforma)) return JA_NA_META;
  const quem = plataforma === "meta" ? "A Meta" : "O Google";
  return `${quem} só usa lista com ${MINIMO} pessoas ou mais: abaixo disso ela espera e sai sozinha quando chegar lá.`;
}

/** O que a folha de ligar diz sobre o total. Sem a declaração, `liberadas` é zero ou parcial: não vale como total. */
export function quantasPodemIr(p: PublicoDaTela, declaradaEm: string | null, plataforma?: Plataforma): string {
  if (p.achadas !== null && (!declaradaEm || p.liberadas === null || antesDaDeclaracao(p, declaradaEm))) {
    const ate = `Até ${numero(p.achadas)} ${p.achadas === 1 ? "pessoa cumpre" : "pessoas cumprem"} a regra.`;
    if (!declaradaEm) return `${ate} Quantas podem ir é contado depois desta declaração.`;
    return `${ate} ${jaNaMeta(p, plataforma) ? `${NA_PROXIMA}.` : RECONTA_E_VAI}`;
  }
  return p.liberadas === null ? "A contagem sai na próxima rodada." : `${numero(p.liberadas)} ${p.liberadas === 1 ? "pessoa pode" : "pessoas podem"} ir.`;
}

/** Há quem cumpra a regra e ninguém possa ir: o motivo. `null` = não é o caso. */
export function ninguemPodeIr(p: PublicoDaTela, aviso: AvisoDaTela | null): string | null {
  if (p.liberadas !== 0 || !p.achadas) return null;
  if (aviso?.ligado && !aviso.vendaSemVisita) {
    return "Ninguém pode ir: com o aviso ligado e a venda de quem nunca abriu o site desligada, só entra quem tocou em Pode.";
  }
  if (aviso && !aviso.listaDeclaradaEm) return "Ninguém pode ir: falta a loja declarar que pode usar a lista em anúncios.";
  if (aviso?.listaDeclaradaEm && antesDaDeclaracao(p, aviso.listaDeclaradaEm)) {
    return p.google?.ligado || p.meta?.ligado
      ? `A contagem é de antes da declaração. ${RECONTA_E_VAI}`
      : "A contagem é de antes da declaração; refaz sozinha em até um dia.";
  }
  return "Ninguém pode ir: falta telefone ou e-mail, ou a permissão da pessoa.";
}

export function faixaDoConsentimento(aviso: AvisoDaTela & Pick<AjustesDaJornada["aviso"], "respostas">): string {
  if (!aviso.ligado) {
    return "O aviso de cookies está desligado: entra nas listas quem a loja declarou que pode usar. Ligue o aviso para a pessoa escolher.";
  }
  const frase = aviso.vendaSemVisita
    ? "De quem visitou o site, só vai quem tocou em Pode. Quem nunca visitou também vai: nas listas, só com a declaração da loja."
    : "Só vai para a Meta e para o Google quem aceitou.";
  const r = aviso.respostas;
  const total = r ? r.pode + r.soMedir + r.semResposta : 0;
  return total ? `${frase} Dos visitantes dos últimos 30 dias, ${Math.round((r!.pode * 100) / total)}% tocaram em Pode.` : frase;
}

/** `null` = pode receber, ou não sabemos (o servidor confere ao ligar). Senão, o que falta. */
export function googlePronto(google: ResumoDasConversoes["google"] | null): string | null {
  if (!google) return null;
  if (google.conexao === "sem_conexao") return "falta conectar o Google Ads";
  if (google.conexao === "reautorizar") return "o Google precisa ser conectado de novo";
  return google.temConta ? null : "falta escolher a conta do Google Ads";
}
/** Onde a loja conecta o Google Ads e escolhe a conta. */
export const HREF_DO_GOOGLE_ADS = "/painel/chat-do-site";

const ehDaMeta = (e: EnvioNaTela): e is EnvioDaMetaNaTela => "pendencia" in e;

/**
 * O que dizer de uma lista ligada numa plataforma. `null` = desligada. O último erro aparece junto da situação.
 * `contagemVelha`: `liberadas` é de antes da declaração da loja, e não diz quantas faltam.
 */
export function envioNaCelula(e: EnvioNaTela | null, liberadas: number | null, plataforma: Plataforma, ativa = true, contagemVelha = false): string | null {
  if (!e?.ligado) return null;
  const { nome, o } = PLATAFORMA[plataforma];
  const reconheceu = e.casadosAPartirDe === null ? "" : `, reconheceu ${faixaReconhecida(e.casadosAPartirDe)}`;
  const comErro = (situacao: string) => (e.erro ? `${situacao} · ${e.erro}` : situacao);
  const meta = plataforma === "meta" && ehDaMeta(e) ? e : null;
  // O que só a loja resolve na Meta: a instrução é a situação, sem prometer rodada.
  if (meta?.pendencia && e.erro) return e.erro;
  const faltam = (quantas: number) => `esperando crescer: faltam ${numero(Math.max(0, MINIMO - quantas))}`;
  switch (e.situacao) {
    case "pequena":
      if (!ativa) return comErro(PARADA);
      if (meta) {
        return comErro(meta.poucasReconhecidas
          ? "A Meta reconheceu menos de 100 pessoas desta lista, e ainda não a usa. Continua crescendo sozinha."
          : "Faltam pessoas: a Meta só usa listas com 100 ou mais. Entra sozinha quando crescer.");
      }
      return comErro(liberadas === null ? "esperando a contagem" : faltam(liberadas));
    case "enviando":
      return comErro(plataforma === "meta" ? "Mandado. A Meta está processando." : `mandada, ${o} ainda processa${reconheceu}`);
    case "pronta":
      return comErro(plataforma === "meta" ? `Atualizado${reconheceu && `, a Meta${reconheceu.slice(1)}`}` : `no ${nome}${reconheceu}`);
    case "erro":
      return e.erro ?? `não deu para mandar para ${o}`;
    default:
      if (!ativa) return comErro(PARADA);
      // Antes da primeira rodada: com menos que o mínimo ela não vai sair, e não se promete que vai.
      if (contagemVelha) return comErro("esperando a contagem");
      return comErro(liberadas !== null && liberadas < MINIMO ? faltam(liberadas) : "vai na próxima rodada");
  }
}

/** Só o Google diz como a conta pode usar a lista; a Meta não informa. */
export const soExcluir = (publicos: readonly PublicoDaTela[]): boolean => publicos.some((p) => p.google?.uso === "so_excluir");

/** `onde`: as plataformas prontas em que a lista ainda está desligada. Vazio = a loja ainda não conectou nenhuma. */
export type Recomendacao = { publico: PublicoDaTela; titulo: string; texto: string; onde: Plataforma[] };
const RECOMENDADAS: Record<string, { titulo: string; frase: (n: string) => string }> = {
  no_grupo: { titulo: "Pare de pagar por quem já está no grupo", frase: (n) => `${n} já nos grupos da loja. Marque a lista como exclusão no anúncio.` },
  comprou_agora: { titulo: "Não pague por quem acabou de comprar", frase: (n) => `${n} nos últimos 30 dias. Marque a lista como exclusão no anúncio.` },
};

export function recomendacoes(publicos: readonly PublicoDaTela[], disponiveis: readonly Plataforma[]): Recomendacao[] {
  return ordenar(publicos).flatMap((p) => {
    const r = p.pronta ? RECOMENDADAS[p.pronta] : undefined;
    if (!r || !p.achadas) return [];
    const onde = disponiveis.filter((pl) => !p[pl]?.ligado);
    if (onde.length === 0 && (disponiveis.length > 0 || p.google?.ligado || p.meta?.ligado)) return [];
    const quantas = `${numero(p.achadas)} ${p.achadas === 1 ? "pessoa" : "pessoas"}${p.pronta === "comprou_agora" ? (p.achadas === 1 ? " comprou" : " compraram") : ""}`;
    return [{ publico: p, titulo: r.titulo, texto: r.frase(quantas), onde }];
  });
}

// --- A Meta ---------------------------------------------------------------------------------------

export type PainelDaMeta = { frase: string; botao: "Conectar a Meta" | "Conectar de novo" | null; escolher: boolean };

/** A única etapa que falta agora. `null` = nada a dizer. Botão e lista de contas só para quem pode mudar. */
export function painelDaMeta(meta: MetaNosPublicos, podeMudar: boolean): PainelDaMeta | null {
  const etapa = (frase: string, botao: PainelDaMeta["botao"] = null, escolher = false): PainelDaMeta => ({
    frase, botao: podeMudar ? botao : null, escolher: podeMudar && escolher,
  });
  switch (meta.conexao) {
    case "nao_liberada":
      return etapa("Os anúncios da Meta não estão liberados para esta loja. Fale com o suporte.");
    case "sem_conexao":
      return etapa("Conecte a Meta para mandar seus públicos.", "Conectar a Meta");
    case "so_leitura":
      return etapa("A conexão de hoje só lê o gasto. Conecte de novo para ligar públicos.", "Conectar de novo");
    case "reconectar":
      return etapa("A Meta pediu para conectar de novo. O que falta sai sozinho depois disso.", "Conectar de novo");
    case "sem_conta":
      // Quem não muda recebe a lista vazia: não dá para saber se há conta.
      return !podeMudar || meta.contas.length > 0
        ? etapa("Escolha a conta de anúncios que recebe os públicos.", null, true)
        : etapa("Ainda não vimos nenhuma conta de anúncios nesta conexão. Confira se quem conectou tem acesso a uma.", "Conectar de novo");
    case "pronta":
      return meta.conta ? etapa(`Os públicos vão para a conta ${meta.conta.nome ?? meta.conta.id}.`) : null;
  }
}

const FALTA_NA_CELULA: Record<ConexaoDaMetaNosPublicos, string | null> = {
  nao_liberada: "Meta não liberada",
  sem_conexao: "falta conectar a Meta",
  so_leitura: "falta conectar a Meta de novo",
  reconectar: "falta conectar a Meta de novo",
  sem_conta: "falta escolher a conta de anúncios",
  pronta: null,
};
export const faltaNaCelulaDaMeta = (conexao: ConexaoDaMetaNosPublicos): string | null => FALTA_NA_CELULA[conexao];

const VOLTAS = ["erro_estado", "erro_conta", "erro_liberacao", "erro_zernio", "erro_sessao"];
/** O `?meta=` da volta da conexão. */
export function voltaDaMeta(retorno: string | null): string | null {
  if (retorno === "conectado") return "Meta conectada.";
  if (retorno === "erro_cancelado") return "Você saiu antes de terminar. Nada mudou.";
  return retorno && VOLTAS.includes(retorno) ? "Não deu para conectar a Meta. Tente de novo." : null;
}

/** A versão em hash do C4. Sem a declaração, ou com a contagem de antes dela, o número é o teto. */
export function frasePendenteDoEnvioNaMeta(p: PublicoDaTela, declaradaEm: string | null): string {
  const contatos = (n: number) => `${numero(n)} ${n === 1 ? "contato" : "contatos"}`;
  const semContagem = !declaradaEm || antesDaDeclaracao(p, declaradaEm);
  const teto = p.achadas === null ? "os contatos" : `até ${contatos(p.achadas)}`;
  const quantos = semContagem || p.liberadas === null ? teto : contatos(p.liberadas);
  return `Vamos mandar à Meta ${quantos} de clientes, embaralhados: ela só reconhece quem já tem conta. Quem se descadastra ou pede para ser esquecida sai sozinho. Se você desconectar a Meta, a lista fica lá até você apagar.`;
}

const ONDE_APARECE: Record<Plataforma, string> = { google: "no Google", meta: "no Facebook e no Instagram" };

/** Para a loja colar na política dela: o que `hashesParaGoogle` e `hashesParaMeta` mandam. A política pronta (`modelos/texto/exemplo.ts`) já conta. */
export function textoParaAPolitica(plataforma: Plataforma): string {
  return `Escolhemos quem vê os anúncios da loja ${ONDE_APARECE[plataforma]}. Podemos não mostrar para quem já é cliente ou já está no nosso grupo, e voltar a falar com quem deixou o contato e não comprou. Para isso, o seu telefone e o seu e-mail vão para ${PLATAFORMA[plataforma].o} trocados por um código, sem o seu nome. Se você pedir, tiramos você dessas listas. Vale o legítimo interesse da loja.`;
}

export function perguntaAoDesligar(p: PublicoDaTela, plataforma: Plataforma, conexao: ConexaoDaMetaNosPublicos = "pronta"): string {
  if (plataforma === "google") {
    return `“${p.nome}”: ninguém mais entra; quem deixa de cumprir a regra ou de permitir ainda sai; o que sobrar no Google vence em 180 dias.`;
  }
  const pronta = conexao === "pronta";
  if (!p.meta?.jaExisteLa) return `“${p.nome}”: ninguém mais entra${pronta ? ", e quem se descadastra ainda sai" : ""}. A lista ainda não foi criada na Meta.`;
  const saidas = pronta
    ? "Ninguém mais entra, e quem se descadastra ainda sai."
    : "Ninguém mais entra. As saídas de quem se descadastra esperam a Meta ser conectada de novo.";
  return `${saidas} A lista continua na Meta: para apagar, abra Públicos no Gerenciador de Anúncios.`;
}

/** Antes de desconectar ou de trocar de conta, com alguma lista já na Meta. */
export const AVISO_LISTAS_NA_META =
  "As listas que já estão na Meta continuam lá, e não conseguimos mais tirar ninguém delas. Se não quiser isso, apague-as antes no Gerenciador de Anúncios, em Públicos.";
export const temListaNaMeta = (publicos: readonly PublicoDaTela[]): boolean => publicos.some((p) => p.meta?.jaExisteLa);

/** A pergunta antes de escolher ou trocar a conta da Meta. `null` = nada a avisar. */
export function perguntaDaConta(publicos: readonly PublicoDaTela[], conta: string): string | null {
  const ligadas = publicos.filter((p) => p.meta?.ligado).length;
  const vao = ligadas === 1
    ? `1 lista ligada será criada e mandada para a conta ${conta} na próxima rodada.`
    : `As ${numero(ligadas)} listas ligadas serão criadas e mandadas para a conta ${conta} na próxima rodada.`;
  return [temListaNaMeta(publicos) && AVISO_LISTAS_NA_META, ligadas > 0 && vao].filter(Boolean).join(" ") || null;
}

/** O que falta na conexão, embaixo da situação. `null` = o erro já diz. */
export const problemaNaCelula = (problema: string | null, erro: string | null): string | null =>
  erro && /conectad|conecte|escolh/i.test(erro) ? null : problema;

/** O que a tela de Anúncios acrescenta antes de desconectar, a partir da leitura dos públicos. `status: null` = sem resposta. */
export function avisoAoDesconectar(status: number | null, corpo: unknown): string | null {
  // Sem sessão ou permissão não há o que ler. Jornada desligada não apaga a lista que já está na Meta.
  const desligada = status === 403 && (corpo as { code?: unknown } | null)?.code === "jornada_desligada";
  if (!desligada && (status === 401 || status === 403 || status === 404)) return null;
  const publicos = (corpo as { publicos?: unknown } | null)?.publicos;
  if (status === 200 && Array.isArray(publicos)) return temListaNaMeta(publicos as PublicoDaTela[]) ? AVISO_LISTAS_NA_META : null;
  return "Se a loja mandou listas para a Meta, elas continuam lá, e não conseguimos mais tirar ninguém delas. Se não quiser isso, apague-as antes no Gerenciador de Anúncios, em Públicos.";
}

export function recadoDeLigada(p: PublicoDaTela | undefined, declaradaEm: string | null, plataforma: Plataforma): string {
  if (p && jaNaMeta(p, plataforma)) return `Lista ligada. ${JA_NA_META}`;
  if (p && (p.liberadas === null || (declaradaEm && antesDaDeclaracao(p, declaradaEm)))) return `Lista ligada. ${RECONTA_E_VAI}`;
  if (p?.liberadas != null && p.liberadas < MINIMO) {
    const quem = plataforma === "meta" ? "A Meta" : "O Google";
    return `Lista ligada. ${quem} só usa com ${MINIMO} pessoas ou mais: ela sai quando chegar lá.`;
  }
  return "Lista ligada. Ela vai na próxima rodada.";
}

// --- Montar um público ---------------------------------------------------------------------------

/** Mesma regra em outra ordem de chaves, ou com o funil "todos" escrito ou não, não é mudança. */
export function regraMudou(a: Regra, b: Regra): boolean {
  const forma = (r: Regra) => JSON.stringify([r.base, r.base === "no_grupo" ? 1 : r.dias, r.valor ?? null, r.produto ?? null, r.funil && r.funil !== "todos" ? r.funil : null]);
  return forma(a) !== forma(b);
}

/** A pergunta antes de gravar uma regra nova numa lista ligada. `null` = não está ligada: grava direto. */
export function textoDaMudanca(p: PublicoDaTela, achadas: number): string | null {
  const ligadas = (["meta", "google"] as const).filter((pl) => p[pl]?.ligado);
  if (ligadas.length === 0) return null;
  const onde = ligadas.map((pl) => `${pl === "meta" ? "na" : "no"} ${PLATAFORMA[pl].nome}`).join(" e ");
  const efeito = p.ativa
    ? "entram as pessoas novas e saem as que não cumprem mais"
    : "saem as que não cumprem mais; parada, ninguém entra";
  return `Esta lista está ligada ${onde}: na próxima rodada ${efeito}. ${numero(achadas)} ${achadas === 1 ? "cumpre" : "cumprem"} a regra hoje.`;
}

export type Formulario = { base: Regra["base"]; dias: string; valor: string; produto: string; funil: string };
export { BASES };
export const comProduto = (base: Regra["base"]): boolean => base === "viu_produto" || base === "sacola";

/** "1.250,50" → 1250.5. Ponto com 1 ou 2 dígitos no fim é decimal: "99.90" → 99.9. */
function emReais(texto: string): number {
  const t = texto.trim();
  const centavos = /\.\d{1,2}$/.exec(t)?.[0];
  return Number(centavos ? t.slice(0, -centavos.length).replace(/[.,]/g, "") + centavos : t.replace(/\./g, "").replace(",", "."));
}

export function regraDoFormulario(f: Formulario): { regra: Regra } | { falta: string } {
  const noGrupo = f.base === "no_grupo";
  const dias = noGrupo ? 1 : Number(f.dias);
  if (!Number.isInteger(dias) || dias < 1 || dias > 365) return { falta: "O período vai de 1 a 365 dias." };
  const valor = emReais(f.valor);
  if (f.base === "acima_de" && !(valor > 0 && valor <= 10_000_000)) return { falta: "Diga o valor mínimo do pedido." };
  const produto = f.produto.trim();
  const lida = esquemaDaRegra.safeParse({
    base: f.base,
    dias,
    ...(f.base === "acima_de" ? { valor } : {}),
    ...(comProduto(f.base) && produto ? { produto } : {}),
    // Um filtro só: o produto, quando há, vale no lugar do funil.
    ...(!noGrupo && f.base !== "acima_de" && !(comProduto(f.base) && produto) && f.funil !== "todos" ? { funil: f.funil } : {}),
  });
  return lida.success ? { regra: lida.data } : { falta: "Confira os filtros do público." };
}

import "server-only";
/**
 * O que a tela Encerramentos mostra, já em texto. A parte que não deu para ler volta nula, com o nome em `falhas`: lista vazia
 * quer dizer "não há nenhuma", e a tela não afirma isso sem ter lido.
 */
import { listPlatformAdmins } from "@/lib/admin-guard";
import { tenantGrantsPlan } from "@/lib/billing/entitlements";
import { contarAcessosVencidos, exclusoesParadas, lerChave, lojasEncerradasAte, lojasSemDono, ultimasExclusoes, type LojaEncerrada } from "@/lib/stores/encerramentos";
import { conteudoDasLojas, type ConteudoDaLoja } from "@/lib/stores/exclusao-de-loja";

import { GUARDAR, IMPEDE } from "./destinos";
import { apagarAte, DIAS_DE_FOLGA, faseDaLoja, podeApagarSemToque, somarDias, type Fase } from "./prazo";

/** O que sai se a loja for apagada. `tabelas`: da mais cheia para a mais vazia. */
export type OQueSai = { resumo: string; tabelas: [nome: string, linhas: string][] };
/**
 * `nome` nulo: a loja já saiu, e só falta terminar o resto. `ativa`: a tela a mostra no ar, e o servidor recusa se isso mudou.
 * `trava`: por que não dá para apagar agora.
 */
export type LojaNaTela = { id: string; nome: string | null; ativa: boolean; quando: string; sai: OQueSai | null; trava: string | null };
export type TelaDosEncerramentos = {
  falhas: string[];
  /** `naManha`: quantas lojas sairiam na próxima manhã com a chave ligada. */
  chave: { ligada: boolean; mudou: string | null; naManha: string } | null;
  paradas: LojaNaTela[] | null;
  vencidas: LojaNaTela[] | null;
  aVencer: LojaNaTela[] | null;
  /** Encerradas com mais de 30 dias pela frente. */
  noPrazo: LojaNaTela[] | null;
  semDono: LojaNaTela[] | null;
  acessosVencidos: number | null;
  ultimas: { id: string; loja: string; texto: string }[] | null;
};

/** O que a ficha da loja oferece em cada situação. A que começou a sair o banco não deixa voltar. */
const COMO_TIRAR_O_PLANO = {
  no_ar: "Para apagar, suspenda antes na ficha dela: o plano é cancelado junto.",
  encerrada: "Se ela voltou, reative. Para apagar, revogue o plano na ficha dela, ou cancele a assinatura no Stripe.",
  saindo: "Revogue o plano na ficha dela, ou cancele a assinatura no Stripe.",
};
type Situacao = keyof typeof COMO_TIRAR_O_PLANO;

const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format;
const dia = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format;
const quantos = (n: number, um: string, varios: string) => `${numero(n)} ${n === 1 ? um : varios}`;

function tamanho(bytes: number): string {
  if (bytes >= 1e9) return `${numero(bytes / 1e9)} GB`;
  return bytes >= 1e6 ? `${numero(bytes / 1e6)} MB` : `${numero(Math.ceil(bytes / 1e3))} KB`;
}

/** Fora o que fica por lei. */
function emTexto({ linhas, arquivos, bytes, logins }: ConteudoDaLoja): OQueSai {
  const tabelas = Object.entries(linhas).filter(([tabela, n]) => n > 0 && !(tabela in GUARDAR)).sort((a, b) => b[1] - a[1]);
  const total = tabelas.reduce((soma, [, n]) => soma + n, 0);
  return {
    resumo: `${quantos(total, "linha", "linhas")} em ${quantos(tabelas.length, "tabela", "tabelas")}, ${quantos(arquivos, "arquivo", "arquivos")}${arquivos ? ` (${tamanho(bytes)})` : ""} e ${quantos(logins, "login", "logins")}`,
    tabelas: tabelas.map(([tabela, n]) => [tabela, numero(n)]),
  };
}

/** `semToque`: a chave está ligada, e nada trava esta loja. */
function quandoSai(loja: LojaEncerrada, agora: Date, semToque: boolean): string {
  const prazo = apagarAte(loja.encerradaEm);
  const venceu = faseDaLoja(loja.encerradaEm, agora) === "vencida";
  const daRotina = podeApagarSemToque(loja, agora)
    ? " Com a chave ligada, a rotina tenta toda manhã. Quando não consegue, o sino diz por quê."
    : ` Com a chave ligada, sai sozinha a partir de ${dia(somarDias(prazo, -DIAS_DE_FOLGA))}.`;
  return `${loja.suspensa ? "Suspensa" : "Encerrada"} em ${dia(loja.encerradaEm)}. ${venceu ? "O prazo venceu em" : "Apagar até"} ${dia(prazo)}.${semToque && !loja.suspensa ? daRotina : ""}`;
}

/** Sem número: a lista de lojas não foi lida. */
function naProximaManha(lojas?: number): string {
  if (lojas === undefined) return "Não deu para ler quantas lojas saem na próxima manhã.";
  if (lojas === 0) return "Na próxima manhã não sai nenhuma loja.";
  return `Na próxima manhã já ${lojas === 1 ? "sai 1 loja" : `saem ${numero(lojas)} lojas`}.`;
}

export async function carregarTela(agora: Date = new Date()): Promise<TelaDosEncerramentos> {
  const falhas: string[] = [];
  const tentar = async <T>(oQue: string, ler: () => Promise<T>): Promise<T | null> => {
    try {
      return await ler();
    } catch (e) {
      console.error(`[encerramentos] tela, ${oQue}: ${e instanceof Error ? e.message : String(e)}`);
      falhas.push(oQue);
      return null;
    }
  };

  const [encerradas, todasSemDono, paradas, ultimas, chave, admins, acessosVencidos] = await Promise.all([
    tentar("lojas encerradas", () => lojasEncerradasAte(agora)),
    tentar("lojas sem dono", lojasSemDono),
    tentar("exclusões por terminar", exclusoesParadas),
    tentar("últimas exclusões", ultimasExclusoes),
    tentar("chave", lerChave),
    listPlatformAdmins(),
    tentar("registros de acesso", () => contarAcessosVencidos(agora)),
  ]);

  const jaComecou = new Set(paradas?.map((p) => p.loja));
  const daFase = (fase: Fase) => encerradas?.filter((l) => faseDaLoja(l.encerradaEm, agora) === fase && !jaComecou.has(l.id));
  const [vencidas, aVencer, noPrazo] = [daFase("vencida"), daFase("a_vencer"), daFase("no_prazo")];
  const semDono = todasSemDono?.filter((l) => !jaComecou.has(l.id));
  const ids = [...new Set([...jaComecou, ...[vencidas, aVencer, noPrazo, semDono].flatMap((lojas) => (lojas ?? []).map((l) => l.id))])];
  const [contagem, comPlano] = await Promise.all([
    ids.length ? tentar("quanto cada loja guarda", async () => (await conteudoDasLojas(ids)).lojas) : null,
    tentar("planos valendo", async () => new Set((await Promise.all(ids.map(async (id) => ((await tenantGrantsPlan(id)) ? id : "")))).filter(Boolean))),
  ]);

  const trava = (id: string, situacao: Situacao): string | null => {
    const impede = Object.keys(IMPEDE).find((tabela) => contagem?.get(id)?.linhas[tabela]);
    if (impede) return `Não pode ser apagada: ${IMPEDE[impede]}.`;
    return comPlano?.has(id) ? `Tem um plano valendo. ${COMO_TIRAR_O_PLANO[situacao]}` : null;
  };
  const naTela = (id: string, nome: string | null, quando: string, situacao: Situacao): LojaNaTela => {
    const guarda = contagem?.get(id);
    return { id, nome, ativa: situacao === "no_ar", quando, sai: guarda ? emTexto(guarda) : null, trava: nome === null ? null : trava(id, situacao) };
  };
  const encerrada = (l: LojaEncerrada) => naTela(l.id, l.nome, quandoSai(l, agora, chave?.ligada === true && trava(l.id, "encerrada") === null), "encerrada");
  // A que já saiu parou entre ela e o fim, ou voltou a esta lista porque chegou dado depois. O que resta está na contagem.
  const porTerminar = (p: { nome: string | null; comecou: Date }) =>
    `A exclusão começou em ${dia(p.comecou)}${p.nome === null ? ". A loja já saiu, e falta terminar." : " e parou no meio. O que saiu não volta."}`;
  const quemMudou = (login: string | null): string => {
    const admin = admins.find((a) => a.authUserId === login);
    if (admin) return admin.email ?? "um administrador sem e-mail no cadastro";
    // A tela só abre para um administrador: lista vazia é leitura que falhou.
    return admins.length ? "um administrador que já saiu" : "um administrador";
  };

  return {
    falhas,
    chave: chave && {
      ligada: chave.ligada,
      mudou: chave.em && `${chave.ligada ? "Ligada" : "Desligada"} em ${dia(chave.em)} por ${quemMudou(chave.por)}.`,
      // A próxima rodada vem em até um dia: entra também quem chega ao ponto até lá.
      naManha: naProximaManha(encerradas?.filter((l) => podeApagarSemToque(l, somarDias(agora, 1)) && trava(l.id, "encerrada") === null).length),
    },
    paradas: paradas?.map((p) => naTela(p.loja, p.nome, porTerminar(p), "saindo")) ?? null,
    vencidas: vencidas?.map(encerrada) ?? null,
    aVencer: aVencer?.map(encerrada) ?? null,
    noPrazo: noPrazo?.map(encerrada) ?? null,
    semDono: semDono?.map((l) => naTela(l.id, l.nome, `No ar desde ${dia(l.criadaEm)}, sem nenhum dono.`, "no_ar")) ?? null,
    acessosVencidos,
    ultimas: ultimas?.map((u) => ({
      id: u.id,
      loja: u.loja,
      texto: `${dia(u.terminou ?? u.comecou)}${u.automatica ? ", sem o toque" : ""}: ${emTexto(u).resumo}. ${quantos(u.acessos, "registro de acesso guardado", "registros de acesso guardados")}.`,
    })) ?? null,
  };
}

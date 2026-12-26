import "server-only";
/**
 * O único caminho que apaga uma loja. Não tem volta. Cada passo aceita ser repetido: parou no meio, chamar de novo segue de
 * onde parou.
 * Spec: docs/superpowers/specs/2026-12-25-exclusao-de-loja-encerrada-design.md.
 */
import { aindaCobra, encerrarLoja } from "@/lib/billing/encerrar-loja";
import { tenantGrantsPlan } from "@/lib/billing/entitlements";
import { getStripe } from "@/lib/billing/stripe";
import { SYSTEM_TENANT_ID } from "@/lib/billing/stripe-webhook";
import { chaveLigada, guardarAcessos } from "@/lib/stores/encerramentos";
import {
  abrirExclusao, apagarArquivos, apagarLinhas, apagarLogin, conteudoDasLojas, exclusaoAberta, fecharExclusao, lojaParaApagar, loginsSoDaLoja,
  marcarEncerrada, type ConteudoDaLoja, type ExclusaoAberta, type LojaParaApagar,
} from "@/lib/stores/exclusao-de-loja";
import { numerosDaLoja } from "@/lib/stores/jornada-whatsapp";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { APAGAR, GUARDAR, IMPEDE, semDestino } from "./destinos";
import { mesmoNome } from "./mesmo-nome";
import { paginasNoCache, tirarDoCache } from "./paginas";
import { soltarParceiros } from "./parceiros";
import { podeApagarSemToque } from "./prazo";

/**
 * O admin da plataforma, com o nome da loja que ele digitou, ou a rotina, com a chave ligada. `viuAtiva`: a página em que ele
 * pediu dizia que ela está ativa.
 */
export type QuemApaga = { admin: string; nome: string; viuAtiva: boolean } | "rotina";

/** `nao_existe`: nem a loja nem uma exclusão pela metade. `recusada`: não pode sair, ou ainda não. `falhou`: vale tentar de novo. */
export type MotivoDaRecusa = "nao_existe" | "nome_errado" | "recusada" | "falhou";
type Recusa = { ok: false; motivo: MotivoDaRecusa; mensagem: string };
/** `faltaram`: os parceiros que não saíram e não travam, tendo a loja sido apagada ou não. O acesso deles já foi tirado daqui. */
export type Exclusao = ({ ok: true; linhas: number; arquivos: number; logins: number } | Recusa) & { faltaram: string[] };

/** Vai junto da resposta, dê certo ou não: tentar de novo não acha mais o que faltou. */
export const avisoDosQueFaltaram = (faltaram: string[]) => (faltaram.length ? ` Não consegui desligar ${faltaram.join(" nem ")}: confira por lá.` : "");

export const DEPS = {
  chaveLigada,
  loja: lojaParaApagar,
  exclusaoAberta,
  conteudo: async (tenantId: string) => {
    const { tabelas, lojas } = await conteudoDasLojas([tenantId]);
    return { tabelas, loja: [...lojas.values()][0] };
  },
  temPlano: tenantGrantsPlan,
  aindaCobra: (tenantId: string) => aindaCobra({ supabase: getSupabaseAdmin(), stripe: getStripe, tenantId }),
  encerrar: (tenantId: string) => encerrarLoja({ supabase: getSupabaseAdmin(), stripe: getStripe, tenantId }),
  marcarEncerrada,
  numeros: numerosDaLoja,
  soltarParceiros,
  logins: loginsSoDaLoja,
  paginasNoCache,
  tirarDoCache,
  abrirExclusao,
  guardarAcessos,
  apagarArquivos,
  apagarLogin,
  apagarLinhas,
  fecharExclusao,
};
export type DepsDoApagar = typeof DEPS;

/** Uma volta apaga tudo; a segunda pega o que chegou no meio (um webhook, um clique). Mais que isso é defeito. */
const VOLTAS = 3;

/** O motivo, sem dizer se algo já saiu: isso quem acrescenta é apagarLoja, que sabe se a exclusão já tinha começado. */
const recusar = (motivo: MotivoDaRecusa, mensagem: string): Recusa => ({ ok: false, motivo, mensagem });
const naoExiste = recusar("nao_existe", "Loja não encontrada.");
const reativada = recusar(
  "recusada", "Esta loja foi reativada enquanto eu a desligava, e por isso fica. O WhatsApp e os parceiros já tinham saído: ela precisa ligar de novo.",
);

function ondeParou(comecou: boolean, desligando: boolean): string {
  if (comecou) return "A exclusão parou no meio, e o que saiu não volta. Tente de novo para continuar.";
  return desligando ? "Nenhum dado saiu, mas a loja pode já estar encerrada e sem os parceiros. Tente de novo." : "Nada foi apagado agora.";
}

/** Quem pede pode apagar esta loja? */
async function conferirPedido(tenantId: string, loja: LojaParaApagar | null, quem: QuemApaga, agora: Date, deps: DepsDoApagar) {
  // Lida a cada conferência: desligar a chave no meio da rodada vale na hora.
  if (quem === "rotina" && !(await deps.chaveLigada())) return recusar("recusada", "A chave de apagar sem o toque está desligada.");
  // Sem a loja, só falta terminar uma exclusão que já foi conferida.
  if (!loja) return null;
  if (tenantId === SYSTEM_TENANT_ID) return recusar("recusada", "Esta é a loja do sistema: os planos e o histórico da plataforma são dela, e ela não pode ser apagada.");
  if (quem === "rotina") {
    const naHora = loja.encerradaEm && podeApagarSemToque({ suspensa: loja.suspensa, encerradaEm: loja.encerradaEm }, agora);
    if (!naHora) return recusar("recusada", "Esta loja só sai com o toque de um administrador.");
  } else if (!mesmoNome(quem.nome, loja.nome)) {
    return recusar("nome_errado", "O nome digitado não é o desta loja.");
  } else if (loja.status === "active" && !quem.viuAtiva) {
    // A página pode estar aberta desde antes de alguém reativar, e o plano que a protegeria foi cancelado quando ela encerrou.
    return recusar("recusada", "Esta loja está ativa, e a página que você abriu dizia que não. Atualize a página e confira.");
  }
  return null;
}

/** O que a loja guarda pode sair? */
function conferirConteudo(tabelas: string[], conteudo: ConteudoDaLoja) {
  const impede = Object.keys(IMPEDE).find((t) => conteudo.linhas[t]);
  if (impede) return recusar("recusada", `Esta loja não pode ser apagada: ${IMPEDE[impede]}.`);
  const novas = semDestino(tabelas);
  if (novas.length) return recusar("recusada", `Falta dizer no código o que acontece com ${novas.join(", ")}.`);
  return null;
}

/**
 * O plano, e a assinatura paga que o banco não conhece, seriam cancelados sem ninguém ver. Colado no desligar, que é quem cancela,
 * e o plano por último, porque o Stripe demora.
 */
async function conferirCobranca(tenantId: string, ativa: boolean, deps: DepsDoApagar) {
  if (await deps.aindaCobra(tenantId)) {
    return recusar("recusada", `Esta loja ainda tem uma assinatura no Stripe. ${ativa ? "Suspenda a loja antes, que ela é cancelada junto." : "Cancele por lá antes."}`);
  }
  if (await deps.temPlano(tenantId)) {
    const comoTirar = ativa ? "Suspenda a loja antes, que o plano é cancelado junto." : "Revogue o plano na página dela, ou cancele a assinatura no Stripe.";
    return recusar("recusada", `Esta loja tem um plano valendo. ${comoTirar}`);
  }
  return null;
}

/** Na segunda conferência a loja já foi desligada, e só dizer que nada saiu esconderia isso. */
const depoisDeDesligar = (r: Recusa | null): Recusa | null => r && { ...r, mensagem: `${r.mensagem} A loja já está encerrada e sem os parceiros.` };

/** Para de cobrar e de mandar, e solta os parceiros. Devolve os que não saíram e não travam. A loja encerra, mas nenhum dado sai. */
async function desligar(tenantId: string, loja: LojaParaApagar, deps: DepsDoApagar): Promise<Recusa | string[]> {
  const encerrada = await deps.encerrar(tenantId);
  if (encerrada.error !== null) return recusar("falhou", `${encerrada.error.replace(/\.$/, "")}.`);
  if (loja.status === "active" || encerrada.assinaturas) await deps.marcarEncerrada(tenantId);
  // Há um instante não havia nenhuma. Alguém quis esta loja: agora ela só sai com outro toque.
  if (encerrada.assinaturas) {
    return recusar(
      "recusada", "A loja está encerrada, mas alguém assinou um plano para ela enquanto eu a desligava, e a assinatura foi cancelada junto. Confira a cobrança no Stripe antes de tentar de novo.",
    );
  }
  if (!encerrada.whatsappSaiu) {
    return recusar("falhou", "A loja está encerrada, mas um número oficial do WhatsApp não desligou na Zernio. Tente de novo.");
  }
  // A linha do número é o único jeito de achar a conta que ainda termine de nascer na Zernio. Quem a solta é o cron da Jornada.
  if ((await deps.numeros(tenantId)).length) {
    return recusar("recusada", "A loja está encerrada, mas o número oficial do WhatsApp acabou de sair, e a conferência final leva até um dia. Volte amanhã.");
  }
  const { presos, faltaram } = await deps.soltarParceiros(tenantId);
  if (presos.length) return recusar("falhou", `A loja está encerrada, mas não consegui desligar ${presos.join(" nem ")}. Tente de novo.`);
  return faltaram;
}

/**
 * Um login por vez, relendo quem só serve a esta loja: quem entrou em outra no meio do caminho fica. As sessões e o aceite dos
 * termos caem com o login, e com eles os acessos que ainda não estavam gravados: por isso a cópia vem antes.
 */
async function tirarLogins(tenantId: string, deps: DepsDoApagar): Promise<void> {
  let deAntes: string | undefined;
  for (;;) {
    const [login] = await deps.logins(tenantId);
    if (!login) return;
    if (login === deAntes) throw new Error("login: respondeu que apagou, e ele continua lá");
    deAntes = login;
    await deps.guardarAcessos(tenantId, [login]);
    await deps.apagarLogin(login);
  }
}

/** O que ainda tem de sair: as tabelas com linha, fora o que fica de propósito, e os arquivos. */
export function oQueSobra({ linhas, arquivos }: ConteudoDaLoja): string[] {
  return [...Object.keys(linhas).filter((t) => linhas[t] > 0 && !(t in GUARDAR)), ...(arquivos ? ["arquivos"] : [])];
}

/** Apaga até a contagem voltar vazia, fora o que fica de propósito. Devolve quantos registros de acesso ficaram. */
async function esvaziar(tenantId: string, primeiro: ConteudoDaLoja, deps: DepsDoApagar): Promise<number> {
  let conteudo = primeiro;
  for (let volta = 1; ; volta += 1) {
    const sobra = oQueSobra(conteudo);
    if (!sobra.length) return conteudo.linhas.access_records ?? 0;
    if (volta > VOLTAS) throw new Error(`ainda há dado em ${sobra.join(", ")}`);
    await deps.apagarArquivos(tenantId);
    for (const tabela of APAGAR) if (conteudo.linhas[tabela]) await deps.apagarLinhas(tabela, tenantId, conteudo.linhas[tabela]);
    conteudo = (await deps.conteudo(tenantId)).loja;
  }
}

export async function apagarLoja(tenantId: string, quem: QuemApaga, deps: DepsDoApagar = DEPS, agora: Date = new Date()): Promise<Exclusao> {
  let aberta: ExclusaoAberta | null = null;
  let desligando = false;
  let faltaram: string[] = [];
  const semSair = (r: Recusa): Exclusao => ({ ...r, faltaram, mensagem: `${r.mensagem} ${aberta ? "A exclusão já tinha começado, e o que saiu não volta." : "Nada foi apagado."}` });
  try {
    let loja = await deps.loja(tenantId);
    aberta = await deps.exclusaoAberta(tenantId);
    if (!loja && !aberta) return { ...naoExiste, faltaram };
    const doPedido = await conferirPedido(tenantId, loja, quem, agora, deps);
    if (doPedido) return semSair(doPedido);
    const { tabelas, loja: conteudo } = await deps.conteudo(tenantId);
    if (loja) {
      const recusa = conferirConteudo(tabelas, conteudo) ?? (await conferirCobranca(tenantId, loja.status === "active", deps));
      if (recusa) return semSair(recusa);
      desligando = true;
      const saida = await desligar(tenantId, loja, deps);
      if (!Array.isArray(saida)) return semSair(saida);
      faltaram = saida;
      // Até aqui passaram segundos, ou minutos: outro toque pode ter terminado, e a loja pode ter voltado ou ganhado um plano. O
      // Stripe, que demora, vem antes de reler a loja: entre ver que ela pode sair e abrir o registro cabe só uma consulta.
      const daCobranca = await conferirCobranca(tenantId, false, deps);
      loja = await deps.loja(tenantId);
      if (!loja && !aberta) return { ...naoExiste, faltaram };
      const mudou = loja?.status === "active" ? reativada : depoisDeDesligar((await conferirPedido(tenantId, loja, quem, agora, deps)) ?? daCobranca);
      if (mudou) return semSair(mudou);
    }

    aberta ??= await deps.abrirExclusao({ tenantId, encerradaEm: loja?.encerradaEm ?? agora, pedidaPor: quem === "rotina" ? null : quem.admin, conteudo });
    // Entre a conferência e aqui ela voltou, ou outro toque a apagou: quem segura é o banco.
    if (!aberta) return (await deps.loja(tenantId)) ? semSair(reativada) : { ...naoExiste, faltaram };
    await tirarLogins(tenantId, deps);
    const paginas = await deps.paginasNoCache(tenantId);
    let acessos: number;
    try {
      acessos = await esvaziar(tenantId, conteudo, deps);
    } finally {
      // Mesmo parando no meio: na próxima vez o endereço das páginas já pode ter saído do banco.
      deps.tirarDoCache(paginas);
    }
    await deps.fecharExclusao(aberta.id, acessos);

    const linhas = Object.entries(aberta.linhas).reduce((soma, [tabela, n]) => (tabela in GUARDAR ? soma : soma + n), 0);
    return { ok: true, linhas, arquivos: aberta.arquivos, logins: aberta.logins, faltaram };
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    console.error(`[encerramentos] ${tenantId}: ${erro}`);
    return { ...recusar("falhou", `${ondeParou(aberta !== null, desligando)} (${erro})`), faltaram };
  }
}

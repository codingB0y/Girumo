import "server-only";

import { chaveDoTelefone } from "@/lib/pages/phone";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { marcasDasVisitas, pessoaDoVisitante } from "@/lib/stores/jornada-origem";
import * as store from "@/lib/stores/jornada-quem";
import { fichaDaPessoa } from "@/lib/stores/jornada-relatorio";
import { visitantePeloCodigo } from "@/lib/stores/jornada-visitas";

import {
  agruparToques, aparelhosDivididos, cartaoDaFicha, cartaoDoAparelho, completarCodigos, comprasDosGrupos, comprouDesdeOToque,
  corteDoCadastro, juntarRespostas, linhasDeHoje, navegadorEsquecido, quemRespondeuOQuiz, respostasDasConversas,
} from "./quem-montar";
import type { CartaoDaPessoa, LinhaDeHoje } from "./quem";
import type { FichaDaPessoa } from "./pessoas";

/** As duas leituras da vendedora. Quem confere papel, loja ligada e teto é a rota. */

const DIA_MS = 24 * 3_600_000;
const DIAS_DO_TOQUE = 7;
/** A nota só olha os últimos 90 dias de visita. */
const DIAS_DA_HISTORIA = 90;
const LISTAS_POR_LOJA = 60;

export const listasDemais = (tenantId: string): Promise<boolean> =>
  checkRateLimit(`jornada-hoje:loja:${tenantId}`, LISTAS_POR_LOJA, 60_000, { maxSeFalhar: 15 });

/** Respostas do quiz e do chat, pelos telefones que são só dela. Navegador sem pessoa não tem. */
async function cartao(tenantId: string, ficha: FichaDaPessoa, ve: boolean): Promise<CartaoDaPessoa> {
  const telefones = ficha.anonima ? [] : await store.telefonesDasPessoas(tenantId, [ficha.id]);
  const corte = corteDoCadastro([ficha.desde, ...ficha.visitas.map((v) => v.em)].flatMap((d) => (d ? [d] : [])));
  const cadastros = (await store.cadastrosDosTelefones(tenantId, telefones.map((t) => t.value), false))
    .filter((c) => Date.parse(c.created_at) >= corte);
  const conversas = await store.conversasDosCadastros(tenantId, cadastros.map((c) => c.id));
  const versoes = await store.versoesDosFluxos(
    tenantId, [...new Set(conversas.map((c) => c.flow_id))], [...new Set(conversas.map((c) => c.flow_version))],
  );
  // A ficha não diz a marca do link, e o cartão só fala de onde vieram as duas visitas mais novas.
  const doCartao = ficha.visitas.filter((v) => v.medida).slice(0, 2);
  const marcas = await marcasDasVisitas(tenantId, doCartao.flatMap((v) => (v.tipo === "grupo" ? [v.id] : [])));
  return cartaoDaFicha({
    ficha, marcas, ve, agora: new Date(),
    respondeuQuiz: cadastros.some((c) => (c.tags ?? []).length > 0),
    // O quiz guarda só o rótulo escolhido; o chat, pergunta e opção. Os dois saem como foram marcados.
    respostas: juntarRespostas(cadastros.flatMap((c) => c.tags ?? []), respostasDasConversas(conversas, versoes)),
  });
}

/** `null`: ninguém desta loja com esse número. */
export async function quemPeloTelefone(tenantId: string, telefone: string, ve: boolean): Promise<CartaoDaPessoa | null> {
  const chave = chaveDoTelefone(telefone);
  const pessoa = chave ? await store.pessoaDoTelefone(tenantId, chave) : null;
  const ficha = pessoa ? await fichaDaPessoa(tenantId, pessoa) : null;
  return ficha ? cartao(tenantId, ficha, ve) : null;
}

/** `null`: código desconhecido, vencido, de outra loja ou de quem foi esquecida. */
export async function quemPeloCodigo(tenantId: string, codigo: string, ve: boolean): Promise<CartaoDaPessoa | null> {
  const achado = await visitantePeloCodigo(tenantId, codigo, new Date());
  if (!achado || navegadorEsquecido(achado.visitante)) return null;
  const doNavegador = await pessoaDoVisitante(tenantId, achado.visitanteId);
  const provas = await store.provasNosNavegadores(tenantId, [achado.visitanteId]);
  if (aparelhosDivididos(provas, [{ id: achado.visitanteId, person_id: doNavegador }]).size > 0) {
    return cartaoDoAparelho(await store.visitasAnonimas(tenantId, [achado.visitanteId], null), new Date());
  }
  const ficha = await fichaDaPessoa(tenantId, achado.pessoaId ?? doNavegador ?? achado.visitanteId);
  return ficha ? cartao(tenantId, ficha, ve) : null;
}

/** Quem tocou no WhatsApp nos últimos 7 dias e não tem venda paga desde o primeiro toque. */
export async function paraChamarHoje(tenantId: string, ve: boolean): Promise<LinhaDeHoje[]> {
  const agora = new Date();
  const desde = (dias: number) => new Date(agora.getTime() - dias * DIA_MS).toISOString();
  const toques = await store.toquesNoWhatsapp(tenantId, desde(DIAS_DO_TOQUE));
  if (toques.length === 0) return [];
  const ids = [...new Set(toques.map((t) => t.visitor_id))];
  const [tocados, provas] = await Promise.all([store.navegadoresPorId(tenantId, ids), store.provasNosNavegadores(tenantId, ids)]);
  const divididos = aparelhosDivididos(provas, tocados);
  const grupos = agruparToques(toques, tocados, divididos);
  const pessoas = [...grupos.values()].flatMap((g) => (g.pessoa ? [g.pessoa] : []));
  const anonimos = [...grupos.values()].flatMap((g) => (g.pessoa ? [] : [g.navegador]));
  // As de um aparelho dividido entram só para saber se alguém dele já comprou.
  const doAparelho = [...grupos.values()].flatMap((g) => [...(divididos.get(g.navegador) ?? [])]);

  const donos = await store.navegadoresDasPessoas(tenantId, pessoas);
  completarCodigos(grupos, donos);
  const [vendas, blingAtivo] = await Promise.all([
    store.vendasDe(tenantId, [...new Set([...pessoas, ...doAparelho])], [...new Set([...anonimos, ...donos.map((n) => n.id)])]),
    store.temBlingAtivo(tenantId),
  ]);
  const compras = comprasDosGrupos(grupos, vendas, donos, blingAtivo, divididos);
  for (const [chave, grupo] of grupos) if (comprouDesdeOToque(grupo, compras.get(chave))) grupos.delete(chave);

  const restam = [...grupos.values()];
  const aindaPessoas = restam.flatMap((g) => (g.pessoa ? [g.pessoa] : []));
  const [dasPessoas, anonimas, telefones, inicios] = await Promise.all([
    store.visitasDasPessoas(tenantId, aindaPessoas, desde(DIAS_DA_HISTORIA)),
    store.visitasAnonimas(tenantId, restam.flatMap((g) => (g.pessoa ? [] : [g.navegador])), desde(DIAS_DA_HISTORIA)),
    store.telefonesDasPessoas(tenantId, aindaPessoas),
    store.inicioDasPessoas(tenantId, aindaPessoas),
  ]);
  const cadastros = await store.cadastrosDosTelefones(tenantId, telefones.map((t) => t.value), true);
  const comQuiz = quemRespondeuOQuiz(telefones, cadastros, [
    ...inicios.map((p) => ({ pessoa: p.id, em: p.first_seen_at })),
    ...dasPessoas.flatMap((v) => (v.person_id ? [{ pessoa: v.person_id, em: v.started_at }] : [])),
  ]);
  return linhasDeHoje({ grupos, visitas: [...dasPessoas, ...anonimas], compras, comQuiz, agora, ve });
}

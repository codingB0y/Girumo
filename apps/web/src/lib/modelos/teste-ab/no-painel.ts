import "server-only";

import { resposta } from "@/lib/bio/painel-api";
import { getPublicSiteUrl } from "@/lib/brand";
import { ajustesDoSite } from "@/lib/stores/site-ajustes";
import { paginaDaLoja, publicadaDaPagina, salvarPagina, type PaginaDoEditor } from "@/lib/stores/site-paginas";
import {
  comecarTeste, encerrarTeste, gravarEnderecosDoTeste, marcarEscolha, resultadoDoTeste, testeDaPagina,
  ultimoTesteDaPagina, type LinhaDoTeste, type RecusaDoInicio,
} from "@/lib/stores/site-testes";
import { getJourneyEnabled } from "@/lib/stores/tenant-settings";

import { camposDoModelo } from "../campos";
import { conflito, naoAchou, recusa, type RespostaDaParada, type RespostaDoInicio, type RespostaDoTeste, type TesteNoPainel } from "../painel-api";
import { recusaDoModelo } from "../plano";
import { dominiosAtivos, invalidar, publicarAPagina } from "../publicacao";
import { mesmaFoto, paginasDoFunil } from "../publicar";
import { conteudoNaVersao, modeloPronto, type ModeloPronto } from "../registro";
import { avaliar } from "./avaliar";
import { camposDoTeste, lerVariacoes, type CampoDoTeste } from "./campos";

/** O que as rotas de `app/api/site/paginas/[id]/teste` fazem. A loja vem sempre da sessão. */

const SEM_JORNADA = "A Jornada está desligada nesta loja. O teste precisa dela para contar quem viu e quem chamou.";
const FORA_DO_AR = "Publique a página e deixe-a no ar para começar um teste.";
const SEM_MODELO = "O modelo desta página não está mais disponível.";
/** O teto de `site_tests.addresses`. */
const ENDERECOS_MAX = 8;

type Testaveis = { motivo: string | null; campos: (CampoDoTeste & { publicada: string })[] };

/** Os campos de título e botão que a página no ar tem preenchidos. */
async function testaveis(tenantId: string, pagina: PaginaDoEditor): Promise<Testaveis> {
  const nada = (motivo: string): Testaveis => ({ motivo, campos: [] });
  if (pagina.situacao !== "no_ar") return nada(FORA_DO_AR);
  const pronto = modeloPronto(pagina.modelo);
  const publicada = await publicadaDaPagina(tenantId, pagina.id);
  if (!pronto || !publicada) return nada(SEM_MODELO);
  const lidos = camposDoTeste(pronto.modelo, publicada.escondidas);
  if (!lidos.ok) return nada(lidos.motivo);
  // O texto como está guardado: é com ele que o banco confere o começo do teste.
  const campos = lidos.campos.flatMap((c) => {
    const texto = publicada.conteudo[c.campo];
    return typeof texto === "string" && texto.trim() ? [{ ...c, publicada: texto }] : [];
  });
  return campos.length ? { motivo: null, campos } : nada("Preencha um título ou um botão, publique e volte aqui.");
}

/** Os endereços da página como a Jornada grava a visita: `host/caminho`. */
async function enderecosDaPagina(tenantId: string, caminho: string): Promise<string[]> {
  const [ajustes, dominios] = await Promise.all([ajustesDoSite(tenantId), dominiosAtivos(tenantId)]);
  if (!ajustes) return [];
  return paginasDoFunil({ site: getPublicSiteUrl(), loja: ajustes.endereco, dominios, caminho }).map((p) => `${p.host}${p.path}`);
}

/**
 * Domínio ligado ou endereço mudado com o teste no ar: as visitas de lá também contam. Devolve os endereços como ficaram.
 */
async function somarEnderecos(tenantId: string, t: LinhaDoTeste, caminho: string): Promise<void> {
  const agora = await enderecosDaPagina(tenantId, caminho);
  const todos = [...new Set([...t.addresses, ...agora])].slice(0, ENDERECOS_MAX);
  if (todos.length > t.addresses.length) await gravarEnderecosDoTeste(tenantId, t.id, todos);
}

/** Para quem muda o endereço da página. Nunca derruba quem chamou. */
export async function levarTesteAoEndereco(tenantId: string, pageId: string, caminho: string): Promise<void> {
  try {
    const t = await ultimoTesteDaPagina(tenantId, pageId);
    if (t?.status === "rodando") await somarEnderecos(tenantId, t, caminho);
  } catch (e) {
    console.error(`[site] teste ${tenantId}: endereço novo não entrou na conta: ${(e as Error).message}`);
  }
}

/** null = não deu para calcular agora: a tela ainda mostra o teste, e dá para parar. */
async function resultado(tenantId: string, t: LinhaDoTeste, caminho: string): Promise<TesteNoPainel["resultado"]> {
  try {
    if (t.status === "rodando") await somarEnderecos(tenantId, t, caminho);
    const lido = await resultadoDoTeste(tenantId, t.id);
    const opcoes = lido?.opcoes ?? t.options.map(() => ({ pessoas: 0, converteram: 0 }));
    return { opcoes, fora: lido?.fora ?? 0, veredito: avaliar(opcoes) };
  } catch (e) {
    console.error(`[site] teste ${tenantId}: resultado não calculado: ${(e as Error).message}`);
    return null;
  }
}

async function noPainel(tenantId: string, pagina: PaginaDoEditor, t: LinhaDoTeste): Promise<TesteNoPainel> {
  const modelo = modeloPronto(pagina.modelo)?.modelo;
  return {
    id: t.id,
    campo: t.field,
    nomeDoCampo: (modelo && camposDoModelo(modelo).find((c) => c.id === t.field)?.nome) || t.field,
    opcoes: t.options,
    situacao: t.status,
    iniciadoEm: t.started_at,
    terminadoEm: t.ended_at,
    vencedorEscolhido: t.winner,
    motivoDaParada: t.reason,
    resultado: await resultado(tenantId, t, pagina.caminho),
  };
}

export async function verTeste(tenantId: string, id: string): Promise<Response> {
  const pagina = await paginaDaLoja(tenantId, id);
  if (!pagina) return naoAchou();
  const [ligada, { motivo, campos }, ultimo] = await Promise.all([
    getJourneyEnabled(tenantId), testaveis(tenantId, pagina), ultimoTesteDaPagina(tenantId, id),
  ]);
  return resposta({
    motivo: ligada ? motivo : SEM_JORNADA,
    jornadaLigada: ligada,
    campos: campos.map(({ campo, nome, nomeDaParte, max, publicada }) => ({ campo, nome, nomeDaParte, max, publicada })),
    teste: ultimo ? await noPainel(tenantId, pagina, ultimo) : null,
  } satisfies RespostaDoTeste, 200);
}

const RECUSA_DO_INICIO: Readonly<Record<RecusaDoInicio, string>> = {
  pagina_nao_no_ar: FORA_DO_AR,
  mudou: "A página publicada mudou. Recarregue e escolha de novo.",
  ja_existe: "Essa página já tem um teste rodando.",
};

export async function comecar(o: {
  tenantId: string;
  userId: string | null;
  id: string;
  campo: string;
  variacoes: unknown;
}): Promise<Response> {
  const { tenantId, id } = o;
  const pagina = await paginaDaLoja(tenantId, id);
  if (!pagina) return naoAchou();
  if (!(await getJourneyEnabled(tenantId))) return recusa(SEM_JORNADA, 409);
  // Texto novo na frente das visitas é publicar. Parar e escolher continuam livres.
  const fora = await recusaDoModelo(tenantId, pagina.modelo);
  if (fora) return fora;
  const { motivo, campos } = await testaveis(tenantId, pagina);
  if (motivo) return recusa(motivo, 409);
  const campo = campos.find((c) => c.campo === o.campo);
  if (!campo) return recusa("Esse campo não dá para testar.", 400, { campo: "campo" });
  const lidas = lerVariacoes(campo.publicada, o.variacoes, campo.max);
  if (!lidas.ok) return recusa(lidas.aviso, 400, { campo: "variacoes" });

  const feito = await comecarTeste({
    tenantId, pageId: id, campo: campo.campo, parte: campo.parte, opcoes: lidas.opcoes,
    enderecos: await enderecosDaPagina(tenantId, pagina.caminho), por: o.userId,
  });
  if (!feito.ok) return recusa(RECUSA_DO_INICIO[feito.motivo], 409);
  invalidar(tenantId, [pagina.caminho]);
  return resposta({ id: feito.id } satisfies RespostaDoInicio, 200);
}

const JA_PARADO = "Esse teste já parou.";

/** Parar é escolher: a `opcao` escolhida fica publicada (0 = a que já está). */
export async function parar(o: {
  tenantId: string;
  userId: string | null;
  id: string;
  teste: string;
  opcao: number;
}): Promise<Response> {
  const { tenantId, id, opcao } = o;
  const pagina = await paginaDaLoja(tenantId, id);
  const teste = pagina && (await testeDaPagina(tenantId, id, o.teste));
  if (!pagina || !teste) return naoAchou();
  if (teste.status !== "rodando") return recusa(JA_PARADO, 409);
  if (opcao >= teste.options.length) return recusa("Esse teste não tem essa opção.", 400, { campo: "opcao" });

  // O que a página tem de endereço agora fica no teste: depois de parado ninguém mais soma.
  await levarTesteAoEndereco(tenantId, id, pagina.caminho);

  if (opcao === 0) {
    if (!(await encerrarTeste(tenantId, teste.id))) return recusa(JA_PARADO, 409);
    invalidar(tenantId, [pagina.caminho]);
    return resposta({ opcao } satisfies RespostaDaParada, 200);
  }

  const publicada = await publicadaDaPagina(tenantId, id);
  const rascunho = { conteudo: pagina.rascunho, escondidas: pagina.escondidas, versaoDoModelo: pagina.versaoDoModelo };
  if (!publicada || !mesmaFoto(publicada, rascunho)) {
    return recusa(
      "Há mudanças não publicadas nesta página. Publique ou desfaça antes de escolher essa opção, ou mantenha a que está no ar.",
      409,
    );
  }
  const pronto: ModeloPronto | null = modeloPronto(pagina.modelo);
  const trazido = pronto && conteudoNaVersao(pronto, pagina.rascunho, pagina.versaoDoModelo);
  if (!pronto || !trazido) return recusa(SEM_MODELO, 409);

  const salvo = await salvarPagina(tenantId, id, pagina.rev, {
    rascunho: { ...trazido, [teste.field]: teste.options[opcao] } as PaginaDoEditor["rascunho"],
    versaoDoModelo: pronto.modelo.versao,
  });
  if (!salvo.ok) return conflito();

  let publicou: Response | null = null;
  let erro: unknown = null;
  try {
    publicou = await publicarAPagina({ tenantId, userId: o.userId, id, rev: salvo.rev, confirmar: [], escolhaDoTeste: true });
  } catch (e) {
    erro = e;
  }
  if (publicou?.status !== 200) {
    // A gravação pode ter acontecido mesmo com o erro: só o que continua na versão de antes é desfeito.
    const agora = await paginaDaLoja(tenantId, id);
    if (agora && agora.versao === pagina.versao) {
      const voltou = await salvarPagina(tenantId, id, agora.rev, {
        rascunho: pagina.rascunho, versaoDoModelo: pagina.versaoDoModelo,
      });
      if (!voltou.ok) console.error(`[site] teste ${tenantId}: o rascunho não voltou ao que era`);
      if (publicou) return publicou;
      throw erro;
    }
  }
  try {
    await marcarEscolha(tenantId, teste.id, opcao);
  } catch (e) {
    // A página já está com a escolhida: responder erro diria o contrário.
    console.error(`[site] teste ${tenantId}: escolha não anotada: ${(e as Error).message}`);
  }
  return resposta({ opcao } satisfies RespostaDaParada, 200);
}

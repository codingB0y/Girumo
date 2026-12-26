import "server-only";
/**
 * O que a rotina diária apaga sozinha com a chave "apagar sem o toque" ligada: a loja que o dono encerrou, três dias antes do
 * prazo; o que restou de uma exclusão que parou depois de a loja sair; e o registro de acesso que passou dos 6 meses. Com a
 * chave desligada, nada.
 */
import {
  apagarAcessosVencidos, chaveLigada, exclusoesParadas, gravarAvisosAoAdmin, lojasEncerradasAte, type AvisoAoAdmin,
} from "@/lib/stores/encerramentos";

import { apagarLoja, avisoDosQueFaltaram, type Exclusao } from "./apagar-loja";
import { avisoGeral } from "./avisar";
import { DIAS_DE_FOLGA, DIAS_PARA_APAGAR, numeroDaSemana, podeApagarSemToque, somarDias } from "./prazo";

/** Depois disto não começa outra loja: a função morre em 300 s (`maxDuration` do cron). As que sobraram ficam para amanhã. */
const TEMPO_MS = 150_000;

export const DEPS = {
  chaveLigada,
  apagarAcessos: apagarAcessosVencidos,
  paradas: exclusoesParadas,
  encerradas: lojasEncerradasAte,
  apagar: (tenantId: string) => apagarLoja(tenantId, "rotina"),
  gravar: gravarAvisosAoAdmin,
  relogio: Date.now,
};

/** `ficaram`: as que deviam sair e não saíram, por falha ou por falta de tempo. O sino diz por quê. */
export type ResumoDaRotina = { lojas: number; ficaram: number; acessos: number };

/** No botão, quem apagou lê isto na tela. O parceiro que ficou ligado só dá para dizer agora: na próxima vez não há mais como saber. */
function oQueAvisar(id: string, r: Exclusao, agora: Date): AvisoAoAdmin | null {
  const faltou = avisoDosQueFaltaram(r.faltaram);
  // Sempre no texto: depois que a loja sai do banco, é só isto que diz de qual o aviso fala.
  const loja = `Loja ${id.slice(0, 8)}`;
  // `nao_existe`: outro toque a terminou enquanto a rotina chegava nela.
  if (r.ok || r.motivo === "nao_existe") {
    return faltou ? avisoGeral(["faltaram", id, faltou], "Uma loja apagada deixou algo ligado num parceiro", `${loja}, já apagada.${faltou}`) : null;
  }
  const texto = r.mensagem + faltou;
  return avisoGeral(["ficou", id, numeroDaSemana(agora), texto], "A rotina não conseguiu apagar uma loja", `${loja}. ${texto}`, id);
}

/** Nulo: a chave está desligada. Erro: ela não foi lida, e nada sai; ou o sino não guardou um aviso, e as lojas já saíram. */
export async function apagarSemToque(agora: Date = new Date(), deps: typeof DEPS = DEPS): Promise<ResumoDaRotina | null> {
  if (!(await deps.chaveLigada())) return null;
  const fim = deps.relogio() + TEMPO_MS;
  let acessos = 0;
  try {
    acessos = await deps.apagarAcessos(agora);
  } catch (e) {
    // Não segura as lojas. O que ficou, avisarPendencias conta logo depois.
    console.error(`[encerramentos] os registros de acesso vencidos não saíram: ${e instanceof Error ? e.message : String(e)}`);
  }
  const encerradas = await deps.encerradas(somarDias(agora, DIAS_DE_FOLGA - DIAS_PARA_APAGAR));
  const semLoja = (await deps.paradas()).filter((p) => p.nome === null).map((p) => p.loja);
  const naHora = encerradas.filter((l) => podeApagarSemToque(l, agora)).map((l) => l.id);
  const fila = [...semLoja, ...naHora];

  let lojas = 0;
  let ficaram = 0;
  let mudos = 0;
  const tocar = async (aviso: AvisoAoAdmin) => {
    try {
      // A loja pode ter saído antes de a exclusão parar, e o banco não aceita aviso que aponte para ela.
      await deps.gravar([aviso]).catch(() => deps.gravar([{ ...aviso, tenant_id: null }]));
    } catch (e) {
      mudos += 1;
      console.error(`[encerramentos] o sino não guardou: ${aviso.message} (${e instanceof Error ? e.message : String(e)})`);
    }
  };
  for (const [i, id] of fila.entries()) {
    if (!(await deps.chaveLigada())) break;
    if (deps.relogio() > fim) {
      const n = fila.length - i;
      ficaram += n;
      const quantas = n === 1 ? "1 loja ficou" : `${n} lojas ficaram`;
      await tocar(avisoGeral(["sem_tempo", numeroDaSemana(agora)], "A rotina não teve tempo para todas as lojas", `${quantas} para a próxima manhã. Para não esperar, apague em Encerramentos, no menu.`));
      break;
    }
    const r = await deps.apagar(id);
    if (r.ok) lojas += 1;
    else if (r.motivo !== "nao_existe") {
      ficaram += 1;
      console.warn(`[encerramentos] ${id}: a rotina não apagou: ${r.mensagem}`);
    }
    const aviso = oQueAvisar(id, r, agora);
    if (aviso) await tocar(aviso);
  }
  if (mudos) throw new Error(`o sino não guardou ${mudos} aviso(s) da rotina. O texto de cada um está no log.`);
  return { lojas, ficaram, acessos };
}

import "server-only";
import { assertUploadLimit } from "@/lib/billing/entitlements";
import { EXT_MIME, resolveUploadLimitBytes } from "@/lib/media-mime";
import { fotoJaGuardada, guardarFotoDoSite } from "@/lib/media-store";
import { dominiosAtivosDaLoja } from "@/lib/stores/custom-domains";
import { fecharFoto, pegarLote, type FotoDaFila } from "@/lib/stores/site-photo-imports";

import { buscarFoto } from "./buscar";
import { conferirFoto } from "./conferir-foto";
import { conferirEndereco, hostsDaLoja } from "./endereco";

const LOTE = 8;
const BUSCAS_JUNTAS = 4;
const PRAZO_DA_RODADA_MS = 120_000;
/** Minutos até a próxima, pela tentativa que falhou; a quinta não tem próxima. */
const ESPERA_MIN = [5, 15, 60, 240];
const TENTATIVAS = ESPERA_MIN.length + 1;

export type DepsDaRodada = {
  agora: () => number;
  pegarLote: typeof pegarLote;
  dominios: typeof dominiosAtivosDaLoja;
  buscar: (url: URL, opcoes: { tetoBytes: number; ext: string }) => ReturnType<typeof buscarFoto>;
  conferir: typeof conferirFoto;
  jaGuardada: typeof fotoJaGuardada;
  guardar: typeof guardarFotoDoSite;
  limite: typeof assertUploadLimit;
  fechar: typeof fecharFoto;
};

const DE_VERDADE: DepsDaRodada = {
  agora: Date.now,
  pegarLote,
  dominios: dominiosAtivosDaLoja,
  buscar: buscarFoto,
  conferir: conferirFoto,
  jaGuardada: fotoJaGuardada,
  guardar: guardarFotoDoSite,
  limite: assertUploadLimit,
  fechar: fecharFoto,
};

export type ResumoDaRodada = { prontas: number; recusadas: number; adiadas: number; erros: number };

/** null = a foto está na biblioteca. */
type Falha = { erro: string; repetir: boolean } | null;

const recusar = (erro: string): Falha => ({ erro, repetir: false });
const repetir = (erro: string): Falha => ({ erro, repetir: true });

/** Traz para a biblioteca as fotos da fila, até ela esvaziar ou o prazo da rodada acabar. A resposta só conta. */
export async function trazerFotos(troca: Partial<DepsDaRodada> = {}): Promise<ResumoDaRodada> {
  const deps = { ...DE_VERDADE, ...troca };
  const fim = deps.agora() + PRAZO_DA_RODADA_MS;
  const resumo: ResumoDaRodada = { prontas: 0, recusadas: 0, adiadas: 0, erros: 0 };

  // Teto do plano e gravação vão um de cada vez: duas fotos da mesma loja não cabem as duas no último MB.
  let fila: Promise<unknown> = Promise.resolve();
  function emFila<T>(passo: () => Promise<T>): Promise<T> {
    const vez = fila.then(passo);
    fila = vez.catch(() => {});
    return vez;
  }

  async function trazer(row: FotoDaFila, hosts: (tenantId: string) => Promise<Set<string>>): Promise<Falha> {
    const foto = { tenantId: row.tenant_id, fileId: row.file_id, ext: row.ext, kind: row.kind };
    const antes = await deps.jaGuardada(foto);
    if (antes === "ja_estava") return null;
    if (antes === "id_em_uso") return recusar(antes);

    const endereco = conferirEndereco(row.url, await hosts(row.tenant_id));
    if (!endereco.ok) return recusar(endereco.erro);
    const tetoBytes = resolveUploadLimitBytes(row.kind, EXT_MIME[row.ext]);
    const busca = await deps.buscar(endereco.url, { tetoBytes, ext: row.ext });
    if (!busca.ok) return { erro: busca.erro, repetir: busca.repetir };
    const conferida = await deps.conferir(busca.bytes, row.ext);
    if (!conferida.ok) return recusar(conferida.erro);

    return emFila(async () => {
      try {
        await deps.limite(row.tenant_id, busca.bytes.length);
      } catch (e) {
        return e instanceof Response && e.status === 402 ? recusar("limite_do_plano") : repetir("gravar");
      }
      try {
        const gravada = await deps.guardar({ ...foto, buffer: busca.bytes, mime: conferida.mime });
        return gravada === "id_em_uso" ? recusar(gravada) : null;
      } catch {
        return repetir("gravar");
      }
    });
  }

  async function cuidar(row: FotoDaFila, hosts: (tenantId: string) => Promise<Set<string>>): Promise<void> {
    try {
      // Passou do prazo: devolve a linha, sem gastar a tentativa.
      if (deps.agora() >= fim) {
        await deps.fechar(row, { tries: row.tries - 1, next_try_at: new Date(deps.agora()).toISOString() });
        resumo.adiadas++;
        return;
      }
      let falha: Falha;
      try {
        falha = await trazer(row, hosts);
      } catch (e) {
        console.error(`[fotos] interno: ${e instanceof Error ? e.name : "erro"}`);
        falha = repetir("interno");
      }
      const agora = deps.agora();
      const quando = new Date(agora).toISOString();
      if (!falha) {
        await deps.fechar(row, { status: "pronta", done_at: quando, error: null });
        resumo.prontas++;
      } else if (!falha.repetir || row.tries >= TENTATIVAS) {
        await deps.fechar(row, { status: "recusada", error: falha.erro, done_at: quando });
        resumo.recusadas++;
      } else {
        const proxima = new Date(agora + ESPERA_MIN[row.tries - 1] * 60_000).toISOString();
        await deps.fechar(row, { error: falha.erro, next_try_at: proxima });
        resumo.adiadas++;
      }
    } catch {
      // O resultado não foi gravado: o fim do empréstimo devolve a linha à fila.
      resumo.erros++;
    }
  }

  while (deps.agora() < fim) {
    const lote = await deps.pegarLote(LOTE);
    if (lote.length === 0) break;
    const lidos = new Map<string, Promise<Set<string>>>();
    const hosts = (tenantId: string) => {
      let daLoja = lidos.get(tenantId);
      if (!daLoja) lidos.set(tenantId, (daLoja = deps.dominios(tenantId).then(hostsDaLoja)));
      return daLoja;
    };
    const vagas = Array.from({ length: BUSCAS_JUNTAS }, async () => {
      for (let row = lote.shift(); row; row = lote.shift()) await cuidar(row, hosts);
    });
    await Promise.all(vagas);
  }
  return resumo;
}

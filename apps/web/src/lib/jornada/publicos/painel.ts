import { z } from "zod";

import type { Envio, Publico } from "@/lib/stores/jornada-publicos";

import type { Regra, UsoDoPublico } from "./regra";

/** O que `GET|PATCH /api/jornada/publicos` recebe e devolve. Puro: a tela usa os tipos. */

export const pedidoDePublico = z.strictObject({ id: z.guid(), plataforma: z.enum(["google", "meta"]), ligado: z.boolean() });

/** A conta de anúncios da Meta que recebe os públicos. */
export const pedidoDeContaDaMeta = z.strictObject({ contaId: z.string().regex(/^[\w-]{1,64}$/) });

export type EnvioNaTela = {
  ligado: boolean;
  situacao: "pequena" | "enviando" | "pronta" | "erro" | null;
  /** `so_excluir`: a conta só pode observar e excluir com a lista. `null` = não sabemos. */
  uso: "so_excluir" | "completo" | null;
  /** O piso da faixa de reconhecidos que a plataforma informou, em %. */
  casadosAPartirDe: number | null;
  ultimoEnvio: string | null;
  erro: string | null;
};
/** O que só a loja resolve, na Meta. Enquanto não resolve, a lista espera, e não é erro nosso nem dela. */
export type PendenciaNaMeta = "termos" | "gerenciador" | "permissao";
export type EnvioDaMetaNaTela = EnvioNaTela & {
  /** `erro` traz a instrução; `link`, onde resolver, quando há um endereço certo. */
  pendencia: PendenciaNaMeta | null;
  link: string | null;
  /** `pequena` porque a Meta reconheceu menos de 100, embora a lista tenha 100 ou mais. Com `false`, faltam pessoas na lista. */
  poucasReconhecidas: boolean;
  /** A lista já existe na Meta, e continua lá com as pessoas se a loja desligar, desconectar ou trocar de conta. */
  jaExisteLa: boolean;
};
export type PublicoNaTela = {
  id: string; pronta: string | null; nome: string; regra: Regra; uso: UsoDoPublico; ativa: boolean;
  /** Quem cumpre a regra, e quem pode sair. `null` = ainda não contada. */
  achadas: number | null; liberadas: number | null; contadaEm: string | null;
  google: EnvioNaTela | null;
  meta: EnvioDaMetaNaTela | null;
};
/**
 * `so_leitura`: a loja conectou só para ler o gasto; para ligar públicos, conecta de novo (`POST /api/anuncios/meta/conectar`
 * com `{ "publicos": true }`). `sem_conta`: falta escolher a conta (`PATCH /api/jornada/publicos/meta`).
 */
export type ConexaoDaMetaNosPublicos = "nao_liberada" | "sem_conexao" | "so_leitura" | "reconectar" | "sem_conta" | "pronta";
export type MetaNosPublicos = {
  conexao: ConexaoDaMetaNosPublicos;
  /** Nula, e a lista vazia, para quem não pode mudar. */
  conta: { id: string; nome: string | null } | null;
  contas: { id: string; nome: string | null }[];
};
export type PublicosDaLoja = {
  publicos: PublicoNaTela[];
  /** A loja declarou que pode usar a lista, e aceitou os termos do Google (`PATCH /api/jornada/ajustes`, `aviso`). */
  listaDeclaradaEm: string | null; termosDoGoogleEm: string | null;
  /** Os termos de Públicos Personalizados da Meta (`aviso.termosDaMeta`). */
  termosDaMetaEm: string | null;
  meta: MetaNosPublicos;
  podeMudar: boolean;
  /** Só quando o plano não dá a lista de compradoras: ninguém mais entra, e a tela mostra o tamanho. */
  foraDoPlano?: "g";
};

/** O código guardado em `last_error` → a frase para a loja. Código que não está aqui sai com a frase geral. */
const FRASES: Record<string, string> = {
  sem_termos: "Falta aceitar os termos do Google para listas de clientes.",
  "google sem conexao": "O Google Ads não está conectado.",
  "google sem conta": "Falta escolher a conta do Google Ads.",
  "google sem resposta": "O Google não respondeu. Tentamos de novo na próxima hora.",
  "google limite": "O Google pediu para esperar. Tentamos de novo na próxima hora.",
  "google sem token": "Não deu para entrar no Google agora. Tentamos de novo na próxima hora.",
  "google TERMS_AND_CONDITIONS_NOT_SIGNED": "A conta do Google Ads ainda não aceitou os termos de listas de clientes.",
  "google PERMISSION_DENIED": "O Google não deixou mexer nas listas desta conta.",
};
const FRASES_DA_META: Record<string, string> = {
  sem_termos: "Falta aceitar os termos de Públicos Personalizados da Meta.",
  "meta termos": "Abra o endereço, entre com quem administra a conta de anúncios e aceite os termos de Públicos Personalizados. A lista segue sozinha depois disso.",
  "meta sem_gerenciador": "A conta de anúncios precisa estar num Gerenciador de Negócios. Em business.facebook.com, abra Configurações, Contas de anúncios, e adicione esta conta. A lista segue sozinha depois disso.",
  "meta sem_permissao": "Quem conectou não pode criar públicos nesta conta de anúncios. Dê a essa pessoa o acesso de gerenciar campanhas, ou conecte com quem administra a conta.",
  "meta sem conexao": "A Meta não está conectada. Conecte para atualizar os públicos.",
  "meta so_leitura": "Conecte a Meta de novo para ligar públicos: a conexão de hoje só lê o gasto.",
  "meta sem conta": "Escolha a conta de anúncios que recebe os públicos.",
  "meta sem resposta": "A Meta não respondeu. Tentamos de novo na próxima hora.",
  "meta limite": "A Meta pediu para esperar. Tentamos de novo na próxima hora.",
  "meta sem id": "A Meta tem uma lista com o nome desta, e não conseguimos usá-la. Apague essa lista no Gerenciador de Anúncios, em Públicos: criamos outra sozinhos.",
  "meta listas demais": "A conta tem mais de mil públicos na Meta. Apague os que não usa para esta lista poder nascer.",
  "meta apagada de novo": "Esta lista foi apagada na Meta duas vezes, e a desligamos. Ligue de novo se quiser que ela volte.",
};
const PENDENCIAS: Record<string, PendenciaNaMeta> = { "meta termos": "termos", "meta sem_gerenciador": "gerenciador", "meta sem_permissao": "permissao" };
/** Abaixo disto a Meta não usa a lista. */
const MINIMO = 100;
const linkDosTermos = (conta: string): string => `https://business.facebook.com/ads/manage/customaudiences/tos/?act=${encodeURIComponent(conta.replace(/^act_/, ""))}`;
const frase = (codigo: string | null, frases: Record<string, string>, geral: string): string | null => (codigo === null ? null : (frases[codigo] ?? geral));

const envioNaTela = (e: Envio, erro: string | null): EnvioNaTela => ({
  ligado: e.ligado, situacao: e.situacao, uso: e.uso, casadosAPartirDe: e.casados, ultimoEnvio: e.ultimoEnvio, erro,
});

/** `contaDaMeta`: a escolhida, para o endereço dos termos. */
export function publicoNaTela(p: Publico, contaDaMeta: string | null = null): PublicoNaTela {
  const google = p.envios.find((x) => x.plataforma === "google");
  const meta = p.envios.find((x) => x.plataforma === "meta");
  const pendencia = (meta?.erro && PENDENCIAS[meta.erro]) || null;
  return {
    id: p.id, pronta: p.pronta, nome: p.nome, regra: p.regra, uso: p.uso, ativa: p.ativa, achadas: p.achadas, liberadas: p.liberadas, contadaEm: p.contadaEm,
    google: google ? envioNaTela(google, frase(google.erro, FRASES, "O Google recusou a lista. Tentamos de novo em algumas horas.")) : null,
    meta: meta
      ? {
          ...envioNaTela(meta, frase(meta.erro, FRASES_DA_META, "A Meta recusou a lista. Tentamos de novo em algumas horas.")),
          pendencia,
          link: pendencia === "termos" && contaDaMeta ? linkDosTermos(contaDaMeta) : null,
          poucasReconhecidas: meta.situacao === "pequena" && meta.lista !== null && (p.liberadas ?? 0) >= MINIMO,
          jaExisteLa: meta.lista !== null,
        }
      : null,
  };
}

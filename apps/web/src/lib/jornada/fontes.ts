import { HREF_DA_BUSCA } from "./busca/aviso";
import type { Superficie } from "./tipos";

/**
 * A saúde de cada fonte da Jornada, em palavras. PURO: a store (`jornada-sinais.ts`) traz os fatos, e aqui eles viram
 * uma linha por fonte, com o último sinal e o que fazer. Os avisos de fonte parada (T5) leem o mesmo.
 */

export type IdDaFonte =
  | "site" | "bio" | "links" | "chat" | "whatsapp" | "yampi" | "bling" | "grupos" | "instagram" | "google";
export type SituacaoDaFonte = "ok" | "parada" | "nao_ligada" | "sem_sinal" | "erro";

export type LinhaDaFonte = {
  id: IdDaFonte;
  nome: string;
  situacao: SituacaoDaFonte;
  /** A hora do último sinal; `null` quando a fonte não tem uma. */
  sinalEm: string | null;
  sinal: string;
  detalhe: string | null;
  acao: { texto: string; href: string | null } | null;
};

/** `"falhou"` = a leitura deu erro. Conexão `null` = a loja nunca conectou. */
export type Lido<T> = T | "falhou";
export type FatosDasFontes = {
  visitas: Lido<{
    /** A visita mais nova de cada superfície, dentro da amostra das últimas visitas. */
    ultimas: Partial<Record<Superficie, string>>;
    maisAntiga: string | null;
    /** A amostra encheu: o que não está nela pode existir, mais velho que `maisAntiga`. */
    cheia: boolean;
  }>;
  chat: Lido<{ temChat: boolean; ultimaConversa: string | null }>;
  numeros: Lido<{ uso: "privado" | "grupos"; status: string; conectadoEm: string | null; caiuEm: string | null }[]>;
  tarefas: Lido<{ fonte: string; lidoEm: string | null; novidadeEm: string | null; erro: string | null }[]>;
  yampi: Lido<{ status: string; avisoEm: string | null } | null>;
  bling: Lido<{ status: string; varridoEm?: string | null } | null>;
  instagram: Lido<{ status: string } | null>;
  /** `contas` vem vazia para quem não tem `ads:manage`. */
  google: Lido<{
    status: string;
    temConta: boolean;
    contas: { status: string; ultimaLeitura: string | null; incluida: boolean; aviso: string | null }[];
  } | null>;
  /** A busca de graça (Search Console). `null` = a loja não ligou. */
  busca: Lido<{ status: string; lidaEm: string | null; aviso: string | null } | null>;
};

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
/** O cron da Jornada roda a cada 5 min. */
const LEITURA_ATRASADA = 30 * MINUTO;
const PRAZO_DO_SITE = DIA;
const PRAZO_DOS_OUTROS = 7 * DIA;
/** O gasto do Google é lido uma vez por dia. */
const PRAZO_DO_GASTO = 2 * DIA;

const INTEGRACOES = "/painel/configuracoes?secao=integracoes";
const CONECTAR = "/painel/conectar";
const CHAT = "/painel/chat-do-site";

function tempo(ms: number): string {
  const [n, um, varios] =
    ms < HORA ? [Math.floor(ms / MINUTO), "minuto", "minutos"]
    : ms < 2 * DIA ? [Math.floor(ms / HORA), "hora", "horas"]
    : [Math.floor(ms / DIA), "dia", "dias"];
  return `${n} ${n === 1 ? um : varios}`;
}

export function haQuanto(iso: string, agora: Date): string {
  const passou = agora.getTime() - Date.parse(iso);
  return passou < MINUTO ? "há menos de 1 minuto" : `há ${tempo(passou)}`;
}

const AVISO_GENERICO = "A última leitura teve um problema. A Girumo tenta de novo sozinha.";

/**
 * `journey_sources.last_error` é texto fixo de quem grava. Mesmo assim só passa o que não tem cara de dado de pessoa
 * (e-mail, número comprido) nem de recado técnico do banco.
 */
export function avisoSemDado(texto: string | null): string | null {
  if (!texto) return null;
  const tecnico = /^[a-z_]{1,60}: /.test(texto) || texto.startsWith("erro inesperado");
  const numero = /\d{8,}/.test(texto.replace(/[\s.()+-]/g, ""));
  return tecnico || numero || texto.includes("@") || texto.length > 200 ? AVISO_GENERICO : texto;
}

type Resto = Omit<LinhaDaFonte, "id" | "nome" | "sinalEm" | "detalhe" | "acao"> & Partial<LinhaDaFonte>;
const linha = (id: IdDaFonte, nome: string, r: Resto): LinhaDaFonte => ({
  id, nome, situacao: r.situacao, sinalEm: r.sinalEm ?? null, sinal: r.sinal, detalhe: r.detalhe ?? null, acao: r.acao ?? null,
});
const falhou = (id: IdDaFonte, nome: string) =>
  linha(id, nome, { situacao: "erro", sinal: "não deu para ler agora", detalhe: "Atualize a página em um minuto." });

const maisNovo = (...datas: (string | null | undefined)[]) =>
  datas.reduce<string | null>((m, d) => (d && (!m || Date.parse(d) > Date.parse(m)) ? d : m), null);

type Acoes = { ligar: LinhaDaFonte["acao"]; voltar: LinhaDaFonte["acao"] };
const DE_VISITA: Record<"site" | "bio" | "links", Acoes> = {
  site: {
    ligar: { texto: "Instale a etiqueta no site (veja Instalação, nesta página).", href: null },
    voltar: { texto: "Abra o site e confira se a etiqueta continua instalada (veja Instalação, nesta página).", href: null },
  },
  bio: {
    ligar: { texto: "Publique o link da bio e coloque no perfil do Instagram.", href: "/painel/link-da-bio" },
    voltar: { texto: "Confira se o link da bio continua no perfil do Instagram.", href: "/painel/link-da-bio" },
  },
  links: {
    ligar: { texto: "Use o link da campanha nos anúncios e nas mensagens.", href: "/painel/campanhas" },
    voltar: { texto: "Confira se o link da campanha continua nos anúncios e nas mensagens.", href: "/painel/campanhas" },
  },
};

function semVisita(v: Exclude<FatosDasFontes["visitas"], "falhou">, agora: Date): string {
  return v.cheia && v.maisAntiga ? `sem visita há mais de ${tempo(agora.getTime() - Date.parse(v.maisAntiga))}` : "nenhuma visita ainda";
}

function deVisita(id: "site" | "bio" | "links", nome: string, f: FatosDasFontes, agora: Date): LinhaDaFonte {
  const v = f.visitas;
  if (v === "falhou") return falhou(id, nome);
  const em =
    id === "site" ? maisNovo(v.ultimas.site, v.ultimas.pagina) : (v.ultimas[id === "bio" ? "bio" : "link"] ?? null);
  const prazo = id === "site" ? PRAZO_DO_SITE : PRAZO_DOS_OUTROS;
  if (!em) {
    const sinal = semVisita(v, agora);
    if (!v.cheia || !v.maisAntiga) return linha(id, nome, { situacao: "nao_ligada", sinal, acao: DE_VISITA[id].ligar });
    // A amostra encheu: a fonte pode ter tido visita antes dela. Só dá para dizer que parou se ela já cobre o prazo.
    return agora.getTime() - Date.parse(v.maisAntiga) > prazo
      ? linha(id, nome, { situacao: "parada", sinal, acao: DE_VISITA[id].voltar })
      : linha(id, nome, { situacao: "sem_sinal", sinal });
  }
  const parada = agora.getTime() - Date.parse(em) > prazo;
  // Amostra cheia de páginas e links sem nenhuma do site: a última dele é mais velha que a amostra.
  const antesDaAmostra =
    id === "site" && !v.ultimas.site && v.cheia && !!v.maisAntiga && agora.getTime() - Date.parse(v.maisAntiga) > prazo;
  // Visita em página da Girumo mantém a linha de pé, mas não esconde que a etiqueta do site calou (o aviso do sino).
  const doSite = id === "site" ? v.ultimas.site : undefined;
  const etiquetaCalada = !parada && !!doSite && agora.getTime() - Date.parse(doSite) > prazo;
  return linha(id, nome, {
    situacao: parada ? "parada" : "ok", sinalEm: em, sinal: `última visita ${haQuanto(em, agora)}`,
    detalhe: etiquetaCalada
      ? `A etiqueta do seu site está sem visita ${haQuanto(doSite, agora)}. As visitas recentes são das páginas da Girumo.`
      : antesDaAmostra
        ? "Nas visitas recentes não há nenhuma da etiqueta do seu site, só das páginas da Girumo."
        : null,
    acao: parada || etiquetaCalada ? DE_VISITA[id].voltar : null,
  });
}

function doChat(f: FatosDasFontes, agora: Date): LinhaDaFonte {
  const nome = "Chat do site";
  if (f.visitas === "falhou" || f.chat === "falhou") return falhou("chat", nome);
  const em = maisNovo(f.chat.ultimaConversa, f.visitas.ultimas.chat);
  if (!em) {
    const texto = f.chat.temChat ? "Instale o chat no site ou mande o link dele." : "Crie o chat do site.";
    return linha("chat", nome, { situacao: "nao_ligada", sinal: "nenhuma conversa ainda", acao: { texto, href: CHAT } });
  }
  const parada = agora.getTime() - Date.parse(em) > PRAZO_DOS_OUTROS;
  return linha("chat", nome, {
    situacao: parada ? "parada" : "ok", sinalEm: em, sinal: `última conversa ${haQuanto(em, agora)}`,
    acao: parada ? { texto: "Confira se o chat continua publicado e instalado no site.", href: CHAT } : null,
  });
}

function doNumero(id: "whatsapp" | "grupos", nome: string, f: FatosDasFontes, agora: Date): LinhaDaFonte {
  if (f.numeros === "falhou") return falhou(id, nome);
  const numeros = f.numeros.filter((n) => n.uso === (id === "whatsapp" ? "privado" : "grupos"));
  const ligados = numeros.filter((n) => n.status === "connected");
  const caidos = numeros.filter((n) => n.status !== "connected" && (n.conectadoEm || n.caiuEm));
  const quandoCaiu = maisNovo(...caidos.map((n) => n.caiuEm));
  if (ligados.length > 0) {
    // `connected_at` guarda a primeira conexão: como hora, enganaria.
    const um = caidos.length === 1;
    return linha(id, nome, {
      situacao: "ok", sinal: "conectado",
      detalhe: caidos.length === 0 ? null : `${caidos.length} ${um ? "número desconectado" : "números desconectados"}${quandoCaiu ? ` ${haQuanto(quandoCaiu, agora)}` : ""}.`,
    });
  }
  const acao = (texto: string) => ({ texto, href: CONECTAR });
  if (caidos.length === 0) {
    return linha(id, nome, {
      situacao: "nao_ligada", sinal: "nenhum número conectado",
      acao: acao(id === "whatsapp" ? "Conecte o número do atendimento." : "Conecte o número dos grupos."),
    });
  }
  return linha(id, nome, {
    situacao: "parada", sinalEm: quandoCaiu, sinal: quandoCaiu ? `desconectado ${haQuanto(quandoCaiu, agora)}` : "desconectado",
    acao: acao("Conecte o número de novo, lendo o código no celular."),
  });
}

const DA_CONEXAO: Record<string, string> = {
  credencial_invalida: "A Yampi recusou a chave. Conecte de novo.",
  aviso_desativado: "A Yampi parou de avisar a Girumo. Conecte de novo.",
  desconectada: "Conecte de novo.",
  reconectar: "Autorize a Girumo de novo.",
};

/** Bling e Yampi: a conexão diz se está ligada; `journey_sources` diz quando a Jornada leu pela última vez. */
function deVenda(id: "bling" | "yampi", nome: string, f: FatosDasFontes, agora: Date): LinhaDaFonte {
  const conexao = f[id];
  if (conexao === "falhou" || f.tarefas === "falhou") return falhou(id, nome);
  if (!conexao) {
    return linha(id, nome, { situacao: "nao_ligada", sinal: "não conectado", acao: { texto: `Conecte o ${nome}.`, href: INTEGRACOES } });
  }
  if (conexao.status !== "ativa") {
    return linha(id, nome, {
      situacao: "parada", sinal: "conexão parada",
      acao: { texto: DA_CONEXAO[conexao.status] ?? "Conecte de novo.", href: INTEGRACOES },
    });
  }
  const minhas = f.tarefas.filter((t) => t.fonte === id || (id === "bling" && t.fonte === "detalhe"));
  const leitura = minhas.find((t) => t.fonte === id);
  const avisoEm = "avisoEm" in conexao ? conexao.avisoEm : null;
  const atrasada = !!leitura?.lidoEm && agora.getTime() - Date.parse(leitura.lidoEm) > LEITURA_ATRASADA;
  const varridoEm = "varridoEm" in conexao ? conexao.varridoEm : null;
  const semVarredura = !!varridoEm && agora.getTime() - Date.parse(varridoEm) > PRAZO_DO_SITE;
  const detalhe = [
    semVarredura ? `A Girumo não lê o Bling ${haQuanto(varridoEm, agora)}. Ela tenta de novo sozinha.` : null,
    atrasada ? "A Girumo não está conseguindo ler. Ela tenta de novo sozinha; se passar de um dia, fale com o suporte." : null,
    avisoEm ? `Último aviso da Yampi ${haQuanto(avisoEm, agora)}.` : null,
    id === "bling" && leitura?.novidadeEm ? `Última novidade ${haQuanto(leitura.novidadeEm, agora)}.` : null,
    ...new Set(minhas.map((t) => avisoSemDado(t.erro))),
  ].filter(Boolean).join(" ");
  return linha(id, nome, {
    situacao: atrasada || semVarredura || (!leitura?.lidoEm && minhas.some((t) => t.erro)) ? "parada" : "ok",
    sinalEm: leitura?.lidoEm ?? null,
    sinal: leitura?.lidoEm ? `lido ${haQuanto(leitura.lidoEm, agora)}` : "aguardando a primeira leitura",
    detalhe: detalhe || null,
  });
}

function doInstagram(f: FatosDasFontes, agora: Date): LinhaDaFonte {
  const nome = "Instagram";
  if (f.instagram === "falhou") return falhou("instagram", nome);
  const acao = (texto: string) => ({ texto, href: "/painel/instagram" });
  if (!f.instagram) return linha("instagram", nome, { situacao: "nao_ligada", sinal: "não conectado", acao: acao("Conecte o Instagram da loja.") });
  if (f.instagram.status !== "active") {
    return linha("instagram", nome, { situacao: "parada", sinal: "conexão parada", acao: acao("Conecte o Instagram de novo.") });
  }
  const em = f.visitas === "falhou" ? null : (f.visitas.ultimas.instagram ?? null);
  return linha("instagram", nome, { situacao: "ok", sinalEm: em, sinal: em ? `última visita ${haQuanto(em, agora)}` : "conectado" });
}

function doAds(f: FatosDasFontes, agora: Date): LinhaDaFonte {
  const nome = "Google Ads";
  if (f.google === "falhou") return falhou("google", nome);
  const acao = (texto: string) => ({ texto, href: CHAT });
  if (!f.google) return linha("google", nome, { situacao: "nao_ligada", sinal: "não conectado", acao: acao("Conecte o Google Ads.") });
  if (f.google.status !== "ativa") {
    return linha("google", nome, { situacao: "parada", sinal: "conexão parada", acao: acao("Autorize o Google de novo.") });
  }
  if (!f.google.temConta) return linha("google", nome, { situacao: "nao_ligada", sinal: "falta escolher a conta", acao: acao("Escolha a conta do Google Ads.") });
  const contas = f.google.contas.filter((c) => c.incluida);
  const em = contas.flatMap((c) => (c.ultimaLeitura ? [c.ultimaLeitura] : [])).sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
  const parada = contas.some((c) => c.status !== "ativa") || (!!em && agora.getTime() - Date.parse(em) > PRAZO_DO_GASTO);
  return linha("google", nome, {
    situacao: parada ? "parada" : "ok",
    sinalEm: em,
    sinal: em ? `gasto lido ${haQuanto(em, agora)}` : "conectado",
    detalhe: contas.find((c) => c.aviso)?.aviso ?? null,
    acao: parada ? acao("Confira a conexão do Google Ads.") : null,
  });
}

/** A linha do Google: o que o Ads diz, mais a busca de graça. Acesso perdido no Search Console para a linha. */
function doGoogle(f: FatosDasFontes, agora: Date): LinhaDaFonte {
  const ads = doAds(f, agora);
  const busca = f.busca;
  if (!busca || busca === "falhou") return ads;
  const lida = busca.lidaEm ? `lida ${haQuanto(busca.lidaEm, agora)}.` : "aguardando a primeira leitura.";
  const frase = `Busca de graça: ${avisoSemDado(busca.aviso) ?? lida}`;
  const detalhe = ads.detalhe ? `${ads.detalhe} ${frase}` : frase;
  if (busca.status !== "reautorizar") return { ...ads, detalhe };
  return {
    ...ads, detalhe, situacao: "parada",
    acao: { texto: "Adicione de novo o e-mail da Girumo no Search Console.", href: HREF_DA_BUSCA },
  };
}

export function situacaoDasFontes(f: FatosDasFontes, agora: Date): LinhaDaFonte[] {
  return [
    deVisita("site", "Site", f, agora),
    deVisita("bio", "Link da bio", f, agora),
    deVisita("links", "Links de campanha", f, agora),
    doChat(f, agora),
    doNumero("whatsapp", "WhatsApp do atendimento", f, agora),
    deVenda("yampi", "Yampi", f, agora),
    deVenda("bling", "Bling", f, agora),
    doNumero("grupos", "Grupos", f, agora),
    doInstagram(f, agora),
    doGoogle(f, agora),
  ];
}

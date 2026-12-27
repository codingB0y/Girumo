/**
 * O que a publicação de uma página decide: o que falta, se mudou, o caminho, o título da busca e os endereços. Puro:
 * roda no editor e no servidor.
 */
import { mascaraDoCnpj } from "@/lib/bio/editor-perfil";
import { naFrente } from "@/lib/custom-domains/frente";
import { caminhoLimpo } from "@/lib/jornada/caminho";

import { dataDoCampo, diaDoCalendario } from "./blog/artigos";
import { CAMINHO_MAX, caminhoValido, enderecoNoLugar } from "./caminho";
import { camposDoModelo, escondidasDoModelo, partesEmUso, pendencias, valorDe } from "./campos";
import { trocarLoja } from "./contexto";
import { enderecoEmUmaLinha } from "./marca";
import { mesDeAgora } from "./partes";
import { textosDoBloco } from "./rico/blocos";
import { textoPuro } from "./rico/marcas";
import type { ArtigoNaLista, BlocoRico, Campo, Conteudo, ItemDeLista, Marca, Modelo, Pendencia, ValorDeFoto, ValorDeLink } from "./tipos";

export type DadoDaLoja = "cnpj" | "endereco";

export type Falta = {
  parte: string;
  campo: string;
  nome: string;
  motivo: Pendencia["motivo"] | "sem_destino";
  confirmar?: string;
  confirmacao?: string;
  /** Só em `promessa`: todas as frases que a pessoa está confirmando. */
  frases?: string[];
  /** Só em `promessa`: a página escreve a frase como foi digitada, sem preencher marca nenhuma. */
  textoSimples?: true;
  /** Só em `promessa`: o dado que a frase cita, a página preencheria e a loja não cadastrou. */
  semDado?: DadoDaLoja[];
  /** Em `sem_destino` e na data que não vale. */
  aviso?: string;
};

type Destinos = {
  marca: Marca;
  /** Campanha → slug do link, só as que têm link ativo. */
  grupos: Readonly<Record<string, string>>;
  chats: readonly string[];
  caminhos: readonly string[];
};

const SEM_GRUPO = "Essa campanha está sem link ativo. Escolha outra ou ative o link dela.";

/** Por que o que está preenchido não leva a lugar nenhum; null = leva (ou o campo não aponta para nada). */
function semDestino(campo: Campo, valor: unknown, d: Destinos & { modelo: Modelo }): string | null {
  if (!valor) return null;
  // Só no quiz `quantidade` é o número de um pedido, e o que não for número tiraria a indicação do ar. Nos outros
  // modelos o campo de mesmo nome é uma frase do cartão ("50 conjuntos").
  if (d.modelo.id === "quiz" && campo.id === "quantidade") {
    return /^\s*([1-9]\d?)?\s*$/.test(valor as string) ? null : "Escreva só o número, de 1 a 99.";
  }
  if (d.modelo.id === "quiz" && campo.id === "minimo") return /^\s*\d*\s*$/.test(valor as string) ? null : "Escreva só o número, sem letras.";
  if (campo.tipo === "campanha") return Object.hasOwn(d.grupos, valor as string) ? null : SEM_GRUPO;
  if (campo.tipo === "chat") {
    return d.chats.includes(valor as string) ? null : "Esse chat não existe mais. Escolha um chat do site da loja.";
  }
  if (campo.tipo !== "link") return null;
  const link = valor as ValorDeLink;
  if (link.tipo === "whatsapp" && !d.marca.whatsapp) {
    return "Cadastre o WhatsApp da loja ou escolha outro destino.";
  }
  if (link.tipo === "grupo" && !Object.hasOwn(d.grupos, link.campanha)) return SEM_GRUPO;
  if (link.tipo === "pagina" && !d.caminhos.includes(link.caminho)) {
    return "Essa página não existe mais. Escolha outra página da loja.";
  }
  return null;
}

/**
 * Modelos que usam o WhatsApp da loja direto, sem campo de link: sem o número, o botão some. O valor é o campo que
 * leva a pendência.
 */
const BOTAO_DO_WHATSAPP: Readonly<Record<string, string>> = { quiz: "res_botao", catalogo: "botao_ficha", loja: "botao_topo", produto: "botao_topo" };

/** Os botões destas páginas abrem o chat ou o WhatsApp da loja: sem os dois, somem. */
const COM_CHAT_OU_WHATSAPP = new Set(["atendimento", "inicio"]);

/** Os textos de uma chave de promessa (`beneficios.texto` = o `texto` de todo item de `beneficios`). */
export function frasesDaPromessa(c: Conteudo, chave: string): string[] {
  const pedacos = chave.split(".");
  const campo = pedacos.pop()!;
  let donos: (Conteudo | ItemDeLista)[] = [c];
  for (const lista of pedacos) {
    donos = donos.flatMap((dono) => {
      const itens = valorDe(dono, lista);
      return Array.isArray(itens) ? (itens as ItemDeLista[]).filter((i) => typeof i === "object" && i !== null) : [];
    });
  }
  return donos.flatMap((dono) => {
    const v = valorDe(dono, campo);
    // Texto em blocos: cada bloco é uma frase.
    const frases = Array.isArray(v) ? (v as BlocoRico[]).map((b) => textosDoBloco(b).join("\n")) : [v];
    return frases.filter((f): f is string => typeof f === "string" && f.trim() !== "");
  });
}

/**
 * Onde a página pública mexe na frase de uma promessa; fora daqui ela sai como foi digitada (só `{loja}` é trocado).
 * Todo modelo com promessa precisa de uma linha: `folha-como-a-pagina.test.ts` confere cada uma contra a página.
 */
export const COMO_A_PAGINA_ESCREVE: Readonly<Record<string, {
  /** Os dados da loja que ela põe no lugar da marca. */
  preenche: readonly DadoDaLoja[];
  /** As promessas que ela escreve sem tocar. Os textos da sacola (`sacola_*`) também. */
  simples?: "todas" | readonly string[];
  /** Onde `{mes}` vira o mês de hoje; `true` = em toda promessa que não é `simples`. */
  mes?: true | readonly string[];
  /** Onde `*trecho*` fica em itálico. */
  italico?: readonly string[];
}>> = {
  oferta: { preenche: ["cnpj", "endereco"], simples: ["fardos.legenda", "recebedor"] },
  loja: { preenche: ["cnpj"], mes: true, simples: ["avisos.texto", "brinde_selo", "brinde_nome"] },
  produto: { preenche: ["cnpj"], simples: ["avisos.texto", "status", "status_esgotado", "prova_fotos.legenda"] },
  texto: { preenche: ["cnpj", "endereco"] },
  inicio: { preenche: [], mes: true, simples: ["avisos.texto", "selos.texto", "recebedor"] },
  quiz: { preenche: [] },
  catalogo: { preenche: [], simples: "todas", mes: ["nota"], italico: ["passos.texto", "dados.texto"] },
  "grupo-vip": { preenche: [], simples: "todas" },
  atendimento: { preenche: [], simples: "todas" },
};

/** A frase da confirmação como quem visita lê. A marca que só a página sabe calcular (`{menor}`) fica como está. */
function comoSeLe(modelo: Modelo, chave: string, frases: readonly string[], marca: Marca): Pick<Falta, "frases" | "textoSimples" | "semDado"> {
  let daLoja = frases.map((f) => trocarLoja(f, marca));
  const regra = Object.hasOwn(COMO_A_PAGINA_ESCREVE, modelo.id) ? COMO_A_PAGINA_ESCREVE[modelo.id] : undefined;
  if (!regra) return { frases: daLoja, textoSimples: true };
  const simples = regra.simples === "todas" || regra.simples?.includes(chave) || chave.startsWith("sacola_");
  if (regra.mes === true ? !simples : regra.mes?.includes(chave)) daLoja = daLoja.map((f) => f.replaceAll("{mes}", mesDeAgora()));
  if (regra.italico?.includes(chave)) daLoja = daLoja.map((f) => f.replace(/\*([^*]+)\*/g, "$1"));
  if (simples) return { frases: daLoja, textoSimples: true };
  const dados: Record<DadoDaLoja, string> = {
    cnpj: marca.cnpj ? mascaraDoCnpj(marca.cnpj) : "",
    endereco: enderecoEmUmaLinha(marca),
  };
  const semDado = regra.preenche.filter((d) => !dados[d] && daLoja.some((f) => f.includes(`{${d}}`)));
  const lidas = daLoja.map((frase) => {
    let lida = regra.preenche.reduce((t, d) => (dados[d] ? t.replaceAll(`{${d}}`, () => dados[d]) : t), frase);
    if (modelo.textoComMarcas) return textoPuro(lida);
    // No quiz, só o texto embaixo do botão de comprar tem negrito.
    if (modelo.id !== "quiz" || chave === "res_botao_sob_comprar") lida = lida.replace(/\*\*([^*]+)\*\*/g, "$1");
    return modelo.id === "quiz" ? lida : lida.replace(/\[([^\][]+)\]/g, "$1");
  });
  return { frases: lidas, ...(semDado.length ? { semDado } : {}) };
}

/** As datas do artigo, escritas à mão: cada uma tem de ser um dia que existe e que já chegou. */
const DATAS_DO_ARTIGO: readonly string[] = ["data", "atualizado"];
function problemaNaData(valor: unknown): string | null {
  if (typeof valor !== "string" || !valor.trim()) return null;
  const data = dataDoCampo(valor);
  if (!data) return "Escreva a data como dd/mm/aaaa, por exemplo 05/03/2026, ou deixe em branco.";
  return diaDoCalendario(data) > diaDoCalendario(new Date().toISOString())
    ? "Use o dia de hoje ou um que já passou, ou deixe em branco."
    : null;
}

/** `pendencias` mais o que aponta para algo que não existe, tudo na ordem da tela. */
export function faltaParaPublicar(o: Destinos & {
  modelo: Modelo;
  conteudo: Conteudo;
  confirmadas: readonly string[];
  escondidas: readonly string[];
}): Falta[] {
  const faltas = new Map<string, Falta>(
    pendencias(o.modelo, o.conteudo, o.confirmadas, o.escondidas).map((p) => [
      p.campo,
      // O texto inteiro não se repete na folha.
      p.confirmar
        ? { ...p, ...(p.confirmacao ? { frases: [] } : comoSeLe(o.modelo, p.confirmar, frasesDaPromessa(o.conteudo, p.confirmar), o.marca)) }
        : p,
    ]),
  );
  for (const f of o.modelo.faltasDoTexto?.(o.conteudo, o.marca) ?? []) {
    if (!faltas.has(f.campo)) faltas.set(f.campo, { ...f, motivo: "invalido" });
  }
  const naOrdem: Falta[] = [];

  function vistoriar(parte: string, campos: readonly Campo[], c: Conteudo | ItemDeLista, onde: string): void {
    for (const campo of campos) {
      const caminho = onde + campo.id;
      const valor = valorDe(c, campo.id);
      const pendente = faltas.get(caminho);
      const semNumero = campo.id === BOTAO_DO_WHATSAPP[o.modelo.id] && !o.marca.whatsapp;
      const semBotao = COM_CHAT_OU_WHATSAPP.has(o.modelo.id) && campo.id === "chat" && !valor && !o.marca.whatsapp;
      const aviso = pendente
        ? null
        : semBotao
          ? "Escolha um chat ou cadastre o WhatsApp da loja."
          : semNumero
            ? "Cadastre o WhatsApp da loja."
            : semDestino(campo, valor, o);
      const data = o.modelo.id === "artigo" && DATAS_DO_ARTIGO.includes(campo.id) ? problemaNaData(valor) : null;
      if (pendente) naOrdem.push(pendente);
      else if (data) naOrdem.push({ parte, campo: caminho, nome: campo.nome, motivo: "invalido", aviso: data });
      else if (aviso) naOrdem.push({ parte, campo: caminho, nome: campo.nome, motivo: "sem_destino", aviso });
      // As pendências de bloco (`corpo.3`) vêm logo depois do campo.
      if (campo.tipo === "rico" && Array.isArray(valor)) {
        valor.forEach((_, i) => {
          const doBloco = faltas.get(`${caminho}.${i}`);
          if (doBloco) naOrdem.push(doBloco);
        });
      }
      // Lista com pendência própria: os itens só são conferidos depois que ela estiver certa. A promessa não é dela.
      if (campo.tipo === "lista" && !pendente && Array.isArray(valor)) {
        (valor as ItemDeLista[]).forEach((item, i) => vistoriar(parte, campo.item, item, `${caminho}.${i}.`));
      }
    }
  }

  const fora = escondidasDoModelo(o.modelo, o.escondidas);
  for (const p of partesEmUso(o.modelo, o.conteudo)) {
    if (!fora.includes(p.id)) vistoriar(p.id, p.campos, o.conteudo, "");
  }
  // Início: com o atendimento escondido o chat não é carregado, e sem o número os outros botões somem juntos.
  if (o.modelo.id === "inicio" && fora.includes("atendimento") && !o.marca.whatsapp) {
    naOrdem.push({
      parte: "atendimento", campo: "chat", nome: "Chat da loja", motivo: "sem_destino",
      aviso: "Cadastre o WhatsApp da loja ou mostre a parte Atendimento.",
    });
  }
  return naOrdem;
}

type Foto = { conteudo: unknown; escondidas: readonly string[]; versaoDoModelo: number };

/** Chaves em ordem; `JSON.stringify` já descarta as `undefined`. */
function assinatura(f: Foto): string {
  return JSON.stringify([f.versaoDoModelo, [...new Set(f.escondidas)].sort(), f.conteudo], (_, v: unknown) =>
    typeof v === "object" && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v);
}

export const mesmaFoto = (a: Foto, b: Foto): boolean => assinatura(a) === assinatura(b);

/** Os mesmos do CHECK `site_pages_path_reservado`. */
const RESERVADO_RE = /^\/(api|s|r|c|p|j|bio|chat|rastreio|painel|login|fonts)(\/|$)/;

export type CaminhoConferido =
  | { ok: true; caminho: string }
  | { ok: false; motivo: "formato" | "reservado" | "em_uso"; aviso: string; sugestao: string | null };

const semPontas = (c: string): string => {
  let fim = c.length;
  while (fim > 0 && (c[fim - 1] === "/" || c[fim - 1] === "-")) fim--;
  return c.slice(0, fim);
};

/** Um endereço livre e válido parecido com o pedido; null se não sobrar letra nem número. */
function sugerir(pedido: string, usados: readonly string[]): string | null {
  const pedacos = pedido
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split("/")
    .map((p) => p.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""))
    .filter(Boolean);
  if (!pedacos.length) return null;
  let base = `/${pedacos.join("/")}`;
  if (RESERVADO_RE.test(base)) base = `/loja-${base.slice(1)}`;
  base = semPontas(base.slice(0, CAMINHO_MAX));
  let livre = base;
  for (let n = 2; usados.includes(livre); n++) livre = `${semPontas(base.slice(0, CAMINHO_MAX - `-${n}`.length))}-${n}`;
  return livre;
}

/** O endereço que a loja digitou. Só apara as pontas: acento, maiúscula e espaço voltam como sugestão. */
export function conferirCaminho(pedido: string, usados: readonly string[]): CaminhoConferido {
  let resto = pedido.trim();
  const vazio = !resto;
  if (resto.startsWith("/")) resto = resto.slice(1);
  while (resto.endsWith("/")) resto = resto.slice(0, -1);
  const caminho = `/${resto}`;

  if (vazio || !caminhoValido(caminho)) {
    const aviso = vazio
      ? "Escreva o endereço da página."
      : caminho.length > CAMINHO_MAX
        ? `Use até ${CAMINHO_MAX} caracteres.`
        : "Use só letras sem acento, números e hífen.";
    return { ok: false, motivo: "formato", aviso, sugestao: vazio ? null : sugerir(caminho, usados) };
  }
  if (RESERVADO_RE.test(caminho)) {
    return { ok: false, motivo: "reservado", aviso: "Esse endereço é usado pelo sistema. Escolha outro.", sugestao: sugerir(caminho, usados) };
  }
  if (usados.includes(caminho)) {
    const sugestao = sugerir(caminho === "/" ? "/inicio" : caminho, usados);
    return { ok: false, motivo: "em_uso", aviso: "Outra página da loja já usa esse endereço.", sugestao };
  }
  return { ok: true, caminho };
}

const TITULO_MAX = 60;
const DESCRICAO_MAX = 155;

/** Corta no fim de uma palavra; palavra maior que o teto é cortada no meio, sem partir emoji. */
function cortar(texto: string, max: number): string {
  const limpo = texto.replace(/\s+/g, " ").trim();
  if (limpo.length <= max) return limpo;
  const espaco = limpo.lastIndexOf(" ", max);
  return limpo.slice(0, espaco > 0 ? espaco : max).replace(/[\uD800-\uDBFF]$/, "");
}

function primeiraFoto(campos: readonly Campo[], c: Conteudo | ItemDeLista): string | null {
  for (const campo of campos) {
    const valor = valorDe(c, campo.id);
    if (campo.tipo === "foto") {
      const foto = valor as ValorDeFoto | null;
      if (foto && "midia" in foto && foto.midia) return foto.midia;
    }
    if (campo.tipo === "lista" && Array.isArray(valor)) {
      for (const item of valor as ItemDeLista[]) {
        const midia = primeiraFoto(campo.item, item);
        if (midia) return midia;
      }
    }
  }
  return null;
}

/** Lista em que cada item fala de um produto só. */
const deUmProduto = (campo: Campo): boolean =>
  campo.tipo === "lista" && campo.item.some((i) => i.tipo === "produtos" && i.papel === "dados");

/**
 * O título, a descrição e a imagem da busca quando a loja não escreveu os dela. `imagem` é o id da mídia. `artigos` = os do
 * blog, do mais novo para o mais velho: o link da lista mostra a imagem do primeiro.
 */
export function buscaPadrao(
  o: { modelo: Modelo; conteudo: Conteudo; marca: Marca; escondidas: readonly string[]; artigos?: readonly ArtigoNaLista[] },
): { titulo: string; descricao: string; imagem: string | null } {
  const fora = escondidasDoModelo(o.modelo, o.escondidas);
  // As partes da página de um produto falam dele, e não desta.
  const naTela = camposDoModelo({ ...o.modelo, partes: o.modelo.partes.filter((p) => !fora.includes(p.id) && !p.doProduto) });
  const escondidos = new Set(camposDoModelo(o.modelo).filter((c) => !naTela.includes(c)).map((c) => c.id));
  const escrito = (campo: string) => {
    const v = escondidos.has(campo) ? "" : valorDe(o.conteudo, campo);
    if (typeof v !== "string") return "";
    const lido = trocarLoja(v, o.marca).trim();
    if (!o.modelo.textoComMarcas) return lido;
    // Conta que só a página sabe fazer (`{menor}`): o texto fica fora, e nunca aparece a marca crua.
    return /\{[a-z_]+\}/.test(lido) ? "" : textoPuro(lido);
  };
  const titulo = [escrito("titulo"), escrito("titulo_destaque")].filter(Boolean).join(" ");
  // No artigo, o rosto de quem escreveu não é imagem para compartilhar. Na página de produto, a capa de um não serve a outro.
  const fotos = naTela.filter((c) => !(o.modelo.id === "artigo" && c.id === "autor_foto") && !(o.modelo.filhos === "produto" && deUmProduto(c)));
  return {
    // `capa_*` são os ids do quiz.
    titulo: cortar(titulo || escrito("capa_titulo") || o.marca.nome || o.modelo.nome, TITULO_MAX),
    descricao: cortar(escrito("texto") || escrito("capa_texto") || escrito("faixa"), DESCRICAO_MAX),
    imagem: (o.modelo.blog === "lista" ? o.artigos?.[0]?.imagemDoLink : null) ?? primeiraFoto(fotos, o.conteudo) ?? o.marca.logo,
  };
}

/** Os domínios próprios ativos da loja, sem esquema. */
export type DominiosAtivos = {
  links: string | null;
  site: string | null;
  /** Os `frontPaths` do domínio do site. Com lista, o site da loja está na frente e só o que ela cobre é da Girumo ali. */
  frente?: readonly string[] | null;
};

type Endereco = {
  /** `getPublicSiteUrl()`. */
  site: string;
  loja: string;
  dominios: DominiosAtivos;
  caminho: string;
};

const naGirumo = (o: Endereco): string => `${o.site}${enderecoNoLugar({ uso: "girumo", loja: o.loja }, o.caminho)}`;

/** A página inicial não tem endereço no domínio de links: lá, `/s` é o link de uma campanha. */
const noDeLinks = (o: Endereco): string | null =>
  o.dominios.links && caminhoValido(o.caminho) && o.caminho !== "/"
    ? `https://${o.dominios.links}${enderecoNoLugar({ uso: "links", loja: o.loja }, o.caminho)}`
    : null;

/** O domínio do site nesta página: null sem ele, ou quando o site da loja, na frente, não a busca. */
export const dominioDoSiteEm = (d: DominiosAtivos, caminho: string): string | null =>
  d.frente && !naFrente(d.frente, caminho) ? null : d.site;

/** No domínio do site toda página tem endereço, a inicial também; com o site da loja na frente, só a que ele busca. */
const noDoSite = (o: Endereco): string | null => {
  const site = dominioDoSiteEm(o.dominios, o.caminho);
  return site && caminhoValido(o.caminho) ? `https://${site}${enderecoNoLugar({ uso: "principal", loja: o.loja }, o.caminho)}` : null;
};

/** O endereço para mostrar e copiar: o do site, que é o que vai para a busca; senão o de links; senão o da Girumo. */
export const enderecoPublico = (o: Endereco): string => noDoSite(o) ?? noDeLinks(o) ?? naGirumo(o);

/** Todo endereço vivo da página, como o medidor da Jornada grava. */
export function paginasDoFunil(o: Endereco): { host: string; path: string }[] {
  return [naGirumo(o), noDeLinks(o), noDoSite(o)].flatMap((url) => {
    const limpo = url ? caminhoLimpo(url) : null;
    return limpo ? [{ host: limpo.host, path: limpo.caminho }] : [];
  });
}

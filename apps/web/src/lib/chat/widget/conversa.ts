/**
 * Conversa (`/chat/c.js`): roda dentro do documento `/chat/<id>`, carregada com `defer`.
 *
 * Liga as peças: lê o bloco `gw-dados`, aplica cor e letra por CSSOM, anda no roteiro (`estado.ts`),
 * fala com as rotas (`api.ts`), lembra a conversa (`guardar.ts`), desenha (`tela.ts`) e conversa com o
 * carregador por `postMessage` (`mensagens.ts`, PR 4).
 *
 * Mensagens: só aceita de `window.parent`; o primeiro `ola` fixa `event.origin` como o site que embutiu
 * e toda mensagem seguinte tem de vir dele; `pronto` é a única que sai com "*" (não leva dado), todas
 * as outras vão só para a origem guardada. Aberto direto (fora de iframe): página inteira, sem mensagens.
 */
import type { Aparencia, DadosDoChat, NoFim, Respostas } from "../tipos";
import { abrirWhatsapp, ehCelular, ESPERA_DO_DEEP_MS } from "./abrir-whatsapp";
import { beaconDe, criarCanal, enviarPorFetch, type Visita } from "./api";
import {
  comecar,
  concluido,
  escolher,
  esperando,
  fimQueParou,
  itensDaConversa,
  lembrado,
  preencher,
  progresso,
  pular,
  tentarDeNovo,
  textoDoTopo,
  textoSobre,
  type Estado,
} from "./estado";
import { armazem, esquecerConversa, gravarConversa, gravarPassou, lerConversa, lerPassou, podeRecarregar } from "./guardar";
import { lerDoCarregador, origemDoPainel, origemLimpa, type DaConversa } from "./mensagens";
import { origemDaAberturaDireta } from "./origem";
import { criarTela, TEXTOS, type Acoes, type Fixos, type Modo, type Vista } from "./tela";

export const ESPERA_DO_OLA_MS = 2000;
export const CONTAGEM_MS = 3000;
/** Borda em volta do que a conversa desenha (a sombra precisa de espaço dentro do iframe). */
export const ESPACO = 16;
export const PAINEL = { largura: 372, altura: 560, vao: 12, botao: 60 };

const LETRAS: Record<Aparencia["letra"], string> = {
  sistema: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  lexend: '"Lexend", system-ui, -apple-system, "Segoe UI", sans-serif',
  manrope: '"Manrope", system-ui, -apple-system, "Segoe UI", sans-serif',
  jost: '"Jost", system-ui, -apple-system, "Segoe UI", sans-serif',
};

/** Cores do mockup, para documento antigo sem algum campo (o HTML fica em cache uns minutos depois de um deploy). */
const CORES = { topo: "#173f68", botoes: "#e98b2b", respostas: "#d6e6f6" };

function lerDados(): DadosDoChat | null {
  const bloco = document.getElementById("gw-dados");
  if (!bloco) return null;
  let d: DadosDoChat;
  try {
    d = JSON.parse(bloco.textContent || "") as DadosDoChat;
  } catch {
    return null;
  }
  if (!d || !d.roteiro || !Array.isArray(d.roteiro.nodes) || !Array.isArray(d.roteiro.edges) || typeof d.token !== "string") return null;
  const a = (d.aparencia || {}) as Partial<Aparencia>;
  const b = (a.balao || {}) as Partial<Aparencia["balao"]>;
  d.aparencia = {
    nome: a.nome || "",
    linha: typeof a.linha === "string" ? a.linha : "Atendimento",
    foto: typeof a.foto === "string" && a.foto.indexOf("https://") === 0 ? a.foto : null,
    cores: { ...CORES, ...(a.cores || {}) },
    letra: a.letra && LETRAS[a.letra] ? a.letra : "sistema",
    balao: {
      ligado: b.ligado !== false,
      texto: b.texto || "",
      lado: b.lado === "esquerda" ? "esquerda" : "direita",
      abrirSozinhoSeg: typeof b.abrirSozinhoSeg === "number" && b.abrirSozinhoSeg > 0 ? b.abrirSozinhoSeg : null,
      telaCheiaNoCelular: b.telaCheiaNoCelular !== false,
    },
  };
  return d;
}

/** Cor e letra da loja por CSSOM: a CSP barra `<style>` criado por código e atributo `style=`, não `setProperty`. */
function aplicarAparencia(a: Aparencia): void {
  const s = document.documentElement.style;
  const cores: Array<[string, string]> = [
    ["topo", a.cores.topo],
    ["botoes", a.cores.botoes],
    ["respostas", a.cores.respostas],
  ];
  for (const [nome, cor] of cores) {
    s.setProperty(`--gw-${nome}`, cor);
    s.setProperty(`--gw-${nome}-texto`, textoSobre(cor));
  }
  s.setProperty("--gw-letra", LETRAS[a.letra]);
}

function fimDoCaminho(e: Estado): NoFim | null {
  return e.andamento.tipo === "fim" ? e.andamento.no : null;
}

function iniciar(): void {
  const dados = lerDados();
  const raiz = document.getElementById("gw-raiz");
  if (!dados || !raiz) return;
  const flow = dados.roteiro;
  // `let`: a prévia do painel troca a aparência no documento de teste (PR 9).
  let ap = dados.aparencia;
  aplicarAparencia(ap);
  const teste = dados.teste;

  const direto = window.parent === window;
  const sessao = dados.teste ? null : armazem("sessionStorage");
  const local = dados.teste ? null : armazem("localStorage");
  const reduzido = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // --- O que a visita já fez ------------------------------------------------------------------
  const guardado = lerConversa(sessao, dados.chat, dados.versao);
  let estado: Estado;
  /** Só a falha de rede, 429 ou 5xx vale repetir; 413, 409 e 404 dariam o mesmo erro de novo. */
  let podeRepetir = true;
  if (guardado) {
    estado = comecar(flow, guardado.respostas);
    if (guardado.final && estado.fase === "enviando") estado = { ...estado, fase: "qualificado", final: guardado.final };
  } else {
    const passou = dados.reconhecerRetorno ? lerPassou(local, dados.chat, Date.now()) : null;
    estado = passou ? lembrado(flow, passou) : comecar(flow);
  }
  let avisou = guardado ? guardado.avisou : estado.retorno;
  let pixelMarcado = guardado ? guardado.pixel : false;
  let fechou = guardado ? guardado.fechou : false;
  let aberto = false;
  let whatsappMarcado = false;

  // --- Quem embutiu ----------------------------------------------------------------------------
  /** Origem do site que embutiu. Só existe depois do `ola`. */
  let site: string | null = null;
  let celular = direto && ehCelular(navigator.userAgent);
  let inline = false;
  let largura = 0;
  let iniciado = false;

  const visita: Visita = {
    chat: dados.chat,
    token: dados.token,
    teste: dados.teste,
    origem: direto
      ? origemDaAberturaDireta(location.href, document.referrer)
      : origemLimpa({ pagina: null, entrada: null, referrer: document.referrer }),
    contexto: null,
    site: null,
    hp: () => tela.hp(),
  };

  const enviar = (m: DaConversa): void => {
    if (site) window.parent.postMessage(m, site);
  };

  function salvar(): void {
    if (!sessao) return;
    gravarConversa(sessao, dados!.chat, {
      v: 1,
      versao: dados!.versao,
      respostas: estado.respostas,
      sessao: canal.sessao(),
      final: estado.retorno ? null : estado.final,
      avisou,
      pixel: pixelMarcado,
      fechou,
      aberto,
    });
  }

  const canal = criarCanal(
    visita,
    {
      enviar: enviarPorFetch(window.fetch.bind(window)),
      depois: (ms, f) => void setTimeout(f, ms),
      tokenVencido: () => {
        // Documento aberto há mais de 24 h: recarrega uma vez, a conversa volta do sessionStorage.
        if (podeRecarregar(sessao, dados.chat)) {
          salvar();
          location.reload();
        }
      },
      aoAbrirSessao: () => salvar(),
    },
    guardado ? guardado.sessao : null,
  );

  // --- Tela ------------------------------------------------------------------------------------
  function fixos(): Fixos {
    return {
      nome: ap.nome || dados!.loja,
      foto: ap.foto,
      teste: dados!.teste,
      balaoTexto: ap.balao.texto,
      horario: dados!.horario,
      privacidadeUrl: dados!.privacidadeUrl,
    };
  }

  const acoes: Acoes = {
    abrir: () => abrir(null),
    fechar,
    escolher: (opcao) => mudar(escolher(flow, estado, opcao), true),
    enviar: (texto) => mudar(preencher(flow, estado, texto), true),
    pular: () => mudar(pular(flow, estado), true),
    recomecar,
    tentar: () => mudar(tentarDeNovo(estado), true),
    destino: cliqueNoDestino,
    foco: () => setTimeout(() => tela.rolar(), 300),
  };

  let tela = criarTela(raiz, fixos(), acoes);

  /**
   * Prévia do painel (PR 9): a aparência da edição, ainda não salva. Esvazia a raiz e refaz a tela
   * com os mesmos `acoes`; o estado da conversa continua aqui e a lista é redesenhada a partir dele.
   */
  function trocarAparencia(nova: Aparencia): void {
    ap = nova;
    aplicarAparencia(ap);
    const caixa = raiz!;
    while (caixa.firstChild) caixa.removeChild(caixa.firstChild);
    tela = criarTela(caixa, fixos(), acoes);
    aplicarModo();
    desenhar(false);
  }

  function vista(): Vista {
    const p = progresso(flow, estado);
    const fim = fimDoCaminho(estado);
    return {
      topo: textoDoTopo(ap.linha, flow, estado),
      barra: p ? { total: p.total, cheios: estado.fase === "qualificado" ? p.total : p.cheios } : null,
      itens: itensDaConversa(flow, estado),
      esperando: esperando(estado),
      erro: estado.erro,
      fase: estado.fase,
      final: estado.final,
      retorno: estado.retorno,
      saida: fim && fim.result === "desqualificado" && fim.exit ? fim.exit : null,
      podeTentar: podeRepetir && !!fim && fim.result === "qualificado",
    };
  }

  function desenhar(animar: boolean): void {
    tela.desenhar(vista(), animar && !reduzido);
  }

  // --- Andar na conversa -----------------------------------------------------------------------
  function mudar(novo: Estado, daVisita: boolean): void {
    if (novo === estado) return;
    const antes = estado;
    estado = novo;
    salvar();
    desenhar(daVisita);
    if (estado.fase === "enviando" && antes.fase !== "enviando") void concluir();
    else if (estado.respostas !== antes.respostas && (estado.fase === "conversando" || estado.fase === "desqualificado")) {
      canal.registrar(estado.respostas);
    }
    avisarParada(antes);
    if (daVisita && esperando(estado).tipo === "campo") setTimeout(() => tela.focarCampo(), 0);
  }

  async function concluir(): Promise<void> {
    const pedido: Respostas = estado.respostas;
    const c = await canal.concluir(pedido);
    if (estado.respostas !== pedido) return; // a visita recomeçou no meio
    podeRepetir = c.tipo === "tentar";
    mudar(concluido(flow, estado, c), false);
    const final = estado.final;
    if (estado.fase !== "qualificado" || !final) return;
    gravarPassou(local, dados!.chat, final, Date.now());
    avisarQualificado();
    contar();
  }

  /** Uma vez, na transição para o final de quem para; nada no teste, sem site ou na visita de retorno. */
  function avisarParada(antes: Estado): void {
    const fim = fimQueParou(antes, estado);
    if (fim === null || teste || !site || estado.retorno) return;
    enviar({ girumoChat: 1, tipo: "parou", fim });
  }

  function avisarQualificado(): void {
    const f = estado.final;
    if (avisou || !site || !f || !f.evento || estado.retorno) return;
    enviar({ girumoChat: 1, tipo: "qualificado", evento: f.evento, etiqueta: f.etiqueta, codigo: f.codigo, pixel: dados!.pixel });
    avisou = true;
    salvar();
  }

  function recomecar(): void {
    pararContagem();
    canal.reiniciar();
    esquecerConversa(sessao, dados!.chat);
    avisou = false;
    pixelMarcado = false;
    whatsappMarcado = false;
    mudar(comecar(flow), false);
  }

  // --- WhatsApp --------------------------------------------------------------------------------
  let contagem: ReturnType<typeof setTimeout> | null = null;

  function pararContagem(): void {
    if (contagem) clearTimeout(contagem);
    contagem = null;
  }

  function marcarWhatsapp(): void {
    if (whatsappMarcado || !canal.sessao()) return;
    whatsappMarcado = true;
    canal.evento("whatsapp", estado.respostas);
  }

  function depoisDeAbrir(): void {
    setTimeout(() => tela.dica(TEXTOS.naoAbriu), ESPERA_DO_DEEP_MS + 300);
  }

  /** Só no celular, só com `abrirWhatsappSozinho`, só com o chat na tela e só logo depois do `concluir`. */
  function contar(): void {
    const f = estado.final;
    if (!f || f.destino.tipo === "mensagem" || !celular || !dados!.abrirWhatsappSozinho) return;
    if (!direto && !inline && !aberto) return;
    if (!direto && !site) return; // embutido sem carregador: só o botão
    const destino = f.destino;
    tela.dica(TEXTOS.contagem);
    contagem = setTimeout(() => {
      contagem = null;
      if (estado.final !== f) return;
      if (site) enviar({ girumoChat: 1, tipo: "whatsapp", https: destino.https, deep: destino.deep, sozinho: true });
      else abrirWhatsapp({ https: destino.https, deep: destino.deep });
      marcarWhatsapp();
      depoisDeAbrir();
    }, CONTAGEM_MS);
  }

  function cliqueNoDestino(e: MouseEvent): void {
    const f = estado.final;
    if (!f || f.destino.tipo === "mensagem") return;
    pararContagem();
    const { https, deep } = f.destino;
    if (site) {
      // Embutido: quem navega é a página de cima (iframe de outra origem não abre esquema externo).
      e.preventDefault();
      enviar({ girumoChat: 1, tipo: "whatsapp", https, deep, sozinho: false });
    } else if (direto && celular) {
      e.preventDefault();
      abrirWhatsapp({ https, deep });
    }
    // Aberto direto no computador, ou embutido sem carregador respondendo: o `<a target="_blank">` abre sozinho.
    marcarWhatsapp();
    depoisDeAbrir();
  }

  // --- Abrir, fechar e tamanho -----------------------------------------------------------------
  function modo(): Modo {
    if (direto) return "pagina";
    if (inline) return "inline";
    if (aberto) return celular && ap.balao.telaCheiaNoCelular ? "tela" : "painel";
    return ap.balao.ligado ? "balao" : "oculto";
  }

  function aplicarModo(): void {
    const m = modo();
    tela.modo(m, ap.balao.lado);
    if (!site || m === "pagina") return;
    let l = 0;
    let a = 0;
    if (m === "balao") {
      const b = tela.balao();
      l = b.largura + 2 * ESPACO;
      a = b.altura + 2 * ESPACO;
    } else if (m === "painel") {
      l = Math.min(PAINEL.largura + 2 * ESPACO, largura || PAINEL.largura + 2 * ESPACO);
      a = PAINEL.altura + PAINEL.vao + PAINEL.botao + 2 * ESPACO;
    }
    enviar({ girumoChat: 1, tipo: "tamanho", modo: m, largura: l, altura: a, lado: ap.balao.lado });
  }

  function abrir(contexto: string | null): void {
    // O contexto do botão que abriu só vale antes da primeira resposta (vai no `sessao`).
    if (contexto && !canal.sessao()) visita.contexto = contexto;
    if (aberto || direto || inline) return;
    aberto = true;
    aplicarModo();
    salvar();
  }

  function fechar(): void {
    if (!aberto) return;
    aberto = false;
    fechou = true;
    pararContagem();
    aplicarModo();
    salvar();
  }

  /** Primeira vez que dá para desenhar: aberto direto na hora; embutido depois do `ola` (ou da espera). */
  function comecarTela(): void {
    if (iniciado) return;
    iniciado = true;
    aberto = !!guardado && guardado.aberto && !celular && !inline;
    aplicarModo();
    desenhar(false);
    if (estado.fase === "enviando") void concluir();
    else if (estado.fase === "qualificado") avisarQualificado();
    const seg = ap.balao.abrirSozinhoSeg;
    if (!direto && !inline && seg !== null && !fechou && !aberto) {
      setTimeout(() => {
        if (!fechou) abrir(null);
      }, seg * 1000);
    }
    if (document.fonts && site) void document.fonts.ready.then(() => modo() === "balao" && aplicarModo());
  }

  // --- Mensagens -------------------------------------------------------------------------------
  if (direto) {
    comecarTela();
    // Aberto direto no celular: a tela acompanha o teclado (`visualViewport`), e a última mensagem fica à vista.
    const vv = window.visualViewport;
    if (vv) {
      const ajustar = (): void => {
        document.documentElement.style.setProperty("--gw-altura", `${Math.round(vv.height)}px`);
        tela.rolar();
      };
      vv.addEventListener("resize", ajustar);
      ajustar();
    }
  } else {
    window.addEventListener("message", (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      const m = lerDoCarregador(e.data);
      if (!m) return;
      if (site === null) {
        // Página de cima sem origem (sandbox, `data:`): não há para onde responder com endereço certo.
        if (m.tipo !== "ola" || !e.origin || e.origin === "null" || iniciado) return;
        site = e.origin;
        visita.site = site;
        visita.origem = m.origem;
        visita.jornada = m.jornada;
        celular = m.celular;
        inline = m.inline;
        largura = m.largura;
        comecarTela();
        return;
      }
      if (e.origin !== site) return;
      if (m.tipo === "aparencia") {
        // Só a prévia do painel e só no documento de teste: chat publicado ignora (Review Focus 6).
        if (teste && origemDoPainel(e.origin, location.origin)) trocarAparencia(m.aparencia);
        return;
      }
      // Segundo `ola`: a configuração da Jornada chegou depois do primeiro.
      if (m.tipo === "ola") visita.jornada = m.jornada || visita.jornada;
      else if (m.tipo === "abrir") abrir(m.contexto);
      else if (m.tipo === "fechar") fechar();
      else if (m.tipo === "pixel" && m.lead && !pixelMarcado && canal.sessao() && estado.fase === "qualificado") {
        pixelMarcado = true;
        canal.evento("pixel", estado.respostas);
        salvar();
      }
    });
    // Sem carregador respondendo (alguém pôs o iframe à mão): desenha como encaixado, sem mensagens.
    setTimeout(() => {
      if (site === null && !iniciado) {
        inline = true;
        comecarTela();
      }
    }, ESPERA_DO_OLA_MS);
    // Antes do `ola` a conversa não sabe quem embutiu. `pronto` não leva dado e é a única mensagem com "*".
    window.parent.postMessage({ girumoChat: 1, tipo: "pronto" } as DaConversa, "*");
  }

  window.addEventListener("pagehide", () => {
    canal.despejar(beaconDe(navigator));
    salvar();
  });
}

iniciar();

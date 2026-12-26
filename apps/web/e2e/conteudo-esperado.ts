/**
 * O que cada tela do painel tem que PROVAR que renderizou.
 *
 * Existe por causa do achado D.3 da auditoria de 22/08/2026: as quatro
 * assercoes do smoke (`status < 400`, shell visivel, `pageerror` vazio, 5xx
 * vazio) ficam TODAS verdes com a tela quebrada. Uma tela que responde 200,
 * monta o shell e renderiza um miolo vazio passa em todas as quatro — foi
 * assim que o B.1 (`/admin/billing` e `/admin/instancias` sem dado) chegou em
 * producao com o CI verde.
 *
 * O registro vive aqui e nao dentro do spec para que a guarda de completude
 * consiga cobrar entrada nova: rota nova aparece na varredura do filesystem e
 * QUEBRA a suite ate alguem declarar o que ela deve mostrar. Sem isso, tela
 * nova nasce sem cobertura em silencio — que e como este buraco nasceu.
 */

import type { APIRequestContext } from "@playwright/test";

import { formatPhoneBR } from "../src/lib/phone";

/**
 * A fonte de dados da lista principal da tela.
 *
 * A expectativa NAO e escrita a mao ("grupos tem 3 itens"): ela e derivada da
 * API em tempo de execucao. Numero fixo aqui viraria armadilha permanente — foi
 * o que aconteceu com a meta do cartao compartilhavel, que quebrou o CI quando
 * o tenant de QA passou de 51 leads (22/08/2026). Derivando, o teste se ajusta
 * ao ambiente e mesmo assim REPROVA: se a API entrega N registros e a tela nao
 * mostra nenhum, isso e o defeito, nao o ambiente.
 */
export type ListaEsperada = {
  /** Rota de API que alimenta a lista. */
  api: string;
  /**
   * Extrai do JSON o texto que TEM que aparecer na tela. `null` quando a API
   * nao devolveu registro nenhum — ai o teste inverte e cobra o estado-vazio.
   */
  marca: (json: unknown) => string | null;
  /**
   * O texto do estado-vazio da tela.
   *
   * Serve para os dois lados: com dado, ele NAO pode estar na tela (senao a
   * lista renderizou vazia apesar de a API ter entregue); sem dado, ele TEM que
   * estar (prova que a tela decidiu "vazio" em vez de travar no skeleton).
   */
  vazio: RegExp;
};

export type ConteudoEsperado = {
  /**
   * Texto que so existe quando a ROTA renderizou — nao o shell, nao o skeleton,
   * nao a tela de erro.
   *
   * Essa distincao e o ponto: uma tela monta o `<h1>` so depois do fetch
   * resolver, e enquanto carrega mostra caixas cinza. E `/painel`
   * renderiza `<h1>Inicio` TAMBEM no `LoadError` (`dashboard-states.tsx:33`),
   * entao a ancora dele e "Seu ritmo", que so o dashboard cheio tem. Ancora
   * escolhida no cabecalho errado passa com a tela morta.
   */
  ancora: RegExp;
  /** Quando a tela tem lista vinda do servidor. */
  lista?: ListaEsperada;
  /**
   * Justificativa obrigatoria quando a tela NAO tem lista conferivel. Texto, e
   * nao um booleano, para que a proxima pessoa leia o motivo em vez de herdar
   * uma isencao sem procedencia.
   */
  semLista?: string;
  /**
   * Quando a tela depende de algo que a loja de QA pode nao ter (um add-on).
   * Devolve o motivo e o spec pula a rota em vez de falhar; `null` = disponivel.
   * A completude continua exigindo a entrada declarada.
   */
  indisponivel?(request: APIRequestContext): Promise<string | null>;
};

/** A ancora das telas do Instagram so existe com o add-on liberado. */
async function instagramIndisponivel(request: APIRequestContext): Promise<string | null> {
  const res = await request.get("/api/ig/status");
  const liberado = res.ok() && ((await res.json()) as { enabled?: boolean }).enabled === true;
  return liberado ? null : "A loja de QA nao tem instagram_enabled; libere em tenant_settings.";
}

async function rastreioIndisponivel(request: APIRequestContext): Promise<string | null> {
  const res = await request.get("/api/rastreio/status");
  const liberado = res.ok() && ((await res.json()) as { enabled?: boolean }).enabled === true;
  return liberado ? null : "A loja de QA não tem rastreio_enabled; libere em tenant_settings.";
}

async function chatIndisponivel(request: APIRequestContext): Promise<string | null> {
  const res = await request.get("/api/chat-do-site/status");
  const liberado = res.ok() && ((await res.json()) as { enabled?: boolean }).enabled === true;
  return liberado ? null : "A loja de QA não tem chat_enabled; libere em Admin › Loja › Chat do site.";
}

async function produtosIndisponivel(request: APIRequestContext): Promise<string | null> {
  const res = await request.get("/api/site/status");
  const liberado = res.ok() && ((await res.json()) as { enabled?: boolean }).enabled === true;
  return liberado ? null : "A loja de QA não tem site_enabled; libere em Admin › Loja.";
}

/**
 * Pega o primeiro texto util de uma lista de registros da API.
 *
 * Tenta varios campos porque as rotas nao tem shape unico (`name` em grupos e
 * campanhas, `slug` em paginas, `email` em membros). O piso de 3 caracteres e
 * proposital: marca curta demais ("Ok", "A") casa com qualquer coisa na pagina
 * e o assert passa sem provar nada.
 */
export function primeiroTexto(json: unknown, ...campos: string[]): string | null {
  if (!Array.isArray(json)) return null;

  for (const item of json) {
    if (!item || typeof item !== "object") continue;
    for (const campo of campos) {
      const valor = (item as Record<string, unknown>)[campo];
      if (typeof valor === "string" && valor.trim().length >= 3) return valor.trim();
    }
  }

  return null;
}

/** Campos de nome usados pelas listas do painel, na ordem de preferencia. */
const NOME = ["name", "title", "label", "slug", "email"];


export const CONTEUDO_ESPERADO: Record<string, ConteudoEsperado> = {
  "/painel": {
    // NAO "Inicio": `dashboard-states.tsx` renderiza esse mesmo <h1> na tela de
    // erro, entao ele passaria com o dashboard sem ter carregado nada.
    //
    // "Entraram hoje" e o rotulo da faixa da Inicio ao vivo; a tela de erro nao o tem.
    ancora: /Entraram hoje/,
    semLista:
      "O mapa mostra cada grupo como celula (numero + aria-label/tooltip), sem o nome como texto visivel; " +
      "a ancora ja prova que a faixa carregou os dados do tenant.",
  },

  "/painel/agenda": {
    ancora: /Campanhas/,
    semLista: "Redirect para /painel/campanhas (a agenda foi incorporada la); quem confere e ela.",
  },

  "/painel/automacoes": {
    ancora: /Roteiros prontos de disparo/,
    semLista: "Redirect para /painel/funis (Automacoes saiu em 23/09/2026); quem confere e ela.",
  },

  "/painel/funis": {
    ancora: /Roteiros prontos de disparo/,
    lista: {
      api: "/api/funis",
      // Envelope { agendados, enviados }: a tela mostra o nome da campanha de cada funil.
      marca: (j) => {
        const o = (j ?? {}) as { agendados?: { campaign?: { name?: string } }[]; enviados?: { campaign?: { name?: string } }[] };
        return [...(o.agendados ?? []), ...(o.enviados ?? [])][0]?.campaign?.name ?? null;
      },
      vazio: /Nenhum funil ainda/i,
    },
  },

  "/painel/biblioteca": {
    ancora: /Biblioteca/,
    semLista: "As copies sao constante do bundle (lib/library-copies), nao dado de servidor.",
  },

  "/painel/campanhas": {
    ancora: /Campanhas/,
    lista: {
      api: "/api/campanhas",
      marca: (j) => primeiroTexto(j, ...NOME),
      vazio: /Nenhuma campanha/i,
    },
  },

  "/painel/campanhas/nova": {
    ancora: /Nova campanha/,
    semLista: "Formulario de criacao; nao lista registro existente.",
  },

  "/painel/campanhas/conflitos": {
    // O <h1> so monta depois do fetch. Casa nas tres variantes ("2 grupos estão em duas
    // campanhas", "1 grupo está em duas campanhas" e "Nenhum grupo está em duas campanhas")
    // e NAO no texto de erro da tela ("Não deu pra carregar os grupos que estão em duas
    // campanhas."), que e o que /em duas campanhas/ sozinho deixaria passar com a tela quebrada.
    // Acento importa: "está" (singular) nao casa com /estão?/ — por isso as duas formas.
    ancora: /(grupos estão|grupo está) em duas campanhas/,
    lista: {
      api: "/api/campanhas/conflitos",
      // `{ conflitos: [...] }`, nao array cru; o campo do grupo e `nome`.
      marca: (j) => primeiroTexto((j as { conflitos?: unknown } | null)?.conflitos, "nome"),
      vazio: /Nenhum grupo está em duas campanhas/,
    },
  },

  "/painel/produtos": {
    ancora: /vêm da Yampi/,
    semLista: "A lista vem da Yampi, que a loja de QA não tem; painel-produtos.spec.ts cobre a lista com a rota respondida.",
    indisponivel: produtosIndisponivel,
  },

  "/painel/comunidades": {
    // NAO "Comunidades": e o rotulo do item de menu (painel-nav.ts), entao
    // casaria em qualquer tela do painel. O subtitulo e do cabecalho desta
    // pagina (renderiza sem esperar o fetch); quem prova que a lista carregou
    // e o `lista` abaixo.
    ancora: /comunidades do WhatsApp que você administra/,
    lista: {
      api: "/api/comunidades",
      // A rota devolve `{ comunidades: [...], orfaos: [...] }`, nao um array
      // cru. O campo e `nome`, nao `name`:
      // e a mesma tabela de campanhas, mas outra vista.
      marca: (j) => {
        const comunidades = (j as { comunidades?: unknown } | null)?.comunidades;
        return primeiroTexto(comunidades, "nome");
      },
      vazio: /Nenhuma comunidade/i,
    },
  },

  "/painel/conectar": {
    // Dois modos na mesma rota: "Como conectar" (pareamento) e "Seu número"
    // (sessao aberta). Cobrar so o primeiro faria o smoke quebrar no dia em que
    // o tenant de teste estivesse conectado — por dado, nao por regresso.
    ancora: /Como conectar|Seu número/,
    semLista:
      "Depende da Evolution, que nao existe no ambiente de teste — o 502 do POST /api/instances ja esta tolerado em sessao-helpers.ts.",
  },

  "/painel/configuracoes": {
    ancora: /Configurações/,
    // A lista de membros existe, mas mora atras da aba "Equipe" (`section ===
    // "Equipe"`, page.tsx:295) e nao esta no DOM quando a tela carrega. Cobrar
    // ela daqui exigiria clicar na aba — isso e teste de fluxo, nao smoke de
    // renderizacao, e `equipe-convite.spec.ts` ja e o lugar dele.
    semLista: "A lista de membros so renderiza depois de abrir a aba Equipe; ver equipe-convite.spec.ts.",
  },

  "/painel/configuracoes/cancelar": {
    ancora: /Tem certeza que quer cancelar/,
    semLista: "Mostra agregados do tenant, nao lista; a ancora ja prova que saiu do skeleton.",
  },

  "/painel/montagem": {
    // A loja de QA nao tem montagem do G aberta: a tela leva a Configuracoes > Plano. A lista esta em painel-montagem.spec.ts.
    ancora: /Configurações/,
    semLista: "Sem montagem aberta a rota so redireciona; a lista com dado e provada em painel-montagem.spec.ts.",
  },

  "/painel/contatos": {
    ancora: /Contatos/,
    lista: {
      api: "/api/leads",
      marca: (j) => primeiroTexto(j, ...NOME, "phone"),
      vazio: /Nenhum contato/i,
    },
  },

  "/painel/dev-tools": {
    // A tela troca de cara conforme o gate; as duas contam como "renderizou".
    ancora: /Developer Tools|Bloqueado/,
    semLista: "Ferramenta interna, sem lista de dado do tenant.",
  },

  "/painel/disparos": {
    ancora: /Disparos/,
    lista: {
      api: "/api/disparos",
      // O disparo nao tem nome: a linha do historico mostra o texto do post.
      marca: (j) => primeiroTexto(j, "body"),
      // "disparo" na casca antiga, "post" na Vitrine — a tela nova fala como a
      // lojista fala. Vale nas duas ate o PR 10.
      vazio: /Nenhum (disparo|post)/i,
    },
  },

  "/painel/grupos": {
    ancora: /Grupos/,
    lista: {
      api: "/api/groups",
      marca: (j) => primeiroTexto(j, ...NOME),
      vazio: /Nenhum grupo/i,
    },
  },

  "/painel/instagram": {
    // Subtitulo do cabecalho das Conversas (aba padrao); o estado "nao liberado" nao o tem.
    ancora: /o robô cuida do que dá/,
    indisponivel: instagramIndisponivel,
    lista: {
      api: "/api/ig/conversations",
      // A API devolve `{ conversas: [...] }`; a lista mostra o @ de cada uma.
      marca: (j) => primeiroTexto((j as { conversas?: unknown } | null)?.conversas, "username"),
      vazio: /Nenhuma conversa ainda/i,
    },
  },

  "/painel/instagram/fluxos": {
    // Subtitulo do cabecalho da lista liberada; o estado "nao liberado" nao o tem.
    ancora: /respondem comentário e direct/,
    indisponivel: instagramIndisponivel,
    lista: {
      api: "/api/ig/flows",
      // A API devolve `{ flows: [...] }`, nao um array cru.
      marca: (j) => primeiroTexto((j as { flows?: unknown } | null)?.flows, "name"),
      vazio: /Nenhum fluxo ainda/i,
    },
  },

  "/painel/instagram/pessoas": {
    // Rótulo dos números, que só monta depois do GET de stats; o cabeçalho aparece também carregando.
    ancora: /Conversaram nas últimas 24 h/,
    indisponivel: instagramIndisponivel,
    lista: {
      api: "/api/ig/contacts",
      // A API devolve `{ pessoas: [...] }`; a tabela mostra o @ de cada uma.
      marca: (j) => primeiroTexto((j as { pessoas?: unknown } | null)?.pessoas, "username"),
      vazio: /Ninguém ainda/i,
    },
  },

  "/painel/instagram/novo": {
    // NAO "Novo fluxo": casa com o breadcrumb e com o estado "nao liberado".
    ancora: /Escolha por onde começar/,
    indisponivel: instagramIndisponivel,
    semLista: "Formulario de criacao; nao lista registro existente.",
  },

  "/painel/instagram/assinar": {
    // Subtitulo fixo da pagina: aparece em todos os estados (oferta, ja assinado, sem plano).
    ancora: /recebe no direct o link do grupo de WhatsApp/,
    semLista: "Oferta de assinatura do add-on; nao lista registro existente.",
  },

  "/painel/recuperar": {
    // Desligado (a loja de QA) avisa que ainda não está pronto; ligado, "falta configurar". O <h1> "Recuperar" monta antes do GET do status, então não serve de âncora.
    ancora: /O Recuperar ainda está sendo construído|Falta configurar/,
    semLista: "Casca do módulo: aviso de ainda não disponível ou o estado de configuração; ainda não há lista.",
  },

  "/painel/link-da-bio": {
    // So existe depois do GET: o estado vazio ("Monte o link da bio da loja") ou a contagem do
    // cartao Links ("N links · M aparecendo na pagina"). O <h1> "Link da bio" monta antes da
    // resposta, entao nao serve de ancora.
    ancora: /Monte o link da bio da loja|aparecendo na página/,
    lista: {
      api: "/api/link-da-bio",
      // A pagina da loja e um documento so: com pagina, a tela mostra o endereco dela (o dominio
      // proprio, se houver; senao o slug salvo); sem pagina, o estado vazio.
      marca: (j) => {
        const o = (j ?? {}) as { pagina?: { slug?: string } | null; dominio?: string | null };
        if (!o.pagina) return null;
        return o.dominio ?? o.pagina.slug ?? null;
      },
      vazio: /Monte o link da bio da loja/,
    },
  },
  "/painel/chat-do-site": {
    // Só existe depois do GET: o vazio ou o cabeçalho da tabela. "Seus chats" e os modelos montam antes
    // da resposta, então não servem de âncora.
    ancora: /Nenhum chat ainda|Última conversa/,
    indisponivel: chatIndisponivel,
    lista: {
      api: "/api/chat-do-site",
      marca: (j) => primeiroTexto((j as { chats?: unknown } | null)?.chats, "nome"),
      vazio: /Nenhum chat ainda/,
    },
  },
  "/painel/pages": {
    ancora: /Páginas/,
    lista: {
      api: "/api/pages",
      marca: (j) => primeiroTexto(j, ...NOME),
      vazio: /Nenhuma página/i,
    },
  },

  "/painel/pages/nova": {
    ancora: /Nova página/,
    semLista: "Formulario de criacao; nao lista registro existente.",
  },

  "/painel/pages/site/dados": {
    // A loja de QA não tem `site_enabled`: a rota responde 404 e a tela diz isso. Com a liberação, o formulário.
    ancora: /Nome da loja|Página não encontrada/,
    semLista: "Formulário dos dados da loja; não lista registro existente.",
  },

  "/painel/resultados": {
    ancora: /Resultados/,
    semLista:
      "Agrega leads/pedidos/cliques em numeros; a lista dela depende de campanha, que /painel/campanhas ja confere.",
  },
  "/painel/resultados/anuncios": {
    // Só existe com a resposta da rota na tela: o funil (loja com cadastro) ou a tela
    // Vazio (loja de QA, sem cadastro). Nenhum dos dois aparece no esqueleto nem no erro.
    ancora: /Do anúncio à venda|Ainda não chegou nenhum cadastro com origem/,
    semLista:
      "Agrega cadastros, entradas e pedidos em funil; quem confere o número contra o banco é o teste de integração de attribution_report.",
  },

  "/painel/resultados/clientes": {
    // A loja de QA não tem a Jornada: a rota volta para Resultados. A tela ligada é do painel-jornada-clientes.spec.ts.
    ancora: /Do clique ao cliente/,
    semLista: "Jornada desligada redireciona; com ela ligada, a lista é conferida com rota interceptada no spec próprio.",
  },

  "/painel/resultados/palavras": {
    // A loja de QA não tem a Jornada: a rota volta para Resultados. A tela ligada é do painel-jornada-palavras.spec.ts.
    ancora: /Do clique ao cliente/,
    semLista: "Jornada desligada redireciona; com ela ligada, a lista é conferida com rota interceptada no spec próprio.",
  },

  "/painel/resultados/publicos": {
    // A loja de QA não tem a Jornada: a rota volta para Resultados. A tela ligada é do painel-jornada-publicos.spec.ts.
    ancora: /Do clique ao cliente/,
    semLista: "Jornada desligada redireciona; com ela ligada, as listas são conferidas no spec próprio.",
  },

  "/painel/resultados/rastreamento": {
    // A loja de QA não tem a Jornada: a rota volta para Resultados. A tela ligada é do painel-jornada-rastreamento.spec.ts.
    ancora: /Do clique ao cliente/,
    semLista: "Jornada desligada redireciona; com ela ligada, as listas são conferidas com rota interceptada no spec próprio.",
  },

  "/painel/vendas/entregas": {
    ancora: /Pedidos da Yampi dos últimos 30 dias/,
    indisponivel: rastreioIndisponivel,
    lista: {
      api: "/api/rastreio/entregas",
      marca: (j) => primeiroTexto((j as { linhas?: unknown } | null)?.linhas, "numero"),
      vazio: /Nenhum pedido em andamento/i,
    },
  },

  "/painel/vendas": {
    // O <h1> e da pagina, nao do shell; o botao "Registrar venda · R$ ..." fica escondido ate
    // escolher o cliente, entao so o titulo casa visivel.
    ancora: /Registrar venda/,
    lista: {
      // Para o usuario de QA (dono), "Minhas vendas" sao as vendas que ELE registrou: quase
      // sempre nenhuma, e a tela tem que dizer isso em vez de travar no esqueleto.
      api: "/api/vendas",
      marca: (j) => {
        const vendas = (j as { vendas?: Array<{ cliente?: unknown; telefone?: unknown }> } | null)?.vendas;
        if (!Array.isArray(vendas) || vendas.length === 0) return null;
        // Sem nome, a lista mostra o numero formatado (nomeDoCliente).
        return primeiroTexto(vendas, "cliente") ?? formatPhoneBR(String(vendas[0]?.telefone ?? ""));
      },
      vazio: /Nenhuma venda registrada/i,
    },
  },

};

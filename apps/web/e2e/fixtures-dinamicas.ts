import type { APIRequestContext } from "@playwright/test";

/**
 * Fixtures das rotas dinamicas: quem sabe transformar `[id]` num id que EXISTE.
 *
 * Existe desde 21/08/2026. Ate aqui a suite cobria as LISTAS e ignorava os
 * DETALHES — editor de pagina, campanha, cliente no /admin — porque
 * `coletarRotas` pulava `[id]` por precisar de um id real. Sao justamente as
 * telas onde o produto acontece, e tres cards do quadro nao tinham como ser
 * provados por falta disto.
 *
 * O registro e criado pela API do proprio app, com a sessao do usuario de QA:
 * o `tenant_id` sai da sessao, entao nao ha como o fixture nascer no tenant
 * errado — o que uma insercao direta no banco tornaria possivel.
 *
 * A MARCA e o que faz o teste medir alguma coisa. Sem ela, "a rota respondeu
 * 200" convive com a tela em branco, e um id inexistente daria o mesmo verde
 * que um id valido (a armadilha de 17/08: duas causas para a mesma resposta).
 * Cada fixture declara um texto que so aparece se a tela carregou AQUELE
 * registro, e o spec cobra os dois lados: presente com o id do fixture, ausente
 * com o id que nao existe.
 */

/** Onde procurar a marca: texto na pagina ou valor preenchido num campo. */
export type Marca = { tipo: "texto" | "campo"; valor: string };

export type RegistroDeFixture = {
  /** O que entra no lugar do segmento dinamico. */
  valor: string;
  marca: Marca;
  /** Devolve o ambiente ao estado anterior. */
  apagar(): Promise<void>;
};

export type FixtureDinamica = {
  criar(request: APIRequestContext): Promise<RegistroDeFixture>;
  /**
   * O controle. Precisa ser um id bem-formado que nao existe: um id malformado
   * poderia ser recusado antes do lookup, e ai o contraste mediria validacao de
   * formato em vez de "achou o registro".
   */
  inexistente: string;
  /**
   * Opcional: motivo pelo qual a rota nao pode ser exercitada NESTE ambiente
   * (feature atras de liberacao por loja, por exemplo), ou null se pode. O spec
   * pula o teste da rota com esse motivo em vez de falhar; a completude segue
   * exigindo o fixture registrado.
   */
  indisponivel?(request: APIRequestContext): Promise<string | null>;
};

/** UUID fixo, fora de qualquer sequencia real; a rota tem que nao achar nada. */
const UUID_INEXISTENTE = "00000000-0000-4000-8000-0000000e2e00";

async function json<T>(request: APIRequestContext, url: string): Promise<T> {
  const res = await request.get(url);
  if (!res.ok()) throw new Error(`GET ${url} respondeu ${res.status()}`);
  return (await res.json()) as T;
}

// ---------------------------------------------------------------- paginas

/**
 * Headline fixa de proposito: `/api/pages/[id]` nao tem DELETE (excluir pagina
 * nao existe no produto), entao criar uma pagina por execucao encheria o tenant
 * de QA de lixo — uma pagina orfa por run de CI, para sempre. Em vez disso a
 * fixture e reaproveitada: procura a pagina pela marca e so cria se nao achar.
 * O `apagar` fica no-op documentado, nao esquecido.
 */
const MARCA_DA_PAGINA = "Fixture E2E de rota dinamica";

type LandingPageResumo = { id: string; content?: { headline?: unknown } | null };
type TemplateResumo = { id: string; slug: string };

/** No editor a headline vive num campo preenchido, nao em texto solto. */
const MARCA_PAGINA: Marca = { tipo: "campo", valor: MARCA_DA_PAGINA };

const fixturePagina: FixtureDinamica = {
  inexistente: UUID_INEXISTENTE,
  async criar(request) {
    const existentes = await json<LandingPageResumo[]>(request, "/api/pages");
    const jaExiste = Array.isArray(existentes)
      ? existentes.find((p) => p?.content?.headline === MARCA_DA_PAGINA)
      : undefined;

    if (jaExiste) {
      return { valor: jaExiste.id, marca: MARCA_PAGINA, apagar: async () => {} };
    }

    const templates = await json<TemplateResumo[]>(request, "/api/pages/templates");
    // Por slug, nao por posicao: `[0]` e ordem de criacao, e um seed novo
    // trocaria o modelo em silencio (mesmo motivo do editor de pagina nova).
    const template = templates.find((t) => t.slug === "oferta-impacto") ?? templates[0];
    if (!template) {
      throw new Error("Nenhum template de LP no ambiente; fixture de pagina impossivel.");
    }

    const res = await request.post("/api/pages", {
      data: {
        template_id: template.id,
        content: {
          schema_version: 2,
          store_name: "QA E2E",
          headline: MARCA_DA_PAGINA,
          description: "Pagina criada pela suite E2E para cobrir a rota dinamica do editor.",
          cta: "Entrar no grupo",
          brand_color: "#7c3aed",
          hero: { url: "https://example.com/e2e-hero.jpg", alt: "imagem de teste" },
          benefits: [],
          gallery: [
            { url: "https://example.com/e2e-1.jpg", alt: "galeria de teste 1" },
            { url: "https://example.com/e2e-2.jpg", alt: "galeria de teste 2" },
          ],
        },
      },
    });
    if (!res.ok()) {
      throw new Error(`POST /api/pages respondeu ${res.status()}: ${await res.text()}`);
    }

    const criada = (await res.json()) as { id: string };
    return { valor: criada.id, marca: MARCA_PAGINA, apagar: async () => {} };
  },
};

// -------------------------------------------------------------- campanhas

/**
 * Campanha tem DELETE na API, entao aqui o fixture e criado e apagado de
 * verdade. Nome com sufixo unico: uma campanha esquecida por execucao anterior
 * nao se confunde com a desta.
 */
function fixtureCampanha(): FixtureDinamica {
  return {
    inexistente: "campanha-que-nao-existe-e2e",
    async criar(request) {
      const nome = `E2E rota dinamica ${Date.now().toString(36)}`;
      const res = await request.post("/api/campanhas", { data: { name: nome } });
      if (!res.ok()) {
        throw new Error(`POST /api/campanhas respondeu ${res.status()}: ${await res.text()}`);
      }
      const criada = (await res.json()) as { id: string; slug?: string };
      // A tela casa por slug OU id; o slug e o caminho que a lojista usa.
      const valor = criada.slug ?? criada.id;

      return {
        valor,
        marca: { tipo: "texto", valor: nome },
        apagar: async () => {
          await request.delete(`/api/campanhas?id=${encodeURIComponent(criada.id)}`);
        },
      };
    },
  };
}

/**
 * Na tela de EDICAO a marca e o nome PREENCHIDO no campo: prova que o formulario
 * leu AQUELA campanha. Com slug invalido ela mostra "Campanha nao encontrada" e
 * nenhum campo (ate 16/10/2026 abria o formulario vazio), entao a contagem da
 * marca cai a zero do mesmo jeito.
 */
function fixtureCampanhaEdicao(): FixtureDinamica {
  const base = fixtureCampanha();
  return {
    inexistente: base.inexistente,
    async criar(request) {
      const registro = await base.criar(request);
      return { ...registro, marca: { tipo: "campo", valor: registro.marca.valor } };
    },
  };
}

// ---------------------------------------------------------- comunidades

/**
 * Comunidade e a mesma linha de `campaign_groups` que a campanha, entao o
 * `DELETE /api/campanhas?id=` apaga ela tambem — mesmo padrao de
 * `fixtureCampanha`: cria com nome unico e apaga de verdade no fim.
 *
 * Pre-requisito de CI: `/api/comunidades` responde 500 ate a coluna
 * `whatsapp_community_jid` ser migrada no banco do ambiente (migracao
 * 20260915120000_community_jid.sql) — ate la este fixture falha no `criar()`,
 * com a mensagem do proprio 500, nao em silencio.
 */
const fixtureComunidade: FixtureDinamica = {
  inexistente: "comunidade-que-nao-existe-e2e",
  async criar(request) {
    const nome = `E2E comunidade ${Date.now().toString(36)}`;
    const res = await request.post("/api/comunidades", { data: { nome } });
    if (!res.ok()) {
      throw new Error(`POST /api/comunidades respondeu ${res.status()}: ${await res.text()}`);
    }

    const criada = (await res.json()) as { id: string; slug: string };
    return {
      valor: criada.slug,
      marca: { tipo: "texto", valor: nome },
      apagar: async () => {
        await request.delete(`/api/campanhas?id=${encodeURIComponent(criada.id)}`);
      },
    };
  },
};

// ------------------------------------------------------------ relampago

/**
 * Oferta Relampago. Criada e FECHADA de verdade — nao ha DELETE, mas fechar e
 * o que importa: enquanto a oferta esta aberta o indice unico parcial
 * (`flash_offer_groups_um_aberto_uidx`) trava o grupo, e a proxima execucao
 * levaria 409 no lugar de um fixture.
 *
 * Precisa de um grupo com `is_admin` — sem admin a instancia nao enxerga os
 * participantes e a oferta nao teria como resolver telefone nenhum. Quando o
 * ambiente nao tem, o erro diz isso em vez de estourar num 404 generico.
 */
type GrupoResumo = { id: string; name: string; isAdmin?: boolean };

const fixtureRelampago: FixtureDinamica = {
  inexistente: UUID_INEXISTENTE,
  async criar(request) {
    const grupos = await json<GrupoResumo[]>(request, "/api/groups");
    const alvo = Array.isArray(grupos) ? grupos.find((g) => g?.isAdmin) : undefined;
    if (!alvo) {
      throw new Error(
        "Nenhum grupo com is_admin no ambiente de QA; a oferta relampago nao pode ser aberta.",
      );
    }

    const nome = `E2E oferta relampago ${Date.now().toString(36)}`;
    const res = await request.post("/api/relampago/offers", {
      data: {
        name: nome,
        keyword: "eu quero",
        slots: 3,
        timerMinutes: 10,
        groupIds: [alvo.id],
      },
    });
    if (!res.ok()) {
      throw new Error(`POST /api/relampago/offers respondeu ${res.status()}: ${await res.text()}`);
    }

    const criada = (await res.json()) as { offer: { id: string } };

    return {
      valor: criada.offer.id,
      marca: { tipo: "texto", valor: nome },
      apagar: async () => {
        // Fecha a oferta E libera o grupo. Sem isto a proxima execucao bate no
        // indice unico e o fixture passa a falhar sozinho.
        await request.post(`/api/relampago/offers/${criada.offer.id}`);
      },
    };
  },
};

// -------------------------------------------------------------- instagram

/**
 * Fluxo do Instagram. O nome fica num <input> na barra do editor, nao em texto
 * corrido, por isso a marca e do tipo "campo". Apaga o rascunho no fim.
 *
 * Enquanto a loja de QA nao tiver `tenant_settings.instagram_enabled`, o POST
 * devolve 403; `indisponivel` consulta /api/ig/status para o spec pular a rota.
 */
const fixtureFluxoInstagram: FixtureDinamica = {
  inexistente: UUID_INEXISTENTE,
  async indisponivel(request) {
    const res = await request.get("/api/ig/status");
    const liberado = res.ok() && ((await res.json()) as { enabled?: boolean }).enabled === true;
    return liberado ? null : "A loja de QA nao tem instagram_enabled; libere em tenant_settings.";
  },
  async criar(request) {
    const nome = `E2E fluxo instagram ${Date.now().toString(36)}`;
    const res = await request.post("/api/ig/flows", { data: { recipe: "comment_invite", name: nome } });
    if (!res.ok()) throw new Error(`POST /api/ig/flows respondeu ${res.status()}: ${await res.text()}`);
    const criado = (await res.json()) as { flow: { id: string } };
    return {
      valor: criado.flow.id,
      marca: { tipo: "campo", valor: nome },
      apagar: async () => {
        await request.delete(`/api/ig/flows/${criado.flow.id}`);
      },
    };
  },
};

/**
 * Chat do site (PR 7). Cria um rascunho pelo modelo "simples" com um nome único; o nome é o título
 * da casca do editor. Apaga no fim (rascunho nunca publicado pode ser apagado). Sem `chat_enabled`
 * na loja de QA, o POST daria 403: `indisponivel` pergunta antes.
 */
const fixtureChatDoSite: FixtureDinamica = {
  inexistente: UUID_INEXISTENTE,
  async indisponivel(request) {
    const res = await request.get("/api/chat-do-site/status");
    const liberado = res.ok() && ((await res.json()) as { enabled?: boolean }).enabled === true;
    return liberado ? null : "A loja de QA nao tem chat_enabled; libere em Admin > Loja > Chat do site.";
  },
  async criar(request) {
    const nome = `E2E chat do site ${Date.now().toString(36)}`;
    const res = await request.post("/api/chat-do-site", { data: { modelo: "simples", nome } });
    if (!res.ok()) throw new Error(`POST /api/chat-do-site respondeu ${res.status()}: ${await res.text()}`);
    const criado = (await res.json()) as { id: string };
    return {
      valor: criado.id,
      marca: { tipo: "texto", valor: nome },
      apagar: async () => {
        await request.delete(`/api/chat-do-site/${criado.id}`);
      },
    };
  },
};

// ------------------------------------------------------------------- mapa

/**
 * Padrao de rota -> fixture. A chave e o padrao que `coletarRotasDinamicas`
 * devolve, e o spec cobra que TODO padrao varrido esteja aqui: rota dinamica
 * nova sem fixture quebra a suite em vez de nascer sem cobertura, que foi
 * exatamente como este buraco surgiu.
 */
export const FIXTURES_DINAMICAS: Record<string, FixtureDinamica> = {
  "/painel/pages/[id]": fixturePagina,
  "/painel/campanhas/[slug]": fixtureCampanha(),
  "/painel/campanhas/[slug]/editar": fixtureCampanhaEdicao(),
  // Campanha recém-criada não tem grupos: a tela mostra o nome no caminho
  // ("<campanha> / Grupos") e "ainda não tem grupos"; slug inexistente mostra só
  // "Campanha não encontrada." — é essa diferença que o contraste mede.
  "/painel/campanhas/[slug]/padronizar": fixtureCampanha(),
  "/painel/relampago/[id]": fixtureRelampago,
  "/painel/comunidades/[slug]": fixtureComunidade,
  "/painel/instagram/[id]": fixtureFluxoInstagram,
  "/painel/chat-do-site/[id]": fixtureChatDoSite,
};

/** Troca o segmento dinamico do padrao pelo valor real. */
export function montarUrl(padrao: string, valor: string): string {
  return padrao.replace(/\[[^\]]+\]/, encodeURIComponent(valor));
}

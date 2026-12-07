import { LIMITES, bytesDoRoteiro } from "./schema";
import type { ChatFlow, ChatNode, Pendencia } from "./tipos";

/**
 * O que falta para publicar um roteiro. Recebe um `ChatFlow` que já passou no `roteiroSchema`
 * (forma) e confere o grafo e os `LIMITES`. Nível `erro` barra o "Publicar"; `aviso` não.
 *
 * Servidor e painel (importa `schema.ts`, que tem zod): não entra no pacote do navegador.
 *
 * Custo: cada análise é uma busca no grafo (largura ou profundidade), linear em nós e
 * arestas. Nenhuma enumera caminhos, que num roteiro com desvios cresceriam em potência. A
 * única que repete a busca é a do `se`, uma vez por pergunta que alguma regra testa.
 */

/** Saídas de um nó: mensagem e campo → `next`; pergunta → o id de cada opção; se → `sim` e `nao`; fim → nenhuma. */
function saidasDe(no: ChatNode): string[] {
  if (no.type === "pergunta") return no.options.map((o) => o.id);
  if (no.type === "se") return ["sim", "nao"];
  if (no.type === "fim") return [];
  return ["next"];
}

// Id não tem espaço, então o espaço separa sem colisão.
const chave = (de: string, saida: string): string => `${de} ${saida}`;

const ehCampoDoWhatsapp = (no: ChatNode): boolean => no.type === "campo" && no.field === "whatsapp";

/** Os nós que dá para alcançar a partir de `inicio` sem entrar em nó barrado. Busca em largura. */
function alcancar(
  inicio: readonly string[],
  vizinhos: Map<string, string[]>,
  nos: Map<string, ChatNode>,
  barrado?: (no: ChatNode) => boolean,
): Set<string> {
  const vistos = new Set<string>();
  const fila: string[] = [];
  const entrar = (id: string) => {
    const no = nos.get(id);
    if (!no || vistos.has(id) || (barrado && barrado(no))) return;
    vistos.add(id);
    fila.push(id);
  };
  inicio.forEach(entrar);
  for (let i = 0; i < fila.length; i++) (vizinhos.get(fila[i]) ?? []).forEach(entrar);
  return vistos;
}

/**
 * Arestas que fecham um ciclo: busca em profundidade sem recursão, com o nó "aberto"
 * enquanto os filhos dele estão sendo visitados. Aresta para um nó aberto é uma volta.
 */
function voltas(ordem: readonly string[], filhos: Map<string, string[]>): string[] {
  const ABERTO = 1;
  const FECHADO = 2;
  const estado = new Map<string, number>();
  const deOndeVolta: string[] = [];
  for (const raiz of ordem) {
    if (estado.has(raiz)) continue;
    estado.set(raiz, ABERTO);
    const pilha: { id: string; proximo: number }[] = [{ id: raiz, proximo: 0 }];
    while (pilha.length > 0) {
      const topo = pilha[pilha.length - 1];
      const lista = filhos.get(topo.id) ?? [];
      if (topo.proximo >= lista.length) {
        estado.set(topo.id, FECHADO);
        pilha.pop();
        continue;
      }
      const filho = lista[topo.proximo++];
      const visto = estado.get(filho);
      if (visto === ABERTO) deOndeVolta.push(topo.id);
      else if (visto === undefined) {
        estado.set(filho, ABERTO);
        pilha.push({ id: filho, proximo: 0 });
      }
    }
  }
  return deOndeVolta;
}

export function pendenciasDoRoteiro(flow: ChatFlow): Pendencia[] {
  const achadas: Pendencia[] = [];
  const jaDitas = new Set<string>();
  const anotar = (nivel: Pendencia["nivel"], codigo: string, no: string | null, texto: string) => {
    const dita = `${codigo} ${no ?? ""} ${texto}`;
    if (jaDitas.has(dita)) return;
    jaDitas.add(dita);
    achadas.push({ nivel, codigo, no, texto });
  };

  const nos = new Map<string, ChatNode>();
  for (const no of flow.nodes) if (!nos.has(no.id)) nos.set(no.id, no);

  const temInicio = nos.has(flow.start);
  if (!temInicio) anotar("erro", "inicio", null, "O roteiro está sem o primeiro bloco.");

  // Arestas: as boas viram o grafo (`filhos` e `pais`); as outras viram pendência.
  const filhos = new Map<string, string[]>();
  const pais = new Map<string, string[]>();
  const ligadas = new Set<string>();
  const ligar = (mapa: Map<string, string[]>, de: string, para: string) => {
    const lista = mapa.get(de);
    if (lista) lista.push(para);
    else mapa.set(de, [para]);
  };
  for (const a of flow.edges) {
    const de = nos.get(a.from);
    if (!de) {
      anotar("erro", "aresta", null, "Uma ligação sai de um bloco que não existe mais.");
      continue;
    }
    if (saidasDe(de).indexOf(a.out) < 0) {
      anotar("erro", "aresta", de.id, "Uma ligação sai de uma opção que este bloco não tem mais.");
      continue;
    }
    if (ligadas.has(chave(de.id, a.out))) {
      anotar("erro", "aresta", de.id, "Uma saída deste bloco está ligada a dois lugares.");
      continue;
    }
    ligadas.add(chave(de.id, a.out));
    if (!nos.has(a.to)) {
      anotar("erro", "aresta", de.id, "Uma saída deste bloco aponta para um bloco que não existe mais.");
      continue;
    }
    ligar(filhos, de.id, a.to);
    ligar(pais, a.to, de.id);
  }

  // Tamanho do roteiro inteiro.
  if (flow.nodes.length > LIMITES.nos) {
    anotar("erro", "limite", null, `O roteiro tem ${flow.nodes.length} blocos. O limite é ${LIMITES.nos}.`);
  }
  const fins = flow.nodes.filter((n) => n.type === "fim").length;
  if (fins > LIMITES.fins) anotar("erro", "limite", null, `O roteiro tem ${fins} finais. O limite é ${LIMITES.fins}.`);
  if (bytesDoRoteiro(flow) > LIMITES.bytesDoRoteiro) {
    anotar("erro", "limite", null, "O roteiro ficou grande demais. Encurte os textos ou tire blocos.");
  }

  // Bloco a bloco: saída solta, texto vazio e tamanho.
  for (const no of flow.nodes) {
    for (const saida of saidasDe(no)) {
      if (ligadas.has(chave(no.id, saida))) continue;
      if (no.type === "pergunta") {
        const opcao = no.options.find((o) => o.id === saida);
        const nome = opcao && opcao.text.trim() ? `A opção "${opcao.text.trim()}"` : "Uma opção sem texto";
        anotar("erro", "saida-solta", no.id, `${nome} não leva a lugar nenhum.`);
      } else if (no.type === "se") {
        anotar("erro", "saida-solta", no.id, `A regra não diz para onde ir quando a resposta é "${saida === "sim" ? "sim" : "não"}".`);
      } else {
        anotar("erro", "saida-solta", no.id, "Depois deste bloco a conversa não leva a lugar nenhum.");
      }
    }

    if (no.type === "se") continue;
    if (!no.text.trim()) anotar("erro", "texto-vazio", no.id, "Este bloco está sem texto.");
    if (no.text.length > LIMITES.textoDoNo) {
      anotar("erro", "limite", no.id, `O texto deste bloco passa de ${LIMITES.textoDoNo} caracteres.`);
    }
    if ((no.type === "pergunta" || no.type === "campo") && no.label.length > LIMITES.label) {
      anotar("erro", "limite", no.id, `O nome no resumo passa de ${LIMITES.label} caracteres.`);
    }
    if (no.type === "pergunta") {
      if (no.options.length < 2) anotar("erro", "texto-vazio", no.id, "A pergunta precisa de pelo menos 2 opções.");
      if (no.options.some((o) => !o.text.trim())) anotar("erro", "texto-vazio", no.id, "Uma opção desta pergunta está sem texto.");
      if (no.options.length > LIMITES.opcoes) {
        anotar("erro", "limite", no.id, `A pergunta tem ${no.options.length} opções. O limite é ${LIMITES.opcoes}.`);
      }
      if (no.options.some((o) => o.text.length > LIMITES.textoDaOpcao)) {
        anotar("erro", "limite", no.id, `Uma opção desta pergunta passa de ${LIMITES.textoDaOpcao} caracteres.`);
      }
    }
    if (no.type === "fim") {
      if (!no.name.trim()) anotar("erro", "texto-vazio", no.id, "Este final está sem nome.");
      if (no.name.length > LIMITES.name) anotar("erro", "limite", no.id, `O nome deste final passa de ${LIMITES.name} caracteres.`);
      if ((no.tag ?? "").length > LIMITES.tag) anotar("erro", "limite", no.id, `A etiqueta deste final passa de ${LIMITES.tag} caracteres.`);
      if ((no.code ?? "").length > LIMITES.code) anotar("erro", "limite", no.id, `O código deste final passa de ${LIMITES.code} caracteres.`);
      if (no.exit) {
        if (!no.exit.label.trim() || !no.exit.url.trim()) {
          anotar("erro", "texto-vazio", no.id, "O botão deste final está sem texto ou sem endereço.");
        }
        if (no.exit.label.length > LIMITES.rotuloDaSaida) {
          anotar("erro", "limite", no.id, `O texto do botão deste final passa de ${LIMITES.rotuloDaSaida} caracteres.`);
        }
        if (no.exit.url.length > LIMITES.url) {
          anotar("erro", "limite", no.id, `O endereço do botão deste final passa de ${LIMITES.url} caracteres.`);
        }
      }
    }
  }

  // Ciclo: no grafo inteiro, alcançável ou não.
  for (const id of voltas(flow.nodes.map((n) => n.id), filhos)) {
    anotar("erro", "ciclo", id, "Este bloco leva de volta a um bloco anterior. A conversa ficaria dando voltas.");
  }

  // Regras do `se` que não dependem de caminho: a pergunta e as opções existem?
  for (const no of flow.nodes) {
    if (no.type !== "se") continue;
    for (const grupo of no.when.all) {
      for (const t of grupo.any) {
        const pergunta = nos.get(t.node);
        if (!pergunta || pergunta.type !== "pergunta") {
          anotar("erro", "se-orfao", no.id, "A regra olha a resposta de uma pergunta que não existe mais.");
        } else if (t.in.some((opcao) => !pergunta.options.some((o) => o.id === opcao))) {
          anotar("erro", "se-orfao", no.id, "A regra olha uma opção que a pergunta não tem mais.");
        }
      }
    }
  }

  // Daqui para baixo tudo depende de onde a conversa começa.
  if (temInicio) {
    const alcancaveis = alcancar([flow.start], filhos, nos);

    for (const no of flow.nodes) {
      if (!alcancaveis.has(no.id)) anotar("aviso", "inalcancavel", no.id, "Nenhum caminho chega neste bloco.");
    }

    const qualificados = flow.nodes.filter((n) => n.type === "fim" && n.result === "qualificado" && alcancaveis.has(n.id));
    if (qualificados.length === 0) {
      anotar("erro", "sem-qualificado", null, "Nenhum caminho termina num final qualificado.");
    }

    // Tirando os campos de WhatsApp do grafo, nenhum final qualificado pode continuar alcançável.
    const semWhatsapp = alcancar([flow.start], filhos, nos, ehCampoDoWhatsapp);
    for (const fim of qualificados) {
      if (semWhatsapp.has(fim.id)) {
        anotar("erro", "sem-whatsapp", fim.id, "Dá para chegar neste final qualificado sem passar pelo campo do WhatsApp.");
      }
    }

    // A pergunta vem antes do `se` em todo caminho quando, sem ela no grafo, o `se` fica inalcançável.
    const semAPergunta = new Map<string, Set<string>>();
    for (const no of flow.nodes) {
      if (no.type !== "se" || !alcancaveis.has(no.id)) continue;
      for (const grupo of no.when.all) {
        for (const t of grupo.any) {
          const pergunta = nos.get(t.node);
          if (!pergunta || pergunta.type !== "pergunta") continue;
          let sem = semAPergunta.get(pergunta.id);
          if (!sem) {
            sem = alcancar([flow.start], filhos, nos, (n) => n.id === pergunta.id);
            semAPergunta.set(pergunta.id, sem);
          }
          if (sem.has(no.id)) {
            anotar("erro", "se-orfao", no.id, "A regra olha a resposta de uma pergunta que nem todo caminho faz antes dela.");
          }
        }
      }
    }

    // Quem ainda pode parar: tudo que alcança um final desqualificado (busca de trás para a frente).
    const desqualificados = flow.nodes.filter((n) => n.type === "fim" && n.result === "desqualificado").map((n) => n.id);
    const podeParar = alcancar(desqualificados, pais, nos);
    for (const no of flow.nodes) {
      if (no.type !== "campo" || (no.field !== "whatsapp" && no.field !== "email")) continue;
      if (alcancaveis.has(no.id) && podeParar.has(no.id)) {
        anotar("aviso", "contato-antes-de-parar", no.id, "O chat pede o contato antes de uma resposta que ainda pode encerrar a conversa.");
      }
    }
  }

  // Erro primeiro, aviso depois; dentro de cada nível, a ordem em que apareceram.
  return [...achadas.filter((p) => p.nivel === "erro"), ...achadas.filter((p) => p.nivel === "aviso")];
}

export function podePublicar(p: Pendencia[]): boolean {
  return !p.some((x) => x.nivel === "erro");
}

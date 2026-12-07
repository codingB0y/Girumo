import type { Andamento, ChatFlow, ChatNode, Condicao, Respostas } from "./tipos";

/**
 * O motor do chat: anda no roteiro com as respostas que existem e diz onde a conversa está.
 *
 * PURO e sem dependência: roda igual no navegador (`/chat/c.js`, para não esperar rede a cada
 * toque) e no servidor, que refaz o caminho com as respostas recebidas e decide o resultado.
 * O motor não valida o valor de um campo: quem valida é `validarCampo` (`campos.ts`).
 * Campo pulado (`""` em campo `opcional`) segue sem valor e não passa por `validarCampo`.
 */

// Id não tem espaço (`^[a-z0-9_]{1,24}$`), então o espaço separa sem colisão.
function chave(de: string, saida: string): string {
  return `${de} ${saida}`;
}

/** E de OUs. Só vale resposta de pergunta que este caminho já respondeu: o que sobrou de outro caminho não conta. */
function vale(quando: Condicao, escolhas: Record<string, string>, respondidas: Set<string>): boolean {
  return quando.all.every((grupo) =>
    grupo.any.some((t) => respondidas.has(t.node) && t.in.indexOf(escolhas[t.node]) >= 0),
  );
}

export function andar(flow: ChatFlow, r: Respostas): Andamento {
  const nos = new Map<string, ChatNode>();
  for (const no of flow.nodes) if (!nos.has(no.id)) nos.set(no.id, no);
  const destinos = new Map<string, string>();
  for (const a of flow.edges) if (!destinos.has(chave(a.from, a.out))) destinos.set(chave(a.from, a.out), a.to);

  const trilha: string[] = [];
  const respondidas = new Set<string>();
  // Sem ciclo, um caminho visita cada nó no máximo uma vez. Passou do teto: o roteiro dá voltas.
  const teto = flow.nodes.length + 1;
  let atual = flow.start;

  for (let passos = 0; passos < teto; passos++) {
    const no = nos.get(atual);
    if (!no) return { tipo: "quebrado", em: atual, trilha };
    trilha.push(no.id);

    let saida: string;
    if (no.type === "fim") return { tipo: "fim", no, trilha };
    if (no.type === "mensagem") {
      saida = "next";
    } else if (no.type === "pergunta") {
      // `typeof` e não só "existe": `escolhas.constructor` existe em todo objeto.
      const escolha = r.escolhas[no.id];
      if (typeof escolha !== "string" || !no.options.some((o) => o.id === escolha)) {
        return { tipo: "aguardando", no, trilha };
      }
      respondidas.add(no.id);
      saida = escolha;
    } else if (no.type === "campo") {
      const valor = r.campos[no.id];
      const preenchido = valor === true || (typeof valor === "string" && valor !== "");
      // `""` é "pulou": só passa em campo que dá para pular. Em campo obrigatório é sem valor.
      const pulou = valor === "" && no.opcional === true;
      if (!preenchido && !pulou) return { tipo: "aguardando", no, trilha };
      saida = "next";
    } else {
      saida = vale(no.when, r.escolhas, respondidas) ? "sim" : "nao";
    }

    const proximo = destinos.get(chave(no.id, saida));
    if (proximo === undefined) return { tipo: "quebrado", em: no.id, trilha };
    atual = proximo;
  }
  return { tipo: "quebrado", em: atual, trilha };
}

/** A primeira palavra do nome, com a inicial maiúscula ("marina souza" → "Marina"). */
export function primeiroNome(nome: string): string {
  const primeira = nome.trim().split(/\s+/)[0] ?? "";
  return primeira.charAt(0).toUpperCase() + primeira.slice(1);
}

/**
 * Troca `{nome}` pelo primeiro nome. Sem nome, a marca some junto com a vírgula que a
 * acompanha: "Pronto, {nome}! Tudo certo." → "Pronto! Tudo certo.".
 */
export function comNome(texto: string, nome: string | null): string {
  const primeiro = nome ? primeiroNome(nome) : "";
  if (primeiro) return texto.split("{nome}").join(primeiro);
  let limpo = texto.replace(/^\s*\{nome\}\s*[,!:]?\s*/, "");
  if (limpo !== texto) limpo = limpo.charAt(0).toUpperCase() + limpo.slice(1);
  return limpo
    .replace(/,?\s*\{nome\}/g, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

/**
 * A tabela de indicação: cada resposta soma ponto em um ou mais produtos; no empate vale a ordem dos produtos no
 * modelo. É JavaScript em texto porque quem decide é o navegador, e o teste roda este mesmo texto.
 *
 * `linhas`: os pontos de cada resposta dada, "3,0,1" (uma posição por produto). `indices`: as posições dos produtos que
 * existem hoje. Devolve essas posições da mais indicada para a menos, com a soma de cada uma.
 */
export const ORDENAR = `function ordenar(linhas, indices) {
  var soma = {};
  linhas.forEach(function (l) {
    String(l || "").split(",").forEach(function (v, i) { soma[i] = (soma[i] || 0) + (Number(v) || 0); });
  });
  return indices.slice().sort(function (a, b) { return (soma[b] || 0) - (soma[a] || 0) || a - b; })
    .map(function (i) { return { i: i, pontos: soma[i] || 0 }; });
}`;

/**
 * A faixa de orçamento, quando alguma resposta dada a declara. `teto`: quantas posições de produto cabem. `topo`: em
 * centavos, até quanto ainda se sugere "chegar"; null quando o preço do produto do "até" não se sabe.
 *
 * `faixa`: o menor teto e o menor "até" das respostas dadas; só o "até" também limita a posição. `precos`: o total de
 * cada posição, com ou sem estoque.
 *
 * `recomenda`: o de mais pontos dentro do teto; no empate, o da posição da resposta da 1ª pergunta e, sem ele, o de
 * menor posição. Nada dentro do teto (o que cabia saiu do catálogo), vale o de menor posição.
 *
 * `sugestao`: o outro produto oferecido no resultado. `escada` = os que existem, na ordem das posições, com o total.
 */
export const ORCAMENTO = `function faixa(respostas, precos) {
  var teto = Infinity, ate = Infinity;
  respostas.forEach(function (r) {
    teto = Math.min(teto, r.teto || r.ate || Infinity);
    ate = Math.min(ate, r.ate || Infinity);
  });
  var preco = ate === Infinity ? 0 : precos[ate - 1];
  var topo = ate === Infinity ? Infinity : preco ? Math.ceil(preco / 10000) * 10000 : null;
  return { limitado: teto !== Infinity, teto: teto, topo: topo };
}
function recomenda(ordenados, teto, perfil) {
  var dentro = ordenados.filter(function (o) { return o.i < teto; });
  if (!dentro.length) return ordenados.slice().sort(function (a, b) { return a.i - b.i; });
  return dentro.sort(function (a, b) {
    return b.pontos - a.pontos || (b.i === perfil) - (a.i === perfil) || a.i - b.i;
  });
}
function sugestao(escada, x, indicado, teto, topo) {
  if (x !== indicado) return { tipo: "vendo", i: indicado };
  // O indicado já passa do teto: não há o que sugerir acima, e abaixo não existe nada.
  if (indicado >= teto) return null;
  var t = escada.map(function (p) { return p.i; }).indexOf(x), acima = escada[t + 1], abaixo = escada[t - 1];
  // A ordem é a das posições, e há produtos de outra faixa depois: só é de cima quem custa mais, de baixo quem custa menos.
  if (acima && !(acima.total > escada[t].total)) acima = null;
  if (acima && acima.i < teto && (topo === null || acima.total <= topo)) return { tipo: "cabe", i: acima.i };
  if (acima && topo !== null && acima.total <= topo) return { tipo: "chegar", i: acima.i };
  return abaixo && abaixo.total < escada[t].total ? { tipo: "menor", i: abaixo.i } : null;
}`;

/**
 * O que muda com as respostas além dos pontos. `porPosicao`: um cartão por posição — o produto que entra no lugar
 * (`troca`) com a resposta dele dada (`vale`), o primeiro se forem dois; senão o normal. `vale`: se o motivo escrito
 * para uma situação aparece no produto `x`, sendo `base` o da 1ª posição e `minimo` as peças que a pessoa vende.
 * `noTeto`: o orçamento marcado não deixa subir de `x` (sem orçamento marcado, nunca é o caso).
 */
export const REGRAS = `function porPosicao(cartoes) {
  var por = [];
  cartoes.forEach(function (x) {
    if (x.troca && !x.vale) return;
    if (!por[x.i] || (x.troca && !por[x.i].troca)) por[x.i] = x;
  });
  return por.filter(Boolean);
}
function maiorMinimo(lidos) {
  var maior = null;
  lidos.forEach(function (v) { if (v) maior = Math.max(maior || 0, Number(v)); });
  return maior;
}
function vale(quando, x, base, minimo, noTeto) {
  if (quando === "nao_da_teto") return Boolean(noTeto) && vale("nao_da", x, base, minimo);
  if (quando === "da_conta" || quando === "nao_da") return x.pecas > 0 && minimo !== null && (x.pecas >= minimo) === (quando === "da_conta");
  if (quando === "economiza" || quando === "nao_economiza") return x.pecas > 0 && base.pecas > 0 && (x.cada < base.cada) === (quando === "economiza");
  return true;
}`;

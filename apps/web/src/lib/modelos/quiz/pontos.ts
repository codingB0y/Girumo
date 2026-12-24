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
 * A faixa de orçamento, quando alguma resposta a declara. `teto`: até que posição de produto dá para indicar. `topo`: em
 * centavos, até quanto ainda se sugere "chegar". Posições a partir de zero; `teto` é a quantidade de posições que cabem.
 *
 * `recomenda`: o de mais pontos dentro do teto; no empate, o da posição da resposta da 1ª pergunta e, sem ele, o de
 * menor posição. Nada dentro do teto (o que cabia saiu do catálogo), vale a lista toda.
 *
 * `sugestao`: o outro produto oferecido no resultado. `escada` = os que existem, na ordem das posições, com o total.
 */
export const ORCAMENTO = `function recomenda(ordenados, teto, perfil) {
  var dentro = ordenados.filter(function (o) { return o.i < teto; });
  return (dentro.length ? dentro : ordenados.slice()).sort(function (a, b) {
    return b.pontos - a.pontos || (b.i === perfil) - (a.i === perfil) || a.i - b.i;
  });
}
function sugestao(escada, x, indicado, teto, topo) {
  if (x !== indicado) return { tipo: "vendo", i: indicado };
  var t = escada.map(function (p) { return p.i; }).indexOf(x), acima = escada[t + 1];
  if (acima && acima.i < teto) return { tipo: "cabe", i: acima.i };
  if (acima && acima.total <= topo) return { tipo: "chegar", i: acima.i };
  return t > 0 ? { tipo: "menor", i: escada[t - 1].i } : null;
}`;

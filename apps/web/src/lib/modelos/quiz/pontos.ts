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

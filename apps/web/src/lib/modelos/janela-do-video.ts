/**
 * As janelas de vídeo (`.player`) da Loja, do Produto e da Oferta: o vídeo toca quando a janela abre e para quando ela
 * fecha. A capa que a pessoa tocou fica no lugar do quadro preto até o arquivo chegar; escrita no HTML (`poster`), o
 * navegador baixaria a de todas as janelas fechadas. Um trecho do script da página, estático e sem dado de loja.
 */
export const SCRIPT_DA_JANELA = `  document.addEventListener("toggle", function (e) {
    var j = e.target;
    if (!j.matches || !j.matches(".player")) return;
    var v = j.querySelector("video"), q = j.querySelector("iframe");
    if (e.newState !== "open") {
      // Escondido, o vídeo continuaria tocando.
      if (v) v.pause();
      if (q) q.src = q.src;
      return;
    }
    if (!v) return;
    var capa = document.querySelector('[popovertarget="' + j.id + '"] img');
    if (capa && !v.poster) v.poster = capa.currentSrc || capa.src;
    v.play().catch(function () {});
  }, true);`;

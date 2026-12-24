/**
 * Os dois pedaços de script que toda página com o chat encaixado usa: o chat no bloco `.at-atende` e a barra do celular.
 * Entram num `<script>` de modelo (atendimento, início), dentro da função dele.
 */
export const SCRIPT_DO_CHAT = `  // O chat: o carregador da Girumo põe o iframe no bloco e é quem abre no toque dos botões.
  var caixa = document.querySelector("[data-girumo-chat-inline]");
  function chatNoAr() {
    var q = caixa && caixa.querySelector("iframe");
    return !!q && q.style.visibility === "visible";
  }
  if (caixa) {
    var reserva = document.querySelector(".at-atende .reserva");
    new MutationObserver(function () {
      if (reserva) reserva.hidden = chatNoAr();
    }).observe(caixa, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    var s = document.createElement("script");
    s.async = true;
    s.src = caixa.getAttribute("data-src");
    s.setAttribute("data-girumo-chat", caixa.getAttribute("data-chat"));
    s.setAttribute("data-girumo-chat-balao", "nao");
    document.body.appendChild(s);
    // Na janela, depois do carregador: ele já disse se segurou o clique.
    window.addEventListener("click", function (ev) {
      var botao = ev.target.closest && ev.target.closest("[data-girumo-chat-abrir]");
      if (!botao || !ev.defaultPrevented) return;
      caixa.closest("section").scrollIntoView({ block: "start" });
      // O botão nunca termina em nada: sem o chat em 4 s, abre o WhatsApp.
      setTimeout(function () {
        var destino = botao.getAttribute("href") || "";
        if (chatNoAr() || destino.charAt(0) === "#") return;
        // Saída sem toque em link: a etiqueta não a veria.
        if (window.Girumo && window.Girumo.evento) window.Girumo.evento("whatsapp", { rotulo: "Chat não abriu" });
        location.href = destino;
      }, 4000);
    });
  }`;

/** A barra aparece quando o elemento `topo` sai por cima da tela. `reserva`: o que vale se a página não tiver `topo`. */
export const scriptDaBarra = (topo: string, reserva = ""): string => `  // A barra do celular aparece quando o botão do topo sai por cima da tela.
  var barra = document.querySelector(".barra"), topo = document.querySelector("${topo}")${reserva && ` || document.querySelector("${reserva}")`};
  if (barra && topo && "IntersectionObserver" in window) {
    new IntersectionObserver(function (es) {
      var fora = es[0].isIntersecting || es[0].boundingClientRect.top >= 0;
      barra.classList.toggle("off", fora);
      barra.toggleAttribute("inert", fora);
    }).observe(topo);
  }`;

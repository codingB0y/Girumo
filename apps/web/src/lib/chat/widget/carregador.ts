/**
 * Carregador (`/chat/w.js`): ESQUELETO do PR 4. O PR 6 troca este arquivo inteiro.
 *
 * Roda na página do cliente, pela linha `<script async src=".../chat/w.js" data-girumo-chat="gw_…">`.
 * O que este esqueleto já prova de ponta a ponta: cria o iframe do documento na origem do próprio
 * script, só mostra depois do `pronto` e só obedece mensagem que vem daquele iframe e daquela origem.
 * Origem do anúncio, balão, encaixado, botões, pixel e WhatsApp são do PR 6.
 */
import { ID_DO_CHAT_RE, lerDaConversa, origemLimpa, type DoCarregador } from "./mensagens";

function iniciar(): void {
  const script = document.currentScript as HTMLScriptElement | null;
  const id = (script && script.getAttribute("data-girumo-chat")) || "";
  if (!script || !ID_DO_CHAT_RE.test(id)) return;

  let origem: string;
  try {
    origem = new URL(script.src).origin;
  } catch {
    return;
  }

  const quadro = document.createElement("iframe");
  quadro.src = `${origem}/chat/${id}`;
  quadro.title = "Chat";
  // Escondido até o `pronto`: site fora da lista do chat nunca vê nada (o navegador barra o documento).
  quadro.style.cssText = "position:fixed;right:16px;bottom:16px;width:0;height:0;border:0;display:none;z-index:2147483000";

  window.addEventListener("message", (e: MessageEvent) => {
    const janela = quadro.contentWindow;
    if (!janela || e.source !== janela || e.origin !== origem) return;
    const m = lerDaConversa(e.data);
    if (!m) return;
    if (m.tipo === "pronto") {
      const ola: DoCarregador = {
        girumoChat: 1,
        tipo: "ola",
        origem: origemLimpa({ pagina: location.href, entrada: location.href, referrer: document.referrer }),
        celular: /Android|iPhone|iPad|iPod/i.test(navigator.userAgent),
        inline: false,
        largura: window.innerWidth,
      };
      janela.postMessage(ola, origem);
    } else if (m.tipo === "tamanho") {
      quadro.style.width = `${m.largura}px`;
      quadro.style.height = `${m.altura}px`;
      quadro.style.left = m.lado === "esquerda" ? "16px" : "auto";
      quadro.style.right = m.lado === "esquerda" ? "auto" : "16px";
      quadro.style.display = m.modo === "oculto" ? "none" : "block";
    }
  });

  const colocar = (): void => void document.body.appendChild(quadro);
  if (document.body) colocar();
  else document.addEventListener("DOMContentLoaded", colocar);
}

iniciar();

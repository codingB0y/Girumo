/**
 * Conversa (`/chat/c.js`): ESQUELETO do PR 4. O PR 5 troca este arquivo inteiro.
 *
 * Roda dentro do documento `/chat/<id>`, carregada com `defer`. O que este esqueleto já prova de ponta
 * a ponta: lê o bloco `gw-dados`, desenha em `gw-raiz` sem tocar em `innerHTML`, avisa `pronto` à
 * página de cima e, depois do `ola`, pede um `tamanho` só para a origem que embutiu.
 */
import type { DadosDoChat } from "../tipos";
import { lerDoCarregador, type DaConversa } from "./mensagens";

function lerDados(): DadosDoChat | null {
  const bloco = document.getElementById("gw-dados");
  if (!bloco) return null;
  try {
    return JSON.parse(bloco.textContent || "") as DadosDoChat;
  } catch {
    return null;
  }
}

function linha(tag: string, classe: string, texto: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = classe;
  el.textContent = texto;
  return el;
}

function iniciar(): void {
  const dados = lerDados();
  const raiz = document.getElementById("gw-raiz");
  if (!dados || !raiz) return;

  raiz.appendChild(linha("h1", "gw-topo", dados.aparencia.nome || dados.loja));
  if (dados.teste) raiz.appendChild(linha("p", "gw-teste", "Conversa de teste: nada é gravado."));

  // Aberto direto (sem iframe): página inteira, sem ninguém para avisar.
  const cima = window.parent;
  if (cima === window) return;

  /** A origem de quem embutiu. Só existe depois do `ola`. */
  let site: string | null = null;
  const enviar = (m: DaConversa, destino: string): void => cima.postMessage(m, destino);

  window.addEventListener("message", (e: MessageEvent) => {
    if (e.source !== cima) return;
    const m = lerDoCarregador(e.data);
    if (!m || m.tipo !== "ola" || site !== null) return;
    // Página de cima sem origem (sandbox, `data:`): não há para onde responder com endereço certo.
    if (e.origin === "null") return;
    site = e.origin;
    enviar(
      { girumoChat: 1, tipo: "tamanho", modo: m.inline ? "inline" : "painel", largura: 380, altura: 560, lado: dados.aparencia.balao.lado },
      site,
    );
  });

  // Antes do `ola` a conversa não sabe quem embutiu. `pronto` não leva dado nenhum e é a única
  // mensagem com "*": site fora da lista nem chega aqui, o `frame-ancestors` barra o documento.
  enviar({ girumoChat: 1, tipo: "pronto" }, "*");
}

iniciar();

/**
 * O número no atalho do carrinho de uma página sem gaveta (o Catálogo): quantas peças há na sacola guardada. A mesma
 * chave e o mesmo leitor da sacola. Vai pequeno na página, gerado em `contador.gerado.ts`.
 */
import { lerSacola, quantos } from "./guardada";

function contar(): void {
  document.querySelectorAll<HTMLElement>("[data-sacola-contador]").forEach((atalho) => {
    let n = 0;
    try {
      n = quantos(lerSacola(localStorage.getItem(atalho.getAttribute("data-sacola-contador") || "")));
    } catch {
      // Sem `localStorage` não há sacola guardada.
    }
    const conta = atalho.querySelector<HTMLElement>(".gs-conta");
    if (!conta) return;
    conta.textContent = n ? String(n) : "";
    conta.hidden = !n;
  });
}

contar();
window.addEventListener("pageshow", contar);
window.addEventListener("storage", contar);

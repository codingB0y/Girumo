/**
 * A gaveta da sacola. Tudo sai das cores da marca; o modelo muda o jeito dela pelas variáveis `--gs-*`, no `:root` dele.
 * Texto só nos pares que o motor garante em 4,5:1 (texto no fundo, sobre-principal na principal).
 */
export const CSS_DA_SACOLA =
  ".gs{--gs-l:var(--gs-linha,rgb(128 128 128/.4));position:fixed;z-index:2147483000;inset:0 0 0 auto;box-sizing:border-box;width:min(100%,var(--gs-largura,420px));max-width:none;height:100%;height:100dvh;max-height:none;margin:0;padding:0 env(safe-area-inset-right,0px) 0 0;border:0;" +
  "background:var(--gs-fundo,var(--marca-fundo));color:var(--gs-texto,var(--marca-texto));font:inherit;font-size:16px;line-height:1.4;text-align:left;overflow-wrap:anywhere}" +
  // Navegador sem `<dialog>` não esconde a gaveta fechada.
  ".gs:not([open]){display:none}.gs[open]{display:flex;flex-direction:column}.gs::backdrop{background:rgb(0 0 0/.55)}html:has(.gs[open]){overflow:hidden}" +
  ".gs [hidden],[data-sacola-abrir][hidden],.gs-conta[hidden]{display:none!important}" +
  ".gs *{box-sizing:border-box}.gs p,.gs h2,.gs ul{margin:0;padding:0}.gs h2:focus{outline:none}" +
  ".gs-topo{display:flex;align-items:center;justify-content:space-between;padding:8px 8px 8px 20px;border-bottom:1px solid var(--gs-l)}.gs-topo h2{font-size:20px;line-height:1.2}" +
  ".gs button{min-width:44px;min-height:44px;border:1px solid var(--gs-l);border-radius:var(--gs-raio,10px);background:none;color:inherit;font:inherit;cursor:pointer}.gs button[aria-disabled=true]{opacity:.45;cursor:default}" +
  ".gs .gs-fechar{border:0;font-size:28px;line-height:1}" +
  ".gs :focus-visible{outline:3px solid;outline-offset:2px}" +
  ".gs-aviso:not(:empty){margin:12px 20px 0;padding:10px 12px;border:1px solid var(--gs-l);border-radius:var(--gs-raio,10px);white-space:pre-line}" +
  ".gs-itens{flex:1;overflow-y:auto;overscroll-behavior:contain;list-style:none}.gs .gs-itens{padding:0 20px}" +
  ".gs-itens li{display:grid;grid-template-columns:72px minmax(0,1fr);gap:4px 12px;padding:16px 0}.gs-itens li+li{border-top:1px solid var(--gs-l)}" +
  ".gs-foto{grid-row:1/4;width:72px;height:90px;object-fit:cover;background:var(--gs-l);border-radius:var(--gs-raio,10px)}.gs-nome{grid-column:2;font-weight:600}" +
  ".gs-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}" +
  ".gs-preco{grid-column:2}.gs-preco s{margin-right:6px;font-size:14px}" +
  ".gs-mexe{grid-column:2;display:flex;flex-wrap:wrap;align-items:center;gap:4px}.gs-n{min-width:32px;text-align:center}" +
  ".gs-mexe .gs-tirar{margin-left:auto;padding:0 8px;border:0;text-decoration:underline}" +
  ".gs-fim{padding:16px 20px calc(16px + env(safe-area-inset-bottom))}.gs-fim:empty{display:none}" +
  ".gs-total{display:flex;justify-content:space-between;font-size:18px;font-weight:700}" +
  ".gs-fim p+a,.gs-fim a+p{margin-top:12px}" +
  ".gs-pagar{display:flex;align-items:center;justify-content:center;min-height:52px;padding:10px 16px;border-radius:var(--gs-raio,10px);background:var(--marca-principal);color:var(--marca-sobre-principal);font-weight:700;text-align:center;text-decoration:none}" +
  ".gs .gs-denovo{width:100%;margin-top:12px}" +
  ".gs .gs-pagar:focus-visible{outline-color:var(--gs-texto,var(--marca-texto))}" +
  ".gs-pagar[aria-busy=true]{cursor:progress}" +
  // O frete (M9b), na gaveta e na ficha do produto.
  ".gf:not([hidden]){display:grid;grid-template-columns:minmax(0,1fr);gap:6px;text-align:left}.gf input,.gf button,.gf select{box-sizing:border-box;min-height:44px;border:1px solid rgb(128 128 128/.6);border-radius:var(--gs-raio,10px);background:none;color:inherit;font:inherit;font-size:16px}" +
  ".gf-linha{display:flex;gap:8px}.gf select{width:100%;min-width:0;padding:0 8px}.gf input{flex:1;min-width:0;padding:0 12px}.gf button{min-width:44px;padding:0 16px;cursor:pointer}" +
  ".gf p,.gf ul{margin:0;padding:0;list-style:none}.gf-erro{font-weight:600}.gf li{display:flex;justify-content:space-between;gap:12px;padding:4px 0}.gf li strong{white-space:nowrap}.gf li small{display:block;margin-top:2px;font-size:12.5px;font-weight:500}" +
  // O bloco da página (F7): a lista em duas linhas sobre cartão claro, com o contorno de teclado da página.
  ".gf[data-frete-sku] :focus-visible{outline:3px solid var(--laranja,currentColor);outline-offset:3px}" +
  ".gf[data-frete-sku] ul{display:grid;gap:1px;margin:10px 0 0;border-radius:10px;overflow:hidden}" +
  ".gf[data-frete-sku] li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 12px;background:var(--branco,var(--marca-fundo));color:var(--tinta);font-size:14px;font-weight:700;line-height:1.3}" +
  ".gf[data-frete-sku] li span{overflow-wrap:anywhere}.gf[data-frete-sku] li small{color:var(--tinta-2)}.gf[data-frete-sku] li strong{font-size:15.5px;font-weight:900}" +
  ".gs .gf{max-height:34vh;overflow-y:auto;padding:12px 20px;border-top:1px solid var(--gs-l)}" +
  "@media (prefers-reduced-motion:no-preference){.gs[open]{animation:gs-entra .22s ease-out}@keyframes gs-entra{from{transform:translateX(100%)}}}";

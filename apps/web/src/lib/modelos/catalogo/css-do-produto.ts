/**
 * O CSS da página de um produto do catálogo, depois do da lista (`css.ts`): só ela o carrega. As cores do original viram
 * as variáveis da lista; no fim, o que o original não tem: vídeo de fora, janela por `popover` e os tons de quem tem cor
 * própria.
 */
export const CSS_DO_PRODUTO = `
:root{--papel:#F6F6F2}
.btn-zap{line-height:normal;text-align:center}
.btn-zap i{margin-left:auto;width:36px;height:36px;border-radius:50%;background:rgb(255 255 255 / .18);display:grid;place-items:center;font-style:normal;font-size:16px;flex:none}
.sob{display:block;margin-top:10px;font-size:13.5px;color:var(--tinta-2);text-align:center}
.k-hero .texto>*,.k-hero .phone{animation:sobe .9s var(--ease) both}
.k-hero .texto>:nth-child(2){animation-delay:.08s}
.k-hero .texto>:nth-child(3){animation-delay:.18s}
.k-hero .texto>:nth-child(4){animation-delay:.28s}
.k-hero .texto>:nth-child(5){animation-delay:.36s}
.k-hero .phone{animation-delay:.3s;animation-duration:1.1s}
.compra .btn-zap{animation:pulso 2.6s ease-out 1.6s 3}
.k-hero{padding-block:28px 0}
.k-hero .in{display:grid;gap:22px}
.k-hero h1{margin-top:10px;font-size:clamp(38px,8vw,66px);font-weight:800;letter-spacing:-.045em;line-height:.98;color:var(--noite-no-fundo)}
.k-hero .para{margin-top:12px;font-size:17px;color:var(--tinta-2);max-width:48ch}
.k-hero .para b{color:var(--laranja);font-weight:700}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.chips span{display:inline-flex;align-items:center;gap:7px;padding:8px 13px;border-radius:999px;background:var(--papel);font-size:13.5px;font-weight:600;color:var(--tinta)}
.chips span i{width:7px;height:7px;border-radius:50%;background:var(--laranja);font-style:normal}
.phone{position:relative;width:min(100%,380px);margin:0 auto;aspect-ratio:9/16;border-radius:30px;overflow:hidden;background:#000;box-shadow:var(--sombra),0 0 0 8px color-mix(in srgb,var(--marca-principal) 6%,transparent)}
.phone video{width:100%;height:100%;object-fit:cover}
.phone .capa{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1;transition:opacity .4s}
.phone.on .capa{opacity:0;pointer-events:none}
.phone .play{position:absolute;inset:0;z-index:2;width:100%;border:0;background:linear-gradient(180deg,rgb(0 0 0 / .05) 40%,color-mix(in srgb,var(--marca-principal) 70%,transparent));display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:10px;padding-bottom:24px;cursor:pointer;font-family:var(--f);color:var(--marca-sobre-principal)}
.phone .play i{width:76px;height:76px;border-radius:50%;background:var(--laranja);color:var(--tinta-btn);display:grid;place-items:center;font-style:normal;font-size:28px;padding-left:5px;box-shadow:0 14px 30px -8px rgb(0 0 0 / .6);transition:transform .3s var(--ease),box-shadow .3s}
.phone:hover .play i{transform:scale(1.08);box-shadow:0 18px 36px -8px rgb(0 0 0 / .65)}
.phone .play b{font-size:16px;font-weight:800;letter-spacing:-.01em}
.phone .play small{font-size:12.5px;color:var(--gelo)}
.phone.on .play{display:none}
.compra{background:var(--marca-fundo);border-radius:28px;padding:22px;box-shadow:var(--sombra);border:1px solid var(--fio)}
.compra .linha{display:flex;align-items:flex-end;justify-content:space-between;gap:14px;flex-wrap:wrap}
.compra .peca small{display:block;font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:var(--tinta-2)}
.compra .peca b{display:block;font-size:clamp(40px,9vw,56px);font-weight:800;letter-spacing:-.05em;line-height:1;color:var(--noite-no-fundo)}
.compra .peca b small{display:inline;font-size:16px;font-weight:700;letter-spacing:0;text-transform:none;color:var(--tinta-2);margin-left:6px}
.compra .total{text-align:right;font-size:14px;color:var(--tinta-2)}
.compra .total b{display:block;font-size:26px;font-weight:800;letter-spacing:-.03em;color:var(--noite-no-fundo)}
.compra .btn-zap{margin-top:18px}
.compra .fechado{margin-top:14px;padding-top:14px;border-top:1px solid var(--fio);font-size:13.5px;color:var(--tinta-2)}
.compra .fechado b{color:var(--noite-no-fundo)}
@media (min-width:900px){
.k-hero{padding-block:44px 0}
.k-hero .in{grid-template-columns:1.05fr .95fr;gap:48px;align-items:start}
.k-hero .texto{display:flex;flex-direction:column;gap:0}
.k-hero .compra{margin-top:28px}
.phone{width:min(100%,400px);position:sticky;top:84px}
}
.conta-box{background:var(--papel);border-radius:28px;padding:24px 22px}
.conta-topo{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}
.conta-topo b{font-size:20px;font-weight:800;letter-spacing:-.03em;color:var(--noite-no-fundo)}
.conta-topo span{font-size:13px;color:var(--tinta-2)}
.numeros{display:grid;gap:12px;margin-top:18px}
.numeros div{background:var(--marca-fundo);border-radius:18px;padding:16px 18px}
.numeros small{display:block;font-size:11px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--tinta-2)}
.numeros b{display:block;margin-top:6px;font-size:30px;font-weight:800;letter-spacing:-.04em;line-height:1;color:var(--noite-no-fundo)}
.numeros b em{font-style:normal;font-size:16px;letter-spacing:0;font-weight:700;color:var(--tinta-2)}
.numeros div.alta{background:var(--laranja)}
.numeros div.alta small,.numeros div.alta b{color:var(--tinta-btn)}
.conta-box .nota{margin-top:14px;font-size:12.5px;text-align:left}
@media (min-width:700px){.numeros{grid-template-columns:repeat(3,1fr)}}
.bento{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-top:22px}
.bento button{border:0;padding:0;background:none;border-radius:20px;overflow:hidden;cursor:zoom-in;aspect-ratio:4/5;box-shadow:var(--sombra-2);transition:transform .35s var(--ease)}
.bento button:hover{transform:translateY(-3px)}
.bento button:first-child{grid-column:1/-1;aspect-ratio:4/3}
.bento img{width:100%;height:100%;object-fit:cover;background:var(--gelo)}
@media (min-width:700px){.bento{grid-template-columns:repeat(4,1fr);gap:14px}.bento button:first-child{grid-column:1/3;grid-row:1/3;aspect-ratio:auto}}
:where(.anima) .conta-box .numeros div,:where(.anima) .bento button{opacity:0;transform:translateY(12px);transition:opacity .6s var(--ease),transform .6s var(--ease)}
:where(.anima) .conta-box.visto .numeros div,:where(.anima) .bento.visto button{opacity:1;transform:none}
:where(.anima) .visto .numeros div:nth-child(2),:where(.anima) .bento.visto button:nth-child(2){transition-delay:.12s}
:where(.anima) .visto .numeros div:nth-child(3),:where(.anima) .bento.visto button:nth-child(3){transition-delay:.24s}
:where(.anima) .bento.visto button:nth-child(4){transition-delay:.36s}
:where(.anima) .bento.visto button:nth-child(5){transition-delay:.48s}
:where(.anima) .bento.visto button:nth-child(6){transition-delay:.6s}
.lb{border:0;padding:0;background:transparent;max-width:none;max-height:none;margin:auto;overflow:visible}
.lb::backdrop{background:color-mix(in srgb,var(--marca-principal) 60%,rgb(4 10 20 / .92))}
.lb img{width:min(100vw - 24px,560px);max-height:calc(100dvh - 60px);object-fit:contain;border-radius:18px;margin:auto}
.lb .x{position:fixed;top:14px;right:14px;width:44px;height:44px;border-radius:50%;border:0;background:rgb(255 255 255 / .16);color:#fff;font-size:20px;cursor:pointer}
html:has(.lb:popover-open){overflow:hidden}
.confere{display:grid;gap:18px}
.recibo{background:var(--marca-fundo);border:1px solid var(--fio);border-radius:22px;overflow:hidden}
.recibo-topo{background:var(--noite);color:var(--marca-sobre-principal);padding:12px 18px;font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.recibo dl{margin:0;padding:6px 18px 10px;display:grid;grid-template-columns:auto 1fr;gap:0 14px;font-size:14.5px}
.recibo dt{color:var(--tinta-2);padding:9px 0;border-bottom:1px dashed var(--fio)}
.recibo dd{margin:0;padding:9px 0;border-bottom:1px dashed var(--fio);font-weight:700;overflow-wrap:anywhere}
.recibo dd.ok{color:var(--azul)}
.recibo .av{padding:12px 18px 16px;font-size:14px;line-height:1.45;background:var(--papel)}
.recibo .av b{color:var(--laranja-escuro)}
@media (min-width:860px){.confere{grid-template-columns:1fr 1fr;align-items:start;gap:32px}}
.outros{display:grid;gap:14px;margin-top:22px}
.outros .card:nth-child(2){transition-delay:.1s}
.outros .card:nth-child(3){transition-delay:.2s}
@media (min-width:700px){.outros{grid-template-columns:repeat(3,1fr)}}
.sob.todos{margin-top:22px}
.k-hero~section~section{padding-top:0}
.barra{position:fixed;left:0;right:0;bottom:0;z-index:40;background:color-mix(in srgb,var(--marca-fundo) 94%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-top:1px solid var(--fio);padding:10px max(16px,env(safe-area-inset-right,0px)) calc(10px + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px));transition:translate .3s var(--ease)}
.barra.off{translate:0 120%}
.barra .in{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0}
.barra .pr{line-height:1.1;min-width:0}
.barra .pr b{display:block;font-size:17px;font-weight:800;letter-spacing:-.03em;color:var(--noite-no-fundo);white-space:nowrap}
.barra .pr small{font-size:12px;color:var(--tinta-2)}
.barra .pr small span{white-space:nowrap}
.barra .btn-zap{width:auto;min-height:50px;padding:12px 18px;font-size:15px;box-shadow:0 10px 24px -10px rgb(37 211 102 / .7)}
.barra .btn-zap svg{width:22px;height:22px}
body:has(.barra){padding-bottom:calc(84px + env(safe-area-inset-bottom,0px))}
@media (min-width:900px){.barra{display:none}body:has(.barra){padding-bottom:0}}
.phone iframe{width:100%;height:100%;border:0}
.phone video,.phone iframe{position:relative;z-index:3}
.phone .play:focus-visible{outline-offset:-6px}
.k-hero h1,.recibo,.chips span,.fechado{overflow-wrap:anywhere}
.compra .total s{opacity:.75}
.chips .esgotado{background:var(--noite);color:var(--marca-sobre-principal)}
.cor-d .k-hero .para b{color:var(--tinta-2)}
.cor-d .recibo .av b{color:var(--tinta)}
@media (prefers-reduced-motion:reduce){.k-hero .texto>*,.k-hero .phone{animation:none}:where(.anima) .conta-box .numeros div,:where(.anima) .bento button{opacity:1;transform:none;transition:none}.phone .capa,.phone .play i,.barra{transition:none}.phone:hover .play i,.bento button:hover{transform:none}}
`;

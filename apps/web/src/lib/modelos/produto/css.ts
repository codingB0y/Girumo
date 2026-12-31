/**
 * O CSS da página de produto original: a base e o cabeçalho são os da Loja (mesma família de página); aqui fica o que é
 * só dela. No fim, o que o original não tem: variações, setas das fotos, parecidos e os ajustes para cor da loja.
 */
import { CSS_DA_BASE, CSS_DO_CABECALHO } from "../loja/css";
import { CSS_DA_GAVETA_COMPLETA } from "../loja/gaveta";
import { CSS_DA_SACOLA } from "../sacola/css";

const SO_DA_PAGINA = `
g-v{display:contents}
g-v[hidden]{display:none}
.hero{background:var(--azul);color:var(--claro);padding:8px 0 24px;overflow:hidden}
.status{display:flex;align-items:center;gap:8px;min-height:34px;margin:0 0 8px;font-size:13px;line-height:1.3;color:color-mix(in srgb,var(--claro) 92%,transparent)}
.status i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--mostarda)}
.status.espera{visibility:hidden}
.status.vivo i{background:var(--laranja);animation:pulso 1.8s infinite}
@keyframes pulso{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--laranja) 75%,transparent)}70%{box-shadow:0 0 0 9px color-mix(in srgb,var(--laranja) 0%,transparent)}100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--laranja) 0%,transparent)}}
.vitrine{display:grid;grid-template-columns:46% 1fr;gap:14px;align-items:start}
.pendura{position:relative;max-width:calc(54vw - 1px);padding-top:22px;transform:rotate(1.5deg);transform-origin:50% 0;filter:drop-shadow(0 16px 18px rgb(8 22 40 / .35));animation:balanca 1.4s var(--ease) .1s both}
.pendura.comprido{min-width:0}
.pendura:only-child{grid-column:1/-1;width:min(100%,300px);max-width:none;justify-self:center}
.pendura::before{content:"";position:absolute;z-index:2;top:-8px;left:50%;width:2px;height:48px;margin-left:-1px;border-radius:2px;background:linear-gradient(transparent,var(--mostarda) 30%)}
@keyframes balanca{0%{transform:rotate(11deg)}35%{transform:rotate(-5deg)}62%{transform:rotate(3.5deg)}82%{transform:rotate(-1deg)}100%{transform:rotate(1.5deg)}}
.etiqueta{position:relative;padding:32px 14px 16px;background:var(--kraft);color:var(--tinta);clip-path:polygon(24% 0,76% 0,100% 11%,100% 100%,0 100%,0 11%);border-radius:0 0 10px 10px}
.etiqueta::before{content:"";position:absolute;top:13px;left:50%;width:13px;height:13px;margin-left:-6.5px;border-radius:50%;background:var(--azul);box-shadow:inset 0 2px 3px rgb(0 0 0 / .45)}
.etiqueta h1{margin:0;font-size:clamp(19px,5.7vw,25px);font-weight:800;line-height:1.08;letter-spacing:-.02em;text-wrap:balance;overflow-wrap:break-word}
.etiqueta .preco.longo b{font-size:clamp(23px,6.6vw,30px)}
.picote{margin:12px -14px;border:0;border-top:2px dashed color-mix(in srgb,var(--tinta) 28%,transparent)}
.preco s,.total s{color:var(--tinta-2)}
.total s{margin-right:4px}
.acao{margin-top:20px}
.acao .btn+.btn,.fim .in .btn+.btn{margin-top:10px}
.sob{margin:12px 0 0;font-size:13px;line-height:1.4;text-align:center;color:color-mix(in srgb,var(--claro) 90%,transparent)}
.fatos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:18px 0 0;padding:0;list-style:none}
.fatos li{display:grid;justify-items:center;align-content:start;gap:6px;padding:11px 6px;border-radius:12px;background:color-mix(in srgb,var(--claro) 9%,transparent);font-size:11.5px;font-weight:500;line-height:1.25;text-align:center}
.fatos svg{width:20px;height:20px;color:var(--mostarda)}
.add{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:48px;margin-top:10px;padding:0 16px;border:2px solid color-mix(in srgb,var(--claro) 50%,transparent);border-radius:14px;background:transparent;color:var(--claro);font-size:15.5px;font-weight:700;text-decoration:none;cursor:pointer;transition:background .2s var(--ease),border-color .2s var(--ease)}
.add:hover{border-color:var(--claro);background:color-mix(in srgb,var(--claro) 10%,transparent)}
.add svg{flex:none;width:20px;height:20px}
.hero .gf:not([hidden]){display:block;margin:16px 0 0;padding:13px 14px 14px;border-radius:14px;background:color-mix(in srgb,var(--claro) 10%,transparent)}
.hero .gf label{display:block;margin:0 0 8px;font-size:15.5px;font-weight:800;line-height:1.2}
.hero .gf input,.hero .gf button,.hero .gf select{height:48px;border:2px solid color-mix(in srgb,var(--tinta) 22%,transparent);border-radius:12px;background:var(--branco);color:var(--tinta);font-size:17px;font-weight:600}
.hero .gf input{width:0;padding:0 13px}
.hero .gf input::placeholder{color:#5A6B80;opacity:1}
.hero .gf button{padding:0 18px;border:0;background:var(--kraft);font-size:15.5px;font-weight:800}
.hero .gf-erro,.hero .gf-resultado{margin-top:9px;font-size:13.5px;font-weight:400;line-height:1.4}
.hero .gf-erro:empty,.hero .gf-resultado:empty{display:none}
.trilho-caixa{position:relative}
.trilho{display:flex;gap:10px;margin:0 -16px;padding:0 16px 4px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}
.trilho::-webkit-scrollbar{display:none}
.trilho button{flex:0 0 72%;padding:0;border:0;border-radius:16px;overflow:hidden;background:var(--gelo);scroll-snap-align:start;cursor:zoom-in}
.trilho img{width:100%;aspect-ratio:576/600;object-fit:cover}
.seta{position:absolute;z-index:1;top:50%;width:44px;height:44px;margin-top:-22px;border:0;border-radius:50%;background:rgb(0 0 0 / .6);color:#fff;font-size:22px;line-height:1;cursor:pointer;opacity:0;pointer-events:none}
.seta.ant{left:4px}
.seta.prox{right:4px}
.seta:focus-visible{opacity:1}
@media (hover:hover) and (pointer:fine){.trilho-caixa:hover .seta,.trilho-caixa:focus-within .seta{opacity:1;pointer-events:auto}}
.lb{max-width:min(92vw,560px);width:100%;margin:auto;padding:0;border:0;border-radius:16px;background:transparent}
.lb::backdrop{background:rgb(4 10 20 / .9)}
.lb img{width:100%;border-radius:16px}
.ficha{margin:22px 0 0;padding:6px 18px;border-radius:16px;background:var(--branco);box-shadow:0 1px 0 var(--fio),0 18px 40px -30px rgb(23 63 104 / .55)}
.ficha div{display:flex;align-items:baseline;gap:10px;padding:10px 0;border-bottom:1px solid var(--fio)}
.ficha>div:last-child,.ficha>g-v:last-child>div{border-bottom:0}
.ficha dt{display:flex;flex:1;gap:8px;font-size:13.5px;color:var(--tinta-2);white-space:nowrap}
.ficha dt::after{content:"";flex:1;margin-bottom:5px;border-bottom:2px dotted color-mix(in srgb,var(--tinta) 22%,transparent)}
.ficha dd{margin:0;font-weight:700;text-align:right}
.resumo{margin:18px 0 0}
.conta{background:var(--gelo)}
.numeros{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.numeros div{padding:14px;border-radius:14px;background:var(--branco)}
.numeros .alta{grid-column:1/-1;background:var(--noite);color:var(--claro)}
.numeros small{display:block;font-size:12.5px;color:var(--tinta-2)}
.numeros .alta small{color:color-mix(in srgb,var(--claro) 80%,transparent)}
.numeros b{display:block;margin-top:4px;font-size:26px;font-weight:800;line-height:1.1;letter-spacing:-.02em}
.numeros em{font-size:13px;font-style:normal;font-weight:600}
.nota{margin:14px 0 0;font-size:13px;color:var(--tinta-2)}
.prova-fotos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.prova-fotos figure{position:relative;margin:0;border-radius:14px;overflow:hidden;background:var(--gelo)}
.prova-fotos img{width:100%;aspect-ratio:4/5;object-fit:cover}
.prova-fotos figcaption{position:absolute;left:6px;right:6px;bottom:6px;padding:3px 6px;border-radius:8px;background:color-mix(in srgb,var(--noite) 88%,transparent);color:var(--claro);font-size:11px;font-weight:600;line-height:1.25}
.cliente{display:grid;grid-template-columns:96px 1fr;align-items:center;gap:14px;width:100%;margin:12px 0 0;padding:10px;border:0;border-radius:16px;background:var(--branco);text-align:left;cursor:pointer;box-shadow:0 1px 0 var(--fio)}
.cliente img{width:96px;aspect-ratio:9/16;border-radius:10px;object-fit:cover}
.cliente b{display:block;font-size:16px}
.cliente small{display:block;margin-top:2px;color:var(--tinta-2);font-size:13px}
.cliente i{display:inline-grid;place-items:center;width:38px;height:38px;margin-top:10px;border-radius:50%;background:var(--laranja);color:var(--tinta-btn);font-style:normal}
.fim{background:var(--azul);color:var(--claro);text-align:center}
.fim .olho{color:var(--mostarda)}
.fim h2{overflow-wrap:anywhere}
.fim .linha{margin:0 0 20px;font-size:15px;color:color-mix(in srgb,var(--claro) 90%,transparent)}
.fim .outros{position:relative;display:inline-block;margin-top:18px;font-size:14px;font-weight:600;color:var(--claro)}
.fim .outros::after{content:"";position:absolute;top:50%;right:0;left:0;height:44px;transform:translateY(-50%)}
.barra{position:fixed;left:0;right:0;bottom:0;z-index:20;padding:10px env(safe-area-inset-right,0px) calc(10px + env(safe-area-inset-bottom,0px)) env(safe-area-inset-left,0px);background:var(--noite);color:var(--claro);box-shadow:0 -12px 30px -12px rgb(0 0 0 / .45);transform:translateY(115%);visibility:hidden;transition:transform .3s var(--ease),visibility 0s .3s}
.barra.on{transform:none;visibility:visible;transition:transform .3s var(--ease)}
.barra .in{display:flex;align-items:center;gap:12px}
.barra .pr{flex:1;min-width:0}
.barra .pr b{display:block;font-size:18px;font-weight:800;line-height:1.15}
.barra .pr small{display:block;overflow:hidden;font-size:12px;text-overflow:ellipsis;color:color-mix(in srgb,var(--claro) 86%,transparent)}
.barra .pr small span{white-space:nowrap}
.barra .btn{flex:none;min-height:50px;padding:0 22px;font-size:16px}
.barra .pr .do-carimbo{white-space:normal}
@media (min-width:600px){.hero{padding-top:20px}}
.defs{position:absolute}
a.btn+button.add,a.add{text-decoration:none}
html:has(.player:popover-open),html:has(.lb:popover-open){overflow:hidden}
div.filme{cursor:default}
.acabou{display:flex;align-items:center;justify-content:center;min-height:50px;margin:12px 0 0;border:2px dashed;border-color:color-mix(in srgb,currentColor 35%,transparent);border-radius:12px;font-size:14px;font-weight:800}
.opcoes{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0 0;padding:0;border:0}
.opcoes[hidden]{display:none}
.opcoes legend{margin:0 0 8px;padding:0;font-size:13px;font-weight:700}
.opcoes label{position:relative;display:flex;align-items:center;justify-content:center;min-width:48px;min-height:44px;padding:0 14px;border:2px solid color-mix(in srgb,var(--claro) 45%,transparent);border-radius:12px;font-size:15px;font-weight:800;cursor:pointer}
.opcoes input{position:absolute;opacity:0}
.opcoes label:has(input:checked){border-color:var(--kraft);background:var(--kraft);color:var(--tinta)}
.opcoes label:has(input:focus-visible){outline:3px solid var(--laranja);outline-offset:3px}
.opcoes label:has(input:disabled){opacity:.5;text-decoration:line-through;cursor:default}
.opcoes label.fora{text-decoration:line-through}
.parecidos .grade{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:14px 0 0;padding:0;list-style:none}
.parecidos a{display:block;overflow:hidden;border-radius:16px;background:var(--branco);color:var(--tinta);box-shadow:0 1px 0 var(--fio);text-decoration:none}
.parecidos img{width:100%;aspect-ratio:4/5;object-fit:cover}
.parecidos b,.parecidos span{display:block;padding:0 12px}
.parecidos b{margin-top:10px;line-height:1.2;overflow-wrap:anywhere}
.parecidos span{margin:4px 0 12px;font-weight:800}
.linha-brinde{display:flex;gap:10px;align-items:center;margin:10px 0 0;padding:9px 12px;border-radius:12px;background:rgb(243 227 195 / .13);font-size:13.5px;line-height:1.35}
.linha-brinde svg{flex:none;width:22px;height:22px;color:var(--mostarda)}
.linha-brinde span{min-width:0;overflow-wrap:anywhere}
.linha-brinde b{font-weight:800}
.faixa-brinde{display:flex;align-items:center;justify-content:center;gap:10px;padding:8px 16px;background:var(--kraft);color:var(--tinta);font-size:13.5px;line-height:1.35}
.faixa-brinde img,.faixa-brinde svg{flex:none;width:32px;height:32px;border-radius:4px}
.faixa-brinde img{height:auto}
.faixa-brinde p{margin:0;min-width:0;overflow-wrap:anywhere}
.barra .pr .com-brinde{font-weight:700;color:var(--mostarda);white-space:normal}
.cor-p .linha-brinde svg,.cor-d .linha-brinde svg,.cor-p .barra .pr .com-brinde,.cor-d .barra .pr .com-brinde{color:var(--claro)}
.cor-p .avisos{background:var(--marca-principal)}
.cor-p .olho,.cor-p .mapa,.cor-p .duvidas a,.cor-p .duvidas summary::after{color:var(--marca-principal-no-fundo)}
.cor-p .loja .olho,.cor-p .lista svg,.cor-p .fatos svg,.cor-p .fim .olho{color:var(--claro)}
.cor-d .selo{color:var(--tinta-2)}
.cor-f{--kraft:var(--marca-fundo);--gelo:var(--marca-fundo);--branco:var(--marca-fundo)}
.cor-f .etiqueta,.cor-f .numeros div{box-shadow:inset 0 0 0 1px var(--fio)}
`.replace(/\n/g, "");

export const CSS = `${CSS_DA_BASE}${CSS_DO_CABECALHO}`.replace(/\n/g, "") + SO_DA_PAGINA + CSS_DA_SACOLA + CSS_DA_GAVETA_COMPLETA;

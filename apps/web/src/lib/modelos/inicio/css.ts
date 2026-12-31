/**
 * O CSS da página original com as cores em variáveis (os tons derivados acompanham a cor da loja onde o navegador tem cor
 * relativa). O cabeçalho e a gaveta são os da Loja. No fim, o que o original não tem: os fundos que se alternam quando
 * uma parte some, o chat encaixado e os ajustes para cor da loja.
 */
import { CSS_DO_BALAO } from "../chat-na-pagina";
import { CSS_DO_CABECALHO } from "../loja/css";
import { CSS_DA_GAVETA_COMPLETA } from "../loja/gaveta";
import { CSS_DA_SACOLA } from "../sacola/css";

const FONTE = `@font-face{font-family:"Lexend";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/lexend/lexend-latin-wght-normal.woff2") format("woff2")}`;

const RAIZ = `:root{--marca-principal:#173F68;--marca-destaque:#E98B2B;--marca-fundo:#FFFFFF;--marca-texto:#16304F;--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#142A44;--marca-principal-no-fundo:#173F68;--azul:#286AA6;--mostarda:#D7A85A;--gelo:#E9EAE4;--kraft:#F3E3C3;--carimbo:#A9481A;--zap:#25D366;--zap-2:#1EBE5A;--avisos:#142A44;--papel:#F6F6F2;--branco:var(--marca-fundo);--laranja:var(--marca-destaque);--laranja-escuro:#B4561A;--compra-sombra:#B8661C;--noite:var(--marca-principal);--tinta:var(--marca-texto);--tinta-2:#4A6285;--tinta-btn:var(--marca-sobre-destaque);--claro:var(--marca-sobre-principal);--fio:color-mix(in srgb,var(--marca-principal) 13%,transparent);--sombra:0 24px 60px -28px color-mix(in srgb,var(--marca-principal) 45%,transparent);--sombra-2:0 14px 40px -20px color-mix(in srgb,var(--marca-principal) 35%,transparent);--f:"Lexend","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;--ease:cubic-bezier(.22,1,.36,1);--cab:56px}
@media (min-width:900px){:root{--cab:64px}}
@supports (color:oklch(from red l c h)){:root{--azul:oklch(from var(--marca-principal) calc(l + .1506) calc(c*1.3813) calc(h - 2.33));--tinta-2:oklch(from var(--marca-texto) calc(l + .1861) calc(c*.9799) calc(h + 3.59));--mostarda:oklch(from var(--marca-destaque) calc(l + .0372) calc(c*.7228) calc(h + 17.95));--laranja-escuro:oklch(from var(--marca-destaque) calc(l - .1612) calc(c*.9125) calc(h - 12.47));--compra-sombra:oklch(from var(--marca-destaque) calc(l - .1289) calc(c*.8665) calc(h - 3.95));--carimbo:oklch(from var(--marca-destaque) calc(l - .1993) calc(c*.9111) calc(h - 17.84))}}`;

const BASE = `
*{box-sizing:border-box}
html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--marca-fundo);color:var(--tinta);font-family:var(--f);font-size:16px;line-height:1.5;-webkit-font-smoothing:antialiased}
body:has(dialog[open]){overflow:hidden}
img,video{max-width:100%;display:block;height:auto}
h1,h2,h3,p{margin:0}
h1,h2,h3{text-wrap:balance}
p{text-wrap:pretty}
a{color:inherit}
:focus-visible{outline:3px solid var(--laranja);outline-offset:3px}
.in{width:min(100%,1120px);margin:0 auto;padding-inline:20px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.eyebrow{display:inline-flex;align-items:center;gap:9px;font-size:11.5px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:var(--tinta-2)}
.eyebrow::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--laranja)}
.escuro .eyebrow{color:var(--gelo)}
h2{font-size:clamp(28px,4.6vw,42px);font-weight:800;letter-spacing:-.04em;line-height:1.02;color:var(--marca-principal-no-fundo);margin-top:12px}
.escuro h2{color:var(--claro)}
.lead{margin-top:14px;font-size:17px;color:var(--tinta-2);max-width:60ch}
.escuro .lead{color:var(--gelo)}
section{padding-block:52px}
@media (min-width:760px){section{padding-block:76px}}
.btn-zap{display:inline-flex;align-items:center;justify-content:center;gap:12px;width:100%;min-height:60px;padding:14px 22px;border:0;border-radius:999px;background:var(--zap);color:var(--claro);font-family:var(--f);font-size:17px;font-weight:800;letter-spacing:-.01em;cursor:pointer;text-decoration:none;box-shadow:0 14px 34px -10px rgb(37 211 102 / .7);transition:transform .25s var(--ease),box-shadow .25s,background .2s}
.btn-zap:hover{background:var(--zap-2);transform:translateY(-2px);box-shadow:0 18px 40px -10px rgb(37 211 102 / .75)}
.btn-zap:active{transform:scale(.985)}
.btn-zap svg{width:26px;height:26px;flex:none}
:where(.anima) .rv{opacity:0;transform:translateY(22px);transition:opacity .8s var(--ease),transform .8s var(--ease)}
:where(.anima) .rv.visto{opacity:1;transform:none}
@media (prefers-reduced-motion:reduce){.rv{opacity:1;transform:none;transition:none}html{scroll-behavior:auto}.btn-zap{transition:none}.esteira ul{animation:none}}
.moldura{background:color-mix(in srgb,var(--marca-principal) 6%,transparent);border-radius:24px;padding:7px;box-shadow:var(--sombra-2)}
.escuro .moldura{background:rgb(255 255 255 / .1)}
.moldura img{width:100%;height:100%;object-fit:cover;border-radius:18px;background:var(--gelo)}
@keyframes sobe{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
@keyframes pulso{0%{box-shadow:0 14px 34px -10px rgb(37 211 102 / .7),0 0 0 0 rgb(37 211 102 / .55)}70%{box-shadow:0 14px 34px -10px rgb(37 211 102 / .7),0 0 0 18px rgb(37 211 102 / 0)}100%{box-shadow:0 14px 34px -10px rgb(37 211 102 / .7),0 0 0 0 rgb(37 211 102 / 0)}}
.h-hero .eyebrow,.h-hero h1,.h-hero .lead,.h-hero .ctas,.h-hero .fatos,.h-hero .foto{animation:sobe .9s var(--ease) both}
.h-hero h1{animation-delay:.08s}
.h-hero .lead{animation-delay:.18s}
.h-hero .ctas{animation-delay:.28s}
.h-hero .fatos{animation-delay:.4s}
.h-hero .foto{animation-delay:.3s;animation-duration:1.1s}
.h-hero .ctas .btn-zap{animation:pulso 2.6s ease-out 1.6s 3}
.barra .btn-zap{animation:none}
.phone .capa{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background-size:cover;background-position:center;z-index:1;transition:opacity .4s}
.phone.on .capa{opacity:0;pointer-events:none}
.phone .play{z-index:2}
.phone .play i{transition:transform .3s var(--ease),box-shadow .3s}
.phone:hover .play i{transform:scale(1.08);box-shadow:0 18px 36px -8px rgb(0 0 0 / .65)}
@media (prefers-reduced-motion:reduce){.h-hero .in *,.btn-zap{animation:none}}
.fatos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 20px;margin-top:28px;max-width:640px}
.fatos span{font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:var(--gelo)}
.fatos span b{display:block;margin-top:3px;font-size:22px;font-weight:800;letter-spacing:-.03em;color:var(--claro);text-transform:none}
@media (min-width:760px){.fatos{grid-template-columns:repeat(4,minmax(0,1fr))}}
.esteira{margin-top:40px;padding-bottom:40px;overflow:hidden;mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent)}
.esteira ul{display:flex;gap:14px;margin:0;padding:0;list-style:none;width:max-content;animation:esteira 70s linear infinite}
.esteira:hover ul{animation-play-state:paused}
.esteira li{width:clamp(150px,22vw,230px);aspect-ratio:4/5;border-radius:18px;overflow:hidden;background:rgb(255 255 255 / .1);box-shadow:0 20px 40px -24px rgb(0 0 0 / .6)}
.esteira img{width:100%;height:100%;object-fit:cover}
@keyframes esteira{to{transform:translateX(-50%)}}
.dados{display:grid;gap:16px}
.dados div{padding-top:12px;border-top:1px solid rgb(255 255 255 / .2)}
.dados small{display:block;font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:var(--gelo)}
.dados b{display:block;margin-top:5px;font-size:18px;line-height:1.25;font-weight:800;letter-spacing:-.02em}
.dados p{margin-top:3px;font-size:14px;color:var(--gelo)}
.dados a{color:var(--claro)}
@media (min-width:860px){.dados{grid-template-columns:1fr 1fr;overflow-wrap:break-word}}
footer{padding:30px 0 24px;font-size:13px;color:var(--tinta-2);text-align:center}
footer p{margin:0 0 4px}
.phone{position:relative;width:min(100%,380px);margin:0 auto;aspect-ratio:9/16;border-radius:30px;overflow:hidden;background:#000;box-shadow:var(--sombra),0 0 0 8px color-mix(in srgb,var(--marca-principal) 6%,transparent)}
.phone video{width:100%;height:100%;object-fit:cover}
.phone .play{position:absolute;inset:0;width:100%;border:0;background:linear-gradient(180deg,rgb(0 0 0 / .05) 40%,color-mix(in srgb,var(--marca-principal) 70%,transparent));display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:10px;padding-bottom:24px;cursor:pointer;font-family:var(--f);color:var(--claro)}
.phone .play i{width:76px;height:76px;border-radius:50%;background:var(--laranja);color:var(--tinta-btn);display:grid;place-items:center;font-style:normal;font-size:28px;padding-left:5px;box-shadow:0 14px 30px -8px rgb(0 0 0 / .6);transition:transform .3s var(--ease)}
.phone .play:hover i{transform:scale(1.06)}
.phone .play b{font-size:16px;font-weight:800;letter-spacing:-.01em}
.phone .play small{font-size:12.5px;color:var(--gelo)}
.phone.on .play{display:none}
@media (min-width:900px){.phone{width:min(100%,400px);position:sticky;top:84px}}
.confere{display:grid;gap:18px}
.recibo{background:var(--marca-fundo);border:1px solid var(--fio);border-radius:22px;overflow:hidden}
.recibo-topo{background:var(--noite);color:var(--claro);padding:12px 18px;font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.recibo dl{margin:0;padding:6px 18px 10px;display:grid;grid-template-columns:auto 1fr;gap:0 14px;font-size:14.5px}
.recibo dt{color:var(--tinta-2);padding:9px 0;border-bottom:1px dashed var(--fio)}
.recibo dd{margin:0;padding:9px 0;border-bottom:1px dashed var(--fio);font-weight:700;overflow-wrap:anywhere}
.recibo dd.ok{color:var(--azul)}
.recibo .av{padding:12px 18px 16px;font-size:14px;line-height:1.45;background:var(--papel)}
.recibo .av b{color:var(--laranja-escuro)}
@media (min-width:860px){.confere{grid-template-columns:1fr 1fr;align-items:start;gap:32px}}
.barra{position:fixed;left:0;right:0;bottom:0;z-index:40;background:rgb(255 255 255 / .94);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-top:1px solid var(--fio);padding:10px max(16px,env(safe-area-inset-right,0px)) calc(10px + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px));transition:translate .3s var(--ease)}
.barra.off{translate:0 120%}
.barra .in{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0}
.barra .pr{line-height:1.1;min-width:0}
.barra .pr b{display:block;font-size:17px;font-weight:800;letter-spacing:-.03em;color:var(--marca-principal-no-fundo);white-space:nowrap}
.barra .pr small{font-size:12px;color:var(--tinta-2)}
.barra .pr small span{white-space:nowrap}
.barra .btn-zap{width:auto;min-height:50px;padding:12px 18px;font-size:15px;box-shadow:0 10px 24px -10px rgb(37 211 102 / .7)}
.barra .btn-zap svg{width:22px;height:22px}
@media (min-width:900px){.barra{display:none}}
.h-hero{background:var(--noite);color:var(--claro);overflow:hidden;position:relative;padding-block:40px 0}
.h-hero::before{content:"";position:absolute;inset:0;background:radial-gradient(60% 50% at 100% 0%,color-mix(in srgb,var(--azul) 55%,transparent),transparent 70%),radial-gradient(50% 40% at 0% 100%,color-mix(in srgb,var(--laranja) 18%,transparent),transparent 70%);pointer-events:none}
.h-hero .in{position:relative;display:grid;gap:30px}
.h-hero h1{margin-top:16px;font-size:clamp(38px,8.4vw,72px);font-weight:800;letter-spacing:-.045em;line-height:.98}
.h-hero h1 em{font-style:normal;color:var(--mostarda)}
.h-hero .lead{max-width:56ch}
.ctas{display:grid;gap:12px;margin-top:26px;max-width:520px}
.btn-2{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:58px;padding:12px 22px;border-radius:999px;border:1.5px solid rgb(255 255 255 / .4);color:var(--claro);font-size:16px;font-weight:800;letter-spacing:-.01em;text-decoration:none;transition:background .2s,transform .25s var(--ease)}
.btn-2:hover{background:rgb(255 255 255 / .12);transform:translateY(-2px)}
.btn-2 svg{width:20px;height:20px;color:var(--zap)}
.btn-compra{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:58px;padding:12px 24px;border-radius:16px;background:var(--laranja);color:var(--tinta-btn);font-size:18px;font-weight:800;letter-spacing:-.01em;text-decoration:none;box-shadow:0 5px 0 var(--compra-sombra),0 18px 30px -16px rgb(0 0 0 / .6);transition:transform .2s var(--ease),box-shadow .2s var(--ease)}
.btn-compra i{font-style:normal;transition:transform .3s var(--ease)}
.btn-compra:hover{transform:translateY(-2px)}
.btn-compra:hover i{transform:translateX(4px)}
.btn-compra:active{transform:translateY(3px);box-shadow:0 2px 0 var(--compra-sombra)}
@media (max-width:899px){.h-hero{padding-block:20px 0}.h-hero .foto{order:-1}.h-hero h1{font-size:clamp(32px,8.6vw,44px);margin-top:12px}.h-hero .lead{font-size:16px}}
.h-hero .foto{position:relative}
.h-hero .foto .moldura{aspect-ratio:16/10}
.h-hero .legenda{position:absolute;left:18px;bottom:18px;background:color-mix(in srgb,var(--marca-principal) 86%,transparent);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:var(--claro);padding:8px 13px;border-radius:999px;font-size:12.5px;font-weight:700}
.h-hero .fatos{margin-top:26px;grid-template-columns:repeat(2,minmax(0,1fr));max-width:none}
.h-hero .nota-preco{margin-top:14px;font-size:12.5px;line-height:1.45;color:var(--gelo);max-width:56ch;opacity:.9}
.h-hero .esteira{margin-top:36px;padding-bottom:36px}
@media (min-width:900px){.h-hero{padding-block:64px 0}.h-hero .in{grid-template-columns:1.05fr .95fr;align-items:center;gap:48px}.h-hero .ctas{display:flex;flex-wrap:wrap;max-width:none}.h-hero .ctas .btn-zap{width:auto;padding-inline:24px}.h-hero .esteira{margin-top:44px;padding-bottom:44px}}
.onde{display:grid;gap:18px;margin-top:26px}
.mapa{position:relative;display:block;border-radius:24px;overflow:hidden;box-shadow:var(--sombra-2);aspect-ratio:15/8;background:var(--gelo);text-decoration:none;color:inherit}
.mapa img{width:100%;height:100%;object-fit:cover;transition:transform .6s var(--ease)}
.mapa:hover img{transform:scale(1.03)}
.mapa .abrir{position:absolute;left:14px;bottom:14px;display:inline-flex;align-items:center;gap:8px;background:var(--noite);color:var(--claro);padding:10px 16px;border-radius:999px;font-size:14px;font-weight:800;box-shadow:0 10px 24px -10px rgb(0 0 0 / .6)}
.mapa .credito{position:absolute;right:8px;bottom:6px;font-size:10px;color:#223;background:rgb(255 255 255 / .75);padding:1px 6px;border-radius:6px}
.endereco{background:var(--papel);border-radius:24px;padding:22px}
.endereco .dados div{border-top-color:var(--fio)}
.endereco .dados small{color:var(--tinta-2)}
.endereco .dados b{color:var(--marca-principal-no-fundo)}
.endereco .dados p{color:var(--tinta-2)}
.endereco .dados a{color:var(--azul)}
.endereco .btn-zap{margin-top:18px}
.onde .phone{width:min(100%,360px)}
@media (min-width:900px){.onde{grid-template-columns:360px 1fr;grid-template-rows:auto auto;align-items:start}.onde .phone{grid-row:1 / 3}}
.videos{display:grid;gap:18px;margin-top:26px}
.videos figure{margin:0}
.videos .phone{width:min(100%,360px)}
.videos figcaption{margin-top:12px;font-size:14px;color:var(--tinta-2)}
.videos figcaption a{display:block;font-weight:800;color:var(--marca-principal-no-fundo);text-decoration:none;font-size:16px}
.videos figcaption a:hover{color:var(--azul)}
.videos figure:nth-child(2){transition-delay:.12s}
.videos figure:nth-child(3){transition-delay:.24s}
@media (max-width:699px){.videos{grid-auto-flow:column;grid-auto-columns:78%;overflow-x:auto;scroll-snap-type:x mandatory;margin-inline:-20px;padding:0 20px 8px;scroll-padding-inline:20px;scrollbar-width:none}.videos::-webkit-scrollbar{display:none}.videos figure{scroll-snap-align:start}.videos .phone{width:100%}}
@media (min-width:700px){.videos{grid-template-columns:repeat(3,1fr)}}
.cats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:22px}
.cats a{display:flex;flex-direction:column;justify-content:center;min-height:56px;padding:8px 14px;border:1px solid var(--fio);border-radius:14px;background:var(--marca-fundo);color:var(--marca-principal-no-fundo);text-decoration:none;box-shadow:0 6px 16px -12px color-mix(in srgb,var(--marca-principal) 50%,transparent);transition:border-color .2s var(--ease),transform .2s var(--ease)}
.cats a:hover{border-color:var(--azul);transform:translateY(-1px)}
.cats b{font-size:15px;font-weight:800;line-height:1.2}
.cats small{font-size:12.5px;font-weight:600;color:var(--tinta-2)}
@media (min-width:700px){.cats{grid-template-columns:repeat(4,minmax(0,1fr))}}
.vend-t{margin-top:34px;font-size:clamp(21px,3.4vw,26px);font-weight:800;letter-spacing:-.03em;color:var(--marca-principal-no-fundo)}
.vendidos{display:grid;gap:14px;margin:16px 0 0;padding:0;list-style:none}
.vend{display:grid;grid-template-columns:42% minmax(0,1fr);grid-template-rows:1fr auto;column-gap:12px;row-gap:12px;padding:10px;border-radius:20px;background:var(--marca-fundo);box-shadow:var(--sombra-2)}
.vend:nth-child(2){transition-delay:.12s}
.vend:nth-child(3){transition-delay:.24s}
.vend-foto{grid-row:1 / 3;display:block;border-radius:14px;overflow:hidden;background:var(--gelo)}
.vend-foto img{width:100%;height:100%;aspect-ratio:4/5;object-fit:cover}
:where(.vend-foto img){object-position:50% 28%}
.vend-tag{padding:12px 12px 12px;border-radius:12px;background:var(--kraft);color:var(--tinta)}
.vend-selo{font-size:10.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--carimbo)}
.vend-selo.top{display:inline-block;padding:3px 8px;border-radius:6px;background:var(--noite);color:var(--claro);letter-spacing:.1em}
.vend h4{margin:6px 0 0;font-size:17px;font-weight:800;line-height:1.15;letter-spacing:-.015em;color:var(--marca-principal-no-fundo)}
.vend-q{margin-top:4px;font-size:12.5px;color:var(--tinta-2)}
.vend-preco{margin-top:9px;padding-top:9px;border-top:2px dashed rgb(22 48 79 / .25);font-size:12.5px}
.vend-preco b{display:block;font-size:26px;font-weight:900;letter-spacing:-.04em;line-height:1.05;color:var(--marca-principal-no-fundo)}
.vend-total{margin-top:4px;font-size:12.5px}
.vend-total b{white-space:nowrap}
.vend-btn{align-self:end;justify-content:center;min-height:50px;margin:0;padding:12px 16px;font-size:16px}
@media (min-width:860px){.vendidos{grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.vend{grid-template-columns:1fr;grid-template-rows:auto 1fr auto}.vend-foto{grid-row:auto}}
.link-mais{display:inline-flex;align-items:center;gap:8px;margin-top:24px;font-weight:800;color:var(--azul);text-decoration:none}
.link-mais i{font-style:normal;transition:transform .3s var(--ease)}
.link-mais:hover i{transform:translateX(4px)}
.provas{columns:1;column-gap:14px;margin-top:26px}
.prova{break-inside:avoid;margin:0 0 14px;background:var(--marca-fundo);border:1px solid var(--fio);border-radius:20px;padding:12px 12px 10px;box-shadow:var(--sombra-2)}
.prova img{width:100%;border-radius:12px;background:var(--gelo)}
.prova figcaption{margin-top:9px;font-size:12.5px;font-weight:700;color:var(--tinta-2);display:flex;align-items:center;gap:7px}
.prova figcaption::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--zap)}
.provas .prova:nth-child(2){transition-delay:.08s}
.provas .prova:nth-child(3){transition-delay:.16s}
.provas .prova:nth-child(4){transition-delay:.24s}
.provas .prova:nth-child(5){transition-delay:.32s}
.provas .prova:nth-child(6){transition-delay:.4s}
.provas .prova:nth-child(7){transition-delay:.48s}
.provas .prova:nth-child(8){transition-delay:.56s}
@media (min-width:600px){.provas{columns:2}}
@media (min-width:960px){.provas{columns:3}}
.confere{margin-top:26px;max-width:820px}
.faq{margin-top:22px;display:grid;gap:10px}
.faq details{background:var(--papel);border-radius:18px;padding:0 18px}
.faq summary{cursor:pointer;padding:16px 0;font-weight:800;color:var(--marca-principal-no-fundo);list-style:none;display:flex;justify-content:space-between;align-items:center;gap:12px}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";flex:none;width:28px;height:28px;border-radius:50%;background:var(--marca-fundo);color:var(--laranja);display:grid;place-items:center;font-size:20px;line-height:1;transition:transform .3s var(--ease)}
.faq details[open] summary::after{content:"–";transform:rotate(180deg)}
.faq p{padding:0 0 16px;color:var(--tinta-2);font-size:15px;animation:sobe .45s var(--ease) both}
.faq p a{color:var(--azul);font-weight:700}
.blog-cards{display:grid;gap:14px;margin-top:26px}
.post-card{display:flex;flex-direction:column;background:var(--marca-fundo);border-radius:24px;padding:10px 10px 14px;box-shadow:var(--sombra-2);text-decoration:none;color:inherit;transition:transform .35s var(--ease),box-shadow .35s var(--ease)}
.post-card:hover{transform:translateY(-4px);box-shadow:var(--sombra)}
.post-card .foto{aspect-ratio:16/10;border-radius:16px;overflow:hidden;background:var(--gelo)}
.post-card .foto img{width:100%;height:100%;object-fit:cover;transition:transform .6s var(--ease)}
.post-card:hover .foto img{transform:scale(1.04)}
.post-card .cat{display:inline-flex;align-items:center;gap:7px;margin:14px 8px 0;font-size:11.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--laranja-escuro)}
.post-card .cat::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--laranja)}
.post-card h3{margin:8px 8px 0;font-size:19px;font-weight:800;letter-spacing:-.03em;line-height:1.12;color:var(--marca-principal-no-fundo)}
.post-card .ler{margin:auto 8px 0;padding-top:14px;font-size:14px;font-weight:800;color:var(--azul);display:flex;align-items:center;gap:6px}
.post-card .ler i{font-style:normal;transition:transform .3s var(--ease)}
.post-card:hover .ler i{transform:translateX(4px)}
.blog-cards .post-card:nth-child(2){transition-delay:.12s}
.blog-cards .post-card:nth-child(3){transition-delay:.24s}
@media (min-width:700px){.blog-cards{grid-template-columns:repeat(3,1fr);gap:18px}}
.fecho{background:var(--noite);color:var(--claro)}
.fecho .in{display:grid;gap:26px}
.fecho .fotos{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.fecho .fotos .moldura{aspect-ratio:4/5}
.fecho .fotos .moldura:nth-child(2){transition-delay:.15s}
.fecho .ctas{max-width:none}
.links-2{display:flex;flex-wrap:wrap;gap:8px 22px;margin-top:18px}
.links-2 a{color:var(--claro);font-weight:700}
@media (min-width:860px){.fecho .in{grid-template-columns:1fr 1fr;align-items:center;gap:48px}}
footer .mapa-credito{font-size:11.5px}
.ico{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.btn-l{position:relative;isolation:isolate;display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:58px;padding:14px 22px;border:0;border-radius:16px;background:var(--laranja);color:var(--tinta-btn);font-family:var(--f);font-size:17px;font-weight:700;line-height:1.2;letter-spacing:-.01em;text-align:center;text-decoration:none;cursor:pointer;overflow:hidden;box-shadow:0 14px 28px -16px rgb(150 74 0 / .75);transition:transform .2s var(--ease),box-shadow .2s var(--ease),background-color .2s}
.btn-l .ico{width:22px;height:22px;stroke-width:2;transition:transform .2s var(--ease)}
.btn-l:active{transform:scale(.99)}
@media(hover:hover){.btn-l:hover{background:color-mix(in srgb,var(--laranja) 88%,#fff);transform:translateY(-1px);box-shadow:0 18px 32px -16px rgb(150 74 0 / .8)}.btn-l:hover .ico{transform:translateX(3px)}}
.btn-wa .wa{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--marca-fundo);flex:none}
.btn-wa .wa svg{width:18px;height:18px;color:#1DA851}
.selos{display:flex;flex-wrap:wrap;gap:8px 18px;margin:24px 0 0;padding:0;list-style:none;font-size:14px;line-height:1.3;color:#DCE6F1}
.selos li{display:inline-flex;align-items:center;gap:7px}
.selos .ico{width:17px;height:17px;color:var(--mostarda);stroke-width:2.1}
.at-atende{background:var(--noite);color:var(--claro);text-align:center}
.atende-in{width:min(100%,600px);margin-inline:auto;padding-inline:16px}
.at-atende h2{color:var(--claro)}
.at-atende .lead{margin-inline:auto;color:#C9D6E6}
.at-atende .selos{justify-content:center;margin-top:20px}
.at-atende .btn-l{max-width:440px;margin-top:28px}
@media(prefers-reduced-motion:reduce){.btn-l,.btn-l .ico{transition:none}}
`;

/** Os fundos alternados, o chat e a cor da loja: o que o original não tem. */
const AJUSTES = `
.fundo-papel{background:var(--papel)}
.fundo-branco{background:var(--marca-fundo)}
.cor-f{--papel:color-mix(in srgb,var(--marca-texto) 5%,var(--marca-fundo))}
.at-atende.fundo-papel,.at-atende.fundo-branco,.fecho.fundo-papel,.fecho.fundo-branco{color:var(--tinta)}
.at-atende.fundo-papel h2,.at-atende.fundo-branco h2,.fecho.fundo-papel h2,.fecho.fundo-branco h2{color:var(--marca-principal-no-fundo)}
.at-atende.fundo-papel .lead,.at-atende.fundo-branco .lead,.fecho.fundo-papel .lead,.fecho.fundo-branco .lead,.at-atende.fundo-papel .selos,.at-atende.fundo-branco .selos{color:var(--tinta-2)}
.fecho.fundo-papel .eyebrow,.fecho.fundo-branco .eyebrow{color:var(--tinta-2)}
.fecho.fundo-papel .btn-2,.fecho.fundo-branco .btn-2{color:var(--tinta);border-color:var(--fio)}
.fecho.fundo-papel .links-2 a,.fecho.fundo-branco .links-2 a{color:var(--azul)}
.at-atende.fundo-papel .selos .ico{color:var(--laranja-escuro)}
.chat{max-width:440px;margin:28px auto 0}
.chat:empty{display:none}
.reserva[hidden]{display:none}
.in>div:first-child>.vend-t{margin-top:0}
.vend h4 a{color:inherit;text-decoration:none}
.vend-btn.zap{background:var(--zap);color:#0B3D20;box-shadow:0 5px 0 #179E4D,0 18px 30px -16px rgb(0 0 0 / .6)}
.vend .acabou{grid-column:1/-1;display:flex;align-items:center;justify-content:center;min-height:50px;margin:0;border:2px dashed color-mix(in srgb,var(--tinta) 35%,transparent);border-radius:14px;font-size:14px;font-weight:800}
.cats b,.cats small{overflow-wrap:anywhere}
.mapa .credito:empty{display:none}
.mapa.sem-foto{aspect-ratio:auto;min-height:96px}
.phone iframe{width:100%;height:100%;border:0}
.phone video,.phone iframe{position:relative;z-index:3}
.endereco .dados a.inteiro,footer a{padding:12px 0}
.links-2 a{display:inline-flex;align-items:center;min-height:44px;margin:-10px 0}
.link-mais{min-height:44px;margin:14px 0 -10px}
.videos figcaption a i{font-style:normal}
.videos figcaption a,.vend h4 a{position:relative}
.videos figcaption a::after,.vend h4 a::after{content:"";position:absolute;top:50%;right:0;left:0;height:44px;transform:translateY(-50%)}
.phone .play:focus-visible{outline-offset:-6px}
.videos figcaption b{display:block;font-size:16px;font-weight:800;color:var(--marca-principal-no-fundo)}
.faq p a{display:inline}
body:has(.barra){padding-bottom:calc(84px + env(safe-area-inset-bottom,0px))}
@media (min-width:900px){body:has(.barra){padding-bottom:0}}
.defs{position:absolute;width:0;height:0}
.cab .saco svg{stroke-width:2}
.in,.atende-in,.post-card,.vend-tag,.endereco,.recibo{overflow-wrap:anywhere}
.cor-p .selos,.cor-p .at-atende .lead,.cor-p .escuro .eyebrow,.cor-p .fatos span,.cor-p .h-hero h1 em,.cor-d .h-hero h1 em{color:var(--claro)}
.cor-d .avisos{background:var(--marca-destaque);color:var(--marca-sobre-destaque)}
.cor-d .vend-selo,.cor-d .post-card .cat{color:var(--tinta-2)}
.cor-d .recibo .av b{color:var(--tinta)}
@media (prefers-reduced-motion:reduce){:where(.anima) .rv{opacity:1;transform:none;transition:none}.avisos-trilho,.cab-gaveta,.esteira ul,.faq p,.h-hero *{animation:none}.post-card,.post-card .foto img,.mapa img,.cats a,.btn-compra,.btn-2,.phone .capa{transition:none}.post-card:hover,.cats a:hover,.btn-compra:hover,.btn-2:hover{transform:none}}
`;

export const CSS = [FONTE, RAIZ, BASE, CSS_DO_CABECALHO, AJUSTES, CSS_DO_BALAO, CSS_DA_SACOLA, CSS_DA_GAVETA_COMPLETA].join("");

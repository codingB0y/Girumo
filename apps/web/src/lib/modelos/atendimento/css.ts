/**
 * As cores da marca ficam nas variáveis do topo, com as do original como padrão. Onde o navegador tem cor relativa, os
 * azuis e o tom das etiquetas acompanham o matiz da cor que a loja escolher.
 */
import { CSS_DO_BALAO } from "../chat-na-pagina";

const CORES = `:root{--marca-principal:#173F68;--marca-destaque:#E98B2B;--marca-fundo:#FFFFFF;--marca-texto:#16304F;--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#142A44;--marca-principal-no-fundo:#173F68;
--noite:var(--marca-principal);--laranja:var(--marca-destaque);--tinta:var(--marca-texto);--tinta-btn:var(--marca-sobre-destaque);--gelo:#E9EAE4;--papel:#F6F6F2;--azul:#286AA6;--tinta-2:#4A6285;--escuro:#0C223A;--mostarda:#D7A85A;
--fio:rgb(23 63 104 / .13);--sombra-2:0 14px 40px -20px rgb(23 63 104 / .35);--f:"Lexend","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;--ease:cubic-bezier(.22,1,.36,1)}
@supports (color:oklch(from red l c h)){:root{--azul:oklch(from var(--marca-principal) .512 .116 h);--tinta-2:oklch(from var(--marca-principal) .492 .064 calc(h + 6));--escuro:oklch(from var(--marca-principal) .248 .054 h);--mostarda:oklch(from var(--marca-destaque) .759 .111 calc(h + 18))}}
`;

const FONTE =
  '@font-face{font-family:"Lexend";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/lexend/lexend-latin-wght-normal.woff2") format("woff2")}';

const REGRAS = `*{box-sizing:border-box}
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
h2{font-size:clamp(28px,4.6vw,42px);font-weight:800;letter-spacing:-.04em;line-height:1.02;color:var(--marca-principal-no-fundo);margin-top:12px}
.lead{margin-top:14px;font-size:17px;color:var(--tinta-2);max-width:60ch}
section{padding-block:52px}
@media (min-width:760px){section{padding-block:76px}
}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}
}
footer{padding:30px 0 24px;font-size:13px;color:var(--tinta-2);text-align:center}
footer p{margin:0 0 4px}
.barra{position:fixed;left:0;right:0;bottom:0;z-index:40;background:rgb(255 255 255 / .94);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-top:1px solid var(--fio);padding:10px max(16px,env(safe-area-inset-right,0px)) calc(10px + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px));transition:translate .3s var(--ease)}
.barra.off{translate:0 120%}
.barra .in{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0}
.barra .pr{line-height:1.1;min-width:0}
.barra .pr b{display:block;font-size:17px;font-weight:800;letter-spacing:-.03em;color:var(--marca-principal-no-fundo);white-space:nowrap}
.barra .pr small{font-size:12px;color:var(--tinta-2)}
.barra .pr small span{white-space:nowrap}
body:has(>.at){padding-bottom:calc(84px + env(safe-area-inset-bottom,0px))}
@media (min-width:900px){.barra{display:none}
body:has(>.at){padding-bottom:0}
}
.at ::selection{background:var(--mostarda);color:var(--tinta-btn)}
.at input{caret-color:var(--azul)}
.at h2{margin-top:0;font-size:clamp(30px,7.4vw,46px);font-weight:700;letter-spacing:-.035em;line-height:1.04}
.at .lead{margin-top:14px;font-size:17px;line-height:1.55;max-width:46ch}
.at section{padding-block:64px}
@media(min-width:760px){.at section{padding-block:96px}
}
.ico{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.btn-l{position:relative;isolation:isolate;display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:58px;padding:14px 22px;border:0;border-radius:16px;background:var(--laranja);color:var(--tinta-btn);font-family:var(--f);font-size:17px;font-weight:700;line-height:1.2;letter-spacing:-.01em;text-align:center;text-decoration:none;cursor:pointer;overflow:hidden;box-shadow:0 14px 28px -16px rgb(150 74 0 / .75);transition:transform .2s var(--ease),box-shadow .2s var(--ease),background-color .2s}
.btn-l .ico{width:22px;height:22px;stroke-width:2;transition:transform .2s var(--ease)}
.btn-l:active{transform:scale(.99)}
@media(hover:hover){.btn-l:hover{background:color-mix(in srgb,var(--laranja) 92%,#fff);transform:translateY(-1px);box-shadow:0 18px 32px -16px rgb(150 74 0 / .8)}
.btn-l:hover .ico{transform:translateX(3px)}
}
.btn-wa .wa{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#fff;flex:none}
.btn-wa .wa svg{width:18px;height:18px;color:#1DA851}
.txt-btn{padding:4px 2px;border:0;background:none;color:var(--azul);font-family:var(--f);font-size:inherit;font-weight:600;line-height:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.selos{display:flex;flex-wrap:wrap;gap:8px 18px;margin:24px 0 0;padding:0;list-style:none;font-size:14px;line-height:1.3;color:#DCE6F1}
.selos li{display:inline-flex;align-items:center;gap:7px}
.selos .ico{width:17px;height:17px;color:var(--mostarda);stroke-width:2.1}
.link{display:inline-flex;align-items:center;gap:8px;margin-top:32px;padding:4px 0;border:0;background:none;color:var(--azul);font-family:var(--f);font-size:16px;font-weight:700;line-height:1.3;text-decoration:underline;text-decoration-thickness:1.5px;text-underline-offset:6px;cursor:pointer}
.link .ico{width:18px;height:18px;stroke-width:2.1;transition:transform .2s var(--ease)}
@media(hover:hover){.link:hover{color:var(--marca-principal-no-fundo)}
.como .link:hover .ico{transform:translateX(3px)}
}
.at .at-hero{position:relative;isolation:isolate;display:flex;flex-direction:column;justify-content:flex-end;min-height:100vh;min-height:100svh;padding:0;background:var(--escuro);color:#fff;overflow:hidden}
.hero-video{position:absolute;inset:0;z-index:-1;margin:0;background:var(--escuro)}
.hero-video img{width:100%;height:100%;object-fit:cover}
.hero-video::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(to top,color-mix(in srgb,var(--escuro) 97%,transparent) 0%,color-mix(in srgb,var(--escuro) 90%,transparent) 36%,color-mix(in srgb,var(--escuro) 38%,transparent) 57%,color-mix(in srgb,var(--escuro) 0%,transparent) 70%),linear-gradient(color-mix(in srgb,var(--escuro) 62%,transparent),color-mix(in srgb,var(--escuro) 0%,transparent) 18%)}
.placa{position:absolute;right:14px;top:16px;z-index:1;display:inline-flex;align-items:center;gap:6px;margin:0;padding:7px 12px 7px 9px;border-radius:999px;background:#fff;color:var(--tinta);font-size:13px;font-weight:600;line-height:1.2;box-shadow:0 8px 20px -10px rgb(0 0 0 / .55)}
.placa .ico{width:16px;height:16px;color:var(--azul);stroke-width:2.1}
.at-hero .logo{position:absolute;top:14px;left:16px;width:auto;height:30px}
.at-hero .txt{padding:0 20px 30px}
.at-hero h1{font-size:clamp(34px,9.4vw,46px);font-weight:700;letter-spacing:-.04em;line-height:1.02;max-width:13ch}
.at-hero h1 span{display:block;font-weight:300;letter-spacing:-.035em;color:#D5E2F0}
.at-hero .lead{margin:14px 0 22px;font-size:16px;color:#C9D6E6;max-width:40ch}
.acoes-h{display:grid;gap:10px}
.at-hero .leva{display:flex;align-items:center;justify-content:center;gap:7px;margin:-1px 0 3px;font-size:13.5px;line-height:1.35;color:#C9D6E6}
.at-hero .leva .ico{width:16px;height:16px;color:var(--mostarda);stroke-width:2}
.ver{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:50px;padding:10px 18px;border:1.5px solid rgb(255 255 255 / .34);border-radius:16px;background:rgb(255 255 255 / .07);color:#fff;font-family:var(--f);font-size:15.5px;font-weight:600;line-height:1.2;cursor:pointer;transition:background-color .2s,border-color .2s}
.ver .ico{width:20px;height:20px;color:var(--mostarda)}
.ver small{font-size:13px;color:#C9D6E6;font-variant-numeric:tabular-nums}
@media(hover:hover){.ver:hover{background:rgb(255 255 255 / .14);border-color:rgb(255 255 255 / .6)}
}
@media(max-width:420px){.at-hero .btn-wa{gap:8px;padding-inline:14px;font-size:16px}
}
@media(max-width:374px){.at-hero .btn-l{padding-inline:14px;font-size:15px}
}
@media(min-width:900px){.at .at-hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,430px);align-items:end;column-gap:48px;min-height:min(800px,100vh);padding:0 max(24px,calc((100% - 1120px) / 2))}
.placa{right:max(24px,calc((100% - 1120px) / 2));top:28px}
.at-hero .txt{grid-column:1;grid-row:1;align-self:center;margin:0;padding:64px 0 88px;background:none}
.at-hero .logo{position:static;height:36px;margin-bottom:56px}
.at .at-hero-v{grid-template-columns:minmax(0,1fr) minmax(0,400px);align-items:center;gap:72px;min-height:auto;padding:64px max(24px,calc((100% - 1120px) / 2)) 80px}
.hero-video{position:relative;inset:auto;z-index:0;grid-column:2;grid-row:1;aspect-ratio:9/16;border-radius:28px;overflow:hidden;box-shadow:0 44px 80px -40px rgb(0 0 0 / .85)}
.hero-video::after{display:none}
.hero-video .placa{top:auto;right:auto;left:16px;bottom:16px}
.at-hero-v .txt{padding:0}
.at-hero h1{font-size:clamp(46px,4.8vw,64px)}
.at-hero .lead{font-size:18px}
.acoes-h{justify-items:start;gap:12px}
.at-hero .leva{margin:-2px 0 2px}
.at-hero .btn-l{width:auto;padding-inline:22px}
}
.at-fatos{list-style:none;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 18px;margin:0;padding:20px 20px 24px;border-top:1px solid rgb(255 255 255 / .1);background:var(--escuro);color:#E4EBF3;font-size:14px;font-weight:600;line-height:1.35}
.at-fatos li{display:flex;align-items:flex-start;gap:8px}
.at-fatos .ico{width:18px;height:18px;margin-top:1px;color:var(--mostarda);stroke-width:2}
@media(min-width:760px){.at-fatos{grid-template-columns:repeat(4,auto);justify-content:center;gap:14px 44px;padding:22px 24px;font-size:15px}
}
.at .videos{background:var(--papel)}
.prateleira{list-style:none;display:grid;grid-auto-flow:column;grid-auto-columns:min(64vw,260px);gap:14px;margin:28px 0 0;padding:4px 20px 10px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding-inline:20px;scrollbar-width:none}
.prateleira::-webkit-scrollbar{display:none}
.vid{min-width:0;scroll-snap-align:start}
.vid-capa{position:relative;display:block;width:100%;aspect-ratio:9/16;padding:0;border:0;border-radius:18px;overflow:hidden;background:var(--noite);cursor:pointer;box-shadow:0 18px 36px -22px rgb(23 63 104 / .75)}
.vid-capa img{width:100%;height:100%;object-fit:cover;transition:transform .6s var(--ease)}
.vid-capa::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,color-mix(in srgb,var(--escuro) 55%,transparent),color-mix(in srgb,var(--escuro) 0%,transparent) 38%)}
.vid-capa .play{position:absolute;left:50%;top:50%;z-index:1;display:grid;place-items:center;width:62px;height:62px;margin:-31px 0 0 -31px;border-radius:50%;background:#fff;color:var(--marca-principal-no-fundo);box-shadow:0 12px 24px -10px rgb(0 0 0 / .6);transition:transform .25s var(--ease)}
.vid-capa .play .ico{width:26px;height:26px;margin-left:3px}
.vid-capa .dur{position:absolute;left:12px;bottom:12px;z-index:1;padding:4px 9px;border-radius:999px;background:color-mix(in srgb,var(--escuro) 80%,transparent);color:#fff;font-size:13px;font-weight:600;line-height:1.2;font-variant-numeric:tabular-nums}
.vid-t{margin-top:12px;font-size:17px;font-weight:700;letter-spacing:-.015em;line-height:1.3;color:var(--marca-principal-no-fundo)}
.vid-s{margin-top:3px;font-size:14.5px;line-height:1.45;color:var(--tinta-2)}
@media(hover:hover){.vid-capa:hover img{transform:scale(1.04)}
.vid-capa:hover .play{transform:scale(1.07)}
}
@media(min-width:760px){.prateleira{grid-auto-flow:row;grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-columns:auto;gap:24px;width:min(100%,1040px);margin-inline:auto;overflow:visible}
}
.player{width:100%;max-width:none;height:100%;max-height:none;margin:0;padding:0;border:0;background:#06121F;color:#fff}
.player::backdrop{background:rgb(6 18 31 / .9)}
.player-in{display:flex;flex-direction:column;height:100%;padding:calc(8px + env(safe-area-inset-top,0px)) 12px calc(12px + env(safe-area-inset-bottom,0px))}
.fecha{align-self:flex-end;display:grid;place-items:center;width:44px;height:44px;border:0;border-radius:50%;background:rgb(255 255 255 / .12);color:#fff;cursor:pointer}
.fecha .ico{width:22px;height:22px;stroke-width:2}
.player-tela{position:relative;flex:1;min-height:0;margin:6px 0 12px}
.player-tela video{width:100%;height:100%;object-fit:contain;border-radius:14px;background:#000}
.player-fim{position:absolute;inset:0;display:grid;align-content:center;justify-items:center;gap:14px;padding:24px;border-radius:14px;background:color-mix(in srgb,var(--escuro) 92%,transparent);text-align:center}
.player-fim[hidden]{display:none}
.player-fim p{max-width:24ch;font-size:18px;font-weight:600;line-height:1.4}
.player-fim .btn-l{max-width:340px}
.player-fim .txt-btn{color:#fff}
.player-in>.btn-l{flex:none;align-self:center;max-width:460px}
@media(min-width:760px){.player{width:min(92vw,500px);height:min(94vh,960px);margin:auto;border-radius:22px}
}
.rota{list-style:none;margin:36px 0 0;padding:0;counter-reset:passo}
.rota li{position:relative;padding:0 0 30px 54px;counter-increment:passo}
.rota li::before{content:counter(passo);position:absolute;left:0;top:-4px;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;border:1.5px solid rgb(23 63 104 / .35);background:#fff;color:var(--marca-principal-no-fundo);font-size:15px;font-weight:700;font-variant-numeric:tabular-nums}
.rota li:first-child::before{border-color:var(--laranja);background:var(--laranja);color:var(--tinta-btn)}
.rota li::after{content:"";position:absolute;left:17.25px;top:38px;bottom:2px;width:1.5px;background:rgb(23 63 104 / .18)}
.rota li:last-child{padding-bottom:0}
.rota li:last-child::after{display:none}
.rota b{display:block;font-size:18px;font-weight:700;letter-spacing:-.02em;line-height:1.3;color:var(--marca-principal-no-fundo)}
.rota p{margin-top:4px;font-size:15.5px;line-height:1.55;color:var(--tinta-2);max-width:38ch}
@media(min-width:900px){.rota{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:28px}
.rota li{padding:58px 0 0}
.rota li::after{left:46px;right:-18px;top:17.25px;bottom:auto;width:auto;height:1.5px}
}
.at .kits{background:var(--papel)}
.grupo{margin-top:48px}
.grupo-cab{padding-bottom:14px;border-bottom:1px solid rgb(23 63 104 / .14)}
.grupo-cab h3{font-size:20px;font-weight:700;letter-spacing:-.02em;color:var(--marca-principal-no-fundo)}
.grupo-cab p{margin-top:4px;font-size:15px;line-height:1.5;color:var(--tinta-2)}
@media(min-width:760px){.grupo-cab{display:flex;align-items:baseline;justify-content:space-between;gap:32px}
.grupo-cab p{margin-top:0;max-width:48ch;text-align:right}
}
.at-kits{list-style:none;margin:20px 0 0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:28px 14px}
@media(min-width:700px){.at-kits{grid-template-columns:repeat(3,minmax(0,1fr));gap:36px 20px}
}
@media(min-width:1000px){.at-kits{grid-template-columns:repeat(4,minmax(0,1fr))}
}
.at-kit{position:relative;display:flex;flex-direction:column;min-width:0}
.at-kit .foto{position:relative;aspect-ratio:4/5;border-radius:16px;overflow:hidden;background:var(--gelo)}
.at-kit .foto img{width:100%;height:100%;object-fit:cover;transition:transform .6s var(--ease)}
.etq{position:absolute;left:10px;bottom:10px;max-width:calc(100% - 20px);padding:6px 10px 6px 17px;border-radius:8px;background:var(--mostarda);color:var(--tinta-btn);font-size:12px;font-weight:700;line-height:1.25;box-shadow:0 6px 14px -8px rgb(0 0 0 / .55)}
.etq::before{content:"";position:absolute;left:6.5px;top:50%;width:5px;height:5px;margin-top:-2.5px;border-radius:50%;background:#fff;box-shadow:inset 0 0 0 1px rgb(20 42 68 / .35)}
.at-kit .nome{margin-top:12px;font-size:16px;font-weight:700;letter-spacing:-.015em;line-height:1.25;color:var(--marca-principal-no-fundo)}
.at-kit .idades{margin-top:2px;font-size:14px;color:var(--tinta-2)}
.quero{text-decoration:none;display:inline-flex;align-items:center;gap:7px;align-self:flex-start;min-height:38px;margin-top:10px;padding:7px 14px 7px 11px;border:1.5px solid rgb(40 106 166 / .32);border-radius:999px;background:#fff;color:var(--azul);font-family:var(--f);font-size:14.5px;font-weight:700;line-height:1.35;cursor:pointer;transition:border-color .2s,color .2s}
.quero svg{flex:none;width:17px;height:17px;color:#1DA851}
.quero::after{content:"";position:absolute;inset:-8px;border-radius:22px}
.quero:focus-visible{outline:none}
.quero:focus-visible::after{outline:3px solid var(--laranja)}
@media(hover:hover){.at-kit:hover .foto img{transform:scale(1.04)}
.at-kit:hover .quero{border-color:var(--azul);color:var(--marca-principal-no-fundo)}
}
.mural{list-style:none;margin:32px 0 0;padding:0;max-width:880px;columns:1;column-gap:24px}
@media(min-width:760px){.mural{columns:2}
}
.mural li{break-inside:avoid;margin:0 0 20px}
.mural img{width:100%;height:auto;border-radius:14px;background:var(--gelo);box-shadow:0 12px 28px -20px rgb(23 63 104 / .7)}
.mural span{display:block;margin:8px 0 0 4px;font-size:13.5px;font-weight:600;color:var(--tinta-2)}
.provas .sub{margin-top:40px;font-size:20px;font-weight:700;letter-spacing:-.02em;color:var(--marca-principal-no-fundo)}
.fardos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;max-width:720px;margin-top:16px}
.fardos figure{margin:0}
.fardos img{width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:16px;background:var(--gelo)}
.fardos figcaption{margin-top:8px;font-size:14px;font-weight:600;color:var(--tinta-2)}
.at-loja .in{display:grid;gap:32px;align-items:center}
.at-loja .foto{margin:0;max-width:440px}
.at-loja .foto img{width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:20px;background:var(--noite)}
.at-loja address{margin-top:18px;font-style:normal;font-size:16.5px;line-height:1.55;color:var(--tinta-2)}
.at-loja address b{display:block;font-size:19px;font-weight:700;letter-spacing:-.01em;color:var(--marca-principal-no-fundo)}
.at-loja .link{margin-top:14px}
.garante{list-style:none;display:grid;gap:20px;max-width:46ch;margin:32px 0 0;padding:28px 0 0;border-top:1px solid var(--fio)}
.garante li{display:grid;grid-template-columns:26px 1fr;gap:14px;align-items:start}
.garante .ico{width:26px;height:26px;color:var(--azul);stroke-width:1.7}
.garante b{display:block;font-size:16.5px;font-weight:700;color:var(--marca-principal-no-fundo)}
.garante p{margin-top:2px;font-size:15px;line-height:1.5;color:var(--tinta-2)}
@media(min-width:800px){.at-loja .in{grid-template-columns:440px minmax(0,1fr);gap:72px}
}
.at .duvidas{background:var(--papel)}
.faq{max-width:780px;margin-top:28px;border-top:1px solid rgb(23 63 104 / .16)}
.faq details{border-bottom:1px solid rgb(23 63 104 / .16)}
.faq summary{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:20px 2px;list-style:none;font-size:17px;font-weight:600;line-height:1.4;color:var(--marca-principal-no-fundo);cursor:pointer}
.faq summary::-webkit-details-marker{display:none}
.faq summary .ico{width:22px;height:22px;color:var(--azul);transition:transform .3s var(--ease)}
.faq details[open] summary .ico{transform:rotate(45deg)}
.faq details p{max-width:64ch;padding:0 40px 22px 2px;font-size:16px;line-height:1.6;color:var(--tinta-2)}
.at-atende{background:var(--noite);color:var(--marca-sobre-principal);text-align:center}
.atende-in{width:min(100%,600px);margin-inline:auto;padding-inline:16px}
.at-atende h2{color:var(--marca-sobre-principal)}
.at-atende .lead{margin-inline:auto;color:#C9D6E6}
.at-atende .selos{justify-content:center;margin-top:20px}
.at-atende .btn-l{max-width:440px;margin-top:28px}
.at .barra .btn-l{width:auto;flex:none;min-height:48px;padding:10px 18px;border-radius:14px;font-size:15px;white-space:nowrap;box-shadow:none}
@media(max-width:420px){.at .barra .pr{display:none}
.at .barra .btn-l{width:100%;flex:1}
}
@media(prefers-reduced-motion:reduce){.at-kit .foto img,.vid-capa img,.btn-l,.btn-l .ico,.link .ico,.quero{transition:none}
}

.defs{position:absolute;width:0;height:0}
.quero,.ver{text-decoration:none}
.at-hero .marca{margin-bottom:12px;font-size:18px;font-weight:700;overflow-wrap:anywhere}
@media(min-width:900px){.at-hero .marca{margin-bottom:40px}}
.link,.txt-btn{position:relative}
.link::after,.txt-btn::after{content:"";position:absolute;inset:-10px -4px}
@media(prefers-reduced-motion:reduce){.barra,.vid-capa .play,.faq summary .ico,.ver{transition:none}}
.chat{max-width:440px;margin:28px auto 0}
.chat:empty{display:none}
.reserva[hidden]{display:none}
.at-loja .foto{position:relative}
.at-loja .in>div:only-child{grid-column:1/-1}
.ver-loja{position:absolute;inset:0;display:grid;place-items:end;padding:14px;border:0;border-radius:20px;background:none;color:var(--marca-principal-no-fundo);cursor:pointer}
.ver-loja[hidden]{display:none}
.at-loja .laco{border-radius:20px}
.ver-loja span{display:grid;place-items:center;width:48px;height:48px;border-radius:50%;background:#fff;box-shadow:0 12px 24px -10px rgb(0 0 0 / .6)}
.ver-loja .ico{width:22px;height:22px}
.player-tela iframe{width:100%;height:100%;border:0;border-radius:14px;background:#000}
.at-hero .capa{position:absolute;inset:0;z-index:-1;display:block;margin:0;background:var(--escuro)}
.at-hero .capa img{width:100%;height:100%;object-fit:cover}
:where(.at-hero .capa) img{object-position:50% 0}
.at-hero .capa::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(to top,color-mix(in srgb,var(--escuro) 90%,transparent) 0%,color-mix(in srgb,var(--escuro) 30%,transparent) 50%,color-mix(in srgb,var(--escuro) 22%,transparent) 100%),linear-gradient(color-mix(in srgb,var(--escuro) 50%,transparent),color-mix(in srgb,var(--escuro) 0%,transparent) 16%)}
.at-hero .capa~.txt{padding-top:72px;background:linear-gradient(color-mix(in srgb,var(--escuro) 0%,transparent),color-mix(in srgb,var(--escuro) 90%,transparent) 72px,var(--escuro) 160px)}
@media(min-width:900px){.at-hero .capa{left:auto;width:min(68%,1100px)}
.at-hero .capa::after{background:linear-gradient(90deg,var(--escuro) 0%,color-mix(in srgb,var(--escuro) 78%,transparent) 20%,color-mix(in srgb,var(--escuro) 30%,transparent) 52%,color-mix(in srgb,var(--escuro) 16%,transparent) 100%),linear-gradient(to top,var(--escuro) 0%,color-mix(in srgb,var(--escuro) 0%,transparent) 26%)}
.at-hero .capa~.txt{padding:64px 0 88px;background:none}}
`;

export const CSS = `${FONTE}${CORES}${REGRAS}${CSS_DO_BALAO}`;

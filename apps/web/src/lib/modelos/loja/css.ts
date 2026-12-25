/**
 * O CSS da página original com as cores em variáveis (os tons derivados acompanham a cor da loja onde o navegador tem cor
 * relativa). No fim, o que o original não tem: janelas de vídeo e de tamanhos, "acabou" e os ajustes para cor da loja.
 */
/** Comum às páginas da mesma família (loja e produto): variáveis, fonte, base, botão, loja física, perguntas, rodapé e vídeo. */
export const CSS_DA_BASE = `
@font-face{font-family:"Lexend";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/lexend/lexend-latin-wght-normal.woff2") format("woff2")}
:root{--marca-principal:#173F68;--marca-destaque:#E98B2B;--marca-fundo:#F6F6F2;--marca-texto:#16304F;--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#142A44;--marca-principal-no-fundo:#173F68;--azul:#286AA6;--mostarda:#D7A85A;--gelo:#E9EAE4;--kraft:#F3E3C3;--carimbo:#A9481A;--zap:#25D366;--branco:#FFFFFF;--avisos:#142A44;--laranja:var(--marca-destaque);--laranja-escuro:#B8661C;--noite:var(--marca-principal);--papel:var(--marca-fundo);--tinta:var(--marca-texto);--tinta-2:#4A6285;--tinta-btn:var(--marca-sobre-destaque);--claro:var(--marca-sobre-principal);--fio:color-mix(in srgb,var(--marca-principal) 14%,transparent);--f:"Lexend","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;--ease:cubic-bezier(.22,1,.36,1);--cab:56px}
@media (min-width:900px){:root{--cab:64px}
}
@supports (color:oklch(from red l c h)){:root{--azul:oklch(from var(--marca-principal) calc(l + .1506) calc(c*1.3813) calc(h - 2.33));--tinta-2:oklch(from var(--marca-texto) calc(l + .1861) calc(c*.9799) calc(h + 3.59));--mostarda:oklch(from var(--marca-destaque) calc(l + .0372) calc(c*.7228) calc(h + 17.95));--carimbo:oklch(from var(--marca-destaque) calc(l - .1993) calc(c*.9111) calc(h - 17.84));--laranja-escuro:oklch(from var(--marca-destaque) calc(l - .1289) calc(c*.8665) calc(h - 3.95))}
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--papel);color:var(--tinta);font:16px/1.5 var(--f);-webkit-font-smoothing:antialiased}
img,video{display:block;max-width:100%;height:auto}
a{color:inherit}
button{font:inherit;color:inherit}
:focus-visible{outline:3px solid var(--laranja);outline-offset:3px}
.in{max-width:560px;margin:0 auto;padding:0 16px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.filme{position:relative;display:block;width:100%;aspect-ratio:9/16;padding:0;border:3px solid var(--branco);border-radius:18px;overflow:hidden;background:var(--noite) center/cover no-repeat;cursor:pointer;box-shadow:0 24px 40px -18px rgb(8 22 40 / .75);text-align:left}
.filme img{width:100%;height:100%;object-fit:cover}
.filme .play{z-index:1;position:absolute;left:0;right:0;bottom:0;display:grid;justify-items:start;gap:1px;padding:48px 12px 12px;background:linear-gradient(rgb(8 22 40 / 0),rgb(8 22 40 / .88));color:#fff}
.filme .play i{display:grid;place-items:center;width:44px;height:44px;margin-bottom:8px;border-radius:50%;background:var(--laranja);color:var(--tinta-btn);font-style:normal;font-size:15px;box-shadow:0 6px 16px rgb(0 0 0 / .35);transition:transform .2s var(--ease)}
.filme:hover .play i{transform:scale(1.08)}
.filme .play b{font-size:15px;font-weight:700;line-height:1.2}
.filme .play small{font-size:12px;color:color-mix(in srgb,var(--claro) 85%,transparent)}
.selo{margin:0 0 6px;font-size:10.5px;font-weight:700;letter-spacing:.07em;line-height:1.25;text-transform:uppercase;color:var(--carimbo)}
.qtd{margin:8px 0 0;font-size:13px;font-weight:500;line-height:1.35;color:var(--tinta-2)}
.preco{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 3px;margin:0;line-height:1}
.preco small{font-size:13px;font-weight:700}
.preco b{font-size:clamp(32px,10vw,42px);font-weight:900;letter-spacing:-.045em}
.preco span{flex-basis:100%;margin-top:5px;font-size:12px;font-weight:600;color:var(--tinta-2)}
.total{margin:9px 0 0;font-size:13px;color:var(--tinta-2)}
.total b{font-weight:800;color:var(--tinta)}
.btn{display:flex;align-items:center;justify-content:center;gap:10px;min-height:58px;padding:0 20px;border-radius:14px;background:var(--laranja);color:var(--tinta-btn);font-size:18px;font-weight:800;letter-spacing:-.01em;line-height:1.15;text-align:center;text-decoration:none;box-shadow:0 6px 0 var(--laranja-escuro),0 18px 30px -12px rgb(8 22 40 / .65);transition:transform .12s var(--ease),box-shadow .12s var(--ease)}
.btn:active{transform:translateY(4px);box-shadow:0 2px 0 var(--laranja-escuro),0 10px 20px -12px rgb(8 22 40 / .65)}
.btn i{font-style:normal;font-size:20px}
.btn svg{flex:none;width:22px;height:22px}
.btn.zap{background:var(--zap);color:#0A3A1E;box-shadow:0 6px 0 #179E4D,0 18px 30px -12px rgb(8 22 40 / .65)}
.btn.zap:active{box-shadow:0 2px 0 #179E4D,0 10px 20px -12px rgb(8 22 40 / .65)}
.sec{padding:40px 0}
.olho{display:block;margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--azul)}
.sec h2{margin:0 0 8px;font-size:clamp(24px,7vw,30px);font-weight:800;line-height:1.1;letter-spacing:-.025em;text-wrap:balance}
.lead{margin:0 0 20px;font-size:15.5px;color:var(--tinta-2)}
.legenda{margin:10px 0 0;font-size:13px;color:var(--tinta-2)}
.loja{background:var(--noite);color:var(--claro)}
.loja .olho{color:var(--mostarda)}
.loja .lead{color:color-mix(in srgb,var(--claro) 86%,transparent)}
.loja-grid{display:grid;grid-template-columns:44% 1fr;gap:14px;align-items:start}
.endereco{padding:14px;border-radius:16px;background:var(--branco);color:var(--tinta);font-size:14px;line-height:1.4}
.endereco b{display:block;margin-bottom:4px;font-size:16px}
.endereco .mapa{display:inline-flex;align-items:center;gap:6px;margin-top:12px;font-weight:700;color:var(--azul);text-decoration:none}
.lista{display:grid;gap:12px;margin:22px 0 0;padding:0;list-style:none}
.lista li{display:grid;grid-template-columns:24px 1fr;gap:10px;font-size:14.5px;line-height:1.45}
.lista svg{width:22px;height:22px;color:var(--mostarda)}
.lista a{font-weight:700;color:var(--claro)}
.duvidas{background:var(--branco)}
.duvidas details{border-bottom:1px solid var(--fio)}
.duvidas summary{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 0;font-weight:700;line-height:1.35;list-style:none;cursor:pointer}
.duvidas summary::-webkit-details-marker{display:none}
.duvidas summary::after{content:"+";flex:none;font-size:24px;font-weight:400;line-height:1;color:var(--azul);transition:transform .2s var(--ease)}
.duvidas details[open] summary::after{transform:rotate(45deg)}
.duvidas p{margin:0 0 16px;color:var(--tinta-2)}
.duvidas a{font-weight:700;color:var(--azul)}
footer{padding:22px 0 calc(104px + env(safe-area-inset-bottom,0px));background:var(--noite);color:color-mix(in srgb,var(--claro) 75%,transparent);font-size:12.5px;line-height:1.5}
footer p{margin:0 0 6px}
footer a{color:var(--claro)}
/* Alvo de 44px fora da linha, sem ocupar lugar. Quebrada a linha, o vão separa os alvos. */
footer .rodape-link{display:flex;flex-wrap:wrap;row-gap:26px;white-space:pre-wrap}
footer .rodape-link a{position:relative}
footer .rodape-link a::after{content:"";position:absolute;inset:-13px 0}
.player{--claro:#fff;width:100%;max-width:520px;height:100%;max-height:100dvh;margin:auto;padding:0;border:0;background:#0B1626;color:#fff}
.player:popover-open{display:flex;flex-direction:column}
.player::backdrop{background:rgb(4 10 20 / .92)}
.player video,.player iframe{flex:1;width:100%;min-height:0;height:100%;border:0;object-fit:contain;background:#000}
.pbar{display:flex;align-items:center;gap:12px;min-height:74px;padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px))}
.pbar .pr{flex:1;min-width:0}
.pbar .pr b{display:block;font-size:16px;line-height:1.2}
.pbar .pr small{color:color-mix(in srgb,var(--claro) 80%,transparent);font-size:12.5px}
.pbar .btn{flex:none;min-height:50px;padding:0 20px;font-size:16px}
.x{position:absolute;z-index:3;top:calc(10px + env(safe-area-inset-top,0px));right:10px;width:46px;height:46px;border:0;border-radius:50%;background:rgb(0 0 0 / .6);color:#fff;font-size:20px;cursor:pointer}
@media (min-width:600px){.sec{padding:56px 0}
}
.carimbo{display:inline-block;margin:12px 0 0;padding:5px 9px;border:2px solid currentColor;border-radius:5px;color:var(--carimbo);font-size:12.5px;font-weight:800;letter-spacing:.04em;line-height:1.2;text-transform:uppercase;transform:rotate(-5deg);mix-blend-mode:multiply;animation:carimba .5s cubic-bezier(.34,1.56,.64,1) 1.2s both}
.carimbo[data-nivel="ok"]{color:var(--azul)}
.carimbo[data-nivel="zero"]{color:var(--tinta-2)}
.cartao .carimbo{margin-top:10px;padding:3px 7px;font-size:11px}
.cartao .tag{overflow:clip}
.pbar .btn.zap,.barra .btn.zap{flex:0 1 auto;min-width:0;max-width:58%;padding:0 12px;font-size:14px;line-height:1.15}
@keyframes carimba{0%{opacity:0;transform:rotate(-5deg) scale(2)}100%{opacity:1;transform:rotate(-5deg) scale(1)}}
.cor-p .carimbo,.cor-d .carimbo,.cor-f .carimbo{color:var(--tinta)}
.cor-f .carimbo{mix-blend-mode:normal}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}
}
`;

/** O cabeçalho: avisos, topo, menu e o botão da sacola. */
export const CSS_DO_CABECALHO = `
html{scroll-padding-top:var(--cab)}
.avisos{background:var(--avisos);color:var(--claro);overflow:hidden;font-size:12.5px;font-weight:600;line-height:30px;height:30px;white-space:nowrap}
.avisos-trilho{display:flex;width:max-content;animation:avisos 38s linear infinite}
.avisos-trilho span{padding:0 22px;display:inline-flex;align-items:center;gap:22px}
.avisos-trilho span::after{content:"";width:5px;height:5px;border-radius:50%;background:var(--mostarda);margin-left:22px}
@keyframes avisos{to{transform:translateX(-50%)}
}
.cab{position:sticky;top:0;z-index:40;background:var(--noite);color:var(--claro);box-shadow:0 1px 0 color-mix(in srgb,var(--claro) 8%,transparent),0 10px 24px -20px rgb(8 22 40 / .8)}
.cab-in{display:flex;align-items:center;gap:6px;width:min(100%,1120px);height:var(--cab);margin:0 auto;padding:0 10px}
.cab-logo{display:block;margin-right:auto;padding:6px}
.cab-logo img{height:30px;width:auto}
.cab-menu summary{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;list-style:none;cursor:pointer}
.cab-menu summary::-webkit-details-marker{display:none}
.cab-menu summary svg{width:26px;height:26px}
.cab-menu[open] summary{background:color-mix(in srgb,var(--claro) 14%,transparent)}
.cab-gaveta{position:absolute;left:0;right:0;top:100%;max-height:calc(100dvh - 86px);overflow-y:auto;padding:10px 16px 18px;background:var(--branco);color:var(--tinta);box-shadow:0 24px 40px -18px rgb(8 22 40 / .55);animation:cab-desce .22s var(--ease)}
@keyframes cab-desce{from{opacity:0;transform:translateY(-6px)}
}
.cab-gaveta a{display:flex;align-items:center;justify-content:space-between;min-height:48px;padding:0 4px;border-bottom:1px solid var(--fio);font-size:16px;font-weight:700;text-decoration:none;color:var(--tinta)}
.cab-gaveta .cab-forte{font-size:18px;font-weight:800;color:var(--noite)}
.cab-gaveta .cab-forte i{font-style:normal;color:var(--laranja)}
.cab-gaveta ul{margin:0;padding:2px 0 6px 14px;list-style:none;border-bottom:1px solid var(--fio)}
.cab-gaveta ul a{min-height:44px;border:0;font-size:15px;font-weight:600;color:var(--tinta-2)}
.cab-gaveta .cab-zap-largo{justify-content:center;gap:10px;margin-top:14px;border:0;border-radius:14px;background:var(--zap);color:#0B3D20}
.cab-zap-largo svg{width:22px;height:22px}
.cab-links a,.endereco .mapa{position:relative}
.cab-links a::after,.endereco .mapa::after{content:"";position:absolute;top:50%;right:0;left:0;height:44px;transform:translateY(-50%)}
.cab-links{display:none}
.cab-zap{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;color:var(--claro);text-decoration:none}
.cab-zap svg{width:24px;height:24px;color:var(--zap)}
.cab-zap span{display:none}
.cab .saco{position:relative;display:grid;place-items:center;width:44px;height:44px;margin:0;padding:0;border:0;border-radius:12px;background:color-mix(in srgb,var(--claro) 12%,transparent);color:var(--claro);cursor:pointer;text-decoration:none}
.cab .saco[hidden]{display:grid!important;visibility:hidden}
.cab .saco svg{width:24px;height:24px}
.cab .saco .gs-conta{position:absolute;top:2px;right:0;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:var(--laranja);color:var(--tinta-btn);font-size:12px;font-weight:800;line-height:20px;text-align:center}
.cab a:focus-visible,.cab summary:focus-visible,.cab button:focus-visible{outline:3px solid var(--laranja);outline-offset:2px}
@media (min-width:900px){.cab-in{gap:10px;height:64px;padding:0 20px}
.cab-menu{display:none}
.cab-logo{margin-right:18px}
.cab-logo img{height:34px}
.cab-links{display:flex;gap:4px;margin-right:auto}
.cab-links a{padding:8px 12px;border-radius:10px;color:color-mix(in srgb,var(--claro) 88%,transparent);font-size:14.5px;font-weight:700;text-decoration:none}
.cab-links a:first-child{color:var(--claro);background:color-mix(in srgb,var(--claro) 12%,transparent)}
.cab-links a:hover{color:var(--claro);background:color-mix(in srgb,var(--claro) 16%,transparent)}
.cab-zap{width:auto;gap:8px;display:inline-flex;padding:0 16px;border-radius:999px;background:var(--zap);color:#0B3D20;font-size:14px;font-weight:800}
.cab-zap svg{width:20px;height:20px;color:#0B3D20}
.cab-zap span{display:inline}
}
@media (prefers-reduced-motion:reduce){.avisos-trilho{animation:none}
.cab-gaveta{animation:none}
}
`;

export const CSS = `
${CSS_DA_BASE}
.prateleira{scroll-margin-top:8px;--furo:var(--papel)}
.sec.prateleira{padding-top:28px}
.prateleira .in{max-width:1000px}
.prateleira .lead{max-width:560px;margin-bottom:0}
.grade{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:26px 12px;margin:18px 0 0;padding:0;list-style:none}
.cartao{display:flex;flex-direction:column;min-width:0}
.cartao .filme{aspect-ratio:4/5;border:0;border-radius:16px;box-shadow:0 14px 26px -16px rgb(8 22 40 / .6)}
:where(.cartao .filme img){object-position:50% 28%}
.dur{position:absolute;left:8px;top:8px;display:inline-flex;align-items:center;gap:6px;padding:4px 9px 4px 4px;border-radius:999px;background:rgb(8 22 40 / .8);color:#fff;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums}
.dur i{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--laranja);color:var(--tinta-btn);font-size:9px;font-style:normal;transition:transform .2s var(--ease)}
.cartao .filme:hover .dur i{transform:scale(1.1)}
.fio{position:relative;z-index:1;display:block;width:2px;height:18px;margin:-4px auto -11px;border-radius:2px;background:var(--mostarda)}
.cartao .tag{position:relative;flex:1;padding:24px 11px 13px;background:var(--kraft);color:var(--tinta);clip-path:polygon(20% 0,80% 0,100% 8%,100% 100%,0 100%,0 8%);border-radius:0 0 10px 10px}
.cartao .tag::before{content:"";position:absolute;top:9px;left:50%;width:10px;height:10px;margin-left:-5px;border-radius:50%;background:var(--furo);box-shadow:inset 0 2px 3px rgb(0 0 0 / .35)}
.cartao .selo{margin:0 0 5px;font-size:11px;letter-spacing:.04em}
.cartao h3{margin:0;font-size:16.5px;font-weight:800;line-height:1.12;letter-spacing:-.015em;text-wrap:balance}
.cartao .qtd{margin:5px 0 0;font-size:12px;line-height:1.35}
.cartao .preco{margin:11px -11px 0;padding:10px 11px 0;border-top:2px dashed color-mix(in srgb,var(--tinta) 28%,transparent)}
.cartao .preco b{font-size:clamp(23px,6.6vw,30px);font-weight:900;letter-spacing:-.04em;white-space:nowrap}
.cartao .total b{white-space:nowrap}
.cartao .preco span{margin-top:4px;font-size:11.5px}
.cartao .total{margin:6px 0 0;font-size:12px}
.cartao .btn{min-height:50px;margin-top:12px;padding:0 10px;border-radius:12px;font-size:16px;gap:7px;box-shadow:0 5px 0 var(--laranja-escuro),0 14px 22px -12px rgb(8 22 40 / .55)}
.cartao .btn.zap{font-size:13.5px;line-height:1.15;box-shadow:0 5px 0 #179E4D,0 14px 22px -12px rgb(8 22 40 / .55)}
.cartao .btn svg{width:18px;height:18px}
.par-compra{display:flex;gap:7px;margin-top:12px}
.par-compra .btn{flex:1;min-width:0;margin-top:0}
.cartao .par-compra .add{position:relative;flex:none;width:50px;min-height:50px;margin:0;padding:0;border-radius:12px;background:color-mix(in srgb,var(--claro) 55%,transparent)}
.cartao .par-compra .add svg{width:22px;height:22px}
.cartao .par-compra .add i{position:absolute;right:6px;top:4px;font-style:normal;font-size:15px;font-weight:900;line-height:1}
.cartao .ver{display:flex;align-items:center;justify-content:center;min-height:44px;margin-top:4px;font-size:13.5px;font-weight:700;color:var(--azul);text-align:center;text-decoration:none}
.cartao .ver:hover{text-decoration:underline}
.loja .in,.duvidas .in{max-width:560px}
footer{padding-bottom:calc(28px + env(safe-area-inset-bottom,0px))}
.nota-preco{font-size:11.5px;color:color-mix(in srgb,var(--claro) 62%,transparent)}
@media (max-width:719px){:is(#destaque .cartao,.cartao:last-child:nth-child(odd)){grid-column:1/-1;display:grid;grid-template-columns:46% minmax(0,1fr);column-gap:12px;align-items:start}
:is(#destaque .cartao,.cartao:last-child:nth-child(odd))>:not(.filme,.ver){grid-column:2}
:is(#destaque .cartao,.cartao:last-child:nth-child(odd)) .filme{grid-row:1}
:is(#destaque .cartao,.cartao:last-child:nth-child(odd)) .ver{grid-column:1;grid-row:2;margin-top:8px}
:is(#destaque .cartao,.cartao:last-child:nth-child(odd)) .fio{display:none}
:is(#destaque .cartao,.cartao:last-child:nth-child(odd)) .tag{grid-row:1;padding-top:23px}
:is(#destaque .cartao,.cartao:last-child:nth-child(odd)) .preco{margin-top:9px;padding-top:9px;gap:3px 8px}
:is(#destaque .cartao,.cartao:last-child:nth-child(odd)) .preco span{flex-basis:auto;margin:0}
#destaque .grade{gap:18px;margin-top:12px}
}
@media (min-width:720px){.grade{grid-template-columns:repeat(3,minmax(0,1fr));gap:34px 20px}
.cartao .tag{padding:26px 14px 14px}
.cartao .preco{margin:12px -14px 0;padding:11px 14px 0}
.cartao h3{font-size:18px}
}
@media (min-width:980px){.grade{grid-template-columns:repeat(4,minmax(0,1fr))}
}
.topo-d{padding:10px 0 0;background:var(--papel)}
.b-trilho{display:flex;gap:10px;padding:0 16px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding-inline:16px;scrollbar-width:none;overscroll-behavior-x:contain}
.b-trilho::-webkit-scrollbar{display:none}
.banner{--b-fundo:var(--noite);position:relative;isolation:isolate;flex:0 0 calc(100% - 24px);display:flex;min-height:290px;border-radius:22px;overflow:hidden;scroll-snap-align:start;background:var(--b-fundo);color:var(--claro)}
.b-foto{position:absolute;z-index:-2;right:0;bottom:0;width:60%;height:74%;object-fit:cover;object-position:60% 25%}
.banner::before{content:"";position:absolute;z-index:-1;top:0;right:0;bottom:0;left:0;background:linear-gradient(90deg,var(--b-fundo) 40%,transparent 68%),linear-gradient(var(--b-fundo) 26%,transparent 54%)}
.b-txt{display:flex;flex-direction:column;align-items:flex-start;width:100%;padding:14px 16px 18px}
.banner .olho{margin:0 0 6px;font-size:11.5px}
.banner h1,.banner h2{margin:0;font-weight:900;line-height:1.04;letter-spacing:-.035em;text-wrap:balance}
.banner h1{max-width:11.5em;font-size:clamp(25px,7.4vw,30px)}
.banner h2{max-width:11em;font-size:clamp(22px,6.5vw,26px)}
.b-txt>p:not(.b-pendura){max-width:58%;margin:9px 0 14px;font-size:13.5px;font-weight:500;line-height:1.4}
.b-pendura{position:relative;margin:6px 0 12px 4px;padding-top:13px;transform:rotate(-3deg);transform-origin:50% 0;filter:drop-shadow(0 10px 12px rgb(8 22 40 / .42));animation:b-balanca 1.3s var(--ease) .15s both}
.b-pendura::before{content:"";position:absolute;z-index:1;top:-7px;left:50%;width:2px;height:30px;margin-left:-1px;border-radius:2px;background:linear-gradient(transparent,var(--mostarda) 40%)}
@keyframes b-balanca{0%{transform:rotate(8deg)}
35%{transform:rotate(-8deg)}
62%{transform:rotate(0)}
82%{transform:rotate(-4.5deg)}
100%{transform:rotate(-3deg)}
}
.b-tag{position:relative;display:grid;padding:19px 13px 8px;background:var(--kraft);color:var(--tinta);clip-path:polygon(20% 0,80% 0,100% 15%,100% 100%,0 100%,0 15%);border-radius:0 0 9px 9px}
.b-tag::before{content:"";position:absolute;top:8px;left:50%;width:9px;height:9px;margin-left:-4.5px;border-radius:50%;background:var(--b-fundo);box-shadow:inset 0 2px 3px rgb(0 0 0 / .45)}
.b-tag span{font-size:11px;font-weight:700;letter-spacing:.06em;line-height:1.25;text-transform:uppercase;color:var(--carimbo)}
.b-tag b{font-size:clamp(27px,8.2vw,34px);font-weight:900;line-height:1.08;letter-spacing:-.045em;white-space:nowrap}
.b-cta{display:inline-flex;min-height:48px;margin-top:auto;padding:0 18px;border-radius:13px;font-size:16px;box-shadow:0 5px 0 var(--laranja-escuro)}
.b-cta:active{box-shadow:0 1px 0 var(--laranja-escuro)}
.b-link{display:inline-flex;align-items:center;gap:8px;min-height:44px;margin-top:auto;padding:0 14px;border-radius:12px;background:var(--branco);color:var(--tinta);font-size:14.5px;font-weight:800;line-height:1.15;text-decoration:none}
.b-link svg{flex:none;width:20px;height:20px;color:var(--zap)}
.b-link i{font-style:normal}
.b-loja{--b-fundo:var(--azul)}
.b-loja .olho,.painel.azul .olho{color:var(--claro)}
.b-loja .b-foto{object-position:50% 40%}
.b-loja::before,.b-envio::before{background:linear-gradient(90deg,var(--b-fundo) 46%,transparent 78%),linear-gradient(var(--b-fundo) 26%,transparent 54%)}
.b-envio{--b-fundo:var(--kraft);color:var(--tinta)}
.b-envio .olho{color:var(--carimbo)}
.b-envio .b-foto{object-position:50% 70%}
.b-envio .b-link{background:var(--tinta);color:var(--branco)}
.b-pontos{display:flex;align-items:center;justify-content:center;gap:6px;height:18px}
.b-pontos i{width:6px;height:6px;border-radius:3px;background:color-mix(in srgb,var(--tinta) 25%,transparent);transition:width .25s var(--ease),background .25s var(--ease)}
.b-pontos i.on{width:20px;background:var(--laranja)}
.bolhas{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:4px;max-width:560px;margin:0 auto;padding:0 10px 4px}
.bolhas-t{margin:22px 0 8px;font-size:15px;font-weight:800;text-align:center}
.bolhas a{display:flex;flex-direction:column;align-items:center;padding:6px 2px;border-radius:14px;color:var(--tinta);text-align:center;text-decoration:none}
.bolhas img{width:58px;height:58px;margin-bottom:7px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 2px var(--papel),0 0 0 4px var(--mostarda);transition:transform .2s var(--ease)}
.bolhas a:hover img{transform:scale(1.05)}
.bolhas b{font-size:12.5px;font-weight:700;line-height:1.2;text-wrap:balance}
.bolhas small{display:none;font-size:12.5px;font-weight:500;color:var(--tinta-2)}
.bilhete{display:grid;grid-template-columns:auto 1fr;gap:12px;align-items:center;margin:14px 16px 6px;padding:8px 14px;border:1.5px dashed rgb(169 72 26 / .5);border-radius:14px;background:var(--kraft);color:var(--tinta)}
.bilhete.sem-foto{grid-template-columns:1fr}
.bilhete img{width:30px;height:auto;border-radius:4px}
.bilhete p{margin:0;min-width:0;overflow-wrap:anywhere}
.bilhete small{display:block;font-size:11px;line-height:1.3}
.bilhete b{display:block;font-size:14.5px;font-weight:800;line-height:1.3}
@media (min-width:900px){.bilhete{max-width:520px;margin:14px auto 6px}}
.sec.painel{margin:0 8px;padding:22px 0 28px;border-radius:26px;background:var(--noite);color:var(--claro);--furo:var(--noite)}
.painel.azul{background:var(--azul);--furo:var(--azul)}
.painel .in{padding:0 12px}
.painel .olho{color:var(--mostarda)}
.painel .lead{color:color-mix(in srgb,var(--claro) 88%,transparent)}
.painel .cartao .ver{color:var(--claro)}
.painel .cartao .par-compra .add{border-color:transparent;background:var(--kraft)}
.painel .cartao .filme{box-shadow:none}
.painel .cartao .btn{box-shadow:0 5px 0 var(--laranja-escuro)}
.painel .cartao .btn.zap{box-shadow:0 5px 0 #179E4D}
.cartao .selo.campeao{justify-self:start;display:inline-block;padding:3px 8px 2px;border-radius:6px;background:var(--carimbo);color:#fff}
.prova{padding:34px 0 30px;background:var(--gelo)}
.prova .in{max-width:1000px}
.prova h2{max-width:16em}
.pv-trilho{display:flex;gap:10px;max-width:1000px;margin:14px auto 0;padding:2px 16px 6px;overflow-x:auto;scroll-snap-type:x proximity;scroll-padding-inline:16px;scrollbar-width:none}
.pv-trilho::-webkit-scrollbar{display:none}
.pv-video{position:relative;flex:0 0 136px;min-height:212px;padding:0;border:0;border-radius:16px;overflow:hidden;background:var(--noite);color:var(--claro);text-align:left;cursor:pointer;scroll-snap-align:start}
.pv-video img{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover}
.pv-video i{position:absolute;left:10px;top:10px;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--laranja);color:var(--tinta-btn);font-size:12px;font-style:normal}
.pv-video span{position:absolute;left:0;right:0;bottom:0;padding:38px 10px 10px;background:linear-gradient(rgb(8 22 40 / 0),rgb(8 22 40 / .9));font-size:13px;font-weight:700;line-height:1.25}
.pv-video small{display:block;margin-top:2px;font-size:11.5px;font-weight:500;color:color-mix(in srgb,var(--claro) 86%,transparent)}
.pv-col{flex:0 0 min(80vw,330px);display:grid;gap:10px;align-content:start;scroll-snap-align:start}
.pv-col figure{margin:0;padding:9px 9px 8px;border-radius:16px;background:var(--branco);box-shadow:0 1px 0 var(--fio)}
.pv-col img{width:100%;height:auto;border-radius:10px;background:var(--gelo)}
.pv-col figcaption{display:flex;align-items:center;gap:7px;margin-top:7px;font-size:12.5px;font-weight:700;color:var(--tinta-2)}
.pv-col figcaption::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--zap)}
@media (min-width:600px){.banner{flex-basis:min(72%,440px)}
.b-pontos{display:none}
.bolhas{gap:10px}
}
@media (min-width:900px){#destaque{margin-top:26px}
.topo-d{padding-top:20px}
.b-trilho{display:grid;grid-template-columns:minmax(0,1.8fr) minmax(0,1fr);grid-template-rows:repeat(2,minmax(0,1fr));gap:14px;max-width:1000px;margin:0 auto;overflow:visible}
.banner{min-height:218px}
.b-oferta{grid-row:1/3;min-height:450px}
.b-oferta .b-foto{width:60%;height:100%;object-position:62% 30%}
.b-oferta::before{background:linear-gradient(90deg,var(--b-fundo) 43%,transparent 80%),linear-gradient(var(--b-fundo) 4%,transparent 26%)}
.b-oferta .b-txt{padding:36px 36px 40px}
.banner h1{max-width:6.4em;font-size:52px}
.b-pendura{margin:22px 0 22px 6px}
.b-tag{padding:26px 18px 12px}
.b-tag span{font-size:12px}
.b-tag b{font-size:46px}
.b-cta{min-height:56px;padding:0 24px;font-size:18px}
.b-loja .b-foto,.b-envio .b-foto{width:46%;height:100%}
.b-loja::before,.b-envio::before{background:linear-gradient(90deg,var(--b-fundo) 48%,transparent 82%)}
.banner h2{font-size:23px}
.b-txt>p:not(.b-pendura){max-width:60%;font-size:13px}
.bolhas{gap:14px;max-width:1000px;padding:18px 16px 14px}
.bolhas a{display:grid;grid-template-columns:auto 1fr;column-gap:14px;align-items:center;justify-items:start;padding:12px 16px;border-radius:18px;background:var(--branco);text-align:left;box-shadow:0 1px 0 var(--fio);transition:box-shadow .2s var(--ease)}
.bolhas a:hover{box-shadow:0 1px 0 var(--fio),0 16px 28px -22px rgb(23 63 104 / .7)}
.bolhas img{grid-row:1/3;width:56px;height:56px;margin:0}
.bolhas b{align-self:end;font-size:15px}
.bolhas small{display:block;align-self:start}
.sec.painel{max-width:1016px;margin-inline:auto;padding:40px 12px 44px}
#destaque .grade{grid-template-columns:repeat(3,minmax(0,1fr));max-width:820px}
.pv-trilho{display:grid;grid-template-columns:190px repeat(2,minmax(0,1fr));gap:14px;overflow:visible}
.pv-video{grid-row:1/3}
}
@media (min-width:1040px){.sec.painel{border-radius:30px}
}
@media (max-width:599px){.banner{min-height:166px;border-radius:18px}
.b-txt{padding:12px 14px 10px 16px}
.banner h1{max-width:8.6em;font-size:clamp(21px,5.9vw,24px)}
.b-oferta .b-foto{width:50%;height:100%}
.b-oferta .b-cta,.b-loja p,.b-envio p{display:none}
.b-pendura{margin:auto 0 2px 2px;padding-top:12px}
#destaque{padding-top:16px}
#destaque .olho{display:none}
#destaque h2{margin:0;font-size:25px}
#destaque .lead{margin-top:3px}
}
.add{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:48px;margin-top:10px;padding:0 16px;border:2px solid color-mix(in srgb,var(--tinta) 28%,transparent);border-radius:14px;background:transparent;color:var(--tinta);font-size:15.5px;font-weight:700;cursor:pointer;transition:background .2s var(--ease),border-color .2s var(--ease)}
.add:hover{border-color:var(--tinta);background:color-mix(in srgb,var(--claro) 50%,transparent)}
.add svg{flex:none;width:20px;height:20px}
.saco{position:relative;display:grid;place-items:center;width:44px;height:44px;margin-left:auto;padding:0;border:0;border-radius:12px;background:color-mix(in srgb,var(--claro) 12%,transparent);color:var(--claro);cursor:pointer}
.saco svg{width:24px;height:24px}
.saco .gs-conta{position:absolute;top:2px;right:0;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:var(--laranja);color:var(--tinta-btn);font-size:12px;font-weight:800;line-height:20px;text-align:center}
${CSS_DO_CABECALHO}
.defs{position:absolute}
.branca{background:var(--branco);--furo:var(--branco)}
.painel.ultima{margin-bottom:34px}
a.add{text-decoration:none}
button.btn{width:100%;border:0;font-family:inherit;cursor:pointer}
.pbar button.btn{width:auto}
.cartao .preco s{font-size:13px;color:var(--tinta-2)}
.cartao .total s{margin-right:4px;color:var(--tinta-2)}
.acabou{display:flex;align-items:center;justify-content:center;min-height:50px;margin:12px 0 0;border:2px dashed color-mix(in srgb,currentColor 35%,transparent);border-radius:12px;font-size:14px;font-weight:800}
div.filme{cursor:default}
.loja-grid.so{grid-template-columns:minmax(0,1fr)}
html:has(.player:popover-open),html:has(.escolha:popover-open){overflow:hidden}
.escolha{width:min(440px,calc(100vw - 24px));max-height:calc(100dvh - 32px);margin:auto;padding:16px;border:0;border-radius:20px;background:var(--branco);color:var(--tinta);overflow-y:auto}
.escolha::backdrop{background:rgb(4 10 20 / .6)}
.e-topo{display:flex;align-items:center;justify-content:space-between;gap:12px}
.e-topo h3{margin:0;font-size:18px;line-height:1.2}
.escolha .e-topo .x{position:static;flex:none;width:44px;height:44px;background:color-mix(in srgb,var(--tinta) 10%,transparent);color:var(--tinta)}
.escolha ul{margin:8px 0 0;padding:0;list-style:none}
.escolha li{display:grid;grid-template-columns:1fr auto;align-items:center;gap:0 12px;padding:12px 0;border-top:1px solid var(--fio)}
.escolha li>span{font-weight:800;text-align:right}
.escolha li s{margin-right:4px;font-weight:500;color:var(--tinta-2)}
.escolha li>.par-compra,.escolha li>.acabou{grid-column:1/-1;margin-top:10px}
.escolha .btn{min-height:48px;font-size:16px;box-shadow:0 4px 0 var(--laranja-escuro)}
.escolha .btn.zap{box-shadow:0 4px 0 #179E4D}
.escolha .par-compra .add{position:relative;flex:none;width:50px;min-height:48px;margin:0;padding:0;border-radius:12px}
.escolha .add i{position:absolute;right:6px;top:4px;font-size:15px;font-style:normal;font-weight:900;line-height:1}
.cor-p .avisos{background:var(--marca-principal)}
.cor-p .olho,.cor-p .cartao .ver,.cor-p .mapa,.cor-p .duvidas a,.cor-p .duvidas summary::after{color:var(--marca-principal-no-fundo)}
.cor-p .painel .olho,.cor-p .loja .olho,.cor-p .lista svg,.cor-p .b-oferta .olho,.cor-p .b-loja .olho,.cor-p .painel .cartao .ver{color:var(--claro)}
.cor-p .b-envio .olho{color:var(--carimbo)}
.cor-d .selo,.cor-d .cartao .selo,.cor-d .b-tag span,.cor-d .b-envio .olho{color:var(--tinta-2)}
.cor-d .cartao .selo.campeao{background:var(--marca-destaque);color:var(--marca-sobre-destaque)}
.cor-f{--kraft:var(--marca-fundo);--gelo:var(--marca-fundo);--branco:var(--marca-fundo)}
.cor-f .cartao .tag,.cor-f .b-tag,.cor-f .b-envio,.cor-f .b-link{box-shadow:inset 0 0 0 1px var(--fio)}
`.replace(/\n/g, "");

/** A gaveta da sacola (M9a) com a cara da página; entra depois do CSS dela. */
export const CSS_DA_GAVETA = `
.gs{--gs-raio:12px;--gs-linha:var(--fio);--gs-largura:420px}
.gs .gs-topo{padding:12px 16px;border:0;background:var(--noite);color:var(--claro)}
.gs-topo h2{font-size:19px;font-weight:800;letter-spacing:-.01em}
.gs .gs-topo h2{color:inherit;margin:0}
.gs .gs-fechar{width:44px;min-height:44px;border-radius:12px;background:color-mix(in srgb,var(--claro) 12%,transparent);font-size:24px}
.gs .gs-itens{padding:6px 16px 0}
.gs .gf{margin:12px 16px;padding:14px;border:0;border-radius:16px;background:var(--branco);box-shadow:0 1px 0 var(--fio)}
.gs .gf button{border:0;background:var(--azul);color:var(--claro);font-weight:800}
.gs-nome{font-size:15.5px;font-weight:800;line-height:1.25}
.gs-preco{font-weight:800;font-variant-numeric:tabular-nums}
.gs-preco s{font-weight:500;color:var(--tinta-2)}
.gs .gs-mexe button{border-width:2px;background:var(--branco);font-weight:700}
.gs .gs-mexe .gs-tirar{background:none;color:var(--tinta-2);font-size:13px;font-weight:400}
.gs-fim{padding:14px 16px 4px;box-shadow:0 -12px 24px -18px rgb(8 22 40 / .5)}
.gs-total{padding-top:8px;border-top:2px dashed color-mix(in srgb,var(--tinta) 25%,transparent);font-weight:800}
.gs .gs-pagar{min-height:58px;margin-top:12px;border-radius:14px;background:var(--laranja);color:var(--tinta-btn);font-size:18px;font-weight:800;box-shadow:0 6px 0 var(--laranja-escuro)}
.gs-rodape{padding:6px 16px calc(12px + env(safe-area-inset-bottom,0px))}
.gs .gs-continuar{display:block;width:100%;border:0;color:var(--azul);font-weight:700}
.gs .gs-nota{margin:4px 0 0;font-size:12.5px;line-height:1.45;color:var(--tinta-2);text-align:center}
.gs::backdrop{background:color-mix(in srgb,color-mix(in srgb,var(--noite) 34%,rgb(0 0 0)) 55%,transparent)}
.gs .gs-topo{height:53px}
.gs .gs-topo .gs-fechar{margin:-2px 0 -13px}
.gs .gs-itens{flex:0 1 auto}
.gs-fim{margin-top:auto}
.gs .gs-itens li{grid-template-columns:minmax(0,1fr) auto;gap:8px 12px;align-items:start;padding:14px 0}
.gs .gs-foto{display:none}
.gs .gs-nome{grid-column:1}
.gs .gs-preco{grid-column:2;grid-row:1;justify-self:end;font-size:16px}
.gs .gs-mexe{grid-column:1/-1;gap:0}
.gs .gs-mexe button{border-radius:0}
.gs .gs-mexe button[data-acao=menos]{border-right:0;border-radius:12px 0 0 12px}
.gs .gs-mexe button[data-acao=mais]{border-left:0;border-radius:0 12px 12px 0}
.gs .gs-n{display:flex;align-items:center;justify-content:center;min-width:28px;height:44px;border:solid var(--fio);border-width:2px 0;background:var(--branco);font-weight:800}
.gs .gs-mexe .gs-tirar{border-radius:0}
.cor-p .gs .gs-continuar{color:var(--marca-principal-no-fundo)}
`.replace(/\n/g, "");

/** O visual do quiz. As seis cores da marca no topo; o resto deriva delas ou é neutro. */
export const CSS = `:root{--marca-principal:#286AA6;--marca-destaque:#E98B2B;--marca-fundo:#F6F6F2;--marca-texto:#16304F;--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#142A44;
--m-azul:var(--marca-principal);--m-ardosia:#5D799E;--m-mostarda:#D7A85A;--azul:var(--marca-principal);--noite:#173F68;--laranja:var(--marca-destaque);--laranja-2:#F4A04A;--tinta-btn:var(--marca-sobre-destaque);
--ceu:#EEF1F5;--ceu-2:#D3DCE7;--verde:#25A35A;--tinta:var(--marca-texto);--tinta-2:#4A6285;--papel:var(--marca-fundo);--claro:#C9D5E3;
--mostarda-claro:#F6E8CC;--erro:#B42318;
--f:"Lexend","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;--ease:cubic-bezier(.16,1,.3,1);--borda:max(16px,env(safe-area-inset-left,0px));
--ok:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 12.5l4.2 4L19 7' fill='none' stroke='%23fff' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")}
@supports (color:rgb(from red r g b)){:root{--noite:rgb(from var(--marca-principal) calc(r - 17) calc(g - 43) calc(b - 62));--laranja-2:rgb(from var(--marca-destaque) calc(r + 11) calc(g + 21) calc(b + 31));--tinta-2:rgb(from var(--marca-texto) calc(r + 52) calc(g + 50) calc(b + 54))}}
@font-face{font-family:"Lexend";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/bio/lexend/lexend-latin.woff2") format("woff2")}
*{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;padding:0;background:var(--papel);color:var(--tinta);font-family:var(--f);font-size:16px;line-height:1.5;-webkit-font-smoothing:antialiased}
body.com-barra{padding-bottom:calc(84px + env(safe-area-inset-bottom,0px))}
body:has(dialog[open]){overflow:hidden}
img{max-width:100%;display:block;height:auto}
h1,h2,h3,p{margin:0}
h1,h2,h3{text-wrap:balance}
p{text-wrap:pretty}
button{font:inherit;color:inherit}
:focus-visible{outline:3px solid var(--laranja);outline-offset:3px}
[tabindex="-1"]:focus{outline:none}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.col{width:min(100%,560px);margin:0 auto;padding-inline:var(--borda)}
.topo{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--marca-fundo) 94%,transparent);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.topo .col{display:grid;grid-template-columns:48px 1fr 48px;align-items:center;height:52px}
.voltar{width:44px;height:44px;border:0;background:none;border-radius:12px;display:grid;place-items:center;cursor:pointer;color:var(--noite)}
.voltar:disabled{visibility:hidden}
.voltar svg{width:24px;height:24px}
.marca{justify-self:center;width:96px}
.passo-n{justify-self:end;font-size:12.5px;font-weight:700;color:var(--tinta-2);font-variant-numeric:tabular-nums;white-space:nowrap}
.prog{height:5px;background:var(--ceu-2)}
.prog i{display:block;height:100%;width:0;border-radius:0 3px 3px 0;background:linear-gradient(90deg,var(--laranja-2),var(--laranja));transition:width .5s var(--ease)}
main{padding-block:18px 40px;min-height:calc(100vh - 57px);min-height:calc(100svh - 57px)}
.passo{animation:entra .42s var(--ease) both}
.volta .passo{animation-name:volta}
@keyframes entra{from{opacity:0;transform:translateX(20px)}to{opacity:1;transform:none}}
@keyframes volta{from{opacity:0;transform:translateX(-20px)}to{opacity:1;transform:none}}
h1{font-size:clamp(27px,7.4vw,40px);font-weight:900;letter-spacing:-.035em;line-height:1.05;margin-top:4px}
.lead{font-size:15.5px;color:var(--tinta-2);margin-top:10px}
.quem{display:flex;align-items:center;gap:10px;margin-top:12px;font-size:12.5px;line-height:1.3;color:var(--tinta-2)}
.quem img{width:38px;height:38px;border-radius:50%;object-fit:cover;flex:none;border:2px solid #fff;box-shadow:0 2px 8px rgb(0 0 0 / .16)}
.quem b{display:block;color:var(--tinta);font-size:13.5px}
.pergunta{font-size:clamp(22px,6.2vw,30px);font-weight:800;letter-spacing:-.03em;line-height:1.14}
.capa+.pergunta{margin-top:18px;padding-top:16px;border-top:2px dashed var(--ceu-2);font-size:clamp(20px,5.6vw,26px)}
.dica{font-size:14px;color:var(--tinta-2);margin-top:6px}
.ops{display:grid;gap:10px;margin-top:14px}
.op{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;text-align:left;background:#fff;border:2px solid var(--noite);border-radius:16px;padding:11px 14px 11px 16px;box-shadow:4px 4px 0 var(--m-azul);cursor:pointer;-webkit-tap-highlight-color:transparent;transition:translate .16s var(--ease),box-shadow .16s var(--ease),background-color .16s}
.op b{display:block;font-size:16.5px;font-weight:700;line-height:1.25}
.op small{display:block;font-size:13px;color:var(--tinta-2);margin-top:2px;line-height:1.3}
.op::after{content:"";margin-left:auto;flex:none;width:24px;height:24px;border-radius:50%;border:2px solid var(--ceu-2);background:#fff center/15px no-repeat;transition:background-color .16s,border-color .16s}
.op:active{translate:2px 2px;box-shadow:2px 2px 0 var(--m-azul)}
.op[aria-pressed="true"]{background:var(--noite);color:#fff;box-shadow:4px 4px 0 var(--laranja)}
.op[aria-pressed="true"] small{color:var(--claro)}
.op[aria-pressed="true"]::after{border-color:var(--laranja);background-color:var(--laranja);background-image:var(--ok)}
@media (hover:hover){.op:hover{translate:0 -2px;box-shadow:4px 6px 0 var(--m-azul)}}
.ops.faixas{grid-template-columns:repeat(2,minmax(0,1fr))}
.ops.faixas .op{padding:10px 12px 10px 14px}
.ops.faixas .op b{font-size:16px}
.ops.faixas .op::after{display:none}
.ops.faixas .op:last-child{grid-column:1/-1}
.sob{display:block;font-size:13px;color:var(--tinta-2);margin-top:14px;text-align:center}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;font-family:var(--f);font-weight:800;font-size:16.5px;line-height:1.2;text-align:center;color:var(--tinta-btn);background:linear-gradient(180deg,var(--laranja-2),var(--laranja));border:0;border-radius:999px;padding:17px 24px;min-height:56px;cursor:pointer;text-decoration:none;box-shadow:0 6px 16px rgb(0 0 0 / .16);transition:translate .2s var(--ease),box-shadow .2s}
.btn:active{translate:0 2px}
.btn:disabled{opacity:.7;cursor:progress}
.btn svg{width:20px;height:20px;flex:none}
.btn.linha{background:#fff;color:var(--tinta);border:2px solid var(--noite);box-shadow:none}
.btn .wpp{width:26px;height:26px;border-radius:50%;background:var(--verde);display:grid;place-items:center;flex:none}
.btn .wpp svg{width:15px;height:15px}
.link{background:none;border:0;padding:0;color:var(--azul);font-weight:800;text-decoration:underline;text-underline-offset:3px;cursor:pointer;font-size:inherit}
button.link{min-height:44px;padding-block:10px}
.meio .pergunta{margin-top:18px}
.meio .lead{font-size:16px}
.seguir{margin-top:22px}
.com-escada{display:flex;flex-direction:column}
.com-escada .escada{order:-1}
.escada{list-style:none;padding:0;margin:4px 0 0;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px;align-items:end}
.escada li{background:#fff;border:2px solid var(--noite);border-radius:14px;padding:10px 8px;box-shadow:4px 4px 0 var(--m-azul);text-align:center}
.escada li:nth-child(2){padding-top:24px;background:var(--noite);color:#fff;box-shadow:4px 4px 0 var(--laranja)}
.escada li:nth-child(3){padding-top:38px;background:var(--mostarda-claro);box-shadow:4px 4px 0 var(--m-mostarda)}
.escada small{display:block;font-size:11px;font-weight:700;line-height:1.2;overflow-wrap:anywhere}
.escada b{display:block;font-size:26px;font-weight:900;letter-spacing:-.04em;line-height:1.1;margin-top:4px}
.escada span{display:block;font-size:12.5px;font-weight:800;margin-top:4px}
.captura input[type=tel]{width:100%;font:600 20px/1.2 var(--f);color:var(--tinta);padding:16px 18px;border:2px solid var(--noite);border-radius:14px;background:#fff;margin-top:18px}
.captura input[aria-invalid=true]{border-color:var(--erro)}
.erro{min-height:22px;color:var(--erro);font-size:14px;font-weight:600;margin-top:8px}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.captura .btn{margin-top:6px}
.analise{text-align:center;padding-top:36px}
.roda{width:58px;height:58px;margin:0 auto 22px;border-radius:50%;border:5px solid var(--ceu-2);border-top-color:var(--laranja);animation:gira .9s linear infinite}
@keyframes gira{to{transform:rotate(360deg)}}
.checks{list-style:none;padding:0;margin:24px auto 0;display:grid;gap:14px;max-width:360px;text-align:left}
.checks li{display:flex;gap:12px;align-items:center;font-weight:600;opacity:.28;transition:opacity .35s}
.checks li.ok{opacity:1}
.checks li::before{content:"";flex:none;width:26px;height:26px;border-radius:50%;background:var(--ceu-2) center/15px no-repeat}
.checks li.ok::before{background-color:var(--m-azul);background-image:var(--ok)}
.selo-perfil{display:inline-flex;align-items:center;gap:6px;background:var(--mostarda-claro);border:2px solid var(--noite);border-radius:999px;padding:6px 14px;font-size:13px;font-weight:600}
.selo-perfil b{font-weight:900}
.resultado .pergunta{margin-top:12px}
.espelho{font-size:15px;color:var(--tinta-2);margin-top:8px}
.kit-card{display:grid;grid-template-columns:40% 1fr;gap:14px;align-items:start;margin-top:18px;background:var(--noite);color:#fff;border-radius:22px;padding:14px;box-shadow:6px 6px 0 var(--laranja)}
.thumb{position:relative;display:block;width:100%;border:0;padding:0;border-radius:14px;overflow:hidden;aspect-ratio:4/5;background:#0d2440}
.thumb img{width:100%;height:100%;object-fit:cover}
button.thumb{aspect-ratio:9/16;cursor:pointer}
.play{position:absolute;left:8px;right:8px;bottom:8px;display:flex;align-items:center;gap:6px;background:rgb(255 255 255 / .94);color:var(--tinta);border-radius:999px;padding:5px 8px;font-size:11.5px;font-weight:700;line-height:1.2}
.play i{font-style:normal;flex:none;width:22px;height:22px;border-radius:50%;background:var(--laranja);display:grid;place-items:center;font-size:10px;color:var(--tinta-btn)}
.qtd{font-size:13.5px;color:var(--claro);line-height:1.3}
.qtd b{color:#fff;font-size:15px}
.preco{margin-top:10px;font-size:clamp(28px,8vw,36px);font-weight:900;letter-spacing:-.03em;line-height:1}
.preco small{display:block;font-size:13px;font-weight:600;letter-spacing:0;color:var(--claro);margin-top:4px}
.total{margin-top:10px;font-size:13.5px;color:var(--claro)}
.total b{font-size:19px;color:#fff}
.grade{margin-top:12px;font-size:12px;line-height:1.3;color:var(--claro);background:rgb(255 255 255 / .1);border-radius:10px;padding:8px 10px}
.grade b{display:block;font-size:14px;color:var(--m-mostarda)}
.eco{margin-top:8px;font-size:12.5px;font-weight:700;color:var(--m-mostarda)}
.eco:empty{display:none}
.comprar{margin-top:18px;font-size:16px;padding-inline:18px}
.pagamentos{font-size:13px;color:var(--tinta-2);margin-top:14px;text-align:center}
.varios .comprar{margin-top:10px}
.porque{list-style:none;padding:0;margin:22px 0 0;display:grid;gap:12px}
.porque li{display:flex;gap:10px;font-size:15px;line-height:1.45}
.porque li::before{content:"";flex:none;width:22px;height:22px;margin-top:1px;border-radius:50%;background:var(--m-azul) var(--ok) center/13px no-repeat}
.caixa{margin-top:18px;border-radius:16px;padding:14px 16px;font-size:14.5px;line-height:1.45}
.outro{background:#fff;border:2px dashed var(--m-ardosia)}
.outro .link{display:inline-block;margin-top:6px}
.entrega{display:flex;gap:12px;align-items:flex-start;background:var(--ceu)}
.entrega svg{flex:none;width:26px;height:26px;color:var(--azul)}
.bloco{margin-top:36px}
.bloco h3{font-size:22px;font-weight:900;letter-spacing:-.02em;line-height:1.15}
.bloco>p{font-size:15px;color:var(--tinta-2);margin-top:8px}
.fardos{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;margin:14px calc(-1 * var(--borda)) 0;padding:0 var(--borda) 6px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.fardos::-webkit-scrollbar{display:none}
.fardos figure{margin:0;flex:0 0 60%;scroll-snap-align:start}
.fardos img{border-radius:14px;aspect-ratio:4/5;object-fit:cover;width:100%}
.fardos figcaption{font-size:12.5px;color:var(--tinta-2);margin-top:6px}
.recebeu{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px}
.recebeu img{border-radius:10px;width:100%;aspect-ratio:4/5;object-fit:cover}
.ver-cliente{margin-top:14px}
.nota{font-size:12.5px;color:var(--tinta-2);margin-top:10px}
.loja{display:grid;grid-template-columns:76px 1fr;gap:14px;align-items:start;margin-top:14px;background:#fff;border:2px solid var(--noite);border-radius:18px;padding:14px;box-shadow:4px 4px 0 var(--m-azul)}
.loja img{width:76px;height:76px;border-radius:50%;object-fit:cover}
.loja p{font-size:14px;line-height:1.45;color:var(--tinta-2)}
.loja p b{color:var(--tinta)}
.loja .link{margin-top:8px;display:inline-block;font-size:14px;text-align:left}
.passos{list-style:none;counter-reset:p;padding:0;margin:14px 0 0;display:grid;gap:14px}
.passos li{counter-increment:p;display:grid;grid-template-columns:34px 1fr;gap:12px;font-size:14.5px;color:var(--tinta-2)}
.passos li::before{content:counter(p);width:34px;height:34px;border-radius:50%;background:var(--noite);color:#fff;display:grid;place-items:center;font-weight:800}
.passos b{display:block;color:var(--tinta);font-size:15.5px}
.fecho{margin-top:36px;background:var(--m-azul);color:#fff;border-radius:22px;padding:22px 18px;text-align:center}
.fecho h3{font-size:22px;font-weight:900;letter-spacing:-.02em;line-height:1.15}
.fecho p{margin-top:6px;font-size:14.5px;color:#E7EEF7}
.fecho .btn{margin-top:14px;box-shadow:none}
.fecho .linha{border-color:#fff}
.indica{margin-top:26px;text-align:center;font-size:14.5px;color:var(--tinta-2)}
.indica .btn{margin-top:10px}
.refazer{display:block;margin:26px auto 0;font-size:14px}
footer{padding:28px 0 34px;font-size:12.5px;color:var(--tinta-2);text-align:center;line-height:1.6}
footer a{color:var(--tinta-2)}
.barra{position:fixed;left:0;right:0;bottom:0;z-index:30;background:#fff;border-top:1px solid var(--ceu-2);box-shadow:0 -6px 18px rgb(0 0 0 / .08);padding:10px 0 calc(10px + env(safe-area-inset-bottom,0px));transform:translateY(110%);transition:transform .3s var(--ease)}
.barra.on{transform:none}
.barra .col{display:flex;align-items:center;gap:12px}
.barra .pr{min-width:0;flex:1;font-size:12.5px;line-height:1.25;color:var(--tinta-2)}
.barra .pr b{display:block;font-size:15px;color:var(--tinta);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.barra .btn{width:auto;flex:none;padding:14px 22px;min-height:50px;font-size:15.5px}
dialog.player{padding:0;border:0;background:transparent;max-width:min(420px,94vw);width:100%}
dialog.player::backdrop{background:rgb(9 20 36 / .82)}
.player .box{background:#fff;border-radius:20px;overflow:hidden}
.player .cab{display:flex;align-items:center;gap:10px;padding:10px 12px}
.player .cab div{flex:1;min-width:0;line-height:1.25}
.player .cab b{display:block;font-size:15px}
.player .cab span{font-size:12.5px;color:var(--tinta-2)}
.player .fechar{width:44px;height:44px;border:0;border-radius:50%;background:var(--ceu);cursor:pointer;font-size:18px}
.player video{display:block;width:100%;max-height:72vh;background:#000;aspect-ratio:9/16}
.player .btn{border-radius:0;box-shadow:none}
.print{margin:16px 0 0}
.print img{width:100%;border-radius:14px;border:1px solid var(--ceu-2);background:#E5DDD5}
.print figcaption,.depo figcaption{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:13px;font-weight:700;color:var(--tinta-2);line-height:1.3}
.print figcaption::before,.depo figcaption>span::before{content:"";flex:none;display:inline-block;width:16px;height:16px;margin-right:7px;vertical-align:-3px;border-radius:50%;background:var(--verde) var(--ok) center/10px no-repeat}
.print figcaption::before{margin-right:0}
.depos{display:grid;gap:12px;margin-top:20px}
.depo{margin:0;background:#fff;border:2px solid var(--noite);border-radius:18px;padding:14px 14px 12px;box-shadow:4px 4px 0 var(--m-azul)}
.depo blockquote{margin:0;font-size:16px;font-weight:700;line-height:1.38}
.depo figcaption{justify-content:space-between;margin-top:10px}
.mini{flex:none;width:56px;height:70px;padding:0;border:1px solid var(--ceu-2);border-radius:10px;overflow:hidden;background:#E5DDD5;cursor:pointer}
.mini img{width:100%;height:100%;object-fit:cover;object-position:top}
.diag{background:var(--mostarda-claro);border:2px solid var(--m-mostarda)}
.diag span{display:block;margin-top:2px}
.fala{margin-top:12px;font-size:15px;font-weight:700;line-height:1.4}
.fala small{display:block;font-size:12.5px;font-weight:600;color:var(--tinta-2);margin-top:2px}
details.mais{margin-top:14px}
details.mais summary{display:flex;align-items:center;justify-content:center;min-height:48px;border:2px solid var(--noite);border-radius:999px;font-weight:800;font-size:15px;cursor:pointer;list-style:none;background:#fff}
details.mais summary::-webkit-details-marker{display:none}
details.mais[open] summary{display:none}
.provas{display:grid;gap:14px}
.provas figure{margin:0}
.provas img{width:100%;border-radius:12px;border:1px solid var(--ceu-2);background:#E5DDD5}
.provas figcaption{font-size:12.5px;font-weight:700;color:var(--tinta-2);margin-top:6px}
.zap-fala{margin-top:16px;font-size:14px;color:var(--tinta-2);text-align:center}
.zap-fala b{color:var(--tinta)}
.sucesso{font-weight:700;color:#fff}
.fecho .pagamentos{color:#E7EEF7}
.fecho .video-1a{margin-top:10px;font-size:13px;color:#E7EEF7}
dialog.ver-print{padding:0;border:0;background:transparent;max-width:min(440px,94vw);width:100%}
dialog.ver-print::backdrop{background:rgb(9 20 36 / .82)}
.ver-print .box{position:relative;background:#E5DDD5;border-radius:18px;overflow:hidden}
.ver-print img{width:100%;max-height:82vh;object-fit:contain}
.ver-print .fechar{position:absolute;top:8px;right:8px;width:44px;height:44px;border:0;border-radius:50%;background:#fff;cursor:pointer;font-size:18px;box-shadow:0 2px 8px rgb(0 0 0 / .2)}
@media (max-height:700px){
  main{padding-top:12px}
  .capa+.pergunta{margin-top:14px;padding-top:12px}
  .quem{margin-top:10px}
  .op{min-height:56px;padding-block:9px}
}
@media (min-width:760px){
  main{padding-block:36px 56px}
  .kit-card{grid-template-columns:190px 1fr;padding:18px;gap:20px}
  .fardos figure{flex-basis:40%}
  .barra{display:none}
  body.com-barra{padding-bottom:0}
}
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}
}
.marca b,b.marca{display:block;text-align:center;font-size:15px;line-height:1.15}
.defs{position:absolute}
.semjs{padding-block:32px;text-align:center}
.semjs .btn{margin-top:16px}
.player iframe{display:block;width:100%;aspect-ratio:9/16;max-height:72vh;border:0;background:#000}`;

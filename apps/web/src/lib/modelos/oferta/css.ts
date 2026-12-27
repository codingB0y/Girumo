/** O CSS da oferta: os tons fixos são o desenho; as quatro cores da marca entram pelas variáveis `--marca-*`. */
import { CSS_DA_SACOLA } from "../sacola/css";

export const CSS =
  "@font-face{font-family:\"Lexend\";font-style:normal;font-weight:100 900;font-display:swap;src:url(\"/fonts/bio/lexend/lexend-latin.woff2\") format(\"woff2\")}" +
  ":root{--marca-principal:#286AA6;--marca-destaque:#E98B2B;--marca-fundo:#FFFFFF;--marca-texto:#16304F;--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#142A44;--marca-principal-no-fundo:#286AA6}" +
  ":root,.pg{--m-azul:var(--marca-principal);--m-laranja:var(--marca-destaque);--m-mostarda:#D7A85A;--m-gelo:#E9EAE4;--azul:var(--m-azul);--noite:#173F68;--amarelo:var(--m-mostarda);--laranja:var(--m-laranja);--laranja-2:#F4A04A;--tinta-btn:var(--marca-sobre-destaque);--ceu:#EEF1F5;--ceu-2:#D3DCE7;--verde:#25A35A;--verde-2:#E4EDF7;--vermelho:#B4561A;--tinta:var(--marca-texto);--tinta-2:#4A6285;--papel:#F6F6F2;--claro:#C9D5E3;--mostarda-claro:#F6E8CC;--f:\"Lexend\",\"Segoe UI\",system-ui,-apple-system,Roboto,Arial,sans-serif;--ease:cubic-bezier(.16,1,.3,1)}" +
  "*{box-sizing:border-box}" +
  "html{scroll-behavior:smooth}" +
  "body{margin:0;background:var(--marca-fundo);color:var(--tinta);font-family:var(--f);font-size:16px;line-height:1.5;-webkit-font-smoothing:antialiased;padding-bottom:calc(84px + env(safe-area-inset-bottom,0px))}" +
  "body:has(dialog[open]){overflow:hidden}" +
  "img{max-width:100%;display:block;height:auto}" +
  "h1,h2,h3,p{margin:0}" +
  "h1,h2,h3{text-wrap:balance}" +
  "p{text-wrap:pretty}" +
  ":focus-visible{outline:3px solid var(--laranja);outline-offset:3px}" +
  ".in{width:min(100%,1080px);margin:0 auto;padding-inline:20px}" +
  ".sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}" +
  ".eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--marca-principal-no-fundo)}" +
  ".eyebrow::before{content:\"\";width:18px;height:3px;border-radius:2px;background:var(--amarelo)}" +
  "h2{font-size:clamp(26px,4.6vw,36px);font-weight:900;letter-spacing:-.03em;line-height:1.08}" +
  ".lead{font-size:17px;color:var(--tinta-2);max-width:62ch}" +
  "section{padding-block:44px}" +
  "@media (min-width:760px){section{padding-block:64px}" +
  "}" +
  ".hero .logo,.hero h1,.mini-prova,.quem{animation:sobe .9s var(--ease) both}" +
  ".hero h1{animation-delay:.05s}" +
  ".quem{animation-delay:.2s}" +
  "@keyframes sobe{from{opacity:0;transform:translateY(24px)}" +
  "to{opacity:1;transform:none}" +
  "}" +
  // Só com script (`anima`), e com o peso de uma classe só, para não passar por cima do que é da caixa.
  ":where(.anima) .rv{opacity:0;transform:translateY(22px);transition:opacity .8s var(--ease),transform .8s var(--ease)}" +
  ":where(.anima) .rv.visto,:where(.anima) .rv:focus-within{opacity:1;transform:none}" +
  ".fichas .rv:nth-child(2){transition-delay:.1s}.fichas .rv:nth-child(3){transition-delay:.2s}" +
  "@media print{:where(.anima) .rv{opacity:1;transform:none}}" +
  ".btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;font-family:var(--f);font-weight:800;font-size:16px;color:var(--tinta-btn);background:linear-gradient(180deg,var(--laranja-2),var(--laranja));border:0;border-radius:999px;padding:18px 30px;cursor:pointer;text-decoration:none;box-shadow:0 10px 26px rgb(233 139 43 / .38);transition:translate .25s var(--ease),box-shadow .25s}" +
  ".btn:hover{translate:0 -2px;box-shadow:0 14px 30px rgb(233 139 43 / .5)}" +
  ".btn:disabled{opacity:.7;cursor:progress;translate:none}" +
  ".btn .wpp{width:24px;height:24px;border-radius:50%;background:var(--verde);display:grid;place-items:center;flex:none}" +
  ".btn .wpp svg{width:15px;height:15px}" +
  ".btn .cad{background:var(--tinta-btn)}" +
  ".fala{color:var(--marca-principal-no-fundo);font-weight:800;text-decoration:underline;text-underline-offset:3px}" +
  ".fecho .fala{color:var(--marca-sobre-principal)}" +
  ".faixa{background:var(--m-azul);color:var(--marca-sobre-principal);font-size:13px;font-weight:600}" +
  ".faixa .in{display:flex;gap:22px;align-items:center;padding-block:9px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}" +
  ".faixa .in::-webkit-scrollbar{display:none}" +
  "@media (min-width:760px){.faixa .in{justify-content:center;overflow:visible;flex-wrap:wrap;gap:6px 22px}" +
  "}" +
  ".faixa span{display:inline-flex;align-items:center;gap:7px;white-space:nowrap}" +
  ".faixa i{width:7px;height:7px;border-radius:50%;background:var(--amarelo)}" +
  ".barra .pr small b{display:block;color:var(--vermelho);font-weight:800;font-size:13px;font-variant-numeric:tabular-nums}" +
  ".hero{padding-block:26px 36px;background:radial-gradient(90% 60% at 100% 0%,#F3E2C2,transparent 70%),var(--papel)}" +
  ".hero .in{display:grid;gap:26px}" +
  ".hero .logo img{width:132px}" +
  ".hero h1{font-size:clamp(31px,5.8vw,46px);font-weight:900;letter-spacing:-.04em;line-height:1.02;margin-top:16px}" +
  ".hero h1 b{display:block;color:var(--marca-principal-no-fundo);font-size:clamp(18px,3.4vw,24px);font-weight:700;letter-spacing:-.02em;line-height:1.25;margin-top:10px}" +
  ".quem{display:flex;align-items:center;gap:12px;margin-top:18px;font-size:14px;line-height:1.3;max-width:52ch}" +
  ".quem img{width:52px;height:52px;border-radius:50%;object-fit:cover;flex:none;border:2px solid #fff;box-shadow:0 2px 8px oklch(0 0 0 / .18)}" +
  ".quem b{display:block;font-size:15px}" +
  "@media (min-width:860px){.hero{padding-block:40px 56px}" +
  ".hero .in{grid-template-columns:1.1fr .9fr;align-items:center;gap:56px}" +
  "}" +
  ".fichas{display:grid;gap:18px;margin-top:24px}" +
  ".ficha{position:relative;background:#fff;border:2px solid var(--noite);border-radius:22px;box-shadow:6px 6px 0 var(--m-azul);padding:16px;scroll-margin-top:16px}" +
  ".ficha .top{display:grid;gap:14px;align-items:start}" +
  ".ficha.k1 .tag{background:var(--m-gelo)}" +
  ".ficha.k2{background:var(--noite);color:#fff;border-color:var(--noite);box-shadow:6px 6px 0 var(--laranja)}" +
  ".ficha.k2 .para,.ficha.k2 .qtd,.ficha.k2 .total{color:var(--claro)}" +
  ".ficha.k2 .qtd b,.ficha.k2 .total b,.ficha.k2 .preco .p{color:#fff}" +
  ".ficha.k2 .eco{background:oklch(1 0 0 / .1);color:var(--amarelo)}" +
  ".ficha.k2 .eco small{color:var(--claro)}" +
  ".ficha .selo{position:absolute;right:-6px;top:-13px;rotate:4deg;background:var(--laranja);color:var(--tinta-btn);font-size:11px;font-weight:900;letter-spacing:.12em;text-transform:uppercase;border-radius:8px;padding:7px 11px;box-shadow:4px 4px 0 var(--m-azul)}" +
  ".ficha.k3{background:var(--mostarda-claro);box-shadow:6px 6px 0 var(--m-mostarda)}" +
  ".ficha.k3 .preco .p{color:var(--vermelho)}" +
  ".ficha.k3 .eco{background:#fff}" +
  ".thumb{position:relative;display:block;width:100%;aspect-ratio:9/16;max-height:72vh;border-radius:16px;overflow:hidden;background:var(--ceu);border:0;padding:0;cursor:pointer;font-family:var(--f)}" +
  ".thumb img{width:100%;height:100%;object-fit:cover}" +
  ".thumb.foto{cursor:default;aspect-ratio:4/5}" +
  ".thumb .play{position:absolute;inset:0;display:grid;place-items:center;background:linear-gradient(180deg,transparent 45%,oklch(0 0 0 / .6))}" +
  ".thumb .play i{width:60px;height:60px;border-radius:50%;background:var(--amarelo);display:grid;place-items:center;font-style:normal;font-size:22px;color:var(--noite);box-shadow:0 6px 16px oklch(0 0 0 / .35);padding-left:4px;transition:transform .3s var(--ease)}" +
  ".thumb:hover .play i{transform:scale(1.08)}" +
  ".thumb .play span{position:absolute;left:12px;right:12px;bottom:14px;color:#fff;font-size:14px;font-weight:700;line-height:1.2;text-align:center}" +
  ".ficha .tag{display:inline-block;font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--noite);background:var(--amarelo);border-radius:6px;padding:4px 8px;margin-bottom:6px}" +
  ".ficha h3{font-size:22px;font-weight:900;letter-spacing:-.03em;line-height:1.05}" +
  ".ficha h3 a{color:inherit;text-decoration:none}" +
  ".ficha .para{font-size:14px;color:var(--tinta-2);margin-top:6px;line-height:1.35}" +
  ".ficha .qtd{font-size:14px;margin-top:8px;line-height:1.35}" +
  ".ficha .preco{margin-top:10px;line-height:1}" +
  ".ficha .preco .p{font-size:clamp(28px,7.5vw,40px);font-weight:900;letter-spacing:-.05em;color:var(--noite)}" +
  ".ficha .preco .u{font-size:14px;font-weight:700;margin-left:5px;white-space:nowrap}" +
  ".ficha .total{margin-top:8px;font-size:14.5px}" +
  ".ficha .total b{font-size:17px}" +
  ".ficha .eco{display:inline-block;margin-top:8px;font-size:12.5px;font-weight:800;color:var(--m-azul);background:var(--verde-2);border-radius:999px;padding:5px 10px;line-height:1.25}" +
  ".ficha .eco small{font-weight:600;color:var(--tinta-2)}" +
  ".ficha .buy{margin-top:14px}" +
  ".ficha .btn{width:100%;padding:16px 18px;font-size:15.5px}" +
  ".fichas-sob{margin-top:14px;font-size:13.5px;color:var(--tinta-2);text-align:center}" +
  "@media (min-width:860px){.fichas{grid-template-columns:repeat(3,1fr);gap:22px;align-items:stretch}" +
  ".ficha{display:flex;flex-direction:column;padding:18px}" +
  ".ficha.k2{translate:0 -10px}" +
  ".thumb{aspect-ratio:4/5;max-height:none}" +
  ".thumb .play i{width:56px;height:56px;font-size:20px}" +
  ".thumb .play span{font-size:13px;bottom:12px}" +
  ".ficha .buy{margin-top:auto;padding-top:16px}" +
  "}" +
  ".player{border:0;padding:0;background:transparent;max-width:none;max-height:none;width:auto;overflow:visible}" +
  ".player::backdrop{background:rgb(15 42 71 / .94)}" +
  ".player .box{display:grid;gap:12px;width:min(100vw - 24px,400px);margin:auto}" +
  ".player .cab{display:flex;align-items:center;justify-content:space-between;gap:12px;color:#fff;padding-inline:4px}" +
  ".player .cab b{display:block;font-size:17px;letter-spacing:-.02em}" +
  ".player .cab span{font-size:13.5px;color:oklch(0.85 0.03 265)}" +
  ".player .fechar{width:40px;height:40px;border-radius:50%;border:0;background:oklch(1 0 0 / .14);color:#fff;font-size:18px;cursor:pointer;flex:none}" +
  ".player video{width:100%;max-height:calc(100dvh - 190px);aspect-ratio:9/16;object-fit:contain;background:#000;border-radius:16px;display:block}" +
  ".player .btn{width:100%}" +
  ".tres{display:grid;gap:14px;margin-top:26px}" +
  ".tres article{background:var(--m-gelo);border:1px solid var(--ceu-2);border-radius:18px;padding:20px}" +
  ".tres h3{font-size:18px;font-weight:800;letter-spacing:-.02em;display:flex;align-items:center;gap:10px}" +
  ".tres h3 .ico{width:34px;height:34px;border-radius:10px;background:var(--amarelo);padding:7px;color:var(--noite);flex:none}" +
  ".tres p{margin-top:8px;font-size:15px;color:var(--tinta-2)}" +
  "@media (min-width:760px){.tres{grid-template-columns:repeat(3,1fr)}" +
  "}" +
  ".pecas{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 20px 10px;margin-top:22px;scrollbar-width:none}" +
  ".pecas::-webkit-scrollbar{display:none}" +
  // Uma peça por vez no celular, na largura da coluna: é como a foto de 640 px se comporta na página original.
  ".pecas img{flex:0 0 min(100%,640px);aspect-ratio:1;object-fit:cover;border-radius:14px;scroll-snap-align:start}" +
  "@media (min-width:760px){.pecas{display:grid;grid-template-columns:repeat(6,1fr);overflow:visible;padding-inline:0}" +
  ".pecas img{flex:auto;width:100%}" +
  "}" +
  ".nota{margin-top:12px;font-size:13.5px;color:var(--tinta-2)}" +
  ".prova{background:var(--m-azul);color:var(--marca-sobre-principal)}" +
  ".prova .eyebrow{color:var(--marca-sobre-principal)}" +
  ".prova .lead{color:#EEF3F9}" +
  ".fardos{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-top:26px}" +
  ".fardos figure{margin:0;position:relative;border-radius:16px;overflow:hidden;aspect-ratio:4/5}" +
  ".fardos img{width:100%;height:100%;object-fit:cover}" +
  ".fardos figcaption{position:absolute;left:10px;bottom:10px;background:var(--amarelo);color:var(--noite);font-size:13px;font-weight:800;border-radius:8px;padding:5px 9px}" +
  "@media (min-width:760px){.fardos{grid-template-columns:repeat(4,1fr)}" +
  "}" +
  ".recebeu{display:grid;gap:14px;margin-top:14px}" +
  ".video{position:relative;border-radius:16px;overflow:hidden;background:#000;aspect-ratio:9/16;max-height:520px}" +
  ".video video{width:100%;height:100%;object-fit:cover}" +
  ".video button{position:absolute;inset:0;width:100%;border:0;background:oklch(0 0 0 / .18);display:grid;place-items:center;cursor:pointer}" +
  ".video button span{display:inline-flex;align-items:center;gap:10px;background:#fff;color:var(--noite);font-weight:800;font-size:15px;border-radius:999px;padding:12px 18px 12px 14px}" +
  ".video button i{width:30px;height:30px;border-radius:50%;background:var(--amarelo);display:grid;place-items:center;font-style:normal}" +
  ".video.on button{display:none}" +
  ".prints{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}" +
  ".prints img{border-radius:14px;width:100%}" +
  "@media (min-width:760px){.recebeu{grid-template-columns:.9fr 1.6fr;align-items:start}" +
  "}" +
  ".prova .nota{color:#E3EBF4}" +
  ".passos{display:grid;gap:14px;margin-top:26px;counter-reset:p;padding:0}" +
  ".passos li{list-style:none;counter-increment:p;background:var(--m-gelo);border:1px solid var(--ceu-2);border-radius:18px;padding:20px 20px 20px 66px;position:relative}" +
  ".passos li::before{content:counter(p);position:absolute;left:18px;top:18px;width:34px;height:34px;border-radius:50%;background:var(--laranja);color:var(--tinta-btn);font-weight:900;display:grid;place-items:center}" +
  ".passos b{display:block;font-size:17px;letter-spacing:-.01em}" +
  ".passos p{margin-top:4px;font-size:15px;color:var(--tinta-2)}" +
  "@media (min-width:760px){.passos{grid-template-columns:repeat(3,1fr)}" +
  "}" +
  ".confere{background:var(--verde-2)}" +
  ".confere .in{display:grid;gap:22px}" +
  ".recibo{background:#fff;border:2px solid var(--noite);border-radius:18px;box-shadow:6px 6px 0 var(--m-azul);overflow:hidden}" +
  ".recibo .cab{background:var(--m-azul);color:var(--marca-sobre-principal);padding:12px 18px;font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}" +
  ".recibo dl{margin:0;padding:6px 18px 10px;display:grid;grid-template-columns:auto 1fr;gap:0 14px;font-size:14.5px}" +
  ".recibo dt{color:var(--tinta-2);padding:8px 0;border-bottom:1px dashed var(--ceu-2)}" +
  ".recibo dd{margin:0;padding:8px 0;border-bottom:1px dashed var(--ceu-2);font-weight:700;overflow-wrap:anywhere}" +
  ".recibo dd.ok{color:var(--m-azul)}" +
  ".recibo .av{padding:12px 18px 16px;font-size:14px;line-height:1.45;background:var(--papel)}" +
  ".recibo .av b{color:var(--vermelho)}" +
  ".lojafotos{display:grid;grid-template-columns:1fr 1fr;gap:10px}" +
  ".lojafotos img{border-radius:16px;width:100%;aspect-ratio:4/5;object-fit:cover}" +
  "@media (min-width:860px){.confere .in{grid-template-columns:1fr 1fr;align-items:start}" +
  "}" +
  ".faq details{border-top:1px solid var(--ceu-2);padding:4px 0}" +
  ".faq details:last-of-type{border-bottom:1px solid var(--ceu-2)}" +
  ".faq summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 0;font-weight:700;font-size:16px}" +
  ".faq summary::-webkit-details-marker{display:none}" +
  ".faq summary::after{content:\"+\";font-size:22px;font-weight:300;color:var(--marca-principal-no-fundo);flex:none}" +
  ".faq details[open] summary::after{content:\"–\"}" +
  ".faq p{padding:0 0 16px;color:var(--tinta-2);font-size:15px;max-width:66ch}" +
  ".faq p b{color:var(--tinta)}" +
  ".fecho{background:var(--m-azul);color:var(--marca-sobre-principal);text-align:center}" +
  ".fecho h2{max-width:22ch;margin-inline:auto}" +
  ".fecho .lead{margin:12px auto 0;color:#EEF3F9}" +
  ".escolha{display:grid;gap:10px;margin-top:24px}" +
  ".escolha .btn{padding:15px 18px;font-size:15px}" +
  ".escolha .btn small{font-weight:600;font-size:13px}" +
  "@media (min-width:760px){.escolha{grid-template-columns:repeat(3,1fr)}" +
  "}" +
  "footer{padding:28px 0 20px;font-size:13px;color:var(--tinta-2);text-align:center}" +
  "footer p{margin:0 0 4px}" +
  "footer a{color:inherit}" +
  ".barra{position:fixed;left:0;right:0;bottom:0;z-index:40;transition:translate .3s var(--ease);background:#fff;border-top:1px solid var(--ceu-2);box-shadow:0 -8px 24px oklch(0 0 0 / .08);padding:10px max(16px,env(safe-area-inset-right,0px)) calc(10px + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px))}" +
  ".barra.off{translate:0 120%}" +
  ".barra .in{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0}" +
  ".barra .pr{line-height:1.1}" +
  ".barra .pr b{font-size:15.5px;font-weight:900;letter-spacing:-.03em;display:block}" +
  ".barra .pr small{font-size:12px;color:var(--tinta-2)}" +
  ".barra .btn{padding:14px 18px;font-size:14.5px;box-shadow:0 6px 18px rgb(233 139 43 / .38);white-space:nowrap}" +
  "@media (min-width:860px){.barra{display:none}" +
  "body{padding-bottom:0}" +
  "}" +
  "@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}" +
  ".hero .logo,.hero h1,.mini-prova,.quem{animation:none}" +
  ".btn,.thumb .play i{transition:none}" +
  ":where(.anima) .rv{opacity:1;transform:none;transition:none}" +
  "}" +
  ".mini-prova{margin-top:16px;animation-delay:.12s}" +
  ".mp-fotos{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;max-width:340px}" +
  ".mp-fotos img{display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:12px}" +
  ".mp-play{position:relative;padding:0;border:0;background:none;border-radius:12px;cursor:pointer}" +
  ".mp-play i{position:absolute;inset:0;display:grid;place-items:center;border-radius:12px;background:oklch(0 0 0 / .38);color:#fff;font-style:normal;font-size:22px}" +
  ".mp-play:focus-visible{outline:3px solid var(--laranja);outline-offset:2px}" +
  ".mini-prova p{margin-top:8px;font-size:13.5px;line-height:1.35;color:var(--tinta-2);max-width:44ch}" +
  ".hero .confia{margin-top:0}" +
  "@media (max-width:859px){.hero{padding-block:16px 30px}" +
  ".hero .in{gap:18px}" +
  ".hero .logo img{width:104px}" +
  ".hero h1{margin-top:10px}" +
  "}" +
  "@media (min-width:860px){.hero .confia{grid-column:1/-1}" +
  "}" +
  "@media (max-width:859px){.hero .logo,.hero h1,.mini-prova,.quem{animation-duration:.45s;animation-delay:0s}" +
  "#kits{padding-top:24px!important}" +
  ".fichas{gap:16px;margin-top:16px}" +
  ".ficha{padding:12px}" +
  ".ficha .top{grid-template-columns:minmax(0,40%) minmax(0,1fr);gap:12px}" +
  ".thumb{max-height:none;border-radius:12px}" +
  ".thumb .play i{width:44px;height:44px;font-size:17px}" +
  ".thumb .play span{left:6px;right:6px;bottom:8px;font-size:11.5px}" +
  ".ficha h3{font-size:20px}" +
  ".ficha .para{font-size:13.5px;margin-top:4px}" +
  ".ficha .qtd{font-size:13.5px;margin-top:6px}" +
  ".ficha .qtd span{white-space:nowrap}" +
  ".ficha .preco{margin-top:8px}" +
  ".ficha .preco .p{font-size:30px}" +
  ".ficha .preco .u{display:block;margin:4px 0 0;font-size:13px}" +
  ".ficha .total{margin-top:6px}" +
  ".ficha .eco{font-size:12px}" +
  ".ficha .buy{margin-top:12px}" +
  ".ficha .btn{min-height:52px}" +
  "}" +
  ".loja-card{display:grid;grid-template-columns:minmax(0,40%) minmax(0,1fr);gap:16px;align-items:center;margin-top:20px;background:#fff;border:2px solid var(--noite);border-radius:22px;box-shadow:6px 6px 0 var(--m-azul);padding:12px}" +
  ".loja-play{position:relative;display:block;width:100%;aspect-ratio:9/16;border:0;padding:0;border-radius:14px;overflow:hidden;background:var(--ceu);cursor:pointer;font-family:var(--f)}" +
  ".loja-play img{width:100%;height:100%;object-fit:cover;display:block}" +
  ".loja-play .play{position:absolute;inset:0;display:grid;place-items:center;background:linear-gradient(180deg,transparent 45%,oklch(0 0 0 / .55))}" +
  ".loja-play .play i{width:54px;height:54px;border-radius:50%;background:var(--amarelo);display:grid;place-items:center;font-style:normal;font-size:20px;color:var(--noite);padding-left:4px;box-shadow:0 6px 16px oklch(0 0 0 / .35);transition:transform .3s var(--ease)}" +
  ".loja-play:hover .play i{transform:scale(1.08)}" +
  ".loja-play:focus-visible{outline:3px solid var(--laranja);outline-offset:3px}" +
  ".loja-play .dur{position:absolute;left:8px;bottom:8px;background:oklch(0 0 0 / .62);color:#fff;font-size:12px;font-weight:800;border-radius:6px;padding:3px 7px}" +
  ".loja-dados{display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0}" +
  ".loja-dados .tag{font-size:11px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:var(--tinta-btn);background:var(--amarelo);border-radius:6px;padding:4px 8px}" +
  ".loja-dados h3{font-size:20px;font-weight:900;letter-spacing:-.03em;line-height:1.08}" +
  ".loja-dados p{font-size:14px;line-height:1.4;color:var(--tinta-2)}" +
  ".loja-dados p b{color:var(--tinta)}" +
  ".loja-dados .mapa{display:inline-flex;align-items:center;gap:6px;margin-top:6px;border:2px solid var(--noite);border-radius:999px;padding:8px 14px;font-size:13.5px;font-weight:800;color:var(--noite);text-decoration:none;background:#fff}" +
  ".loja-dados .mapa:hover{background:var(--ceu)}" +
  ".loja-dados .ver{margin-top:2px;border:0;background:none;padding:4px 0;font:800 13.5px var(--f);color:var(--marca-principal-no-fundo);text-decoration:underline;text-underline-offset:3px;cursor:pointer}" +
  ".loja-fatos{list-style:none;padding:0;margin:18px 0 0;display:grid;gap:10px}" +
  ".loja-fatos li{display:flex;align-items:flex-start;gap:10px;font-size:14.5px;line-height:1.4;color:var(--tinta)}" +
  ".loja-fatos svg{flex:none;width:22px;height:22px;margin-top:-1px}" +
  ".player [hidden]{display:none!important}" +
  "@media (min-width:760px){.loja-card{grid-template-columns:240px minmax(0,1fr);max-width:760px;gap:28px;padding:16px}" +
  ".loja-dados h3{font-size:26px}" +
  ".loja-dados p{font-size:16px}" +
  ".loja-fatos{grid-template-columns:repeat(3,1fr);max-width:980px}" +
  "}" +
  ".hero-c{padding-block:14px 32px}" +
  ".hero-c .in{gap:16px}" +
  ".hero-c .logo img{width:96px}" +
  ".hero-c h1{font-size:clamp(26px,6.6vw,42px);margin-top:8px}" +
  ".hero-c h1 b{font-size:clamp(16px,4.2vw,22px);margin-top:8px}" +
  ".hc-kits{list-style:none;margin:0;padding:0;display:grid;gap:12px}" +
  ".hc-kit{position:relative;display:grid;grid-template-columns:64px minmax(0,1fr);grid-template-areas:\"foto info\" \"foto buy\";align-items:center;gap:8px 12px;padding:10px;background:#fff;border:2px solid var(--noite);border-radius:16px;box-shadow:4px 4px 0 var(--m-azul);animation:sobe .9s var(--ease) both}" +
  ".hc-kit.k1{animation-delay:.15s}" +
  ".hc-kit.k2{animation-delay:.23s}" +
  ".hc-kit.k3{animation-delay:.31s}" +
  ".hc-kit.k2{background:var(--noite);color:#fff;box-shadow:4px 4px 0 var(--laranja)}" +
  ".hc-kit.k3{background:var(--mostarda-claro);box-shadow:4px 4px 0 var(--m-mostarda)}" +
  ".hero-c .hc-foto{grid-area:foto;align-self:stretch;width:64px;height:100%;min-height:88px;aspect-ratio:auto;max-height:none;border-radius:10px}" +
  ".hero-c .hc-foto img{position:absolute;inset:0}" +
  ".hero-c .hc-foto .play{background:linear-gradient(180deg,transparent 35%,oklch(0 0 0 / .5))}" +
  ".hero-c .hc-foto .play i{width:26px;height:26px;font-size:10px;padding-left:2px;box-shadow:none}" +
  ".hc-info{grid-area:info;display:grid;gap:2px;min-width:0;line-height:1.25}" +
  ".hc-info>b{font-size:15.5px;font-weight:900;letter-spacing:-.02em}" +
  ".hc-q{font-size:13px;color:var(--tinta-2)}" +
  ".hc-p{font-weight:800;color:var(--marca-principal-no-fundo)}" +
  ".hc-kit.k2 .hc-q{color:var(--claro)}" +
  ".hc-kit.k2 .hc-p{color:var(--amarelo)}" +
  ".hc-kit.k3 .hc-p{color:var(--vermelho)}" +
  ".hero-c .hc-buy{grid-area:buy;padding:11px 14px;font-size:14.5px;box-shadow:0 6px 16px rgb(233 139 43 / .35)}" +
  ".hc-kit .selo{position:absolute;right:14px;top:-11px;white-space:nowrap;background:var(--laranja);color:var(--tinta-btn);font-size:10px;font-weight:900;letter-spacing:.1em;text-transform:uppercase;border-radius:999px;padding:5px 10px;box-shadow:0 4px 10px oklch(0 0 0 / .2)}" +
  ".hc-sob{margin-top:12px;font-size:12.5px;line-height:1.4;color:var(--tinta-2)}" +
  ".hc-lista .gf:not([hidden]){gap:8px;margin-top:16px;padding:13px 14px 14px;border-radius:14px;background:var(--branco,var(--marca-fundo));color:var(--tinta);box-shadow:0 0 0 1px color-mix(in srgb,var(--tinta) 14%,transparent)}" +
  ".hc-lista .gf label{font-size:15.5px;font-weight:800;line-height:1.2}" +
  ".hc-lista .gf input,.hc-lista .gf button,.hc-lista .gf select{min-height:48px;border:2px solid color-mix(in srgb,var(--tinta) 22%,transparent);border-radius:12px;background:var(--branco,var(--marca-fundo));color:var(--tinta);font-size:17px;font-weight:600}" +
  ".hc-lista .gf button{padding:0 18px;border:0;background:var(--azul);color:var(--marca-sobre-principal);font-size:15.5px;font-weight:800}" +
  ".hc-lista .gf input,.hc-lista .gf select{padding:0 13px}" +
  ".hc-lista .gf input::placeholder{color:#5A6B80;opacity:1}" +
  ".hc-lista .gf-resultado:not(:empty),.hc-lista .gf-erro:not(:empty){margin-top:1px;font-size:13.5px;font-weight:400;line-height:1.4}" +
  // No claro, o fundo da lista é o risco entre as linhas.
  ".hc-lista .gf ul{background:color-mix(in srgb,var(--tinta) 14%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,var(--tinta) 14%,transparent)}" +
  // Vazias, as linhas de aviso saem da grade (o espaço entre linhas contava duas vezes) sem sair do leitor de tela.
  ".hc-lista .gf-erro:empty,.hc-lista .gf-resultado:empty{position:absolute}" +
  "@media (min-width:860px){.hero-c{padding-block:40px 56px}" +
  ".hero-c .in{grid-template-columns:1fr 1fr;grid-template-rows:auto auto 1fr;grid-template-areas:\"texto lista\" \"prova lista\" \"quem lista\";align-items:start;column-gap:56px}" +
  ".hc-texto{grid-area:texto}" +
  ".hc-lista{grid-area:lista}" +
  ".hero-c .mini-prova{grid-area:prova}" +
  ".hero-c .confia{grid-area:quem}" +
  ".hc-kit{grid-template-columns:80px minmax(0,1fr);padding:12px}" +
  ".hero-c .hc-foto{width:80px;min-height:104px}" +
  ".hc-info>b{font-size:18px}" +
  ".hc-q{font-size:14.5px}" +
  "}" +
  "@media (prefers-reduced-motion:reduce){.hc-kit{animation:none}" +
  "}" +
  "#kits{padding-top:36px}" +
  "@media (max-width:859px){#kits{padding-top:24px}}" +
  ".vem{padding-top:20px}" +
  ".confere .lead{margin-top:12px}" +
  ".recibo{margin-top:22px}" +
  ".faq h2{margin-bottom:18px}" +
  ".acabou{display:flex;align-items:center;justify-content:center;min-height:52px;border:2px dashed currentColor;border-radius:999px;font-weight:800}" +
  ".hc-kit .acabou,.hc-kit .btn-zap{grid-area:buy;min-height:44px}" +
  ".escolha .acabou{font-size:15px}" +
  ".preco s,.total s{font-weight:600;margin-right:6px}" +
  ".qtd-campo{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;font-size:14px;font-weight:700}" +
  ".qtd-campo input{width:84px;min-height:44px;padding:0 10px;border:2px solid var(--ceu-2);border-radius:12px;background:#fff;color:#16304F;font:inherit}" +
  ".por-sacola{display:flex;align-items:center;justify-content:center;min-height:44px;margin-top:8px;border:2px solid currentColor;border-radius:999px;color:inherit;font-weight:800;text-decoration:none}" +
  ".pagamentos{margin:0 0 8px;font-size:13px;line-height:1.35}" +
  ".buy .btn+.btn{margin-top:8px}" +
  ".abre-sacola{float:right;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 16px;border:2px solid var(--noite);border-radius:999px;background:#fff;color:#173F68;font:800 14px var(--f);cursor:pointer}" +
  ".sem-kits{display:grid;justify-items:center;gap:16px;text-align:center}" +
  ".video>video,.video>iframe{width:100%;height:100%;object-fit:cover;border:0;display:block}" +
  ".player iframe{width:100%;aspect-ratio:9/16;max-height:calc(100dvh - 190px);border:0;border-radius:16px;background:#000}" +
  ".player:popover-open{position:fixed;inset:0;width:fit-content;margin:auto;height:fit-content}" +
  "body:has(.player:popover-open){overflow:hidden}" +
  ".fecho .btn-zap{margin-top:24px}" +
  ".sem-kits .btn{margin:0}" +
  ".cor-p{--noite:color-mix(in srgb,var(--marca-principal) 40%,#000);--verde-2:color-mix(in srgb,var(--marca-principal) 10%,#fff);--ceu:color-mix(in srgb,var(--marca-principal) 8%,#fff);--ceu-2:color-mix(in srgb,var(--marca-principal) 24%,#fff)}" +
  ".cor-p .prova .lead,.cor-p .prova .nota,.cor-p .fecho .lead{color:var(--marca-sobre-principal)}" +
  ".cor-p .player::backdrop{background:rgb(0 0 0/.9)}" +
  ".cor-d{--laranja-2:var(--marca-destaque);--amarelo:color-mix(in srgb,var(--marca-destaque) 55%,#fff);--mostarda-claro:color-mix(in srgb,var(--marca-destaque) 16%,#fff);--vermelho:color-mix(in srgb,var(--marca-destaque) 45%,#000);--m-mostarda:color-mix(in srgb,var(--marca-destaque) 60%,#fff)}" +
  ".cor-d .btn{box-shadow:none}" +
  ".cor-d .hero{background:var(--papel)}" +
  ".cor-f{--tinta-2:color-mix(in srgb,var(--marca-texto) 80%,var(--marca-fundo));--papel:color-mix(in srgb,var(--marca-texto) 4%,var(--marca-fundo));--m-gelo:color-mix(in srgb,var(--marca-texto) 8%,var(--marca-fundo));--ceu-2:color-mix(in srgb,var(--marca-texto) 20%,var(--marca-fundo));--mostarda-claro:color-mix(in srgb,#D7A85A 16%,var(--marca-fundo));--verde-2:var(--papel)}" +
  ".cor-d.cor-f{--mostarda-claro:color-mix(in srgb,color-mix(in srgb,var(--marca-destaque) 60%,#fff) 16%,var(--marca-fundo))}" +
  ".cor-f .ficha:not(.k2):not(.k3),.cor-f .hc-kit:not(.k2):not(.k3),.cor-f .recibo,.cor-f .loja-card,.cor-f .barra,.cor-f .loja-dados .mapa,.cor-f .ficha.k3 .eco{background:var(--marca-fundo)}" +
  ".cor-f .ficha .preco .p,.cor-f .loja-dados .mapa{color:var(--marca-texto)}" +
  ".cor-f .ficha.k2 .preco .p{color:#fff}" +
  ".cor-f .ficha,.cor-f .hc-kit,.cor-f .recibo,.cor-f .loja-card{border-color:var(--marca-texto)}" +
  "@media (prefers-reduced-motion:reduce){.btn:hover{translate:none}}" +
  "@media (min-width:860px){.fichas.n2{grid-template-columns:repeat(2,minmax(0,1fr));max-width:760px;margin-inline:auto}.fichas.n4{grid-template-columns:repeat(4,minmax(0,1fr));gap:18px}}" +
  "@media (min-width:760px){.escolha:has(>:nth-child(2):last-child),.escolha:has(>:nth-child(4)){grid-template-columns:repeat(2,1fr)}}" +
  ".cor-p .ficha:not(.k2) .eco,.cor-p .recibo dd.ok{color:var(--marca-principal-no-fundo)}" +
  ".cor-f{--vermelho:color-mix(in srgb,var(--marca-destaque) 50%,var(--marca-texto))}" +
  ".cor-f .ficha.k1 .tag{color:var(--marca-texto)}" +
  ".cor-f .ficha:not(.k2) .eco{color:var(--marca-texto)}" +
  ".video button[hidden]{display:none}" +
  ".hc-kit .varios{grid-area:buy}.varios{display:grid;gap:8px}.varios .btn{width:100%}" +
  ".player .fechar{width:44px;height:44px}.loja-dados .mapa{position:relative}.loja-dados .mapa::after{content:\"\";position:absolute;inset:-4px 0}" +
  ".barra a.btn{line-height:normal}.simbolos{position:absolute}.certo{color:var(--marca-principal)}" +
  CSS_DA_SACOLA;

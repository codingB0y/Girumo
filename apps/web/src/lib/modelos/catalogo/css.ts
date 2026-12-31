/**
 * O CSS da página original, com as cores dela em variáveis (os azuis e os tons derivados acompanham a cor da loja onde o
 * navegador tem cor relativa). No fim, o que o original não tem: filtro por link, botão do cartão e ficha do produto.
 */
export const CSS =
  "@font-face{font-family:\"Lexend\";font-style:normal;font-weight:100 900;font-display:swap;src:url(\"/fonts/bio/lexend/lexend-latin.woff2\") format(\"woff2\")}" +
  ":root{--marca-principal:#173F68;--marca-destaque:#E98B2B;--marca-fundo:#FFFFFF;--marca-texto:#16304F;--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#142A44;--marca-principal-no-fundo:#173F68;--azul:#286AA6;--mostarda:#D7A85A;--gelo:#E9EAE4;--laranja:var(--marca-destaque);--laranja-escuro:#B4561A;--noite:var(--marca-principal);--noite-no-fundo:var(--marca-principal-no-fundo);--tinta:var(--marca-texto);--tinta-2:#4A6285;--tinta-btn:var(--marca-sobre-destaque);--zap:#25D366;--zap-2:#1EBE5A;--fio:color-mix(in srgb,var(--marca-principal) 13%,transparent);--sombra:0 24px 60px -28px color-mix(in srgb,var(--marca-principal) 45%,transparent);--sombra-2:0 14px 40px -20px color-mix(in srgb,var(--marca-principal) 35%,transparent);--f:\"Lexend\",\"Segoe UI\",system-ui,-apple-system,Roboto,Arial,sans-serif;--ease:cubic-bezier(.22,1,.36,1);--cab:56px}" +
  "@media (min-width:900px){:root{--cab:64px}}" +
  "@supports (color:oklch(from red l c h)){:root{--azul:oklch(from var(--marca-principal) calc(l + .1506) calc(c*1.3813) calc(h - 2.33));--tinta-2:oklch(from var(--marca-texto) calc(l + .1861) calc(c*.9799) calc(h + 3.59));--mostarda:oklch(from var(--marca-destaque) calc(l + .0372) calc(c*.7228) calc(h + 17.95));--laranja-escuro:oklch(from var(--marca-destaque) calc(l - .1612) calc(c*.9125) calc(h - 12.47))}}" +
  "*{box-sizing:border-box}" +
  "html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}" +
  "body{margin:0;background:var(--marca-fundo);color:var(--tinta);font-family:var(--f);font-size:16px;line-height:1.5;-webkit-font-smoothing:antialiased}" +
  "img,video{max-width:100%;display:block;height:auto}" +
  "h1,h2,h3,p{margin:0}" +
  "h1,h2,h3{text-wrap:balance}" +
  "p{text-wrap:pretty}" +
  "a{color:inherit}" +
  ":focus-visible{outline:3px solid var(--laranja);outline-offset:3px}" +
  ".in{width:min(100%,1120px);margin:0 auto;padding-inline:20px}" +
  ".sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}" +
  ".eyebrow{display:inline-flex;align-items:center;gap:9px;font-size:11.5px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:var(--tinta-2)}" +
  ".eyebrow::before{content:\"\";width:7px;height:7px;border-radius:50%;background:var(--laranja)}" +
  ".escuro .eyebrow{color:var(--gelo)}" +
  "h2{font-size:clamp(28px,4.6vw,42px);font-weight:800;letter-spacing:-.04em;line-height:1.02;color:var(--noite-no-fundo);margin-top:12px}" +
  ".escuro h2{color:var(--marca-sobre-principal)}" +
  ".lead{margin-top:14px;font-size:17px;color:var(--tinta-2);max-width:60ch}" +
  ".escuro .lead{color:var(--gelo)}" +
  "section{padding-block:52px}" +
  "@media (min-width:760px){section{padding-block:76px}}" +
  ".btn-zap{display:inline-flex;align-items:center;justify-content:center;gap:12px;width:100%;min-height:60px;padding:14px 22px;border:0;border-radius:999px;background:var(--zap);color:#fff;font-family:var(--f);font-size:17px;font-weight:800;letter-spacing:-.01em;cursor:pointer;text-decoration:none;box-shadow:0 14px 34px -10px rgb(37 211 102 / .7);transition:transform .25s var(--ease),box-shadow .25s,background .2s}" +
  ".btn-zap:hover{background:var(--zap-2);transform:translateY(-2px);box-shadow:0 18px 40px -10px rgb(37 211 102 / .75)}" +
  ".btn-zap:active{transform:scale(.985)}" +
  ".btn-zap svg{width:26px;height:26px;flex:none}" +
  // Com o peso de uma classe só: o cartão continua com a transição dele e levanta no passar do mouse.
  ":where(.anima) .rv{opacity:0;transform:translateY(22px);transition:opacity .8s var(--ease),transform .8s var(--ease)}" +
  ":where(.anima) .rv.visto{opacity:1;transform:none}" +
  "@media (prefers-reduced-motion:reduce){.rv{opacity:1;transform:none;transition:none}}" +
  ".moldura{background:color-mix(in srgb,var(--marca-principal) 6%,transparent);border-radius:24px;padding:7px;box-shadow:var(--sombra-2)}" +
  ".escuro .moldura{background:rgb(255 255 255 / .1)}" +
  ".moldura img{width:100%;height:100%;object-fit:cover;border-radius:18px;background:var(--gelo)}" +
  ".tag{position:relative;display:inline-flex;flex-direction:column;align-items:flex-start;background:var(--mostarda);color:var(--tinta-btn);border-radius:12px;padding:9px 14px 10px 20px;line-height:1;box-shadow:0 10px 24px -10px rgb(0 0 0 / .45)}" +
  ".tag::before{content:\"\";position:absolute;left:8px;top:50%;width:6px;height:6px;margin-top:-3px;border-radius:50%;background:#fff;box-shadow:inset 0 0 0 1.5px rgb(20 42 68 / .35)}" +
  ".tag b{font-size:22px;font-weight:800;letter-spacing:-.04em}" +
  ".tag small{margin-top:3px;font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;opacity:.85}" +
  "@keyframes sobe{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}" +
  "@keyframes pulso{0%{box-shadow:0 14px 34px -10px rgb(37 211 102 / .7),0 0 0 0 rgb(37 211 102 / .55)}70%{box-shadow:0 14px 34px -10px rgb(37 211 102 / .7),0 0 0 18px rgb(37 211 102 / 0)}100%{box-shadow:0 14px 34px -10px rgb(37 211 102 / .7),0 0 0 0 rgb(37 211 102 / 0)}}" +
  ".hero .eyebrow,.hero h1,.hero .lead,.hero .fatos{animation:sobe .9s var(--ease) both}" +
  ".hero h1{animation-delay:.08s}" +
  ".hero .lead{animation-delay:.18s}" +
  ".hero .fatos{animation-delay:.36s}" +
  ".cards .card:nth-child(2){transition-delay:.1s}" +
  ".cards .card:nth-child(3){transition-delay:.2s}" +
  ".cards .card:nth-child(4){transition-delay:.3s}" +
  ".cards .card:nth-child(5){transition-delay:.4s}" +
  ".hero{background:var(--noite);color:var(--marca-sobre-principal);overflow:hidden;position:relative;padding-block:44px 0}" +
  ".hero::before{content:\"\";position:absolute;inset:0;background:radial-gradient(60% 50% at 100% 0%,color-mix(in srgb,var(--azul) 55%,transparent),transparent 70%),radial-gradient(50% 40% at 0% 100%,color-mix(in srgb,var(--laranja) 18%,transparent),transparent 70%);pointer-events:none}" +
  ".hero .in{position:relative}" +
  ".hero h1{margin-top:18px;font-size:clamp(46px,10vw,104px);font-weight:800;letter-spacing:-.05em;line-height:.94}" +
  ".hero h1 em{font-style:normal;color:var(--mostarda)}" +
  ".hero .lead{font-size:clamp(16px,2.2vw,19px);max-width:52ch}" +
  ".hero .lead b{color:var(--marca-sobre-principal)}" +
  ".fatos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 20px;margin-top:28px;max-width:640px}" +
  ".fatos span{font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:var(--gelo)}" +
  ".fatos span b{display:block;margin-top:3px;font-size:22px;font-weight:800;letter-spacing:-.03em;color:var(--marca-sobre-principal);text-transform:none}" +
  "@media (min-width:760px){.fatos{grid-template-columns:repeat(4,minmax(0,1fr))}.hero{padding-block:64px 0}}" +
  ".esteira{margin-top:40px;padding-bottom:40px;overflow:hidden;mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent)}" +
  ".esteira ul{display:flex;gap:14px;margin:0;padding:0;list-style:none;width:max-content;animation:esteira 70s linear infinite}" +
  ".esteira:hover ul{animation-play-state:paused}" +
  ".esteira li{width:clamp(150px,22vw,230px);aspect-ratio:4/5;border-radius:18px;overflow:hidden;background:rgb(255 255 255 / .1);box-shadow:0 20px 40px -24px rgb(0 0 0 / .6)}" +
  ".esteira img{width:100%;height:100%;object-fit:cover}" +
  "@keyframes esteira{to{transform:translateX(-50%)}}" +
  ".filtro{position:sticky;top:var(--cab);z-index:20;background:color-mix(in srgb,var(--marca-fundo) 90%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid var(--fio)}" +
  ".filtro .in{display:flex;gap:8px;overflow-x:auto;padding-block:12px;scrollbar-width:none;-webkit-overflow-scrolling:touch}" +
  ".filtro .in::-webkit-scrollbar{display:none}" +
  ".chip{flex:none;height:40px;padding:0 16px;border-radius:999px;border:1.5px solid var(--fio);background:var(--marca-fundo);color:var(--tinta-2);font-family:var(--f);font-size:14px;font-weight:700;cursor:pointer;white-space:nowrap;transition:all .2s}" +
  ".chip[aria-current=\"page\"]{background:var(--noite);border-color:var(--noite);color:var(--marca-sobre-principal)}" +
  ".chip small{font-weight:600;opacity:.75;margin-left:4px}" +
  ".conta-kits{margin-left:auto;align-self:center;font-size:13px;color:var(--tinta-2);white-space:nowrap;padding-left:10px}" +
  ".grupo-t{margin-top:44px;display:flex;align-items:baseline;justify-content:space-between;gap:16px;flex-wrap:wrap}" +
  ".grupo-t h2{margin:0;font-size:clamp(24px,3.6vw,32px)}" +
  ".grupo-t p{font-size:15px;color:var(--tinta-2)}" +
  ".cards{display:grid;gap:14px;margin-top:18px}" +
  ".card{display:grid;grid-template-columns:40% 1fr;gap:14px;align-items:stretch;text-decoration:none;color:inherit;background:var(--marca-fundo);border-radius:24px;padding:10px;box-shadow:var(--sombra-2);transition:transform .35s var(--ease),box-shadow .35s var(--ease)}" +
  ".card:hover{transform:translateY(-4px);box-shadow:var(--sombra)}" +
  ".card .foto{position:relative;border-radius:16px;overflow:hidden;background:var(--gelo)}" +
  ".card .foto img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:transform .6s var(--ease)}" +
  ".card:hover .foto img{transform:scale(1.04)}" +
  ".card .tag{align-self:flex-start;margin-bottom:6px;padding:7px 12px 8px 18px}" +
  ".card .tag b{font-size:19px}" +
  ".card .info{display:flex;flex-direction:column;padding:6px 8px 6px 0;min-width:0}" +
  ".card h3{margin-top:2px;font-size:20px;font-weight:800;letter-spacing:-.03em;line-height:1.05;color:var(--noite-no-fundo)}" +
  ".card .q{margin-top:6px;font-size:13.5px;color:var(--tinta-2)}" +
  ".card .selo{margin-top:6px;font-size:13px;font-weight:600;color:var(--laranja)}" +
  ".card .kit{margin-top:auto;padding-top:12px;display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;font-size:14px;color:var(--tinta-2)}" +
  ".card .kit b{font-size:19px;font-weight:800;letter-spacing:-.03em;color:var(--noite-no-fundo)}" +
  ".card .kit .lucro{flex-basis:100%;font-size:13px;font-weight:600;line-height:1.35}" +
  ".card .kit .lucro b{font-size:13px;letter-spacing:0}" +
  ".card .ver{margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 8px 11px 16px;border-radius:999px;background:var(--azul);color:#fff;font-size:15px;font-weight:800;letter-spacing:-.01em;box-shadow:0 10px 22px -10px color-mix(in srgb,var(--azul) 80%,transparent);transition:background .3s var(--ease),transform .3s var(--ease)}" +
  ".card .ver i{flex:none;width:28px;height:28px;border-radius:50%;background:#fff;color:var(--azul);display:grid;place-items:center;font-style:normal;font-size:15px;transition:transform .3s var(--ease)}" +
  ".card:hover .ver{background:var(--noite)}" +
  ".card:hover .ver i{transform:translateX(3px)}" +
  "@media (min-width:700px){.cards{grid-template-columns:repeat(2,1fr);gap:18px}.card{grid-template-columns:1fr;padding:10px 10px 14px}.card .foto{aspect-ratio:4/4.2}.card{position:relative}.card .tag{position:absolute;left:20px;top:20px;margin:0;z-index:1;padding:9px 14px 10px 20px}.card .info{padding:8px 8px 0}.card h3{font-size:23px}.card .tag b{font-size:26px}}" +
  "@media (min-width:1000px){.cards{grid-template-columns:repeat(3,1fr);gap:22px}}" +
  ".jornada{list-style:none;margin:30px 0 0;padding:0;display:grid;gap:0}" +
  ".etapa{position:relative;display:grid;grid-template-columns:56px 1fr;gap:16px;padding:0 0 28px;transition:opacity .7s var(--ease),transform .7s var(--ease)}" +
  ".etapa:not(:last-child)::before,.etapa:not(:last-child)::after{content:\"\";position:absolute;left:26px;top:60px;bottom:-4px;width:4px;border-radius:4px}" +
  ".etapa::before{background:var(--fio)}" +
  ".etapa::after{background:linear-gradient(var(--laranja),var(--azul));transform-origin:top;transition:transform .9s var(--ease)}" +
  ".anima .etapa{opacity:0;transform:translateX(-14px)}" +
  ".anima .etapa::after{transform:scaleY(0)}" +
  ".anima .jornada.visto .etapa{opacity:1;transform:none}" +
  ".anima .jornada.visto .etapa::after{transform:scaleY(1)}" +
  ".anima .jornada.visto .etapa:nth-child(2){transition-delay:.25s}" +
  ".anima .jornada.visto .etapa:nth-child(2)::after{transition-delay:.45s}" +
  ".anima .jornada.visto .etapa:nth-child(3){transition-delay:.5s}" +
  ".anima .jornada.visto .etapa:nth-child(3)::after{transition-delay:.7s}" +
  ".anima .jornada.visto .etapa:nth-child(4){transition-delay:.75s}" +
  ".anima .jornada.visto .etapa:nth-child(4)::after{transition-delay:.95s}" +
  ".anima .jornada.visto .etapa:nth-child(5){transition-delay:1s}" +
  ".etapa .no{position:relative;z-index:1;width:56px;height:56px;border-radius:50%;background:var(--marca-fundo);border:3px solid var(--laranja);display:grid;place-items:center;color:var(--noite-no-fundo);box-shadow:0 12px 26px -14px color-mix(in srgb,var(--marca-principal) 60%,transparent)}" +
  ".etapa .no svg{width:24px;height:24px}" +
  ".etapa:last-child .no{background:var(--laranja);color:var(--tinta-btn)}" +
  ".etapa small{display:block;font-size:11px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--laranja-escuro)}" +
  ".etapa b{display:block;margin-top:3px;font-size:19px;font-weight:800;letter-spacing:-.025em;line-height:1.15;color:var(--noite-no-fundo)}" +
  ".etapa p{margin-top:5px;font-size:14.5px;color:var(--tinta-2);max-width:40ch}" +
  ".etapa p em{font-style:normal;font-weight:700;color:var(--noite-no-fundo)}" +
  "@media (min-width:900px){.jornada{grid-template-columns:repeat(5,1fr);gap:22px}.etapa{grid-template-columns:1fr;gap:16px;padding:0}.anima .etapa{transform:translateY(16px)}.etapa:not(:last-child)::before,.etapa:not(:last-child)::after{left:64px;right:-22px;top:26px;bottom:auto;height:4px;width:auto}.etapa::after{transform-origin:left}.anima .etapa::after{transform:scaleX(0)}.anima .jornada.visto .etapa::after{transform:scaleX(1)}}" +
  "@media (prefers-reduced-motion:reduce){.etapa,.etapa::after{transition:none;opacity:1;transform:none}}" +
  ".loja{background:var(--noite);color:var(--marca-sobre-principal)}" +
  ".loja .in{display:grid;gap:26px}" +
  ".loja .fotos{display:grid;grid-template-columns:1fr 1fr;gap:12px}" +
  ".loja .fotos .moldura{aspect-ratio:4/5}" +
  ".dados{display:grid;gap:16px}" +
  ".dados div{padding-top:12px;border-top:1px solid rgb(255 255 255 / .2)}" +
  ".dados small{display:block;font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:var(--gelo)}" +
  ".dados b{display:block;margin-top:5px;font-size:18px;line-height:1.25;font-weight:800;letter-spacing:-.02em}" +
  ".dados p{margin-top:3px;font-size:14px;color:var(--gelo)}" +
  ".dados a{color:var(--marca-sobre-principal)}" +
  "@media (min-width:860px){.loja .in{grid-template-columns:1fr 1fr;align-items:center;gap:48px}.dados{grid-template-columns:1fr 1fr}}" +
  "footer{padding:30px 0 24px;font-size:13px;color:var(--tinta-2);text-align:center}" +
  "footer p{margin:0 0 4px}" +
  "html{scroll-padding-top:var(--cab)}" +
  ".avisos{background:var(--tinta-btn);color:#fff;overflow:hidden;font-size:12.5px;font-weight:600;line-height:30px;height:30px;white-space:nowrap}" +
  ".avisos-trilho{display:flex;width:max-content;animation:avisos 38s linear infinite}" +
  ".avisos-trilho span{padding:0 22px;display:inline-flex;align-items:center;gap:22px}" +
  ".avisos-trilho span::after{content:\"\";width:5px;height:5px;border-radius:50%;background:var(--mostarda);margin-left:22px}" +
  "@keyframes avisos{to{transform:translateX(-50%)}}" +
  ".cab{position:sticky;top:0;z-index:40;background:var(--noite);color:var(--marca-sobre-principal);box-shadow:0 1px 0 rgb(255 255 255 / .08),0 10px 24px -20px rgb(8 22 40 / .8)}" +
  ".cab-in{display:flex;align-items:center;gap:6px;width:min(100%,1120px);height:var(--cab);margin:0 auto;padding:0 10px}" +
  ".cab-logo{display:block;margin-right:auto;padding:6px}" +
  ".cab-logo img{height:30px;width:auto}" +
  ".cab-menu summary{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;list-style:none;cursor:pointer}" +
  ".cab-menu summary::-webkit-details-marker{display:none}" +
  ".cab-menu summary svg{width:26px;height:26px}" +
  ".cab-menu[open] summary{background:rgb(255 255 255 / .14)}" +
  ".cab-gaveta{position:absolute;left:0;right:0;top:100%;max-height:calc(100dvh - 86px);overflow-y:auto;padding:10px 16px 18px;background:var(--marca-fundo);color:var(--tinta);box-shadow:0 24px 40px -18px rgb(8 22 40 / .55);animation:cab-desce .22s var(--ease)}" +
  "@keyframes cab-desce{from{opacity:0;transform:translateY(-6px)}}" +
  ".cab-gaveta a{display:flex;align-items:center;justify-content:space-between;min-height:48px;padding:0 4px;border-bottom:1px solid var(--fio);font-size:16px;font-weight:700;text-decoration:none;color:var(--tinta)}" +
  ".cab-gaveta .cab-forte{font-size:18px;font-weight:800;color:var(--noite-no-fundo)}" +
  ".cab-gaveta .cab-forte i{font-style:normal;color:var(--laranja)}" +
  ".cab-gaveta ul{margin:0;padding:2px 0 6px 14px;list-style:none;border-bottom:1px solid var(--fio)}" +
  ".cab-gaveta ul a{min-height:44px;border:0;font-size:15px;font-weight:600;color:var(--tinta-2)}" +
  ".cab-gaveta .cab-zap-largo{justify-content:center;gap:10px;margin-top:14px;border:0;border-radius:14px;background:var(--zap);color:#0B3D20}" +
  ".cab-zap-largo svg{width:22px;height:22px}" +
  ".cab-links{display:none}" +
  ".cab-zap{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;color:var(--marca-sobre-principal);text-decoration:none}" +
  ".cab-zap svg{width:24px;height:24px;color:var(--zap)}" +
  ".cab-zap span{display:none}" +
  // Nome comprido: quem cede é o nome, em uma linha, nunca os botões.
  ".cab-menu,.cab-zap{flex:none}" +
  ".cab-saco{position:relative;display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:12px;background:rgb(255 255 255 / .12);color:var(--marca-sobre-principal);text-decoration:none}" +
  ".cab-saco svg{width:24px;height:24px;fill:none;stroke:currentColor}" +
  ".cab-saco .gs-conta{position:absolute;top:2px;right:0;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:var(--marca-destaque);color:var(--marca-sobre-destaque);font-size:12px;font-weight:800;line-height:20px;text-align:center}" +
  ".cab-saco .gs-conta[hidden]{display:none}" +
  ".cab a:focus-visible,.cab summary:focus-visible,.cab button:focus-visible{outline:3px solid var(--laranja);outline-offset:2px}" +
  "@media (min-width:900px){.cab-in{gap:10px;height:64px;padding:0 20px}.cab-menu{display:none}.cab-logo{margin-right:18px}.cab-logo img{height:34px}.cab-links{display:flex;gap:4px;margin-right:auto}.cab-links a{padding:8px 12px;border-radius:10px;color:color-mix(in srgb,var(--marca-sobre-principal) 88%,transparent);font-size:14.5px;font-weight:700;text-decoration:none}.cab-links a:first-child{color:var(--marca-sobre-principal);background:rgb(255 255 255 / .12)}.cab-links a:hover{color:var(--marca-sobre-principal);background:rgb(255 255 255 / .16)}.cab-zap{width:auto;gap:8px;display:inline-flex;padding:0 16px;border-radius:999px;background:var(--zap);color:#0B3D20;font-size:14px;font-weight:800}.cab-zap svg{width:20px;height:20px;color:#0B3D20}.cab-zap span{display:inline}}" +
  ".kits{padding-top:8px;scroll-margin-top:65px}" +
  ".kits [data-grupo][hidden]{display:none}" +
  ".dados-loja{margin-top:22px}" +
  ".chip{position:relative;display:inline-block;line-height:39px;text-decoration:none}" +
  ".chip::after{content:\"\";position:absolute;inset:-4px 0}" +
  ".cab-logo b{display:block;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:17px;line-height:30px;font-weight:800;letter-spacing:-.02em}" +
  ".cab-logo{display:flex;align-items:center;min-width:0;min-height:44px;text-decoration:none;color:inherit}" +
  ".hero .lead b+span{margin-left:0}" +
  ".card{position:relative}" +
  ".card .ver{width:100%;border:0;font-family:var(--f);line-height:1.5;text-align:left;cursor:pointer}" +
  ".card a.ver{text-decoration:none}" +
  ".card .ver::after{content:\"\";position:absolute;inset:0;border-radius:24px}" +
  ".card .ver:focus-visible{outline:0}" +
  ".card .ver:focus-visible::after{outline:3px solid var(--laranja);outline-offset:3px}" +
  ".card .tag{pointer-events:none}" +
  ".card .selo.esgotado{color:var(--tinta-2)}" +
  ".card .kit s{opacity:.75}" +
  ".cards.muitos .card{content-visibility:auto;contain-intrinsic-size:auto 280px}" +
  ".ficha{width:min(100% - 24px,520px);max-height:calc(100dvh - 24px);overflow-y:auto;padding:0;border:0;border-radius:28px;background:var(--marca-fundo);color:var(--tinta);box-shadow:var(--sombra)}" +
  ".ficha::backdrop{background:color-mix(in srgb,var(--marca-principal) 82%,transparent)}" +
  "html:has(.ficha:popover-open){overflow:hidden}" +
  ".ficha .x{position:sticky;top:10px;float:right;z-index:1;width:44px;height:44px;margin:10px 10px -54px 0;border:0;border-radius:50%;background:var(--noite);color:var(--marca-sobre-principal);font-size:20px;cursor:pointer}" +
  ".ficha .fotos-p{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x mandatory;background:var(--gelo)}" +
  ".ficha .fotos-p img{flex:none;width:100%;aspect-ratio:4/5;object-fit:cover;scroll-snap-align:center}" +
  ".ficha .corpo{padding:20px 20px 24px}" +
  ".ficha h3{font-size:24px;font-weight:800;letter-spacing:-.03em;line-height:1.1;color:var(--noite-no-fundo)}" +
  ".ficha p{margin-top:8px;font-size:15px;color:var(--tinta-2)}" +
  ".ficha .preco{font-size:14px}" +
  ".ficha .preco b{font-size:30px;font-weight:800;letter-spacing:-.04em;color:var(--noite-no-fundo)}" +
  ".ficha h4{margin:18px 0 0;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--tinta-2)}" +
  ".ficha ul{margin:8px 0 0;padding-left:20px;font-size:14.5px}" +
  ".ficha video,.ficha iframe{display:block;width:100%;aspect-ratio:16/9;margin-top:16px;border:0;border-radius:16px;background:#000}" +
  ".ficha .btn-zap{margin-top:20px}" +
  ".vazio{display:grid;gap:18px;justify-items:start;padding-block:24px}" +
  ".vazio .btn-zap{width:auto}" +
  ".nota{display:block;margin-top:28px;font-size:13.5px;color:var(--tinta-2);text-align:center}" +
  ".defs{position:absolute}" +
  // Cor da loja: o botão do cartão e a faixa usam o par com contraste garantido, e o texto sobre a cor principal também.
  ".cor-p .card .ver,.cor-p .card:hover .ver{background:var(--marca-principal);color:var(--marca-sobre-principal)}" +
  ".cor-p .card .ver i{background:var(--marca-sobre-principal);color:var(--marca-principal)}" +
  ".cor-p .escuro .eyebrow,.cor-p .fatos span,.cor-p .dados small,.cor-p .dados p,.cor-p .hero h1 em,.cor-d .hero h1 em{color:var(--marca-sobre-principal)}" +
  ".cor-d .avisos{background:var(--marca-destaque);color:var(--marca-sobre-destaque)}" +
  ".cor-d .card .selo,.cor-d .etapa small{color:var(--tinta-2)}" +
  "@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.hero .in *,.btn-zap,.esteira ul,.avisos-trilho,.cab-gaveta{animation:none}.btn-zap,.card,.card .foto img,.card .ver,.card .ver i,.chip{transition:none}.btn-zap:hover,.card:hover,.card:hover .foto img{transform:none}}";

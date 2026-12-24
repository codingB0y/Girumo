/**
 * As cores da marca ficam nas variáveis do topo, com as do original como padrão. Os azuis derivados são fixos e, onde o
 * navegador tem cor relativa, acompanham o matiz da cor principal que a loja escolher.
 */
const CORES =
  ":root{--marca-principal:#2349D7;--marca-destaque:#FBBB2D;--marca-fundo:#FFFFFF;--marca-texto:#121F4F;" +
  "--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#060855;" +
  "--noite:oklch(0.22 0.13 268);--hi:oklch(0.80 0.12 262);--c1:oklch(0.66 0.18 263);--c2:oklch(0.55 0.21 265);--c3:oklch(0.40 0.19 267);" +
  "--bolinha:oklch(0.82 0.08 262);--veu1:oklch(0.36 0.19 268 / .72);--veu2:oklch(0.29 0.17 268 / .86);" +
  "--claro:oklch(0.97 0.015 265);--miudo:oklch(0.93 0.03 265);--pe:oklch(0.8 0.05 265);" +
  '--f:"Lexend","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif}' +
  "@supports (color:oklch(from red l c h)){:root{--m:var(--marca-principal);" +
  "--noite:oklch(from var(--m) 0.22 calc(c*.591) calc(h + 2));" +
  "--hi:oklch(from var(--m) 0.80 calc(c*.545) calc(h - 4));" +
  "--c1:oklch(from var(--m) 0.66 calc(c*.818) calc(h - 3));" +
  "--c2:oklch(from var(--m) 0.55 calc(c*.955) calc(h - 1));" +
  "--c3:oklch(from var(--m) 0.40 calc(c*.864) calc(h + 1));" +
  "--bolinha:oklch(from var(--m) 0.82 calc(c*.364) calc(h - 4));" +
  "--veu1:oklch(from var(--m) 0.36 calc(c*.864) calc(h + 2) / .72);" +
  "--veu2:oklch(from var(--m) 0.29 calc(c*.773) calc(h + 2) / .86);" +
  "--claro:oklch(from var(--m) 0.97 calc(c*.068) calc(h - 1));" +
  "--miudo:oklch(from var(--m) 0.93 calc(c*.136) calc(h - 1));" +
  "--pe:oklch(from var(--m) 0.8 calc(c*.227) calc(h - 1))}}";

export const CSS =
  '@font-face{font-family:"Lexend";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/bio/lexend/lexend-latin.woff2") format("woff2")}' +
  CORES +
  "*{box-sizing:border-box}" +
  "html{scroll-behavior:smooth;-webkit-text-size-adjust:100%;text-size-adjust:100%}" +
  "body{margin:0;background:var(--marca-principal);color:var(--marca-sobre-principal);font-family:var(--f);font-size:16px;line-height:1.5;-webkit-font-smoothing:antialiased}" +
  "img{max-width:100%;display:block}" +
  ":focus-visible{outline:3px solid var(--marca-destaque);outline-offset:3px}" +
  "h1,h2,p{margin:0}h1,h2{text-wrap:balance}p{text-wrap:pretty}" +
  ".in{width:min(100%,1040px);margin:0 auto;padding-inline:20px}" +
  ".sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}" +
  ".defs{position:absolute}" +
  ".topo{display:block;background:oklch(0.60 0.24 28);color:#fff;text-decoration:none;text-align:center;font-weight:700;font-size:clamp(15px,2.3vw,20px);line-height:1.2;letter-spacing:.01em;text-transform:uppercase;padding:15px 20px 14px}" +
  ".topo span{display:inline-block;max-width:30ch;text-wrap:balance}" +
  ".scene{--s:180px;position:relative;width:var(--s);height:var(--s);perspective:1000px}" +
  '.scene::after{content:"";position:absolute;left:-6%;right:-18%;bottom:-16%;height:22%;border-radius:50%;background:radial-gradient(closest-side,oklch(0.16 0.12 268 / .55),transparent);filter:blur(6px);z-index:-1}' +
  ".cube{position:absolute;inset:0;transform-style:preserve-3d;transform:rotateX(-9deg) rotateY(26deg)}" +
  ".face{position:absolute;inset:0;border-radius:7px;backface-visibility:hidden;outline:1px solid transparent}" +
  ".face.front{transform:translateZ(calc(var(--s) / 2));background:radial-gradient(130% 120% at 18% 8%,var(--hi) 0%,var(--c1) 42%,var(--c2) 100%);box-shadow:inset 0 1px 0 oklch(1 0 0 / .45),inset 0 -22px 34px oklch(0 0 0 / .16)}" +
  ".face.left{inset:0 -2px 0 0;transform:rotateY(-90deg) translateZ(calc(var(--s) / 2 - 1px));background:linear-gradient(180deg,var(--c2),var(--c3));box-shadow:inset 0 1px 0 oklch(1 0 0 / .25)}" +
  ".face.back{transform:rotateY(180deg) translateZ(calc(var(--s) / 2));background:var(--c3);backface-visibility:visible}" +
  ".face.inner-right{transform:rotateY(90deg) translateZ(calc(var(--s) / 2));background:var(--c3);backface-visibility:visible}" +
  ".face.floor{transform:rotateX(-90deg) translateZ(calc(var(--s) / 2));background:var(--c3);backface-visibility:visible}" +
  ".face .glint{position:absolute;left:14%;top:12%;width:9%;height:46%;border-radius:999px;background:linear-gradient(180deg,oklch(1 0 0 / .55),oklch(1 0 0 / 0))}" +
  ".face .dot{position:absolute;border-radius:50%;background:var(--dot);box-shadow:0 0 0 3px oklch(1 0 0 / .18)}" +
  '.face .dot::after{content:"";position:absolute;inset:34%;border-radius:50%;background:oklch(1 0 0 / .85)}' +
  ".d1{left:30%;top:30%;width:13%;height:13%;--dot:var(--marca-destaque)}" +
  ".d2{left:30%;top:64%;width:9%;height:9%;--dot:var(--bolinha)}" +
  ".d3{right:10%;top:10%;width:12%;height:12%;--dot:oklch(0.82 0.08 350)}" +
  ".contents{position:absolute;inset:0;transform-style:preserve-3d}" +
  ".roupa{position:absolute;width:104px;height:auto;aspect-ratio:1/1;object-fit:cover;border-radius:14px;border:4px solid #fff;box-shadow:0 10px 24px oklch(0.15 0.1 268 / .35)}" +
  ".r1{left:-18px;top:-62px;rotate:-14deg;transform:translateZ(-10px)}" +
  ".r2{left:44px;top:-92px;rotate:3deg;transform:translateZ(-30px);width:112px}" +
  ".r3{left:108px;top:-58px;rotate:15deg;transform:translateZ(-5px)}" +
  ".badge{position:absolute;left:50%;top:52%;translate:-50% -50%;background:var(--marca-fundo);border-radius:999px;padding:6px 10px;box-shadow:0 6px 18px oklch(0 0 0 / .18)}" +
  ".badge img{height:30px;width:auto}" +
  ".badge b{display:block;white-space:nowrap;max-width:150px;overflow:hidden;text-overflow:ellipsis;font-size:13px;line-height:30px;color:var(--marca-texto)}" +
  ".ring{position:absolute;left:-50px;top:84px;width:56px;height:56px;border:14px solid var(--noite);border-radius:32%;z-index:3}" +
  ".spark{position:absolute;left:184px;top:8px;width:48px;height:48px;color:var(--marca-destaque);z-index:3;filter:drop-shadow(0 4px 10px oklch(0.2 0.1 268 / .35))}" +
  ".float{animation:flutua 5.5s cubic-bezier(.45,0,.55,1) infinite}" +
  "@keyframes flutua{0%,100%{translate:0 0}50%{translate:0 -7px}}" +
  ".hero{background:var(--marca-principal);overflow:hidden}" +
  ".hero .grid{display:grid;grid-template-columns:minmax(0,1fr);padding-block:0 42px}" +
  ".boxwrap{display:flex;justify-content:center;padding:88px 0 38px}" +
  ".boxwrap .scene{translate:-8% 0;scale:.92}" +
  ".hero h1{font-size:clamp(31px,8.2vw,54px);line-height:1.05;font-weight:300;letter-spacing:-.03em}" +
  ".hero h1 b{display:block;margin-top:6px;font-weight:800;line-height:1.02;letter-spacing:-.02em;text-transform:uppercase;color:var(--marca-destaque)}" +
  ".hero .txt{margin-top:22px;font-size:clamp(17px,2vw,19px);line-height:1.5;color:var(--claro);max-width:40ch}" +
  ".band{position:relative;isolation:isolate;padding-block:40px 52px}" +
  '.band::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,var(--veu1),var(--veu2))}' +
  ".fundo{position:absolute;inset:0;width:100%;height:100%;max-width:none;object-fit:cover;object-position:center 30%;z-index:-2}" +
  ".band .in{display:grid;gap:32px}" +
  ".form{display:grid;gap:12px;width:min(100%,460px)}" +
  ".field{width:100%;font:inherit;font-size:18px;font-weight:500;color:var(--marca-texto);background:var(--marca-fundo);border:3px solid transparent;border-radius:20px;padding:17px 22px;box-shadow:0 12px 28px oklch(0.14 0.12 268 / .35)}" +
  ".field::placeholder{color:#5b6378;font-weight:400}" +
  '.field[aria-invalid="true"]{border-color:var(--marca-destaque)}' +
  ".msg{font-size:14.5px;font-weight:600;color:var(--marca-destaque);padding-left:6px}.msg:empty{display:none}" +
  ".btn{display:flex;align-items:center;justify-content:center;gap:12px;width:100%;font:inherit;font-weight:700;font-size:16px;letter-spacing:.03em;text-transform:uppercase;color:#fff;background:linear-gradient(180deg,#178b41,#0f7131);border:0;border-radius:20px;padding:18px 20px;cursor:pointer;box-shadow:0 14px 30px oklch(0.25 0.12 150 / .45),inset 0 1px 0 oklch(1 0 0 / .22);transition:transform .25s cubic-bezier(.22,1,.36,1),box-shadow .25s cubic-bezier(.22,1,.36,1)}" +
  ".btn:hover{transform:translateY(-2px);box-shadow:0 18px 36px oklch(0.25 0.12 150 / .55),inset 0 1px 0 oklch(1 0 0 / .22)}" +
  ".btn[disabled]{cursor:progress;transform:none;opacity:.9}" +
  ".btn svg{width:26px;height:26px;flex:0 0 auto}" +
  ".fine{font-size:13.5px;line-height:1.5;color:var(--miudo);padding-inline:6px}" +
  ".fine a,footer a{color:#fff;text-decoration:underline;text-underline-offset:2px}" +
  ".perks{list-style:none;margin:0;padding:0;display:grid;gap:12px;max-width:460px}" +
  ".perks li{display:flex;gap:12px;align-items:flex-start;font-size:16px;font-weight:500;line-height:1.4}" +
  ".perks svg{flex:0 0 auto;width:24px;height:24px}" +
  ".lado{display:grid;gap:26px}" +
  ".loja{margin:0;width:min(100%,460px);background:var(--marca-fundo);color:var(--marca-texto);border-radius:20px;padding:5px 5px 0;box-shadow:0 14px 30px oklch(0.14 0.12 268 / .4)}" +
  ".loja img{width:100%;height:auto;aspect-ratio:3/2;object-fit:cover;border-radius:15px}" +
  ".loja figcaption{padding:9px 9px 11px;font-size:13.5px;font-weight:600;line-height:1.35}" +
  ".como{padding-block:40px}.como .in{display:grid;gap:18px;max-width:600px}" +
  ".como h2{font-size:24px;line-height:1.2;font-weight:700}" +
  ".como ol{margin:0;padding-left:22px;display:grid;gap:10px;font-weight:500;line-height:1.4}" +
  "footer{background:var(--noite);color:var(--pe);font-size:12.5px;text-align:center}" +
  "footer .in{padding-block:22px;display:grid;gap:4px}" +
  "footer b{color:#fff;font-weight:600}" +
  "@media (min-width:900px){" +
  ".hero .grid{grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);align-items:center;gap:32px;padding-block:24px 64px}" +
  ".boxwrap{padding:160px 0 80px}.boxwrap .scene{scale:1.35}" +
  ".band{padding-block:56px 64px}" +
  ".band .in{grid-template-columns:minmax(0,460px) minmax(0,1fr);align-items:center;gap:56px}}" +
  "@media (max-width:430px){.btn .long{display:none}}" +
  "@media (max-width:374.98px){.field{font-size:16px;padding-inline:14px}.btn{font-size:15px;gap:9px;padding-inline:12px}}" +
  "@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.float{animation:none}.btn{transition:none}}";

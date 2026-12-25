/**
 * O desenho da página de texto: faixa na cor principal, coluna estreita para ler e rodapé no tom escuro da marca. Letra,
 * cores de fábrica e tons escuros são os do Grupo VIP.
 */
export const CSS =
  ":root{--marca-principal:#2349D7;--marca-destaque:#FBBB2D;--marca-fundo:#FFFFFF;--marca-texto:#121F4F;" +
  "--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#060855;--marca-principal-no-fundo:#2349D7;" +
  "--noite:oklch(0.22 0.13 268);--pe:oklch(0.8 0.05 265);" +
  '--f:"Lexend","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif}' +
  "@supports (color:oklch(from red l c h)){:root{--m:var(--marca-principal);" +
  "--noite:oklch(from var(--m) 0.22 calc(c*.591) calc(h + 2));" +
  "--pe:oklch(from var(--m) 0.8 calc(c*.227) calc(h - 1))}}" +
  '@font-face{font-family:"Lexend";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/bio/lexend/lexend-latin.woff2") format("woff2")}' +
  "*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:var(--marca-fundo);color:var(--marca-texto);font-family:var(--f);font-size:16px;line-height:1.65;-webkit-font-smoothing:antialiased;overflow-wrap:anywhere}" +
  ".col{width:min(100%,720px);margin-inline:auto;padding-inline:20px}" +
  "header{height:77px;background:var(--marca-principal);padding-block:14px}" +
  ".marca{display:inline-block;max-width:100%;padding:6px 12px;border-radius:999px;background:#fff;color:var(--noite);font-weight:700;line-height:30px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-decoration:none}" +
  ".marca img{display:block;height:30px;width:auto;max-width:200px;object-fit:contain}" +
  "main{flex:1 0 auto;padding-block:32px 48px}" +
  "h1{margin:0 0 6px;font-size:clamp(28px,6vw,38px);line-height:1.15;font-weight:700;letter-spacing:-.02em}" +
  ".data{margin:0 0 24px;font-size:14px;color:#5b6378}" +
  "h2{margin:32px 0 8px;font-size:19px;line-height:1.3;font-weight:700}" +
  "h3{margin:20px 0 6px;font-size:16px;line-height:1.4;font-weight:700}" +
  "p,ul,ol,blockquote,.tabela{margin:0 0 12px}ul,ol{padding-left:22px}li{margin-bottom:6px}" +
  "main a{color:var(--marca-principal-no-fundo)}" +
  "blockquote{padding-left:14px;border-left:3px solid var(--marca-principal)}cite{display:block;font-size:14px;font-style:normal;color:#5b6378}" +
  ".tabela{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}" +
  "th,td{padding:8px 10px;border:1px solid color-mix(in srgb,var(--marca-texto) 18%,transparent);text-align:left;vertical-align:top;overflow-wrap:normal}" +
  "footer{background:var(--noite);color:var(--pe);padding-block:22px;font-size:12.5px;text-align:center}" +
  "footer .col{display:grid;gap:4px}footer b{color:#fff;font-weight:600}footer a{color:#fff;text-decoration:underline;text-underline-offset:2px}";

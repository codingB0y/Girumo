/**
 * O desenho da página de texto: faixa na cor principal, coluna estreita para ler e rodapé no tom escuro da marca, que sai
 * da própria cor principal.
 */
export const CSS =
  ":root{--marca-principal:#173F68;--marca-destaque:#E98B2B;--marca-fundo:#FFFFFF;--marca-texto:#16304F;--marca-sobre-principal:#FFFFFF;--marca-sobre-destaque:#142A44;--marca-principal-no-fundo:#173F68;--escuro:color-mix(in srgb,var(--marca-principal) 45%,#000)}" +
  '*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:var(--marca-fundo);color:var(--marca-texto);font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;overflow-wrap:anywhere}' +
  ".col{width:min(100%,720px);margin-inline:auto;padding-inline:20px}" +
  "header{background:var(--marca-principal);padding-block:14px}" +
  ".marca{display:inline-flex;align-items:center;min-height:42px;max-width:100%;padding:6px 12px;border-radius:999px;background:#fff;color:var(--escuro);font-weight:700;text-decoration:none}" +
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
  "footer{background:var(--escuro);color:#fff;padding-block:22px;font-size:12.5px;text-align:center}" +
  "footer .col{display:grid;gap:4px}footer p{margin:0}footer a{color:inherit;display:inline-block;padding-block:6px}";

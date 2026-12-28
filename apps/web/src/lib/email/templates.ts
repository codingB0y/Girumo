import "server-only";
import { BRAND, BRAND_COLORS, getBrandAssetUrl } from "@/lib/brand";
import { broadcastFailedCopy } from "@/lib/email/broadcast-failed-copy";
import { listaDeGrupos, type ConviteQuebrado } from "@/lib/email/convite-quebrado-aviso";
import { escapeHtml, inviteCopy } from "@/lib/email/invite-copy";
import type { ResumoDaSemana } from "@/lib/jornada/resumo-semanal";
import type { LinkParado } from "@/lib/email/link-parado-aviso";
import { trialEndingCopy, type TrialEndingCopyInput } from "@/lib/email/trial-ending-copy";
import { contagem, dinheiro } from "@/lib/resultados/anuncios-tela";

/**
 * Templates de email transacional da Girumo.
 * HTML inline simples — sem dependência de template engine.
 */

const LOGO_URL = getBrandAssetUrl(BRAND.emailLogoAsset);

function layout(content: string): string {
  return `
<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${BRAND_COLORS.canvas};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:${BRAND_COLORS.volt}">
  <div style="max-width:560px;margin:40px auto;background:${BRAND_COLORS.paper};border-radius:16px;overflow:hidden;border:1px solid ${BRAND_COLORS.line}">
    <div style="padding:32px 32px 0">
      <img src="${LOGO_URL}" alt="${BRAND.name} — automação para grupos que vendem" width="320" height="80" style="display:block;width:320px;max-width:100%;height:auto;margin-bottom:24px" />
    </div>
    <div style="padding:0 32px 32px">
      ${content}
    </div>
    <div style="padding:16px 32px;background:${BRAND_COLORS.canvas};border-top:1px solid ${BRAND_COLORS.line};text-align:center">
      <p style="margin:0;font-size:11px;color:${BRAND_COLORS.volt}">${BRAND.emailFooter}</p>
    </div>
  </div>
</body>
</html>`;
}
function button(text: string, href: string): string {
  return `<a href="${href}" style="display:inline-block;margin-top:20px;padding:12px 28px;background:${BRAND_COLORS.acid};color:${BRAND_COLORS.volt};text-decoration:none;border-radius:8px;font-weight:600;font-size:14px">${text}</a>`;
}

/**
 * Primeiro nome do lojista em texto puro — serve ao assunto, que não é HTML
 * (escapar ali mostraria "&#39;" na caixa de entrada). No corpo, sempre passar
 * por escapeHtml: todo dado que vem do banco entra escapado no HTML.
 */
function primeiroNome(name: string): string {
  return name.split(" ")[0] || "lojista";
}

// --- Welcome ---
export function welcomeEmail(name: string, appUrl: string): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  return {
    subject: `Bem-vind(a) à ${BRAND.name}, ${primeiroNome(name)}!`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Bem-vind(a), ${firstName}!</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Sua conta foi criada com sucesso. Agora faltam 2 passos pra você começar a vender nos seus grupos:
      </p>
      <ol style="margin:12px 0;padding-left:20px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.8">
        <li><strong>Conecte seu WhatsApp</strong> — escaneie o QR Code no painel</li>
        <li><strong>Crie sua primeira campanha</strong> — escolha os grupos e publique</li>
      </ol>
      <p style="margin:0;font-size:14px;color:${BRAND_COLORS.volt}">
        Sua conta já está ativa. Sem fidelidade — cancele quando quiser, sem multa.
      </p>
      ${button("Acessar meu painel", `${appUrl}/painel`)}
    `),
  };
}

// --- Esqueci a senha ---
export function senhaNovaEmail(link: string): { subject: string; html: string } {
  return {
    subject: `Crie uma senha nova na ${BRAND.name}`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Crie uma senha nova</h1>
      <p style="margin:0;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Recebemos um pedido para trocar a senha da sua conta. O botão vale por 1 hora e funciona uma vez.
      </p>
      ${button("Criar senha nova", escapeHtml(link))}
      <p style="margin:20px 0 0;font-size:13px;color:${BRAND_COLORS.volt};line-height:1.6">
        Se não foi você, ignore este e-mail: nada muda.
      </p>
    `),
  };
}

// --- Troca de e-mail: os dois links, um depois do outro ---
/** Para o endereço ATUAL. `novo` é texto de quem pediu: escapado. */
export function trocaDeEmailNoAtual(novo: string, link: string, linkDaSenha: string): { subject: string; html: string } {
  return {
    subject: "Confirme a troca do e-mail da sua conta",
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Confirme a troca do e-mail</h1>
      <p style="margin:0;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Pediram para trocar o e-mail da sua conta para <strong>${escapeHtml(novo)}</strong>. Se foi você, toque no botão. Ele vale por 1 hora.
      </p>
      ${button("Confirmar a troca", escapeHtml(link))}
      <p style="margin:20px 0 0;font-size:13px;color:${BRAND_COLORS.volt};line-height:1.6">
        Se não foi você, não toque: nada muda. Mas alguém sabe a sua senha, então
        <a href="${escapeHtml(linkDaSenha)}" style="color:${BRAND_COLORS.volt}">crie uma nova</a>.
      </p>
    `),
  };
}

/** Para o endereço NOVO, que pode ser de uma pessoa estranha: sem nome, sem loja e sem o endereço atual. */
export function trocaDeEmailNoNovo(link: string): { subject: string; html: string } {
  return {
    subject: "Falta confirmar este e-mail",
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Falta confirmar este e-mail</h1>
      <p style="margin:0;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Pediram para usar este e-mail numa conta da ${BRAND.name}. Se foi você, toque no botão. Ele vale por 1 hora.
      </p>
      ${button("Confirmar este e-mail", escapeHtml(link))}
      <p style="margin:20px 0 0;font-size:13px;color:${BRAND_COLORS.volt};line-height:1.6">
        Se não foi você, ignore este e-mail: nada muda.
      </p>
    `),
  };
}

// --- Loja criada pelo admin ---
/** O nome da loja é texto livre: no assunto, que não é HTML, só não pode quebrar a linha nem tomar a caixa de entrada. */
function nomeNoAssunto(loja: string): string {
  return Array.from(loja.replace(/[\p{Cc}\s]+/gu, " ").trim()).slice(0, 60).join("");
}

/** Para quem nunca entrou na Girumo. `loja` é a que o painel da pessoa vai abrir. */
export function conviteDaLojaEmail(loja: string, link: string): { subject: string; html: string } {
  return {
    subject: `Sua loja na ${BRAND.name} está pronta`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Sua loja está pronta</h1>
      <p style="margin:0;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        A loja <strong>${escapeHtml(loja)}</strong> já está na ${BRAND.name}. Falta só criar a sua senha. O botão vale por 7 dias.
      </p>
      ${button("Criar minha senha", escapeHtml(link))}
      <p style="margin:20px 0 0;font-size:13px;color:${BRAND_COLORS.volt};line-height:1.6">
        Não esperava este e-mail? Pode ignorar: nada acontece.
      </p>
    `),
  };
}

/** Para quem já tem conta, e entra com a senha de sempre. */
export function lojaNaContaEmail(loja: string, appUrl: string): { subject: string; html: string } {
  return {
    subject: `A loja ${nomeNoAssunto(loja)} está na sua conta`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">A loja ${escapeHtml(loja)} está na sua conta</h1>
      <p style="margin:0;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Entre com o e-mail e a senha de sempre.
      </p>
      ${button("Entrar", `${appUrl}/login`)}
    `),
  };
}

// --- Convite para a equipe ---
export function inviteEmail(
  inviterName: string,
  tenantName: string,
  appUrl: string,
  inviteId: string,
): { subject: string; html: string } {
  const { subject, quem, equipe } = inviteCopy(inviterName, tenantName);
  // O id do convite no link é a prova de posse do e-mail: o cadastro por senha
  // só entra na equipe com ele (ver `selectPendingInvite`).
  const link = `${appUrl}/signup?convite=${encodeURIComponent(inviteId)}`;
  return {
    subject,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Você foi convidado</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        ${
          equipe
            ? `<strong>${quem}</strong> convidou você para trabalhar na conta de <strong>${equipe}</strong> na ${BRAND.name}.`
            : `<strong>${quem}</strong> convidou você para trabalhar junto na ${BRAND.name}.`
        }
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Para aceitar, crie sua conta pelo botão abaixo com <strong>este mesmo
        e-mail</strong> — é o botão que mostra que o convite é seu e coloca você
        direto na equipe.
      </p>
      ${button("Aceitar convite", link)}
      <p style="margin:12px 0 0;font-size:13px;color:${BRAND_COLORS.volt};line-height:1.6">
        Não esperava este convite? Pode ignorar esta mensagem — sem o botão
        deste e-mail, nada acontece.
      </p>
    `),
  };
}

// --- 24h sem conectar WhatsApp ---
export function nudgeConnectEmail(name: string, appUrl: string): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  return {
    subject: `${primeiroNome(name)}, seu WhatsApp ainda não está conectado`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Conecte em 2 minutos</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Oi ${firstName}! Vi que você criou sua conta mas ainda não conectou o WhatsApp.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        É super rápido — basta escanear o QR Code nas configurações. Depois disso, seus grupos aparecem
        automaticamente e você já pode enviar sua primeira oferta.
      </p>
      <p style="margin:0;font-size:13px;color:${BRAND_COLORS.slate}">
        Nada técnico. Seu número de sempre, seus contatos são seus.
      </p>
      ${button("Conectar meu WhatsApp", `${appUrl}/painel/conectar`)}
    `),
  };
}

// --- WhatsApp desconectado há mais de 2h ---
export function disconnectAlertEmail(name: string, appUrl: string): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  return {
    subject: "Seu WhatsApp desconectou — reconecte pra não perder a novidade de hoje",
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Seu WhatsApp caiu</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Oi ${firstName}! Seu WhatsApp está desconectado há mais de 2 horas — enquanto isso, nenhuma campanha
        sai e nenhum contato novo entra nos grupos.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Reconectar leva 2 minutos — basta escanear o QR Code de novo nas configurações.
      </p>
      ${button("Reconectar agora", `${appUrl}/painel/conectar`)}
    `),
  };
}

// --- Número do atendimento (add-on do Recuperar/Rastreio) desconectado há mais de 2h ---
export function disconnectAlertPrivadoEmail(name: string, appUrl: string): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  return {
    subject: "O número do atendimento desconectou — reconecte para as mensagens voltarem a sair",
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">O número do atendimento caiu</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Oi ${firstName}! O número do atendimento está desconectado há mais de 2 horas — enquanto isso,
        nenhuma mensagem sai por ele no privado.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Reconectar leva 2 minutos: escaneie o QR Code com o celular do chip do atendimento.
      </p>
      ${button("Reconectar agora", `${appUrl}/painel/conectar`)}
    `),
  };
}

// --- Bling recusou a renovação do acesso (integração parada até reconectar) ---
export function blingReconectarEmail(name: string, appUrl: string): { subject: string; html: string } {
  // O nome vem do cadastro da pessoa: escapado, como no convite.
  const firstName = escapeHtml(primeiroNome(name));
  return {
    subject: `O Bling desconectou da ${BRAND.name} — as vendas pararam de chegar`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">O Bling desconectou</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Oi ${firstName}! O Bling recusou o acesso da ${BRAND.name} — enquanto isso, as vendas novas do Bling
        não chegam ao funil nem ao Meta.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Reconectar leva 1 minuto: em Configurações, na parte de Integrações, clique em Reconectar Bling.
      </p>
      ${button("Reconectar Bling", `${appUrl}/painel/configuracoes?secao=integracoes`)}
    `),
  };
}

// --- Pedido com problema na entrega (aviso à loja; o sininho do painel diz o mesmo) ---
export function rastreioProblemaEmail(name: string, href: string, numero: string): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  // O número vem da Yampi: sem controle nem quebra de linha no assunto, e curto (como no e-mail da compradora).
  const n = Array.from(numero.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim()).slice(0, 40).join("");
  return {
    subject: `Pedido nº ${n}: a entrega não foi concluída`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Entrega com problema</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Oi ${firstName}! A transportadora não conseguiu entregar o pedido nº ${escapeHtml(n)}. Fale com a compradora para combinar o que fazer.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Se o aviso de problema estiver ligado, a compradora recebe uma mensagem dizendo que a loja vai entrar em contato.
      </p>
      ${button("Ver o pedido", escapeHtml(href))}
      <p style="margin:20px 0 0;font-size:13px;color:${BRAND_COLORS.slate}">
        Não quer receber este e-mail? Desligue "Me avisar quando um pedido tiver problema na entrega" em Configurações › Rastreio de pedidos. O aviso no painel continua.
      </p>
    `),
  };
}

/**
 * Risco de desconexão por inatividade do celular (a regra dos 14 dias).
 *
 * O Girumo entra como aparelho conectado; o WhatsApp derruba TODOS os aparelhos
 * quando o celular principal passa 14 dias sem abrir o app. Não gera erro nem
 * aviso — a operação simplesmente para. Este e-mail existe para o lojista agir
 * ANTES do corte, e é o único da categoria que avisa disso.
 *
 * Diz "não vemos atividade", nunca "seu celular está desligado": o que medimos
 * é o silêncio da sessão, não o estado do aparelho. Afirmar mais do que se sabe
 * é o começo do alerta que o lojista aprende a ignorar.
 */
export function inactivityRiskEmail(
  name: string,
  appUrl: string,
  daysLeft: number,
): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  const prazo =
    daysLeft > 0
      ? `em cerca de ${daysLeft} dia${daysLeft > 1 ? "s" : ""}`
      : "a qualquer momento";
  return {
    subject: `Abra o WhatsApp no celular — seu Girumo pode desconectar ${prazo}`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Uma regra do WhatsApp pode te derrubar</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Oi ${firstName}! Faz dias que não vemos atividade no seu número. Se o celular estiver
        desligado, sem internet ou com o WhatsApp desinstalado, o próprio WhatsApp desconecta
        todos os aparelhos ligados à conta depois de 14 dias — e o Girumo para junto, sem
        mensagem de erro nenhuma.
      </p>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Pelo nosso cálculo isso acontece <strong>${prazo}</strong>.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        A correção é simples: <strong>abra o WhatsApp no celular hoje</strong>. Isso zera a
        contagem e nada mais precisa ser feito.
      </p>
      ${button("Ver a saúde do meu número", `${appUrl}/painel/conectar`)}
    `),
  };
}

/**
 * Grupos que ficam órfãos se o número do lojista cair.
 *
 * Diferente do aviso dos 14 dias, este não tem prazo: é um estado que dura até
 * alguém promover um segundo administrador. Por isso o texto fala do que se
 * perde, não de quando — e traz a saída de graça antes da paga, que é a ordem
 * honesta (promover o sócio resolve o problema inteiro sem custo).
 */
export function groupAdminRiskEmail(
  name: string,
  appUrl: string,
  grupos: number,
  membros: number,
): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  const g = grupos === 1 ? "1 grupo seu depende" : `${grupos} grupos seus dependem`;
  const pessoas = membros.toLocaleString("pt-BR");

  return {
    subject: `${grupos === 1 ? "Um grupo seu" : `${grupos} grupos seus`} não têm um segundo administrador`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Se o seu número cair, esses grupos ficam sem dono</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Oi ${firstName}! Conferimos quem administra os seus grupos e ${g} de um único
        administrador: você.
      </p>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Se esse número for bloqueado ou você trocar de aparelho, <strong>${pessoas}
        ${membros === 1 ? "pessoa fica" : "pessoas ficam"} num grupo que ninguém mais consegue
        administrar</strong> — e não existe como recuperar essa lista depois. É a única coisa que
        o Girumo não consegue reconstruir para você.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        A correção leva um minuto e não custa nada: abra o grupo no WhatsApp, toque no nome do seu
        sócio ou da sua vendedora e escolha <strong>Tornar administrador do grupo</strong>.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Se preferir não depender de outra pessoa, dá para conectar um segundo número seu ao
        Girumo e usá-lo como backup.
      </p>
      ${button("Ver os grupos em risco", `${appUrl}/painel/conectar`)}
    `),
  };
}

/**
 * Envio de campanha que falhou. Sem este e-mail ele morre em silêncio: o status
 * vira `failed` no banco e o lojista só descobre se abrir a tela por conta própria.
 *
 * A mensagem que o WhatsApp não confirmou pode ter chegado: ganha o parágrafo dela,
 * que manda olhar no grupo em vez de enviar de novo.
 *
 * Não repete a mensagem de erro técnica da Evolution — ela não ajuda o lojista e
 * às vezes carrega identificador interno. O e-mail leva pra tela, que mostra o
 * detalhe.
 *
 * Recebe a URL pronta em vez de montar o caminho aqui de propósito: a rota
 * interna carrega um termo que o vocabulário público da Girumo aposentou
 * (guardado pelo teste "removes stale public email language"). O texto que o
 * lojista lê fala em campanha e mensagem; quem conhece a rota é o cron.
 */
export function broadcastFailedEmail(
  name: string,
  href: string,
  falharam: string[],
  semConfirmacao: string[] = [],
): { subject: string; html: string } {
  const { subject, headline, lista, listaSemConfirmacao, firstName } = broadcastFailedCopy(name, falharam, semConfirmacao);
  const oi = `Oi ${escapeHtml(firstName)}!`;
  const paragrafo = (tamanho: number, texto: string) =>
    `<p style="margin:0 0 8px;font-size:${tamanho}px;color:${BRAND_COLORS.volt};line-height:1.6">${texto}</p>`;

  return {
    subject,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">${headline}</h1>
      ${lista && paragrafo(15, `${oi} ${falharam.length > 1 ? "Estas mensagens não saíram" : "Esta mensagem não saiu"} pros seus grupos: <strong>${escapeHtml(lista)}</strong>.`)}
      ${lista && paragrafo(14, "Ninguém nos seus grupos recebeu. Abra a tela pra ver o motivo e enviar de novo.")}
      ${listaSemConfirmacao && paragrafo(15, `${lista ? "" : `${oi} `}O WhatsApp não confirmou se ${semConfirmacao.length > 1 ? "estas mensagens chegaram" : "esta mensagem chegou"}: <strong>${escapeHtml(listaSemConfirmacao)}</strong>.`)}
      ${listaSemConfirmacao && paragrafo(14, `${semConfirmacao.length > 1 ? "Podem" : "Pode"} ter chegado. Olhe no grupo antes de enviar de novo, para não repetir.`)}
      ${button("Ver o que aconteceu", href)}
    `),
  };
}

/**
 * Link de campanha que teve clique nos últimos dias e agora não manda ninguém para
 * grupo (Job 8 do cron). O motivo de cada campanha é a frase da aba "Link e
 * cliques" (`paradoDoLink`), para o e-mail e a tela dizerem a mesma coisa.
 */
export function linkParadoEmail(
  name: string,
  appUrl: string,
  campanhas: readonly LinkParado[],
): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  const uma = campanhas.length === 1;
  // Assunto é texto puro: sem escape, mas sem quebra de linha vinda do nome.
  const nomeNoAssunto = (campanhas[0]?.nome ?? "").replace(/\s+/g, " ").trim();
  const itens = campanhas
    .map(
      (c) =>
        `<li style="margin:0 0 10px"><a href="${appUrl}${c.href}" style="color:${BRAND_COLORS.volt};font-weight:600">${escapeHtml(c.nome)}</a>: ${escapeHtml(c.texto)}</li>`,
    )
    .join("");

  return {
    subject: uma
      ? `O link da campanha ${nomeNoAssunto} parou de mandar gente para o grupo`
      : `Os links de ${campanhas.length} campanhas pararam de mandar gente para o grupo`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Quem clica no seu link não está entrando no grupo</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Oi ${firstName}! ${uma ? "Este link teve" : "Estes links tiveram"} clique nos últimos dias, mas agora
        não ${uma ? "leva" : "levam"} ninguém para grupo:
      </p>
      <ul style="margin:0 0 8px;padding-left:20px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">${itens}</ul>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Se o link está num anúncio, na bio ou num post, cada clique até você arrumar é uma pessoa que não entra.
      </p>
      ${button(uma ? "Abrir a campanha" : "Ver as campanhas", uma ? `${appUrl}${campanhas[0].href}` : `${appUrl}/painel/campanhas`)}
    `),
  };
}

/**
 * Grupo de campanha cujo convite a última revisão não conseguiu ler (Job 9 do
 * cron). O veredito pode ser de dias atrás: o e-mail pede para conferir e revisar
 * de novo, que é o que tira o grupo deste aviso quando já está consertado.
 */
export function conviteQuebradoEmail(
  name: string,
  appUrl: string,
  campanhas: readonly ConviteQuebrado[],
): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  const uma = campanhas.length === 1;
  const nomeNoAssunto = (campanhas[0]?.nome ?? "").replace(/\s+/g, " ").trim();
  const gruposDaUnica = campanhas[0]?.grupos.length ?? 0;
  const itens = campanhas
    .map(
      (c) =>
        `<li style="margin:0 0 10px"><a href="${appUrl}${c.href}" style="color:${BRAND_COLORS.volt};font-weight:600">${escapeHtml(c.nome)}</a>: ${escapeHtml(listaDeGrupos(c.grupos))}</li>`,
    )
    .join("");

  return {
    subject: uma
      ? gruposDaUnica === 1
        ? `Um grupo da campanha ${nomeNoAssunto} está com o convite quebrado`
        : `${gruposDaUnica} grupos da campanha ${nomeNoAssunto} estão com o convite quebrado`
      : `Grupos de ${campanhas.length} campanhas estão com o convite quebrado`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Quem for para estes grupos não consegue entrar</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Oi ${firstName}! Na última revisão dos links, o WhatsApp não deixou ler o convite destes grupos:
      </p>
      <ul style="margin:0 0 8px;padding-left:20px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">${itens}</ul>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        O mais comum é o seu número ter deixado de ser admin do grupo, ter saído dele ou o grupo ter sido apagado.
        Se o número estava desconectado na hora da revisão, pode ser só isso.
        Enquanto o link da campanha mandar gente para um grupo assim, quem clicar cai num convite que não abre.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Já arrumou? Na aba Grupos da campanha, aperte <strong>Revisar agora</strong> em Revisar links: com o convite funcionando, o grupo sai deste aviso.
      </p>
      ${button(uma ? "Abrir a campanha" : "Ver as campanhas", uma ? `${appUrl}${campanhas[0].href}` : `${appUrl}/painel/campanhas`)}
    `),
  };
}

// --- Cadência de ativação: D3 (divulgar) ---
// Se já teve cliques, celebra e pede pra repetir; se zero, tira o atrito do 1º post.
export function activationD3Email(name: string, appUrl: string, clicks: number): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  const hasClicks = clicks > 0;
  const subject = hasClicks
    ? `${primeiroNome(name)}, seu link já teve ${clicks} clique${clicks > 1 ? "s" : ""} — 3 lugares pra divulgar hoje`
    : `${primeiroNome(name)}, o primeiro lugar pra postar seu link hoje`;
  const intro = hasClicks
    ? `Seu link de captação já recebeu <strong>${clicks} clique${clicks > 1 ? "s" : ""}</strong>. Isso é gente querendo entrar nos seus grupos — quanto mais você divulga, mais entra.`
    : `Seu link de captação ainda não recebeu cliques — e isso é normal no começo. O que destrava é aparecer: cada lugar que você posta é uma porta a mais pros seus grupos.`;
  return {
    subject,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">${hasClicks ? "Bora divulgar mais hoje" : "Poste em 1 lugar hoje"}</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">Oi ${firstName}! ${intro}</p>
      <p style="margin:0 0 4px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">${hasClicks ? "3 lugares pra colar seu link ainda hoje:" : "Comece por um só:"}</p>
      <ol style="margin:8px 0;padding-left:20px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.8">
        <li>No seu status do WhatsApp</li>
        <li>Na bio do seu Instagram</li>
        <li>Num grupo onde seus clientes já estão</li>
      </ol>
      ${button("Ver meu link de captação", `${appUrl}/painel/campanhas`)}
    `),
  };
}

// --- Cadência de ativação: D7 (constância) ---
export function activationD7Email(name: string, appUrl: string): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  return {
    subject: `${primeiroNome(name)}, grupos que enchem têm novidade todo dia`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Poste a novidade de hoje</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Uma semana de conta, ${firstName}! Os grupos que mais enchem têm uma coisa em comum: aparecem toda semana com uma novidade — chegada nova, promoção do dia, reposição.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Não precisa ser grande. Precisa ser constante. Publique a novidade de hoje pros seus grupos e mantenha o ritmo.
      </p>
      ${button("Publicar novidade de hoje", `${appUrl}/painel/campanhas`)}
    `),
  };
}

// --- Cadência de ativação: D14 (registrar vendas / funil em R$) ---
export function activationD14Email(name: string, appUrl: string): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  return {
    subject: `${primeiroNome(name)}, já viu suas vendas em R$?`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Veja o caminho até a venda</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        ${firstName}, duas semanas de casa. Esse é o momento de fechar o ciclo: registrar seus pedidos.
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Quando você anota cada venda, a ${BRAND.name} mostra de qual grupo ela veio e quanto cada grupo te rendeu em R$ — do clique até o pedido. É aí que dá pra saber o que vale a pena repetir.
      </p>
      ${button("Registrar um pedido", `${appUrl}/painel/contatos`)}
    `),
  };
}

// --- Cadência de ativação: D21 (o que os melhores fizeram) ---
export function activationD21Email(name: string, appUrl: string): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  return {
    subject: `${primeiroNome(name)}, o que os melhores fizeram no primeiro mês`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Fechando o primeiro mês</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Três semanas de casa, ${firstName}. Os lojistas que mais venderam até aqui fizeram três coisas simples:
      </p>
      <ol style="margin:8px 0;padding-left:20px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.8">
        <li>Divulgaram o link de captação em mais de um lugar</li>
        <li>Postaram novidade pros grupos toda semana</li>
        <li>Registraram os pedidos pra ver de qual grupo veio cada venda</li>
      </ol>
      <p style="margin:0;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Ainda dá tempo de fazer as três e fechar o mês com resultado na mão.
      </p>
      ${button("Abrir meu painel", `${appUrl}/painel`)}
    `),
  };
}

// --- Fim do teste grátis (3 dias antes da 1ª cobrança) ---
// Disparado pelo webhook do Stripe (`customer.subscription.trial_will_end`), não
// pelo cron. Sem menção a reembolso: ele mora só nos Termos (decisão 03/10/2026).
export function trialEndingEmail(
  input: TrialEndingCopyInput & { appUrl: string },
): { subject: string; html: string } {
  const c = trialEndingCopy(input);
  const { appUrl } = input;
  return {
    subject: c.subject,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">${escapeHtml(c.titulo)}</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">${escapeHtml(c.cobranca)}</p>
      ${button(escapeHtml(c.botao), `${appUrl}/painel`)}
      <p style="margin:20px 0 8px;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Não quer continuar? <a href="${appUrl}/painel/configuracoes" style="color:${BRAND_COLORS.cobaltText}">Cancele o teste até ${escapeHtml(c.cancelarAte)}</a> e não cobramos nada.
      </p>
      <p style="margin:0;font-size:13px;color:${BRAND_COLORS.slate}">
        Cancelamento sem multa a qualquer momento · <a href="${appUrl}/termos" style="color:${BRAND_COLORS.slate}">Termos de uso</a>
      </p>
    `),
  };
}

// --- Montagem do G ---
export function setupEndingEmail(name: string, appUrl: string, deadline: string): { subject: string; html: string } {
  return {
    subject: `Confira a sua montagem até ${deadline}`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">${escapeHtml(primeiroNome(name))}, sua montagem vai até ${escapeHtml(deadline)}</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Veja na lista o que já está pronto na sua loja e dê o seu ok até ${escapeHtml(deadline)}.
      </p>
      <p style="margin:0;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        A primeira cobrança só vem depois do seu ok. Sem ok até lá, a montagem acaba e nada é cobrado por ela.
      </p>
      ${button("Ver a lista", `${appUrl}/painel/montagem`)}
    `),
  };
}

export function setupEndedEmail(name: string, appUrl: string): { subject: string; html: string } {
  return {
    subject: "Sua montagem acabou, sem cobrança",
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">${escapeHtml(primeiroNome(name))}, a montagem acabou</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Passaram os 30 dias sem o seu ok. A montagem não foi cobrada, e a sua loja voltou a ser como era antes dela.
      </p>
      <p style="margin:0;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        Quer retomar? Chame a gente no WhatsApp e abrimos de novo.
      </p>
      ${button("Ver o meu plano", `${appUrl}/painel/configuracoes?secao=plano`)}
    `),
  };
}

// --- Relatório semanal ---
export type WeeklyReportStats = {
  weekLabel: string;
  newContacts: number;
  newContactsChangePct: number | null;
  ordersCount: number;
  ordersChangePct: number | null;
  revenue: number;
  revenueChangePct: number | null;
  clicksTotal: number;
  topGroup: { name: string; count: number } | null;
};

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatChange(pct: number | null): string {
  if (pct === null) return "";
  const color = pct >= 0 ? BRAND_COLORS.success : BRAND_COLORS.danger;
  const arrow = pct >= 0 ? "↑" : "↓";
  return ` <span style="color:${color};font-weight:600;font-size:12px">${arrow} ${Math.abs(pct)}%</span>`;
}

function statRow(label: string, value: string, changeHtml: string): string {
  return `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid ${BRAND_COLORS.line};font-size:14px;color:${BRAND_COLORS.slate}">${label}</td>
        <td style="padding:10px 0;border-bottom:1px solid ${BRAND_COLORS.line};font-size:16px;font-weight:700;color:${BRAND_COLORS.volt};text-align:right">${value}${changeHtml}</td>
      </tr>`;
}

export function weeklyReportEmail(
  name: string,
  appUrl: string,
  stats: WeeklyReportStats,
): { subject: string; html: string } {
  const firstName = escapeHtml(primeiroNome(name));
  const topGroupLine = stats.topGroup
    ? `<p style="margin:16px 0 0;font-size:13px;color:${BRAND_COLORS.slate}">
        Grupo destaque da semana: <strong style="color:${BRAND_COLORS.volt}">${escapeHtml(stats.topGroup.name)}</strong>
        (${stats.topGroup.count} novo${stats.topGroup.count === 1 ? "" : "s"} contato${stats.topGroup.count === 1 ? "" : "s"})
      </p>`
    : "";

  return {
    subject: `📊 Seu resumo da semana na ${BRAND.name}`,
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Seu resumo da semana</h1>
      <p style="margin:0 0 16px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        Oi ${firstName}! Aqui está o que aconteceu nos seus grupos em ${stats.weekLabel}.
      </p>
      <table role="presentation" width="100%" style="border-collapse:collapse">
        ${statRow("Novos contatos", String(stats.newContacts), formatChange(stats.newContactsChangePct))}
        ${statRow("Pedidos", String(stats.ordersCount), formatChange(stats.ordersChangePct))}
        ${statRow("Faturamento", formatCurrency(stats.revenue), formatChange(stats.revenueChangePct))}
        ${statRow("Cliques totais nos seus links", String(stats.clicksTotal), "")}
      </table>
      ${topGroupLine}
      ${button("Ver relatório completo", `${appUrl}/painel/resultados`)}
      <p style="margin:20px 0 0;font-size:12px;color:${BRAND_COLORS.slate}">
        Não quer mais receber esse resumo? Desative em
        <a href="${appUrl}/painel/configuracoes?secao=notificacoes" style="color:${BRAND_COLORS.slate}">Configurações</a>.
      </p>
    `),
  };
}

// --- Resumo de segunda da loja com a Jornada ---

function blocoDoResumo(titulo: string, conteudo: string): string {
  return `
        <tr><td style="padding:16px 0 0;border-top:1px solid ${BRAND_COLORS.line}">
          <h2 style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt}">${titulo}</h2>
          ${conteudo}
        </td></tr>`;
}

const paragrafoDoResumo = (texto: string) =>
  `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:${BRAND_COLORS.volt}">${texto}</p>`;

/**
 * Só tabela e texto: sem script e sem imagem de fora. Não passa pelo `layout` dos outros e-mails, que tem o logo por
 * URL e margem larga demais para o celular.
 */
export function resumoDaJornadaEmail(
  name: string,
  appUrl: string,
  semana: string,
  resumo: ResumoDaSemana,
): { subject: string; html: string } {
  const subject =
    resumo.pagos > 0
      ? `${dinheiro(resumo.vendido)} vendidos de ${semana}`
      : `Nenhuma venda paga de ${semana}`;
  const tom = { alta: BRAND_COLORS.success, queda: BRAND_COLORS.danger, neutro: BRAND_COLORS.slate }[resumo.comparacao.tom];

  const vendido = `
        <tr><td style="padding:0 0 16px">
          <p style="margin:0;font-size:13px;color:${BRAND_COLORS.slate}">Vendido</p>
          <p style="margin:0;font-size:30px;font-weight:700;color:${BRAND_COLORS.volt}">${dinheiro(resumo.vendido)}</p>
          <p style="margin:0;font-size:13px;line-height:1.6;color:${BRAND_COLORS.slate}">${contagem(resumo.pagos, "pedido pago", "pedidos pagos")}. <span style="color:${tom}">${resumo.comparacao.texto}</span></p>
        </td></tr>`;

  const origens = resumo.origens.length
    ? blocoDoResumo(
        "De onde vieram as vendas",
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:12px">${resumo.origens
          .map(
            (o) => `
            <tr>
              <td style="padding:4px 8px 4px 0;font-size:14px;color:${BRAND_COLORS.volt};word-break:break-word">${escapeHtml(o.nome)}${
                o.detalhe ? `<br><span style="font-size:12px;color:${BRAND_COLORS.slate}">${escapeHtml(o.detalhe)}</span>` : ""
              }</td>
              <td style="padding:4px 0;font-size:14px;font-weight:700;color:${BRAND_COLORS.volt};text-align:right;white-space:nowrap;vertical-align:top">${dinheiro(o.vendido)}</td>
            </tr>`,
          )
          .join("")}
          </table>`,
      )
    : "";

  const perda = resumo.perda ? blocoDoResumo("O passo que mais perde gente", paragrafoDoResumo(resumo.perda)) : "";

  const gasto = resumo.anuncios ? blocoDoResumo("Anúncios", paragrafoDoResumo(resumo.anuncios)) : "";

  const acao = blocoDoResumo(
    "O que fazer amanhã",
    `<p style="margin:0;font-size:15px;line-height:1.6;color:${BRAND_COLORS.volt}">${escapeHtml(resumo.acao.texto)}</p>
          ${button(resumo.acao.rotulo, `${appUrl}${resumo.acao.href}`)}`,
  );

  const html = `
<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${BRAND_COLORS.canvas};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:${BRAND_COLORS.volt}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND_COLORS.canvas}">
    <tr><td align="center" style="padding:16px 8px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${BRAND_COLORS.paper};border:1px solid ${BRAND_COLORS.line};border-radius:12px">
        <tr><td style="padding:24px 20px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="padding:0 0 16px">
          <p style="margin:0 0 12px;font-size:18px;font-weight:800;color:${BRAND_COLORS.volt}">${BRAND.name}</p>
          <h1 style="margin:0 0 8px;font-size:21px;color:${BRAND_COLORS.volt}">Sua semana, de ${semana}</h1>
          <p style="margin:0;font-size:14px;color:${BRAND_COLORS.volt}">Oi ${escapeHtml(primeiroNome(name))}! Estes são os números da loja.</p>
        </td></tr>${vendido}${origens}${perda}${gasto}${acao}
        <tr><td style="padding:24px 0 0">
          <p style="margin:0;font-size:12px;line-height:1.6;color:${BRAND_COLORS.slate}">
            Não quer mais receber esse resumo? Desative em
            <a href="${appUrl}/painel/configuracoes?secao=notificacoes" style="color:${BRAND_COLORS.slate}">Configurações</a>.
          </p>
        </td></tr>
          </table>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, html };
}

// --- Lojas encerradas com prazo (só para o admin da plataforma) ---
export function encerramentosEmail(vencidas: number, aVencer: number, semToque: boolean | null, appUrl: string): { subject: string; html: string } {
  const lojas = (n: number) => `${n} ${n === 1 ? "loja encerrada" : "lojas encerradas"}`;
  const partes = [
    vencidas > 0 ? `${lojas(vencidas)} já ${vencidas === 1 ? "passou" : "passaram"} do prazo de 90 dias` : "",
    aVencer > 0 ? `${lojas(aVencer)} ${aVencer === 1 ? "chega" : "chegam"} ao prazo nos próximos 30 dias` : "",
  ].filter(Boolean);
  return {
    subject: vencidas > 0 ? "Dados de loja encerrada passaram do prazo" : "Está chegando a hora de apagar dados de loja encerrada",
    html: layout(`
      <h1 style="margin:0 0 12px;font-size:22px;color:${BRAND_COLORS.volt}">Lojas encerradas com prazo</h1>
      <p style="margin:0 0 8px;font-size:15px;color:${BRAND_COLORS.volt};line-height:1.6">
        ${partes.join(" e ")}.
      </p>
      <p style="margin:0;font-size:14px;color:${BRAND_COLORS.volt};line-height:1.6">
        A política de privacidade promete apagar os dados em até 90 dias depois do encerramento. ${
          semToque
            ? "A chave de apagar sem o toque está ligada: a loja que o dono encerrou sai sozinha três dias antes do prazo. A suspensa espera por você na tela, e se alguma não sair o sino diz por quê."
            : `${semToque === null ? "Abra" : "Nenhuma loja sai sozinha: abra"} a tela, confira o que sai e confirme.`
        }
      </p>
      ${button("Ver encerramentos", `${appUrl}/admin/encerramentos`)}
    `),
  };
}

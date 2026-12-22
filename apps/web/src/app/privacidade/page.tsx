import { LegalPage, LegalSection } from "@/components/legal/legal-page";
import { controllerLine, LEGAL_CONTACT_EMAIL, SUBPROCESSORS } from "@/lib/legal";

export const metadata = {
  title: "Política de Privacidade — Girumo",
  description: "Como a Girumo trata dados pessoais, conforme a LGPD.",
};

export default function PrivacidadePage() {
  return (
    <LegalPage
      title="Política de Privacidade"
      summary="O que fazemos com dados pessoais, por quê, com quem compartilhamos e como você exerce seus direitos."
    >
      <LegalSection n={1} title="Quem é o controlador">
        <p>
          Para os dados da sua conta, o controlador é {controllerLine()}. Contato para assuntos de
          privacidade e para exercer direitos:{" "}
          <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-medium text-cobalt-700 underline">
            {LEGAL_CONTACT_EMAIL}
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection n={2} title="Dois papéis diferentes — e essa distinção importa">
        <p>
          <strong>Dados seus, como cliente:</strong> nome, e-mail, telefone, dados de cobrança e
          registros de uso. Aqui a Girumo é <strong>controladora</strong> — nós decidimos o que
          fazer com esses dados.
        </p>
        <p>
          <strong>Dados dos seus contatos:</strong> os números e nomes das pessoas dos seus grupos,
          os contatos captados pelas suas páginas e o conteúdo que você envia. Aqui a Girumo é{" "}
          <strong>operadora</strong> — tratamos esses dados seguindo as suas instruções, para
          entregar o serviço que você contratou.
        </p>
        <p>
          Em relação aos seus contatos, <strong>o controlador é você</strong>. É sua a
          responsabilidade de ter base legal para falar com eles, de responder aos pedidos deles e
          de informá-los sobre o tratamento.
        </p>
      </LegalSection>

      <LegalSection n={3} title="O que coletamos">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Cadastro:</strong> nome, e-mail e senha (armazenada com hash, nunca em texto).
          </li>
          <li>
            <strong>Login social:</strong> se você entra com Google, recebemos nome e e-mail da
            conta.
          </li>
          <li>
            <strong>Pagamento:</strong> a Stripe processa e guarda os dados do cartão. Nós não
            recebemos nem armazenamos número de cartão — guardamos apenas o identificador do
            cliente e o status da assinatura.
          </li>
          <li>
            <strong>Conexão do WhatsApp:</strong> identificador da sessão, número conectado, lista
            de grupos e status da conexão.
          </li>
          <li>
            <strong>Conexão do Instagram (add-on):</strong> identificador e nome de usuário da conta
            conectada. A Zernio recebe os comentários e mensagens dessa conta para nos entregar;
            guardamos só os que disparam um fluxo seu (o @ e o identificador de quem escreveu, a
            palavra-chave e o que foi respondido), por até 90 dias.
          </li>
          <li>
            <strong>Pessoas do Instagram (add-on):</strong> o @ e o identificador do Instagram de
            quem conversou com a loja, os campos e as etiquetas que a loja configurou e a data da
            última conversa. Ficam por 12 meses sem conversa e somem 30 dias depois de a loja
            cancelar o add-on (nesse intervalo ela pode exportar a lista). A loja é a controladora
            desses dados e a Girumo, operadora: o botão &quot;Apagar da lista&quot; atende o pedido de
            exclusão de quem escreveu e pede à Zernio para apagar a cópia da conversa, que continua
            no Instagram da loja. O texto que a pessoa digita só vira campo quando a loja
            configurou &quot;Guardar em&quot;.
          </li>
          <li>
            <strong>Conversas do Instagram (add-on):</strong> não guardamos o histórico. Guardamos
            só o índice da lista, com a última mensagem (até 200 caracteres), e um registro, sem
            texto, do que o robô e a loja fizeram em cada conversa. As mensagens e os anexos ficam
            na Zernio e no Instagram. O índice some 12 meses depois da última mensagem e 30 dias
            depois de a loja cancelar o add-on. Quando a loja apaga uma pessoa da lista, guardamos
            por 12 meses só um código gerado a partir do id (não o @ nem o id) para não trazê-la de volta numa
            nova importação.
          </li>
          <li>
            <strong>Conexão do Google Ads (opcional):</strong> o e-mail do login do Google usado
            para conectar, o número e o nome da conta de anúncios escolhida e a autorização de
            acesso, guardada criptografada. Os detalhes estão na seção 4.
          </li>
          <li>
            <strong>Uso da plataforma:</strong> registros de ações, envios, erros, data e hora, e
            endereço IP.
          </li>
          <li>
            <strong>Tracking das suas páginas:</strong> cliques em links rastreados e origem da
            visita, para dizer de qual anúncio veio cada contato.
          </li>
        </ul>
        <p>
          Não pedimos nem queremos dados sensíveis (saúde, religião, biometria, opinião política).
          Não use a plataforma para tratá-los.
        </p>
      </LegalSection>

      <LegalSection n={4} title="Conexão com o Google Ads">
        <p>
          A conexão com o Google Ads é opcional. Ela serve para uma coisa só: avisar o seu Google
          Ads quando uma conversa do chat do seu site, que começou num anúncio do Google, termina
          com um contato aprovado. Quem liga é você, no painel, entrando com o seu login do Google
          e autorizando a Girumo.
        </p>
        <p>
          <strong>O que a Girumo lê na sua conta do Google</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            O e-mail do login do Google que você usou para conectar. Serve para mostrar no painel
            com qual login a loja está conectada.
          </li>
          <li>
            A lista das contas do Google Ads que esse login alcança: número, nome, situação e se é
            conta gerente. Serve para você escolher qual é a conta da loja.
          </li>
          <li>
            As ações de conversão da conta escolhida que têm o nome usado pela Girumo: número,
            nome, tipo e situação. Serve para não criar a mesma conversão duas vezes.
          </li>
        </ul>
        <p>
          <strong>O que a Girumo faz na sua conta do Google Ads</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Cria uma ação de conversão chamada &quot;Girumo: conversa do chat&quot;, quando você
            clica em &quot;Ligar neste chat&quot;.
          </li>
          <li>
            Envia as conversões dessa ação. Cada envio leva o identificador do clique no anúncio
            (gclid) que chegou com a visita ao seu site, a data e a hora, e um código da conversa.
            Não enviamos ao Google nome, telefone nem e-mail de quem conversou.
          </li>
        </ul>
        <p>
          A permissão que o Google oferece para isso cobre a conta de anúncios inteira. A Girumo usa
          só o que está descrito aqui: não lê nem altera campanhas, anúncios, palavras-chave,
          orçamentos, públicos, relatórios de gasto ou dados de cobrança.
        </p>
        <p>
          O identificador do clique é um dado de um contato seu. Nesse envio a Girumo age como
          operadora, seguindo a sua instrução (seção 2).
        </p>
        <p>
          <strong>O que fica guardado</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            A autorização que o Google entrega quando você conecta, guardada criptografada
            (AES-256-GCM). Ela não aparece no painel.
          </li>
          <li>
            O e-mail do login, o número e o nome da conta escolhida e, quando o acesso passa por uma
            conta gerente, o número dela.
          </li>
          <li>O número da ação de conversão, nas configurações do chat.</li>
          <li>O código do último erro de conexão, quando houver.</li>
        </ul>
        <p>
          <strong>Como usamos e com quem compartilhamos</strong>
        </p>
        <p>
          Esses dados servem só para fazer a conexão funcionar e para mostrar a você o estado dela.
          A Girumo não vende esses dados, não usa para publicidade própria, não monta perfil de
          anúncios com eles e não usa para treinar modelos de inteligência artificial.
        </p>
        <p>
          Eles não são repassados a terceiros, a não ser aos fornecedores que hospedam a plataforma
          (seção 6), quando a lei exigir ou em caso de reorganização societária, nas condições desta
          política.
        </p>
        <p>
          Pessoas da Girumo só acessam esses dados para atender um pedido de suporte seu, investigar
          um problema de segurança ou cumprir obrigação legal.
        </p>
        <p>
          O uso que a Girumo faz das informações recebidas das APIs do Google segue a{" "}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            rel="noopener noreferrer"
            className="font-medium text-cobalt-700 underline"
          >
            Política de Dados do Usuário dos Serviços de API do Google
          </a>
          , incluindo os requisitos de Uso Limitado.
        </p>
        <p>
          <strong>Por quanto tempo e como apagar</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Guardamos enquanto a conexão existir.</li>
          <li>
            O botão &quot;Desconectar&quot;, no bloco Google Ads da aba Instalar do chat, apaga a
            autorização do nosso banco na hora. A Girumo também pede ao Google para revogar o
            acesso, a não ser que outra loja esteja conectada com o mesmo login do Google.
          </li>
          <li>
            Você também pode remover o acesso pelo próprio Google, em{" "}
            <a
              href="https://myaccount.google.com/connections"
              rel="noopener noreferrer"
              className="font-medium text-cobalt-700 underline"
            >
              myaccount.google.com/connections
            </a>
            . O acesso para de funcionar na hora. Para apagar o registro que ficou na Girumo, clique
            em &quot;Desconectar&quot; ou escreva para{" "}
            <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-medium text-cobalt-700 underline">
              {LEGAL_CONTACT_EMAIL}
            </a>
            .
          </li>
          <li>
            O número da conta e o da conversão ficam nas configurações do chat até você clicar em
            &quot;Desligar neste chat&quot;.
          </li>
          <li>No encerramento da sua conta na Girumo, vale o prazo da seção 8.</li>
          <li>
            A ação de conversão criada e as conversões já enviadas ficam na sua conta do Google Ads,
            que é sua. Para remover, use o próprio Google Ads.
          </li>
        </ul>
      </LegalSection>

      <LegalSection n={5} title="Por que tratamos, e com que base legal">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Executar o contrato</strong> (art. 7º, V): criar e manter sua conta, conectar
            seu WhatsApp, publicar suas campanhas, cobrar a assinatura.
          </li>
          <li>
            <strong>Cumprir obrigação legal</strong> (art. 7º, II): guardar registros fiscais e de
            acesso pelo prazo exigido em lei.
          </li>
          <li>
            <strong>Legítimo interesse</strong> (art. 7º, IX): segurança da plataforma, prevenção a
            fraude e abuso, e melhoria do produto a partir de dados de uso.
          </li>
          <li>
            <strong>Consentimento</strong> (art. 7º, I): comunicações de marketing, quando houver.
            Você pode retirar a qualquer momento sem perder o serviço.
          </li>
        </ul>
      </LegalSection>

      <LegalSection n={6} title="Com quem compartilhamos">
        <p>
          Não vendemos dados pessoais. Compartilhamos apenas com fornecedores que processam dados a
          nosso mando, sob contrato:
        </p>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full min-w-[28rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-volt-950/15 text-left">
                <th className="py-2 pr-4 font-semibold">Fornecedor</th>
                <th className="py-2 pr-4 font-semibold">Para quê</th>
                <th className="py-2 font-semibold">Onde processa</th>
              </tr>
            </thead>
            <tbody>
              {SUBPROCESSORS.map((s) => (
                <tr key={s.name} className="border-b border-volt-950/[0.07]">
                  <td className="py-2 pr-4 font-medium">{s.name}</td>
                  <td className="py-2 pr-4 text-volt-950/75">{s.role}</td>
                  <td className="py-2 text-volt-950/75">{s.where}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Também podemos compartilhar quando houver ordem judicial ou obrigação legal, e em caso de
          reorganização societária — situação em que o adquirente fica sujeito a esta política.
        </p>
      </LegalSection>

      <LegalSection n={7} title="Transferência internacional">
        <p>
          Como a tabela acima mostra, parte do tratamento acontece fora do Brasil, principalmente
          nos Estados Unidos. Isso é permitido pelo art. 33 da LGPD mediante garantias contratuais,
          e é o que temos com esses fornecedores.
        </p>
      </LegalSection>

      <LegalSection n={8} title="Por quanto tempo guardamos">
        <p>
          Enquanto sua conta existir. Depois do encerramento, apagamos ou anonimizamos em até 90
          dias, com duas exceções: registros de acesso, guardados por 6 meses (Marco Civil da
          Internet, art. 15), e documentos fiscais, pelo prazo da legislação tributária.
        </p>
      </LegalSection>

      <LegalSection n={9} title="Seus direitos">
        <p>
          A LGPD (art. 18) garante a você: confirmação de que tratamos seus dados, acesso, correção,
          anonimização ou eliminação, portabilidade, informação sobre com quem compartilhamos,
          revogação de consentimento e revisão de decisões automatizadas.
        </p>
        <p>
          Para exercer, escreva para{" "}
          <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-medium text-cobalt-700 underline">
            {LEGAL_CONTACT_EMAIL}
          </a>
          . Respondemos em até 15 dias. Se o pedido for sobre dados de um contato de um cliente
          nosso, encaminhamos ao cliente, que é o controlador daquele dado.
        </p>
      </LegalSection>

      <LegalSection n={10} title="Segurança">
        <p>
          Usamos criptografia em trânsito, senhas com hash, isolamento por cliente no banco de
          dados, controle de acesso por perfil e registro de auditoria das ações sensíveis.
        </p>
        <p>
          Nenhum sistema é imune. Se ocorrer incidente de segurança com risco relevante aos
          titulares, comunicaremos os afetados e a ANPD, como manda o art. 48 da LGPD.
        </p>
      </LegalSection>

      <LegalSection n={11} title="Cookies">
        <p>
          Usamos apenas o necessário para o serviço funcionar: manter você logado e lembrar
          preferências da sua conta. Não usamos cookies de publicidade de terceiros. Os links
          rastreados das suas páginas registram a origem do clique para atribuição, sem criar perfil
          publicitário.
        </p>
      </LegalSection>

      <LegalSection n={12} title="Mudanças nesta política">
        <p>
          Podemos atualizar este documento. Mudanças relevantes serão avisadas por e-mail ou dentro
          do painel. A versão vigente é sempre a publicada nesta página, com a data no topo.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

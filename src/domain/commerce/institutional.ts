import type { StoreSettings } from "./schemas";
import { sellerAddress, sellerIdentityText, storeSellerIdentity } from "./seller";

export type StoreInstitutionalPage = {
  slug: string;
  title: string;
  description: string;
  intro: string;
  highlights: string[];
  updatedAt?: string;
  version?: string;
  sections: { id: string; title: string; paragraphs: string[]; items?: string[] }[];
  questions: { question: string; answer: string }[];
};

export const INSTITUTIONAL_UPDATED = "2026-10-19";

const pages: StoreInstitutionalPage[] = [
  {
    slug: "quem-somos", title: "Quem somos",
    description: "Conheça a Ground Shop: uma empresa familiar que cria bottons personalizados desde 2010, com atendimento próximo e envio para todo o Brasil.",
    intro: "Seu momento merece uma criação que tenha a sua cara.",
    highlights: ["Empresa familiar desde 2010", "Personalização com cuidado", "Envio para todo o Brasil"],
    sections: [
      { id: "nossa-historia", title: "Uma história feita de momentos", paragraphs: ["Somos uma empresa familiar que produz bottons personalizados desde 2010. Transformamos ideias em peças que acompanham encontros, representam marcas e ajudam a contar histórias."] },
      { id: "para-quem-criamos", title: "Da sua ideia ao seu acontecimento", paragraphs: ["Atendemos empresas, campanhas, eventos, indústria, comércio e serviços. Cada pedido recebe atenção à proposta, à arte e ao resultado que você quer levar para o seu público."] },
      { id: "feito-com-voce", title: "Personalizar também é participar", paragraphs: ["Na loja, você escolhe o produto e as quantidades, envia sua imagem e pode retocar, enquadrar e aprovar a arte. As guias do produto ajudam a posicionar textos e detalhes antes de concluir a personalização."] },
      { id: "nosso-cuidado", title: "Gente de verdade, perto de você", paragraphs: ["Oferecemos suporte durante a escolha e a preparação do pedido, com cuidado na produção e no envio. Quer conversar sobre uma ideia? Fale com a nossa equipe."] }
    ],
    questions: [
      { question: "Posso enviar minha própria arte?", answer: "Sim. Nos produtos personalizados, envie uma imagem e use o enquadramento para conferir como ela ficará no molde do produto." },
      { question: "Como encontro os produtos disponíveis?", answer: "Abra o catálogo para consultar os modelos, tamanhos, quantidades e condições de cada produto. O frete definitivo aparece no checkout." }
    ]
  },
  {
    slug: "termos-de-uso", title: "Termos de uso",
    description: "Entenda as regras de acesso, cadastro, envio de artes e uso da loja Ground Shop, com informações sobre pedidos e proteção de dados.",
    intro: "Regras claras para criar e comprar com tranquilidade.",
    highlights: ["Cadastro com dados corretos", "Respeito aos direitos de imagem", "Condições antes da compra"],
    sections: [
      { id: "acesso", title: "Acesso e conta", paragraphs: ["Você pode consultar a loja sem cadastro. Algumas funções exigem identificação. Informe dados corretos e atualizados e proteja os códigos de acesso recebidos por e-mail."] },
      { id: "artes", title: "Artes e conteúdo enviado", paragraphs: ["Envie apenas materiais que você tenha autorização para utilizar, respeitando direitos autorais, de imagem e de terceiros. Conteúdos ilícitos, ofensivos ou discriminatórios não são permitidos.", "Confira textos, cores, enquadramento e quantidades antes da aprovação. A aprovação não afasta a responsabilidade da loja por defeitos ou divergências na produção."] },
      { id: "compra", title: "Antes de concluir o pedido", paragraphs: ["Confira descrição, preço, personalização, frete e condições de compra apresentados na loja. As políticas de troca e reembolso complementam estas informações, sem restringir direitos assegurados pela legislação."] },
      { id: "propriedade", title: "Marca, privacidade e serviços externos", paragraphs: ["O acesso não transfere direitos sobre a marca ou os conteúdos da Ground Shop. Consulte a Política de Privacidade para entender o tratamento de dados. Links externos possuem condições próprias."] },
      { id: "atualizacoes", title: "Atualizações e contato", paragraphs: ["Mudanças relevantes serão informadas nos canais disponíveis. Atualizações não afastam condições já contratadas nem direitos legais. Em caso de dúvida, entre em contato antes de concluir a compra."] }
    ],
    questions: [{ question: "Onde encontro as condições específicas do meu pedido?", answer: "Na página do produto, no checkout e no registro do pedido. Guarde as informações da compra e as comunicações com a loja." }]
  },
  {
    slug: "politica-de-reembolso", title: "Política de reembolso",
    description: "Saiba como solicitar um reembolso à Ground Shop, quais informações enviar e como acompanhar a devolução e o estorno da sua compra.",
    intro: "Se algo não saiu como esperado, vamos entender o que aconteceu.",
    highlights: ["Atendimento pelo número do pedido", "Orientação para devolução", "Estorno acompanhado pela equipe"],
    sections: [
      { id: "solicitar", title: "Como solicitar", paragraphs: ["Entre em contato por e-mail com nome completo, número do pedido e motivo. Se houver defeito ou divergência, fotos ou vídeos ajudam a equipe a entender o problema; não substituem seus direitos de reclamação."] },
      { id: "devolucao", title: "Quando é necessário devolver", paragraphs: ["A equipe orientará a logística reversa, quando aplicável. Aguarde as instruções e o endereço confirmado antes de postar. Proteja as peças com uma embalagem adequada, reaproveitando a original quando possível."] },
      { id: "estorno", title: "Como acontece o reembolso", paragraphs: ["O estorno utiliza o meio de pagamento da compra, sem taxa adicional de reembolso. A confirmação e a forma de acompanhamento serão informadas no atendimento. O prazo de visualização pode depender da operadora ou instituição financeira, sem afastar os prazos legais."] },
      { id: "direitos", title: "Arrependimento e defeitos são situações diferentes", paragraphs: ["No arrependimento previsto no art. 49 do Código de Defesa do Consumidor, a restituição dos valores pagos é imediata. Defeitos têm regras próprias de garantia e solução; não se confundem com o prazo de arrependimento. Consulte também a Política de Troca e Devolução."] }
    ],
    questions: [{ question: "Preciso enviar o produto sem falar com a loja?", answer: "Fale primeiro com a equipe para receber as orientações de postagem e acompanhar sua solicitação. O contato não impede o exercício de direitos dentro dos prazos legais." }]
  },
  {
    slug: "politica-de-troca", title: "Política de Troca e Devolução",
    description: "Veja como solicitar trocas e devoluções na Ground Shop, comunicar defeitos e receber orientações sobre produtos personalizados e logística reversa.",
    intro: "Um caminho simples para resolver trocas, devoluções e imprevistos.",
    highlights: ["Informe o número do pedido", "Descreva o que aconteceu", "Receba as instruções de envio"],
    sections: [
      { id: "primeiro-passo", title: "Comece pelo atendimento", paragraphs: ["Envie nome, número do pedido e motivo por e-mail. Para problemas de fabricação, inclua uma descrição e, se possível, fotos ou vídeos. Nossa equipe orientará os próximos passos."] },
      { id: "arrependimento", title: "Desistência da compra", paragraphs: ["Para compras fora do estabelecimento, o art. 49 do Código de Defesa do Consumidor prevê arrependimento em até 7 dias da assinatura ou do recebimento. O pedido deve ser comunicado dentro do prazo aplicável."] },
      { id: "defeitos", title: "Defeitos e garantia", paragraphs: ["Defeitos não ficam limitados aos 7 dias de arrependimento. O art. 26 do CDC prevê 30 dias para reclamar de vícios aparentes em produtos não duráveis e 90 dias em duráveis. Em vícios ocultos, a contagem começa quando o problema se evidencia."] },
      { id: "personalizados", title: "Produtos personalizados", paragraphs: ["Fale com a equipe sobre pedidos com arte personalizada. A análise considera a solicitação e as condições do pedido, sem excluir automaticamente direitos legais ou a responsabilidade por defeitos e divergências."] },
      { id: "postagem", title: "Cuidados na postagem", paragraphs: ["Aguarde as instruções de logística reversa. Preserve o produto e acondicione-o com segurança. A embalagem original ajuda, mas sua ausência não elimina, por si só, garantias legais. Confirme o endereço com a equipe antes do envio."] }
    ],
    questions: [{ question: "Qual a diferença entre troca e reembolso?", answer: "A troca envolve a substituição do produto. O reembolso é a devolução dos valores. A solução depende da situação e dos direitos aplicáveis, e será informada durante o atendimento." }]
  },
  {
    slug: "politica-de-privacidade", title: "Política de Privacidade",
    description: "Conheça os dados utilizados pela Ground Shop, as finalidades do tratamento, os cuidados com artes enviadas e os canais para exercer seus direitos.",
    intro: "Seus dados fazem parte da sua confiança. Entenda como são utilizados.",
    highlights: ["Dados necessários à compra", "Artes usadas na personalização", "Um canal para seus direitos"],
    sections: [
      { id: "responsavel", title: "Quem é responsável", paragraphs: ["O atendimento da loja recebe dúvidas e solicitações sobre dados pessoais."] },
      { id: "dados", title: "Dados e finalidades", paragraphs: ["Nome, e-mail, telefone, documento e endereço viabilizam conta, atendimento, pagamento, entrega e obrigações fiscais. Arquivos de arte e instruções permitem personalizar o pedido. Evite enviar dados pessoais desnecessários nas imagens."] },
      { id: "compartilhamento", title: "Compartilhamento e proteção", paragraphs: ["Dados necessários podem ser compartilhados com prestadores de pagamento, transporte, hospedagem e suporte à operação, inclusive no exterior. O tratamento observa as bases legais aplicáveis. Adotamos medidas de proteção; nenhum sistema oferece segurança absoluta."] },
      { id: "preferencias", title: "Sessão e preferências", paragraphs: ["A loja utiliza uma sessão para conta e carrinho e armazena a preferência de tema no navegador. Restringir esse armazenamento pode afetar essas funções. Serviços externos podem possuir políticas próprias."] },
      { id: "estatisticas", title: "Estatísticas internas e Google Analytics", paragraphs: ["Quando ativados, os contadores internos mostram totais por dia e produto, como páginas abertas, uso do estúdio, simulações de quantidade e consultas de frete. Esses contadores não guardam identificadores de visitante, conta ou sessão, não armazenam mensagens, artes ou dados de contato e não formam um histórico individual. São usados exclusivamente para melhorar a operação e a experiência da loja, com fundamento no legítimo interesse avaliado pelo responsável, sem envio desses contadores ao Google. Um código temporário de evento, descartado na rotina de limpeza após um dia, evita duplicar reenvios sem identificar o visitante.", "Separadamente, quando a medição opcional de visitas estiver habilitada e você permitir, guardamos um identificador aleatório neste navegador por até 90 dias para estimar visitas, retornos e categorias de dispositivo. No servidor, esse identificador é protegido por hash com chave e separado por loja; não é vinculado ao cadastro, IP ou contato. Uma nova visita começa após 30 minutos sem atividade medida. Os registros têm janela de até 90 dias e limpeza periódica, sem envio ao Google e sem uso em publicidade individual.", "Você pode se opor às estatísticas internas e retirar a permissão para visitas em Privacidade e cookies, no rodapé; a retirada apaga o identificador deste navegador e interrompe a medição futura. Respeitamos também sinais de privacidade do navegador. Se o Google Analytics estiver ativado, seu uso depende de uma escolha separada de consentimento nessa mesma área. Recusar qualquer uma dessas opções não impede comprar ou solicitar orçamento. A preferência é salva no navegador somente para respeitar sua escolha."] },
      { id: "anuncios", title: "Medição de compras e anúncios", paragraphs: ["Quando habilitada e autorizada separadamente em Privacidade e cookies, a medição do Google Ads utiliza cookies e códigos de clique de anúncios para relacionar uma compra paga a uma campanha. Enviamos ao Google o código da transação, o valor e a moeda, sem nome, contato, documento ou arquivos de arte. A personalização de anúncios permanece desativada. A permissão para Google Analytics não concede automaticamente permissão para anúncios. Você pode recusar ou retirar qualquer uma delas sem impedir sua compra.", "Para evitar repetições, o navegador pode guardar códigos de transações já medidas nesta loja. Se a página for fechada antes da confirmação do pagamento, ou houver recusa ou bloqueio das tags, a compra pode constar nos relatórios financeiros da loja sem aparecer nos relatórios do Google."] },
      { id: "opinioes", title: "Avaliações da experiência e sugestões", paragraphs: ["Você pode avaliar voluntariamente a facilidade de uso da loja, indicar dificuldades, sugerir melhorias e informar como nos conheceu. Essas respostas são privadas para a equipe administrativa e não são publicadas, enviadas ao Google ou à inteligência artificial. Não é necessário escrever um comentário nem responder à pergunta de origem para avaliar a experiência.", "Usamos a sessão existente para evitar repetições. Quando você avalia um pedido ou orçamento, a resposta fica vinculada a esse registro e à conta usada, sem solicitar novo cadastro. A origem informada é uma declaração sua, não um rastreamento de anúncios. Comentários e observações internas são armazenados de forma protegida. Evite incluir documentos, senhas e dados de cartão. Para solicitar atendimento ou exercer seus direitos sobre essas informações, use o contato da loja."] },
      { id: "seus-direitos", title: "Seus direitos", paragraphs: ["Você pode solicitar confirmação de tratamento, acesso, correção, informações sobre compartilhamento e demais direitos previstos na LGPD, incluindo revogação do consentimento e eliminação quando cabíveis. Podemos confirmar sua identidade e preservar registros exigidos por lei."] },
      { id: "atualizacoes", title: "Como falar sobre privacidade", paragraphs: ["Use o e-mail de contato da loja e identifique sua solicitação como privacidade. Mudanças relevantes nesta política serão comunicadas nos canais disponíveis."] }
    ],
    questions: [{ question: "Posso pedir a correção dos meus dados?", answer: "Sim. Entre em contato indicando o dado a corrigir. Para proteger sua conta, a equipe pode solicitar uma confirmação de identidade antes de atender ao pedido." }]
  }
];

export function storeInstitutionalPages(tenantSlug: string, settings?: StoreSettings): readonly StoreInstitutionalPage[] {
  const seller = storeSellerIdentity(tenantSlug, settings);
  const address = seller ? sellerAddress(seller) : "";
  const contact: StoreInstitutionalPage = {
    slug: "contato", title: "Contato e informações da loja", updatedAt: "2026-12-09",
    description: `Fale com a equipe da ${settings?.name || (tenantSlug === "ground-shop" ? "Ground Shop" : "loja")}. Consulte os canais de atendimento, a identificação do vendedor e as orientações para pedidos e entregas.`,
    intro: "Uma equipe para ajudar antes, durante e depois da sua compra.",
    highlights: ["Dúvidas sobre produtos", "Ajuda com sua arte", "Acompanhamento do pedido"],
    sections: [
      { id: "atendimento", title: "Fale com a equipe", paragraphs: ["Envie sua dúvida pelo e-mail ou WhatsApp abaixo. Se já comprou, informe o número do pedido para facilitar o atendimento. Nunca envie senhas, códigos de acesso ou dados do cartão."] },
      { id: "vendedor", title: "Quem vende e prepara seu pedido", paragraphs: [sellerIdentityText(tenantSlug, settings)] },
      { id: "entregas", title: "Entrega, retirada e devolução", paragraphs: [
        address ? `A expedição utiliza o endereço informado acima. Isso não significa atendimento presencial ou retirada sem combinação prévia.` : "Confirme com a equipe o endereço de expedição e as condições de atendimento presencial.",
        settings?.pickupEnabled && settings.pickupAddress ? `Retirada, quando selecionada na compra: ${settings.pickupAddress}. Combine com a equipe antes de se deslocar.` : "Consulte as opções de entrega disponíveis para o seu CEP no produto ou no checkout.",
        "Para trocas ou devoluções, fale primeiro com a equipe e aguarde a confirmação do endereço e das orientações de postagem.",
      ] },
    ],
    questions: [{ question: "Onde acompanho minha compra?", answer: "Acesse Meus pedidos com o e-mail usado na compra. Você também pode falar com a equipe informando o número do pedido." }],
  };
  return [...(tenantSlug === "ground-shop" ? pages.map(page => page.slug === "politica-de-privacidade" ? {
    ...page, updatedAt: "2026-12-22", sections: page.sections.map(section => section.id === "responsavel" ? {
      ...section, paragraphs: [sellerIdentityText(tenantSlug, settings), ...section.paragraphs],
    } : section),
  } : page) : []), contact];
}

export function storeInstitutionalPage(tenantSlug: string, path: string[], settings?: StoreSettings): StoreInstitutionalPage | undefined {
  if (path.length === 1 && path[0] === "assistente-privacidade") return {
    slug: "assistente-privacidade", title: "Assistente virtual e seus dados", updatedAt: "2026-11-14",
    description: "Como o assistente desta loja utiliza inteligência artificial, protege os dados de conta e apresenta informações oficiais.",
    intro: "Uma ajuda a mais, com você no controle.", highlights: ["IA identificada", "Ações com confirmação", "Conta e formulários separados"],
    sections: [
      { id: "escolha", title: "Você escolhe conversar", paragraphs: ["O assistente é uma inteligência artificial, não uma pessoa. Ele só inicia o atendimento quando você confirma a abertura da conversa. É possível usar o catálogo, o orçamento e a compra sem o assistente.", "As respostas podem conter erros. Preços, frete e dados oficiais são apresentados em cartões da plataforma e devem ser conferidos no formulário e no resumo antes de continuar. Nenhuma compra, cobrança, emissão fiscal ou aprovação de arte ocorre automaticamente no chat."] },
      { id: "provedores", title: "Como sua conversa é utilizada", paragraphs: ["As mensagens e as informações aprovadas sobre a loja são utilizadas para responder às suas dúvidas com inteligência artificial, com apoio de serviços especializados. Esse processamento segue os controles de privacidade e segurança aplicáveis. Obrigações legais e medidas de prevenção de abuso podem exigir a conservação de determinadas informações.", "Não envie senhas, códigos de acesso, números de cartão, documentos pessoais ou dados de terceiros no chat. Há ocultação automática de alguns dados sensíveis, mas ela não garante a remoção de todo dado pessoal. Dados de faturamento e códigos de login são preenchidos nos formulários da loja, separados da conversa. Os documentos oficiais apresentados pela equipe não são usados para gerar respostas pela IA."] },
      { id: "historico", title: "Histórico, conta e acesso", paragraphs: ["O prazo de retenção, de até 90 dias, aparece antes do início do atendimento. As mensagens são criptografadas no banco e só podem ser consultadas pela sessão correspondente e pela equipe administrativa autorizada da loja. Conversas vinculadas a uma conta não ficam acessíveis a outra conta. Você pode excluir o histórico no próprio chat, sem apagar pedidos ou orçamentos.", "Após o vencimento, o acesso ao histórico é bloqueado. A remoção física ocorre em lotes automáticos de limpeza; cópias de segurança seguem o ciclo de retenção da infraestrutura. Registros técnicos mínimos de uso e auditoria podem permanecer separados, sem a transcrição da conversa. Para outras solicitações sobre seus dados, utilize o contato da loja."] },
      { id: "acoes", title: "Propostas e atendimento humano", paragraphs: ["A IA pode sugerir produtos e montar uma proposta; os itens só entram no carrinho após sua confirmação. Salvar orçamento exige identificação e conferência dos dados no formulário seguro. Consultas particulares mostram somente os pedidos e orçamentos da conta autenticada.", "Quando solicitado, o encaminhamento para a equipe registra um resumo e permite continuar pelo canal da loja. Isso não significa que um atendente esteja online nem garante resposta imediata. Documentos oficiais só ficam disponíveis ao público definido pela equipe; confira sempre o beneficiário antes de qualquer pagamento."] },
    ], questions: [{ question: "Preciso usar a IA para comprar?", answer: "Não. Todas as etapas da loja continuam disponíveis sem abrir o atendimento virtual." }],
  };
  if (path.length === 1 && path[0] === "avaliacoes-google") return {
    slug: "avaliacoes-google", title: "Sobre as avaliações e sua privacidade", updatedAt: "2026-11-13",
    description: "Entenda como as avaliações públicas do Google Maps são exibidas nesta loja e quais cuidados de privacidade se aplicam.",
    intro: "Opiniões públicas, com a origem sempre à vista.", highlights: ["Fonte: Google Maps", "Seleção por relevância", "Sem cópias permanentes na plataforma"],
    sections: [
      { id: "origem", title: "Origem e seleção das avaliações", paragraphs: ["Quando ativada pela loja, a seção consulta o perfil público da empresa no Google Maps. São exibidas até cinco avaliações escolhidas pelo Google por relevância, não todo o histórico nem apenas comentários positivos. A nota média e a quantidade total podem incluir outras avaliações.", "Os comentários expressam opiniões de seus autores. Sua exibição não significa que a compra tenha sido verificada por esta plataforma. Cada avaliação possui um link para a fonte, onde você pode conferir o conteúdo atualizado."] },
      { id: "dados-google", title: "Como os dados são utilizados", paragraphs: ["A integração consulta o Google no servidor e não envia dados de cadastro, documentos, artes ou pagamentos do comprador nessa consulta. Textos, autores e notas não são gravados no banco de dados da plataforma nem guardados como cache permanente.", "Fotos públicas dos autores podem ser carregadas dos servidores do Google. Ao carregar essas fotos ou abrir links externos, seu navegador se conecta ao serviço, que pode receber dados técnicos como endereço IP. Os termos e as políticas do Google se aplicam a esse uso."] },
      { id: "disponibilidade", title: "Disponibilidade e contato", paragraphs: ["As avaliações podem ficar temporariamente indisponíveis por limites de consultas, alteração do perfil ou falha de conexão. O link para o Google Maps permite consultar o perfil diretamente. Para dúvidas sobre dados tratados pela loja, utilize o canal de atendimento abaixo."] },
    ], questions: [{ question: "Como altero ou removo uma avaliação minha?", answer: "Acesse sua conta no Google Maps e gerencie a avaliação no próprio serviço. A loja não edita os comentários exibidos pela integração." }],
  };
  return path.length === 1 ? storeInstitutionalPages(tenantSlug, settings).find(page => page.slug === path[0]) : undefined;
}

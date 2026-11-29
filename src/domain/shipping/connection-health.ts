export const carrierHealthCopy = {
  unknown: { title: "Verificando conexão Melhor Envio", message: "Aguardando uma verificação autenticada da integração." },
  connected: { title: "Melhor Envio conectado", message: "A última verificação autenticada foi concluída com sucesso." },
  reconnect_required: { title: "Melhor Envio desconectado", message: "A cotação de frete e a emissão de etiquetas precisam de atenção. Autorize novamente o acesso à conta desta empresa." },
  temporarily_unavailable: { title: "Não foi possível verificar o Melhor Envio agora", message: "O serviço pode estar temporariamente indisponível. Tentaremos novamente; não é necessário refazer a autorização por esse motivo." },
  permission_required: { title: "Revise o acesso ao Melhor Envio", message: "O serviço recusou uma permissão da integração. Confira a conta e reautorize o aplicativo se necessário." },
  configuration_required: { title: "Revise a configuração Melhor Envio", message: "As credenciais da integração precisam ser conferidas pelo administrador em Configurações > Melhor Envio." },
} as const;
export type CarrierHealthState = keyof typeof carrierHealthCopy;
export const actionableCarrierState = (state: CarrierHealthState) => ["reconnect_required", "permission_required", "configuration_required"].includes(state);
export type CarrierHealthView = {
  configured: boolean; enabled: boolean; state: CarrierHealthState; checkedAt: string | null;
  lastSuccessAt: string | null; accessExpiresAt: string | null; canManage: boolean; emailAlerts: boolean;
  history: Array<{ state: CarrierHealthState; at: string }>;
};

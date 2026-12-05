import type { StoreSettings } from "./schemas";
import { productionDays, resolveProductionSettings } from "@/domain/shipping/production-lead-time";

export function commerceMerchantShippingNotes(settings: StoreSettings) {
  const production = resolveProductionSettings(settings.production);
  return [
    `Loja: ${settings.name}`,
    settings.carrierEnabled ? "Frete por transportadora: cotado por CEP, quantidade, peso, volumes e serviço disponível. Não há tarifa única para anunciar." : "Cotação por transportadora desativada na loja.",
    ...(settings.deliveryEnabled ? [`Entrega com tarifa fixa configurada: ${new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(settings.deliveryCents / 100)}. Área e condições: ${settings.deliveryDescription}.`, ...(settings.deliveryTransitDays !== undefined ? [`Transporte da entrega fixa: ${settings.deliveryTransitDays} dia(s) útil(eis), além da produção.`] : [])] : []),
    ...(settings.pickupEnabled ? ["Retirada disponível. Não equivale a frete grátis para entrega em endereço."] : []),
    `Produção: mínimo de ${production.minimumDays} dia(s) útil(eis), com capacidade de ${production.unitsPerDay} unidades por dia. Prevalece o maior prazo entre o mínimo e a quantidade dividida pela capacidade, arredondada para cima.`,
    `Exemplo: ${production.unitsPerDay * production.minimumDays} unidades = ${productionDays(production.unitsPerDay * production.minimumDays, production)} dias úteis; ${production.unitsPerDay * production.minimumDays + 1} unidades = ${productionDays(production.unitsPerDay * production.minimumDays + 1, production)} dias úteis de produção.`,
    ...(production.holidays.length ? [`Datas sem produção: ${production.holidays.join(", ")}.`] : []),
    "No Merchant Center, configure somente os destinos e serviços realmente atendidos, os custos aplicáveis e os prazos de produção e transporte separadamente. Pedidos maiores podem exigir produção mais longa que o mínimo.",
    "Confira cenários de CEP e quantidade com o checkout. Estas informações não foram enviadas ao Google; o cadastro e a revisão são feitos na sua conta Merchant Center.",
  ].join("\n\n");
}

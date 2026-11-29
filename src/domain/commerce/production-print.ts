export type ProductionPrintOptions = {
  orderSheet: boolean;
  includeContact: boolean;
  includeValues: boolean;
  identifySheets: boolean;
};

export function productionPrintOptions(query: URLSearchParams): ProductionPrintOptions {
  const orderSheet = query.get("orderSheet") === "1";
  return {
    orderSheet,
    includeContact: orderSheet && query.get("includeContact") !== "0",
    includeValues: orderSheet && query.get("includeValues") === "1",
    identifySheets: query.get("identifySheets") !== "0",
  };
}

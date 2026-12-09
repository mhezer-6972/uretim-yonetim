export type CartonReplacementDecision = "shipped" | "unchanged" | "replace";

export function cartonReplacementDecision(input: {
  hasShipmentLink: boolean;
  sameQuantity: boolean;
}): CartonReplacementDecision {
  if (input.hasShipmentLink) return "shipped";
  if (input.sameQuantity) return "unchanged";
  return "replace";
}
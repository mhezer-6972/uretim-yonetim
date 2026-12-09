export type FinalQualityPlanCandidate = {
  id: string;
  stage: string;
  stockCardId: string | null;
  isActive: boolean;
};

export type FinalQualityPlanSelection =
  | { kind: "none" }
  | { kind: "selected"; plan: FinalQualityPlanCandidate }
  | { kind: "ambiguous" };

/**
 * A stock-card-specific final plan takes precedence over a global final plan.
 * Multiple active plans at the same scope are considered a configuration error
 * rather than silently picking one and weakening the release gate.
 */
export function selectRequiredFinalQualityPlan(
  candidates: FinalQualityPlanCandidate[],
  stockCardId: string,
): FinalQualityPlanSelection {
  const activeFinalPlans = candidates.filter(
    (plan) => plan.isActive && plan.stage === "final",
  );
  const specific = activeFinalPlans.filter(
    (plan) => plan.stockCardId === stockCardId,
  );
  const applicable = specific.length
    ? specific
    : activeFinalPlans.filter((plan) => plan.stockCardId === null);

  if (applicable.length > 1) return { kind: "ambiguous" };
  if (!applicable.length) return { kind: "none" };
  return { kind: "selected", plan: applicable[0]! };
}

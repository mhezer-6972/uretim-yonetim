export function roundCostMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateLoadedLaborCost(input: {
  operationMinutes: number;
  monthlyGrossWage: number;
  employerSgkRate: number;
  unemploymentRate: number;
  benefitsRate: number;
}) {
  if (
    !Number.isFinite(input.operationMinutes) ||
    input.operationMinutes < 0 ||
    !Number.isFinite(input.monthlyGrossWage) ||
    input.monthlyGrossWage < 0 ||
    [input.employerSgkRate, input.unemploymentRate, input.benefitsRate].some(
      (rate) => !Number.isFinite(rate) || rate < 0 || rate > 100,
    )
  ) {
    throw new RangeError("Üretim işçilik maliyeti için geçersiz süre, ücret veya işveren oranı.");
  }
  const baseWage = roundCostMoney(
    (input.operationMinutes / 60) * (input.monthlyGrossWage / 225),
  );
  const employerSgk = roundCostMoney(baseWage * input.employerSgkRate / 100);
  const unemployment = roundCostMoney(baseWage * input.unemploymentRate / 100);
  const benefits = roundCostMoney(baseWage * input.benefitsRate / 100);
  return {
    baseWage,
    employerSgk,
    unemployment,
    benefits,
    total: roundCostMoney(baseWage + employerSgk + unemployment + benefits),
  };
}

export function allocateOverheadByMinutes(
  poolAmount: number,
  operationMinutes: number,
  totalCenterMinutes: number,
) {
  if (
    !Number.isFinite(poolAmount) ||
    !Number.isFinite(operationMinutes) ||
    operationMinutes < 0 ||
    !Number.isFinite(totalCenterMinutes) ||
    totalCenterMinutes <= 0
  ) {
    throw new RangeError("Genel gider dağıtımında dakika veya gider tutarı geçersiz.");
  }
  return Math.max(0, poolAmount) * operationMinutes / totalCenterMinutes;
}

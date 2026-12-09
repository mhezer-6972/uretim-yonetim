export const DEFAULT_MONTHLY_GROSS_WAGE = 65_000;
export const MONTHLY_HOUR_DIVISOR = 225;

export const WAGE_RATE_MULTIPLIERS = {
  normal: 1,
  extra_time: 1.25,
  overtime: 1.5,
} as const;

export type WageRateType = keyof typeof WAGE_RATE_MULTIPLIERS;

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function hourlyWageRates(monthlyGrossWage: number) {
  const normalHourlyRate = monthlyGrossWage / MONTHLY_HOUR_DIVISOR;
  return {
    normalHourlyRate: roundCurrency(normalHourlyRate),
    extraTimeHourlyRate: roundCurrency(
      normalHourlyRate * WAGE_RATE_MULTIPLIERS.extra_time,
    ),
    overtimeHourlyRate: roundCurrency(
      normalHourlyRate * WAGE_RATE_MULTIPLIERS.overtime,
    ),
  };
}

export function operationHourlyRate(
  monthlyGrossWage: number,
  wageRateType: WageRateType,
): number {
  return (
    monthlyGrossWage /
    MONTHLY_HOUR_DIVISOR *
    WAGE_RATE_MULTIPLIERS[wageRateType]
  );
}

export function calculateOperationLaborCost(
  monthlyGrossWage: number,
  plannedMinutes: number,
  wageRateType: WageRateType,
): number {
  return roundCurrency(
    operationHourlyRate(monthlyGrossWage, wageRateType) *
      plannedMinutes /
      60,
  );
}

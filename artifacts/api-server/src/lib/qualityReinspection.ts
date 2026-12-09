export function getQualityReinspectionDisposition(
  acceptedQuantity: number,
  rejectedQuantity: number,
): {
  releasedQuantity: number;
  remainingHeldQuantity: number;
  fullyReleased: boolean;
} {
  return {
    releasedQuantity: acceptedQuantity,
    remainingHeldQuantity: rejectedQuantity,
    fullyReleased: rejectedQuantity === 0,
  };
}

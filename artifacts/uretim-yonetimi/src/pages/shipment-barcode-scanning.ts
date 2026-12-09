import { isValidEan13 } from "../lib/ean13";

export type ShipmentScannerFocusState = {
  requested: boolean;
  canScan: boolean;
  scanPending: boolean;
  shipmentPending: boolean;
  cameraOn: boolean;
  confirmOpen: boolean;
  quantityStepOpen: boolean;
};

export function shipmentScannerFocusTarget(
  state: ShipmentScannerFocusState,
): "barcode" | "quantity" | null {
  if (
    !state.requested ||
    !state.canScan ||
    state.scanPending ||
    state.shipmentPending ||
    state.cameraOn ||
    state.confirmOpen
  ) return null;
  return state.quantityStepOpen ? "quantity" : "barcode";
}

const CARTON_BARCODE_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;

export function isCartonBarcode(value: string): boolean {
  const trimmed = value.trim();
  const match = CARTON_BARCODE_PATTERN.exec(trimmed);
  if (match?.[0].toLocaleLowerCase() === trimmed.toLocaleLowerCase()) return true;
  const withoutSymbologyPrefix = trimmed
    .replace(/^\]E[0-9]/i, "")
    .replace(/\]E[0-9]$/i, "");
  return isValidEan13(withoutSymbologyPrefix);
}

export function extractCartonBarcode(value: string): string | null {
  const trimmed = value.trim();
  const match = CARTON_BARCODE_PATTERN.exec(trimmed);
  if (match) return match[0].toLocaleLowerCase();

  const withoutEanSymbologyPrefix = trimmed
    .replace(/^\]E[0-9]/i, "")
    .replace(/\]E[0-9]$/i, "");
  if (isValidEan13(withoutEanSymbologyPrefix)) return withoutEanSymbologyPrefix;

  const withoutSymbologyPrefix = trimmed
    .replace(/^\]C[0-9]/i, '')
    .replace(/\]C[0-9]$/i, '');
  if (!/^[0-9a-f*^-\s]+$/i.test(withoutSymbologyPrefix)) return null;

  const compact = withoutSymbologyPrefix.replace(/[^0-9a-f]/gi, '').toLocaleLowerCase();
  if (compact.length !== 32) return null;
  return [
    compact.slice(0, 8),
    compact.slice(8, 12),
    compact.slice(12, 16),
    compact.slice(16, 20),
    compact.slice(20),
  ].join('-');
}

export function chooseShipmentBarcodeScan(
  detectedValues: readonly string[],
  stockCardValues: readonly string[],
): string | null {
  const values = detectedValues.map((value) => value.trim()).filter(Boolean);
  const uuidBarcode = values.find((value) => {
    const match = CARTON_BARCODE_PATTERN.exec(value);
    return match?.[0].toLocaleLowerCase() === value.toLocaleLowerCase();
  });
  if (uuidBarcode) return uuidBarcode.toLocaleLowerCase();

  const stockCardCodes = new Set(
    stockCardValues.map((value) => value.trim().toLocaleLowerCase()).filter(Boolean),
  );
  const stockCardMatch = values.find((value) => stockCardCodes.has(value.toLocaleLowerCase()));
  if (stockCardMatch) return stockCardMatch;
  return values.map(extractCartonBarcode).find(Boolean) ?? null;
}
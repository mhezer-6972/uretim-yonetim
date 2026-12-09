export function ean13CheckDigit(prefix: string): string {
  if (!/^[0-9]{12}$/.test(prefix)) {
    throw new Error("EAN-13 ön eki 12 rakamdan oluşmalıdır.");
  }

  const sum = [...prefix].reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3),
    0,
  );
  return String((10 - (sum % 10)) % 10);
}

export function ean13FromPrefix(prefix: string): string {
  return `${prefix}${ean13CheckDigit(prefix)}`;
}

export function incrementEan13Prefix(prefix: string): string | null {
  const next = BigInt(prefix) + 1n;
  return next > 999_999_999_999n ? null : next.toString().padStart(12, "0");
}

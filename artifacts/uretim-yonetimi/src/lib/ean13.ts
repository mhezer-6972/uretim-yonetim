const LEFT_PATTERNS = [
  "0001101", "0011001", "0010011", "0111101", "0100011",
  "0110001", "0101111", "0111011", "0110111", "0001011",
];
const MIDDLE_PATTERNS = [
  "0100111", "0110011", "0011011", "0100001", "0011101",
  "0111001", "0000101", "0010001", "0001001", "0010111",
];
const RIGHT_PATTERNS = [
  "1110010", "1100110", "1101100", "1000010", "1011100",
  "1001110", "1010000", "1000100", "1001000", "1110100",
];
const FIRST_DIGIT_PARITY = [
  "LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG",
  "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL",
];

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

export function isValidEan13(value: string): boolean {
  return /^[0-9]{13}$/.test(value) &&
    ean13CheckDigit(value.slice(0, 12)) === value.slice(12);
}

export function ean13Svg(value: string): string {
  if (!isValidEan13(value)) throw new Error("Geçersiz EAN-13 barkodu.");

  let bits = "101";
  const parity = FIRST_DIGIT_PARITY[Number(value[0])];
  for (let index = 1; index <= 6; index += 1) {
    const digit = Number(value[index]);
    bits += parity[index - 1] === "L"
      ? LEFT_PATTERNS[digit]
      : MIDDLE_PATTERNS[digit];
  }
  bits += "01010";
  for (let index = 7; index <= 12; index += 1) {
    bits += RIGHT_PATTERNS[Number(value[index])];
  }
  bits += "101";

  const startX = 11;
  const bars = [...bits].flatMap((bit, index) => {
    if (bit !== "1") return [];
    const isGuard =
      index < 3 ||
      (index >= 45 && index < 50) ||
      index >= 92;
    return [`<rect x="${startX + index}" y="1" width="1" height="${isGuard ? 51 : 45}"/>`];
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="EAN-13 ${value}" viewBox="0 0 117 64" preserveAspectRatio="none"><g fill="#111">${bars}</g><text x="58.5" y="62" text-anchor="middle" font-family="Arial,sans-serif" font-size="8" letter-spacing="1">${value}</text></svg>`;
}

const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
] as const;

const HEIGHT = 48;
const QUIET_ZONE = 10;

export function code128Svg(value: string): string {
  const dataValues = [...value].map((character) => character.charCodeAt(0) - 32);
  if (dataValues.some((code) => code < 0 || code > 95)) {
    throw new Error("Code 128 set B supports printable ASCII characters only.");
  }

  const checksum = dataValues.reduce(
    (sum, code, index) => sum + code * (index + 1),
    104,
  ) % 103;
  const symbols = [104, ...dataValues, checksum, 106];
  const bars: Array<{ x: number; width: number }> = [];
  let x = QUIET_ZONE;

  for (const symbol of symbols) {
    const pattern = CODE128_PATTERNS[symbol];
    if (!pattern) throw new Error(`Unsupported Code 128 symbol: ${symbol}`);
    for (const [elementIndex, widthCode] of [...pattern].entries()) {
      const width = Number(widthCode);
      if (elementIndex % 2 === 0) bars.push({ x, width });
      x += width;
    }
  }

  const svgWidth = x + QUIET_ZONE;
  const rectangles = bars
    .map(({ x: barX, width }) => `<rect x="${barX}" y="0" width="${width}" height="${HEIGHT}"/>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgWidth} ${HEIGHT}" role="img" aria-label="Code 128 paket barkodu"><rect width="${svgWidth}" height="${HEIGHT}" fill="#fff"/><g fill="#111827">${rectangles}</g></svg>`;
}
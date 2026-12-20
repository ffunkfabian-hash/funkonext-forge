/** Width and height from the head of a PNG, GIF, JPEG or WebP file, before the picture is decoded. */
export function pictureSize(b: Uint8Array): [number, number] | null {
  const u16 = (i: number, little = false) => (little ? b[i]! | (b[i + 1]! << 8) : (b[i]! << 8) | b[i + 1]!);
  const u24 = (i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
  if (b.length < 30) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return [((b[16]! << 24) >>> 0) + (b[17]! << 16) + u16(18), ((b[20]! << 24) >>> 0) + (b[21]! << 16) + u16(22)];
  if (b[0] === 0x47 && b[1] === 0x49) return [u16(6, true), u16(8, true)];
  if (b[0] === 0x52 && b[8] === 0x57) {
    const kind = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
    if (kind === "VP8X") return [u24(24) + 1, u24(27) + 1];
    if (kind === "VP8L") return [1 + (u16(21, true) & 0x3fff), 1 + ((((b[22]! >> 6) | (b[23]! << 2) | (b[24]! << 10)) & 0x3fff))];
    if (kind === "VP8 ") return [u16(26, true) & 0x3fff, u16(28, true) & 0x3fff];
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [u16(i + 7), u16(i + 5)];
      i += 2 + u16(i + 2);
    }
  }
  return null;
}

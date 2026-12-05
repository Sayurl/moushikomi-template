let reverseMap: Map<string, number> | undefined;

function shiftJisMap(): Map<string, number> {
  if (reverseMap) return reverseMap;
  const decoder = new TextDecoder("shift_jis", { fatal: true });
  const map = new Map<string, number>();
  const add = (bytes: number[]) => {
    try {
      const value = decoder.decode(new Uint8Array(bytes));
      if ([...value].length === 1 && !map.has(value)) {
        map.set(value, bytes.length === 1 ? bytes[0] : (bytes[0] << 8) | bytes[1]);
      }
    } catch { /* 未定義のバイト列 */ }
  };
  for (let byte = 0; byte <= 0xff; byte++) add([byte]);
  for (const lead of [...range(0x81, 0x9f), ...range(0xe0, 0xfc)]) {
    for (const trail of [...range(0x40, 0x7e), ...range(0x80, 0xfc)]) add([lead, trail]);
  }
  reverseMap = map;
  return map;
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

export function encodeShiftJis(text: string): Uint8Array {
  const map = shiftJisMap();
  const bytes: number[] = [];
  for (const character of text) {
    const code = map.get(character);
    if (code === undefined) {
      const point = character.codePointAt(0)!.toString(16).toUpperCase();
      throw new Error(`Shift_JISで表現できない文字: ${character} (U+${point})`);
    }
    if (code <= 0xff) bytes.push(code);
    else bytes.push(code >> 8, code & 0xff);
  }
  return new Uint8Array(bytes);
}

export function decodeCarrierFile(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("shift_jis").decode(bytes);
  }
}

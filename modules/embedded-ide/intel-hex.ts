export function parseIntelHex(text: string, flashBytes: number): Uint16Array {
  if (text.length > 192 * 1024) throw new Error('Firmware file exceeds 192 KiB.');
  if (!Number.isSafeInteger(flashBytes) || flashBytes < 2 || flashBytes > 32768 || flashBytes % 2) {
    throw new Error('Unsupported firmware memory size.');
  }
  const words = new Uint16Array(flashBytes / 2).fill(0xffff);
  const assigned = new Uint8Array(flashBytes);
  let base = 0;
  let eof = false;
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    const invalid = () => new Error('Invalid Intel HEX record at line ' + (index + 1) + '.');
    if (eof || !/^:(?:[0-9a-f]{2}){5,260}$/i.test(line)) throw invalid();
    const bytes = Uint8Array.from(line.slice(1).match(/../g)!, hex => Number.parseInt(hex, 16));
    const [length, high, low, type] = bytes;
    if (bytes.length !== length! + 5 || (bytes.reduce((total, value) => total + value, 0) & 255)) throw invalid();
    const offset = (high! << 8) | low!;
    const extension = (bytes[4]! << 8) | bytes[5]!;
    switch (type) {
      case 0: {
        const start = base + offset;
        if (start + length! > flashBytes) throw new Error('Firmware exceeds the selected board flash range.');
        for (let byte = 0; byte < length!; byte++) {
          const address = start + byte;
          if (assigned[address]) throw new Error('Firmware contains overlapping data records.');
          assigned[address] = 1;
          const shift = (address & 1) * 8;
          words[address >>> 1] = (words[address >>> 1]! & ~(255 << shift)) | (bytes[byte + 4]! << shift);
        }
        break;
      }
      case 1:
        if (length !== 0 || offset !== 0) throw invalid();
        eof = true;
        break;
      case 2:
      case 4:
        if (length !== 2 || offset !== 0) throw invalid();
        base = extension * (type === 2 ? 16 : 65536);
        break;
      case 3:
      case 5:
        if (length !== 4 || offset !== 0 || bytes.slice(4, 8).some(Boolean)) {
          throw new Error('Only firmware that starts at the board reset vector is supported.');
        }
        break;
      default: throw invalid();
    }
  });
  if (!eof || !assigned[0] || !assigned[1] || words[0] === 0xffff) {
    throw new Error('Firmware needs an end record and an executable reset vector.');
  }
  return words;
}

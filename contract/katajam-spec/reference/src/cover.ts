// Deterministic cover image for a submission: an SVG derived from SHA-256(title).
// Reference algorithm for every kata (docs/spec/domain.md §5); no binary assets in the repo.
import { createHash } from "node:crypto";

export function coverSvg(title: string): string {
  const h = createHash("sha256").update(title, "utf8").digest();
  const hue = (h[0]! * 360) / 256;
  const hue2 = (hue + 40 + (h[1]! % 120)) % 360;
  const cells: string[] = [];
  // 5x5 symmetric identicon from bytes 2..16.
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 3; col++) {
      const on = (h[2 + row * 3 + col]! & 1) === 1;
      if (!on) continue;
      for (const c of col === 2 ? [2] : [col, 4 - col]) {
        cells.push(`<rect x="${20 + c * 32}" y="${20 + row * 32}" width="32" height="32"/>`);
      }
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" role="img">` +
    `<rect width="200" height="200" fill="hsl(${hue.toFixed(1)} 55% 22%)"/>` +
    `<g fill="hsl(${hue2.toFixed(1)} 70% 62%)">${cells.join("")}</g></svg>`
  );
}

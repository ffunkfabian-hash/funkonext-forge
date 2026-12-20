/** Outlines in mm for the fittings of key tags. This file imports nothing, so every other one can use it. */
type TagPoint = [number, number];

export const ellipse = (rx: number, ry: number, y = 0, steps = 64): TagPoint[] =>
  Array.from({ length: steps }, (_, i) => [rx * Math.cos((i * 2 * Math.PI) / steps), y + ry * Math.sin((i * 2 * Math.PI) / steps)]);
export const roundedBox = (w: number, h: number, radius: number, y = 0): TagPoint[] => {
  const r = Math.min(radius, w / 2, h / 2);
  return ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sy], corner) =>
    Array.from({ length: 13 }, (_, i): TagPoint => {
      const a = ((corner + i / 12) * Math.PI) / 2;
      return [sx * (w / 2 - r) + r * Math.cos(a), y + sy * (h / 2 - r) + r * Math.sin(a)];
    }));
};
export const slot = (w: number, h: number, y = 0) => roundedBox(w, h, Math.min(w, h) / 2, y);

/** Clip for a round cord, open to the right; it starts 6 mm left of the middle of the cord. */
export function cordClip(diameter: number): TagPoint[] {
  const [back, tip, chamber, throat] = [6, 4, diameter / 2 + 0.24, (diameter * 0.78) / 2];
  const height = chamber + 1.85;
  const inside = Math.asin(throat / chamber);
  const arc = (rx: number, ry: number, from: number, to: number) =>
    Array.from({ length: 48 }, (_, i): TagPoint => {
      const a = from + ((to - from) * i) / 47;
      return [rx * Math.cos(a), ry * Math.sin(a)];
    });
  return [
    [tip, throat + 0.55], [tip, throat + 1.75], ...arc(back, height, Math.PI / 2, 1.5 * Math.PI),
    [tip, -throat - 1.75], [tip, -throat - 0.55], ...arc(chamber, chamber, -inside, -2 * Math.PI + inside),
  ];
}

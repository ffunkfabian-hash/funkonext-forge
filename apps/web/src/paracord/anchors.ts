import type { Vec3 } from "./types.js";

const ringRadius = 7.6;
const ringCenter = 17.4;
const openingAngle = 0.78;
const bottomTurn = (Math.PI * 1.5 - openingAngle) / (Math.PI * 2);

/** A split key ring with two turns of wire. */
export const splitRing = {
  radius: 0.62,
  points: Array.from({ length: 193 }, (_, i): Vec3 => {
    const turn = (i / 192) * 1.94;
    const angle = openingAngle + Math.PI * 2 * turn;
    return [ringRadius * Math.cos(angle), ringCenter + ringRadius * Math.sin(angle), 1.31 * (turn - bottomTurn - 0.5)];
  }),
};

export const ringPreparation: ReadonlyArray<readonly [string, string]> = [
  ["Kernschnur doppelt nehmen", "Halte die beiden Enden zusammen, bis an der Mitte ein U entsteht. Das ist die Schlaufe, die du durch den Ring schiebst."],
  ["Schlaufe durch den Ring schieben", "Schiebe die gefaltete Mitte von hinten durch die Ringöffnung. Die beiden freien Enden bleiben unterhalb des Rings. Klappe die Schlaufe vorn nach unten."],
  ["Beide Enden durch die Schlaufe führen", "Fädle die zwei freien Enden gemeinsam durch die heruntergeklappte Schlaufe. In der Seitenansicht siehst du, wie sie vor der Schlaufe austreten."],
  ["Ankerstich am Ring festziehen", "Ziehe beide Enden gleichmäßig nach unten. Der Ankerstich legt sich um den Ring. Die beiden Enden bilden den Kern für die Cobra-Reihe."],
  ["Arbeitsfaden hinter den Kern legen", "Lege die Mitte des langen Arbeitsfadens hinter beide Kernstränge. Das linke und das rechte Ende liegen griffbereit neben dem Kern."],
];

const mirror = ([x, y, z]: Vec3): Vec3 => [-x, y, z];
const doubled = (left: Vec3[], middle: Vec3): Vec3[] => [...left, middle, ...left.slice().reverse().map(mirror)];
const armX = 1.17;
const halfRingY = ringCenter - Math.sqrt(ringRadius ** 2 - armX ** 2);
function aroundRing(): Vec3[] {
  const radius = 1.63;
  const arch = (start: number, end: number, offset: number) =>
    Array.from({ length: 7 }, (_, i): Vec3 => {
      const angle = ((start + ((end - start) * i) / 6) * Math.PI) / 180;
      return [-armX, halfRingY + radius * Math.sin(angle), offset + radius * Math.cos(angle)];
    });
  return [...arch(216, 90, -0.67), [-armX, halfRingY + radius, 0], ...arch(90, -46, 0.64)];
}

/** The core cord at the ring in the five stages of the lark's head hitch (0 to 2 loose, 3 and later tight). */
export function ringCore(stage: number, bottom = -21, turnAt: (y: number) => number = () => 0): Vec3[] {
  if (stage === 0) {
    const left: Vec3[] = [[-4.8, -13, -2.8], [-4.5, -4, -2.9], [-4.2, 1.7, -3.0], [-3.35, 5, -3.1], [-1.85, 6.35, -3.05]];
    return doubled(left, [0, 6.75, -3.05]);
  }
  if (stage === 1) {
    const left: Vec3[] = [[-6, -15, -3.7], [-5.65, -4, -4.05], [-4.5, 4.6, -4.2], [-2.8, 8.9, -3.5],
      [-2.4, 12.65, -1.8], [-2.7, 13.2, 1.3], [-4.2, 10.75, 4.1], [-5.25, 5.8, 5.5], [-5, 1, 5.8], [-3.15, -3.1, 5.9]];
    return doubled(left, [0, -4.3, 5.9]);
  }
  if (stage === 2) {
    const left: Vec3[] = [[-3.5, -19, 8.3], [-2.15, -9, 8.45], [-1.85, 0.1, 8.2], [-1.94, 2.35, 6.75], [-2.05, 3.9, 3.2],
      [-2.05, 5.65, -0.15], [-2.03, 7.9, -3.4], [-1.45, 9.5, -3.5], [-1.45, 12.45, -2.25], [-1.9, 13.05, 1.25],
      [-3.65, 10.75, 4.0], [-5.45, 6.4, 5.35], [-5.75, 2.3, 5.55], [-4.55, -1.15, 5.55], [-2.35, -2.55, 5.55]];
    return doubled(left, [0, -2.9, 5.55]);
  }
  const sections = Math.max(2, Math.ceil((-1.4 - bottom) / 2.5));
  const tail = Array.from({ length: sections + 1 }, (_, i): Vec3 => [-armX, bottom + ((-1.4 - bottom) * i) / sections, 0]);
  const left: Vec3[] = [...tail, [-armX, 0.4, 0.55],
    [-armX, 2.4, 2.85], [-armX, 3.8, 4.1], [-armX, 5.55, 3.75], [-armX, 6.6, 2.15],
    [-armX, 7.1, -0.15], [-armX, 7.7, -1.65], ...aroundRing(),
    [-2.28, 8.35, 1.93], [-3.12, 7.65, 2.14], [-3.25, 6.28, 2.14], [-2.87, 4.94, 1.68], [-2.22, 4.16, 1.22], [-1.24, 3.93, 0.84]];
  return doubled(left, [0, 3.9, 0.73]).map(([x, y, z]): Vec3 => {
    const angle = turnAt(y);
    return [x * Math.cos(angle) + z * Math.sin(angle), y, -x * Math.sin(angle) + z * Math.cos(angle)];
  });
}

export function workingStart(side: number): Vec3[] {
  return [[0, 2.3, -2.16], [side * 2.15, 2.05, -2.08], [side * 4.05, 1.47, -1.35], [side * 5.8, 0.65, -0.42], [side * 7, 0, 0]];
}

export const benchClamp = { type: "clamp" as const, y: 8.7, height: 3.2, width: 22.6, jawGap: 1.75 };

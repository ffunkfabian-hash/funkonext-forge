/**
 * Modulkennung der Schrank Forge, getrennt von `cabinet-plan.ts`: Wer nur die Kennung braucht (z. B. die Projektansicht im
 * Studio), lädt so nicht die Planlogik samt Zeichentabelle (rund 37 KB) mit.
 */
export const CABINET_MODULE_ID = "cabinet-planner" as const;

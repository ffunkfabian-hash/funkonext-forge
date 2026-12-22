import { Fragment } from "react";
import { isTranslating, tr, translatePieces } from "@funkonext/contracts";

/** Attribute, die Menschen lesen oder vorgelesen bekommen. */
const TEXT_ATTRIBUTES = ["title", "aria-label", "aria-description", "aria-valuetext", "aria-roledescription", "placeholder", "alt", "label"] as const;
/** Inhalt dieser Elemente ist kein Text der Oberfläche. */
const LITERAL_ELEMENTS = new Set(["script", "style", "code", "pre", "textarea"]);

const isPiece = (child: unknown): child is string | number => typeof child === "string" || typeof child === "number";
/** Zeichnet nichts und trennt deshalb auch keinen Satz. */
const isBlank = (child: unknown) => child === null || child === undefined || typeof child === "boolean";

function translateChildren(children: unknown): unknown {
  if (typeof children === "string") return tr(children);
  if (!Array.isArray(children)) return children;
  const result: unknown[] = [...children];
  let run: number[] = [];
  const flush = () => {
    if (run.length > 0) {
      const translated = translatePieces(run.map((i) => children[i] as string | number));
      run.forEach((i, n) => { result[i] = translated[n]; });
    }
    run = [];
  };
  children.forEach((child, i) => {
    if (isPiece(child)) run.push(i);
    else if (!isBlank(child)) {
      flush();
      // A list inside the text, such as {names.map(...)}
      if (Array.isArray(child) && child.some((entry) => typeof entry === "string")) {
        result[i] = child.map((entry) => (typeof entry === "string" ? tr(entry) : entry));
      }
    }
  });
  flush();
  return result;
}

/** Übersetzt, was ein HTML-Element anzeigt. Eigene Bausteine reichen ihre Texte an solche Elemente weiter. */
export function translateProps<P>(type: unknown, props: P): P {
  if (!isTranslating() || !props || typeof props !== "object") return props;
  const host = typeof type === "string";
  if (!host && type !== Fragment) return props;
  const source = props as Record<string, unknown>;
  if (source.translate === "no") return props;
  const next: Record<string, unknown> = { ...source };
  if (host) {
    for (const name of TEXT_ATTRIBUTES) {
      if (typeof source[name] === "string") next[name] = tr(source[name]);
    }
    if (LITERAL_ELEMENTS.has(type)) return next as P;
  }
  if ("children" in source) next.children = translateChildren(source.children);
  return next as P;
}

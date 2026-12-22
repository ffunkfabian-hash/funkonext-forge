import React from "react";
import { resolveSelectableLocale } from "@funkonext/contracts";
import { createRoot } from "react-dom/client";
import "../../../packages/ui/src/tokens.css";
import { App } from "./App.js";
import { readSetting } from "./browser-settings.js";
import { ErrorBoundary } from "./ErrorBoundary.js";
import { activateLocale, activeLocale } from "./i18n/index.js";

const wanted = resolveSelectableLocale(readSetting("fnx-locale"));
const MAX_WAIT_MS = 8000;
// Without the dictionary the page still works, only in German. A connection that hangs must not leave it empty.
await Promise.race([activateLocale(wanted).catch(() => {}), new Promise((resolve) => setTimeout(resolve, MAX_WAIT_MS))]);
// What arrives later would translate half a page
if (activeLocale() !== wanted) void activateLocale("de");

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

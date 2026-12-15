import React from "react";
import { createRoot } from "react-dom/client";
import "../../../packages/ui/src/tokens.css";
import { App } from "./App.js";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

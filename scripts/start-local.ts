// Starts the server on the own computer, with accounts for trying out every role. Used by Funkonext-Forge-starten.bat.
import path from "node:path";
import { accountTable, ensureLocalAccounts, refusal } from "./local-accounts.js";

const dbPath = process.env.FORGE_DB_PATH || "./data/funkonext-forge.sqlite";
const reason = refusal(process.env);
const accounts = reason ? [] : ensureLocalAccounts(dbPath, path.join(path.dirname(dbPath), "testkonten.json"));

await import("../apps/api/src/server.js");

if (reason) {
  console.log(reason);
} else {
  const show = () =>
    console.log(`\nTestkonten (nur auf diesem PC):\n${accountTable(accounts)}\n\nEin Code gilt mindestens 30 Sekunden. Für einen neuen hier die Eingabetaste drücken.\n`);
  show();
  // Without a window there is nobody to press a key
  if (process.stdin.isTTY) process.stdin.on("data", show);
}

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApiApp } from "../apps/api/src/app.js";
import { getParametricCatalogLibrary } from "../apps/api/src/catalog-library.js";
import type { AuthActor } from "../packages/core/src/index.js";

const email = "version@module.test";

function open(dir: string) {
  return createApiApp({ dbPath: join(dir, "t.sqlite"), storageDir: join(dir, "store") }).platform;
}

/** Turns a fresh database into one written by version 1.0.0 of the generators. */
function downgrade(dir: string, disabled: string) {
  const platform = open(dir);
  const db = platform.db.db;
  platform.identity.register({ email, password: "Password1234!x", displayName: "Version" });
  const userId = String((db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string }).id);
  db.prepare("UPDATE users SET account_state = 'active' WHERE id = ?").run(userId);
  const actor: AuthActor = {
    userId, role: "user", accountState: "active", mfaEnabled: false, mfaVerified: false, moderatorScopes: { modules: [], languages: [], categories: [] },
  };
  const project = platform.projects.create(actor, { title: "Alt", moduleId: "hinge-box" });
  db.prepare("UPDATE project_revisions SET module_version = '1.0.0'").run();
  // Prüfkörper und Schrank Forge gibt es erst als 1.0.0, für sie gibt es keine Vorversion
  db.prepare("UPDATE module_releases SET module_version = '1.0.0', release_id = module_id || '-alt', build_hash = 'alter-build-hash' WHERE module_id NOT IN ('core-reference-coupon', 'cabinet-planner')").run();
  db.prepare("UPDATE module_releases SET enabled = 0 WHERE module_id = ?").run(disabled);
  platform.close();
  return { actor, project };
}

describe("Neue Modulversion", () => {
  it("öffnet, speichert und exportiert Projekte der Vorversion und vermerkt die Version im Export", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fnx-version-"));
    try {
      const { actor, project } = downgrade(dir, "swap-tags");
      const platform = open(dir);
      expect(platform.projects.getRevisionRow(project.projectId, project.revisionId).moduleVersion).toBe("1.0.0");

      const job = await platform.exports.createAndRunExport(actor, { projectId: project.projectId, format: "stl-zip" });
      expect(job.status).toBe("succeeded");
      const manifest = JSON.parse(String((platform.db.db.prepare("SELECT manifest_json FROM export_jobs").get() as { manifest_json: string }).manifest_json));
      expect(manifest).toMatchObject({ generatorVersion: "hinge-box@1.1.0", savedWithVersion: "hinge-box@1.0.0" });

      const old = platform.projects.getRevisionRow(project.projectId, project.revisionId);
      const saved = platform.projects.saveRevision(actor, project.projectId, { expectedRevisionCounter: 1, parameters: old.parameters });
      expect(platform.projects.getRevisionRow(project.projectId, saved.revisionId).moduleVersion).toBe("1.1.0");
      platform.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("ein vom Admin abgeschaltetes Modul bleibt nach dem Update aus, und jede Version steht nur einmal in der Liste", () => {
    const dir = mkdtempSync(join(tmpdir(), "fnx-version-"));
    try {
      downgrade(dir, "swap-tags");
      const platform = open(dir);
      const releases = platform.registry.listAllReleases();
      expect(releases.filter((r) => !r.enabled).map((r) => `${r.moduleId}@${r.moduleVersion}`)).toEqual(["swap-tags@1.1.0"]);
      expect(new Set(releases.map((r) => r.moduleId)).size).toBe(releases.length);
      expect(releases.every((r) => r.runtimeAvailable)).toBe(true);
      expect(platform.registry.isReleaseEnabled("swap-tags", "1.0.0")).toBe(false);
      platform.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("der Katalog nennt die installierte Version", () => {
    const { platform } = createApiApp();
    const wrong = getParametricCatalogLibrary().filter((e) => platform.registry.get(e.moduleId)?.manifest.moduleVersion !== e.moduleVersion);
    expect(wrong.map((e) => e.slug)).toEqual([]);
    platform.close();
  });
});

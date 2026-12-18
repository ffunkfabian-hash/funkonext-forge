/**
 * Conflict clause for the templates that ship with the program: an existing database takes over changed texts and
 * parameters on the next start. Entries an administrator edited or withdrew stay as they are (`published_by` is set
 * and `updated_at` moves on; the second check also holds after that account was deleted).
 */
export const REFRESH_BUILTIN_CATALOG_ENTRY_SQL = `ON CONFLICT(slug) DO UPDATE SET
  template_id = excluded.template_id, template_revision_id = excluded.template_revision_id,
  module_id = excluded.module_id, module_version = excluded.module_version,
  title = excluded.title, summary = excluded.summary, use_case = excluded.use_case, category = excluded.category,
  approximate_dimensions_mm = excluded.approximate_dimensions_mm, preview_svg = excluded.preview_svg,
  recipe_snapshot_json = excluded.recipe_snapshot_json, license = excluded.license
WHERE public_catalog_entries.published_by IS NULL
  AND public_catalog_entries.updated_at = public_catalog_entries.created_at`;

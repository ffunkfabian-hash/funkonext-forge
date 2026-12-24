import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

export interface Migration {
  id: string;
  sql: string;
}

export const CORE_MIGRATIONS: Migration[] = [
  {
    id: "001_identity_sessions_mfa",
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        pending_email TEXT,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('user','moderator','admin')) DEFAULT 'user',
        account_state TEXT NOT NULL CHECK (account_state IN ('pending_verification','active','suspended','deletion_pending')) DEFAULT 'pending_verification',
        locale TEXT NOT NULL DEFAULT 'de',
        theme TEXT NOT NULL DEFAULT 'system',
        mfa_enabled INTEGER NOT NULL DEFAULT 0,
        mfa_secret TEXT,
        mfa_recovery_hashes_json TEXT NOT NULL DEFAULT '[]',
        moderator_scopes_json TEXT NOT NULL DEFAULT '{"modules":[],"languages":[],"categories":[]}',
        profile_bio TEXT NOT NULL DEFAULT '',
        profile_public_fields_json TEXT NOT NULL DEFAULT '{"displayName":true,"bio":false}',
        deletion_requested_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        csrf_token TEXT NOT NULL,
        mfa_verified INTEGER NOT NULL DEFAULT 0,
        user_agent TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS auth_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        purpose TEXT NOT NULL CHECK (purpose IN ('verify_email','reset_password','change_email')),
        target_email TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT
      );

      CREATE TABLE IF NOT EXISTS email_outbox (
        id TEXT PRIMARY KEY,
        recipient_email TEXT NOT NULL,
        template TEXT NOT NULL,
        subject TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued','sent','failed','dev_captured')) DEFAULT 'queued',
        error_message TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    id: "002_modules_standards_projects_assets",
    sql: `
      CREATE TABLE IF NOT EXISTS module_releases (
        release_id TEXT PRIMARY KEY,
        module_id TEXT NOT NULL,
        module_version TEXT NOT NULL,
        core_contract_version TEXT NOT NULL,
        schema_version TEXT NOT NULL,
        build_hash TEXT NOT NULL,
        engine_version TEXT NOT NULL,
        library_versions_json TEXT NOT NULL,
        quality_profiles_json TEXT NOT NULL,
        manifest_json TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        published_at TEXT NOT NULL,
        UNIQUE(module_id, module_version)
      );

      CREATE TABLE IF NOT EXISTS reference_standards (
        revision_id TEXT PRIMARY KEY,
        stable_id TEXT NOT NULL,
        source_kind TEXT NOT NULL CHECK (source_kind IN ('platform_defined','user_measured','manufacturer_documented','standard_documented')),
        source_verification_status TEXT NOT NULL CHECK (source_verification_status IN ('not_applicable','unverified','verified','disputed')),
        title TEXT NOT NULL,
        edition_or_version TEXT NOT NULL,
        source_url_or_proof TEXT NOT NULL,
        scope TEXT NOT NULL,
        parameters_json TEXT NOT NULL,
        units TEXT NOT NULL CHECK (units = 'mm') DEFAULT 'mm',
        rights_note TEXT NOT NULL,
        created_by TEXT REFERENCES users(id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        storage_key TEXT NOT NULL UNIQUE,
        original_filename TEXT NOT NULL,
        media_type TEXT NOT NULL,
        byte_size INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        origin TEXT NOT NULL DEFAULT 'user_upload',
        license_note TEXT NOT NULL DEFAULT 'Eigene Datei',
        archived_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reference_objects (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        current_revision_id TEXT,
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reference_object_revisions (
        revision_id TEXT PRIMARY KEY,
        reference_object_id TEXT NOT NULL REFERENCES reference_objects(id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        description TEXT NOT NULL DEFAULT '',
        measurement_schema_id TEXT NOT NULL,
        measured_values_json TEXT NOT NULL,
        measurement_method TEXT NOT NULL,
        uncertainty_mm REAL,
        evidence_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        source_kind TEXT NOT NULL DEFAULT 'user_measured',
        version_number INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS print_profiles (
        id TEXT PRIMARY KEY,
        owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        is_system_preset INTEGER NOT NULL DEFAULT 0,
        current_revision_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS print_profile_revisions (
        revision_id TEXT PRIMARY KEY,
        print_profile_id TEXT NOT NULL REFERENCES print_profiles(id) ON DELETE CASCADE,
        printer_name TEXT NOT NULL,
        build_volume_mm_json TEXT NOT NULL,
        nozzle_mm REAL NOT NULL,
        layer_height_mm REAL NOT NULL,
        material_profile_revision_id TEXT,
        material_name TEXT,
        orientation TEXT NOT NULL DEFAULT 'flat_z0',
        supports_required INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        version_number INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS style_presets (
        id TEXT PRIMARY KEY,
        owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        current_revision_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS style_preset_revisions (
        revision_id TEXT PRIMARY KEY,
        style_preset_id TEXT NOT NULL REFERENCES style_presets(id) ON DELETE CASCADE,
        tokens_json TEXT NOT NULL,
        version_number INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        module_id TEXT NOT NULL,
        folder TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]',
        favorite INTEGER NOT NULL DEFAULT 0,
        current_revision_id TEXT,
        revision_counter INTEGER NOT NULL DEFAULT 0,
        archived_at TEXT,
        trashed_at TEXT,
        source_origin_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS project_revisions (
        revision_id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        parent_revision_id TEXT,
        revision_number INTEGER NOT NULL,
        milestone_label TEXT,
        is_autosave INTEGER NOT NULL DEFAULT 0,
        core_contract_version TEXT NOT NULL,
        module_id TEXT NOT NULL,
        module_version TEXT NOT NULL,
        schema_version TEXT NOT NULL,
        units TEXT NOT NULL CHECK (units = 'mm') DEFAULT 'mm',
        coordinate_system TEXT NOT NULL CHECK (coordinate_system = 'RH_Z_UP') DEFAULT 'RH_Z_UP',
        parameters_json TEXT NOT NULL,
        asset_refs_json TEXT NOT NULL DEFAULT '[]',
        reference_object_revision_ids_json TEXT NOT NULL DEFAULT '[]',
        style_preset_revision_id TEXT,
        print_profile_revision_id TEXT,
        dependency_manifest_json TEXT NOT NULL,
        input_digest TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS project_shares (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        revision_id TEXT NOT NULL REFERENCES project_revisions(revision_id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        share_code TEXT NOT NULL UNIQUE,
        allowed_recipient_ids_json TEXT NOT NULL DEFAULT '[]',
        allow_remix INTEGER NOT NULL DEFAULT 0,
        purpose TEXT NOT NULL CHECK (purpose IN ('member_share','support_access')) DEFAULT 'member_share',
        support_ticket_id TEXT,
        expires_at TEXT,
        revoked_at TEXT,
        created_at TEXT NOT NULL
      );
    `,
  },
  {
    id: "003_exports_batches_fittests_journal",
    sql: `
      CREATE TABLE IF NOT EXISTS export_jobs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        revision_id TEXT NOT NULL REFERENCES project_revisions(revision_id) ON DELETE CASCADE,
        idempotency_key TEXT,
        format TEXT NOT NULL CHECK (format IN ('stl','3mf','stl-zip','forge-project-json','forge-project-zip')),
        quality_profile TEXT NOT NULL DEFAULT 'export',
        status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancel_requested','cancelled')) DEFAULT 'queued',
        input_digest TEXT NOT NULL,
        engine_version TEXT NOT NULL,
        accepted_warnings_json TEXT NOT NULL DEFAULT '[]',
        manifest_json TEXT,
        artifact_storage_key TEXT,
        artifact_filename TEXT,
        artifact_sha256 TEXT,
        artifact_bytes INTEGER,
        error_json TEXT,
        expires_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(owner_id, idempotency_key)
      );

      CREATE TABLE IF NOT EXISTS batch_jobs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        base_revision_id TEXT NOT NULL REFERENCES project_revisions(revision_id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancel_requested','cancelled')) DEFAULT 'queued',
        items_json TEXT NOT NULL,
        manifest_json TEXT,
        artifact_storage_key TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS fit_tests (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        basis_revision_id TEXT NOT NULL REFERENCES project_revisions(revision_id) ON DELETE CASCADE,
        feature_id TEXT NOT NULL,
        reference_object_revision_id TEXT,
        print_profile_revision_id TEXT,
        material_profile_revision_id TEXT,
        orientation TEXT NOT NULL DEFAULT 'flat_z0',
        fit_definition_json TEXT NOT NULL,
        variants_json TEXT NOT NULL,
        geometry_digest TEXT NOT NULL,
        is_printed_result INTEGER NOT NULL DEFAULT 0,
        selected_variant_id TEXT,
        result_status TEXT NOT NULL CHECK (result_status IN ('not_run','passed','failed','inconclusive')) DEFAULT 'not_run',
        result_notes TEXT NOT NULL DEFAULT '',
        photo_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        applied_revision_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS print_journal (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        revision_id TEXT REFERENCES project_revisions(revision_id) ON DELETE SET NULL,
        print_profile_revision_id TEXT,
        title TEXT NOT NULL,
        orientation TEXT NOT NULL DEFAULT 'flat_z0',
        outcome TEXT NOT NULL CHECK (outcome IN ('passed','failed','inconclusive')) DEFAULT 'passed',
        rework_notes TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        photo_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );
    `,
  },
  {
    id: "004_community_moderation_admin_audit",
    sql: `
      CREATE TABLE IF NOT EXISTS public_catalog_entries (
        slug TEXT PRIMARY KEY,
        template_id TEXT NOT NULL,
        template_revision_id TEXT NOT NULL,
        module_id TEXT NOT NULL,
        module_version TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        use_case TEXT NOT NULL,
        category TEXT NOT NULL,
        approximate_dimensions_mm TEXT NOT NULL,
        preview_svg TEXT NOT NULL,
        recipe_snapshot_json TEXT NOT NULL,
        license TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft','published','withdrawn')) DEFAULT 'draft',
        sort_order INTEGER NOT NULL DEFAULT 100,
        published_by TEXT REFERENCES users(id),
        published_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS community_submissions (
        id TEXT PRIMARY KEY,
        author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        source_revision_id TEXT NOT NULL,
        publication_revision_id TEXT NOT NULL,
        submission_kind TEXT NOT NULL CHECK (submission_kind IN ('model_recipe','make_photo')) DEFAULT 'model_recipe',
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        category TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        license TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        snapshot_digest TEXT NOT NULL,
        submission_state TEXT NOT NULL CHECK (submission_state IN ('submitted','in_review','changes_requested','approved','rejected','withdrawn','superseded')) DEFAULT 'submitted',
        rule_version TEXT NOT NULL DEFAULT '1.0',
        version_counter INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS community_posts (
        id TEXT PRIMARY KEY,
        submission_id TEXT NOT NULL UNIQUE REFERENCES community_submissions(id),
        author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        module_id TEXT NOT NULL,
        post_kind TEXT NOT NULL CHECK (post_kind IN ('model_recipe','make_photo')),
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        category TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        license TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        snapshot_digest TEXT NOT NULL,
        publication_state TEXT NOT NULL CHECK (publication_state IN ('unpublished','published','hidden','withdrawn','archived')) DEFAULT 'published',
        public_catalog_recommended INTEGER NOT NULL DEFAULT 0,
        likes_count INTEGER NOT NULL DEFAULT 0,
        remixes_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS community_reactions (
        post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reaction TEXT NOT NULL DEFAULT 'like',
        created_at TEXT NOT NULL,
        PRIMARY KEY (post_id, user_id, reaction)
      );

      CREATE TABLE IF NOT EXISTS community_comments (
        id TEXT PRIMARY KEY,
        post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body TEXT NOT NULL,
        hidden_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS community_reports (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        target_type TEXT NOT NULL CHECK (target_type IN ('post','comment','profile')),
        target_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        case_id TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS moderation_cases (
        id TEXT PRIMARY KEY,
        case_type TEXT NOT NULL CHECK (case_type IN ('submission','report','appeal')),
        target_id TEXT NOT NULL,
        subject_author_id TEXT,
        module_id TEXT,
        language TEXT NOT NULL DEFAULT 'de',
        category TEXT NOT NULL DEFAULT 'general',
        priority TEXT NOT NULL CHECK (priority IN ('low','normal','high','urgent')) DEFAULT 'normal',
        case_state TEXT NOT NULL CHECK (case_state IN ('open','claimed','in_review','awaiting_author','escalated','decided','closed')) DEFAULT 'open',
        assigned_to TEXT REFERENCES users(id),
        lock_expires_at TEXT,
        version_counter INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS moderation_decisions (
        id TEXT PRIMARY KEY,
        case_id TEXT NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
        actor_id TEXT NOT NULL REFERENCES users(id),
        target_version TEXT NOT NULL,
        rule_version TEXT NOT NULL,
        action TEXT NOT NULL,
        effect TEXT NOT NULL,
        author_message TEXT NOT NULL DEFAULT '',
        reporter_message TEXT NOT NULL DEFAULT '',
        internal_note TEXT NOT NULL DEFAULT '',
        checklist_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS community_restrictions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        case_key TEXT NOT NULL,
        scopes_json TEXT NOT NULL,
        reason TEXT NOT NULL,
        issued_by TEXT NOT NULL REFERENCES users(id),
        issued_by_role TEXT NOT NULL,
        starts_at TEXT NOT NULL,
        ends_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS moderation_appeals (
        id TEXT PRIMARY KEY,
        appellant_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        decision_id TEXT NOT NULL REFERENCES moderation_decisions(id),
        original_decider_id TEXT NOT NULL REFERENCES users(id),
        reason TEXT NOT NULL,
        appeal_state TEXT NOT NULL CHECK (appeal_state IN ('submitted','in_review','upheld','overturned','closed')) DEFAULT 'submitted',
        decided_by TEXT REFERENCES users(id),
        decision_note TEXT NOT NULL DEFAULT '',
        internal_note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        link TEXT,
        read_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS support_tickets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        category TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open','in_progress','waiting_user','resolved','closed')) DEFAULT 'open',
        priority TEXT NOT NULL DEFAULT 'normal',
        assigned_to TEXT REFERENCES users(id),
        project_share_id TEXT REFERENCES project_shares(id),
        internal_notes_json TEXT NOT NULL DEFAULT '[]',
        messages_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS platform_settings (
        key TEXT PRIMARY KEY,
        version INTEGER NOT NULL DEFAULT 1,
        value_json TEXT NOT NULL,
        updated_by TEXT REFERENCES users(id),
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS translations_overrides (
        locale TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('verified','needs_review')) DEFAULT 'verified',
        updated_by TEXT REFERENCES users(id),
        updated_at TEXT NOT NULL,
        PRIMARY KEY (locale, key)
      );

      CREATE TABLE IF NOT EXISTS faq_entries (
        id TEXT PRIMARY KEY,
        locale TEXT NOT NULL DEFAULT 'de',
        question TEXT NOT NULL,
        answer TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 10,
        status TEXT NOT NULL CHECK (status IN ('draft','published')) DEFAULT 'published',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT REFERENCES users(id),
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id TEXT NOT NULL,
        case_id TEXT,
        summary TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS domain_events (
        event_id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        contract_version TEXT NOT NULL,
        aggregate_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        processed_at TEXT,
        created_at TEXT NOT NULL
      );
    `,
  },
  {
    id: "005_external_media_urls",
    sql: `
      ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '';
      ALTER TABLE community_submissions ADD COLUMN cover_image_url TEXT NOT NULL DEFAULT '';
      ALTER TABLE community_posts ADD COLUMN cover_image_url TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    id: "006_social_collections_likes_saves",
    sql: `
      CREATE TABLE IF NOT EXISTS catalog_likes (
        slug TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (slug, user_id)
      );

      CREATE TABLE IF NOT EXISTS saved_items (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_type TEXT NOT NULL CHECK (item_type IN ('catalog_model','community_post','user_collection')),
        target_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(user_id, item_type, target_id)
      );

      CREATE TABLE IF NOT EXISTS user_collections (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'Allgemein',
        tags_json TEXT NOT NULL DEFAULT '[]',
        visibility TEXT NOT NULL CHECK (visibility IN ('private','public')) DEFAULT 'public',
        likes_count INTEGER NOT NULL DEFAULT 0,
        saves_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_collection_items (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES user_collections(id) ON DELETE CASCADE,
        item_type TEXT NOT NULL CHECK (item_type IN ('catalog_model','community_post')),
        target_id TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        added_at TEXT NOT NULL,
        UNIQUE(collection_id, item_type, target_id)
      );

      CREATE TABLE IF NOT EXISTS user_collection_likes (
        collection_id TEXT NOT NULL REFERENCES user_collections(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (collection_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS community_reports_v2 (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        target_type TEXT NOT NULL CHECK (target_type IN ('post','comment','profile','collection','catalog_model')),
        target_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        case_id TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO community_reports_v2 (id, reporter_id, target_type, target_id, reason, details, case_id, created_at)
      SELECT id, reporter_id, target_type, target_id, reason, details, case_id, created_at FROM community_reports;
      DROP TABLE community_reports;
      ALTER TABLE community_reports_v2 RENAME TO community_reports;
    `,
  },
  {
    id: "007_content_safety_rights_takedown",
    sql: `
      CREATE TABLE IF NOT EXISTS safety_events (
        id TEXT PRIMARY KEY,
        actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        ip_hash TEXT NOT NULL DEFAULT '',
        surface TEXT NOT NULL,
        severity TEXT NOT NULL CHECK (severity IN ('blocked','review_flag','trademark_notice')),
        category TEXT NOT NULL,
        matched_rule TEXT NOT NULL,
        snippet TEXT NOT NULL DEFAULT '',
        target_id TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('logged','reviewed','dismissed')) DEFAULT 'logged',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_safety_events_created ON safety_events(created_at DESC);

      CREATE TABLE IF NOT EXISTS rights_confirmations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        action_type TEXT NOT NULL CHECK (action_type IN ('svg_upload','community_submit','user_collection_publish')),
        target_id TEXT NOT NULL,
        rights_statement_version TEXT NOT NULL,
        confirmed_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_rights_conf_user ON rights_confirmations(user_id, confirmed_at DESC);

      CREATE TABLE IF NOT EXISTS takedown_reports (
        id TEXT PRIMARY KEY,
        reference_code TEXT NOT NULL UNIQUE,
        reporter_name TEXT NOT NULL,
        reporter_email TEXT NOT NULL,
        reporter_role TEXT NOT NULL CHECK (reporter_role IN ('rights_holder','authorized_rep','citizen')) DEFAULT 'citizen',
        target_url_or_slug TEXT NOT NULL,
        reason_category TEXT NOT NULL,
        description TEXT NOT NULL,
        good_faith_confirmed INTEGER NOT NULL DEFAULT 1,
        moderation_case_id TEXT REFERENCES moderation_cases(id) ON DELETE SET NULL,
        status TEXT NOT NULL CHECK (status IN ('open','resolved','rejected')) DEFAULT 'open',
        resolution_note TEXT NOT NULL DEFAULT '',
        ip_hash TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      ALTER TABLE user_collections ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'approved';
      ALTER TABLE user_collections ADD COLUMN moderation_reason TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    id: "008_community_social_makes_follows",
    sql: `
      CREATE TABLE IF NOT EXISTS user_follows (
        follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (follower_id, followee_id),
        CHECK (follower_id != followee_id)
      );

      CREATE INDEX IF NOT EXISTS idx_user_follows_followee ON user_follows(followee_id);

      CREATE TABLE IF NOT EXISTS community_makes (
        id TEXT PRIMARY KEY,
        author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        target_type TEXT NOT NULL CHECK (target_type IN ('catalog_model','community_post')),
        target_id TEXT NOT NULL,
        printer_name TEXT NOT NULL DEFAULT '3D-Drucker',
        material_name TEXT NOT NULL DEFAULT 'PLA',
        nozzle_mm REAL NOT NULL DEFAULT 0.4,
        fit_rating TEXT NOT NULL CHECK (fit_rating IN ('perfect','slightly_tight','slightly_loose','needs_tuning')) DEFAULT 'perfect',
        print_note TEXT NOT NULL DEFAULT '',
        photo_url TEXT NOT NULL DEFAULT '',
        moderation_status TEXT NOT NULL CHECK (moderation_status IN ('approved','hidden')) DEFAULT 'approved',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_community_makes_target ON community_makes(target_type, target_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_community_makes_author ON community_makes(author_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS community_reports_v3 (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        target_type TEXT NOT NULL CHECK (target_type IN ('post','comment','profile','collection','catalog_model','make')),
        target_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        case_id TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO community_reports_v3 (id, reporter_id, target_type, target_id, reason, details, case_id, created_at)
      SELECT id, reporter_id, target_type, target_id, reason, details, case_id, created_at FROM community_reports;
      DROP TABLE community_reports;
      ALTER TABLE community_reports_v3 RENAME TO community_reports;
    `,
  },
  {
    id: "009_state_before_deletion",
    sql: `
      ALTER TABLE users ADD COLUMN state_before_deletion TEXT;
    `,
  },
  {
    id: "010_media_uploads",
    sql: `
      CREATE TABLE IF NOT EXISTS media_uploads (
        url TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_media_uploads_owner ON media_uploads(owner_id);
    `,
  },
  {
    // A renewed second factor waits here until its first code was entered; the old one stays valid meanwhile
    id: "011_mfa_pending",
    sql: `
      ALTER TABLE users ADD COLUMN mfa_pending_secret TEXT;
      ALTER TABLE users ADD COLUMN mfa_pending_recovery_json TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    // Notifications that name a member disappear with that member. Older ones are assigned through the print they
    // report, which carries the same time stamp; where it is gone, the name is taken out.
    // Images from before migration 010 get their owner, unless several members use the same address.
    id: "012_notification_actor_media_owner_revision_index",
    sql: `
      ALTER TABLE notifications ADD COLUMN actor_id TEXT REFERENCES users(id) ON DELETE CASCADE;
      UPDATE notifications
         SET actor_id = (SELECT m.author_id FROM community_makes m WHERE m.created_at = notifications.created_at)
       WHERE kind = 'community.new_make';
      UPDATE notifications
         SET body = 'Ein Mitglied' || substr(body, instr(body, ' hat „'))
       WHERE kind = 'community.new_make' AND actor_id IS NULL AND instr(body, ' hat „') > 0;

      INSERT OR IGNORE INTO media_uploads (url, owner_id, purpose, created_at)
      SELECT url, MIN(owner), MIN(purpose), strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM (
        SELECT avatar_url AS url, id AS owner, 'avatar' AS purpose FROM users
        UNION ALL SELECT cover_image_url, author_id, 'community_photo' FROM community_submissions
        UNION ALL SELECT cover_image_url, author_id, 'community_photo' FROM community_posts
      )
      WHERE url LIKE '/api/v1/media/public/%' OR url LIKE 'https://res.cloudinary.com/%/funkonext-forge/%'
      GROUP BY url HAVING COUNT(DISTINCT owner) = 1;

      CREATE INDEX IF NOT EXISTS idx_project_revisions_project ON project_revisions(project_id);
    `,
  },
  {
    // Lookups by owner and the cascades of a deletion otherwise read whole tables.
    // Expiry dates are compared as text. A share whose date is not one never ended, so it ends here.
    id: "013_lookup_indexes_share_expiry",
    sql: `
      CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id, updated_at);
      CREATE INDEX IF NOT EXISTS idx_assets_owner ON assets(owner_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_reference_objects_owner ON reference_objects(owner_id);
      CREATE INDEX IF NOT EXISTS idx_reference_object_revisions_object ON reference_object_revisions(reference_object_id);
      CREATE INDEX IF NOT EXISTS idx_print_profile_revisions_profile ON print_profile_revisions(print_profile_id);
      CREATE INDEX IF NOT EXISTS idx_project_shares_project ON project_shares(project_id);
      CREATE INDEX IF NOT EXISTS idx_project_shares_revision ON project_shares(revision_id);
      CREATE INDEX IF NOT EXISTS idx_project_shares_owner ON project_shares(owner_id);
      CREATE INDEX IF NOT EXISTS idx_export_jobs_owner ON export_jobs(owner_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_export_jobs_project ON export_jobs(project_id);
      CREATE INDEX IF NOT EXISTS idx_export_jobs_revision ON export_jobs(revision_id);
      CREATE INDEX IF NOT EXISTS idx_batch_jobs_owner ON batch_jobs(owner_id);
      CREATE INDEX IF NOT EXISTS idx_batch_jobs_project ON batch_jobs(project_id);
      CREATE INDEX IF NOT EXISTS idx_batch_jobs_revision ON batch_jobs(base_revision_id);
      CREATE INDEX IF NOT EXISTS idx_fit_tests_owner ON fit_tests(owner_id);
      CREATE INDEX IF NOT EXISTS idx_fit_tests_project ON fit_tests(project_id);
      CREATE INDEX IF NOT EXISTS idx_fit_tests_revision ON fit_tests(basis_revision_id);
      CREATE INDEX IF NOT EXISTS idx_print_journal_owner ON print_journal(owner_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_print_journal_project ON print_journal(project_id);
      CREATE INDEX IF NOT EXISTS idx_print_journal_revision ON print_journal(revision_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id);
      CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id);
      CREATE INDEX IF NOT EXISTS idx_community_submissions_author ON community_submissions(author_id);
      CREATE INDEX IF NOT EXISTS idx_community_submissions_project ON community_submissions(project_id);
      CREATE INDEX IF NOT EXISTS idx_community_posts_author ON community_posts(author_id);
      CREATE INDEX IF NOT EXISTS idx_community_comments_post ON community_comments(post_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_community_restrictions_user ON community_restrictions(user_id);
      CREATE INDEX IF NOT EXISTS idx_moderation_cases_target ON moderation_cases(target_id);
      CREATE INDEX IF NOT EXISTS idx_moderation_decisions_case ON moderation_decisions(case_id);
      CREATE INDEX IF NOT EXISTS idx_community_reports_case ON community_reports(case_id);
      CREATE INDEX IF NOT EXISTS idx_user_collections_owner ON user_collections(owner_id);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
      CREATE INDEX IF NOT EXISTS idx_domain_events_open ON domain_events(created_at) WHERE processed_at IS NULL;

      UPDATE project_shares SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE revoked_at IS NULL AND expires_at IS NOT NULL
         AND expires_at NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*';

      UPDATE project_shares SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE revoked_at IS NULL AND support_ticket_id IN (SELECT id FROM support_tickets WHERE status = 'closed');
    `,
  },
  {
    // Customizing and downloading need an account now. Answers an admin has rewritten stay as they are.
    id: "014_faq_account_needed",
    sql: `
      UPDATE faq_entries SET question = 'Was kostet Funkonext Forge?',
             answer = 'Zurzeit nichts. Alle Vorlagen kannst du ohne Konto ansehen. Zum Anpassen, Speichern und Herunterladen brauchst du ein kostenloses Konto. Wasserzeichen gibt es nicht.'
       WHERE id = 'faq-free' AND answer = 'Ja. Alle normalen Funktionen — einschließlich eigener Projekte, Versionen, Passproben sowie STL- und 3MF-Export — sind ohne Abo, Credits oder Wasserzeichen kostenlos.';
      UPDATE faq_entries SET question = 'What does Funkonext Forge cost?',
             answer = 'Nothing at the moment. You can look at every template without an account. To customize, save and download you need a free account. There are no watermarks.'
       WHERE id = 'faq-free-en' AND answer = 'Yes. All standard creation, revision, fit-test, and STL/3MF export features are completely free with no paywalls, credits, or watermarks.';
    `,
  },
];

export class ForgeDatabase {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;

  constructor(dbPath = ":memory:") {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") {
      mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    // The worker and the backup open the same file. Wait for them instead of failing at once.
    this.db.exec("PRAGMA busy_timeout = 5000;");
    if (dbPath !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
    }
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS _migrations (
        id TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);
    const applied = new Set(
      (this.db.prepare("SELECT id FROM _migrations").all() as Array<{ id: string }>).map((r) => r.id)
    );
    for (const mig of CORE_MIGRATIONS) {
      if (applied.has(mig.id)) continue;
      this.transaction(() => {
        this.db.exec(mig.sql);
        this.db
          .prepare("INSERT INTO _migrations (id, applied_at) VALUES (?, ?)")
          .run(mig.id, new Date().toISOString());
      });
    }
  }

  public transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const res = fn();
      this.db.exec("COMMIT");
      return res;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  public backupTo(targetPath: string): void {
    if (this.dbPath === ":memory:") {
      throw new Error("CORE.BACKUP_UNSUPPORTED_MEMORY: In-Memory-Datenbank kann nicht per Dateikopie gesichert werden.");
    }
    ForgeDatabase.backupFile(this.dbPath, targetPath);
  }

  /** Backs up a database that a server may have open, without bringing it up to date first. */
  public static backupFile(sourcePath: string, targetPath: string): void {
    if (!existsSync(sourcePath)) throw new Error("CORE.BACKUP_SOURCE_MISSING: Die zu sichernde Datenbank wurde nicht gefunden.");
    if (path.resolve(sourcePath) === path.resolve(targetPath)) {
      throw new Error("CORE.BACKUP_TARGET_INVALID: Die Sicherung braucht einen anderen Dateinamen als die Datenbank.");
    }
    mkdirSync(path.dirname(targetPath), { recursive: true });
    // Copying the file could miss what another process has just written. An existing backup stays until the new one is whole.
    const unfinished = `${targetPath}.tmp`;
    rmSync(unfinished, { force: true });
    const source = new DatabaseSync(sourcePath, { readOnly: true, timeout: 5000 });
    try {
      source.prepare("VACUUM INTO ?").run(unfinished);
    } finally {
      source.close();
    }
    renameSync(unfinished, targetPath);
  }

  public static restoreFrom(backupPath: string, targetPath: string): ForgeDatabase {
    if (!existsSync(backupPath)) {
      throw new Error("CORE.RESTORE_NOT_FOUND: Backup-Datei nicht gefunden.");
    }
    mkdirSync(path.dirname(targetPath), { recursive: true });
    // SQLite would apply the journal of the replaced database to the restored one
    for (const suffix of ["-wal", "-shm"]) rmSync(`${targetPath}${suffix}`, { force: true });
    copyFileSync(backupPath, targetPath);
    return new ForgeDatabase(targetPath);
  }

  public close(): void {
    this.db.close();
  }
}

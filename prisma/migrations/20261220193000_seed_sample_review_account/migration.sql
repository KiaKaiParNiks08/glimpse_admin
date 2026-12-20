-- Idempotently seed the Play Console / App Store reviewer account, static sample venue/theme,
-- and active SAMPLE event so every fresh database includes ready-to-test demo credentials:
--   Mobile: +91 9191919191
--   Email:  default@gmail.com
--   Event:  SAMPLE
--   OTP:    123456 (handled deterministically in OTP workflow without sending SMS/email)

DO $$
DECLARE
  v_user_role_id INTEGER;
  v_super_admin_role_id INTEGER;
  v_creator_id UUID;
  v_category_id UUID;
  v_venue_id UUID;
  v_theme_id UUID;
  v_demo_user_id UUID;
  v_sample_event_id UUID;
  v_sample_day_id UUID;
BEGIN
  -- 1. Ensure guest 'user' role exists
  SELECT "id" INTO v_user_role_id
  FROM "roles"
  WHERE "name" = 'user'
  LIMIT 1;

  IF v_user_role_id IS NULL THEN
    INSERT INTO "roles" ("name", "description", "scope", "is_system", "permissions")
    VALUES ('user', 'Mobile event guest user', 'guest', true, '[]'::jsonb)
    ON CONFLICT ("name") DO NOTHING;

    SELECT "id" INTO v_user_role_id
    FROM "roles"
    WHERE "name" = 'user'
    LIMIT 1;
  END IF;

  -- 2. Resolve creator user for the sample event (prefer superadmin@glimpse.app)
  SELECT "id" INTO v_creator_id
  FROM "users"
  WHERE LOWER("email") = 'superadmin@glimpse.app'
  LIMIT 1;

  IF v_creator_id IS NULL THEN
    SELECT "id" INTO v_super_admin_role_id
    FROM "roles"
    WHERE "name" = 'super_admin'
    LIMIT 1;

    IF v_super_admin_role_id IS NOT NULL THEN
      SELECT "id" INTO v_creator_id
      FROM "users"
      WHERE "role_id" = v_super_admin_role_id
      ORDER BY "created_at" ASC NULLS LAST
      LIMIT 1;
    END IF;
  END IF;

  IF v_creator_id IS NULL THEN
    SELECT "id" INTO v_creator_id
    FROM "users"
    ORDER BY "created_at" ASC NULLS LAST
    LIMIT 1;
  END IF;

  -- 3. Ensure 'other' category exists for the sample showcase event
  INSERT INTO "event_categories" ("name", "slug", "description")
  VALUES ('Other', 'other', 'Any other kind of event')
  ON CONFLICT ("slug") DO NOTHING;

  SELECT "id" INTO v_category_id
  FROM "event_categories"
  WHERE "slug" = 'other'
  LIMIT 1;

  -- 4. Ensure sample app theme exists
  SELECT "id" INTO v_theme_id
  FROM "app_themes"
  WHERE "name" = 'Glimpse Sample Theme'
  LIMIT 1;

  IF v_theme_id IS NULL THEN
    INSERT INTO "app_themes" (
      "name",
      "primary_color",
      "secondary_color",
      "button_primary_color",
      "button_secondary_color",
      "text_color",
      "body_text_color"
    )
    VALUES (
      'Glimpse Sample Theme',
      '#4C1D95',
      '#9D174D',
      '#7C3AED',
      '#EC4899',
      '#FFFFFF',
      '#E2E8F0'
    )
    RETURNING "id" INTO v_theme_id;
  END IF;

  -- 5. Ensure sample venue exists
  SELECT "id" INTO v_venue_id
  FROM "venues"
  WHERE "name" = 'Glimpse Showcase Convention Center'
  LIMIT 1;

  IF v_venue_id IS NULL THEN
    INSERT INTO "venues" (
      "name",
      "address",
      "description",
      "latitude",
      "longitude"
    )
    VALUES (
      'Glimpse Showcase Convention Center',
      '100 Showcase Avenue, Bengaluru 560001',
      'Sample venue for reviewing Glimpse event schedules, venue details, and attendee features.',
      12.97159870,
      77.59456270
    )
    RETURNING "id" INTO v_venue_id;
  END IF;

  -- 6. Seed default dummy guest account (+91 9191919191 / default@gmail.com)
  SELECT "id" INTO v_demo_user_id
  FROM "users"
  WHERE LOWER("email") = 'default@gmail.com'
  LIMIT 1;

  IF v_demo_user_id IS NULL THEN
    SELECT "id" INTO v_demo_user_id
    FROM "users"
    WHERE "mobile_number" = '9191919191'
      AND "role_id" = v_user_role_id
    LIMIT 1;
  END IF;

  IF v_demo_user_id IS NULL THEN
    INSERT INTO "users" (
      "full_name",
      "country_code",
      "mobile_number",
      "email",
      "password_hash",
      "role_id",
      "primary_login_type",
      "is_active",
      "is_identifier_locked"
    )
    VALUES (
      'Sample Reviewer',
      '+91',
      '9191919191',
      'default@gmail.com',
      '',
      v_user_role_id,
      'mobile',
      true,
      false
    )
    RETURNING "id" INTO v_demo_user_id;
  ELSE
    UPDATE "users"
    SET
      "country_code" = COALESCE(NULLIF("country_code", ''), '+91'),
      "mobile_number" = COALESCE(NULLIF("mobile_number", ''), '9191919191'),
      "is_active" = true,
      "updated_at" = CURRENT_TIMESTAMP
    WHERE "id" = v_demo_user_id;
  END IF;

  -- Fallback creator if database had zero prior admin rows
  IF v_creator_id IS NULL THEN
    v_creator_id := v_demo_user_id;
  END IF;

  -- 7. Seed default sample event (event_code = 'SAMPLE', status = 'published')
  SELECT "id" INTO v_sample_event_id
  FROM "events"
  WHERE UPPER("event_code") = 'SAMPLE'
  LIMIT 1;

  IF v_sample_event_id IS NULL THEN
    INSERT INTO "events" (
      "category_id",
      "title",
      "slug",
      "event_code",
      "description",
      "theme",
      "start_date",
      "end_date",
      "main_venue_id",
      "app_theme_id",
      "status",
      "created_by"
    )
    VALUES (
      v_category_id,
      'Glimpse Sample Showcase',
      'glimpse-sample-showcase',
      'SAMPLE',
      'Default sample event for Play Console & App Store review and testing.',
      'Modern Celebration',
      CURRENT_DATE,
      (CURRENT_DATE + INTERVAL '365 days')::date,
      v_venue_id,
      v_theme_id,
      'published',
      v_creator_id
    )
    ON CONFLICT ("event_code") DO NOTHING;

    SELECT "id" INTO v_sample_event_id
    FROM "events"
    WHERE UPPER("event_code") = 'SAMPLE'
    LIMIT 1;
  END IF;

  -- 8. Seed sample day & sessions so Schedule view is populated for reviewers
  IF v_sample_event_id IS NOT NULL THEN
    SELECT "id" INTO v_sample_day_id
    FROM "event_days"
    WHERE "event_id" = v_sample_event_id
    ORDER BY "date" ASC
    LIMIT 1;

    IF v_sample_day_id IS NULL THEN
      INSERT INTO "event_days" ("event_id", "title", "date")
      VALUES (v_sample_event_id, 'Day 1 — Showcase & Welcome', CURRENT_DATE)
      ON CONFLICT ("event_id", "date") DO NOTHING;

      SELECT "id" INTO v_sample_day_id
      FROM "event_days"
      WHERE "event_id" = v_sample_event_id
      ORDER BY "date" ASC
      LIMIT 1;
    END IF;

    IF v_sample_day_id IS NOT NULL THEN
      INSERT INTO "event_sessions" (
        "event_day_id",
        "title",
        "description",
        "start_time",
        "end_time",
        "venue_id",
        "status",
        "session_theme"
      )
      VALUES
        (
          v_sample_day_id,
          'Welcome Keynote & Registration',
          'Kick-off session for attendees and guests at the Showcase Hall.',
          TIME '10:00:00',
          TIME '12:00:00',
          v_venue_id,
          'live',
          'Daytime Smart Casual'
        ),
        (
          v_sample_day_id,
          'Evening Networking & Photo Gallery',
          'Evening gathering with live music, refreshments, and photo gallery highlights.',
          TIME '18:00:00',
          TIME '21:00:00',
          v_venue_id,
          'upcoming',
          'Evening Festive'
        )
      ON CONFLICT ("event_day_id", "title") DO NOTHING;
    END IF;

    -- Link dummy reviewer account to SAMPLE event so login works with or without event_code
    INSERT INTO "event_guests" ("event_id", "user_id", "rsvp_status")
    VALUES (v_sample_event_id, v_demo_user_id, 'accepted')
    ON CONFLICT ("event_id", "user_id") DO NOTHING;
  END IF;
END $$;

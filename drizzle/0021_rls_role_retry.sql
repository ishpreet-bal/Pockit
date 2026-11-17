-- Row-level security, third try: create Pockit's own restricted role where the
-- database allows it now, and let this connection switch into it.
--
-- Production reported "app filters only": neither `pockit_app` (0012) nor
-- Supabase's `authenticated` (0016/0018) existed there. Hosts differ in what the
-- connecting role may do, so every step is tried on its own and a refusal only
-- leaves a notice; nothing here can fail an update. /api/health shows the result.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pockit_app') THEN
    BEGIN
      CREATE ROLE pockit_app NOLOGIN NOBYPASSRLS;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'pockit_app not created (%)', SQLERRM;
      RETURN;
    END;
  END IF;

  IF NOT pg_has_role(current_user, 'pockit_app', 'MEMBER') THEN
    BEGIN
      -- Postgres 16+ separates membership from the right to SET ROLE.
      EXECUTE 'GRANT pockit_app TO ' || quote_ident(current_user) || ' WITH SET TRUE';
    EXCEPTION WHEN OTHERS THEN
      BEGIN
        EXECUTE 'GRANT pockit_app TO ' || quote_ident(current_user);
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'pockit_app not granted to % (%)', current_user, SQLERRM;
        RETURN;
      END;
    END;
  END IF;

  BEGIN
    GRANT USAGE ON SCHEMA pockit TO pockit_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pockit TO pockit_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA pockit TO pockit_app;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pockit TO pockit_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA pockit GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pockit_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA pockit GRANT USAGE, SELECT ON SEQUENCES TO pockit_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA pockit GRANT EXECUTE ON FUNCTIONS TO pockit_app;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Could not grant table access to pockit_app (%)', SQLERRM;
  END;
END $$;

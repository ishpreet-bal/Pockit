-- Together: invitations by email or link, removing members, custom splits, and
-- settlements, with the boundaries enforced by the database, not only the app.
--
-- 1. Membership. Before this, the policy let any signed-in user insert a membership
--    row for themselves into any workspace whose id they knew; only the app's invite
--    check stood in the way. Now:
--      - adding a member: the workspace's owner only;
--      - joining: through redeem_space_invite(), which checks the invite (unused,
--        not revoked, not expired, and for this person's email if it names one);
--      - removing: the owner, or the member themselves (leaving);
--      - seeing: your own memberships, and the members of spaces you're in.
-- 2. Invites gain an email (who it's for), a token hash (for links: the token itself
--    is never stored), and a revoked time.
-- 3. space_split_shares: how a shared space splits its spending (equal unless set).
--    Members can read it; only the owner can change it.
-- 4. space_settlements: "I paid you back", recorded. Not a transaction and not a
--    payment Pockit makes. Only one of the two people in it can record one.

CREATE OR REPLACE FUNCTION pockit.owns_workspace(ws uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pockit, pg_temp AS $$
  SELECT ws IS NOT NULL
     AND pockit.current_user_id() IS NOT NULL
     AND EXISTS (SELECT 1 FROM pockit.workspaces w WHERE w.id = ws AND w.owner_user_id = pockit.current_user_id());
$$;

--> statement-breakpoint

DROP POLICY IF EXISTS workspace_members_self ON pockit.workspace_members;

--> statement-breakpoint

-- The catch-all from 0001 (any member could add or remove anyone): replaced below.
DROP POLICY IF EXISTS workspace_members_workspace_isolation ON pockit.workspace_members;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY workspace_members_read ON pockit.workspace_members FOR SELECT
    USING (user_id = pockit.current_user_id() OR pockit.can_access_workspace(workspace_id));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY workspace_members_owner_adds ON pockit.workspace_members FOR INSERT
    WITH CHECK (pockit.owns_workspace(workspace_id));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY workspace_members_owner_changes ON pockit.workspace_members FOR UPDATE
    USING (pockit.owns_workspace(workspace_id)) WITH CHECK (pockit.owns_workspace(workspace_id));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY workspace_members_leave_or_remove ON pockit.workspace_members FOR DELETE
    USING (user_id = pockit.current_user_id() OR pockit.owns_workspace(workspace_id));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

ALTER TABLE pockit.space_invites ADD COLUMN IF NOT EXISTS email text;

--> statement-breakpoint

ALTER TABLE pockit.space_invites ADD COLUMN IF NOT EXISTS token_hash text;

--> statement-breakpoint

ALTER TABLE pockit.space_invites ADD COLUMN IF NOT EXISTS revoked_at timestamptz;

--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS space_invites_token_hash_key ON pockit.space_invites (token_hash) WHERE token_hash IS NOT NULL;

--> statement-breakpoint

-- Joining a space: the only way to add yourself. Returns the space, or NULL when the
-- invite doesn't work (used, revoked, expired, unknown). An invite sent to an email
-- can only be used by the account with that email.
CREATE OR REPLACE FUNCTION pockit.redeem_space_invite(p_code text, p_token_hash text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pockit, pg_temp AS $$
DECLARE
  me uuid := pockit.current_user_id();
  inv pockit.space_invites%ROWTYPE;
  my_email text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  SELECT * INTO inv FROM pockit.space_invites
   WHERE ((p_code IS NOT NULL AND code = p_code) OR (p_token_hash IS NOT NULL AND token_hash = p_token_hash))
   LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  -- Already a member: nothing to use up.
  IF EXISTS (SELECT 1 FROM pockit.workspace_members WHERE workspace_id = inv.workspace_id AND user_id = me) THEN
    RETURN inv.workspace_id;
  END IF;
  IF inv.used_at IS NOT NULL OR inv.revoked_at IS NOT NULL OR inv.expires_at <= now() THEN RETURN NULL; END IF;
  IF inv.email IS NOT NULL THEN
    SELECT email INTO my_email FROM pockit.users WHERE id = me;
    IF my_email IS NULL OR lower(my_email) <> lower(inv.email) THEN RAISE EXCEPTION 'invite_for_someone_else'; END IF;
  END IF;
  INSERT INTO pockit.workspace_members (workspace_id, user_id, role) VALUES (inv.workspace_id, me, 'member')
    ON CONFLICT DO NOTHING;
  UPDATE pockit.space_invites SET used_by = me, used_at = now() WHERE code = inv.code;
  RETURN inv.workspace_id;
END;
$$;

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS pockit.space_split_shares (
  workspace_id uuid NOT NULL REFERENCES pockit.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES pockit.users(id) ON DELETE CASCADE,
  -- Basis points of the space's spending this person carries (5000 = half).
  weight_bps integer NOT NULL CHECK (weight_bps >= 0 AND weight_bps <= 10000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);

--> statement-breakpoint

ALTER TABLE pockit.space_split_shares ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE pockit.space_split_shares FORCE ROW LEVEL SECURITY;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY space_split_shares_read ON pockit.space_split_shares FOR SELECT USING (pockit.can_access_workspace(workspace_id));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY space_split_shares_owner_writes ON pockit.space_split_shares FOR ALL
    USING (pockit.owns_workspace(workspace_id)) WITH CHECK (pockit.owns_workspace(workspace_id));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS pockit.space_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES pockit.workspaces(id) ON DELETE CASCADE,
  from_user uuid NOT NULL REFERENCES pockit.users(id) ON DELETE CASCADE,
  to_user uuid NOT NULL REFERENCES pockit.users(id) ON DELETE CASCADE,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  settled_on date NOT NULL,
  note text,
  created_by uuid NOT NULL REFERENCES pockit.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_user <> to_user)
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS space_settlements_workspace_idx ON pockit.space_settlements (workspace_id, settled_on);

--> statement-breakpoint

ALTER TABLE pockit.space_settlements ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE pockit.space_settlements FORCE ROW LEVEL SECURITY;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY space_settlements_read ON pockit.space_settlements FOR SELECT USING (pockit.can_access_workspace(workspace_id));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

-- Recorded by one of the two people in it, both members of the space.
DO $$ BEGIN
  CREATE POLICY space_settlements_party_writes ON pockit.space_settlements FOR INSERT
    WITH CHECK (pockit.can_access_workspace(workspace_id)
      AND created_by = pockit.current_user_id()
      AND (from_user = pockit.current_user_id() OR to_user = pockit.current_user_id()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY space_settlements_creator_removes ON pockit.space_settlements FOR DELETE
    USING (pockit.can_access_workspace(workspace_id) AND created_by = pockit.current_user_id());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['pockit_app', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON pockit.space_split_shares, pockit.space_settlements TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION pockit.owns_workspace(uuid), pockit.redeem_space_invite(text, text) TO %I', r);
    END IF;
  END LOOP;
END $$;

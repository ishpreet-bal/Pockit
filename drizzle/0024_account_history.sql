-- Bank and card changes that never lose, duplicate or miscount history.
--
-- New tables only. Nothing is added to accounts or transactions, so a deploy that
-- reaches people before Setup runs this cannot break a screen: the features that
-- need these tables say Setup is needed, and everything else works as before.
--
-- 1. One "not recurring" / "it ended" answer per name. A double tap used to store
--    two (and list the name twice). Duplicates are removed, keeping the oldest, and
--    a unique index makes a third impossible.
-- 2. account_events: what happened to an account and when: disconnected (history
--    kept), replaced by a new card, merged into a reconnected account, or kept
--    separate. The account row itself stays, so every transaction keeps pointing at
--    the account (and bank) that supplied it.
-- 3. account_matches: a newly connected account that looks like one Pockit already
--    has (the same account reconnected, a replacement card, or overlapping
--    history), and the person's decision. Never decided automatically.
-- 4. transaction_matches: a transaction from the new account that looks like one
--    already recorded. Until it's decided, the new copy is held out of every total
--    (transactions.deleted_at), so nothing is counted twice while waiting; "keep
--    both" brings it back, "duplicate" leaves the original as it was.

DELETE FROM pockit.recurring_series a
 USING pockit.recurring_series b
 WHERE a.workspace_id = b.workspace_id
   AND a.name = b.name
   AND a.is_manual = false AND b.is_manual = false
   AND a.status = 'cancelled' AND b.status = 'cancelled'
   AND a.is_wanted = false AND b.is_wanted = false
   AND (a.created_at, a.id) > (b.created_at, b.id);

--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS recurring_dismissed_name_key
  ON pockit.recurring_series (workspace_id, name)
  WHERE is_manual = false AND status = 'cancelled' AND is_wanted = false;

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS pockit.account_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES pockit.workspaces(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES pockit.accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('disconnected', 'replaced_by', 'merged_into', 'kept_separate')),
  other_account_id uuid REFERENCES pockit.accounts(id) ON DELETE SET NULL,
  institution text,
  details jsonb,
  created_by uuid REFERENCES pockit.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS account_events_account_idx ON pockit.account_events (workspace_id, account_id, created_at);

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS pockit.account_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES pockit.workspaces(id) ON DELETE CASCADE,
  new_account_id uuid NOT NULL REFERENCES pockit.accounts(id) ON DELETE CASCADE,
  existing_account_id uuid NOT NULL REFERENCES pockit.accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('reconnect', 'replacement', 'overlap')),
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  stats jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'replaced', 'merged', 'separate')),
  decided_by uuid REFERENCES pockit.users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (new_account_id, existing_account_id),
  CHECK (new_account_id <> existing_account_id)
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS account_matches_pending_idx ON pockit.account_matches (workspace_id, status);

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS pockit.transaction_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES pockit.workspaces(id) ON DELETE CASCADE,
  account_match_id uuid REFERENCES pockit.account_matches(id) ON DELETE CASCADE,
  incoming_transaction_id uuid NOT NULL UNIQUE REFERENCES pockit.transactions(id) ON DELETE CASCADE,
  existing_transaction_id uuid NOT NULL REFERENCES pockit.transactions(id) ON DELETE CASCADE,
  confidence text NOT NULL CHECK (confidence IN ('certain', 'likely', 'unsure')),
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'duplicate', 'distinct')),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (incoming_transaction_id <> existing_transaction_id)
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS transaction_matches_pending_idx ON pockit.transaction_matches (workspace_id, status);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS transaction_matches_account_idx ON pockit.transaction_matches (account_match_id);

--> statement-breakpoint

ALTER TABLE pockit.account_events ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE pockit.account_events FORCE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE pockit.account_matches ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE pockit.account_matches FORCE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE pockit.transaction_matches ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE pockit.transaction_matches FORCE ROW LEVEL SECURITY;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY account_events_workspace_isolation ON pockit.account_events
    USING (pockit.can_access_workspace(workspace_id)) WITH CHECK (pockit.can_access_workspace(workspace_id));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY account_matches_workspace_isolation ON pockit.account_matches
    USING (pockit.can_access_workspace(workspace_id)) WITH CHECK (pockit.can_access_workspace(workspace_id));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

DO $$ BEGIN
  CREATE POLICY transaction_matches_workspace_isolation ON pockit.transaction_matches
    USING (pockit.can_access_workspace(workspace_id)) WITH CHECK (pockit.can_access_workspace(workspace_id));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--> statement-breakpoint

-- The role requests run under (0012 pockit_app, or 0016 authenticated) gets new
-- tables through default privileges only when this connection created those
-- defaults; grant explicitly so it never depends on that.
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['pockit_app', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) AND has_schema_privilege(r, 'pockit', 'USAGE') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON pockit.account_events, pockit.account_matches, pockit.transaction_matches TO %I', r);
    END IF;
  END LOOP;
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;

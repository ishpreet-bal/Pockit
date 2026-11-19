-- A goal can start in a later month: "start saving for the trip in January".
-- Months before starts_on set nothing aside for it, so this month's plan and
-- Available to spend aren't reduced by a goal that hasn't begun. Null = now.
-- Row-level security is per table, so the existing goals policies cover it.
ALTER TABLE pockit.goals ADD COLUMN IF NOT EXISTS starts_on date;

-- Which accounts count as spending money in "safe to spend". NULL means Pockit's
-- default (chequing and cash count; a savings account counts when there's no
-- chequing with money in it, e.g. an EQ Bank account used for everything).
ALTER TABLE pockit.accounts ADD COLUMN IF NOT EXISTS counts_as_spending boolean;

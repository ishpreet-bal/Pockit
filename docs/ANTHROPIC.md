# Claude (Anthropic) for Pockit: setup

Pockit works without an AI key. With one, three things switch on: Pock (the chat),
reading receipts and statement screenshots, and "Ask Claude what these are" in
Bills & recurring. Nothing else changes, and nothing is sent to Anthropic until the
person allows it in the app.

## What Claude is and isn't used for

| Uses Claude | Never uses Claude |
|---|---|
| Explaining what a charge is, whether it repeats | Totals, balances, budgets, safe to spend |
| Reading receipts and statement screenshots into rows you review | Deciding whether two transactions are duplicates |
| Answering questions in Pock from your figures | Deciding whether a new card replaces an old one |
| | Changing any record without you |

The code for small structured questions is one file, `src/lib/ai/service.ts`:
server-only, consent required, card and account numbers removed before sending,
answers validated against a schema, capped per person per day, cached, and a
failure shows "no suggestion" instead of an error.

## Steps

1. **Account.** Go to the Claude Console at platform.claude.com and sign in or
   create an organization. A claude.ai chat subscription is a different product;
   it doesn't include an API key.
2. **Credits.** In the Console's billing settings, add credits. Optionally turn on
   auto-reload with a ceiling you're comfortable with.
3. **Spend limit.** In the Console's limits settings, set a monthly spend limit for
   the workspace the key will live in. Pockit also caps each person at
   `AI_DAILY_LIMIT` suggestions a day (60 if unset).
4. **Key.** In API keys, create a key named "Pockit production". Copy it now; it's
   shown once. Make a second one, "Pockit preview", for test deployments.
5. **Vercel.** Project, then Settings, then Environment Variables:
   - `ANTHROPIC_API_KEY`: the production key, for **Production**, marked
     **Sensitive**. The preview key for **Preview** and **Development**.
   - `AI_PROVIDER`: `auto` (or `anthropic`).
   - Leave `AI_MODEL` blank to use Pockit's defaults (`claude-opus-5-5` for
     suggestions, the existing model for Pock and receipts). Set it only to pin
     one model for everything.
   - Optional: `AI_DAILY_LIMIT`.
   Then redeploy. The key has no `NEXT_PUBLIC_` or `EXPO_PUBLIC_` prefix, so it
   never reaches a browser or the app. Never put it in `.env.example` or a commit.
6. **Local.** Put the preview key in `.env.local` (git ignores it).
7. **Check.** In the app: Pock answers a question; Bills & recurring shows "Ask
   Claude what these are", and the first time asks you to allow Anthropic. The
   server logs one line per call (`[ai] recurring-check … in= out=`) with token
   counts and time, never content.

## Cost

Suggestions use low effort and send only merchant wording, dates and amounts, so a
check of a whole Bills screen is a few thousand tokens. Prices are per million
tokens and change; see the Console's pricing page. If Claude declines a request,
the API re-runs it on a fallback model in the same call (server-side fallbacks are
on for these calls).

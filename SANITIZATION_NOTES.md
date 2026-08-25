# Sanitization Checklist — Private Repo → Public Demo

Internal notes for preparing this public repository from the private
production codebase. **This file is for your own reference — delete
it or keep it out of the published repo, as you prefer.**

## What changed from the production system

Nothing structural. The demo's SQL schema uses the exact same table
and column names as production (`pedidos`, `clientes`, `cobros`, in
Spanish) so that `app.js`, `index.html`, and `style.css` can be
copied over unmodified — no risk of introducing a bug by renaming
identifiers across two codebases. Only the data is different: this
repo ships fictional seed data instead of real customer records.

## Steps to package a clean public repo

1. **Start from a fresh folder, not a copy of the private repo.**
   Copying and then deleting sensitive files risks leaving traces
   in `.git` history. Build the demo repo from scratch and copy in
   only the files you've reviewed.

2. **Never copy `config.js`.** Only `config.example.js` ships in
   the public repo. Verify with:
   ```bash
   git log --all --full-history -- config.js
   ```
   This should return nothing in the new repo's history.

3. **Search the codebase for anything identifying before your
   first commit:**
   ```bash
   grep -rn "supabase.co" .          # real project URLs
   grep -rn "eyJ" .                   # JWT-shaped strings (anon keys)
   grep -rn "vercel.app" .            # real deployment URLs
   ```
   Every match should be inside `.example` files with placeholder
   values only.

4. **Check `app.js` for hardcoded business data** — real customer
   names, phone numbers, or shop-specific text that may have been
   used as placeholder text during development (e.g. `placeholder="Juan..."`
   attributes are fine; actual data in JS objects is not).

5. **Replace the live demo link placeholder** in `README.md` once
   you deploy this repo's own Vercel instance — a separate deployment
   from the production one, pointed at a separate (or the seeded)
   Supabase project.

6. **Confirm the repo is genuinely disconnected** from the private
   one:
   ```bash
   git remote -v
   ```
   Should point only to the new public repository, never to the
   private one.

## What's safe to keep as-is

- The SQL schema structure (table names, relationships, RLS pattern)
  — this is architecture, not data, and is the whole point of a
  portfolio demo.
- The RPC function logic (`adjust_material_stock`, `daily_cash_summary`)
  — same reasoning.
- The frontend code in `app.js` / `index.html` / `style.css` —
  as long as it contains no hardcoded credentials or real business
  data (see step 4).

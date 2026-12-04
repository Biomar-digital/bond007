# The 007 Awards — BioMar Christmas Dinner

A mobile-first nomination site for a James Bond casino-night Christmas dinner. Guests scan a QR code and nominate people for three awards. Organisers watch the results live on a private dashboard.

| | URL |
|---|---|
| Public nomination site | `https://biomar-digital.github.io/bond007/` |
| Admin dashboard | `https://biomar-digital.github.io/bond007/admin/` |

**Stack:** static HTML/CSS/JS on GitHub Pages, with Supabase (Postgres, Auth and Row Level Security) as the backend. There is no build step.

```
index.html               public site
admin/index.html         admin dashboard (login required)
assets/js/config.js      Supabase URL + publishable key (safe to publish)
assets/js/app.js         public logic (submits via RPC only)
assets/js/admin.js       dashboard logic
assets/vendor/           pinned supabase-js 2.49.4 (no CDN needed)
supabase/schema.sql      tables, RLS policies, RPC functions
```

## Security model

- The public site can only call two database functions: `submit_nominations()` and `nominations_open()`. Anonymous users cannot read, edit or delete any table.
- Results can only be read by signed-in users whose account is listed in `public.admins`. Row Level Security enforces this in the database, not in the page.
- The frontend contains only the **publishable/anon** key, which is public by design. The `service_role`/secret key and admin passwords are never in this repository.
- Anti-spam measures:
  - a honeypot field
  - validation on both the server and the client (2–60 characters; no links, markup or code symbols)
  - an idempotent submission ID
  - a per-IP rate limit (IPs are stored only as salted hashes, kept for 1 hour and never linked to nominations)
  - a global cap
  - an open/close switch
- Duplicate protection: each browser keeps a unique submission ID in `localStorage`, and the server ignores repeats of the same ID. This prevents *accidental* double submissions. It does **not** guarantee one submission per person, because a guest could clear their browser data or use another device.

## Setup from scratch

1. Create a free project at <https://supabase.com>.
2. In **SQL Editor**, paste and run all of `supabase/schema.sql`.
3. Go to **Authentication → Sign In / Providers** and turn **off** "Allow new users to sign up".
4. Create the admin accounts:
   1. Go to **Authentication → Users → Add user** and create each account with **Auto Confirm** ticked.
   2. Run this in the SQL Editor:
      ```sql
      insert into public.admins (user_id, email)
      select id, email from auth.users where email = 'organiser@example.com';
      ```
5. Copy the Project URL and the publishable (anon) key from **Project Settings → API** into `assets/js/config.js`.
6. In the repository's **Settings → Pages**, choose "Deploy from a branch" and select the branch and `/ (root)`.

## On the night

- **Open or close nominations:** use the **Ballot box** button on the dashboard. When nominations are closed, the public site shows "The tables are closed". You can also run `update public.app_settings set nominations_open = false where id = 1;`.
- **Export:** on the dashboard, **All nominations (CSV)** downloads every submission with its original text and the merged name. **Results summary (CSV)** downloads the ranked leaderboards.
- **Merge names:** in **Merge name variations**, tick the entries that are the same person, type the display name and press **Merge**. The original records are never changed. Use **Unmerge** to undo.
- **Reset before the event:** run `truncate public.nominations, public.submission_log; delete from public.name_merges;`.

The free Supabase tier pauses a project after about a week of inactivity. Open the dashboard on the day before the event to make sure the project is awake.

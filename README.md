# Kachuful Scorekeeper

Mobile-first, single-host Next.js + Supabase scorekeeping web app for physical Kachuful card sessions.

## Key Features Implemented
- **Rebranded to Kachuful:** All UI labels, metadata, and rules use **Kachuful Scorekeeper**.
- **Flexible Players & Decks:** Supports `2` to unlimited players, defaulting to `1` standard 52-card deck with an option to add a `2nd` deck (`104` cards) for larger groups (`M = floor((52 * Decks) / Players)`, `2M - 1` rounds).
- **Streamlined Portrait & Landscape UI:** Removes duplicate top round/trump/starter summary cards and highlights the active `NOW PLAYING` row directly in the table with inline `−` and `+` bid steppers.
- **Security Hardening:**
  - Host-only mobile OTP login via Supabase Auth (`app/api/players` & `app/api/state/validate`).
  - Strict Supabase Row Level Security (`supabase/schema.sql`) scoping `saved_players` to `auth.uid()`.
  - Server-side game state transition validation (bid bounds, forbidden total, locked bid immutability, and `10 × bid` score integrity).
  - HTTP security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Strict-Transport-Security`, `Referrer-Policy`) in `next.config.ts`.
  - Temporary `sessionStorage` active-game persistence with 12-hour expiry and immediate score wipe on **End Game**.

## Deployment Steps (Supabase + Vercel + GoDaddy Domain)
1. **Supabase:** Create a project, run `supabase/schema.sql` in the SQL Editor, and enable **Phone** authentication with an SMS provider (e.g., Twilio or MSG91).
2. **Deploy to Vercel:** Push this folder to GitHub (or import into Vercel), set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Environment Variables, and deploy.
3. **Connect GoDaddy Domain:** Add your GoDaddy domain in Vercel (`Settings > Domains`) and update your GoDaddy DNS records (`A` -> `76.76.21.21`, `CNAME` -> `cname.vercel-dns.com`).

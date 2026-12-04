# CLAUDE.md

Guidance for coding agents working in this repository. See README.md for setup, API contracts and deployment smoke tests.

## Commands

```sh
npm run dev:vercel   # Full app: Vite frontend + Vercel serverless API
npm run dev          # Vite frontend only; does NOT serve /api
npm run build        # Type-check frontend, server/API, tests and configs; build static frontend
npm run lint         # ESLint (should have zero warnings/errors)
npm test             # Vitest, single run
npm run test:watch   # Vitest watch mode
npm run test:coverage # V8 coverage, including untested application paths
npm run preview      # Static production frontend preview only

npm run db:generate  # Generate migrations after deliberate schema changes
npm run db:migrate   # Apply migrations
npm run db:push      # Push schema directly; NOT a routine deployment step
npm run db:studio    # Database administration UI
```

Vercel targets Node.js 22; Vitest requires Node.js 22.12+ (or a compatible newer release). Local checks have also run under Node.js 24. Dependencies are locked in package-lock.json; use npm ci for reproducible installation.

## Environment and security boundaries

- `DATABASE_URL` is server-only: the Neon Postgres connection string used by server/db.ts and Drizzle CLI tools.
- `APP_PASSWORD` is server-only configuration: a random personal app password of at least 32 characters. Missing/short values make API authentication fail closed.
- Never put credentials in `VITE_` variables, source code, logs, tests, URLs or committed files. The old `VITE_DATABASE_URL` setting is obsolete.
- `.env`, `.env.local`, `.vercel/`, build output and coverage reports must remain ignored. Use placeholder-only `.env.example` for documentation.
- Set secrets separately for Vercel Preview/Production. Preview writes affect the configured database; use a separate Neon branch for isolation.
- A password change requires a new deployment to reach deployed functions. Rotate previously browser-exposed database credentials before public deployment.

## Architecture

Static React/Vite SPA with same-origin Vercel Node.js serverless API. No Next.js migration is required.

- `src/App.tsx`: React hooks, feed/category management and display. Calls the API client; never queries Neon directly.
- `src/components/ResponsiveFeedPanel.tsx`: below 768px, a sticky trigger opens a right-side Radix modal drawer; desktop keeps an inline sidebar. Shared controls render once. Feed selection closes the drawer; Escape/backdrop/close button dismiss it, with focus trapping and restoration. Reduced-motion preferences are respected.
- `src/AuthGate.tsx`: password sign-in/sign-out gate. Supplies a sign-out callback through its render prop so App can keep session controls inside the header. Checks the server cookie on mount, sends the password only at login, and clears the cookie through the logout endpoint. Never store credentials in browser storage.
- `src/lib/api.ts`: fetch wrapper for `/api?resource=…`, using same-origin cookies (not bearer passwords). Unauthorized responses notify AuthGate.
- `api/index.ts`: serverless entry point. Applies shared authentication/validation before database access or RSS requests. Supports session verification, state listing, feed/category CRUD and RSS fetching.
- `server/security.ts`: shared request guards, constant-time credential comparison, HTTP errors and input validation. Every resource must remain protected, including reads and RSS fetching.
- `server/db.ts`: the sole runtime database client, using Drizzle and the Neon HTTP driver. Keep it out of the frontend dependency graph.
- `src/db/schema.ts`: existing `feeds` and `rss_feed_categories` tables. Frontend imports of schema types must be type-only. Category deletion clears feed assignments through the existing foreign key.
- `server/rss.ts`: direct HTTP(S) feed fetching. Blocks non-public IP ranges, pins DNS resolution, revalidates redirects and limits duration/response size. Do not replace it with an unrestricted URL proxy or forward app credentials/cookies to upstream hosts.
- `src/lib/rss.ts`: browser-side RSS/Atom XML parsing of server-returned XML. Article links are restricted to HTTP(S); feed descriptions are rendered as text, not injected HTML.
- `src/components/ui/`: shadcn-style UI primitives. Preserve established styling/API. Button styling helpers live in `button-variants.ts` so button.tsx exports only its component for Fast Refresh.
- `vercel.json`: Vite build/output, API function duration and security headers. Preserve API routing and same-origin browser connectivity.

## Data flow and API behavior

1. `GET /api?resource=session` restores a valid cookie session on startup. Otherwise, the user enters the app password; `POST /api?resource=session` validates it and sets an HttpOnly cookie. `DELETE` clears the cookie at logout.
2. App loads feeds and categories with `GET /api?resource=state`.
3. Selecting a feed calls `POST /api?resource=rss`; the server fetches XML, which the browser parses.
4. Feed/category writes call the authenticated API. Server-side validation and database constraints are authoritative; browser validation is only UX.

Adding an existing feed/category selects the existing record. Editing a feed to a duplicate URL returns a conflict. Articles are fetched live: there is no persisted article/read/star tracking.

API writes, including login/logout, require JSON and exact same-origin validation (Origin/Host plus Fetch Metadata). No permissive CORS is enabled. Responses are private/no-store. Return sanitized errors, not driver errors, SQL or credentials. This is a single-user password gate, not a multi-user authorization system; durable rate limiting is not implemented.

## Testing and verification

Vitest uses a Node environment with V8 coverage. The initial seven tests cover authentication, validation, SSRF/IP guards and handler rejection paths. Environment stubs are restored after each test. Three additional jsdom/Testing Library tests cover the responsive drawer, dismiss/focus behavior and desktop breakpoint transitions. Session/API/client and auth-gate tests verify persistent restore, login/logout, expiry, signature tampering, password rotation, cookie flags, Origin checks and failed logout handling. Other UI interactions and real database CRUD are not covered; do not claim full coverage or a working deployment from unit tests alone.

Before committing code changes, run npm test, npm run build and npm run lint. Inspect coverage when extending tests. Never use production credentials/data in automated tests. Deployed preview smoke tests must separately verify sign-in, feed/category CRUD, RSS/Atom loading and secret-free frontend assets.

## Styling

Tailwind CSS, class-based dark mode on `<html>`, and theme preference in localStorage. Theme preference is not a credential. Custom tokens are in tailwind.config.ts.

## Session implementation constraints

Sessions have a seven-day absolute expiry. Deployed cookies are Secure, HttpOnly, SameSite=Strict, host-only with the __Host- prefix. Local HTTP dev uses a separate unprefixed cookie, including Vercel development mode. HMAC signing uses a purpose-derived key from APP_PASSWORD; do not add browser-visible signing keys. No new DB schema or environment secret is required.

Do not remove Origin checks when changing API routes. Never expose signed session tokens in JSON, logs or JavaScript storage. Logout must call the server and handle failure, not just hide the UI. These signed sessions are stateless: deleting the browser cookie does not revoke a stolen copy; password rotation/redeployment invalidates old signatures. A server registry would be needed for per-session revocation. Different Vercel preview hostnames do not share cookies.

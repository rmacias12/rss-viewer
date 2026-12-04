# RSS Viewer — Vercel serverless

Personal, single-user React/Vite RSS reader. Feed URLs, custom names and categories are stored in Neon Postgres. Articles are fetched live, not persisted.

## Screenshots

Signed-in view of the deployed app, in both themes. Desktop (1280px) keeps the inline feed sidebar; mobile (390px, below the 768px breakpoint) collapses feed/category controls into the drawer opened by the sticky **Feeds & filters** button.

| | Desktop (1280px) | Mobile (390px) |
| --- | --- | --- |
| Light | <img src="docs/screenshots/desktop.png" alt="Light theme, desktop: article list on the left, inline Feeds sidebar with saved-feed picker, new feed and category controls on the right" width="600"> | <img src="docs/screenshots/mobile.png" alt="Light theme, mobile: header card, sticky Feeds & filters drawer trigger above the article list" width="220"> |
| Dark | <img src="docs/screenshots/desktop-dark.png" alt="Dark theme, desktop: same layout with dark surfaces and light text" width="600"> | <img src="docs/screenshots/mobile-dark.png" alt="Dark theme, mobile: header card, sticky Feeds & filters drawer trigger above the article list" width="220"> |

## Architecture

- Vite serves static React assets.
- `api/index.ts` is a Vercel Node.js Function. The browser calls `/api?resource=…` on the same origin.
- `server/db.ts` is the **only** database client; it reads `DATABASE_URL` from the server environment. Frontend schema imports are type-only.
- Every API request passes shared authentication/validation middleware before database access or outbound feed requests.
- The sign-in form sends `APP_PASSWORD` once over HTTPS to establish a signed, HttpOnly session cookie. Refreshes restore the session automatically for up to seven days, without retaining the password in browser storage or sending it with every request. This is a single-user password gate, not a multi-user account system.
- RSS fetching runs server-side, without public CORS proxies. XML parsing stays in the browser. Outbound requests reject private/reserved IPs, pin DNS resolution to the checked IP, validate redirects, use a 12-second request budget and cap response size at 2 MiB. Only HTTP(S) on ports 80/443 is supported. Article links are limited to HTTP(S).
- API responses are non-cacheable; unexpected server errors never expose driver errors or SQL.

Routing middleware alone does not hide database calls: credentials belong in serverless handlers, not a browser bundle or a routing-only layer. The shared `authorize` function is applied inside the handler so it cannot be bypassed by calling the API directly.

## Local development

Use Node.js 22.

```sh
npm ci
cp .env.example .env  # only if you do not already have .env
```

Set server-only values in `.env`:

- `DATABASE_URL`: existing Neon connection string.
- `APP_PASSWORD`: a unique random password of at least 32 characters (e.g. generate locally with `openssl rand -hex 32`). Enter the same value in the sign-in form. Never commit it.

```sh
npm run dev:vercel
```

The first `npx vercel dev` invocation may install the Vercel CLI and ask you to link a Vercel project. Use the URL it prints. Plain `npm run dev` only starts the static frontend; it does **not** serve the serverless API.

```sh
npm test               # Vitest: security and handler tests (no DB access)
npm run test:watch     # Vitest watch mode
npm run test:coverage  # V8 coverage: terminal summary + coverage/index.html
npm run build # type-check frontend AND API/server code, then build frontend
npm run lint
```

## Deploy to Vercel

1. Create/import a project rooted at this repository, using the Vite framework preset and Node.js 22. `vercel.json` specifies build/output/function settings. Alternatively, deploy from this directory with the Vercel CLI.
2. In **Project Settings → Environment Variables**, set `DATABASE_URL` and `APP_PASSWORD`. Do **not** prefix either with `VITE_`. Select the intended Production/Preview environments. Use a separate Neon branch/database and a different password for previews if they should not edit production data.
3. Redeploy after changing environment variables.
4. Deploy to a preview environment first. No database push/migration command is needed.
5. Smoke-test: anonymous `/api?resource=state` returns 401; sign in; list/add/edit/delete feeds; add/delete a category; load RSS and Atom sources; sign out. Confirm browser network calls go only to same-origin `/api` and no database connection string appears in frontend assets.
6. Promote only after those checks pass against the intended database. Configure Vercel Firewall/rate limiting or Deployment Protection as appropriate for your plan; the app does not implement durable rate limiting. Use a strong random password, not a memorable short one.

Adding a duplicate feed/category selects the existing record, editing a duplicate URL returns a conflict, and deleting a category clears feed assignments via the existing foreign key.

## API

Protected resources require the session cookie set at login; bearer-password authentication is no longer accepted. Writes (including login/logout) require JSON and a matching Origin header. No cross-origin access is enabled.

- `POST /api?resource=session`: `{password}` → set session cookie; JSON response contains only `{ok: true}`.
- `GET /api?resource=session`: verify/restore the session.
- `DELETE /api?resource=session`: `{}` → clear the browser cookie (also works for expired sessions).
- `GET /api?resource=state`: feeds with category, plus categories.
- `POST /api?resource=feeds`: `{url, name?, categoryId?}`.
- `PUT /api?resource=feeds`: `{id, url, name?, categoryId?}`.
- `DELETE /api?resource=feeds`: `{id}`.
- `POST /api?resource=categories`: `{name}`.
- `DELETE /api?resource=categories`: `{id}`.
- `POST /api?resource=rss`: `{url}` → `{xml}`.

Database admin scripts (`db:generate`, `db:migrate`, `db:push`, `db:studio`) remain available for deliberate schema work. Do not run `db:push` as a routine deployment step.

## Verification limits

Automated tests do not connect to Neon or deploy to Vercel. A successful local build is not proof of a functioning deployed database or platform routing. Complete the preview smoke test before production use.

Reference: [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite), [Node.js Functions](https://vercel.com/docs/functions/runtimes/node-js).

Vitest uses the Node environment for the API/security tests. Coverage explicitly includes all server/API and frontend application files (excluding generated shadcn UI and type-only database schema), so untested UI and database paths remain visible rather than implying complete coverage. Environment stubs are restored after each test.

## Mobile feed drawer

Below 768px, the feed/category controls live in a right-side drawer opened by a sticky **Feeds & filters** button above the articles. Selecting a saved feed closes it. The drawer supports Escape, backdrop dismissal, an accessible close button, focus management, independent scrolling and reduced-motion settings. Desktop retains the sidebar, without duplicate control IDs.

Three jsdom/Testing Library interaction tests exercise the responsive panel in addition to the seven API/security tests. Local browser checks at 390px and 1280px used fixture data, not the live database, and verified sticky access, selection/dismissal, nested Manage Feeds and desktop layout.

## Persistent sign-in

- Sessions expire **seven days after login** (absolute expiry, not renewed on refresh). Logout clears the current browser cookie. New tabs/refreshes on the same hostname reuse the cookie.
- Deployed cookies use `__Host-rss_session`, `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, with no Domain attribute. Local HTTP development uses a separate `rss_session_dev` HttpOnly cookie. Vercel development mode supports localhost HTTP; deployed Preview/Production cookies remain Secure.
- Each login generates a random nonce with an HMAC signature and expiry. The signing key is derived with a purpose-specific HMAC from the existing `APP_PASSWORD`; **no new environment variable or database table is required**. Serverless instances can verify sessions without shared in-memory state.
- Changing `APP_PASSWORD` and redeploying invalidates signatures under the old password. This is stateless: logout deletes the current cookie but cannot revoke an already-stolen copy server-side; such a copy expires after seven days or when the server password changes. Per-session revocation would require a server-side session registry.
- Cookies are host-scoped: a new unique Vercel preview hostname, a different browser/device, clearing cookies, expiry or password rotation requires signing in again. Use the stable branch preview URL when iterating.
- Every write is guarded by exact Origin/Host matching, JSON content type and cross-site Fetch Metadata checks; SameSite is defense in depth, not the only CSRF defense.
- Frontend tests cover session restoration, login/logout, expiry notifications, failed logout and cookie-based fetch requests. Server tests cover cookie flags, tampering, duplicate cookies, expiry, rotation, Origin checks and local-vs-deployed cookie modes. No real database is used in these tests.

Guidance: [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet).

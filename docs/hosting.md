# Where the app is hosted

The **Deploy** workflow builds the app on every merge to `main` (and once a
night, for coach link banners) and publishes the same `dist/` folder to:

- **Cloudflare Pages**, project `omes-app` (from the workflow, with
  `wrangler pages deploy`; Cloudflare does not build anything itself and does
  not need access to the repository), and
- **GitHub Pages**, the original home, kept as a spare until the move is done.

Whichever one the `omes.app` domain points at is the live app.

The **Preview** workflow publishes each pull request to
`https://pr-<number>.omes-app.pages.dev`. A preview uses the real database, and
anyone who has the address can open it (sign-in still protects the data).
Signing in on a preview needs the project's `pages.dev` address listed under
the Turnstile widget's hostnames in Cloudflare.

Secrets used (Settings > Secrets and variables > Actions):
`CLOUDFLARE_API_TOKEN` (permission: Account > Cloudflare Pages > Edit) and
`CLOUDFLARE_ACCOUNT_ID`.

Cloudflare-only files: `public/_headers` (long caching for hashed assets).
`public/404.html` is used by both hosts. Limits to remember on Cloudflare
Pages: 25 MiB per file and 20,000 files per deploy.

Email links (confirm sign-up, reset password) sent from a preview only come
back to the preview if its address is in Supabase's redirect allow-list;
otherwise they open omes.app.

The project must be created by these workflows (they pass
`--production-branch=main`). If it is created by hand in the Cloudflare
dashboard with another production branch, deploys from `main` become previews.

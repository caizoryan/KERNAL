# 08: Deploy to Cloudflare

**What to build:** Put the cloud mode online. This needs the person's own accounts, so it is a walk-through (use the `wizard` skill): create the Worker, D1 database and R2 bucket and their bindings; choose and attach the domain; create the GitHub and Google OAuth apps and store their secrets; choose an email sender for sign-in links (Resend or Cloudflare's email sending) and store its key; apply D1 migrations; deploy. Spec: `.scratch/cloud-and-accounts/spec.md`.

**Blocked by:** 07

**Status:** ready-for-human

- [ ] A wizard script exists and walks every step above, saying what to click and what to paste
- [ ] The Worker is deployed at the chosen domain, with D1, R2 and secrets bound
- [ ] Signing in by emailed link, GitHub and Google works in production
- [ ] A Document created in production survives a redeploy

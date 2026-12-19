# Connection and distribution boundaries

Adamantium is a **single-user local desktop loopback application** (`127.0.0.1` only), not a hosted multi-tenant service or shared multi-user computer daemon. Do not run it on shared multi-user servers or expose its local port publicly.

- **Owner session token:** Every `/api/*` route except `/api/status` requires a per-session owner token generated at startup and saved to `.data/owner-session.token` (mode `0600` on POSIX). Open the tokenized URL printed on startup (or use `Start-Adamantium.ps1` on Windows) to set your `HttpOnly; SameSite=Strict` session cookie. Never share `.data/owner-session.token`.
- **Door token scopes:** `read` tokens read vault evidence and receipts; `write` tokens write standard vault notes (when `ADAMANTIUM_VAULT_WRITE=1`); `decision` and `owner` tokens are required for `/results`, `/decision`, `/code/scan`, and `/model/attach` so generic `write` tokens cannot attach arbitrary model endpoints or trigger persistent code scans.
- Standalone users connect their own OpenAI-compatible provider, endpoint, model and API key. No owner's key is bundled, inherited, or used as a fallback.
- API keys remain in the running process only. Connection-card downloads contain no keys. Disconnect removes the connection from memory.
- The Assistant connection is separate: account sign-in, explicit consent, tenant-bound short-lived grant, and server-side credentials. A customer's identity must never be replaced with the owner's account.
- Sharing documents, search excerpts, images, and public URLs requires request-specific permission. Image previews are resized locally and re-encoded to discard metadata.
- The `.data` directory contains private source text, indices, local configuration, cached source graphs, owner session token, and verification images. Never publish it.
- The package uses an explicit file allowlist. Run `npm pack --dry-run --json` and review the file list before publishing. No publishing is performed by the application.
- Imported code is parsed, never executed. Local project scans skip hidden paths, symlinks, dependency directories, drive roots, home directories, and common OS credential directories. Syntax failures are reported rather than invented as graph links.
- This build does not yet provide hosted tenant isolation, customer provisioning, a secrets vault, shared-document access controls, or enterprise deployment certification. Do not expose its local port publicly.

The optional external assistant connector is disabled by default unless `ADAMANTIUM_ASSISTANT_ORIGIN` is explicitly configured.

## Reporting a Vulnerability

Please report security issues privately through GitHub Security Advisories:
https://github.com/stinger-industries/adamantium/security/advisories/new

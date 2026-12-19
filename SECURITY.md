# Connection and distribution boundaries

Adamantium is a **single-user local desktop loopback application** (`127.0.0.1` only), not a hosted multi-tenant service or shared multi-user computer daemon. Do not run it on shared multi-user servers or expose its local port publicly.

- Standalone users connect their own OpenAI-compatible provider, endpoint, model and API key. No owner's key is bundled, inherited, or used as a fallback.
- API keys remain in the running process only. Connection-card downloads contain no keys. Disconnect removes the connection from memory.
- The Assistant connection is separate: account sign-in, explicit consent, tenant-bound short-lived grant, and server-side credentials. A customer's identity must never be replaced with the owner's account.
- Sharing documents, search excerpts, images, and public URLs requires request-specific permission. Image previews are resized locally and re-encoded to discard metadata.
- The `.data` directory contains private source text, indices, local configuration, cached source graphs and verification images. Never publish it.
- The package uses an explicit file allowlist. Run `npm pack --dry-run --json` and review the file list before publishing. No publishing is performed by the application.
- Imported code is parsed, never executed. Local project scans skip hidden paths, symlinks and dependency directories. Syntax failures are reported rather than invented as graph links.
- This build does not yet provide hosted tenant isolation, customer provisioning, a secrets vault, shared-document access controls, or enterprise deployment certification. Do not expose its local port publicly.

The optional external assistant connector is disabled by default unless `ADAMANTIUM_ASSISTANT_ORIGIN` is explicitly configured.

# Adamantium Atlas

**Local, model-free vault memory and codebase atlas—so every new AI coding session picks up right where the last one left off.**

## Why This Exists

Every time you start a new AI coding session, the model wakes up with amnesia. You spend the first twenty minutes re-explaining your architecture, your past decisions, and what broke last time—or the AI confidently overwrites work you already finished.

Adamantium was built to end session amnesia. It indexes your Markdown handoff notes and multi-language codebase 100% locally, builds a live graph of how everything connects, and gives your AI coding tools a scoped local "door" with audit receipts so they only read and write what you allow.

## How It Works

- Runs **100% locally on Node.js 24+** (`127.0.0.1` loopback only) — your notes and code never leave your machine unless you explicitly connect a model.
- Fast full-text search, interactive graph, Bases, Canvas, community detection, and cross-file call resolution across Obsidian-style Markdown vaults and codebases without modifying your originals.
- Scoped token door (`node adamantium-cli.mjs door ...`, or `adamantium door ...` after a global install) with per-action receipts so AI coding tools can pull exact context and handoff notes safely.

## Quick Setup (3 Steps)

1. **Clone and install dependencies (Node.js 24+):**
   ```bash
   git clone https://github.com/stinger-industries/adamantium.git
   cd adamantium
   npm ci --ignore-scripts
   ```
2. **Point Adamantium at your Markdown vault and start the server:**
   ```bash
   ADAMANTIUM_VAULT=/path/to/your/vault npm start
   ```
   *(On Windows PowerShell: `$env:ADAMANTIUM_VAULT = "C:\path\to\vault"; npm start`)*
3. **Open the authenticated launch URL printed by `npm start`:**
   On startup, `npm start` prints a local URL with a per-session owner token (`http://127.0.0.1:4173/?token=...`). Open that exact URL in your browser (it sets an `HttpOnly; SameSite=Strict` session cookie and redirects to `/`). On Windows you can also run `Start-Adamantium.ps1`, which starts the server and opens the tokenized URL for you. For CLI commands from a cloned repo, run `node adamantium-cli.mjs --help` (`adamantium` is available only after a global install).

## Security & Scope

Adamantium is a **single-user local desktop application** bound strictly to `127.0.0.1` on your own machine—it is not designed for shared multi-user computers or public server exposure. See [SECURITY.md](SECURITY.md) for full boundaries.

## Run Tests

```bash
npm test
```

---

*Built as part of the open tooling behind **Forge** — if you want local vault memory and a full multi-agent coding workbench wired together out of the box, you can try Forge free with your own API key.*

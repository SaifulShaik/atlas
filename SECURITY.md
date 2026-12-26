# Security

Atlas reads and writes your private notes, so security reports matter a lot.

## Report a problem

Please do not open a public issue. Use [private vulnerability reporting](https://github.com/SaifulShaik/atlas/security/advisories/new) and describe how to reproduce the problem. You will get an answer as soon as possible.

## What Atlas protects against

- **Other websites.** The server listens on this computer only and refuses requests that do not come from its own page. This includes DNS rebinding and cross-site requests.
- **Notes from other people.** Markdown is sanitised, scripts never run, and remote images stay blocked until you allow them.
- **Paths outside the vault.** Requests and symbolic links that lead out of the folder are refused.
- **Plugins that nobody asked for.** A plugin in your notes folder stays off until you switch it on, on this computer, and goes off again when its files change. It runs in a closed room without network, files or access to the page, and Atlas checks each thing it asks for. [How that works, and what it cannot promise](docs/plugins.md#what-keeps-your-notes-safe).
- **Skills that go too far.** Claude can only read files in the vault while it works on a draft. It has no shell, no web access and cannot write. A draft is saved only after you approve it.

## What it cannot protect against

- Programs that already run on your computer under your account. They can read the same files you can.
- Bad intentions of a plugin you allowed to change notes. It can write something wrong, or a web address that carries text away when you open it. Only switch on plugins you trust.
- Skills with bad advice. Read a draft before you approve it.

Only the newest version gets fixes.

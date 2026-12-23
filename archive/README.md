# Archive: retired Nerdvark Hub and Connector

This folder holds the retired server-side and desktop parts of Nerdvark. They are
kept for history only. Nothing here is built, tested, deployed or served by the
current site. The full git history stays on the original commits.

- `hub/` — the old Nerdvark Hub server, owner admin, Site Updates and the
  Windows desktop tray app (0.1.x). It needed a PC or server running Node,
  Cloudflare Tunnel, an owner passkey account and GitHub tokens.
- `connector/` — the old Nerdvark Connector desktop app that connected one
  folder on a PC to the Hub. It required pairing, approval prompts and installs.
- `workflows/` — the GitHub Actions workflows for those projects
  (`hub-desktop-windows.yml`, `hub-image.yml`, `connector-desktop.yml`,
  `connector-windows.yml`). They are moved here so GitHub does not run them.

The current Nerdvark is a single static website in `site/`: free answer
library, no-key browser lookups and bring-your-own-key AI chat. See the root
`README.md`.

# Changelog

## 1.1.0
- Connectors: add MCP servers (`helios mcp add NAME -- COMMAND ...` for one on this computer, or
  `helios mcp add NAME https://... --header "Authorization: Bearer ..."` for one on the web). Phaethon uses their
  tools as `server__tool`. A tool that only reads runs straight away; anything that would change something asks you
  first: yes, no, or always for that tool. `helios mcp list`, `helios mcp remove`, and `/mcp` while talking.
- Aegis: if you were given an Aegis key, `helios aegis` once, then `helios --line aegis`. Phaethon-Aegis works like an
  agent with Hyperion's models and your connectors as its tools. The first answer after a quiet spell waits while the
  model wakes up (on demand), and Helios tells you so.
- Aegis's Kimi K3 only runs while it's answering: when the gateway hands back a job instead of the answer, Helios
  checks it until it's done, asks once more if it failed, and says when a quick stand-in model answered.
- peachytime: as a chat opens, Helios wakes the models it will use (on Aegis, Kimi K3; on your own endpoints,
  hyperion and Phaethon), so they load while you type. `helios wake` does it any time. And the Aether and
  Aether-LTS lines, once they're trained (`--line aether`).

## 1.0.0
- The first Helios: every Hyperion model in one place. Talk to Phaethon-Nyx and it calls Kepler, Hermes and
  Orion as it needs them (each call shown, with what came back), or call any one model yourself: Kepler's ask,
  calc, trade and portfolio, Hermes's seven skills (a fleet at once, too), Orion's plan and re-plan, the sim,
  Phaethon and Phaethon Code.
- Both lines, Nyx and Primal. Your own endpoints on RunPod, set up once with `helios setup`; with no setup, the
  Primal demos on the website.
- The same models and the same power for a person or a company.

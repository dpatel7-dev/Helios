# Changelog

## 1.7.1
- Windows: connectors whose program sits in a folder with a space in its name (like C:\Program Files) start properly now. A plain name like `npx` or `uvx` still works.

## 1.7.0
- Sub-models: on a line that has them (Lambda), each model has three, shown as small moons under the model you're
  talking to (Phaethon: Research, Writer, Tutor; Phaethon Code: Backend Dev, Debugger, Frontend Stylist; Kepler:
  Trader, Quant, Books; and so on). A sub-model is the same model with its own instructions after the model's own,
  the way it learned them. Pick the model's own name to go back to all of it.
- **Web**: let a model search the web and read pages without its computer (it shows once the server has a search
  key). Its computer can search too. Phaethon Research searches whenever it's picked.
- Under an answer, **Read** lists the pages the model read to write it.
- The computer's Browser tab shows each search: what it searched for and what it found.
- Link a broker or your home (desktop app): `helios link alpaca` for Kepler Trader (practice money unless the
  account's owner turns live on; limits per order, per day and a daily loss stop; every order asks you first) and
  `helios link home_assistant URL` for Hermes Home. The keys stay on your computer.

## 1.6.0
- Each model's own computer, like Claude's: a private Linux machine in the cloud with a terminal, its files and a
  web browser. Turn it on or off with **Computer** by Think first (on by default; it shows once the server has
  computers). Ask it to sort some files, look something up or write and run a script.
  - The workspace gets a second tab, **Computer**: the terminal (every command and what it printed), the files in
    its home folder (what it wrote is marked), and the browser (each page it opened, with its address).
  - Each chat has its own computer for each model; nobody else can reach it. A command gets at most a minute, a home
    folder at most 200 MB, and a computer nobody uses for 30 days is deleted.
  - Each computer step counts like a Kepler, Hermes or Orion step.
- Steps on the computer show as "its computer" in a reply's steps.

## 1.5.0
- Workspaces: each model's own place, next to the chat, showing what it did (the button by Details, or Ctrl/⌘ J).
  - Phaethon: a whiteboard. The question, what it worked through, which model it asked for what and what came back,
    and what it said. Step through the turns of a chat.
  - Kepler: a notebook, like Jupyter. Each sum is a cell: the program In, the answer Out.
  - Hermes: its own app. Every decision, why it made it, and what happens next, in time order.
  - Orion: a planning board. A column for each person or van with their day in order, what was left out, and the check.
  - Phaethon Code: an editor. Every file it wrote, each version, and what changed between them (+ and −).
  - Euclid: its OpenSCAD workspace (Euclid comes with Lambda).
- Lines: Aether is here, and it's where Helios starts. Switch between Aether and Nyx in Details; you talk to one line's
  models at a time.
- Hermes's home_plan, charge_plan and building_plan are credited to Hermes (not Orion), though they say "plan".

## 1.4.2
- Fixed: with "think" on, a model (most often Phaethon Code) could spend every word it was allowed thinking and come
  back with a blank reply. Thinking now gets room (6,144 words, 8,192 for an enterprise); if a model still runs out,
  Helios asks it again straight away without thinking. A reply is never blank any more: if a model writes nothing,
  you're told so, with Try again.
- "How it thought": when a model thought before answering, its thinking is folded away above the answer. Open it to
  see what it worked through.

## 1.4.1
- Picking Kepler asks Kepler itself: it turns the question into a program and works it out exactly (with an attached
  .csv table, if there is one), and you see the answer and the program. If it can't turn a question into a
  calculation, Phaethon answers instead, using Kepler's tools, and says so.
- What Helios does now shows in the browser's DevTools console (F12, then Console): every request, its answer and how
  long it took, each wait and each try again. No keys and no words of your messages are written there.
- A connection that drops for a moment no longer ends a question with "Couldn't reach the website": reading an
  answer and waking a model try again by themselves (after 1, 3 and 6 seconds), and a question is sent again once.
- Hermes's new whole-night tool (home_plan) is credited to Hermes.

## 1.4.0
- Fixed: a question sent after a quiet spell could fail with "The model didn't answer" while the model was still
  waking up. Questions to Phaethon-Nyx and Phaethon-Code-Nyx now go in as jobs that wait through the wake-up
  (on the website, and with your own endpoints on your computer), so the first answer just takes a minute or two.
- Helios wakes only the model you're about to use (when it opens, when you pick a model, and again while you type),
  instead of every model each time it opens.
- Free use on the website is counted in credits, and a bigger model uses more of them: Phaethon-Code-Nyx 5 a
  request, Phaethon-Nyx 2, a Kepler, Hermes or Orion step 1, out of 100 a day. The meter under your chats says what
  the model you picked uses, and Details lists them all.
- Enterprise keys: Details shows whose key it is, which company it belongs to, which models it opens, and today's
  use for you and for the company. The website's owner gets "Manage enterprises" in Details.

## 1.3.2
- `helios login` connects through your browser, with nothing to copy: it shows a code and opens the key page; you
  sign in with GitHub, check the code matches and press **Connect**, and the key comes to Helios by itself. (The
  website makes the key only when Helios collects it, and keeps only its hash.) `helios login --paste` still takes
  a key you paste.
- The first time you type `helios` with nothing set up (from pca, say), it offers to connect right then.

## 1.3.1
- Sol, redrawn as a mark: geometric, in round-ended strokes, with six-fold symmetry, in the sun's colours. A gold
  core with a pale ring, an amber corona ring and twelve dashes round it, then 24 rays in a rhythm: six long ones
  broken in two (amber, then deep orange), six middle ones, and twelve short gold ones each with a spark beyond.
  Small (a tab's icon), the fine parts step back and the main rays get bolder. It's the app's icon, and `art/` has
  it as 1024 x 1024 PNGs for a logo (`tools/make_sol.py` draws them all).
- On the website, "I have an enterprise key" can't be used to get past signing in any more: without a key, it
  goes back to the sign-in. Switching to Personal when you're signed out asks you to sign in, and an app that
  was left on Enterprise without its key starts on Personal.
- When the website hasn't switched its models on yet, the app says how (for the website's owner).

## 1.3.0
- The app looks like the website now: its paper and grid, its ink, its pixel type (Pixelify Sans, included), and the
  orrery drawn in square pixels on the paper, with Sol as a pixel sun in the corner. Dark mode is the website's
  night. Signing in on the website starts with HELIOS in 3D pixels with Sol over the dunes inside it.
- A long chat on a phone no longer comes out wider than the screen.
- A key from the backup website: `helios login https://NAME.pythonanywhere.com` (the backup's key page shows that
  whole line). Helios then sends that key's requests to the backup, and your Aegis key still goes to the main
  website. Just `helios login` with a backup key? It asks where the key is from. In the app: **Use a Helios key**,
  then **Made on the backup website?**.
- The website's key page shows the exact line to type, and the app says where your key is from.
- Sign in with GitHub on the website, instead of an email code: one button, and GitHub sends you back signed in
  (no GitHub account? GitHub lets you make one on the way). Helios only learns your public GitHub name.

## 1.2.1
- The app's sky is an orrery: Sol low in the corner with fine corona rays, and the models going round it as small
  planets in their own colours (the one you're talking to wears a ring), over crisp stars and the galaxy's band. No
  more soft gradient blobs, glows or chat bubbles: solid colours, rings, and your messages as a › prompt line.
- A long chat no longer pushes the message box off the bottom of the window.

## 1.2.0
- The Helios app: `helios app` opens it in your browser, and the website has it at /helios/app with nothing to
  install. One design for both: a sky of stars that drifts behind glass, each model in its own colour, and Sol's
  corner of the sky brightening while a model works. Pick a model on the orbit above the message box (Kepler, Hermes
  and Orion each have a planet, so you can ask one of them directly), or with Alt 1–9; Ctrl K (⌘K on a Mac) finds any
  model, chat or action. Tool calls show as they happen, like Claude's: open one to see what was asked and what came
  back. Connector tools that would change something ask first: allow once, always, or not.
- Personal and Enterprise: an enterprise key opens your company's models in the same app, with its own chats.
- A free Helios key from the website (/helios/key, signed in with your email): `helios login`, then `helios` and
  `helios app` use the website's Nyx models, 100 requests a day, with no RunPod of your own. Your own endpoints
  (`helios setup`) still come first when they're set up.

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

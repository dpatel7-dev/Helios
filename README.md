# Helios

**Every Hyperion model in one place.** Talk to Helios and it answers with Phaethon-Nyx, which calls the other
models as it needs them: Kepler's exact calculator and trader, Orion's planner, Hermes's pilots. Every call is
shown to you, with what came back. Or call any one model yourself.

The same models and the same power for a person or a company: one car or a fleet of hundreds, one house or an
office block, a crew of two or a field team of a hundred and fifty.

Sol the sun keeps you company. Helios is in **pca** too.

```
  helios
  › Plan today from jobs.csv and people.csv, then tell me who's busiest.
  → plan_jobs {"jobs":"jobs.csv","people":"people.csv"}
    3 people, 12 jobs (worth 61 points). Planned by Orion.
  …
```

## What it talks to

| Model | What it does | Where it runs |
|---|---|---|
| **Phaethon-Nyx** | the one you talk to: thinks, and uses the others as tools | your **phaethon-nyx** endpoint on RunPod |
| **Kepler** | exact sums (`calc`), questions about numbers and tables (`ask`), trading a market, several markets in one account | your **hyperion** endpoint |
| **Hermes** | a home's heating, a home battery, a robot, a sorting line, a landing, charging cars (one or a fleet), an office building | your **hyperion** endpoint |
| **Orion** | a crew's day of jobs, and re-planning the rest when it changes; delivery routes | your **hyperion** endpoint |
| **Phaethon-Code-Nyx** | the coder | your **phaethon-code-nyx** endpoint |

Both lines are there: **Nyx** (the default) and **Primal** (`--line primal`). The endpoints are yours, on RunPod's
Serverless: they only run (and only cost) while you're asking something. hyperion-model-training's
`serve/README.md` sets them up, step by step.

**Without any setup**, Helios can still use the Primal models on the website's live demos (a few times an hour):
`helios --line primal hermes home`, `helios --line primal orion plan jobs.csv people.csv`,
`helios --line primal kepler trade prices.csv`, `helios --line primal sim storm`.

## The app

Helios is an app too, the same one in two places:

- **In your browser, nothing to install:** <https://djp7.pythonanywhere.com/helios/app/>. Sign in with GitHub
  (no GitHub account? GitHub lets you make one on the way). Attach .csv files and the models read them.
- **On your computer:** `helios app` opens it in your browser, run by your computer: the models can read .csv files
  from the folder you started it in, and use your connectors (anything that would change something asks you first).

Both have the same things: pick a model on the orbit above the message box (or **Alt 1–9**; **⌘K** or **Ctrl K**
for every model, chat and action), watch each tool call as it happens and open it to see what was asked and what came
back, and switch between **Personal** and **Enterprise** (with an enterprise key from your company). The keyboard
does everything (**⌘/** or **Ctrl /** lists it), and there are no function keys to find.

**A free key** for the app on your computer and for `helios` in Terminal: <https://djp7.pythonanywhere.com/helios/key>.
The easiest way: type `helios login`. Your browser opens the key page; sign in with GitHub, check the code it shows
matches the one in Terminal, and press **Connect**: the key comes to Helios by itself. (Or sign in there, press
**Make a key**, and paste it into `helios login --paste`.) You get 100 requests a day on the
website's Nyx models, with no RunPod of your own. The key is shown once; the website keeps only a hash of it. From
GitHub it learns only your public name (never your email, your code or your password).

**A key from the backup website** (the second copy of the website, for when the main one isn't loading) works on
the backup only, so tell Helios where it's from: `helios login https://NAME.pythonanywhere.com` (the backup's key
page shows that whole line), or in the app, **Use a Helios key**, then **Made on the backup website?**. Your Aegis
key, if you have one, stays on the main website.

## Install

On a Mac or Linux, in Terminal:
```
curl -fsSL https://djp7.pythonanywhere.com/helios/install.sh | sh
```
On Windows, in PowerShell:
```
irm https://djp7.pythonanywhere.com/helios/install.ps1 | iex
```
Or open **pca** and choose Helios. It needs Node.js 18 or newer; if you don't have it, the installer gets a
private copy (nothing outside your home folder changes, no password).

## Step by step

1. **Set it up once,** one of two ways:
   ```
   helios login
   ```
   pastes a free key from the website (above): the easy way. Or, to use your own RunPod endpoints with no daily
   limit:
   ```
   helios setup
   ```
   which asks for your **RunPod API key** (runpod.io → Settings → API Keys; nothing shows while you paste it,
   which is normal) and your three endpoint IDs (each endpoint's page on RunPod shows its ID, like
   `abc123xyz`; a whole RunPod address works too). Press Enter to skip one. Then it checks each one answers.
   Everything is kept in `~/.helios/config.json`, readable by you only.
2. **Talk:**
   ```
   helios
   ```
   Type a question and press Enter. When Phaethon uses a model, you see it (`→ plan_jobs …`) and what came
   back. `/new` starts again, `/line primal` switches lines, `/think on` lets Phaethon think first (slower),
   `/quit` leaves.
3. **Or ask once:** `helios "What's 17% of $2,340?"`
4. **Or call one model yourself:**
   ```
   helios kepler ask "Dinner was $84.50 plus an 18% tip, split 3 ways. How much each?"
   helios kepler calc "sum(amount | region=west)" --table sales.csv
   helios kepler trade prices.csv
   helios kepler portfolio fund-a.csv fund-b.csv fund-c.csv
   helios hermes ev --fleet 40 arrive=18 leave=6.5
   helios hermes building size=300 mean_out=31
   helios orion plan jobs.csv people.csv
   helios orion replan jobs.csv people.csv --at 11:00 --add urgent.csv --late "Fix the boiler=40"
   helios sim company
   helios phaethon "Explain a heat pump in two sentences."
   helios code "Write a Python function that checks an ISBN."
   ```
   `helios --help` lists everything; `--json` gives the answer as JSON for another program.

The CSV files look the same as each model's own (Orion's `examples/repairs/` in its repo, for instance: jobs
with `job, minutes, skill, from, to, priority, after, lat, lon`, people with `name, skills, start, end`).

## Connectors (MCP)

Connect your own tools (files, GitHub, a calendar, a database: any MCP server), and Phaethon can use them:

```
helios mcp add files -- npx -y @modelcontextprotocol/server-filesystem ~/Documents
helios mcp add github https://api.githubcopilot.com/mcp/ --header "Authorization: Bearer YOUR_TOKEN"
helios mcp list
```

A tool that only reads runs straight away. Anything that could change something (writing a file, opening an issue,
adding an event) asks you first: **y**es, **n**o, or **a**lways for that tool. With no one at the keyboard, the
answer is no. The connectors are kept in `~/.helios/mcp.json`, readable by you only. `helios mcp remove NAME` takes
one away.

## Linking a broker or your home (Lambda's Kepler Trader and Hermes Home)

In the desktop app, Kepler Trader can trade through your Alpaca account and Hermes Home can work your Home Assistant.
The keys stay in `~/.helios/links.json` on this computer (only you can read it), never on the website.

```bash
helios link alpaca                                   # API key ID and secret (from alpaca.markets): practice money
helios link alpaca --per-order 500 --per-day 2000 --loss-stop 200     # its limits, in dollars
helios link home_assistant http://homeassistant.local:8123            # a long-lived access token
helios links                                         # what's linked (never the keys)
helios unlink alpaca
```

- Kepler Trader starts with **practice money** (Alpaca paper trading). Real money needs a brokerage account in an
  adult's name, and that account's owner turning it on (`helios link alpaca --live`, then typing `live`).
- Every order asks you first, every time (there's no "always allow" for orders), and stays inside the limits: the
  most for one order, the most a day, and a day's loss that stops it.
- Hermes reads your home's devices straight away, and asks before it changes anything.

## Aegis

If you were given an Aegis key:

1. `helios aegis`, then paste the key (nothing shows while you paste, which is normal).
2. `helios --line aegis`, and talk.

Kimi K3 (Phaethon-Aegis) only runs while it's answering, so the first answer after a quiet spell takes a few minutes
while it wakes up. **peachytime** shortens that: as soon as you open a chat, Helios wakes it, so it loads while you
type (and `helios wake` wakes it any time, before a meeting say). Helios waits and checks by itself, and tells you. If a quick stand-in model is set up, it answers
straight away instead (Helios says which model answered). If an answer fails, Helios asks once more by itself.

## Your files

Helios only reads the `.csv` files a request names, only inside the folder you started it in (or below it),
and sends them only to your own endpoint with that request. It never reads anything else, and keeps nothing
but your settings.

## For a company

Everything above works the same for a company, with the same limits as anyone: plans of up to 1,000 jobs and
150 people, fleets of up to 5,000 cars or buildings, up to 20 markets in one account, and `helios call batch`
for 50 requests at once. To use Helios from a server without the settings file, set `RUNPOD_API_KEY`,
`HELIOS_HYPERION`, `HELIOS_PHAETHON` and `HELIOS_CODE` in its environment.

## The files

- `bin/helios.js`, `src/cli.js`: the command and the conversation
- `app/`: the app (the same files the website serves at /helios/app), and `src/server.js`: `helios app`
- `src/agent.js`: Phaethon-Nyx with its tools, run on your hyperion endpoint
- `src/models.js`: calling one model, and showing its answer
- `src/api.js`: RunPod (and the website's demos); `src/config.js`: your settings; `src/files.js`: your files
- `install.sh`, `install.ps1`: the installers

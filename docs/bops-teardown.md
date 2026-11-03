# Bops teardown: how the agent system works, and what it would take to replicate it

Target: OrgoAI/bops at commit `ab4b3ebad4fdf0241f1cc968fabd0713cbb4c9d2` (Release v0.0.39, read 2026-11-03).
Method: the `reverse-engineer-anything` skill (REA v6.8.0, morluto/rea). Its routing rule sends a complete
source tree to ordinary repository analysis, so this document was produced by reading the source, not by
running REA engines. See "Evidence boundary" for what REA could add once a shipped build is reachable.

Every claim below is one of three kinds:

- **Observed**: read directly in the named file. These carry a path.
- **Inferred**: a conclusion from several observations. Marked "inferred".
- **Unknown**: not established from what was available. Collected in the last section.

---

## 1. Evidence boundary

| Source | Status | Notes |
|---|---|---|
| Full source clone, 988 files, about 201,000 lines across `lib`, `app`, `cloud`, `components`, `desktop`, `vm`, `edge` | Observed | `lib/server` alone is about 77,000 lines |
| Shipped Mac build (`Bops.dmg`, `Bops-<v>-arm64.zip`) | Not reachable | bops.bot download host denied by this sandbox's network policy; GitHub release pages denied |
| `orgo-relay` binary (vendor/orgo-relay) | Not reachable | Private repo `orgoai/orgo-relay`, fetched by `scripts/fetch-relay.sh` at release time |
| `ingot` binary (vendor/ingot) | Not reachable | Private repo `orgoai/ingot`, fetched by `scripts/fetch-ingot.sh` |
| Orgo VM template `system/bops-base@0.1.11` | Not reachable, but its build recipe is | `orgo/bops-base.mjs` holds the full template definition |
| Bops Cloud as deployed at bops.orgo.ai | Not observed | Its source is in `cloud/`; the deployment is Orgo's |
| orgo-web (Orgo's own platform API) | Not available | Referenced throughout as the server behind `https://www.orgo.ai/api` |
| Runtime behavior | Not observed | Nothing was executed |

What REA would add on a Mac with the DMG in hand: an inventory of the shipped app, Electron fuse
state, a shipped-versus-source comparison of the Next.js bundle, and Go or Rust metadata plus symbol
layout for the two private binaries. None of that changes the architecture described here.

---

## 2. What the product is

Observed in `README.md` and `package.json`: a Mac desktop app that gives a user a team of AI bots. One
main bot (default name Boppy) runs the team and hands work to specialist bots the user adds. Bots chat
with the user in the app, in Slack, Telegram and Discord, and on paid plans by text, call and email.
Each bot does real work on a cloud Linux computer with four screens that the user can watch live or
take over. Bots remember the user across sessions, connect to about 1,400 apps, look up business data,
run routines on a schedule, watch screens for things that need the user, build small apps, and ask
before doing anything that sends, creates or pays.

The license is FSL-1.1-ALv2 (`LICENSE`): free to use, self-host, modify and share, with one exclusion
for offering it as a competing commercial product or hosted service. Each version becomes Apache 2.0
two years after release.

---

## 3. Process topology

Observed across `desktop/main.cjs`, `README.md` "How it works", `cloud/README.md`, `edge/server.mjs`,
`docs/cloud-runner.md`, `instrumentation.ts`.

```
┌──────────────────────────── user's Mac ─────────────────────────────┐
│  Electron shell (desktop/)                                           │
│    └─ starts and supervises ──► Next.js server :3210 (app/, lib/)    │
│         window token cookie       │  state in memory (lib/server/store.ts)
│                                   │  loops: routines, watches, mail, phone,
│                                   │  channels, relay, tunnel, live, sync…
│    background Chrome per bot ◄────┤  (Mac tasks, host "mac")
│    Keychain: Orgo key, tokens     │
└───────────────────────────────────┼─────────────────────────────────┘
                                    │ HTTPS, WebSocket tunnel
        ┌───────────────────────────┼──────────────────────────────┐
        ▼                           ▼                              ▼
  Bops Cloud (cloud/)         Orgo platform (orgo-web)        Providers (self-hosted only)
  bops.orgo.ai/api            www.orgo.ai/api                 OpenAI, Honcho, Composio,
  - holds provider keys       - sign-in (device code)         AgentMail, AgentPhone,
  - state blob + messages     - computers, screens, VNC       TypeSafe, treg, Twilio
  - webhooks → tunnel         - projects (workspaces), secrets
  - live SSE, phone owner     - plans, billing, members
  - answers iPhone chat       - Ingot repos, deploys, domains
        │                           │
        │                           ▼
        │                 Bot computers (Orgo VMs from orgo/bops-base.mjs)
        │                   4 screens (X displays 99,100,101,102), Chrome per screen,
        │                   xdotool, screen MCP (vm/screen_mcp.py), Codex, Claude Code,
        │                   Tailscale, optional "Bops runner" (this same Next server, BOPS_RUNNER=1)
        ▼
  edge/ relay on Fly (self-hosting only): public webhook front door → Mac over tailnet
```

The Electron shell is thin. Observed in `desktop/main.cjs`: it starts the server, opens a window,
holds a window token so only the window can call the API (`proxy.ts`, `lib/server/ui-token.ts`),
runs hidden page renders (`desktop/render.cjs`), sandboxes bot-made apps in webviews
(`desktop/app-frames.cjs`), and self-updates (`desktop/updates.cjs`). The README states the server can
run alone with `npx next dev --port 3210` and be opened in a browser.

---

## 4. Runtime modes

Observed in `lib/server/persist.ts`, `instrumentation.ts`, `.env.example`, `lib/types.ts` (`Host`).

| Mode | Switch | State lives in | Provider keys | Bot screens |
|---|---|---|---|---|
| Mac app, signed in with Orgo (the product) | default | Bops Cloud (`persist-cloud.ts`), merged across the user's Macs | In Bops Cloud; Mac gets narrow keys | Orgo VMs |
| Self-hosted | `BOPS_SELF_HOSTED=1` | `.data/users/<id>/state.json` | `.env.local` on the Mac | Orgo VMs via `ORGO_API_KEY` |
| Hosted server | `BOPS_DATABASE_URL` | Postgres (`persist-pg.ts`, `db/`) | Server env | Orgo VMs |
| Runner on a bot computer | `BOPS_RUNNER=1` | Bops Cloud, scoped to its computer | Computer's own Orgo key or VM identity | Its own VM |
| "This Mac" host | `AppState.host = "mac"` (`app/api/host/route.ts`) | any of the above | any | Headless Chrome windows on the Mac (`lib/server/local.ts`) |

Inferred: the "This Mac" host plus self-hosted persistence is the closest existing configuration to a
no-Orgo product, but sign-in, plans, workspace sync and many features still call Orgo.

---

## 5. Domain model

Observed in `lib/types.ts` (2,582 lines). `AppState` is one in-process object (`lib/server/store.ts`)
that every loop reads and that persistence saves behind. Its main collections:

| Field | Type | Meaning |
|---|---|---|
| `owner` | `Owner` | Who the bots work for (name, about, time zone) |
| `bots` | `Bot[]` | Each bot: name, role, persona, computer id, `runsOn`, permissions, `ai` profile (agents), skill labels, app access, keys |
| `workspaces`, `workspace` | `Workspace[]` | Separate teams, each with its own main bot, skills, apps, phone line, hosted apps, Orgo project id |
| `chats`, `messages` | `Chat[]`, `Message[]` | One chat per bot plus group chats; messages carry cards (asks, email, skill proposals, drafts) |
| `sessions` | `Session[]` | Threads: a task on a screen, with status, steps, runner kind, agent session id, display, `runsOn` |
| `routines` | `Routine[]` | Scheduled reminders, chat runs or tasks, with delivery (text, email, channel) and last run |
| `watches` | `Watch[]` | Screens, Mac windows or public pages a bot watches for the user |
| `appApprovals` | `AppApproval[]` | Pending or recently answered asks (send, create, pay) |
| `accounts`, `connecting` | `AppAccount[]` | Composio-connected app accounts and which bot may use which at read or act level |
| `channels` | `ChannelLink[]` | Slack, Telegram, Discord links with pairing codes |
| `vault` | `VaultLogin[]` | Site logins the bots may use; secrets stay in the Keychain |
| `brains` | `Brain[]` | Claude Code, Codex or OpenCode accounts the user brought |
| `mac` | `MacState` | The user's own Mac as a place bots can work, with Full access flag |
| `madeApps` | `MadeApp[]` | Single-file React apps bots built |
| `runners` | `Record<computerId, RunnerState>` | Which bot computers run their own Bops server |
| `screens`, `screenLog`, `takeover`, `driving` | | Live screen reads, who left what where, who is driving |
| `host` | `"mac" \| "orgo"` | Where bot screens live |
| `account`, `credits`, `privacy`, `ownerPhones`, `ownerEmails`, `installId` | | Identity, billing state, retention, verified contact points |

The Postgres schema for hosted mode is one `bops.app_state` row per user plus message and turn tables
(`db/migrations/0001_init.sql` through `0017_usage_billing.sql`).

---

## 6. The agent system

### 6.1 Bots and the team

Observed in `lib/server/chat.ts` (prompt lines around 330 to 390), `cloud/chain.ts` (re-exported by
`lib/chain.ts`), `lib/server/chart.ts`.

- A workspace has one main bot that "runs the team: every bot answers to you". The main bot hands
  work to specialists with `hand_off` and keeps what nobody owns.
- A chart (org structure) decides who may ask whom and who may hand work to whom. A hand-off outside the
  chart is refused with a reason the bot reads (`handOffRefused`).
- Bots ask each other questions with `ask_teammate` and report back into the chat.
- Specialists have no phone number; the workspace line belongs to the main bot (`lib/server/phone.ts`).
- A workspace is its own team; the Mac and the Vault are shared across workspaces (`lib/server/workspaces.ts`).

### 6.2 A chat turn

Observed in `lib/server/chat.ts` (`handleMessage`, `answerMessage`, `backgroundTurn`, `resumeChat`),
`lib/server/briefing.ts`, `lib/server/style.ts`, `lib/server/decide.ts`.

1. A message arrives from the window, a channel, a text, an email, or a routine. Who said it is stamped
   (owner, member, routine, outside).
2. Jev (TypeSafe's judge model, `decide.ts`) classifies whether the message asks to schedule something,
   hand work off, create a bot, or continue an existing thread. Memory is recalled for the user's words.
3. The prompt is assembled: the bot's persona and role, the team lines, the computer briefing (what each
   of its screens is doing), apps and skills notes, memory block, writing style from `cloud/style.ts`.
4. One OpenAI Responses API call with tools. The chat tools observed in `chat.ts`:
   - Work: `start_task`, `hand_off`, `tell_task`, `create_bot`, `work_on_app`
   - Apps and data: `find_app_actions`, `use_app`, `call_api`, treg data tools, CRM tools, Orbit knowledge tools
   - Memory: `remember`, `recall`
   - Communication: `check_email`, `read_email`, `send_email`, `reply_email`, `draft_reply`, `text_me`, `react`
   - Scheduling and watching: `schedule`, `manage_routine`, `watch`, `stop_watch`
   - Skills: `read_skill`, `create_skill`, `update_skill`, `propose_skill_change`
   - Building: `make_app`, `change_app`, `make_page`, `deploy_app`, `local_app`
   - Web: `web_fetch`
5. Guard sets decide which tools a turn may use: `NOT_IN_BACKGROUND` (a routine's run), `NOT_FROM_OUTSIDE`
   (a turn that read an email or page from outside), `NOT_FROM_MEMBER` (a shared-workspace member),
   `NOT_ON_RUNNER` (a bot computer's runner), `ONLY_READS`.
6. Tools in `LOOKUPS` return their result to the model before it replies, so it reports what actually
   happened. A tool that needs an OK throws `NeedsOk` and the turn pauses (section 6.5).
7. The answer is tidied (`tidyAnswer`) and written to the chat, memory learns from it, and delivery goes
   back to wherever the message came from.

### 6.3 A task thread on a computer

Observed in `lib/server/sessions.ts` (`startSession`, the run around line 2960 onward),
`lib/server/computer-task.ts`, `lib/server/cli-agents.ts`, `vm/bin/bops-screens`, `vm/bin/bops-exec`.

1. `startSession` creates a `Session` for a bot with a goal. Jev decides whether it is the same job as a
   thread already running. The place is picked: cloud computer or the user's Mac (`where`), with the
   user's own words able to force the Mac.
2. Setup: ensure the computer exists and is awake (`ensureComputer`), claim a screen in the computer's
   ledger (`bops-screens claim thread:<id>`), join the tailnet if available, put the browser tools and
   page-script runner on the computer, clone the app folder if the task is `work_on_app`.
3. The turn loop runs on one of three engines:
   - **Computer tool** (default for new cloud threads, `computer-task.ts`): the Responses API's native
     `computer` tool. The model sees a screenshot and asks for clicks, keys and text; Bops performs them
     through Orgo's screen API (xdotool on the VM) and sends the screen back. Beside it: `web_search`,
     `run_command` (shell on the computer), `page_script` (a Playwright script over CDP on that screen's
     Chrome, `vm/page-script.cjs`), `sign_in_from_vault`, `split_task` and `check_parts` (parallel helper
     threads on other screens), and the user's apps. The file's own comment records this engine measured
     about 30% faster and 45% cheaper than the Agents API path on the same tasks.
   - **Agents API session** (`BOPS_COMPUTER_TOOL=0`, and every Mac task): `client.beta.agents.sessions.create`
     with an environment whose executor is `codex exec-server` running on the computer (`vm/bin/bops-exec`)
     or on the Mac (`lib/server/local.ts startExecutor`, inside a Seatbelt sandbox, `executor-sandbox.ts`).
     Tools come from MCP servers: the screen MCP (`vm/screen_mcp.py`) on a VM, Playwright MCP over CDP on
     the Mac, and an optional Mac UI MCP (`vm/mac-ui-mcp.mjs`) when Full access is on.
   - **A brain** (`cli-agents.ts`): Claude Code, Codex or OpenCode installed on the bot's computer, run as
     one detached process per thread (`vm/bin/bops-agent`), talked to through files (`in.jsonl`,
     `out.jsonl`), with Bops' screen and browser MCP servers and Bops' briefing appended after the CLI's
     own system prompt. The user signs in on a terminal on the bot's screen; Bops never handles the login.
4. Each step is recorded on the session (`SessionStep`) so the chat shows progress. A thread paused for an
   OK holds no screen and no process. Compaction asks the model to compact its own context.
5. On finish, the result goes to the chat, to the routine that started it, or by text, email or channel.

### 6.4 Agents and brains

Observed in `lib/agents.ts`, `lib/server/brains.ts`, `vm/bin/bops-brain`, `vm/bin/bops-ai-gate`.

- Agent kinds: `bops` (OpenAI, paid from AI credit), `claude` (Claude Code, plan or key), `codex` (key),
  `opencode` (any model, key), `agy` (listed, not available).
- A bot's AI profile lists the agents its threads may run on and a default. Each thread is fixed to its
  agent from its first turn, so one bot runs many threads on different agents.
- A key never reaches the CLI's environment: `bops-ai-gate` holds the key in memory on 127.0.0.1, hands the
  CLI a one-run token, and forwards to a fixed provider address.
- Claude Code is pinned at 2.1.292 and installed unmodified under `/opt/bops/claude`.

### 6.5 Permission and approval

Observed in `lib/permission.ts`, `lib/server/permission.ts`, `lib/types.ts` (`AppApproval`, `AskReply`).

- Reads run at once. Anything that sends, creates, changes or pays throws `NeedsOk` inside the tool.
- The engine opens an `AppApproval` record holding what resumes it (the response or Agents API session
  waiting on that call, the call, the pending action), stops without sending the tool output, and ends the
  turn. The thread shows "Waiting for your OK" and nothing keeps its computer awake.
- Only the owner's reply (`once`, `always`, `reject` with a message) or Stop resolves it. `always` saves a
  `PermissionRule` for that bot and action.
- "Just do it" (`Bot.autoApprove`) skips asks except guarded ones: moving money, emailing someone found
  through business data, a key's call that changes something, a paid lookup.
- On reply, the device that asked carries the same run on from where it paused. A restart loses nothing
  because the request and the provider's stored state are enough.

### 6.6 Memory

Observed in `lib/server/memory.ts`, `lib/server/memory-categories.ts`, `lib/server/orbit.ts`.

- Long-term memory is Honcho. Each workspace has a memory bank shared by its bots; the first workspace
  reuses the user's existing bank.
- Every chat and finished task is written back. Jev decides what is worth remembering, skips repeats,
  offers to forget a replaced fact, keeps private lines out of prompts, and separates personal from work
  facts when copying between workspaces.
- Facts are sorted into categories in the background. "Orbit" is a knowledge view built from the team's
  memory, with read and write tools gated by the chain.
- If Honcho is slow or down, the turn proceeds without it.

### 6.7 Routines, watches, attention

Observed in `lib/server/routines.ts`, `cloud/schedule.ts`, `lib/server/watches.ts`,
`lib/server/attention.ts`, `lib/server/screen-watch.ts`.

- A routine belongs to a bot and is a reminder, a chat run, or a task. Schedules: once, daily, weekdays,
  weekly, monthly, every N minutes (minimum 15), before a calendar event. Times are wall clock in the
  routine's zone. Results can go to the chat, text, email or a channel. Quiet routines post nothing when
  there is nothing.
- In Cloud mode a runner on the bot's computer runs its routines while the Mac is closed, and Orgo wakes
  the computer when one is due (`docs/cloud-runner.md`). Reminders and chat runs are always the Mac's.
- A watch keeps a site open on a screen, a Mac window, or polls a public page. Only page changes are read,
  at most every 30 seconds per screen. Jev answers one question: is something here waiting for the user?
- Attention gives each piece of news a level: now (interrupt), quiet (badge), later (held and told
  together in one digest).

### 6.8 Skills

Observed in `lib/builtin-skills.ts`, `lib/server/workspace-skills.ts`, `lib/server/skill-proposals.ts`,
`lib/server/procedures.ts`.

- Skills are folders in the Agent Skills shape (`SKILL.md` plus files), per workspace, with drafts,
  published versions and rollback. Built-in skills ship with Bops and belong to every bot.
- A bot sees only name and description until it reads one (`read_skill`). Skills are grouped under
  labels; a bot looks at labels first.
- Scripts run only after their content is approved by hash.
- A bot never edits a skill on its own: it proposes a change as a diff card, and only the owner's Accept
  applies it. "Save as skill" rewrites a chat and its threads into a skill.
- Skills sync to the workspace's Orgo project when that exists, otherwise stay on the Mac.

### 6.9 Channels, email, phone, voice

Observed in `lib/server/channels.ts`, `lib/server/mail.ts`, `lib/server/phone.ts`,
`lib/server/phone-voice.ts`, `app/api/call/route.ts`.

- Telegram and Discord: the user creates a bot account and pastes its token; Bops long-polls Telegram and
  connects to Discord's gateway. No public URL needed.
- Slack: Bops' own Slack app connected through Composio; events arrive at Bops Cloud or the edge relay.
- Pairing: the bot takes requests only from the user, proven once by a pairing code sent in the channel.
- Email: one AgentMail pod per install, one inbox per bot. Mail arrives over AgentMail's WebSocket. Replies
  follow a per-bot rule: never, with your OK, on its own (loop-guarded).
- Phone: one AgentPhone number per workspace on the main bot. Texts from the owner are the owner talking;
  everyone else is dropped. Calls go to AgentPhone's webhook voice mode; each turn is one Responses call
  with `delegate` and `end_call` tools. Strangers get a bot that only takes a message.
- In-app calls use OpenAI's live voice path.

### 6.10 Apps, keys, logins, data, CRM, built apps

- **Apps** (`composio.ts`): Composio holds OAuth tokens; Bops keeps which accounts exist and which bot may
  use which at read or act level. Two tools: `find_app_actions`, `use_app`.
- **Keys** (`keys.ts`): the user's own API keys live in Orgo's secrets vault and calls go through Orgo's
  broker, so neither Bops nor the model sees the key.
- **Logins** (`logins.ts`, Vault): site passwords and 2FA keys in the Mac Keychain; a native card fills
  sign-in forms the screen watch detected.
- **Business data** (`treg.ts`): `business_search`, `find_data`, `get_data` over treg's catalog, paid per
  call, capped, with asks above the cap.
- **CRM** (`crm.ts`): CSV files per workspace on the Mac, charted in the UI, with versions for Undo.
- **Made apps** (`made-apps.ts`): single-file React apps built by a model, run sandboxed in a webview with a
  `window.bops` bridge.
- **Hosted apps** (`hosted-apps.ts`, `ingot.ts`): real web apps in Ingot repos, worked on by a bot on its
  computer, deployed by orgo-web's deploy runner, with domains and DNS through Orgo and Cloudflare.

### 6.11 Live view and takeover

Observed in `lib/server/mirror.ts`, `lib/server/screens.ts`, `app/api/vnc/route.ts`, `lib/rtc.ts`,
`lib/server/sessions.ts` (`takeOver`, `returnControl`).

- Preferred view: an rrweb DOM mirror injected into the screen's Chrome over CDP, replayed in a sandboxed
  iframe. Works on the Mac's Chromes or an Orgo VM over the tailnet.
- Fallbacks: Orgo's noVNC or WebRTC stream, or screenshots.
- Takeover pauses the thread on that screen and gives the user the mouse; hand back resumes.

### 6.12 Models and routing

Observed in `lib/server/routing.ts`, `lib/server/models.ts`, `cloud/config.ts`.

- Model ids in code: `gpt-6.1-sol` (chat, calls), `gpt-6-astra` (hard tasks, computer use),
  `gpt-6-luna` (light fixed-shape jobs). All overridable by `BOPS_*_MODEL`.
- Speed is rule-based (someone waiting gets the fastest tier, with fallback on 429). Model and effort are
  judged by Jev per task; the router runs in shadow mode by default.

---

## 7. The bot computer

Observed in `orgo/bops-base.mjs` and `vm/`.

- Hardware: 4 CPU, 16 GB RAM, 80 GB disk, 1280x960, never auto-stopped.
- Packages: Node 24, Codex (pinned release tarball), Claude Code (pinned npm), Python venv with `mcp`,
  xdotool, scrot, Chrome per screen with its own profile and DevTools port 9200 + display, GIMP, Inkscape,
  LibreOffice, Tailscale in userspace mode.
- Scripts: `bops-chrome` (Chrome on one screen), `bops-screens` (screen claims ledger with a file lock),
  `bops-exec` (Agents API executor pinned to a screen, key read from a 0600 file then deleted),
  `bops-agent` and `bops-brain` (CLI agents per thread, file-based I/O, empty environment),
  `bops-ai-gate` (key gate), `bops-desktop` and `bops-screen-layout` (wallpaper, theme, layout on every
  wake), `bops-local` (dev servers for hosted apps), `bops-tailnet`, `bops-keep-screens`.
- `screen_mcp.py`: an MCP server that lets an Agents API session see and drive exactly one screen.
- Each computer may run a Bops runner: the same Next.js server with `BOPS_RUNNER=1`, signed in as the
  computer, running only the `RUNNER_LOOPS` allow-list (`routines`, `routine-sync`, `sessions`, `in-use`,
  `chat`), with the rest reserved to the Mac (`MAC_LOOPS`).

---

## 8. Bops Cloud and multi-device state

Observed in `cloud/README.md`, `cloud/server.ts` routes, `lib/server/persist-cloud.ts`,
`lib/server/state-merge.ts`, `lib/server/cloud-tunnel.ts`, `cloud/live.ts`, `cloud/turns.ts`,
`cloud/agent.ts`.

- The cloud holds Orgo's provider keys and proxies OpenAI, Honcho, Composio, TypeSafe, treg, AgentPhone
  and Twilio calls under the user's Orgo key. AgentMail gets a pod-scoped key handed to the Mac.
- Routes: `/v1/session`, `/v1/state` (blob, head, backups), `/v1/messages`, `/v1/connect` (the Mac's
  WebSocket tunnel), `/v1/live` (SSE moods and change nudges), `/v1/agent` (iPhone chat answered by the
  cloud itself with one Responses call and no tools), `/v1/runner/live`, `/v1/chat-routing`, phone and mail
  handle routes, `/hooks/agentphone`, `/hooks/openai`, `/hooks/slack`, `/proxy/*`.
- State: one blob per user (everything but messages) with per-Mac sections and a never-synced set. Saves
  are versioned; a 409 merges both Macs' changes (`state-merge.ts`) and writes again. Offline changes queue
  on disk and upload at the next sign-in.
- Chat routing: a workspace can have its chat turns owed to the runner on a bot's computer, claimed with
  leases and heartbeats, so the Mac can be closed.

---

## 9. Security boundaries worth copying

Observed in `proxy.ts`, `lib/server/executor-sandbox.ts`, `vm/bin/bops-ai-gate`, `vm/mac-ui-mcp.mjs`,
`desktop/app-frames.cjs`, `lib/server/permission.ts`, `lib/server/keys.ts`.

- Only the app window may call the server: a per-install token in an httpOnly cookie; a bot's own Chrome
  on the same machine has the origin but not the cookie.
- Mac tasks run inside a Seatbelt profile: only Codex and the browser runtime may start, writes only in the
  task folder, network only to OpenAI and the task's Chrome, no Apple Events.
- A bot's shell never sees an API key: key gate with a one-run token; executor key read from a file then
  deleted.
- The Mac UI MCP hides Bops itself, password managers, terminals, System Settings and the like from the
  model, and forbids quit, close, copy and paste.
- Bot-made apps run in a separate Electron session with a strict CSP and no WebRTC.
- Approvals and "Just do it" are enforced outside the task's reach, in the server.

---

## 10. Orgo dependency map and replacements

Observed counts: `lib/server/orgo.ts` is 1,509 lines; about 50 server files import it or its auth,
plan or sign-in modules. The client surface groups into six roles.

| Role | Where | What Orgo provides | Replacement for a no-Orgo build |
|---|---|---|---|
| Computers | `orgo.ts` (`create`, `computer`, `screens`, `screenshot`, `click`, `type`, `key`, `bash`, `restart`, `remove`, `fork`, `clone`, `resume`, `streamInfo`, `webrtc`, ssh), `sessions.ts ensureComputer`, `screens.ts`, `computer-task.ts`, `app/api/vnc`, `tailnet.ts`, `vm-identity.ts` | Linux VMs with 4 screens, input, shell, screenshots, VNC and WebRTC streams, sleep and wake, templates | A `ComputerProvider` interface with about 20 methods, implemented first on Docker containers built from `orgo/bops-base.mjs` and `vm/` (Xvfb, Chrome, xdotool, scrot, noVNC, the screen MCP). Later providers: Fly Machines, Hetzner, or the user's own Mac via the existing `host: "mac"` path |
| Sign-in and identity | `orgo-auth.ts`, `orgo-sign-in.ts`, `app/api/auth/*`, Keychain use in `desktop/` | Device-code login, API key per Mac, user id and email | Own auth: email magic link or Google OAuth for a hosted build, a local password or none for single-user self-host. A `userId` is all the rest of the code needs |
| Plans and billing | `plan.ts`, `lib/orgo-plans.ts`, `lib/bops-billing.ts`, `free-hours.ts`, `credit-topup.ts`, `app/api/account/*`, `app/api/plan` | Free hours, AI credit, computer limits, checkout | Remove. Users bring their own provider keys and pay providers directly. Keep `usage.ts` for cost visibility |
| Workspace storage and sharing | `workspaces.ts` (projects), `routine-sync.ts`, `crm-sync.ts`, `made-apps-sync.ts`, `orbit-sync.ts`, `bops-sync.ts`, `access-sync.ts`, `workspace-skills.ts` sync, `members.ts`, `shared-*.ts`, `keys.ts` (secrets vault and broker) | Per-workspace projects, member invites and roles, mirrored records of routines, CRM, apps, skills, access; secrets vault | Keep state in the app's own store (Postgres for hosted, files for local). Drop multi-member sharing in phase one. Replace the secrets broker with an encrypted secrets table and a local broker route that injects keys server-side |
| Hosted apps and domains | `hosted-apps.ts` (5,204 lines), `ingot.ts`, `workspace-domains.ts`, `cloudflare.ts`, `orgo.ts` hosting and domain calls, `vm/bin/bops-local`, private `ingot` binary | Ingot repos, deploy projects, public URLs, domain purchase and DNS | Remove in phase one. Later: plain git plus a deploy target of your choice |
| Plumbing | `relay.ts` (private `orgo-relay`), `runner-install.ts`, `runner.ts`, `runner-key.ts`, `vm-identity.ts`, `computer-keys.ts` | Egress through the user's Mac, a runner per VM with its own credential, VM identity tokens | Remove the relay. Replace the runner with a server-side scheduler: in a cloud deployment the server is always on, so routines never need a per-VM runner |

Inferred: the computer role is the only one that needs new engineering. The other five are deletions or
swaps to conventional components.

---

## 11. Mac dependency map and a browser-only build

| Mac-specific piece | Where | Cloud or browser equivalent |
|---|---|---|
| Keychain for the Orgo key, channel tokens, vault logins | `desktop/main.cjs`, `lib/server/keys.ts`, `logins.ts` | Encrypted columns in Postgres with a server-side KMS or master key |
| Window token cookie | `proxy.ts`, `lib/server/ui-token.ts` | Ordinary session auth; `proxy.ts` already has a hosted-server branch (`BOPS_PUBLIC_HOST`) |
| Background Chrome per bot on the Mac | `lib/server/local.ts` | Headless Chrome inside the bot's container, same CDP interface |
| Seatbelt sandbox for Mac tasks | `executor-sandbox.ts` | Container isolation |
| Mac window watching through accessibility | `mac-windows.ts`, `watches.ts` | Drop; page and screen watches remain |
| Hidden-window page render | `desktop/render.cjs`, `web-render.ts` | Playwright in a worker container |
| Mic and in-app calls | `components/app/call-bar.tsx`, Electron media | Browser `getUserMedia` plus the same live voice path |
| Bot-made app webviews | `desktop/app-frames.cjs` | Sandboxed iframes with CSP, served from a separate origin |
| Self-update | `desktop/updates.cjs` | Normal deploys |
| Telegram long-poll and Discord gateway loops | `channels.ts` | Unchanged; they already need no public URL |
| Webhooks for texts, calls, Slack | `edge/` or Bops Cloud tunnel | The server itself has a public URL; point webhooks at it directly |

Inferred: the Next.js server already runs on Linux in hosted mode; the UI already renders in a browser;
the loops in `MAC_LOOPS` run wherever the server runs. A browser-only product is a deployment of the
existing server plus the computer provider from section 10.

---

## 12. External services and swap options

| Service | Used for | Required | Swap |
|---|---|---|---|
| OpenAI | Chat, tasks, computer tool, Agents API, voice, light jobs | Yes | Claude for chat and tasks; Claude's computer-use tool for screens; the brain path already runs Claude Code |
| TypeSafe (Jev) | Hundreds of small yes-or-no judgments | Recommended | `decide.ts` says the backend is swappable; a small Claude Haiku call with a strict JSON schema |
| Honcho | Long-term memory | Recommended | Keep, or a pgvector store plus a summarizer |
| Composio | 1,400 app integrations and OAuth | Recommended | Keep; the alternative is writing integrations |
| treg | Business data catalog | Optional | Keep or drop |
| AgentMail | Bot inboxes | Optional | Keep, or Resend inbound |
| AgentPhone and Twilio Verify | Numbers, SMS, calls, owner verification | Optional | Keep, or Twilio alone |
| Tailscale | Direct path to VM Chrome for the mirror | Optional | Unneeded when containers run next to the server |
| Cloudflare | Domains and DNS for hosted apps | Optional | Drop with hosted apps |
| PostHog | Usage events | Optional | Drop |

---

## 13. Unknowns

- The contents and behavior of `orgo-relay` and `ingot`. Their roles are documented in comments
  (`relay.ts`, `ingot.ts`) but the binaries were not inspected.
- orgo-web's API contract beyond what `orgo.ts` calls: template builds, VM identity metadata endpoint,
  member invites, secrets broker, deploy runner. The paths are observed; response shapes beyond what the
  code reads are not.
- Whether the shipped app matches this commit's source (release builds set `NEXT_PUBLIC_BOPS_BRAINS=0`,
  so brains are off in releases per `.env.example`).
- Actual model behavior and latency on the computer tool versus the Agents API path; only the authors'
  recorded benchmark note was observed.
- The iPhone app is referenced (`cloud/agent.ts`) but its source is not in this repository.

---

## 14. Replication plan

### Decision first: license path

- **Internal tool**: fork under FSL in a separate repository, keep `LICENSE`, strip and replace as below.
  Fastest, and permitted.
- **Product for others**: FSL forbids a competing product or hosted service. A clean-room rebuild that
  borrows this architecture is the only path before each version's Apache date. This document is the
  architecture reference for that.

### Recommended order: cloud and browser first

Reason: the browser build is a deployment of the existing server; the Mac build adds Electron on top
later. The one piece of new engineering, the computer provider, is the same either way.

**Phase 1. Boot in a browser with no Orgo**
- Run the Next.js server on Linux in hosted mode (`BOPS_DATABASE_URL`, `BOPS_PUBLIC_HOST`).
- Replace `orgo-auth.ts` and `orgo-sign-in.ts` with a minimal auth that yields a `userId`; make
  `authStatus` always signed in for that user.
- Stub `orgo.ts` behind a `ComputerProvider` interface; make `plan.ts` report an unlimited plan; gate
  members, relay, runner install, hosted apps, domains, and the sync modules behind one feature flag set
  to off.
- Confirm a chat turn, a routine, memory and the permission flow work end to end with no computer.

**Phase 2. Computer provider on Docker**
- Build an image from `orgo/bops-base.mjs` and `vm/`: Xvfb with four displays, Chrome per display,
  xdotool, scrot, the screen MCP, Codex, Claude Code, noVNC or the rrweb mirror.
- Implement `create`, `remove`, `restart`, `screens`, `createScreen`, `destroyScreen`, `screenshot`,
  `click`, `type`, `key`, `bash`, `streamInfo`, `computer` (status). Treat `fork`, `clone`, `resume`,
  `webrtc`, ssh, egress and hosting as unsupported.
- Point `screenEndpoint` at the container's CDP ports so the mirror works without a tailnet.

**Phase 3. Strip the rest**
- Delete plans, billing, credit, free hours, relay, runner install, VM identity, Ingot, hosted apps,
  domains, Cloudflare, member sharing. Keep `usage.ts` as a cost ledger.
- Replace the Orgo secrets broker with an encrypted secrets table and a local `call_api` broker.
- Point webhooks (AgentPhone, Slack) at the server's own public URL and remove `edge/` and the tunnel.

**Phase 4. Model swap (optional)**
- Chat and tasks on Claude. The computer-tool loop in `computer-task.ts` maps directly onto Claude's
  computer-use tool shape. Replace Jev with a schema-constrained small model call.

**Phase 5. Mac app (optional)**
- Reattach `desktop/` to the same server, with the Docker provider running in Docker Desktop or
  OrbStack, and the existing `host: "mac"` Chrome path for home-IP browsing.

---

## 15. Checklist status

| Question | Status |
|---|---|
| What is the product and how is it packaged | Answered (source) |
| How does a chat turn run, with which tools | Answered (source) |
| How does a task thread run on a computer, on the Mac, on a brain | Answered (source) |
| How are permissions enforced | Answered (source) |
| How do memory, routines, watches, skills work | Answered (source) |
| What does Orgo provide and where | Answered (source) |
| What is Mac-specific | Answered (source) |
| What is in the bot computer image | Answered (source recipe); the built template itself unobserved |
| What do the private binaries do | Partially answered (comments only); binaries unobserved |
| Does the shipped app match the source | Unresolved; shipped build unreachable |
| Runtime behavior of any path | Unresolved; nothing executed |

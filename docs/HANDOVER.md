# Handover: Second Unit by Noettic

Written November 3, 2026, to move this project to a new Claude session on another computer. Read this whole file before doing anything. Then read the four documents it points to, in the order listed under "Files."

## 1. Who you're working for

Chris Davies, chris@fabrikmedia.com. Founder of Fabrik Media, director of Fabrik Projects Gallery in Los Angeles (14 years), publisher of Fabrik Magazine, runs Noettic (AI consultancy) and Noettic Labs (product studio), the Art Book Masterclass, and The Intentional Artist newsletter. Timezone America/Los_Angeles.

How Chris works with an agent, in his own words: restate what you understood before acting. If he has clearly said go ahead, confirm in one line and do it. If you're still discussing, don't create files or take actions; summarize and ask. "Go," "yes," and "do it" count as approval. If anything is unclear, ask instead of guessing. He gives feedback in short messages and expects you to make the edit and move on.

## 2. What the project is

**Second Unit by Noettic** is a productized service: Noettic installs Grok Bot agents in a client's business, one job each, trains them on how that business works, and tunes them for two weeks. The client approves everything the agents send. Setup fee plus monthly retainer.

It started from a video by Corey (AI Operator Academy) about reselling free Grok Bot marketplace templates. We kept his structure (assessment, install, Getting Started interview, two-week tune-up, monthly check-in) and dropped his pricing (the math didn't reconcile), his "don't hire the sales rep" pitch (conflicts with Noettic's human-centered stance), and his home-services target market.

**First market: the art world.** Galleries first, artists second, museums third. Art consultants and art fairs are listed and queued. Interior designers later. Chris has a large list of art-world contacts and 14 years of gallery-owner credibility, which is the whole go-to-market.

**Each market is a kit.** A kit is always four things: a Notion template, a Getting Started interview skill, three to five bot skills with routines, and one landing page under noettic.com/second-unit.

## 3. Decisions already made. Don't reopen these.

- **Brand home:** Noettic (the consultancy), not Noettic Labs (the product studio). Brand architecture: Noettic → Noettic Labs → Joplin → Beacon. Services belong under Noettic.
- **Name:** Second Unit. Written "Second Unit by Noettic" on the site, "Noettic's Second Unit" in running text. Never with a colon. Nineteen other names were screened and rejected because AI startups already own them (Night Shift, Next Shift, Apprentice, Understudy, Stand-In, and others). Second Unit had no US trademark conflict in classes 35 or 42 on a first-page screen. An attorney clearance is still needed before launch.
- **Descriptor:** "Grok Bot agents for the work that doesn't need you." Deck: "We install Grok Bot agents in your business, one job each, and train them on how you work. You approve everything they send."
- **The story behind the name:** on a film set, the second unit shoots everything that doesn't need the director. The director keeps the scenes that need them. This is the Noettic tagline ("Take the operations to agents. Keep the craft human.") as a picture. Use the film analogy once per piece, never more.
- **Platform:** Grok Bot (xAI) is the first runtime. Grok Bot imports Claude SKILL.md files unchanged, so every skill is written as SKILL.md and stays portable if the runtime changes. "Grok Bot" appears in the descriptor as a plain product reference. Never use xAI's logo or imply partnership. Footer line: "Second Unit is a Noettic service. Noettic is not affiliated with xAI."
- **Do not mention marketplace templates on any client-facing page.** Chris's call: clients don't need to know where the agents start from, and Noettic will build its own market-specific agents. Internally, the gallery bots started from the Call Follow-Ups, Customer Proof Desk, and Pipeline Pulse marketplace templates.
- **System of record:** Notion, for every client. Noettic does not build a database. Each client gets a duplicated Notion template at install. If a gallery already runs Artlogic, Artlogic stays the inventory and Notion holds only what it lacks.
- **Client pays their own software, directly.** Grok Bot comes with X Subscription Premium at $30 a month per person (since October 12, 2026; the $8 Plus plan does not include it). Notion free plan for a solo artist, Plus at about $10 a seat for a small gallery. Verify both the day before any page publishes.
- **Positioning rules:** no "replace your staff" or "don't hire" language anywhere. "One job each" does the scope-setting. Every bot drafts; a person approves. Nothing sends, publishes, or changes a price, owner, or provenance record without a human yes.
- **Compliance:** medical practices are excluded until xAI offers a business associate agreement (none found in their docs). Law firms only with no cold outreach. None of the gallery bots do cold outreach.
- **Pricing (proposal, not yet tested with a buyer):**

| | Setup | Monthly |
|---|---|---|
| First job | $2,500 | $750 |
| Each added job | $1,500 | $500 |
| All three jobs | $5,000 | $1,500 |

Assessment alone is $250, credited to setup. 90 days minimum, then month to month with 30 days' notice. Three jobs at $1,500 a month sits under Noettic Labs' Starter tier ($5,000 a month) and feeds it. Note the conflict: the current Noettic Labs landing page offers a free 30-minute discovery call; the Second Unit sheet charges $250. Chris hasn't decided which.

## 4. Voice and writing rules

Four skills govern all copy. They're in Chris's synced skills; if the new environment doesn't have them, ask Chris to enable them before writing anything client-facing.

- **plain-voice** for website and product copy. Benefit first, headlines of two to six words in sentence case with a full stop, one link per block, prices stated flat, no eyebrow labels, no describing the page.
- **noettic-voice** for anything under Chris's name or the Noettic brand. Godin 70 percent, Sinek 20. Seventh-grade reading level. Banned: announcer phrases ("here's the thing," "let that sink in"), manufactured antithesis ("It's not X. It's Y.") beyond one per piece, the AI-consultant vocabulary (leverage, synergy, thought leadership), and the retired coinages ("approval queue," "review debt," "authorship is not transferable," "the work no one was hired to do"). The tagline goes only in footers, bios, and signatures, never in body copy.
- **ogilvy-storybrand** for any persuasive page: StoryBrand architecture, Ogilvy sentence discipline, one CTA, `[VERIFY]` on every unconfirmed claim.
- **jobs-plain-talk** for product lines: one-thing headline, message map of three, one analogy, one named person, one repeatable line.
- **no-ai-slop** as the final pass on everything.

Chris reads everything aloud. If a sentence sounds like a brochure, he'll cut it.

## 5. Files

All on branch `feat/second-unit-offer-sheet` in github.com/FabrikLabs/noettic-labs. Main is protected; nothing has been merged. No pull request has been opened. Read in this order:

1. `docs/second-unit-offer-sheet.md`. The general offer sheet, plain voice, with a notes section for Chris at the bottom listing decisions and claims to verify.
2. `docs/second-unit-art-world-build-plan.md`. Where each bot's information comes from, bot by bot, for galleries and artists. The stack. The kit definition. Bot lists for art consultants and art fairs. The day-one build order.
3. `kits/gallery/README.md`, `notion-template.md`, `routines.md`, and the three skills under `kits/gallery/skills/`: `getting-started`, `inquiry-desk`, `collector-follow-up`. These are the deliverable. Each SKILL.md states when it runs, what it may read and write, the workflow, what it verifies, its output, and what needs approval.
4. `docs/second-unit-galleries-page.md`. The gallery landing page copy. StoryBrand × Ogilvy, Chris as the first-person guide. BrandScript, message map, and verify list at the bottom.

Also in the repo: `index.html` is the current Noettic Labs landing page (Fractional AI Officer, $5k/$10k/$25k tiers). It predates the brand-architecture decision and brands Noettic Labs as the services company. That inconsistency is known and unresolved.

## 6. What exists outside the repo

**Notion, Fabrik Labs workspace.** A private page "Second Unit: Gallery Kit (template)" at https://app.notion.com/p/40236ad484df816f9167ca58e079cd97 with six linked databases:

| Database | Data source id | Purpose |
|---|---|---|
| Contacts | b7a3080a-b377-4bd8-af0b-cd4332051bae | Collectors, curators, press, vendors. Email is the match key. |
| Touches | bd876895-0b9b-48f3-bd67-71437640ac1c | Every visit, email, opening per contact. Bots write here. |
| Artworks | 6bac24ee-90d5-4da5-b8b4-6ad496042bb0 | Inventory. Price visibility (Public / On request / Director only) decides what the inquiry desk may say. |
| Consignments | 3f793e30-7cc4-4439-8db8-db7e2318117f | Agreements with End date, split, insurance. |
| Exhibitions | e7ccbc8c-9548-48aa-adae-43a19bc7e625 | Shows and fairs. Opening reception dates sign-in book touches. |
| Tasks | 734820f6-3384-4f85-b62e-7bb38532fd82 | Where bots leave work for a person. |

Relations are two-way. The Artist select on Artworks has placeholder options "Artist A" and "Artist B" that need replacing at install. Touches was added beyond the original five-database plan because the follow-up bot needs somewhere to log what it did.

**Nothing exists yet in Grok Bot.** No account was created. No skill has been installed or run. This is the single most important open item.

## 7. What's verified and what isn't

Verified from primary sources on October 23, 2026:
- Grok Bot: beta August 11, 2026; template marketplace August 28; included in X Subscription Premium ($30), Super, Ultra, Teams since October 12. Bots have memory, skills, routines, integrations, and a shared cloud computer per user. Approvals for send, publish, purchase, delete by default. Account and privacy terms run through xAI and Cursor. No BAA found.
- Marketplace Sales category contains Call Follow-Ups, Customer Proof Desk, Pipeline Pulse, Outbound Prospecting, GTM Prospecting, Sales Call Coach, and about fifteen others.
- Treg (treg.to) is real: open-source pay-per-call tool gateway with buyer signals. Not yet set up.
- Business in a Box is a Biztree trademark (a rejected pun).

Not verified, and written as targets or `[VERIFY]` in the copy:
- Whether Grok Bot's Notion connector can create database rows, not just read.
- Whether a photo of a handwritten sign-in book reads reliably.
- "Within the hour," "within about 30 minutes," "running within a week."
- "30 thank-you notes" on the gallery page is illustrative.
- Fabrik Projects' founding year, to keep "14 years" accurate.
- Current Grok Bot and Notion prices on the day of publishing.

## 8. Open decisions for Chris

1. Free discovery call versus $250 paid assessment on the site.
2. Whether the gallery page's guide section runs in first person under Chris's name (as drafted) or in Noettic's voice.
3. Whether the Notion template moves from Chris's private pages to a teamspace.
4. When to open a pull request for the branch.
5. Whether the Opportunity Scout (an existing Noettic skill that mines Reddit for pain points) should feed Second Unit's prospect list.

## 9. Next steps, in order

1. **The live test.** Chris opens a Grok Bot account on Premium or Teams. Connect Notion, Gmail, Google Calendar, and Drive from his side. Create one Bot per job. Paste in the three SKILL.md files. Run the Getting Started interview. Upload a photo of a real Fabrik Projects sign-in book page and say "follow up." This answers the two unverified mechanics and produces the first real numbers.
2. Fold the real numbers from that run into the gallery page and the offer sheet, replacing every `[VERIFY]` and illustrative figure.
3. Build Consignment Tracker as the third gallery skill (it's named on the page but not written).
4. Artist kit: Notion template, Getting Started interview, Studio Inquiry Desk, Inventory and Provenance, Application Writer. Then the artist page.
5. Treg account and one buyer-signal test pull.
6. Trademark clearance on Second Unit from an attorney.
7. Resolve the Noettic Labs landing page conflict and build the Second Unit parent page.

## 10. Practical notes for the new session

- Clone the repo and check out `feat/second-unit-offer-sheet`. Create feature branches from it, never commit to main.
- A stop hook in Chris's setup asks for untracked files to be committed and pushed. Commit messages end with the Claude attribution lines the session provides.
- Chris follows along in the Claude app and opens files from the repo. Write deliverables into `docs/` or `kits/`, not into temp directories.
- The gallery skills reference Notion property names exactly as they appear in the template. If you rename a property in Notion, update the skill.
- Keep every bot on the same rule: read freely, draft freely, log touches and tasks freely, never send, never change price, owner, or provenance.

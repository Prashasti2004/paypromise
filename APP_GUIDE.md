# PayPromise: how everything works

A complete guide to the app as deployed at https://paypromise.vercel.app: what each part does, every rule it follows, and the edge cases worth knowing before you demo or defend it.

---

## 1. The idea in one paragraph

Indian MSMEs (small suppliers) are owed lakhs of crores in late payments. Owners avoid chasing because it's awkward, and they lose track of who promised what. PayPromise is a **collections desk that the owner runs from their own Claude**. Claude does the thinking and writing: it reads invoices, extracts the details and writes polite-to-firm reminders. PayPromise does everything Claude can't do after a chat ends: it **stores every unpaid invoice as a case**, **calculates the legal late-payment interest** every day, **hosts a live payment page** for each buyer, **records promises and disputes**, and **flags broken promises**. There is **no AI inside the app**.

---

## 2. The three people who use it

| Who | Where | Logs in? | What they do |
|---|---|---|---|
| **Owner** (the seller) | Their own Claude + the dashboard | Yes: `owner` / `demo123` | Creates and chases cases, edits them, sends reminders, marks paid |
| **Claude** (the owner's AI) | Connected over MCP | Uses the secret MCP key | Creates, lists, reads and updates cases on the owner's behalf |
| **Buyer** (who owes money) | The payment page link on WhatsApp | No account, no Claude | Pays by UPI, promises a date, says "already paid", or raises a dispute |

---

## 3. The full loop (what you show in the demo)

1. **Owner → Claude:** "Sharma Traders owes me ₹1.8 lakh on INV-214, due 25 Sep, WhatsApp 9876543210. Chase them politely." Or the owner attaches an invoice photo or PDF.
2. **Claude → PayPromise (`create_case`):** Claude extracts the buyer, amount, invoice number and dates, writes 3 reminders (Gentle → Firm → Final), and sends them. PayPromise saves the case, tagged **source = claude**.
3. **PayPromise → Claude:** it returns a summary, the **owner dashboard link** and the **buyer payment link**, plus a preview of reminder 1 with real numbers filled in.
4. **Owner → dashboard:** the case appears with a **"via Claude"** tag. The owner can edit any field or reminder and click **Save changes**. Interest, total and previews recalculate.
5. **Owner → buyer:** the owner clicks **Send on WhatsApp**, which opens WhatsApp with the filled-in message and the buyer's link. The app marks that reminder as sent.
6. **Buyer → payment page:** the buyer opens the link, sees the amount, due date and interest built up so far, and can pay by UPI, promise a date, report "already paid" with a UTR, or raise a dispute. Each action is recorded in the case's activity timeline. The first view is logged as "Buyer opened the payment link".
7. **Time passes:** the app recalculates days overdue and interest on every page load. If the promise date passes unpaid, the status becomes **Promise broken** automatically.
8. **Owner → Claude:** "Who broke their promise? Write firmer reminders." Claude calls `list_cases` (status `broken`), then `update_case` with new reminders that quote the interest.
9. **Owner → Claude or dashboard:** "Mark Sharma Traders as paid." The status changes to Paid, interest stops growing, and the amount moves into "collected".

---

## 4. Architecture

```
Owner's Claude ──MCP (JSON-RPC over HTTPS, ?key=…)──▶ /api/mcp ─┐
Owner's browser ──cookie login──▶ /api/login, /api/cases, /api/case ─┤──▶ lib/core.js (rules + maths) ──▶ lib/store.js ──▶ Upstash Redis
Buyer's phone ──no login──▶ /pay.html → /api/public ──────────────────┘
```

- **Hosting:** Vercel. Static pages are served from `public/`. Each file in `api/` is a separate serverless function.
- **Region:** functions run in `iad1` (Washington DC, USA). Requests from India add about 250–300 ms of travel time each.
- **Storage:** Upstash Redis (`upstash-kv-byzantium-pebble`), reached over its REST API with plain `fetch`.
- **Dependencies:** **zero npm packages**. Everything is hand-written Node: no MCP SDK, no Express, no AI SDK.
- **Size:** about 1,200 lines in total.

### Files

| File | Job |
|---|---|
| `api/mcp.js` | The MCP server: tool definitions, JSON-RPC handling, key check |
| `api/login.js` | Log in (POST), check session (GET), log out (DELETE) |
| `api/cases.js` | List all cases + totals (GET); create a case or load sample data (POST) |
| `api/case.js` | Read (GET), edit (PUT) or delete (DELETE) one case. Needs login |
| `api/public.js` | The buyer's endpoint. No login. View the case, promise, dispute, "already paid" |
| `lib/core.js` | All business rules: validation, interest maths, statuses, reminder filling, totals |
| `lib/store.js` | Save/load cases in Redis (or in memory when run locally) |
| `lib/auth.js` | Username/password check, session cookie, MCP key |
| `public/index.html` | Owner dashboard |
| `public/case.html` | Owner's case editor (also used for "+ New case") |
| `public/pay.html` | Buyer payment page |
| `public/login.html` | Login page (shows the demo login) |
| `public/app.js` | Shared browser helpers: API calls, ₹ formatting, toasts, copy button |
| `public/styles.css` | All styling, mobile-friendly |
| `dev.js` | Local server that mimics Vercel for `node dev.js` |
| `vercel.json` | Serves `public/`; rewrites `/mcp` → `/api/mcp` and `/p/<id>` → the buyer page |

---

## 5. The data: what a "case" holds

Each case is one JSON object in Redis under the key `pp:case:<id>`. The set `pp:cases` lists all ids.

| Field | Meaning |
|---|---|
| `id` | 10 random hex characters (e.g. `01abbb0d47`), used in both links |
| `source` | `claude`, `dashboard` or `sample`. Drives the "via Claude" tag |
| `state` | `open`, `paid` or `written_off`. Set by the owner or Claude |
| `buyerName`, `buyerPhone`, `buyerEmail`, `invoiceNo`, `notes` | Details. Email is stored but not used anywhere yet |
| `amount` | Invoice amount in whole rupees |
| `invoiceDate` | Defaults to **today** if Claude or the owner doesn't give one |
| `dueDate` | The agreed due date. If empty, the app uses invoice date + 45 days |
| `promiseDate` | Date the buyer (or owner) says payment will come |
| `dispute` | `{open, reason, at}`. Only one dispute at a time |
| `reminders` | Up to 3 messages `{stage, text, sentAt}`. Text keeps the `{placeholders}` |
| `events` | Activity timeline, newest first, capped at 60 entries |
| `paidOn` | Date it was marked paid. Freezes the interest |
| `createdAt`, `updatedAt` | Timestamps |

**Derived on every read (never stored):** days overdue, interest, total claimable, status, legal due date, the buyer link, the dashboard link, filled-in reminders and WhatsApp links. That's why numbers are always current without any scheduled job.

---

## 6. The interest maths (MSMED Act, 2006, Sections 15–16)

**The law:**
- A buyer must pay an MSME supplier by the agreed date, and that date can never be more than **45 days** from the invoice (acceptance) date.
- If the buyer pays late, they owe **compound interest with monthly rests at 3 × the RBI bank rate**.

**What the app does** (`derive()` in `lib/core.js`):

1. **Legal due date** = invoice date + 45 days.
2. **Effective due date** = the agreed due date if set, otherwise the legal due date.
3. **Interest starts** from whichever is **earlier**: the agreed due date or the legal due date. So if a buyer negotiated 60 days, interest still starts at day 45, as the Act requires.
4. **Rate** = 3 × `BANK_RATE` (env var, set to **5.75%** → **17.25% a year**), divided by 12 → **1.4375% a month**.
5. **Interest** = amount × ((1 + monthly rate)^(days late ÷ 30.42) − 1), rounded to the rupee. Part months count proportionally, and it compounds monthly.
6. **Interest stops** on the day the case is marked paid (`paidOn`).
7. **Total claimable** = amount + interest.

**Worked example (sample data):** Sharma Traders, ₹1,80,000, about 40 days late → **₹3,410** interest.

**Nuances:**
- **"Days overdue" and "interest days" can differ.** Days overdue counts from the *agreed* due date. Interest counts from the *earlier* of the agreed date and the 45-day cap. A 60-day credit term shows "0 days overdue" on day 50, but interest has already started (5 days' worth).
- **Every date is IST.** "Today" is Indian time, so a promise "breaks" at midnight IST, not UTC.
- **The bank rate is a setting, not live.** If RBI changes the bank rate, update `BANK_RATE` in Vercel and redeploy. Confirm 5.75% is still current before you quote it.
- **The UPI button charges the principal only.** "Pay ₹12,000 via UPI" doesn't include the ₹204 interest. Interest is shown as legal leverage, not forced into the payment. You can present this as a deliberate choice: keep the relationship, use interest as pressure.

---

## 7. Statuses and how each is decided

Checked in this order. The first match wins.

| Order | Status | Rule | Badge |
|---|---|---|---|
| 1 | **Paid** | Owner or Claude set state = paid | green |
| 2 | **Written off** | State = written_off | grey |
| 3 | **Disputed** | The buyer (or owner) has an open dispute | blue |
| 4 | **Promise broken** | A promise date exists **and** it's before today | red |
| 5 | **Promised** | A promise date exists and it's today or later | amber |
| 6 | **Overdue** | Past the effective due date | red |
| 7 | **Not due** | Otherwise | neutral |

**Nuances:**
- **A dispute hides everything else.** A disputed case shows "Disputed" even if a promise is broken, until the dispute is resolved.
- **"Broken" is automatic.** No job runs. The status is worked out fresh whenever anyone loads the dashboard, the buyer page or calls Claude's tools.
- **Clearing a promise** (setting it to blank) puts the case back to Overdue or Not due.
- **"Already paid" doesn't change the status.** It only adds a timeline entry ("Buyer says payment is sent (ref: …) — please verify"). The owner must check their bank and mark it paid. This is deliberate, so a buyer can't close their own debt.

---

## 8. The dashboard (owner)

**Top cards** (only cases that aren't paid or written off are counted, except "collected"):
- **Outstanding:** total amount still owed, and how many are overdue.
- **MSMED interest accrued:** interest across open cases.
- **Broken promises:** count, plus how many are in dispute.
- **Promised next 7 days:** amounts promised by today + 7, plus total **collected** (paid cases).

**Connect your Claude:** shows the live MCP URL with the key, plus a Copy button. One click on the link selects all of it.

**Filter chips:** Open, Promise broken, Overdue, Promised, Disputed, Not due, Paid, All, each with a count. The list is sorted by urgency: broken → disputed → overdue → promised → not due → paid, then by most days overdue.

**Table:** buyer (with the "via Claude" tag), invoice number, amount, days overdue, interest and status. Click a row to open the case. On phones, the invoice, overdue and interest columns are hidden.

**Load sample data:** appears only when there are no cases. It adds 4 realistic cases: a broken promise, a dispute, a promise due soon and one not yet due.

---

## 9. The case page (owner editing)

**Left side, the form:** buyer name, WhatsApp number, invoice number, amount, invoice date, agreed due date, buyer's promise date, private notes, and the 3 reminder messages.

**Reminders:**
- Each reminder has a **text box** (with `{placeholders}`), a **green preview** with real numbers filled in, **Send on WhatsApp** and **Copy message**.
- Placeholders: `{buyer} {seller} {invoice} {amount} {due_date} {days_overdue} {interest} {total} {link}`.
- Placeholders are filled **every time the page loads**, so a reminder written today shows correct numbers next week.
- Unknown placeholders are left as typed.
- If a reminder has no `{link}`, the app adds "View & pay: <link>" at the end automatically.
- **Send on WhatsApp** opens `wa.me/<number>?text=<message>`. Ten-digit numbers get the 91 prefix automatically. With no phone number, WhatsApp asks you to pick a contact.
- Clicking **Send on WhatsApp** marks that reminder "Sent <time>" and logs it, **even if you then close WhatsApp without sending**.
- Leaving a reminder box empty and saving removes that reminder.

**Save changes** stays pinned at the bottom of the screen. It shows "Saving…", then a "Saved" toast, and the numbers and previews refresh.

**Right side:** claimable today, invoice amount, days overdue, MSMED interest (with the rate), legal due date (45-day cap), the buyer link with Copy, **Open buyer's page**, **Mark as paid** (which becomes **Re-open case** once paid), and the **Activity** timeline. If there's an open dispute, its reason appears with **Mark resolved**.

**Delete case** asks "Delete this case?" first. Deleting is permanent and only possible from the dashboard, not from Claude.

**Loading behaviour:** while a case is loading, the page says "Loading case…" and the form is locked. If loading takes over 2.5 seconds, it says the server is waking up. It retries up to 3 times, then shows an error with **Try again**. This stops an empty form from ever being saved.

**What gets logged in Activity:** creation (from Claude or not), buyer views, promises, disputes and resolutions, "already paid" claims, reminders sent, paid / written off / re-opened, notes from Claude, and "Reminders rewritten from Claude".
**What doesn't get logged:** ordinary edits made in the dashboard (amount, dates, reminder text). Only the result is saved.

---

## 10. The buyer payment page

- **Link:** `https://paypromise.vercel.app/pay.html?id=<id>` (the short form `/p/<id>` also works).
- **No login, no app, no Claude.** It's designed for a phone opened from WhatsApp.
- **Shows:** seller name, a status banner (overdue / promised / broken / disputed / paid / due on), buyer and invoice, amount, invoice date, due date, interest so far, and a short note on the MSMED Act (shown only when interest is above zero).

**Actions:**
| Action | What it does | Limits |
|---|---|---|
| **Pay via UPI** | Opens any UPI app (GPay, PhonePe, Paytm…) with payee `7249890188@upi`, name, amount and "Invoice <no>" filled in | Works on phones only. On a laptop the link does nothing. Charges principal only |
| **Promise a date** | Sets the promise date + optional note. The status becomes Promised | Date must be from today up to 90 days ahead |
| **Already paid?** | Sends a UTR/reference to the owner's timeline | Doesn't mark paid, the owner verifies |
| **Something wrong?** | Raises a dispute with a reason | Reason must be at least 5 characters. Hidden while a dispute is open |

Once a case is paid or written off, the page shows "Paid. Thank you" and no actions.

**"Buyer opened the link"** is logged at most once every 10 minutes. **Opening the link yourself also counts as a buyer view**, so avoid opening it right before showing the timeline.

---

## 11. The MCP server (how Claude talks to the app)

**URL:** `https://paypromise.vercel.app/api/mcp?key=YOUR_MCP_KEY` (`/mcp?key=…` also works).

**Protocol:**
- MCP over Streamable HTTP, **stateless**: every POST gets a JSON reply, with no long-lived stream and no sessions.
- Supports protocol versions `2025-06-18`, `2025-03-26` and `2024-11-05`.
- Handles `initialize`, `ping`, `tools/list`, `tools/call`, empty `resources/list` and `prompts/list`, notifications (replied with 202) and batches.
- **Server instructions** sent to Claude: "Never invent amounts or dates; use what the owner gives you."

**The 4 tools:**

| Tool | Input | What happens | Returns |
|---|---|---|---|
| `create_case` | `buyer_name`, `amount`, `reminders` (required); `buyer_phone`, `buyer_email`, `invoice_number`, `invoice_date`, `due_date`, `notes` | Validates, saves the case as source = claude, logs "Case created from Claude" | Summary, dashboard link, buyer link, reminder 1 preview |
| `list_cases` | `status`: all / open (default) / overdue / promised / broken / disputed / not_due / paid / written_off | Reads every case and works out live status and interest | Totals line + one line per case, most overdue first |
| `get_case` | `id` | — | Full details, reminder templates with sent times, the last 15 timeline events |
| `update_case` | `id` + any fields to change, plus `state` (open/paid/written_off), `promise_date` ("" clears it), `resolve_dispute`, `add_note`, `reminders` | Applies only the fields given. Logs "Reminders rewritten from Claude" if reminders change | Updated summary + dashboard link |

The tool descriptions tell Claude **how** to write reminders:
- exactly 3, escalating gentle → firm → final
- under 600 characters each
- polite and professional
- in the owner's language (English, Hindi or Hinglish)
- use placeholders so numbers stay live
- always include `{link}`

**Errors are friendly.** A missing amount returns "Could not create case: amount is required" as a tool error, so Claude can ask the owner instead of crashing.

**Security model:**
- The **MCP key is the password**. Anyone with the full URL can read and change all cases, but **cannot delete** (there's no delete tool).
- A wrong or missing key gets a 403 response.
- **To rotate the key:** change `MCP_KEY` in Vercel, redeploy, and update the connector in Claude.
- There's no OAuth. Claude's connector probes for it, finds nothing, and connects with the key in the URL.

---

## 12. Login and security

- **One owner account per deployment:** `owner` / `demo123`, set by the `ADMIN_USER` and `ADMIN_PASSWORD` env vars. The demo login is printed on the login page for reviewers.
- **Session:** a cookie (`pp_auth`) that lasts 30 days. It's HttpOnly, Secure and SameSite=Lax, and its value is a hash of user + password + `SESSION_SECRET`. **Changing the password or secret logs everyone out.**
- **Owner routes** (`/api/cases`, `/api/case`) return 401 without the cookie, and the page redirects to login (then back to where you were).
- **Buyer route** (`/api/public`) is open by design. Anyone with a 10-character case id can view it and promise or dispute. Ids are random (about 1 trillion possibilities), so they can't be guessed.
- **No login rate limit** and no password hashing beyond the env var. That's fine for a demo, but needs hardening before real customers.
- **No AI keys anywhere.** The only outbound call the app makes is to Upstash Redis.

---

## 13. Configuration (Vercel → Settings → Environment Variables, Production)

| Variable | Value | Effect |
|---|---|---|
| `MCP_KEY` | `YOUR_MCP_KEY` | The secret in the MCP URL |
| `ADMIN_USER` / `ADMIN_PASSWORD` | `owner` / `demo123` | Dashboard login |
| `SESSION_SECRET` | random | Part of the session cookie |
| `SELLER_NAME` | Shree Ganesh Textiles | Shown on pages and in `{seller}` |
| `SELLER_UPI` | `7249890188@upi` | Turns on the Pay via UPI button |
| `BANK_RATE` | 5.75 | RBI bank rate %. Interest = 3× this |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` (+ `KV_URL`, `REDIS_URL`, read-only token) | added by Upstash | Turns on Redis storage. Without them the app falls back to memory and shows the yellow warning |

After changing any variable, **redeploy** (`vercel deploy --prod` in the project folder) for it to take effect.

---

## 14. Running and deploying

- **Locally:** `node dev.js` → http://localhost:3000.
  - Uses **in-memory** storage (wiped on restart) and always shows the storage warning.
  - Uses the default key `demo-key-change-me` and login `owner` / `demo123`.
  - This is **not** the live app. Its MCP URL starts with `http://localhost`.
- **Production:** run `vercel deploy --prod` in the folder. It takes about 10 seconds. `https://paypromise.vercel.app` switches to the new version a few seconds after "READY".
- **Not in git.** The folder isn't a git repo and git isn't installed, so deploys go straight from your computer via the Vercel CLI.

---

## 15. Known limitations (be ready if asked)

| Limitation | Why it's acceptable now | What you'd do next |
|---|---|---|
| **Cold starts:** after idling, the first request can take up to ~10 s | The page shows "Loading…" and retries. Warm requests take ~0.3 s | Paid plan / keep-warm, or move functions to Mumbai (`bom1`) to sit closer to users |
| **One seller per deployment** (single login, one UPI ID) | It's a first version for one business | Accounts + per-seller data (multi-tenant) |
| **Reminders are sent by hand** through WhatsApp links | Costs nothing, no WhatsApp Business approval needed | WhatsApp Business API for scheduled automatic nudges (paid) |
| **"Already paid" isn't verified** | Owner checks the bank | UPI/bank reconciliation |
| **UPI collects principal only** | Keeps the buyer relationship | Option to include interest |
| **Last save wins** if Claude and the owner edit the same case at the same moment | Rare for one owner | Version check on save |
| **Dashboard edits aren't logged** in the timeline | Only the result matters for v1 | Edit history |
| **Owner opening the buyer link counts as a buyer view** | Minor | Skip views from a logged-in owner |
| **No login rate limit, single shared password** | Demo account | Proper auth |
| **Vercel Hobby plan doesn't allow commercial use** | Fine for a demo | Vercel Pro (about $20 a month) when charging customers |
| **Buyer email stored but unused** | — | Email reminders |
| **Interest uses a fixed bank rate** | Rate changes rarely | Track the rate history and apply it by date |

---

## 16. Why this needs an app, not just Claude (your pitch answer)

Claude can write a great reminder, but once the chat ends:
- **No one hosts the buyer's page.** The buyer needs a link that works on their phone, with UPI, without Claude.
- **No one records the buyer's reply.** Promises, disputes and "already paid" come from the *buyer*, who never talks to Claude.
- **No one keeps counting.** Interest grows daily and promises break on a date. The app recalculates on every view.
- **No one remembers 50 cases over months.** The app is the memory, and Claude can query it any time ("who broke their promise?").

**The split:** Claude is the writer, paid for by the customer's own Claude plan. PayPromise is the memory, the calculator and the public page, and the only running cost is hosting.

---

## 17. Quick test checklist before recording

1. Open https://paypromise.vercel.app and log in, so the server is awake. Check there's no yellow banner.
2. In Claude, with PayPromise switched on: create a new case from a typed request.
3. Refresh the dashboard: the new case appears with **via Claude**.
4. Open it, edit a reminder, click **Save changes**, and watch "Saved" and the preview update.
5. Click **Open buyer's page**, then promise a date. Back on the dashboard, the status is **Promised**.
6. In Claude: "Who broke their promise? Write firmer reminders." It finds Sharma Traders and rewrites them.
7. In Claude: "Mark Gupta Packaging as paid." Check the collected total on the dashboard goes up.

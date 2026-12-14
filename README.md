# PayPromise — get paid on time

A collections desk for Indian small businesses (MSMEs), run from the owner's own Claude.
**No AI inside the app.** Claude reads invoices and writes reminders, then sends them to the app over MCP. PayPromise does the rest:

- saves each unpaid invoice as a case
- counts days overdue and calculates late-payment interest under the MSMED Act (3× RBI bank rate, compounded monthly)
- hosts a live payment page for each buyer: pay by UPI, promise a date, raise a dispute, or say "already paid"
- flags broken promises automatically, and shows when the buyer opened the link
- lets the owner edit everything and send reminders through WhatsApp share links

## Test login
- Username: `owner`
- Password: `demo123`

## Connect to Claude (about 1 minute)
1. In Claude, open **Settings → Connectors → Add custom connector**.
2. Name: `PayPromise`. URL: `https://YOUR-APP.vercel.app/api/mcp?key=YOUR_MCP_KEY`
3. Click **Add**, then turn PayPromise on in a chat (the tools/"+" menu).
4. Try one of these:
   - "Sharma Traders owes me ₹1.8 lakh on invoice INV-214, dated 20 Aug, due 25 Sep. Their WhatsApp is 9876543210. Chase them politely."
   - *(attach an invoice photo)* "Create a collection case for this invoice."
   - "Who broke their payment promise? Write firmer reminders for them."
   - "Mark Gupta Packaging as paid."

## MCP tools
| Tool | What it does |
|---|---|
| `create_case` | Creates a case from Claude's extracted invoice data plus 3 escalating reminders |
| `list_cases` | Lists live status, overdue days, interest, promises, disputes and totals |
| `get_case` | Returns full details and the activity timeline |
| `update_case` | Rewrites reminders, fixes details, marks paid, resolves a dispute or adds a note |

## Deploy (Vercel, free)
1. Push this folder to a GitHub repo, then go to vercel.com → **Add New Project** → import it. Framework preset: **Other**. No build command is needed.
2. In the project, open **Storage → Create / Connect → Upstash for Redis** (free) and connect it. This adds the `KV_REST_API_URL` and `KV_REST_API_TOKEN` env vars automatically.
3. Under **Settings → Environment Variables**, add:
   - `MCP_KEY`: any long random string
   - `ADMIN_USER`: `owner`
   - `ADMIN_PASSWORD`: `demo123`
   - `SELLER_NAME`: e.g. `Shree Ganesh Textiles`
   - `SELLER_UPI`: e.g. `yourname@okhdfcbank` (enables the "Pay via UPI" button)
   - `BANK_RATE`: the current RBI bank rate in % (default 5.75)
   - `SESSION_SECRET`: any random string
4. **Redeploy.** Open the app, log in and click **Load sample data**.

Local run: `node dev.js`, then open http://localhost:3000. This uses in-memory storage and needs no dependencies.

## Stack
Plain Node serverless functions plus static HTML, with **zero npm dependencies**. The MCP server is hand-written JSON-RPC over Streamable HTTP. Data is stored in Upstash Redis through its REST API. The only running cost is hosting.

# PayPromise — submission details

**Video:** <paste your video link here>

**Live app:** https://paypromise.vercel.app
**Test login:** username `owner`, password `demo123`

**MCP link:**
```
https://paypromise.vercel.app/api/mcp?key=YOUR_MCP_KEY
```

## Connect it to Claude (about 1 minute)

1. In Claude (claude.ai or the desktop app), open **Settings → Connectors**.
2. Click **Add custom connector**.
3. Name: `PayPromise`. URL: paste the MCP link above. Leave the advanced/OAuth settings empty, then click **Add**.
4. In a new chat, click the **+** (tools) button and switch **PayPromise** on.
5. Try a request:
   - "Sharma Traders owes me ₹1.8 lakh on invoice INV-214, dated 20 Aug, due 25 Sep. Their WhatsApp is 9876543210. Chase them politely."
   - Attach an invoice photo or PDF: "Create a collection case for this invoice."
   - "Who broke their payment promise? Write firmer reminders for them."
   - "Mark Gupta Packaging as paid."

## Then check it in the app

1. Open https://paypromise.vercel.app and log in.
2. The case Claude just created is on the dashboard, marked "via Claude".
3. Open it. Edit any field or reminder and click **Save changes**. The interest, total and message previews recalculate as soon as it saves. (If the app has been idle, the first page load can take a few seconds while the server wakes up.)
4. Click **Open buyer's page**. This is the live page the buyer gets on WhatsApp: pay by UPI, promise a date, say "already paid" or raise a dispute.

Claude does the reading and writing. PayPromise has no AI inside: it stores cases, calculates MSMED Act interest, hosts each buyer's payment page and tracks promises.

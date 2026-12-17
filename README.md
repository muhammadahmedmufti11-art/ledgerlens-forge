# LedgerLens

**A Rovo agent and Jira issue panel that checks every expense and purchase request against your own Confluence finance policy, cites the exact clause, catches duplicates and split purchases, and tells you who has to approve.**

Built on Atlassian Forge for Codegeist 2026 (Apps for Specialized Industries: finance).

## The problem

Finance teams approve spend from Jira Service Management queues, but the rules live in Confluence pages nobody reads. Approvers re-check limits by hand, requesters get bounced for missing receipts days later, and duplicate or split claims slip through because no one compares requests side by side.

## Autopilot and Spend Control

- **Autopilot** (`trigger` on `avi:jira:created:issue`): every new request in a switched-on project is checked within seconds, gets a cited review comment, a `lens-*` label, and issue links to the original it duplicates or the other parts of a split purchase. On by default for the project key `FIN`; set the `AUTOPILOT_PROJECTS` Forge variable (comma-separated keys) or use the switch on Spend Control.
- **Spend Control** (`jira:projectPage`): held before payment, split purchases caught, median time to verdict, verdict and category charts, and the list of requests that still need a person.

## What LedgerLens does

| | |
|---|---|
| **Policy check with citations** | Reads the request (amount, currency, category, vendor, purpose, receipt) and checks it against the approval matrix and policy text in Confluence. Every finding links to the clause it rests on. |
| **One clear verdict** | Ready for approval · Needs senior approval · Missing information · Outside policy, plus the person or role who must approve. |
| **Duplicate and split-purchase detection** | Compares against the project's last 60 days: same vendor and amount, same amount on the same day, or several requests from one person to one vendor that together cross a limit. |
| **Rovo agent** | Ask "check this request", "what needs attention in FIN?", or "what's the hotel limit in London?" in Rovo chat. Answers come only from your policy, with sources. |
| **Issue panel** | The same check right on the issue, with one click to post the review as a comment and set a `lens-*` label for queues and automation. |
| **Forge LLM, only where it helps** | Rules handle the structured cases. When a requester writes "came to about eleven hundred pounds", Forge LLM fills the gap and the UI marks that field as read by AI. It never supplies a business purpose. |
| **Currency conversion** | Converts at the exchange-rate table in the policy pages. A currency with no rate is flagged. |
| **Live policy** | "Check again" re-reads Confluence, so a policy edit shows at once. |
| **MCP tools** | A `rovo:mcp` server (preview) exposes the four read-only checks to Rovo Studio agents and approved MCP clients. |
| **Runs on Atlassian** | No external servers, no egress. Data stays in the customer's Atlassian cloud. |

A person always makes the approval decision. LedgerLens prepares it.

## How it works

```
Jira issue ─► extract facts (rules, then Forge LLM for gaps)
                      │
Confluence pages ─► policy index: clause chunks (BM25 retrieval) + approval matrix + escalation tiers
  (label: finance-policy)        │
                      ▼
              evaluate: limits · approver · receipts · purpose · duplicates · split purchases
                      │
        ┌─────────────┴──────────────┐
   Rovo agent actions          Jira issue panel (UI Kit)
   (5 actions)                 + review comment & lens-* label
```

- `src/core/` pure logic, fully unit-tested (`npm test`): policy parsing, retrieval, extraction, rules, duplicates.
- `src/adapters/` Forge APIs: Jira REST (reads as the user, writes as the app), Confluence REST, Forge LLM.
- `src/index.js` Rovo action handlers and the panel resolver.
- `src/frontend/index.jsx` UI Kit issue panel.

### Policy format

Label any Confluence pages `finance-policy` (change with `forge variables set POLICY_LABEL your-label`). Headings become citable sections. One page should hold an approval matrix table with columns like:

| Category | Line manager approves up to | Approver above that | Maximum | Receipt required over | Notes |
|---|---|---|---|---|---|
| Travel | USD 1,500 | Department Head | USD 8,000 | USD 25 | |

Sentences like "Any single request above USD 10,000 requires approval from the CFO" become escalation tiers automatically. With no labelled pages, LedgerLens uses a built-in sample policy and says so.

A table with a `Currency` column and a `Rate (1 unit in USD)` column sets exchange rates. If a project keeps the Labels field off its edit screen, the review comment is still posted and the verdict is saved as the issue property `ledgerlens-verdict`.

## Install (judges)

Use the installation link on the Devpost page, install on **Jira**, then on **Confluence** for the same site (Confluence lets it read your policy pages; without it the sample policy is used). Then:

1. Create a Jira project (key `FIN`) and add a few requests, or run `npm run seed:jira` (see below).
2. Open any request issue: the **LedgerLens policy check** panel is under the issue's "Apps" button.
3. Open Rovo chat, pick **LedgerLens Finance Reviewer**, and try the conversation starters.

## Develop

```bash
npm install
npm test            # 24 tests: core logic, full flow on demo data, adapters against a mocked Forge API
npm run simulate    # runs the triage and checks on the 9 demo requests locally
forge register      # once, creates your app id in manifest.yml
forge deploy
forge install --site your-site.atlassian.net --product jira
forge install --site your-site.atlassian.net --product confluence
```

Demo data for a real site (needs an Atlassian API token in your shell, never committed):

```bash
export ATLASSIAN_SITE=your-site.atlassian.net ATLASSIAN_EMAIL=you@example.com ATLASSIAN_API_TOKEN=...
SPACE_KEY=FIN npm run seed:confluence
PROJECT_KEY=FIN ISSUE_TYPE=Task npm run seed:jira
```

Optional: `forge variables set LEDGERLENS_USE_LLM false` turns off the Forge LLM pass.

## License

MIT

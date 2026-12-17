# LedgerLens

**Your finance policy lives in Confluence. Your spend requests live in Jira. LedgerLens keeps them in step: it reviews every request against the policy as it is raised, cites the clause behind each finding, and when finance edits the policy, it checks every open request again and tells you which verdicts changed.**

Built on Atlassian Forge for Codegeist 2026, in the Apps for Business Teams track (finance).

## The problem

Finance writes the spend policy in Confluence and approves requests in Jira, and the two drift apart. Approvers check limits from memory. Nobody compares requests side by side, so the same monitor gets claimed twice, or a purchase arrives as three requests that each sit under the limit. And when finance changes a limit, requests already in the queue are still judged by the old one, because nobody goes back through them.

## What LedgerLens does

| | |
|---|---|
| **Autopilot** | A `trigger` on issue creation reviews each new request in a switched-on project, usually within half a minute: a review comment with the verdict and a cited clause for every finding, a `lens-*` label, issue links to a duplicate or the other parts of a split purchase, and assignment to the person mapped to the approver role the policy names. |
| **Policy watch** | A `trigger` on Confluence page edits. When a page labelled `finance-policy` changes, a queue consumer checks every open request in each Autopilot project against the new version. Each request whose verdict changed gets a comment ("Approval Matrix (version 2) was edited… Outside policy → Needs senior approval"), and Spend Control shows what changed. |
| **Policy pages that disagree** | If the prose policy and the approval matrix state different limits for one category, Spend Control says so, and a request that falls between the two figures gets a warning citing both pages. |
| **Checks** | Amount, category, business purpose, line-manager limit, maximum, global escalation tiers ("above USD 10,000 requires the CFO"), receipts, yearly allowances ("up to USD 2,000 per year", counted across the requester's year and only for what the clause names), duplicates, split purchases, and currency conversion at the policy's own rate table. |
| **Form fields** | Custom fields named Amount, Currency, Category, Vendor, Business purpose, Expense date or Cost centre (a Jira or JSM request form) are found by name and read first. The description is the fallback. |
| **Spend Control** (`jira:projectPage`) | Money held before payment, split purchases caught, median time from request to verdict, where the money stands, spend by category, the list that still needs a person, the audit trail, approver mapping, the Autopilot switch, and a one-click demo setup. |
| **Issue panel** | The same check on every request, with the approval path, the quoted clause per finding, "Check again" and "Post review to issue". |
| **Rovo agent** | Six actions: check a request, search the policy, find duplicates, triage a queue, explain what the last policy edit changed, post the review. The agent is told to answer only from the cited passages. |
| **MCP** | A `rovo:mcp` server exposes the four read-only checks as MCP tools for other agents and approved MCP clients. |
| **Forge LLM, only for gaps** | When a requester writes "about eleven hundred pounds", Forge LLM reads the amount, and the review marks that field as read by AI. It never supplies a business purpose. |
| **Runs on Atlassian** | No external servers and no egress. |

A person always makes the approval decision. LedgerLens prepares it.

## How it works

```
Jira request ─► facts: form fields, then the description, then Forge LLM for gaps
                      │
Confluence pages ─► policy index: clause chunks (BM25) + approval matrix + escalation tiers
 (label finance-policy)  + exchange rates + yearly allowances + cross-page conflicts
                      │
                      ▼
            evaluate: limits · approver · receipts · purpose · allowance · duplicates · splits
                      │
   ┌──────────────┬───┴──────────┬──────────────┬─────────────────┐
 Autopilot     Policy watch    Issue panel    Spend Control    Rovo agent + MCP
 (Jira trigger) (Confluence trigger → queue)
```

- `src/core/` pure logic, unit-tested: policy parsing, retrieval, extraction, form fields, rules, duplicates, re-checks, stats.
- `src/adapters/` Forge APIs: Jira REST, Confluence REST, key-value storage, Forge LLM, demo setup.
- `src/index.js` Rovo actions, MCP tools, triggers, queue consumer and resolvers. `src/frontend/` UI Kit panel and Spend Control.

### Policy format

Label Confluence pages `finance-policy` (change it with `forge variables set POLICY_LABEL your-label`). Headings become citable sections. One page holds an approval matrix table:

| Category | Line manager approves up to | Approver above that | Maximum | Receipt required over | Notes |
|---|---|---|---|---|---|
| Travel | USD 1,500 | Department Head | USD 8,000 | USD 25 | |

Sentences like "Any single request above USD 10,000 requires approval from the CFO" become escalation tiers, "a written exception approved by the Finance Controller" names who clears a blocked request, and a table with `Currency` and `Rate` columns sets exchange rates. With no labelled pages, LedgerLens uses a built-in sample policy and says so.

Policy pages are read as the app, so keep them in a space your requesters may read.

## Try it (judges)

1. Install with the link on the Devpost page, on **Jira** and on **Confluence** for the same site.
2. Open any Jira project as a project admin. In the project sidebar, open **Spend Control** and press **Set up the demo**. It creates a **LedgerLens Finance Policy** space with the policy pages, switches Autopilot on for this project, maps the policy's approver roles to you, raises nine sample requests and reviews them. Without Confluence, it uses the built-in sample policy and says so.
3. Raise your own request in that project, for example summary `Webcam and headset`, description `Amount: $340` / `Category: Hardware` / `Vendor: Dell` / `Purpose: customer calls`, with any file attached as the receipt. The LedgerLens comment appears within about half a minute: it is the third Dell request, so it is flagged as a split purchase and assigned to the IT Director role (you, after the demo).
4. Edit the **Approval Matrix** page: change the Training maximum from USD 2,000 to USD 3,000 and publish. Within a minute or two, the AWS re:Invent request gets a comment that its verdict changed, and Spend Control shows the change and that the two policy pages now disagree.
5. Rovo chat: pick **LedgerLens Finance Reviewer** and ask "Which requests in this project need attention?" or "Can I expense a hotel in London?". Rovo must be on for the site.

## Develop

```bash
npm install
npm test            # 58 tests: policy logic, Autopilot, policy watch, conflicts, form fields, adapters against a mocked Forge API
npm run simulate    # the checks on the demo requests, locally
forge register && forge deploy
forge install --site your-site.atlassian.net --product jira
forge install --site your-site.atlassian.net --product confluence
```

Autopilot is off until a project admin switches it on (Spend Control) or runs the demo setup. `forge variables set LEDGERLENS_USE_LLM false` turns off the Forge LLM pass.

## License

MIT

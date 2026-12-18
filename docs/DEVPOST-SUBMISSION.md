# Devpost submission text: LedgerLens

Paste each section into the matching Devpost field. Fill the [brackets] at the end.

**Project name:** LedgerLens

**Tagline:** Keeps spend approvals in Jira in step with the finance policy in Confluence: every request reviewed and cited as it is raised, and re-checked when the policy changes.

**Category:** Apps for Business Teams

**Bonus prizes to enter:** Best Agents (Rovo), Best app with Atlassian MCP

**Installation link:** [from the Forge developer console > LedgerLens > Distribution]

**Demo video:** [YouTube link, public, under 5 minutes]

**Code:** [GitHub link, if public]

**Testing instructions for judges:**
1. Install with the link on **Jira** and on **Confluence** for the same site. Rovo chat needs a site with Rovo; everything else works without it.
2. Open any Jira project as a project admin, open **Spend Control** in the project sidebar, and press **Set up the demo**. It creates a "LedgerLens Finance Policy" Confluence space with the policy pages, turns Autopilot on for that project, maps the policy's approver roles to you, and raises and reviews nine sample requests. It takes about a minute.
3. Raise a request in that project: summary `Webcam and headset`, description `Amount: $340`, `Category: Hardware`, `Vendor: Dell`, `Purpose: customer calls`, and attach any file as the receipt. The LedgerLens comment appears within about half a minute. It is the third Dell request from the same person, so it is flagged as a split purchase (USD 1,140 together, over the USD 500 limit) and assigned to the IT Director role, which the demo mapped to you. Without an attachment the verdict is Missing information instead, because Hardware needs a receipt, and it is still assigned.
4. In Confluence, open **Approval Matrix**, change the Training row's Maximum from USD 2,000 to USD 3,000, and publish. Within a minute or two, "AWS re:Invent ticket" gets a comment that its verdict changed, and Spend Control shows the change and warns that the two policy pages now disagree.
5. Open any request's **LedgerLens policy check** panel (Apps button on the issue), and Rovo chat > **LedgerLens Finance Reviewer**.

---

## Inspiration

Many teams write their spend policy in Confluence and raise spend requests in Jira, and the two drift apart. Approvers check limits from memory. Nobody compares requests side by side, so the same monitor gets claimed twice, or one purchase arrives as three requests that each sit under the limit. And the drift gets worse every time finance edits the policy: requests already in the queue are still judged by yesterday's limits, because nobody goes back through them.

The policy and the requests are already in Atlassian. We wanted an app that keeps them in step, on its own, while a person still makes every decision.

## What it does

**Autopilot reviews each request as it is raised.** In a project with Autopilot on, LedgerLens reviews every new request, usually within half a minute. It posts a comment with the verdict (Ready for approval, Needs senior approval, Missing information or Outside policy) and every finding linked to the policy clause it rests on. It sets a `lens-*` label for queues and Automation, links the request to a duplicate or to the other parts of a split purchase, and assigns it to the person mapped to the approver role the policy names.

**Policy watch re-checks the queue when the policy changes.** When finance edits a Confluence page labelled `finance-policy`, LedgerLens checks every open request against the new version. Only requests whose verdict changed get a comment, such as "Approval Matrix (version 2) was edited, so LedgerLens checked this request again: Outside policy → Needs senior approval". Spend Control shows the edit and what it changed: "1 verdict changed: $2,899 no longer outside policy."

**It notices when the policy contradicts itself.** If the written policy says training is covered up to $2,000 a year but the approval matrix says $3,000, Spend Control warns that the pages disagree, and every request that falls between the two figures gets a warning citing both pages.

**The checks** cover amount, category, business purpose, line-manager limits, maximums, escalation tiers written in prose ("any request above USD 10,000 requires approval from the CFO"), receipts, yearly allowances (counted across the requester's year, and only for what the clause names), duplicates, split purchases, and currency conversion at the exchange rates written in the policy. A blocked request goes to whoever the policy says approves exceptions.

**It reads request forms.** Custom fields named Amount, Currency, Category, Vendor or Business purpose, as on a Jira or JSM request form, are found by name and read first. A free-text description still works.

**Spend Control** is a Jira project page for the finance lead: money held before payment, split purchases caught, median time from request to verdict, where the money stands, spend by category, one list of what still needs a person, the audit trail with the policy version each review used, approver mapping, the Autopilot switch, and a one-click demo setup.

**The issue panel** shows the same check on every request, with the approval path, the quoted clause behind each finding, "Check again" and "Post review to issue".

**A Rovo agent** with six actions (check a request, search the policy, find duplicates, triage a queue, explain the last policy change, post the review), and a **`rovo:mcp` server** that exposes the four read-only checks as MCP tools for other agents.

## How we built it

- **Forge, Runs on Atlassian:** a `rovo:agent` with six `action` modules, a `rovo:mcp` server, a `trigger` on Jira issue creation (Autopilot), a `trigger` on Confluence page updates with a `consumer` queue for the re-check (policy watch), a UI Kit `jira:projectPage` (Spend Control) and `jira:issuePanel`, Forge key-value storage, and the Forge `llm` module. No external servers and no egress.
- **Policy index:** Confluence pages are split by heading into citable clauses and ranked with BM25 and finance query expansion. The approval-matrix table becomes limits, approvers and receipt thresholds. Prose becomes escalation tiers, yearly allowances, the exception approver and cross-page conflicts. Teams keep writing policy the way they do now; LedgerLens needs a label and a matrix table.
- **Deterministic first:** finance needs the same answer every time, so the rules engine decides. Forge LLM only reads a field the rules can't, such as "about eleven hundred pounds", and the review marks it as read by AI. It never supplies a business purpose.
- **Permissions:** the panel and the agent read issues as the user. Autopilot and policy watch have no user, so they read as the app, only in projects an admin switched on. Comments, labels and links are written as the app, and a retried event never reviews a request twice.
- **Tests:** 59 automated tests cover the policy parsing, the checks, Autopilot, policy watch, conflicts, form fields, the Spend Control numbers, the full flow on the demo requests, and the Jira and Confluence adapters against a mocked Forge API. GitHub Actions runs them on every push and deploys with the Forge CLI.

## Challenges we ran into

- **Re-checking without noise.** A policy edit must not re-post a review on every request. Policy watch reuses the facts read at the first review, so only the policy can change a verdict, and it comments only where the verdict changed.
- **Forge limits.** Confluence triggers can't filter out the app's own events, and triggers have short time limits, so the re-check runs in a queue consumer with a longer limit.
- **False positives a finance team would spot.** "Same amount on the same day" flagged two people's unrelated $420 purchases, and a home-office allowance was being applied to work monitors. Now a likely duplicate needs the same requester (another person's matching purchase is only noted), amounts must share a currency, and an allowance applies only to what its clause names.
- **Search lag.** Confluence search can take hours to index a new page, so LedgerLens also reads the label's page list directly.

## Accomplishments we're proud of

- Finance edits one cell in Confluence, and the Jira queue updates itself, with a comment explaining each change.
- Every finding can be checked in one click, because it shows its source.
- A judge can go from install to a working demo with one button.

## What we learned

The most useful thing an agent can do in finance is not to decide. It is to keep the rules and the work in step, and put the right clause, numbers and approver in front of the person who decides.

## What's next

- An append-only review history per request, for auditors.
- Per-department policy pages.
- An Automation action, so teams can add their own steps after a verdict.
- Marketplace listing.

## Built with

Atlassian Forge, Rovo agents, Rovo MCP, Forge LLMs, UI Kit, Forge triggers and queues, Jira REST API, Confluence REST API, JavaScript, Node.js

---

## "How does your project meet the main technology requirement?"

LedgerLens is a Forge app (Runs on Atlassian) for Jira, Confluence and Rovo. It adds a Rovo agent with six Forge actions, a `rovo:mcp` server exposing four of them as MCP tools, a trigger that reviews each new Jira request, a Confluence page-update trigger and queue consumer that re-check open requests when the policy changes, a UI Kit Jira project page and issue panel, Forge key-value storage, Confluence and Jira REST calls, and the Forge LLM module for field extraction.

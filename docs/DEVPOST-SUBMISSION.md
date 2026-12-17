# Devpost submission text: LedgerLens

Paste each section into the matching Devpost field. Fill the three [brackets] after deploying.

**Project name:** LedgerLens

**Tagline (short description):** Reviews every spend request the moment it lands in Jira: checks it against your own Confluence policy, cites the clause, catches duplicates and split purchases, and routes it to the right approver.

**Category:** Apps for Specialized Industries (finance)

**Bonus prizes to enter:** Best Agents (Rovo), Best app with Atlassian MCP

**Installation link:** [paste the link from the Forge developer console > your app > Distribution]

**Note for judges:** install on a site that has Rovo to see the agent and MCP tools. Autopilot is on for a project with the key FIN; for any other project, open Spend Control in the project sidebar and switch Autopilot on (project admins only). Then raise a request such as "Need a new Dell webcam, $340, for customer calls" and open it once the LedgerLens comment appears (Autopilot events usually arrive within a minute). To see routing, pick approvers on Spend Control > Approvers first. With no `finance-policy` pages, LedgerLens runs on a built-in sample policy and says so.

**Demo video:** [YouTube link, public, under 5 minutes]

**Code:** [GitHub link, optional]

---

LedgerLens reviews every spend request the moment it lands in Jira. Before a human opens it, it has checked the request against your own Confluence policy, cited the clause, caught duplicates and split purchases, and routed it to the right approver. A 2015 GBTA survey put a manual expense-report check at about 20 minutes and $58, with about one in five reports sent back for fixes. LedgerLens does the check in seconds, so finance only decides.

## Inspiration

Every company writes a spend policy, puts it in Confluence, and then approves requests in Jira without looking at it. Approvers check limits from memory. Requesters find out about a missing receipt three days later. And because nobody compares requests side by side, the same $420 monitor gets claimed twice, or a $1,140 purchase arrives as three requests that each sit under the $500 limit.

The policy already exists and the requests are already in Jira. We wanted something that connects the two and does the checking on its own, while a person still makes the decision.

## What it does

**Autopilot: zero clicks.** When a request is raised in a project with Autopilot on, LedgerLens reviews it within seconds, as the app:
- posts a review comment with the verdict, the approver and every finding linked to its policy clause;
- sets a `lens-*` verdict label that queues, filters and Automation can use;
- links the request to the original it duplicates, or to the other parts of a split purchase;
- assigns it to the person an admin mapped to the approver role the policy names (for example, IT Director);
- records the result for Spend Control.

**Spend Control**, a Jira project page for the finance lead: money held before payment (duplicates and over-cap requests), split purchases caught, median time from request to verdict, a chart of where requests stand, spend by category, and one list of what still needs a person. An **audit trail** records every review with the Confluence page and version it was checked against, which is the evidence internal-controls and SOX audits ask for. Project admins switch Autopilot on or off and map approver roles to people here.

**The issue panel** shows the same check on every request: the amount, the approval path (raised, policy check, the named approver, finance pays), the quoted policy clause behind each problem, "Check again" to re-read the live policy, and "Post review to issue".

**A Rovo agent** with five actions: check a request, search the policy, find duplicates, triage a whole queue, and post the review. The four read-only checks are also exposed through a `rovo:mcp` server, so other Rovo agents and approved MCP clients can use them.

Under all of it:
- **Verdicts:** Ready for approval, Needs senior approval, Missing information, or Outside policy, plus who must approve.
- **The live policy.** Change a limit in Confluence, and the next check follows it. There is no copy of the policy to keep in sync.
- **Duplicate and split-purchase detection** across the project's last 60 days. A resubmitted item counts once in a split total.
- **Currency conversion** at the exchange rates written in the policy itself. A currency with no rate is flagged for a person.
- **Missing-information checks** for amount, category, business purpose and receipts. A request to buy has no receipt yet; a reimbursement must have one.
- **Escalation tiers** read straight from policy prose ("Any request above USD 10,000 requires approval from the CFO").

## How we built it

- **Forge**, with a `rovo:agent`, five `action` modules, a `rovo:mcp` server, a `trigger` on issue creation for Autopilot, a UI Kit `jira:projectPage` with charts for Spend Control, a UI Kit `jira:issuePanel`, Forge key-value storage, and the Forge `llm` module. It is Runs on Atlassian: no external servers and no egress.
- **Policy index:** Confluence storage-format pages are split by heading into citable clause chunks, ranked with BM25 and finance-specific query expansion. The approval-matrix table is parsed into limits, approvers and receipt thresholds, and escalation sentences become tiers. Teams keep writing policy in Confluence; LedgerLens needs only a label and an approval-matrix table.
- **Extraction:** deterministic first, for amount, currency, category, vendor, date, cost centre, purpose and receipts, because finance needs answers it can repeat. Forge LLM is called only when the rules can't read a field, such as "came to about eleven hundred pounds". The UI and the comment mark that field as read by AI.
- **Permissions:** in the panel and the agent, issues are read as the user, so they see only what that person can see. Autopilot has no user, so it reads as the app, only in projects an admin switched on. Comments, labels and links are written as the app, and a retried event never reviews a request twice.
- **Tests:** 32 automated tests cover the policy logic, Autopilot (split purchases, duplicates, retries, failed links), the Spend Control numbers, the full flow on ten demo requests, and the Jira and Confluence adapters against a mocked Forge API. GitHub Actions runs them on every push and deploys with the Forge CLI.

## Challenges we ran into

- **Citations precise enough to trust.** Whole-page retrieval pointed approvers at a 3,000-word policy. Splitting by heading, with windows for long sections, lets every finding link to the paragraph it comes from.
- **Duplicates versus splits.** The first version flagged the original request as a duplicate of its resubmission. Now only earlier requests count against a later one, and exact duplicates are kept out of split-purchase totals.
- **When to use an LLM.** Approvers need the same answer every time, so the LLM fills gaps (amount, category, vendor) and never overrides a value the rules found. It never supplies a business purpose, because a missing purpose is the requester's to give.

## Accomplishments we're proud of

- The review is done before anyone opens the request. In our demo, a $340 webcam that any manager would approve is caught as the third part of a $1,140 split purchase within seconds.
- It works on a team's existing policy pages: label them `finance-policy` and include an approval-matrix table.
- Every verdict can be checked in one click, because it shows its sources.
- It works on a fresh site too: with no policy pages it runs on a built-in sample policy and says so clearly.

## What we learned

The most useful thing an AI agent can do in finance is not to decide. It is to put the right clause, the right numbers and the right approver in front of the person who decides.

## What's next

- Per-team policy overrides, with one matrix per department.
- An Automation action, so teams can add their own steps after a LedgerLens verdict.
- Publishing on the Atlassian Marketplace.

## Built with

Atlassian Forge, Rovo agents, Rovo MCP, Forge LLMs, UI Kit, Jira REST API, Confluence REST API, JavaScript, Node.js

---

## "How does your project meet the main technology requirement?"

LedgerLens is a Forge app (Runs on Atlassian) that integrates with Jira, Confluence and Rovo. It adds a Rovo agent with five Forge actions, a `rovo:mcp` server exposing four of them as MCP tools, a Forge trigger that reviews each new request automatically, a UI Kit Jira project page (Spend Control) and issue panel, Forge key-value storage, Confluence REST reads of labelled policy pages, Jira REST reads and writes (comments, labels, issue links, assignee), and the Forge LLM module for field extraction.

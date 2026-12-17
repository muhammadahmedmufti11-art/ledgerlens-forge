# Devpost submission text: LedgerLens

Paste each section into the matching Devpost field. Fill the three [brackets] after deploying.

**Project name:** LedgerLens

**Tagline (short description):** A Rovo agent that checks every spend request against your own Confluence policy, cites the clause, catches duplicates, and names the approver.

**Category:** Apps for Specialized Industries (finance)

**Bonus prizes to enter:** Best Agents (Rovo), Best app with Atlassian MCP

**Installation link:** [paste the link from the Forge developer console > your app > Distribution]

**Note for judges:** install on a site that has Rovo to see the agent and MCP tools. On a site without Rovo, the Jira issue panel still works. With no `finance-policy` pages, LedgerLens runs on a built-in sample policy and says so in the panel.

**Demo video:** [YouTube link, public, under 5 minutes]

**Code:** [GitHub link, optional]

---

## Inspiration

Every company writes a spend policy, puts it in Confluence, and then approves requests in Jira without looking at it. Approvers check limits from memory. Requesters find out about a missing receipt three days later. And because nobody compares requests side by side, the same $420 monitor gets claimed twice, or a $1,200 purchase arrives as three requests under the $500 limit.

The policy already exists and the requests are already in Jira. We wanted an agent that connects the two and does the boring checking, while a person still makes the decision.

## What it does

LedgerLens reads a Jira or Jira Service Management request and checks it against the company's own finance policy in Confluence:

- **A verdict in one line:** Ready for approval, Needs senior approval, Missing information, or Outside policy, plus who must approve.
- **Every finding is cited.** "Above the USD 1,000 line-manager limit for Software, so IT Director must approve" links to the clause in Confluence.
- **Duplicate and split-purchase detection** across the project's last 60 days.
- **Reads the live policy.** Change a limit in Confluence, press "Check again", and the verdict follows. There is no copy of the policy to keep in sync.
- **Currency conversion** at the exchange rates written in the policy itself. A currency the policy has no rate for is flagged for a human.
- **MCP tools.** The four read-only checks are also exposed through a `rovo:mcp` server, so other Rovo agents and approved MCP clients can use them.
- **Missing-information checks** for amount, category, business purpose and receipts. It knows a request to buy has no receipt yet, but a reimbursement must have one.
- **Escalation tiers** read straight from policy prose ("Any request above USD 10,000 requires approval from the CFO").
- **A Rovo agent** with five actions: check a request, search the policy, find duplicates, triage a whole queue, and post the review.
- **An issue panel** with the same check and a one-click "Post review to issue", which adds a formatted comment and a `lens-*` label that queues and Automation can use.

## How we built it

- **Forge**, with a `rovo:agent`, five `action` modules, a UI Kit `jira:issuePanel`, and the Forge `llm` module. It is Runs on Atlassian: no external servers and no egress.
- **Policy index:** Confluence storage-format pages are split by heading into citable clause chunks, ranked with BM25 and finance-specific query expansion. The approval-matrix table is parsed into limits, approvers and receipt thresholds, and escalation sentences become tiers. Teams keep writing policy the way they already do.
- **Extraction:** deterministic first, for amount, currency, category, vendor, date, cost centre, purpose and receipts, because finance needs answers it can repeat. Forge LLM is called only when the rules can't read a field, such as "came to about eleven hundred pounds". The UI and the comment mark that field as read by AI.
- **Permissions:** issues are read as the user, so the agent sees only what that person can see. Comments and labels are written as the app.
- **Tests:** 24 automated tests cover the logic, the full flow on nine demo requests, and the Jira and Confluence adapters against a mocked Forge API.

## Challenges we ran into

- **Citations precise enough to trust.** Whole-page retrieval pointed approvers at a 3,000-word policy. Splitting by heading, with windows for long sections, lets every finding link to the paragraph it comes from.
- **Duplicates versus splits.** The first version flagged the original request as a duplicate of its resubmission. Now only earlier requests count against a later one, and exact duplicates are kept out of split-purchase totals.
- **When to use an LLM.** Approvers need the same answer every time, so the LLM fills gaps (amount, category, vendor) and never overrides a value the rules found. It never supplies a business purpose, because a missing purpose is the requester's to give.

## Accomplishments we're proud of

- It works on any team's existing policy pages. Add a label and it's live.
- Every verdict can be checked in one click, because it shows its sources.
- It works on a fresh site too: with no policy pages it runs on a built-in sample policy and says so clearly.

## What we learned

The most useful thing an AI agent can do in finance is not to decide. It is to put the right clause, the right numbers and the right approver in front of the person who decides.

## What's next

- Per-team policy overrides, with one matrix per department.
- An Automation action to run the check on create and route the request automatically.
- Publishing on the Atlassian Marketplace.

## Built with

Atlassian Forge, Rovo agents, Rovo MCP, Forge LLMs, UI Kit, Jira REST API, Confluence REST API, JavaScript, Node.js

---

## "How does your project meet the main technology requirement?"

LedgerLens is a Forge app (Runs on Atlassian) that integrates with Jira and Jira Service Management, Confluence and Rovo. It adds a Rovo agent with five Forge actions, a `rovo:mcp` server exposing four of them as MCP tools, a UI Kit Jira issue panel, Confluence REST reads of labelled policy pages, Jira REST reads and writes (comments and labels), and the Forge LLM module for field extraction.

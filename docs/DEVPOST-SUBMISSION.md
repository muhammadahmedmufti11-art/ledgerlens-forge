# Devpost submission text: LedgerLens

The canonical paste text is Step 3 of DEVPOST-PASTE-GUIDE.md; this file matches it.

**Project name:** LedgerLens

**Elevator pitch (170 characters):** Reviews each Jira spend request the moment it is raised, re-checks open ones when finance edits the Confluence policy, and holds a request when two policy pages disagree.

**Category:** Apps for Business Teams

**Bonus prizes to enter:** Best Agents - Rovo/Assignable agents; Best app with Atlassian MCP

**Installation link:** the whole link in INSTALL-LINK.txt

**App ID:** 04990cc6-b514-45be-8392-57186ff12562

**Note for judges:** install on a site that has Rovo to see the agent and MCP tools; without Rovo, the issue panel and Spend Control still work. On the project's Spend Control page, press Set up the demo to load the sample policy and requests.

**Demo video:** [YouTube link, public, under 5 minutes]

**Code:** https://github.com/muhammadahmedmufti11-art/ledgerlens-forge

---

## Inspiration

Every company writes a spend policy, puts it in Confluence, and then approves requests in Jira without looking at it. Approvers check limits from memory. Requesters find out about a missing receipt three days later. And because nobody compares requests side by side, the same $420 monitor gets claimed twice, or a $1,200 purchase arrives as three requests under the $500 limit.

The policy already exists and the requests are already in Jira. We wanted an agent that connects the two and does the checking, while a person still makes the decision.

## What it does

LedgerLens checks Jira spend requests against the finance policy a team already keeps in Confluence. A person still makes every decision.

- **Reviewed the moment it is raised.** With Autopilot on, LedgerLens reviews each new request within seconds, before anyone opens it. It comments with a verdict, the clause it rests on and the approver, and when the request needs more than a line manager it assigns it to the person mapped to that approver role.
- **Re-checked when the policy changes.** When finance edits a policy page, every open request LedgerLens has reviewed is checked again. Each request whose verdict changes gets a comment naming the page version and the findings that moved, and Spend Control shows how much money moved out of or into Outside policy.
- **The stricter limit when pages disagree.** If the policy page allows USD 2,000 a year for Training and the Approval Matrix says USD 3,000, LedgerLens applies USD 2,000. A request between the two is held for the Finance Controller to confirm the limit (shown as Missing information when something else, such as a receipt, is also missing), citing both pages, until the approver the policy names for exceptions confirms which limit applies.
- **Every finding is cited.** "Above the USD 1,000 line-manager limit, so IT Director must approve" links to the Software row of the Approval Matrix.
- **Duplicates and split purchases** across the project's last 60 days. A resubmitted monitor is linked to the original; a dock bought days after a monitor from the same vendor is flagged as a possible split.
- **One next step when a request is Outside policy.** Over a category cap, the only decision left is a written exception from the approver the policy names (the Finance Controller in the sample policy), and the request is assigned to that role.
- **Five verdicts:** Ready for approval, Needs senior approval, Missing information, Needs confirmation, or Outside policy.
- **Spend Control,** a Jira project page: money held before payment, split purchases caught, median time to verdict, the requests that need a person and why, and an audit trail tying every verdict to the policy page and version it used.
- **Currency conversion** at the rates written in the policy itself.
- **A Rovo agent** with six actions: check a request, search the policy, find duplicates, triage a queue, explain the last policy change, and post the review.
- **An assignable agent.** Pick LedgerLens Finance Reviewer from the Agents button on any Jira request. It reviews the request on its own, shows the verdict, the cited findings and a message for the requester, and asks before it posts the review back.
- **MCP tools.** Four read-only checks are exposed through a `rovo:mcp` server for other Rovo agents and approved MCP clients.

## How we built it

- **Forge**, with a `rovo:agent`, six `action` modules, a `rovo:mcp` server, a UI Kit `jira:issuePanel`, a `jira:projectPage`, triggers on issue creation and Confluence page updates, a queue consumer for re-checks, and the Forge `llm` module. It runs on Atlassian: the manifest declares no egress and there are no external servers.
- **Policy index:** Confluence storage-format pages are split by heading into citable clause chunks, ranked with BM25 and finance-specific query expansion. The approval-matrix table is parsed into limits, approvers and receipt thresholds, and escalation sentences become tiers. Teams keep writing policy the way they already do.
- **Extraction:** deterministic first, for amount, currency, category, vendor, date, cost centre, purpose and receipts, because finance needs answers it can repeat. Forge LLM is called only when the rules can't read a field, such as "came to about eleven hundred pounds". The panel and the comment mark that field as read by AI.
- **Permissions:** Rovo actions, the issue panel and the Spend Control page read Jira issues as the person using them, so they show only what that person can see. Autopilot and policy re-checks run with no user, so they read as the app, and only in projects where a project admin turned Autopilot on. Comments, labels, links and assignments are written as the app, and the agent posts a review only for someone allowed to comment on that issue.
- **Confluence write scopes** are used only by the one-click Set up the demo, to create the sample policy space and pages and label them. LedgerLens never edits a team's own pages.
- **Tests:** 71 automated tests: 63 for the policy logic, Autopilot, policy re-checks and page conflicts, and 8 for the Jira and Confluence adapters against a mocked Forge API.

## Challenges we ran into

- **Citations precise enough to trust.** Whole-page retrieval pointed approvers at a 3,000-word policy. Splitting by heading, with windows for long sections, lets every finding link to the paragraph it comes from.
- **Duplicates versus splits.** The first version flagged the original request as a duplicate of its resubmission. Now only earlier requests count against a later one, and exact duplicates are kept out of split-purchase totals.
- **When to use an LLM.** Approvers need the same answer every time, so the LLM fills gaps (amount, category, vendor) and never overrides a value the rules found. It never supplies a business purpose, because a missing purpose is the requester's to give.

## Accomplishments we're proud of

- It works on any team's existing policy pages: label them, switch Autopilot on, and it's live.
- Every verdict can be checked in one click, because it shows its sources.
- It works on a fresh site too: with no policy pages it runs on a built-in sample policy and says so clearly.

## What we learned

The most useful thing an AI agent can do in finance is not to decide. It is to put the right clause, the right numbers and the right approver in front of the person who decides.

## What's next

- Per-team policy overrides, with one matrix per department.
- Publishing on the Atlassian Marketplace.

## Built with

forge, rovo, rovo-mcp, forge-llm, jira, confluence, javascript, node.js, ui-kit

---

## Testing instructions

1. Install with the link on Jira and on Confluence for the same site. Rovo chat needs a site with Rovo; the issue panel and Spend Control work without it.
2. Open the project's Spend Control page (project sidebar) and, as a project admin, press Set up the demo. It creates a "LedgerLens Finance Policy" Confluence space with two sample pages, Expense and Spend Policy and Approval Matrix, labelled finance-policy (skipped if pages with that label already exist). It then turns Autopilot on for the project, maps every approver role to you, and raises and reviews nine sample requests.
   Manual alternative: add the label finance-policy to your own policy and approval-matrix pages (with none, LedgerLens uses a built-in sample policy and says so), then on Spend Control turn Autopilot on and set the approvers.
3. Open "AWS re:Invent ticket" (USD 2,899, Training): Outside policy, over the USD 2,000 Training cap. The one next step is a written exception from the Finance Controller, and the request is assigned to that role. "Monitor (resubmitted)" is linked as a duplicate of "Second monitor", and "Monitor dock and arm" is flagged as a possible split purchase.
4. Raise a request named "Webcam and headset" with these four lines in the description:
   Category: Hardware
   Amount: $340
   Vendor: Dell
   Purpose: webcam and headset for customer calls. Receipt attached.
   Within seconds of it being raised, before anyone opens it, LedgerLens comments with a verdict, the clause it rests on and the approver. On its own it is under the USD 500 Hardware limit, but with the two earlier Dell orders it is flagged as a possible split purchase and routed to the IT Director.
5. In Confluence, edit the Approval Matrix: change the Training maximum from USD 2,000 to USD 3,000 and publish. The policy page still says USD 2,000 a year, so LedgerLens applies the stricter limit: the AWS ticket is checked again, moves to Needs confirmation with both pages cited, and Spend Control shows the change.
6. In Rovo chat pick LedgerLens Finance Reviewer and ask "Which requests need attention?" or "Can I expense a hotel in London?".

## "How does your project meet the main technology requirement?"

LedgerLens is a Forge app that runs on Atlassian (no egress declared) and integrates with Jira, Confluence and Rovo. It adds a Rovo agent with six Forge actions, a `rovo:mcp` server exposing four read-only checks as MCP tools, Forge triggers for Autopilot (issue created) and policy watch (Confluence page updated), a queue consumer for re-checks, a Spend Control project page, a UI Kit Jira issue panel, Confluence REST reads of labelled policy pages, Jira REST reads and writes (comments, labels, links and assignment), and the Forge LLM module for field extraction.

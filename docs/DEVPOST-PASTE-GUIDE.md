# Devpost paste guide: LedgerLens and Daylight

Deadline: **Dec 23, 1:00 AM Pakistan time** (Dec 22, 8:00 PM UTC). Submit LedgerLens first; it's ready now.

Every grey box below is text to copy and paste as it is. Devpost's field names may differ slightly from the ones here; go by the order on screen.

---

## Step 1. Join the hackathon (2 minutes)

1. Open **codegeist2026.devpost.com** on your phone.
2. Log in or sign up.
3. Tap **Join hackathon**, read the rules, tick the box and confirm.

## Step 2. Upload both videos to YouTube (5 minutes each)

The rules say the video must be on YouTube and **Public** (not Unlisted, not Private), under 5 minutes. The LedgerLens video is 2 minutes 44 seconds and the Daylight video 2 minutes 25 seconds.

The files are in your Claude files, in the **Codegeist 2026 hackathon folder** (hackathons/codegeist-2026):
- **LedgerLens-demo-video.mp4**
- **daylight/Daylight-demo-video.mp4**

Download each to your phone, then in the YouTube app tap **+**, **Upload a video**, and pick the file.

**LedgerLens video**

Title:
```
LedgerLens: your Confluence finance policy, checked on every Jira spend request (Codegeist 2026)
```
Description:
```
LedgerLens is a Forge app for Jira and Confluence, built for Atlassian Codegeist 2026 (Apps for Business Teams).

It reads the finance policy your team already keeps in Confluence and checks every Jira spend request the moment it is raised: a verdict, the clause it rests on, the approver, duplicates and split purchases. Edit the policy and open requests are checked again. A Rovo agent answers policy questions with citations, and the checks are exposed as MCP tools.

Built with Forge, Rovo agents, Rovo MCP, Forge LLM, Jira and Confluence.
```
Visibility: **Public**. Audience: **No, it's not made for kids**.

**Daylight video**

Title:
```
Daylight: a Sunshine Act control inside Jira (Codegeist 2026)
```
Description:
```
Daylight is a Forge app for Jira and Confluence, built for Atlassian Codegeist 2026 (Apps for Specialized Industries).

Pharma and device field teams raise doctor meals, speaker fees and travel in Jira. Daylight checks each request against the federal Sunshine Act (Open Payments), state laws and the company's own HCP policy in Confluence before the money moves, and a workflow validator refuses a blocked request at Done. A Rovo agent answers what-if questions, and the same checks are an MCP server.

All clinicians shown are fictional.
```
Visibility: **Public**. Audience: **No, it's not made for kids**.

Copy each video's link (Share > Copy link) for Step 3.

---

## Step 3. LedgerLens project page

On the hackathon page tap **Enter a submission** (or My projects > Create project).

**Project name**
```
LedgerLens
```

**Elevator pitch** (tagline, 170 characters; the limit is 200)
```
Reviews each Jira spend request the moment it is raised, re-checks open ones when finance edits the Confluence policy, and holds a request when two policy pages disagree.
```

**Thumbnail:** upload **devpost-images/ledgerlens/0-thumbnail.png**.

**About the project** (the story box; it takes Markdown, so paste everything in one go)
```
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
```

**Built with** (type each one and press enter)
```
forge, rovo, rovo-mcp, forge-llm, jira, confluence, javascript, node.js, ui-kit
```

**Try it out links:** leave empty, or paste the installation link from below.

**Image gallery:** upload the five pictures in **devpost-images/ledgerlens/** (1 to 5).

**Video demo link:** paste the LedgerLens YouTube link from Step 2.

**Additional info (the hackathon's own questions)**

Category / track:
```
Apps for Business Teams
```
Bonus prizes:
```
Best Agents - Rovo/Assignable agents; Best app with Atlassian MCP
```
Installation link: copy the whole link from **INSTALL-LINK.txt** in the same folder (it is one long line starting with https://developer.atlassian.com/console/install/).

App ID (if asked):
```
04990cc6-b514-45be-8392-57186ff12562
```
Testing instructions (if asked):
```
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
```
How does your project meet the main technology requirement?
```
LedgerLens is a Forge app that runs on Atlassian (no egress declared) and integrates with Jira, Confluence and Rovo. It adds a Rovo agent with six Forge actions, a `rovo:mcp` server exposing four read-only checks as MCP tools, Forge triggers for Autopilot (issue created) and policy watch (Confluence page updated), a queue consumer for re-checks, a Spend Control project page, a UI Kit Jira issue panel, Confluence REST reads of labelled policy pages, Jira REST reads and writes (comments, labels, links and assignment), and the Forge LLM module for field extraction.
```

Save, then go to the last step (see Step 5).

---

## Step 4. Daylight project page

**Wait for one thing first:** Daylight's installation link doesn't exist yet. It needs the Daylight privacy page made public (Share > public link on the Daylight privacy doc) and then the Distribution form saved in the Atlassian developer console. Fill everything else now and add the link when it's ready.

**Project name**
```
Daylight
```

**Elevator pitch** (148 characters; the limit is 200)
```
A Sunshine Act control in Jira: each doctor meal, fee and trip is checked against federal law, state law and your HCP policy before the money moves.
```

**Thumbnail:** upload **devpost-images/daylight/0-thumbnail.png**.

**About the project**
```
## Inspiration

Every US drug and device maker must report what it gives doctors and other clinicians to CMS each year under the Physician Payments Sunshine Act. Getting it wrong can cost over a million dollars a year in civil penalties, and reported payments are published, so a dinner or fee can show up next to the doctor's name. On top of that, states add their own rules: Vermont bans meals, Minnesota caps gifts at $50 a year, New Jersey caps the value of a meal and a prescriber's yearly speaking and consulting pay, Massachusetts wants a presentation with every meal.

The field teams who plan these events are not lawyers, and the check usually happens after the money is spent, when the report is being built. A wrong dinner cannot be taken back. We wanted the check to happen when the request is raised, where the work is already planned: in Jira.

## What it does

- **Reads the request as people write it.** "Speaker dinner, $1,080 for 9 people, honorarium $1,400 for 4 hours, flight $460" becomes payment lines with the right CMS nature of payment, form of payment, hours and attendees. A pasted or attached sign-in sheet becomes the attendee list.
- **Checks the clinician.** It looks up each NPI in the NPPES registry: name, credential, specialty, license and practice states, and whether the person is a covered recipient (physicians, NPs, PAs and other covered practitioners yes; RNs and pharmacists no).
- **Splits shared meals the CMS way.** The cost is divided by everyone who ate, and only covered recipients get a reportable share (42 CFR 403.904(g)(1)).
- **Applies federal reporting rules.** Program-year thresholds ($13.82 per item and $138.13 a year for 2026), the aggregate rule that makes earlier small payments reportable once the year's total passes the threshold, and exclusions such as patient education items and indirect payments.
- **Applies state laws.** Vermont, Minnesota, Massachusetts and New Jersey rules, plus Connecticut, Nevada and California code requirements, each finding with its citation. Lines in one request add up, so three items that each look fine can still break a cap together.
- **Applies your own policy from Confluence.** Fair-market-value rate card by specialty tier, meal limits by setting, alcohol and entertainment rules, annual caps, required documents and the product list. Compliance edits the page; nobody edits code.
- **Gives a verdict and a reason.** Blocked, Needs compliance review or Clear to proceed, posted as a comment with a per-person table and a citation for every finding.
- **Enforces it.** A Jira workflow validator refuses to move a Blocked request to Done, and holds a request that needs review until compliance adds the label `compliance-approved`. The label counts only if someone other than the requester added it (and a member of the Compliance approver groups, if set), and the approval is void if the amounts, payment lines, people or date change afterwards. The validator fails closed: if Daylight cannot check, the move is refused.
- **Keeps the year's ledger.** Sunshine Desk shows clinicians near the threshold, state exposure and an **Open Payments prep** file in the CMS General Payments column layout. Address and ZIP come from the registry record, and product and NDC from the policy's product list, where that data exists; lines that name no product are flagged to fill in before submitting.
- **Rovo agent and MCP server.** The Daylight agent answers what-if questions ("what becomes reportable if I add a $40 lunch?") and checks requests from chat. The same tools are an MCP server, so a compliance analyst can ask from Claude or any MCP client.

## How we built it

- **Forge, all modules on one core.** A Rovo agent with six actions, a Forge MCP server with five tools, a Jira issue panel, a project page, a trigger on work item created and updated (Autopilot) and a workflow validator. They all call the same rules engine, so chat, panel, comment and validator never disagree.
- **Deterministic rules, not a model, decide the verdict.** A compliance decision has to come out the same every time and point to its source, so the verdict comes from code with citations. Rovo does what it is good at: understanding the question and explaining the result.
- **Hosting and data:** a Forge app hosted on Atlassian with one declared external call, to the public NPPES NPI registry (egress declared in the manifest). The policy page comes through the Confluence API and the yearly ledger lives in Forge storage. No other data leaves Atlassian.
- **Tested** with 37 automated tests, including probes written by an independent reviewer to break the rules engine.

## Challenges we ran into

- The CFR is precise and easy to get wrong. We checked every citation against the published text of 42 CFR 403.904 on govinfo.gov and state sources, and fixed several of our own early mistakes.
- Free text is messy: "$60 a head" at a "speaker program dinner" is a meal, not a speaker fee; "no alcohol" is not alcohol. Each of these became a test.

## Accomplishments that we're proud of

A field rep writes one sentence, and seconds later knows that the New Jersey doctor's share is over the state's dinner value, that this lunch tips a Minnesota nurse practitioner past $50 for the year, and which earlier coffees are now reportable to CMS. And Jira will not let the request through until it is fixed.

## What we learned

Compliance teams don't want an AI that guesses. They want a control that is right, explains itself and cites the rule, with the policy kept where they already write it.

## What's next for Daylight

More states as their rules change, the device and medical supply side (AdvaMed), research payments and the CMS submission file itself, and a mode for medical affairs teams that run grants.
```

**Built with**
```
forge, rovo, rovo-mcp, jira, confluence, javascript, react, ui-kit, nppes-api
```

**Image gallery:** upload the five pictures in **devpost-images/daylight/** (1 to 5).

**Video demo link:** paste the Daylight YouTube link from Step 2.

**Additional info**

Category / track:
```
Apps for Specialized Industries
```
Bonus prizes:
```
Best Agents - Rovo/Assignable agents; Best app with Atlassian MCP
```
Installation link: from the developer console, Daylight > Distribution, once it's saved.

Testing instructions:
```
1. Install with the link on **Jira** and on **Confluence** for the same site. Rovo chat needs a site with Rovo; everything else works without it.
2. Create a Jira business project (any key). As a project admin open **Sunshine Desk** in the project sidebar, go to the **Setup** tab and press **Set up the demo**. One press writes the sample "HCP Interactions and Transfers of Value Policy" (rate card, meal limits, product list) to a new "Daylight HCP Compliance" Confluence space, loads this year's earlier small payments into the ledger, turns Autopilot on, and raises and checks all five demo requests. All clinicians in the demo are fictional; their NPIs only resolve inside Daylight's demo registry.
3. Open **Regional neurology speaker dinner, New York**. Daylight's comment splits the $1,080 dinner across nine people and gives a verdict per person: the New Jersey doctor is over the state's $40 dinner value, the Minnesota nurse practitioner goes past the $50 yearly gift cap, the RN and the pharmacist are not covered recipients.
4. Turn on the approval gate, as the Setup tab's **Turn on the approval gate** section explains: in the project's workflow, add the rule **Daylight verdict allows booking** to the transition into Done (Project settings > Workflows > Done > Add rule > Validate details). Try to move the speaker dinner to **Done**: Jira refuses and says why. Then open **Consulting: Dr. Daniel Okafor**: it needs compliance review, so it moves only after the label `compliance-approved` is added by someone other than the person who raised it (and by a member of the Compliance approver groups, if you set them on the Setup tab). The demo requests are raised by the Daylight app where Jira allows it, so you can approve them yourself; if the Setup message says Jira raised them as you, a second user must add the label. Change the fee after approval and the approval no longer counts.
5. Raise your own request, for example: `Lunch and learn for Dr. Samuel Whitfield (NPI 1900000054) on [a date] at the clinic in Austin, TX. Lunch $180 for 6 attendees.` Daylight comments within seconds of the request being raised. The **Sunshine check** panel (Apps button on any work item) has a button that fills in this example for you.
6. In Rovo chat pick **Daylight** and ask: "If I add a $40 lunch for Jordan Ellis in Minnesota, what becomes reportable?"
7. In Confluence open the policy page, change a meal limit and publish. After about two minutes, reopen the **Sunshine check** panel on a request: the verdict follows the new limit.
8. On **Sunshine Desk** open the **Open Payments prep** tab for the year's CMS General Payments file.
```
How does your project meet the main technology requirement?
```
Daylight is a Forge app hosted on Atlassian that integrates with Jira, Confluence and Rovo. It makes one declared external call, to the public NPPES NPI registry (egress declared in the manifest). It adds a Rovo agent with six Forge actions, a rovo:mcp server with five tools, a UI Kit Jira issue panel, a Sunshine Desk project page, an Autopilot trigger on work item created and updated, and a Jira workflow validator that refuses a blocked or unapproved request at Done. It reads the company's HCP policy from Confluence through the REST API and keeps the year's payment ledger in Forge storage.
```

---

## Step 5. Submit (yours, for each project)

1. On the last screen, check the summary.
2. Tick the box agreeing to the rules and terms.
3. Tap **Submit**.

You can still edit a submitted project until the deadline, so it's fine to submit LedgerLens now and fix wording later.

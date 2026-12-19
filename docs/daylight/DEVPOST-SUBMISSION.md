# Devpost submission text: Daylight

The canonical paste text is Step 4 of DEVPOST-PASTE-GUIDE.md; this file matches it. Fill the [brackets] at the end.

**Project name:** Daylight

**Elevator pitch (148 characters):** A Sunshine Act control in Jira: each doctor meal, fee and trip is checked against federal law, state law and your HCP policy before the money moves.

**Category:** Apps for Specialized Industries

**Bonus prizes to enter:** Best Agents - Rovo/Assignable agents; Best app with Atlassian MCP

**Installation link:** [from the Forge developer console > Daylight > Distribution]

**Demo video:** [YouTube link, public, under 5 minutes]

**Code:** private repository, shared with judges on request

---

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

## Built with

forge, rovo, rovo-mcp, jira, confluence, javascript, react, ui-kit, nppes-api

---

## Testing instructions

1. Install with the link on **Jira** and on **Confluence** for the same site. Rovo chat needs a site with Rovo; everything else works without it.
2. Create a Jira business project (any key). As a project admin open **Sunshine Desk** in the project sidebar, go to the **Setup** tab and press **Set up the demo**. One press writes the sample "HCP Interactions and Transfers of Value Policy" (rate card, meal limits, product list) to a new "Daylight HCP Compliance" Confluence space, loads this year's earlier small payments into the ledger, turns Autopilot on, and raises and checks all five demo requests. All clinicians in the demo are fictional; their NPIs only resolve inside Daylight's demo registry.
3. Open **Regional neurology speaker dinner, New York**. Daylight's comment splits the $1,080 dinner across nine people and gives a verdict per person: the New Jersey doctor is over the state's $40 dinner value, the Minnesota nurse practitioner goes past the $50 yearly gift cap, the RN and the pharmacist are not covered recipients.
4. Turn on the approval gate, as the Setup tab's **Turn on the approval gate** section explains: in the project's workflow, add the rule **Daylight verdict allows booking** to the transition into Done (Project settings > Workflows > Done > Add rule > Validate details). Try to move the speaker dinner to **Done**: Jira refuses and says why. Then open **Consulting: Dr. Daniel Okafor**: it needs compliance review, so it moves only after the label `compliance-approved` is added by someone other than the person who raised it (and by a member of the Compliance approver groups, if you set them on the Setup tab). The demo requests are raised by the Daylight app where Jira allows it, so you can approve them yourself; if the Setup message says Jira raised them as you, a second user must add the label. Change the fee after approval and the approval no longer counts.
5. Raise your own request, for example: `Lunch and learn for Dr. Samuel Whitfield (NPI 1900000054) on [a date] at the clinic in Austin, TX. Lunch $180 for 6 attendees.` Daylight comments within seconds of the request being raised. The **Sunshine check** panel (Apps button on any work item) has a button that fills in this example for you.
6. In Rovo chat pick **Daylight** and ask: "If I add a $40 lunch for Jordan Ellis in Minnesota, what becomes reportable?"
7. In Confluence open the policy page, change a meal limit and publish. After about two minutes, reopen the **Sunshine check** panel on a request: the verdict follows the new limit.
8. On **Sunshine Desk** open the **Open Payments prep** tab for the year's CMS General Payments file.

## "How does your project meet the main technology requirement?"

Daylight is a Forge app hosted on Atlassian that integrates with Jira, Confluence and Rovo. It makes one declared external call, to the public NPPES NPI registry (egress declared in the manifest). It adds a Rovo agent with six Forge actions, a rovo:mcp server with five tools, a UI Kit Jira issue panel, a Sunshine Desk project page, an Autopilot trigger on work item created and updated, and a Jira workflow validator that refuses a blocked or unapproved request at Done. It reads the company's HCP policy from Confluence through the REST API and keeps the year's payment ledger in Forge storage.

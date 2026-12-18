# LedgerLens demo video script (about 4 minutes, limit 5:00)

The story in one line: **finance changes the policy in Confluence, and Jira catches up on its own.** Every scene shows the real site.

Record at 1080p, browser zoomed to 110%, bookmarks and other tabs hidden. Cut the waiting out in editing.

## Before recording

1. Start from a clean project: on GitHub, run the **Fresh demo test** workflow with `recreate` ticked (project `SPEND`). It deletes and recreates the Spend Requests project. Then open **Spend Control** in its sidebar and press **Set up the demo**. Wait until it says the requests are reviewed (about a minute).
2. On Spend Control > **Approvers**, check that each role shows you, and save.
3. In Confluence, open **Approval Matrix**. The Training row's Maximum must read **USD 2,000**. If an earlier take changed it, set it back, then redo step 1 so the project starts clean.
4. Have this request ready to paste:
   - Summary: `Webcam and headset`
   - Description:
     ```
     Category: Hardware
     Amount: $340
     Vendor: Dell
     Purpose: webcam and headset for customer calls
     Date: 2026-12-10
     ```
   - Any small PDF named `dell-receipt-3.pdf`.

---

## 1. The problem (0:00 to 0:20)

**Screen:** the Confluence Approval Matrix page, then the Jira board.

**Say:** "Finance writes the spend policy here, in Confluence. Requests get approved over here, in Jira. Nothing connects the two, so approvers check limits from memory, and when finance changes a limit, nobody goes back through the queue. LedgerLens connects them."

## 2. A request that looks fine (0:20 to 1:05)

**Screen:** Create, paste the request, attach the PDF, press Create. Cut to the issue once the LedgerLens comment is there. Show the comment, the two linked issues, the label and the assignee.

**Say:** "A $340 webcam. The line-manager limit for hardware is $500, so anyone would approve it. But LedgerLens Autopilot reviewed it the moment it was raised. It's the same person's third Dell order this month: a $420 monitor, a $380 dock and now this. Together that's over the limit, so the IT Director has to approve. It linked the other two requests, labelled it, assigned it to the IT Director, and every finding links to the policy clause it comes from. Nobody clicked anything."

## 3. Every finding has a source (1:05 to 1:30)

**Screen:** the LedgerLens panel on the issue: the approval path and a quoted clause. Click one citation so the Confluence page opens at that section.

**Say:** "The panel shows the same check, with the approval path and the exact paragraph behind each finding. One click opens the policy at that section, so an approver can check the reasoning instead of trusting it."

## 4. Finance changes the policy (1:30 to 2:30), the main scene

**Screen:** open the "AWS re:Invent ticket" request first: **Outside policy**, $2,899 over the $2,000 Training maximum. Then Confluence, Approval Matrix: change Training Maximum to **USD 3,000** and publish. Cut to the re:Invent request: the new LedgerLens comment, "Approval Matrix (version 2) was edited… Outside policy → Needs senior approval", and the label change.

**Say:** "This $2,899 conference ticket is held, because Training is capped at $2,000. Now finance raises the cap to $3,000 in Confluence. That's all they do. LedgerLens notices the policy changed, checks every open request again against the new version, and comments only where a verdict changed. The ticket is no longer outside policy. It now goes to the Department Head."

## 5. It notices when the policy contradicts itself (2:30 to 3:05)

**Screen:** Spend Control. The purple banner ("Approval Matrix (version 2) was edited… 1 verdict changed: $2,899 no longer outside policy") and the yellow one ("Your policy pages disagree on 1 limit"). Click the link to the prose page section.

**Say:** "Spend Control shows what the edit changed. And it caught something finance missed: the written policy still says training is covered up to $2,000 a year, while the matrix now says $3,000. LedgerLens applies the stricter figure, holds every request that falls between the two as Needs confirmation, and asks finance to make the pages agree."

## 6. Spend Control (3:05 to 3:35)

**Screen:** the four tiles, the two charts, the "Needs a person" table. Then the Audit trail tab and the Approvers tab, briefly.

**Say:** "For the finance lead: money held before payment, split purchases caught, the time from request to verdict, and one list of what still needs a person, worst first. The audit trail shows each review with the policy version it was checked against, and each approver role in the policy maps to a real person."

## 7. Ask Rovo (3:35 to 4:05)

**Screen:** Rovo chat, LedgerLens Finance Reviewer. Ask "Which requests in SPEND need attention?", then "What did the last policy change affect?" Then "Can I expense a hotel in London?" and show the cited answer.

**Say:** "The same checks are a Rovo agent with six actions, and an MCP server, so approvers can ask in plain English and other agents can use the checks as tools. Every answer cites the policy."

## 8. Close (4:05 to 4:20)

**Screen:** the re:Invent request with its two LedgerLens comments.

**Say:** "LedgerLens runs entirely on Atlassian. It never approves anything. It keeps the decisions in Jira in step with the policy in Confluence, so the person who approves has the right clause, the right numbers and the right approver in front of them."

---

## Before uploading

- Under 5 minutes, **Public** on YouTube, no copyrighted music.
- For another take, set the Training maximum back to USD 2,000 and redo step 1.

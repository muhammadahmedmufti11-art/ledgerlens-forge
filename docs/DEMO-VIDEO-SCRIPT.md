# LedgerLens demo video script (about 4 minutes, limit 5:00)

Record at 1080p with the browser zoomed to 110%. Hide bookmarks and other tabs. Speak slowly; judges usually watch the video first.
Before recording: seed the FIN project (deploy job with "seed" ticked) and wait a few minutes so Autopilot has reviewed FIN-1 to FIN-9. On Spend Control > Approvers, pick yourself as IT Director and Finance controller and save. Have the request below ready to paste.

Live request (raise it in scene 1):
- Summary: `Webcam and headset`
- Description:
  ```
  Category: Hardware
  Amount: $340
  Vendor: Dell
  Purpose: webcam and headset for customer calls
  Date: 2026-12-10
  ```
- Attach any small PDF named `dell-receipt-3.pdf`.

---

## 1. The hook (0:00 to 0:25)

**Screen:** Jira, FIN project, Create dialog. Paste the request, attach the file, press Create.

**Say:** "This is a $340 webcam and headset. Our hardware limit for a line manager is $500, so any manager would approve this in a second. Watch what happens when it's raised."

## 2. The wow moment (0:25 to 0:55)

**Screen:** wait until the LedgerLens comment appears (Autopilot events usually arrive within a minute; cut the wait out in editing). Open FIN-10 and scroll to the comment, the linked issues, the label and the assignee.

**Say:** "Before anyone opened it, LedgerLens Autopilot had already reviewed it. It's the same requester's third Dell order in ten days: a $420 monitor, a $380 dock, and now this. Together that's $1,140, so policy says the IT Director must approve, not a line manager. It cited the clause, linked the other two requests, labelled it, and assigned it to the IT Director. Nobody clicked anything."

## 3. Why this matters (0:55 to 1:15)

**Screen:** the LedgerLens panel on FIN-10: the amount, the approval path (Raised, Policy check, IT Director, Finance pays), and the quoted clause.

**Say:** "A 2015 GBTA survey put a manual expense-report check at about 20 minutes and $58, with about one in five reports sent back for fixes. Split purchases like this one are exactly what a busy approver misses. LedgerLens checks every request in seconds against the company's own Confluence policy, so finance only has to decide."

## 4. A duplicate, caught (1:15 to 1:45)

**Screen:** open FIN-8 "Monitor (resubmitted)". Show "Outside policy", the duplicate finding, the Duplicate link to FIN-6, and the quoted clause.

**Say:** "Here someone resubmitted the same $420 monitor as Dell Inc. instead of Dell. LedgerLens matched it to the original, linked it as a duplicate, and routed it to the finance controller. Every finding links to the paragraph of policy it rests on, so an approver can check it in one click."

## 5. It reads your real policy, live (1:45 to 2:25)

**Screen:** Confluence, "Approval matrix" page. Edit the Software line-manager limit from USD 1,000 to USD 5,000 and publish. Back in Jira, open FIN-2 "Renew Figma organization plan" ($4,200), which shows Needs senior approval. Press "Check again". It flips to Ready for approval.

**Say:** "LedgerLens doesn't keep its own copy of the rules. It reads the policy pages your finance team already writes. When finance raises the software limit to $5,000, the $4,200 Figma renewal no longer needs the IT Director. Change the page, and the next check follows it."

(Change the limit back to USD 1,000 after recording.)

## 6. Spend Control (2:25 to 3:05)

**Screen:** FIN project sidebar, Spend Control. Pause on the four tiles, then the two charts, then the "Needs a person" table. Point at the Autopilot switch. Then open the Audit trail tab, and briefly the Approvers tab.

**Say:** "Spend Control is the finance lead's view of the whole project. $3,319 held before payment: a duplicate and a conference ticket over its cap. $1,140 in split purchases routed to a senior approver. The time from request to verdict. And one list of what still needs a person, worst first. The audit trail records every review with the exact version of the policy page it was checked against, which is the evidence an auditor asks for. And an admin maps each approver role in the policy to a person, so Autopilot can route requests."

## 7. Ask Rovo (3:05 to 3:45)

**Screen:** Rovo chat with the LedgerLens Finance Reviewer agent.
1. Type "Which requests in FIN need attention?" Show the grouped answer.
2. Type "Can I expense a hotel in London?" Show the cited answer with the page and section.
3. Optional, 5 seconds: Rovo Studio, a new agent with the LedgerLens MCP tools added.

**Say:** "The same checks are a Rovo agent with five actions, so an approver can ask in plain English, and every answer cites the policy. The read-only checks are also an MCP server, so other Rovo agents can use them."

## 8. Close (3:45 to 4:05)

**Screen:** back to FIN-10 with the Autopilot comment.

**Say:** "LedgerLens runs entirely on Atlassian, with no outside servers. It never approves or rejects anything. It makes sure the person who does has the right clause, the right numbers and the right approver in front of them, before they even open the request."

---

Before uploading:
- Under 5 minutes, public or unlisted on YouTube.
- Every scene shows the real site, not slides.
- The Confluence limit is back to USD 1,000.

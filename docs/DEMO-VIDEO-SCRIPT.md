# LedgerLens demo video script (target 4:20, limit 5:00)

Record at 1080p with the screen zoomed to 125% so text is readable. Use the seeded FIN project (9 requests) and the two seeded Confluence pages. You can record the voice-over separately and lay it over the screen recording.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00 to 0:20 | Confluence page "Expense and Spend Policy" scrolling, then the Jira FIN queue | "Every company has a spend policy in Confluence, and approves spend in Jira. The two never meet. Approvers check limits from memory, receipts go missing, and duplicate claims slip through. LedgerLens fixes that." |
| 0:20 to 0:45 | Confluence: show the `finance-policy` label and the Approval Matrix table | "LedgerLens reads your own policy. Label the pages finance-policy. Headings become citable clauses, and the approval matrix becomes limits, approvers and receipt rules. There's no new format to learn." |
| 0:45 to 1:25 | Open FIN-2 "Renew Figma organization plan", then Apps > LedgerLens policy check | "Here's a request to renew Figma for 4,200 dollars. LedgerLens says it needs senior approval: it's above the 1,000 dollar line-manager limit for software, so the IT Director must approve. Every finding links to the clause it comes from." Click a citation link to show the Confluence section. |
| 1:25 to 1:55 | FIN-8 "Monitor (resubmitted)" panel | "This one is outside policy. It's the same 420 dollar Dell monitor claimed the day before, and together with the dock request it's a split purchase over the 500 dollar limit. No one has to cross-check the queue by hand." |
| 1:55 to 2:15 | FIN-3 "Uber rides" panel | "Here, information is missing: no business purpose, and a reimbursement over 25 dollars needs a receipt." |
| 2:15 to 2:50 | Rovo chat with LedgerLens Finance Reviewer: "Which requests in FIN need attention?" | "In Rovo, the finance lead asks what needs attention. LedgerLens checks the whole queue and puts outside-policy requests first." |
| 2:50 to 3:10 | Rovo: "What's the hotel limit in London?" | "Requesters can ask policy questions too. The answer comes only from the policy, with sources: 350 dollars a night in high-cost cities." |
| 3:10 to 3:30 | FIN-9 "Team dinner" panel showing "Read with Forge LLM" and the currency line | "When a request is written loosely, 'about eleven hundred pounds', Forge LLM reads the amount, and LedgerLens converts it at the policy's own exchange rate before checking limits. It marks the amount as read by AI so the approver confirms it. The AI never fills in a business purpose: if that's missing, the requester has to give it." |
| 3:30 to 3:55 | Split screen: Confluence Approval Matrix, edit the Software line-manager limit from USD 1,000 to USD 5,000 and publish; then FIN-2 panel, click "Check again" | "This is the live policy, not a copy. Finance raises the software limit in Confluence, and the same Figma renewal is now ready for the line manager. Change the policy, and every check follows it." Change the limit back to 1,000 afterwards. |
| 3:55 to 4:10 | Rovo Studio: a custom agent with the "LedgerLens Finance Policy" MCP tools turned on, asked "Check FIN-4" | "The same checks are exposed as MCP tools, so any Rovo agent or MCP client your admin allows can use them." |
| 4:10 to 4:25 | FIN-2: click "Post review to issue", show the comment and the lens-escalate label | "One click posts the review as a comment and adds a label that queues and Automation can use. It all runs on Atlassian, with nothing leaving your cloud. LedgerLens doesn't approve spend. It makes sure the person who does has the right clause, the right numbers and the right approver." |

Checklist before recording:
- Seed the data in order (Confluence first, then Jira) so the duplicate check sees the right creation order.
- Open the issue panel once on any issue to grant access before the Rovo part.
- If Forge LLM isn't enabled on the site, skip the 3:10 segment. The video still fits.
- For the 3:30 segment, have both tabs open before you start. "Check again" re-reads the policy, so the new limit shows straight away.
- If the MCP tools don't show in Rovo Studio (the module is in preview), skip the 3:55 segment.

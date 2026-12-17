# What's left before the Codegeist deadline

The entry closes **Tuesday, December 22, 2026 at 12:00 PM Pacific, which is Wednesday, December 23 at 1:00 AM Pakistan time.** Aim to submit by Monday, December 21.

Everything is built, deployed and tested on the demo site `one-atlas-ioyb.atlassian.net`. The demo uses the Jira project **SPEND** and the Confluence space **LLFIN**. Nothing needs a terminal: deploys run from GitHub Actions in `ledgerlens-forge`.

## 1. Before you record (5 minutes)
1. In GitHub, open **Actions > Fresh demo test > Run workflow**, tick **recreate**, and run it. It rebuilds the SPEND project with no old comments.
2. On the demo site, open the SPEND project, then **Spend Control** in the sidebar, and press **Set up the demo**. Wait until it shows nine checked requests.
3. If you change the Approval Matrix while practising, set Training back to USD 2,000 and repeat steps 1 and 2 before the real take.

## 2. Record the video (about 4.5 minutes)
Follow `docs/DEMO-VIDEO-SCRIPT.md` scene by scene. Upload it to YouTube as **Public** (or Unlisted if Devpost accepts it) and keep it under 5 minutes.

## 3. MCP scene (optional, 2 minutes)
In Claude.ai, add a custom connector for Atlassian's Remote MCP server and sign in to the demo site. The consent screen that asks you to **Accept** is yours to press. Then ask it: "Use LedgerLens to check SPEND-4 against the finance policy." If you skip this, the Rovo Studio scene in the script still shows the MCP tools.

## 4. Judges' install link
The production build is already deployed. In developer.atlassian.com > Console > LedgerLens > **Distribution**, press **Edit** and choose **Sharing with anyone** (not "Sharing within organization"). The form then needs:
- **Company/Department:** your name, or "Independent developer".
- **Customer support contact:** an email or web address where judges can reach you.
- **Privacy policy** (required) and **Terms of service** (optional): the Claude Doc "LedgerLens privacy policy, terms and support" holds all three. Open it, press **Share**, turn on the link that anyone can open, and paste that link into both boxes. The same text is in `docs/legal/` if you'd rather host it elsewhere.
- **Does your app store personal data?** Yes. It keeps Atlassian account IDs (who reviewed a request, mapped approvers) in Forge storage for longer than 24 hours.

Saving that form is a declaration to Atlassian, so it's yours to press. Then tick **Jira** and **Confluence** if asked, and copy the installation link.

## 5. Submit on Devpost
1. Open https://codegeist2026.devpost.com/ and start a submission.
2. Paste the text from `docs/DEVPOST-SUBMISSION.md`. Category: **Apps for Business Teams**. Tick the **Best Agents** and **Best app with Atlassian MCP** bonus prizes.
3. Add the install link, the YouTube link and the repo link (make the repo public or add the judges, as the rules ask).
4. Submit before Dec 23, 1:00 AM Pakistan time. You can edit until the deadline.

## Good to know
- Don't redeploy after January 5, 2027: from then on, apps with an MCP module need extra manifest metadata.
- If a deploy fails with "Agent not allowed", run it again. It is a passing Atlassian error.
- The Rovo chat needs a site with Rovo. The demo site has it; a free developer site doesn't, but the issue panel and Spend Control still work there.

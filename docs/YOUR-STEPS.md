# Steps only you can do (about 1 to 2 hours, then record the video)

The Codegeist deadline is **Tuesday, December 22, 2026 at 12:00 PM Pacific, which is Wednesday, December 23 at 1:00 AM Pakistan time.**

## Day-by-day plan (Pakistan time)
- **Wed Dec 16 (about an hour):** parts 1 to 3 below. Register on Devpost, get the API token, deploy to the demo site and load the demo data. If a command fails, send me its exact output.
- **Thu Dec 17:** open the FIN issues and the Rovo chat once and check each demo scene works. Tell me anything that looks wrong, and I'll fix the code that day.
- **Fri Dec 18:** part 4: production deploy, install link, and a test install on a second site.
- **Sat Dec 19 and Sun Dec 20:** record the video and upload it to YouTube as Public.
- **Mon Dec 21:** fill in the Devpost form and submit. You can still edit it until the deadline.
- **Tue Dec 22:** spare day in case something slips. The entry closes at 1:00 AM on Wed Dec 23.

## 1. Sign up (10 minutes)
1. Register for Codegeist 2026 on Devpost: https://codegeist2026.devpost.com/ . This accepts the hackathon's rules, so it's your step.
2. Sign in to an Atlassian account at https://developer.atlassian.com/ . Your mail shows you signed in to Atlassian with Google on Nov 2 (for Loom), so try "Continue with Google" with that same Google account first. Only create a new account if that doesn't work.
3. Create a classic API token (not a scoped one) at https://id.atlassian.com/manage-profile/security/api-tokens . Keep it to yourself and never paste it into a chat. The Forge CLI asks for it once.

## 2. Deploy from your computer (30 minutes)
You need Node.js 22 or newer. Unzip `ledger-lens.zip`, open a terminal in that folder, and run:

```bash
npm install -g @forge/cli@latest   # needs 13.3.0 or newer for the MCP module; check with forge --version
forge login                      # your Atlassian email + the API token from step 1.3
npm install
forge register                   # creates your app id; accept Forge's terms when asked
forge site provision             # free 90-day demo site that includes Rovo (the free dev site has no Rovo chat)
forge deploy
forge install --demo-site --product jira
forge install --demo-site --product confluence
```

If you change `manifest.yml` later, run `forge deploy` and then `forge install --upgrade --demo-site --product jira` so the site picks up new permissions.

If `forge site provision` prints FAILED, run it again: other developers report that the site was created anyway and the rerun shows its address. If `--demo-site` isn't accepted, use `forge install --site <the demo site address> --product jira`, and the same for confluence.

## 3. Load the demo data (10 minutes)
On the demo site, create a Confluence space with key `FIN` and a Jira project with key `FIN`. Then, in the same terminal:

```bash
export ATLASSIAN_SITE=<demo-site>.atlassian.net
export ATLASSIAN_EMAIL=<your email>
export ATLASSIAN_API_TOKEN=<your token>   # use a classic API token, not a scoped one
SPACE_KEY=FIN npm run seed:confluence
PROJECT_KEY=FIN ISSUE_TYPE=Task npm run seed:jira
```

Open any FIN issue, then Apps > LedgerLens policy check, to allow the app once.

For the MCP part of the video: in Rovo, open Studio, create an agent, and turn on the "LedgerLens Finance Policy" tools. External MCP clients stay off unless a site admin turns them on in Atlassian Administration > Apps > Sites > your site > Connected apps; the video doesn't need that.

## 4. Make the judges' install link (10 minutes)
```bash
forge deploy -e production
```
Then go to developer.atlassian.com > Console > LedgerLens > Distribution. Choose **Sharing** (not "Sharing within organization"), tick both **Jira** and **Confluence** as products, save, and copy the installation link.

Test the link once on a second site that isn't your demo site, such as your free developer site, so you know a judge can install it. Rovo chat won't show there (free sites have no Rovo), but the issue panel should work. Say in the Devpost text that the Rovo part needs a site with Rovo.

## 5. Record and submit
1. Record the demo with `docs/DEMO-VIDEO-SCRIPT.md` (about 4.5 minutes) and upload it to YouTube as **Public**.
2. On Devpost, paste the text from `docs/DEVPOST-SUBMISSION.md`. Add the install link, the video link and the category (Apps for Specialized Industries), and tick the Best Agents and Best app with Atlassian MCP bonuses.
3. Submit before Dec 23, 1:00 AM Pakistan time. Aim to finish a day early.
4. Don't redeploy after January 5, 2027 without telling me: from then on, apps with an MCP module need extra metadata in the manifest.

If any command errors, send me the exact output and I'll fix the code.

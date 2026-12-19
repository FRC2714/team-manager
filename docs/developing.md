# Developing the Team Manager

For a new developer joining the project: what access you need, how to set up your computer, and how a change gets from your editor to app.team2714.com. Read `CLAUDE.md` (the spec and every decision) and the README first.

More than one person works on this app, so the rules in "Working with others" below are not optional. They are also in `CLAUDE.md`, so Claude Code follows them too.

## 1. Logins and access

Ask a manager for these. **Never share an account or a password**, manager@ included: each person uses their own login.

| What | Why | Who grants it | Needed for |
| --- | --- | --- | --- |
| A team2714.com Google account with 2-Step Verification on | Your identity for everything below | A Workspace super admin | Everything |
| GitHub account, write access to `FRC2714/team-manager` | Branches, pull requests, issues | An owner of the FRC2714 GitHub org | Everything |
| Your team2714.com email on the **Team access** page as `mentor`, with your name so you are added to People (add `manager` or `admin` only if you need to test those pages live). A manager then records your Youth Protection screening on Records, Adults; until then mentor tools are view-only | Sign in to app.team2714.com and test your changes | A manager or admin (admin role only from an admin) | Testing live |
| **Editor** on the Apps Script project "2714 Team Manager" (Share button in the Apps Script editor), given to your own team2714.com account | `clasp push` and `clasp update-deployment` | manager@ | Deploying only |
| Apps Script API turned on for your account at https://script.google.com/home/usersettings | clasp needs it | You | Deploying only |

**Deploy access is powerful.** The web app and every job run as manager@, which is a Workspace super admin. Anyone who can edit the script can make it do anything manager@ can, including reading the Restricted Sheet and changing user accounts. Give Editor only to people the managers trust at that level. Remove it when they stop working on the app. A developer without Editor can do everything else here and hand their merged pull request to someone who can deploy.

**Not needed for normal work:**
- The Master Sheet and the Restricted Sheet. The local preview uses made-up data. Restricted data stays with managers.
- Script Properties (secrets). They are pasted by a manager and never leave Apps Script. You never see or handle the Discord token, GitHub token or any other secret.
- Cloudflare. app.team2714.com rebuilds itself from `main` on every push (`docs/web-domain.md`). Only a change to the Discord relay (`relay/`, `docs/discord-relay.md`) needs Cloudflare access, through manager@'s account with a manager.
- The Discord developer portal and Google Cloud console. Only needed for sign-in or bot changes; ask a manager first.

## 2. Set up your computer

Install:
- **Git**, and **Node.js 20 or later** (https://nodejs.org)
- **GitHub CLI**: https://cli.github.com, then `gh auth login`
- **clasp** (only if you will deploy): `npm install -g @google/clasp`
- **Claude Code** (optional; most of this app was built with it): https://claude.com/claude-code. It reads `CLAUDE.md` on its own.

Get the code and check it works:

```
git clone https://github.com/FRC2714/team-manager.git
cd team-manager
npm test
npm run preview
```

`npm test` should pass with no failures. `npm run preview` opens the app at http://localhost:2714 with made-up data. Add `?as=manager`, `mentor`, `student`, `parent`, `new`, `expired` or `out` to see it as that person. The preview builds the pages when it starts, so restart it after you change a file. It never touches the real sheets.

If you will deploy, sign clasp in with **your own** team2714.com account (it opens a browser):

```
clasp login
```

`.clasp.json` in the repo already points at the right script. If Google later says `invalid_rapt` or asks you to sign in again, run `clasp login` again.

## 3. Making a change

1. **Start from an issue.** Find or open a GitHub issue for the work (see "Working with others") and assign it to yourself.
2. **Branch from the latest main:** `git checkout main && git pull && git checkout -b short-name`.
3. **Change the code.** Rules with a branch go in `src/domain/` with tests in `test/`. Server glue goes in `src/server/`, pages in `src/client/`. Section 4 of `CLAUDE.md` has the conventions. The two that catch people:
   - Apps Script shares one global scope, so function names must be unique across files.
   - Sheets are read and written by header name, never by column number.
4. **Add sample data** to `scripts/preview-data.js` for any new server call a page makes.
5. **Check it:**
   - `npm test`
   - the preview as every role the change touches, plus a phone-width window
6. **Update the docs in the same pull request:**
   - the module's runbook in `docs/`
   - `CLAUDE.md`, when a table, column, setting or decision changes
7. **Open a pull request** with `gh pr create`. Say what changed and why, how you tested it, and `Closes #<issue>`. Another developer reviews it when the change is large or risky (money, accounts, permissions, restricted data). Small fixes can be merged by their author.
8. **Merge** with `gh pr merge --merge --delete-branch`.

## 4. Deploying (Editors only)

There is no test copy of the app: a deploy is live for the whole team at once. Deploy only from an up-to-date `main`, never from your branch:

```
git checkout main
git pull
npm test
clasp push -f
clasp update-deployment AKfycbxBZjCCT5_VzbywosSNUY7vXAwqPmQ4wORRWaGGrv1ur5ZGam4i5ralrn3RfdA4U2vn -d "what changed"
```

- `clasp push` uploads your whole working folder. Pushing from an old checkout or a branch silently removes everyone else's merged work from the live app. Always pull first.
- **Never** create a new deployment (`clasp create-deployment` or New deployment in the editor). Its URL is the Google sign-in address, so a new one breaks sign-in.
- If the change adds a tab, column or setting, a manager or admin opens **Settings > System check > Repair** in the app right after deploying. Until then the new columns don't exist and saves to them are dropped.
- The page itself (app.team2714.com) updates from `main` about a minute after the merge. The server part changes only when you deploy. Deploy soon after merging, so the page and the server don't disagree.
- After deploying, open app.team2714.com and try what you changed.
- Say in the issue or pull request that it is live, with the version number `update-deployment` printed (for example @41).

If a deploy breaks something, redeploy the previous version from the Apps Script editor (Deploy > Manage deployments > edit > Version), then fix forward. `docs/web-app-down.md` covers the rest.

## 5. Working with others

- **Every piece of work has a GitHub issue.** Bugs, requests from mentors or families, follow-ups and "we should" ideas all go into issues, not chat, Discord or someone's memory.
  - Label each one: `bug` or `enhancement`, a `phase N`, and `needs decision` when a manager has to choose.
  - Assign yourself before you start, so two people don't build the same thing.
- **Keep issues current:**
  - Comment when you learn something or get blocked.
  - Link the pull request.
  - Close the issue when the change is live, not just merged.
  - If you stop working on something, unassign yourself and say where you left it.
- **Small pull requests, merged often.** Long-lived branches collide. Pull `main` before you start each day.
- **One deploy at a time.** If someone else might be deploying, tell the other developers before you do (on Discord or in the issue).
- **Docs are part of the change.** A runbook that doesn't match the app is a bug.
- **The repo is public.** Never commit:
  - secrets
  - real names, emails or phone numbers of members or families
  - sheet, Drive or calendar IDs
  - screenshots of real data
  
  Sample data stays made up.
- **Secrets only in Script Properties**, pasted by a manager. Not in code, commits, issues, logs or chat.

## 6. Useful places

- `CLAUDE.md`: spec, data model (section 6), roles (section 7), config keys (section 12), jobs (section 13)
- `docs/`: one runbook per module; `docs/setup.md` has the one-time setup history
- App > Settings > System check: triggers, which secrets are set (names only), each job's last run
- Apps Script editor > Executions: server errors and logs

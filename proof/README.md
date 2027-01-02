# Proof of Amplify skill use

The competition requires proof that the Amplify skill from the AWS Agent Toolkit was installed and used to build this app.

| Folder | Contents |
|---|---|
| `01-toolkit/` | Skill install output and screenshots (`aws agent-toolkit add-skill --skill-name aws-amplify`) |
| `02-recorder/` | Recorder deployment output and the first 24 hours of heartbeat stats |
| `03-sessions/` | Exported agent sessions where the skill set up or changed the project |

## Log

Add one line each time the skill helps. Be honest about what the AI did.

| Date | What the skill did |
|---|---|
| 2026-12-30 | Installed with `aws agent-toolkit add-skill --skill-name aws-amplify` (output in `01-toolkit/add-skill.txt`, `list-installed-skills.txt`). |
| 2026-12-30 | Kiro read the skill before Amplify work. Followed its Critical Rule 1 (`aws amplifygen3 app list` to check credentials first; it reported none, so no cloud step ran). |
| 2026-12-30 | Backend design followed the skill's migration, grants and RLS references: tables in `public`, `enable row level security` and explicit grants in the same migration, read-only grants for `anon`, writes only as SigV4 `service_role` from server code, functions with `set search_path = ''` in a `private` schema. |
| 2027-01-02 | Installed on a second PC, same command. |
| 2027-01-02 | Followed its deploy rules: checked credentials first, deployed to `preview` only, set `VITE_DATA_URL` in both environments before the deploy that uses it, and took the site address from the command's output (`02-recorder/amplify-preview-2027-01-02.txt`). |
| 2027-01-02 | Its environment and log references showed how to turn off the version cookie and the sampled access logs, so the site sets no cookies and keeps no visitor logs. |
| 2027-01-02 | Waited for a person's yes before the first production deploy, as its rules say, then deployed twice: once to learn the address and once to use it (`02-recorder/amplify-production-2027-01-02.txt`). |
| 2027-01-02 | Not caught by the skill: the missing CORS header on cached files, and the comma that breaks a SigV4 signature. Both were found by testing the preview. |
| | |

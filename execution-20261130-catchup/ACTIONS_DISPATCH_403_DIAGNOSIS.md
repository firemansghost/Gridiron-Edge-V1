# workflow_dispatch 403 — Root Cause & Permanent Fix

**Date:** 2026-11-30 America/Chicago  
**Repo:** `firemansghost/Gridiron-Edge-V1`  
**Failing command:** `gh workflow run write-cfbd-schedules-2026-manual.yml …`

## 1) Which client fails?

| Client | Identity | Can dispatch? |
|---|---|---|
| **Cloud Agent `gh` CLI** (`/exec-daemon/gh` first on PATH) | GitHub App installation token (`ghs_…`), `gh auth` user **`cursor`** | **NO** — this is the failure |
| Env override `GH_TOKEN` / `GITHUB_TOKEN` | **UNSET** on this VM | N/A |
| `cursor-github` MCP | User OAuth as **`firemansghost`** | Read-only Actions tools; **no** `workflow_dispatch` tool |
| Plugin `Github` MCP | error / unavailable | N/A |
| Bobby laptop `gh auth login` | Local only | **Does not** update this Cloud Agent VM |

This Cloud Agent is **not** Bobby’s laptop. Browser/`gh auth login` on his machine does not change the installation token injected into `/home/ubuntu/.config/gh/hosts.yml` here.

## 2) Reproduction (no secrets)

```
HTTP 403 Forbidden
X-Accepted-Github-Permissions: actions=write
{"message":"Resource not accessible by integration",
 "documentation_url":"https://docs.github.com/rest/actions/workflows#create-a-workflow-dispatch-event",
 "status":"403"}
```

`gh workflow run …` → same message.  
GET workflow metadata / list runs → **200**. Artifact download → works.  
`gh api user` → 403 integration. Repo `permissions` all false on this token.

## 3) Root cause classification

**Restricted Cursor Cloud Agent GitHub App installation token lacks Actions write.**

- Token kind: `ghs_` (installation), not a user PAT
- Platform intentionally scopes Cloud Agent `gh`/`git` tokens narrower than the Cursor GitHub App’s Configure-page grants
- `workflow_dispatch` requires **Actions: write**; agent token effectively has **Actions: read**
- Confirmed as known Cursor limitation (docs + forum: App may show R/W Actions, but Cloud Agent runtime token still cannot `gh workflow run`)

**Not caused by:** wrong repo, disabled workflow, missing `workflow_dispatch` trigger, MCP token clears, or Bobby’s local auth state.

## 4) What permanently fixes Cloud Agents

### Recommended (Bobby-controlled, works today)

1. **Create a fine-grained GitHub PAT** (GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens):
   - Name: e.g. `cursor-cloud-gridiron-actions`
   - Resource owner: `firemansghost`
   - Repository access: **Only** `firemansghost/Gridiron-Edge-V1`
   - Permissions:
     - **Actions: Read and write** (required for `workflow_dispatch` + artifact/run read)
     - **Contents: Read** (usually needed for workflow file resolution)
     - **Metadata: Read** (default)
   - Do **not** paste the token into chat, Slack, PR, or commits

2. **Store it for Cloud Agents** (not MCP; do not Clear All MCP Tokens):
   - Open [Cursor Cloud Agents Secrets](https://cursor.com/dashboard/cloud-agents) → **Secrets**
   - Add secret with exact name **`GH_TOKEN`** (or `GITHUB_TOKEN`)
   - Value = the PAT (dashboard UI only)
   - Optional: scope to this personal environment  
     `https://cursor.com/dashboard/cloud-agents/environments/e/f526804c-ecc3-11f1-a83f-1254d1a6b4db`

3. **Start a new Cloud Agent run** (or ensure the secret is injected into this environment). `gh` picks up `GH_TOKEN` and stops using the restricted `ghs_` token for API/`workflow run`. Git push can continue via the built-in install token.

4. Preserve existing GitHub / Supabase / Vercel MCP connections. Do **not** rotate DB passwords or change production security settings for this fix.

### Not sufficient alone

- Elevating Cursor GitHub App install toggles — Cloud Agent runtime tokens stay narrowly scoped (known limitation; Cursor tracking broader Actions write on default tokens).
- Laptop `gh auth login`.
- Manual dispatch forever (workaround only).

## 5) After `GH_TOKEN` is live — catchup resume

Operator will immediately:

```bash
gh workflow run write-cfbd-schedules-2026-manual.yml -R firemansghost/Gridiron-Edge-V1 \
  -f season=2026 -f week=14 -f mode=PREVIEW -f confirmation=''
```

Then report run ID for **independent acceptance** before any COMMIT.  
No SQL production writes. Same gates as brief.

## 6) Status this turn

- Diagnosis complete; PREVIEW **still blocked** until `GH_TOKEN` secret exists on a Cloud Agent that can see it.
- Checklists ready: `PREVIEW_REVIEW_CHECKLISTS.md`

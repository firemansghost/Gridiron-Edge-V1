# MCP Connectivity Receipt — supabase-gridiron

**Date:** 2026-11-30 America/Chicago  
**Project file:** `.cursor/mcp.json` (project-scoped only; `~/.cursor/mcp.json` not modified)

## Diff summary

Created `.cursor/mcp.json` (new file; no prior project MCP entries to preserve):

```json
{
  "mcpServers": {
    "supabase-gridiron": {
      "url": "https://mcp.supabase.com/mcp?project_ref=tccqmxcaledmlkybjqef"
    }
  }
}
```

- Server name: `supabase-gridiron`
- Full capabilities (no `read_only=true`)
- Scoped to `project_ref=tccqmxcaledmlkybjqef`
- Vercel / other MCP tokens: not cleared; global MCP untouched

## Auth outcome

- Initial cloud plugin surface showed namespace `Supabase` (needsAuth). Prior `Unrecognized client_id` was from that broken OAuth attempt.
- Bobby completed **Connect / Authenticate** successfully (do not Clear All MCP Tokens).
- Namespace status after connect: **ready** (38 tools including `list_tables`, `execute_sql`, `get_project`).
- PAT fallback **not required** for this session. If OAuth regresses, use:
  1. Supabase dashboard → Access Tokens → create PAT named for MCP, scoped to `tccqmxcaledmlkybjqef`
  2. Store as Cursor secret / env `SUPABASE_ACCESS_TOKEN` (never paste into chat)
  3. Extend mcp.json with `"headers": { "Authorization": "Bearer ${env:SUPABASE_ACCESS_TOKEN}" }` (or Cursor-supported `${SUPABASE_ACCESS_TOKEN}` expansion)

## Verification (no secrets)

| Check | Result |
|---|---|
| `get_project` id/ref | `tccqmxcaledmlkybjqef` |
| Project name | firemansghost's Project |
| Status | `ACTIVE_HEALTHY` |
| Region | us-east-2 |
| `list_tables` public | Succeeded (42 tables listed) |
| SELECT inventory weeks 9–15 | Succeeded — see `CURRENT_STATE_AUDIT.md` |

## Operating rule for Nov 30 catchup

MCP has full tool capability for development/diagnostics. **Routine production data mutations for this catchup remain only via guarded GitHub workflows + independent acceptance.** Do not use `execute_sql` / migrations for catchup writes.

# Postmortem methodology follow-ups (plan-only — do not execute)

Recorded 2026-11-30 evening after Priority continue. **Do not** run the postmortem analysis/execution in this pass.

## Corrections / constraints to apply when postmortem executes

1. **W12 had an official card**  
   Inventory shows week 12 `official_flat_100` **113** bets (all graded after Nov 30 catchup). Do not claim W12 “no card.” Contrast with W11/W13 (`officialBets=0`) as absence-class gaps, not universal “missing cards after W10.”

2. **Full-game evaluation needs pre-kickoff predictions**  
   Any full-game CLV / closing comparison requires predictions captured **before kickoff** (Stage D / T−30 class). Post-hoc or missing pre-kickoff preds invalidate full-game legs.

3. **Freeze CI / bootstrap / seeds / clustering**  
   Before comparative postmortem runs: pin CI contract pins, bootstrap procedure, random seeds, and clustering configuration. Do not retune mid-analysis.

4. **CLV comparable only under matched conditions**  
   Closing-line value comparisons are only valid across legs with comparable market freshness, capture protocol, and availability status. Do not mix pending / missing / unavailable / held cohorts into one CLV pool without stratification.

## Non-goals for this note
- No postmortem job dispatch
- No Core math / official-card policy changes
- No float8 binary production merge (#295 remains draft)

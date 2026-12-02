# SPC-Star 1.4.8

Prepared December 2, 2026.

- Atomic configuration saves and reliable inspection-variable ordering.
- Sample-level WATCH feedback with independent side and measuring-position
  sequences; long-term charts remain separate.
- Group physical samples and measuring places within the existing variable.
- Preserve sample-position labels in history and exports. Require all distinct
  positions before completing an inspection.
- Improve exact numeric display, decimal-entry validation and focus handling.
- Preserve entered machine counters through refresh; show incomplete-submission
  errors and return to the beginning after successful submission.
- Improve chart labels, hover values and specification-limit visibility.
- Clarify lock clearing, phase ordering, password Caps Lock warnings and tool labels.

The private deployment package applies the approved inspection workbook using
the established stopped-server workbook-import procedure. No comparison tool,
delta manifest or old-value-matching preflight is used. Company workbooks are
not distributed through this repository.
The established Windows-service update process and backup workflow are retained.
Pilot acceptance testing is still required after installation.

## Deferred Issue

A changed retry using an existing entry record identifier can modify a completed
reading without an edit audit. Confirmed in an isolated service test, not
reproduced through normal operator use. Left unchanged by user decision.

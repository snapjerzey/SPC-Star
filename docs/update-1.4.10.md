# SPC-Star 1.4.10

Prepared December 4, 2026.

- Keep a job bound to its original part; load existing jobs through Load Inspection.
- Preserve material identities on inspection forms and validate saved material lots.
- Distinguish manually ended inspections from out-of-spec variable failures in history.
- Align history columns, retain full entered precision, simplify capability counts,
  and omit unused definitions from capability and setup exports.
- Configure Standard, Front/Back and Upper/Lower sampling in variable setup,
  including phase samples per section and multiple readings on each physical piece.
- Keep sampling metadata and exact phase-specific limits compatible with setup
  workbook import/export; reject inconsistent sampling configurations before saving.
- Organize variable setup and keep rule configuration in Setup > Rules.
- Require an explicit applicable phase after changing operation instead of selecting Setup.
- Include the approved identifier phase-coverage corrections in the private update workbook.
- Synchronize the role SOPs, README and IT reference with the current workflows.

## Illustrated SOPs - Package Revision 2

The December 4 revision 2 package adds screenshots to the existing Operator,
Line Tech and QA SOPs in English and Spanish, with six matching Word copies.
The QA guide explains the QA - Read only restrictions and certificate exception.
QA - Read Only and System Manager guides are separate reference documents, not
additional choices in the application. Screenshots use fictitious training data.
See the [SOP library](sops/README.md) for the sources, reference copies and checks.
The software version remains 1.4.10; the updater and installation method are unchanged.

## Pilot Update

The USB package uses the unchanged, previously successful Windows-service updater.
It backs up the installed application/database/session files, replaces application
files, applies the approved workbook while stopped, starts the service and checks
the installed version. No comparison executable, delta manifest, application
sign-in or additional manual import is required.

The workbook is supplied privately with the USB package, not through GitHub.
Pilot users, passwords, permissions, machines and operating history are preserved.
No local test records or user/machine exports are included. Pilot acceptance testing
is still required after IT installs the update.

## Deferred Issue

A changed retry using an existing entry record identifier can modify a completed
reading without an edit audit. This was confirmed in an isolated service test,
not reproduced through normal operator use, and remains deferred by user decision.

# SPC-Star SOPs

Updated December 4, 2026.

## Illustrated Role Library

Open [the illustrated library](illustrated/index.html) for Operator, Line Tech, QA, QA - Read Only, and System Manager guides in English and Spanish. Each guide has a reading copy, an editable Word copy, a PDF, numbered procedures, a section outline, and screenshots from fictitious TRAIN examples. No real customer/job data or passwords appear in those screenshots.

The Operator, Line Tech and QA illustrated instructions and screenshots are now provided in the local app's three existing SOP windows. Separate QA - Read Only and System Manager guides remain reference files only, not additional in-app choices. The three in-app guides and their six illustrated Word copies are included in the 1.4.10 revision 2 USB package delivered December 4, 2026; pilot installation is still an IT task. The illustrated QA and QA - Read Only guides include Ethicon COA and Weld Pin certificate workflows; the System Manager guide covers imports, access administration, backups, archiving, clear and restore. System Managers also use the QA and Operator guides for shared functions.

The role Markdown files are the canonical procedure text. `illustrations.json` associates reviewed screenshots and bilingual captions with their sections. `tools/build-illustrated-sops.py` assembles the ten Word/HTML reference guides from those sources and `images/`; assembled text is retained under `illustrated/source/`. Generate the PDFs from the final Word copies, then render and inspect every page and verify the exported text before delivery. Publishing an in-app text correction does not regenerate Word/PDF reference copies; regenerating Word copies alone does not update their PDFs.

Run `python tools/check-illustrated-sops.py` to check the library's files, links, screenshots, heading order, and Word/PDF text completeness. Use the bundled Python runtime with python-docx, pypdf, and Pillow. The existing in-app SOP generation and tests remain separate, as described below.

## Current In-App SOPs

The login screen provides Operator, Line Tech, and QA SOPs in English and Spanish. Edit the six Markdown sources in this folder, run `node tools/prepare-sops.mjs`, then run `python tools/export-sops.py --publish-json .tmp/sop-content.json` to update the matching sections in `src/SPCStar.Api/wwwroot/index.html`. Preparation includes the reviewed images/captions and copies only those three roles' image assets to `wwwroot/sop-images/` for normal application publishing. Use the illustrated builder above for screenshot Word copies. Run the SOP web tests to check synchronization, role boundaries and exact image files.

The current instructions cover sign-in and session recovery, job data and materials, actual machine counters and stacked frequencies, measurement precision, User Error versus genuine failures, immediate repeats, notes and replies, role permissions, reporting, sampling setup, corrections, rule configuration and read-only Change History. The QA SOP also includes the Ethicon COA and Weld Pin certificate workflows.

Keep only Operator, Line Tech and QA SOP choices in the software. The QA SOP explains that QA - Read only can view/export Data and create certs but cannot enter inspections, change records or maintain setup. Separate QA - Read Only and System Manager reference guides remain outside the in-app choices.

Keep operator instructions brief and focused on using the software. Do not include private account names, administrator access details, part-specific examples, or implementation details in the operator SOP. Machine, Tooling, and Material failures must be ended as failed, not cleared. User Error alone permits an authorized correction.

Verify setup changes against current approved source documents and confirmed requirements. Preserve exact limits, one-sided specifications, and absent targets; do not invent values. Company source sheets and configuration workbooks stay outside GitHub.

Local SOP edits reach the pilot only through IT's next packaged update. For the one-script Windows Service update process, see `deploy/IT-SERVER-REFERENCE.md`. Historical verification documents remain historical records, not current operating procedures.

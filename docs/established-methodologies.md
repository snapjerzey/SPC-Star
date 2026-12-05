# SPC-Star Established Methodologies

Recorded October 22, 2026.

Read this file before restarting SPC-Star, preparing an update, or updating the USB package. These are the established procedures, not permission to make unrelated changes.

## Confirmed Pilot Procedure

On December 2, 2026, Jeff reported that IT installed SPC-Star 1.4.8 package
revision 3 successfully. That package restored the established stopped-server
workbook-import update. Treat this successful package and its saved scripts as
the baseline for future updates, adjusting only the approved release contents.

Do not replace this workflow, add a comparison executable, introduce delta
manifests or require old-value matching without Jeff's explicit approval.
The earlier comparison-based package failed because it required unused local
definitions on pilot. Removing one failing target was not a restoration of the
approved procedure; removing the added comparison mechanism was required.

Keep the established local restart command and USB backup/mirror/hash procedure.
If a change to the methodology is genuinely necessary, establish the concrete
reason and obtain approval before implementing it. A request to prepare an
update does not authorize redesigning the update process.

## Working Rules

- Follow the requested scope and the existing procedure. Do not invent a replacement procedure without a verified need and agreement on a material change.
- Check the actual script, paths, and prior successful command before troubleshooting from assumptions.
- Keep local, pilot, and live instances separate. A local change does not mean pilot or live was updated.
- Do not change specifications, sample sizes, frequencies, permissions, inspection order, or saved inspection data unless specifically requested.
- Preserve unrelated work. Do not reset or revert the user's changes.
- Do not push or commit to GitHub unless requested. Never include company workbooks, databases, user/machine exports, credentials, or original inspection sheets in GitHub updates.

## Local Restart

Working directory: `C:\dev\SPCStar`

Run the established script unchanged:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\dev\SPCStar\.tmp\restart_local_spcstar.ps1"
```

The script stops the local listener, builds the existing API project, launches the local application, and checks its health.

Verify:

1. The command completed successfully.
2. The build succeeded. Report any warnings or errors accurately.
3. The health result reports `status: ok` and the expected version.
4. If health is missing or uncertain, check `http://localhost:5000/health` before claiming success.

Do not replace this script with a custom inline launcher, a different executable, or a separate stop/build/start sequence without a concrete need. Do not stop a healthy server just to investigate a tool problem without a verified recovery path.

## Preparing a Regular Update

Call routine releases **updates**, not hotfixes.

1. Stage the package under `C:\dev\SPCStar\.tmp\pilot-update-<version>`.
2. Publish the Windows x64 self-contained application into the package's `app` folder using the project's existing build/publish settings.
3. Confirm the packaged application version matches `VERSION.txt`, the updater's expected version, and the intended release.
4. Run the relevant automated tests and test affected workflows against a disposable database copy. Never seed or alter the working database for a packaging test.
5. Include current `UPDATE-SPCSTAR.ps1`, `IT-READ-ME.txt`, `VERSION.txt`, `VERIFICATION.txt`, and `SHA256SUMS.csv`.
6. Include current SOPs and any specifically requested reference workbook. Clearly distinguish a reference copy from an automatic import.
7. Include only the configuration/user updates explicitly approved for that release. Do not perform a full setup import to deliver a narrow correction.
8. Test any included data correction on a copy. Verify unrelated records are unchanged and a repeated application does not create duplicate changes.
9. Generate the file-hash manifest after package contents are final. Verify every listed file, the total file count, and the absence of working databases, backups, credentials, and test records.

The current 1.4.9 preparation and preflight scripts are:

- `C:\dev\SPCStar\.tmp\prepare-pilot-update-1.4.9.ps1`
- `C:\dev\SPCStar\.tmp\test-pilot-update-preflight-1.4.9.ps1`

The 1.4.9 material-field update uses the identical updater and workbook from the
successful 1.4.8 revision 3 package. Only the application fix, version identifiers
and release instructions change. Its USB delivery script is
`C:\dev\SPCStar\.tmp\deliver-pilot-update-1.4.9.ps1`, using the same verified
backup, mirror and hash procedure. Do not infer pilot installation from delivery.

The December 4, 2026 update is 1.4.10. Its preparation, preflight, runtime check
and delivery scripts use the same saved 1.4.9 procedures with version references
updated to 1.4.10. The updater itself remains unchanged. This release includes
the current approved parts/inspection workbook, including sampling metadata and
identifier phase coverage. It does not import users or machines. No local
restart or pilot installation is implied by publishing or delivering the package.

The December 4 revision 2 rebuild of 1.4.10 includes the illustrated Operator,
Line Tech and QA SOPs in both languages, with six matching Word files in SOPs.
Only the approved release contents and instructions changed; the IT updater and
USB backup, folder-mirroring and hash-verification procedure are unchanged.

For the approved 1.4.8 software and parts/inspection update, use the saved
stopped-server `--maintenance-import-workbook` procedure. Package the current
workbook under `imports` and apply it automatically after backing up/replacing
the application, before starting the service. This intentionally updates the
parts/inspection setup. Do not add a comparison tool, delta manifest or
old-value-matching preflight. Do not import users unless separately requested.
Verify the workbook retains layout, physical quantities and reading counts;
test the import on database copies and verify protected operational records.

Release-specific corrections belong in that release's IT instructions and verification record. They are not automatic requirements for every later update.

## USB Update

Use the established **folder-mirroring and supporting-file-copy method**. Do not begin by deleting the entire USB package folder.

1. Identify the actual removable drive. Do not assume its letter is always `D:`.
2. Resolve and verify the absolute staging and USB package paths. Reject an unexpected drive, path, or directory link before any mirror, removal, or move.
3. Copy the old USB package to a uniquely named local backup under `C:\dev\SPCStar\.tmp\usb-before-<date>-<time>`. Verify the backup file count and hashes before replacing USB contents.
4. Mirror each approved package subfolder to its matching USB subfolder. The established command pattern is:

```powershell
robocopy <verified-source-folder> <verified-destination-folder> /MIR /NFL /NDL /NP /R:2 /W:2
```

`/MIR` can remove obsolete files in its destination. Verify the destination before using it. A robocopy exit code greater than 7 is a failure.

5. Copy the package's root support files with `Copy-Item -LiteralPath ... -Force`.
6. Remove only identified obsolete package items that are no longer part of the release, after verifying their resolved paths and backup. Do not delete unrelated USB contents.
7. Verify every USB file against `SHA256SUMS.csv`. Check for unexpected extra files and obsolete import folders as well as missing files.
8. Confirm the USB application version and IT instructions agree.
9. Report readiness only after copying and verification finish successfully.

The 1.4.8 revision 3 package uses `app`, `imports`, `reference`, and `SOPs`. The obsolete comparison-tool `maintenance` folder must not remain. The established USB package path is `D:\SPCstar`; verify the drive on each visit. Its delivery script is `C:\dev\SPCStar\.tmp\deliver-pilot-update-1.4.8.ps1`; it backs up and verifies the previous package, mirrors the approved folders, removes only the identified obsolete folder after backup, copies root support files and verifies the exact final file list and every hash.

Preparing the USB must not stop or modify the running local server.

## Pilot Installation

IT runs the packaged `UPDATE-SPCSTAR.ps1` as Administrator on the pilot server. Use the existing installation location; do not infer the server's install drive from the USB drive letter.

- Keep the existing updater/service workflow. Validate any necessary release-specific changes before delivery.
- Check the existing database and service executable path before stopping anything.
- Back up the existing application, database, and session database before replacing application files or applying approved configuration corrections.
- Preserve pilot passwords and pilot-only users when an approved user merge is included. Preserve machines and inspection history unless an explicit, separate change was requested.
- Do not require a software sign-in or introduce workbook authentication into the offline update process.
- Start the existing application through the packaged Windows-service workflow and verify health and version.
- Do not report actual pilot installation or floor-device testing as completed merely because local package tests passed.
- If installation fails, retain the error and backup. Do not clear or restore a database simply to retry an update.

## Permissions and Errors

- Use the active permissions. Do not insist on a permission change before a verified need exists.
- If approval is required and available, request approval for the narrowly scoped action. Do not circumvent a genuine denial.
- Report the exact rejected command and observed error. One rejected inline command does not prove that a saved script is broken, Windows cannot start the server, or all future launches are blocked.
- Do not invent a cause, expiration time, or permanent restriction. Label hypotheses as unverified.
- Avoid repeated sign-outs, restarts, or explanations that add no new evidence. Do not leave the user with a manual task and claim the automated workflow is fixed.

## Completion Report

State what actually changed, where it changed, the version, and what verification passed. Distinguish **saved locally**, **active locally**, **staged**, **copied to USB**, and **installed on pilot**. Clearly state anything still incomplete.

When a methodology genuinely needs to change, document the reason and obtain agreement before replacing the established procedure. Update this file and its persistent-instruction reference after the change is verified.

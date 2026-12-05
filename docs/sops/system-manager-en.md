# SPC-Star System Manager SOP

Updated December 4, 2026. Software reference: SPC-Star 1.4.10.

## 1. Confirm the environment and your role

1. Open the intended SPC-Star environment. Confirm whether it is local, pilot/test or production before making changes.
2. Sign in with your own account and actual Shift. Confirm System Manager beside your username.
3. Confirm the expected version. If the environment or version is wrong, stop before importing or performing maintenance.

System Manager access includes QA functions plus configuration imports, System Manager account administration, database backup, clear, restore and archive. These permissions belong to the access level, not to one particular username. Use the Operator SOP for inspection entry and the QA SOP for part/variable setup, users, machines, rules, reporting, notes, corrections and cert creation. The procedures below cover the additional System Manager responsibilities.

Never use another person's account or grant System Manager access simply to work around an error. The screenshots use fictitious TRAIN examples and are not production instructions or acceptance limits.

## 2. Plan a configuration or maintenance change

1. Identify the requested change, approved source and affected environment. Do not combine unrelated changes.
2. Arrange a time when users will not be entering or changing records for database maintenance or an import that affects their work.
3. Create and verify a database backup before imports, archive work, updates, clear or restore testing.
4. Retain the current approved parts/inspection workbook and any required user/machine exports separately. An Excel setup export is not a full database backup.
5. After the change, verify the affected screens and saved records. A success message alone does not establish that a source workbook contained the correct requirements.

Do not invent limits, targets, quantities, frequencies or retention periods. Use the current controlled source and agreed operating requirements.

## 3. Create and retain a database backup

1. Open Admin > Archive. Under Database Backup, enter your System Manager user and password.
2. Click Create Backup once and wait for Backup created.
3. Read the Backup File name and server path shown in the result.
4. Use Download backup file if an additional retained copy is required. Verify that the downloaded file exists and is not empty.
5. Retain the backup in the approved location and record which environment and date it represents. Ask IT to verify the server backup schedule and off-server retention; clicking this button does not establish a scheduled backup process.

The backup is a database restore point. It is not a replacement for application files, deployment instructions or the server's session-store backup. A restore test on the test environment is needed to establish that a backup is usable; file existence alone is not proof of restorability.

## 4. Import parts and inspections

1. Confirm the workbook is the approved file for this environment and change. Preserve the prior approved workbook and database backup.
2. Open Setup > Parts & Inspections.
3. Choose the .xlsx file under Import parts and inspections workbook, then click Import Parts & Inspections.
4. Read the completion or validation message. If rejected, correct the source problem; do not assume a partial import was acceptable or repeatedly click Import.
5. Load each affected part/operation. Check exact limits and trailing zeros, blank targets and one-sided limits, variable order, layout, Measurements / sample, Samples / section, phase selection and frequency/unit/first-due values against the approved source.
6. Verify persistent job fields, required materials and Box/Tote/Serial coverage in every required phase. Confirm material identities remain correct.
7. Load an appropriate test job and verify the operator display and a complete submission before using the change operationally.
8. Keep the approved workbook aligned with any authorized setup changes made in the application. Use Export Parts & Inspections as a setup reference, not as a substitute for source-document review or a full backup.

The import updates inspection configuration. It is not a way to load a working database or transfer local test history into pilot. If the established IT update already applies the bundled workbook, do not manually import it a second time afterward.

## 5. Import users or machines only when specifically needed

1. Back up the database and use the approved import workbook for the intended records.
2. For users, open Setup > Users, choose Import user permissions workbook and click Import Users. The workbook uses its SPC-Star User Import sheet.
3. For machines, open Setup > Machines, choose the machine import workbook and click Import Machines. The workbook uses its SPC-Star Machine Import sheet.
4. Read every reported error and the imported count. Verify the resulting records in the normal editor afterward.
5. For users, verify username, access level, shift and approved product groups. Matching usernames are updated and new usernames are added; a nonblank password supplied for an existing account can change its password. Do not include password changes unintentionally.
6. For machines, verify Machine ID, description, product groups, measurement-device profile and serial baud rate. Confirm the expected machine is offered on the relevant inspection.

Do not assume an arbitrary user import follows the password-preserving merge used by an approved pilot update. Preserve existing passwords and pilot-only accounts whenever that is the agreed update scope. Do not import users or machines merely because a new software package is being installed.

## 6. Maintain System Manager access

1. Open Setup > Users and expand the appropriate access-level group.
2. Select the intended account, or choose New User for an approved new account. Check the username before changing anything.
3. Choose the approved Access level. System Manager is available to a signed-in System Manager; ordinary QA does not receive that option.
4. Set the correct Shift and allowed product groups. For a new account, set its temporary password using the normal account-creation fields. Do not share one account among users.
5. Click Save User and check the confirmation. Reload the account and verify its role and permissions.
6. Communicate access/password information privately. Use Reset Password only for the selected account when a reset is required; do not place passwords in job notes, screenshots, emails with reports, or SOPs.

For inspection users, allowed product groups determine which part families they can inspect. Role and product-group access are separate settings. Use the least access needed for the person's work. Delete User is intentional account maintenance, not a correction tool for inspection records.

## 7. Review saved changes and operational concerns

1. Open Admin > Change History, set Search, Changed by, Area, Part and date filters, then click Show Changes.
2. Review the saved action, author, time and available before/after fields. Imports are summarized as import actions rather than pages of individual values.
3. Use Export CSV when a copy of the selected results is needed. Change History is read-only; it does not undo changes or log unsaved form edits.
4. Use Admin > Notes to find operator concerns. Search, Posted by and Replied by help locate notes and responses. Click Reply, enter the response and Send Response; verify its author/time.
5. Investigate inspection failures through Ledger or Part Quality rather than treating a job note as the failure record. Notes and replies do not clear locks or approve product.

## 8. Archive old operational records

Archiving writes matching history to an archive file and removes those records from the live database. It is not a backup-only operation. Use an approved cutoff and retention arrangement; do not choose a date merely to reduce the visible record count.

1. Stop concurrent entry for the planned maintenance and create a verified backup.
2. In Admin > Archive, enter the approved past date under Archive records before and click Preview Archive.
3. Review the counts and active-lock warning. Records before the cutoff are candidates; do not assume the archive is a complete closed-job package. Resolve the actual lock/process condition through the normal authorized workflow if active locks block archiving; do not misclassify a failure to get past the warning.
4. If the date or counts are unexpected, stop and investigate. A preview does not remove data.
5. When authorized to proceed, enter your System Manager user/password, type ARCHIVE and click Create Archive.
6. Wait for Archive created and live records were removed. Record the archive filename/path and use Download archive file for the retained copy.
7. Confirm the file is retained and the intended live history was removed. Keep the pre-archive backup. No archive-file browser or archive re-import control is provided by this screen; coordinate any recovery with IT.

An archive JSON file is not the .db backup used by Restore Latest Backup. Do not use that restore button expecting it to open or merge an archive.

## 9. Clear history only for an approved test or recovery task

Clear History Data removes jobs, measurements, inspection completions/failures, notes/replies, locks/overrides, material history, job tags and associated operating-history records. It retains users, machines, parts, inspection setup, rules and limits. This is not a routine cleanup button and is not required to install an update.

1. Confirm the exact environment, authorization and intended data removal. Stop concurrent entry and retain a verified database backup.
2. Open Admin > Archive > Database Test / Restore > Clear History Data.
3. Enter your System Manager user/password and type CLEAR HISTORY DATA.
4. Click Clear History Data only when the removal is intended.
5. Check the success message and quarantine filename/path. Verify that the intended history is cleared and setup remains.

The automatic quarantine is a recovery precaution, not permission to skip a backup. Do not clear data to hide a failure, fix an inspection entry, or retry a failed installation.

## 10. Restore the latest backup with IT coordination

Restore Latest Backup replaces the current database with the newest .db backup in the configured server backup folder, selected by file modification time. It does not let you choose a backup in the browser. Restoring can discard all data saved after that backup.

1. Stop concurrent entry. Have IT confirm the intended environment, exact newest backup file and that it is the approved restore point.
2. Preserve the current database before replacing it. Do not click Create Backup immediately before Restore Latest Backup without considering that the new backup may now be the newest file selected for restoration.
3. Open Admin > Archive > Database Test / Restore > Restore Latest Backup.
4. Enter your System Manager user/password, type RESTORE and click Restore Latest Backup only when replacement is authorized.
5. Read Latest backup restored and the Restored backup, Backup path, Quarantine file and Quarantine path shown in the result. Confirm the restored file is the intended one.
6. Reload the affected screens. Check users/access, parts/plans, known jobs, counts, recent records and the expected data cutoff before allowing work to resume.
7. Retain both the restored backup and quarantined pre-restore database. If the wrong backup was restored or any result is uncertain, stop entry and coordinate recovery with IT.

There is no merge or undo button here. Do not copy or replace an active database manually while users are working.

## 11. Updates, incident reporting and handoff

For pilot/server updates, use the established IT package and UPDATE-SPCSTAR.ps1 procedure. IT runs it as Administrator against the existing installation. A USB drive letter is not the server installation drive. Do not redesign the updater, add workbook authentication or substitute database clearing for an update.

After IT reports a successful update, confirm health/version and browser refresh, then check an existing job, required materials, operation/phase selection, grouped sample entry, submission and history. Verify the agreed workbook/configuration was applied and accounts/operating records were retained. Do not claim pilot is updated merely because a package was copied to USB.

Keep environment/version, exact error, time, affected job/part/operation/phase and input filename when escalating an issue. Stop destructive work on an uncertain result. Retain backups, quarantine/archive files and the installer result rather than repeatedly clearing/restoring. Sign Out when finished; the next user must use their own account.

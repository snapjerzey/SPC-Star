# SPC-Star QA SOP

Updated December 4, 2026.

## 1. Sign in and navigate

Sign in using your own username/password and actual shift. Check the displayed user. Change password is on the sign-in page; enter current and new passwords, confirm and Save password.

Inspect is the production-entry screen. Setup provides Parts & Inspections, Users, Machines and Rules according to permissions. Data provides Ledger, Part Quality, Charts and Top Issues. Use the Operator SOP for the full inspection process and the Line Tech SOP for troubleshooting. Never borrow credentials for an unavailable function.

QA can export information. Data and configuration imports are not available to QA.

Admin provides Notes and Change History for QA.

QA - Read only: You can view and export Data and create certs in Data > Cert. You cannot enter inspections, change saved records, maintain setup, import data or configuration, or respond in Admin > Notes. The setup, correction and signoff steps below require regular QA access.

## 2. Review an inspection with an operator

Confirm Job Number, Machine, Part Number, Operation and Inspection Phase, then Load Inspection. An existing job keeps its assigned part. Changing operation clears the phase selection; select an applicable phase explicitly. Complete the required initial inspection before advancing phases. Do not use another operation/phase to bypass a blocked load.

Check Save Job Data and Save Material Lot confirmations. Issue required initial lots with Material issue at job start; use Material change for replacements. Job data and lots persist across phases and sign-ins until changed and saved. Distinguish each material field by name as well as part number, especially supplier/internal lot fields. Verify Current lot after saving.

Machine Counter controls quantity-based due messages. Enter Box # or Tote # as a complete whole number with each applicable inspection; these identifiers do not carry forward. Follow item order and sample/location labels. Saved LSL/USL precision controls expected measurement decimals; advance waits one second for further typing. Tab/Enter finishes an entry. Connected indicators must deliver the full reading without an added prefix.

For drilled needles, Serial Number / Box Number is the first record-only inspection item after Machine Counter and is entered with each inspection. NM Job # on Taperpoint and Polisher Job # on Cutting Edge are saved once in Job Data and persist until changed. There is no separate Driller Job entry. Device-fed Hole Dia. fields start blank.

Operators can correct the Machine Counter on their own completed/failed notices in Inspect Job History with Edit Machine Count, a corrected count, a reason and Save Count. The correction is recorded and scheduling refreshes; measurements and pass/fail results remain unchanged. QA retains its existing authorized history-edit access.

Use the actual machine counter, which can start at any number and must not go backward. Required Setup and Startup establish the current run after a tooling changeover. Quantity checks stack from that starting count: if it is 100, 2,000-part checks fall at 2,100; at 4,100 include both the 2,000- and 4,000-part checks; at 8,100 include the 2,000-, 4,000- and 8,000-part checks. Use only the frequencies configured for the part. Each measured item's next interval uses its actual saved inspection counter; items not measured keep their own due points. Setup, Startup and Coil Change can be performed without waiting for In Process to become due.

Attributes use Accept/Reject in each displayed Result field, separately for configured sections, while retaining the physical quantity to check. Calculated Removal uses corresponding Raw minus Polished readings. Pin-based Hole Diameter stores the diameter associated with the entered pin and assigned block. Do not alter a requirement to make an incorrect entry pass.

When performing an inspection, finish all required fields, click Submit Inspection and check the success confirmation and Job History. Numbering continues by job, operation and phase across sign-ins. On-screen readings or a pending request are not proof of submission.

## 3. Correct User Error or end a failed inspection

1. Read the lock message and verify the failed measurement or attribute.
2. An operator clears their own entry mistake by selecting User Error and clicking Clear Lock. Their signed-in session is used; no additional password or Line Tech access is required. A Line Tech or QA can assist with another user's mistake using authorized credentials. Correct immediately and continue the same inspection. Cause/action text is not required; it does not count as a failure or separate lock-clear event.
3. For a real failure, the Line Tech selects Machine, Tooling or Material, enters Cause details and Action taken, and signs off with their credentials before End Failed Inspection. QA may also perform this authorized signoff. An operator may do so only with supervisor-approved Line Tech access assigned to their account. Clear Lock is unavailable for these categories.
4. Verify the red failed record, retained readings/reason and fresh blank inspection in the same job/operation/phase.

End Inspection opens the failure form when no lock is active. It is not a cancel button. A manual ending records that the operator ended the inspection and the supplied reason; partial readings are not listed as the failure cause. Follow the separate process for nonconforming product; the software does not authorize product release. Refresh Lock Status rechecks the server; Reset Unlock Form clears the form, not the lock. Investigate any returned rejection instead of assuming success.

A failed inspection remains due for an immediate repeat after resolving the problem. Use the current Machine Counter, even if unchanged; do not wait for the next scheduled count. A successful repeat restores the normal schedule. Checks not involved in the failed inspection keep their own frequencies.

On the manual End Inspection form, the final button is labeled End Inspection as Failed. For an active lock, it is End Failed Inspection. Use the label shown on the form.

## 4. Maintain Parts & Inspections

1. Open Setup > Parts & Inspections. Choose the existing part under Edit Existing Part and Load Part before editing.
2. Check Part number, Part description, Product group and Operation. Maintain Blank Code/Hole Size where applicable. Finished goods, blanks and input materials need their correct descriptions.
3. Use Job Data Fields for required persistent job information. Maintain the field names, required settings and operator instructions for that part.
4. Use Materials for each input's label, part number, description and Required setting. Keep separate inputs and lot identities in separate rows; never combine different material part numbers on one line.
5. In Inspection Items, maintain name, type, Requirement / context, method/tool and unit. Under Sampling choose Standard, Front / Back or Upper / Lower, then Measurements / sample. Set Samples / section, frequency and order for each required phase. Check the displayed physical quantities and reading totals against the source.
6. Enter LSL/USL from the current approved inspection sheet and confirmed requirements, including trailing zeros. Leave absent targets and one-sided limits blank. Do not calculate midpoint targets. Variable setup does not offer LCL/UCL or a per-variable rule selector; global rules are maintained in Setup > Rules.
7. Save Part Inspection, read the confirmation, reload the part and verify its operator display. Confirm identifier fields are enabled in every phase that requires them.

Verify changes against the current approved source, not an old setup export or backup. Export Parts & Inspections provides a setup copy; QA does not import configuration.

A minimum-only reading passes at or above LSL; a maximum-only reading passes at or below USL; two-sided readings at either limit pass. Preserve limit decimals rather than adding precision workarounds. Clear resets the setup form without saving.

Follow source sheets and confirmed operating decisions for phases. Test Polish is a separate operation. Multiple sides/locations need their own readings. One attribute lot choice does not reduce the physical sample requirement.

### 4.1 Set sampling and phase requirements

1. Choose Standard for an unsectioned item, Front / Back for two named sides, or Upper / Lower for those named sections. Keep one source variable together; do not duplicate it merely to label its sections.
2. Set Measurements / sample to the number of readings taken at different places on each piece. Do not count those places as additional physical pieces. For an attribute, the control remains one and the screen collects a Result for each applicable section.
3. For each required phase, check Use and enter Samples / section. This is the quantity in each named section, not a number to double again. Compare the Sampling summary's section quantities, total pieces and total readings/results with the approved source. If the source describes several measurements on one piece, confirm the operator screen groups those places within that sample.
4. Choose Frequency type, Frequency, First due and Unit according to that phase's approved requirement. Event requirements such as Tool change or Start of job are not quantity intervals. Do not copy an In Process frequency into every phase.
5. Use Order or Move variable up/down to put items in the required inspection order. Verify Box/Tote/Serial in every applicable phase and at the required position. These identifiers are whole-number, per-inspection entries, not persistent upstream job data.
6. Keep operator instructions focused on the physical check. Do not duplicate sample quantities or frequencies in Requirement / context when the phase-specific display already states them. Preserve source-required methods and instructions.
7. Click Save Part Inspection once for the intended configuration. Read the result. The save is all-or-nothing; after an error, correct the reported fields and reload to verify the saved state. Do not assume an unsaved screen represents the stored plan.


## 5. Maintain Users and Machines

In Users, expand the appropriate access-level group and select an account, or select New User. Enter username, an available access level, shift and allowed product groups. Save User and check the result. Only assign access levels offered to your account. Reset Password applies to the selected user; provide it only to that person. Use Delete User only for intentional account maintenance, not correcting inspection records. Do not create shared accounts or assign access beyond the person's work/training. Export Users provides a reference list; bulk import is not a QA function.

Assign Line Tech access to an operator only after their supervisor approves it. Use the person's own account; do not share a Line Tech login to obtain signoff.

In Machines, select a machine or New Machine. Check Machine ID, Description and Allowed product groups. Blank group restrictions allow all groups. Save Machine, then verify the operator's available list. Select Keyboard input or Serial text gauge to match the equipment; use the device's specified baud rate, not a guess. Export Machines provides a reference list. Delete removes a machine record, not job history.

## 6. Select a drift rule

In Setup > Rules, choose Global default rule set and Save Global Rule. The current setup uses this global rule throughout. Review Details before selecting a rule. A global change may affect many parts; variable setup does not offer a separate rule selector.

Spec Limit Only checks measured values against specifications without drift patterns. No Automatic Rule disables measured-variable automatic checks and must not be selected casually; rejected attributes still lock. Other families use their displayed patterns and data requirements. Do not invent control limits for a rule.

## 7. Configure Custom Rule

Click Configure on Custom Rule. Set its name and the following controls, then review the summary and Save Custom Protocol:

1. Enable custom Watch rules enables its advisory warnings. Disabling it does not remove individual out-of-spec checks for an item using Custom Rule.
2. Directional Drift uses saved individual samples. Select consecutive samples and upper, lower or either-limit direction. Each side and measuring location has its own sequence. Choose whether equal or reversing samples restart the count.
3. Near Specification Limits checks individual samples in a warning zone. Use percent of LSL-to-USL span or exact distance inside a limit. One-sided specs require exact distance because no two-sided span exists.
4. Repeated Near-Limit Samples sets how many of the last saved samples are in the warning zone. Upper/lower results count separately.
5. Show Watch when uses Any or All enabled conditions. With All, the combined warning is evaluated after each sample is saved.
6. Normal samples before OK sets recovery. Recovery samples must move back toward nominal and all enabled conditions must clear; a new warning restarts recovery.
7. Add protocol notes and verify the item uses Custom Rule or inherits a Custom global default.

Distinct sides, spindles and measuring locations have separate sample sequences. Saving an out-of-spec reading still locks immediately. WATCH is yellow and advisory; individual out-of-spec samples still lock under Custom Rule. WATCH returns to OK after configured recovery. Warning measurements are yellow in Ledger/export; standalone WATCH events are not added to Job History.

## 8. Data > Ledger and corrections

Ledger, Part Quality, Charts and Top Issues use the same filters: Part, Job, Operation, Phase, Machine, Shift, Variable, From and To. Selections carry between these tabs. Blank optional fields and All options include every matching value. Run the selected view after changing filters; Ledger Export XLSX uses the Ledger selection.

1. Open Data > Ledger. Enter a part, a job or both. Suggestions link matching parts/jobs.
2. Choose Operation, Phase, Shift and dates as needed, then Review Job. All shifts includes every shift. The selected shift applies to Ledger history, capability summaries and Export XLSX. A part-only review covers matching jobs; a selected job shows Job Capability and Inspection / Job History.
3. Open Details for readings and context, not only Machine Counter. Check operator, time, operation, phase and sample identities.
4. Review red failures for the failed reading/attribute, violation, cause category, original Cause details and Action taken. User Error and standalone WATCH are not genuine failed inspections.
5. Use authorized history edits for saved readings/Machine Counter, or Edit Lot for a material record. Check the saved change. Do not create a new inspection or guessed link to repair old data.
6. Export XLSX exports the selected review. Check filters and use Job Notes for saved notes from the selected job/date scope, including other phases.

Numbering continues by job, part, operation and phase across sign-ins. Only submitted completions and explicitly ended failures count. Unsubmitted readings cannot become invented completions. Partial failures contain only readings actually taken. Escalate missing links; do not reconstruct them from timestamps.

### 8.1 Correct a saved reading, counter or material lot

1. Load the exact job and open the relevant Details. Verify the saved user/time, operation, phase, variable and sample/location before selecting an edit.
2. For a reading, change only the intended value or available phase field and click that row's Save. Enter the factual reason in the prompt. Wait for Inspection entry updated, then review the reloaded value. Do not rewrite a genuine production failure as an entry mistake.
3. For a completed inspection's Machine Counter in Ledger Details, change the counter, click its Save and provide the reason. Verify Machine Counter updated and the refreshed record. For failed notices or the inspection-side workflow, use Edit Machine Count in Inspect > Job History, enter Correct Machine Count and Reason for correction, then Save Count.
4. For a material lot, locate its material-history entry and choose Edit Lot. Follow its correction prompts, provide the reason and verify the saved lot and history. Do not change a material's part identity or create a replacement issue to conceal an incorrect saved entry.
5. If an edit is rejected or a record/link is missing, read the error and escalate. Do not invent a new completion, change unrelated records, or repeatedly save without checking the current state.


## 9. Data > Part Quality

Enter Part and optional Job, Operation, Phase, Machine, Shift and dates, then Load Summary. Read finalized-inspection totals and variable rows in inspection order. Find variable narrows the table.

Select a variable row or use the Variable selector for its failures. Review phase, readings, violation, cause category, cause details, action, notes, job, machine, counter and operator. Previous/Next shows more failures for that variable rather than every failure in the system.

Part pass rate is passed finalized inspections divided by finalized inspections, not scrap rate. Variable counts reflect inspections actually checking the variable, not sample fields or all produced pieces. Unreached variables in a partial failure are not counted as inspected. Missing-data notices require investigation, not invented readings or reasons.

## 10. Charts and Job Capability

In Data > Charts, choose part/job and any available operation, machine, variable, phase/date filters. Choose chart type and Run Report. Check whether the report covers one phase or All phases. Variables follow inspection order.

Individuals and Run Chart show readings in order. Moving Range shows adjacent changes; Histogram shows distribution; Control / Spec Limits shows configured boundaries. The legend marks normal, yellow WATCH and red failed measurements. A red point means that measurement failed, not all readings in the inspection.

Job Capability displays minimum, maximum, mean, standard deviation and available Cp/Cpk/Pp/Ppk. The inspection panel and Ledger job summary include saved readings across phases/machines for the same job, operation and variable. Genuine failures remain; unsubmitted drafts are not completed data. Compare identical filters and limits before comparing reports.

Cp/Cpk use within-inspection variation; Pp/Ppk use overall variation. Missing limits, little data, zero variation or differing phase limits can leave indices blank. One-sided specs can support Cpk/Ppk but not two-sided Cp/Pp. Indices are not a global pass/fail verdict or product-release authorization; review stability and process suitability.

## 11. Top Issues and exports

In Data > Top Issues, select the available part/job/machine/shift/variable/date filters and result limit, then Run Top Issues. Use it for recurring out-of-spec or rejected-attribute events. Custom WATCH and User Error corrections are excluded. Review explanations in Ledger or Part Quality.

Ledger > Export XLSX provides detailed inspection records and Job Notes.

## 12. Read and respond to job notes

1. Open Admin > Notes. Use Search to find note or response text. Part, Job, Machine, Posted by and Replied by narrow the list. Click Show Notes after changing filters; Clear Filters removes them.
2. From and To apply to the original note's date, not the response date. Leave them blank when searching for a recent response to an older note. Use Previous/Next for more notes.
3. Read the original note and its responses. Click Reply, enter the response and click Send Response. Check the saved response and your displayed name/date. Responses are limited to 1,000 characters.
4. The original author, note and date remain unchanged. Responses cannot be edited or deleted here. The operator sees the response under that note in Inspect > Job History after history loads again, including after submitting an inspection. It does not appear automatically on an unchanged screen.

Notes do not replace failure Cause details or Action taken. A response provides information; it does not clear a lock, correct a reading or complete an inspection.

## 13. Review Change History

Open Admin > Change History. Filter by Search, Changed by, Area, Part, From or To, then click Show Changes. Review who saved the change, when, what was changed and the old/new values where provided. Use Previous/Next for more entries or Export CSV for the selected results. Imports appear as summary entries. This view is read-only; it does not undo changes. Unsaved form edits are not logged.

## 14. Create Ethicon COAs

1. Open Data > Cert. Choose Ethicon COA under Cert type.
2. Choose the correct COA family: CE / QF-E112 or TP / QF-E113.
3. Under Ethicon shipment workbook, choose the approved shipment file. Under Bihler shipment master, choose the matching master file. Use the files for the shipment being certified, not an older file with a similar name.
4. Click Preview COAs. Read the counts of Ready and Blocked groups.
5. For each group, compare Part / Wire, Job, Shipment quantity, PO / Date, available In Process Data and Messages with the shipment records.
6. If a group is Blocked, read its message and ask QA or a System Manager to resolve the missing or inconsistent information. Do not substitute another job, wire lot or measurement to enable Generate.
7. Click Generate on the intended Ready group. Wait for the generated-file message and download.
8. Open the downloaded workbook. Confirm the customer form/family, part, job, wire shipment, quantity, purchase order, date and reported results against the intended shipment. Resolve discrepancies before using the cert.

Certificate file uploads are allowed for this role. They are inputs to the cert workflow, not permission to import or change SPC-Star setup. Certificate preparation does not itself release product or replace your organization's approval requirements. Failed or scrapped product is not made acceptable by generating a file. Do not infer a cert's data selection from a general Charts or Job Capability report.

## 15. Create Weld Pin certs

1. In Data > Cert, choose Weld Pin Cert.
2. Choose the approved Weld Pin request workbook and its matching Full-job Keyence CSV.
3. Click Preview Weld Pin Cert.
4. Compare every selected Box / Lot, Tote, Quantity, Keyence Set, Delta E result and Message with the request and measurement records.
5. Resolve any Blocked box with QA. Generation remains unavailable while a selected box is blocked; do not remove a required box simply to obtain a cert.
6. When the selected boxes are Ready, click Generate Weld Pin Cert. Wait for the generated-file message and download.
7. Open the workbook and check the customer/request information, selected boxes, lots, quantities and reported results before using it.

If files are rejected, read the error and obtain the correct source file. Do not alter a controlled shipment file or measurement to force the preview to pass.

## 16. Save, escalate and sign out

Read every save confirmation. Escalate problems with job, part, operation, phase, inspection number, item, actual value, time and message. Pending/offline readings are not submitted inspections. Do not delete history, invent entries or change specs to bypass a failure.

Before handoff, save notes and corrections and communicate unresolved problems. Sign Out when finished.

A browser refresh or routine server restart normally preserves a valid sign-in. If Sign In Required appears, enter your own password in that prompt. Current entries remain on screen. Retry the interrupted action after signing in; the software does not automatically replay a failed save or submission. Do not refresh or sign out to dismiss the prompt and risk losing unsaved work.

# SPC-Star QA - Read Only SOP

Updated December 4, 2026. Software reference: SPC-Star 1.4.10.

## 1. Sign in and confirm your access

1. Open the SPC-Star address for the intended environment. Do not confuse pilot/test with production.
2. Enter your own User and Password, select your actual Shift, then click Sign in.
3. Confirm your name and QA - Read only at the top. Your workspace provides Data: Ledger, Part Quality, Charts, Top Issues and Cert.

This role can view and export reporting data and create certificates. It cannot enter inspections, change readings or material lots, maintain parts/users/machines/rules, import configuration, reply through Admin > Notes, view Change History, or use database maintenance. Ask QA or a System Manager to investigate an incorrect record. Do not borrow another account.

Use Change password on the sign-in page when changing your own password. Enter your username, current password, new password and confirmation, then Save password. Ask QA for a reset if you cannot sign in. A small Caps Lock warning appears when that key is on in a password field.

## 2. Select the reporting scope

1. Open Data and choose the required tab.
2. Enter Part and, when reviewing a particular job, Job. Select the intended suggestion and check the numbers.
3. Set Operation, Phase, Machine, Shift, Variable, From and To as needed. Blank optional fields and All options include all matching records.
4. Run that tab's action: Review Job, Load Summary, Run Report or Run Top Issues.
5. Read the loaded scope and results. A filter change is not proof that the displayed report has refreshed; run the action again.

The common selections carry between Ledger, Part Quality, Charts and Top Issues. Check them whenever you change tabs. A part-only query can include several jobs, machines and phases. An empty result may be caused by a restrictive filter; check the scope before reporting missing records.

## 3. Review a job in Ledger

1. Choose Ledger and set the scope, then click Review Job.
2. For a selected job, review Job Capability and Inspection / Job History. Operation is followed by Phase; check these before comparing inspections.
3. Find the completed or failed inspection and click Details. Read the samples and location labels, machine counter, user, time and any failure reason.
4. Distinguish Front from Back, Upper from Lower, and each sample/place. Do not combine different locations as if they were one reading.
5. For an operator-ended inspection, read the operator's stated reason and action. A manual ending is not evidence that every entered reading was out of spec; partial readings are not the failure cause.
6. If a correction is required, provide QA the job, part, operation, phase, inspection number, variable/sample, saved value and intended correction with its reason. This role has no Save control for editing those records.
7. Click Export XLSX for the selected Ledger scope. Open the downloaded file and confirm its scope and contents before sharing. The export includes job notes for the selected scope.

Job Capability uses saved readings, including genuine failures; it is not a product-release decision. Count is a reading count, not a count of produced parts. Missing/conflicting limits, too little data or zero variation can leave Cp/Cpk/Pp/Ppk blank. Do not change filters simply to hide a failure.

## 4. Review Part Quality

1. Open Part Quality, check the common filters and click Load Summary.
2. Read Finalized Inspections, Passed, Failed and Pass Rate. These refer to finalized inspections, not the entire production quantity or scrap quantity.
3. Use Find variable to narrow the variable list. Select a variable row or use the Variable selector under Variable Failures.
4. Review each failure's job, operation, phase, machine, counter, user, readings, cause, action and notes. Previous/Next moves through additional failures for that variable.
5. Report missing-reading or missing-association notices to QA. Do not assume an unmeasured variable passed or that a manual ending identifies a particular failed variable.

Inspections Checked counts inspections that actually checked the variable. A partial failed inspection does not count unmeasured variables as inspected.

## 5. Review Charts and Top Issues

1. In Charts, check the filters, choose a Chart and click Run Report. Limit Variable when you want a single characteristic.
2. Individuals and Run Chart plot individual measurements, not one average per inspection. Moving Range shows adjacent-reading changes. Histogram shows the measurement distribution. Control / Spec Limits shows available limits.
3. Hover over a point to inspect its value and context. Read the legend: normal, Watch and failed measurement. A red point identifies that measurement; it does not mean every reading in the inspection failed.
4. Check machine, phase and location context before drawing conclusions. A report that combines scopes is not the same as a single-machine, single-phase process review.
5. In Top Issues, set the available filters and result limit, then click Run Top Issues. Use it to locate recurring out-of-spec or rejected-attribute events and review their details in Ledger or Part Quality.

Standalone Watch warnings and corrected User Error entries are not genuine failed inspections. Reports are for investigation; they do not override inspection requirements or authorize shipment.

## 6. Create Ethicon COAs

1. Open Data > Cert. Choose Ethicon COA under Cert type.
2. Choose the correct COA family: CE / QF-E112 or TP / QF-E113.
3. Under Ethicon shipment workbook, choose the approved shipment file. Under Bihler shipment master, choose the matching master file. Use the files for the shipment being certified, not an older file with a similar name.
4. Click Preview COAs. Read the counts of Ready and Blocked groups.
5. For each group, compare Part / Wire, Job, Shipment quantity, PO / Date, available In Process Data and Messages with the shipment records.
6. If a group is Blocked, read its message and ask QA or a System Manager to resolve the missing or inconsistent information. Do not substitute another job, wire lot or measurement to enable Generate.
7. Click Generate on the intended Ready group. Wait for the generated-file message and download.
8. Open the downloaded workbook. Confirm the customer form/family, part, job, wire shipment, quantity, purchase order, date and reported results against the intended shipment. Resolve discrepancies before using the cert.

Certificate file uploads are allowed for this role. They are inputs to the cert workflow, not permission to import or change SPC-Star setup. Certificate preparation does not itself release product or replace your organization's approval requirements. Failed or scrapped product is not made acceptable by generating a file. Do not infer a cert's data selection from a general Charts or Job Capability report.

## 7. Create Weld Pin certs

1. In Data > Cert, choose Weld Pin Cert.
2. Choose the approved Weld Pin request workbook and its matching Full-job Keyence CSV.
3. Click Preview Weld Pin Cert.
4. Compare every selected Box / Lot, Tote, Quantity, Keyence Set, Delta E result and Message with the request and measurement records.
5. Resolve any Blocked box with QA. Generation remains unavailable while a selected box is blocked; do not remove a required box simply to obtain a cert.
6. When the selected boxes are Ready, click Generate Weld Pin Cert. Wait for the generated-file message and download.
7. Open the workbook and check the customer/request information, selected boxes, lots, quantities and reported results before using it.

If files are rejected, read the error and obtain the correct source file. Do not alter a controlled shipment file or measurement to force the preview to pass.

## 8. Escalate problems and sign out

Record the environment/version, job, part, operation, phase, machine, inspection number, variable/sample and exact message when reporting a problem. Include the relevant cert input filenames for a cert problem. Do not include passwords.

Wait for report loads or certificate generation to finish. If there is no confirmation, check the saved/downloaded result before repeating the action. A browser refresh does not prove a download completed.

A routine server restart or refresh normally preserves a valid session. If Sign In Required appears, enter your own password in that prompt and retry the interrupted action after sign-in. The app does not automatically replay it. Click Sign Out when finished or handing over the station.

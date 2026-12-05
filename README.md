# SPC Star

Internal SPC platform for manufacturing inspection, drift detection, lock overrides, material traceability, job handoff notes, setup management, and QA exports.

Current software version: **1.4.10**. See [release notes](docs/update-1.4.10.md). Company databases, setup workbooks, source-sheet
exports, certificate templates and private audit fixtures are not distributed in
this repository. See [GitHub Data Boundary](docs/github-data-boundary.md).

## Current milestone

This repository currently contains a working local browser/tablet-first SPC application:

- Core domain models for users, roles, permissions, setup data, jobs, inspection measurements, job notes, alerts, overrides, material traceability, and exports.
- SQLite-backed local server database with JSON fallback/import for existing development data.
- Standard Excel/CSV setup import with row types for job data, materials, measured variables, and accept/reject attributes.
- Manual setup screens for parts, operations, persistent job data, materials, variables, attributes, sampling layout, measurements per sample, phase samples per section, and frequency.
- Machine setup screen for adding and maintaining the machine list operators choose from at job start.
- Machine workbook import using a sheet named `SPC-Star Machine Import` with `Machine ID` and `Description` columns.
- User management screens for operators, line techs, QA, admins, and System Manager access, including shift assignment, add/edit/delete, password reset, and last-admin/System Manager protection.
- Browser/tablet inspection console served by the API.
- Illustrated Operator, Line Tech and QA SOPs in English and Spanish on the sign-in screen. The QA guide covers read-only access and certificate creation; additional reference guides are available in the [SOP library](docs/sops/README.md).
- Login includes shift selection so an operator can choose the shift they are actually working. Current shifts are 1st Half Days, 1st Half Nights, 2nd Half Days, 2nd Half Nights, and 5 Day.
- Job, machine, part, operation, and inspection phase selection before entry. Current phases are Startup, Setup, In Process, Coil Change, Spool, and End of Spool.
- Persistent job tag storage for part-specific context fields that will be driven by inspection setup.
- Part-specific material requirements from setup/import, with lot entry on the inspection screen.
- Ordered inspection-item entry for measured variables and accept/reject attributes, with inactive phase items removed from the operator view.
- Accept/Reject inspection support with separate results for configured sections, while retaining the required physical sample quantities.
- Job capability and inspection Trend use saved readings across phases and machines for the same job, operation and variable.
- Cp/Cpk use within-inspection variation; Pp/Ppk use overall variation. Capability indices do not use global pass/fail thresholds.
- Trend charts distinguish normal, WATCH and failed measurements. Data charts support shared reporting filters.
- Rules are maintained globally in Setup > Rules. Legacy inspection-item rule overrides remain supported by the data model/import, but are not offered in variable setup.
- Western Electric, Nelson-style trend, CUSUM, EWMA, moving average trend, linear trend/slope, custom default, spec-limit-only, and no-automatic-rule options.
- Full lock enforcement for out-of-spec measured values and rejected attributes. Process drift is shown as a warning beside the inspection variable instead of locking the operator out.
- Signed-in operators can clear their own User Error without entering a password again. Assisting another user requires authorized credentials. Genuine Machine, Tooling or Material failures require authorized signoff and End Failed Inspection; those categories cannot clear a lock.
- Failed inspections permit an immediate repeat at the current counter. Quantity frequencies stack from the actual run's starting counter rather than zero. Each measured variable's next interval uses its actual completed inspection counter; checks not measured keep their own due points.
- Existing jobs retain their assigned part. Changing operation clears the phase selection until an applicable phase is chosen; it does not automatically select Setup.
- Box/Tote/Serial fields are whole-number inspection entries, required again for each applicable inspection. Persistent upstream job data and saved material lots are separate.
- Material lot change logging for job/resource traceability.
- Timestamped job notes retain their original authors. QA can review and respond in Admin > Notes; operators see replies in inspection-side Job History when it reloads.
- Data contains Ledger, Part Quality, Charts, Top Issues and certificate functions. The reporting tabs share Part, Job, Operation, Phase, Machine, Shift, Variable, From and To filters.
- Ledger includes completion details, failed readings and reasons, material history, authorized corrections and XLSX export with job notes and responses.
- Part Quality summarizes finalized inspections and variable-specific failures with phase, cause, action and notes.
- Top Issues counts out-of-spec and rejected-attribute events, not custom WATCH warnings or User Error corrections.
- Failed measurements are red; WATCH measurements are yellow in Ledger and its export.
- QA summary views and CSV export for one or more jobs, including mean, min, max, standard deviation, Cp, Cpk, Pp, and Ppk.
- Raw inspection, alert, material, and job history CSV exports, with operator shift stamped on new inspection and alert rows for shift-based reporting.
- Admin provides read-only Change History for saved changes and the restricted Archive function. QA can view Change History; QA - Read only cannot edit records. Data/configuration imports and database maintenance require System Manager access.
- Valid sessions survive routine restarts and browser refresh. Invalid sessions request sign-in over the existing screen, retaining current entries without automatically resubmitting them.
- USB keyboard-style measurement capture support for gauges/scales/calipers that enter values into focused fields, including value cleanup and Enter-to-next-field behavior.
- Web Serial text-gauge capture for USB devices that expose serial readings instead of acting like a keyboard.
- Offline-oriented setup snapshot and retry-safe sync contracts.
- Unit tests for the high-risk rules and calculations.
- Dependency-free smoke tests that can run even when NuGet package restore is unavailable.
- Minimal API shell exposing the current app workflows.

## Run tests

With the .NET 8 SDK available, run:

```powershell
dotnet test SPCStar.sln
```

Run browser-code regression tests with Node.js:

```powershell
node --test tests/SPCStar.Web.Tests/*.test.mjs
```

## Database

SPC-Star now defaults to a local SQLite database at `.appdata/spcstar.db`. If the database is empty and the older `.appdata/spcstar-data.json` file exists, the app imports that JSON data into SQLite on startup.

Useful environment variables:

- `SPCSTAR_DATABASE_PATH`: choose a different SQLite database file.
- `SPCSTAR_STORAGE_PROVIDER=json`: temporarily run against the older JSON file.
- `SPCSTAR_DATA_PATH`: choose a different JSON file path when using JSON storage.
- `SPCSTAR_ARCHIVE_PATH`: choose where archive files are written.
- `SPCSTAR_BACKUP_PATH`: choose where manual backup files are written.
- `SPCSTAR_QUARANTINE_PATH`: choose where suspect pre-clear/pre-restore database copies are written.

If NuGet is unavailable, run the dependency-free smoke tests:

```powershell
dotnet run --project tests/SPCStar.SmokeTests/SPCStar.SmokeTests.csproj
```

## Run API locally

```powershell
dotnet run --project src/SPCStar.Api/SPCStar.Api.csproj --urls "http://0.0.0.0:5000;http://0.0.0.0:5088"
```

Then check:

```powershell
http://localhost:5000/
http://localhost:5000/health
```

Example requests are in `docs/api-examples.http`.

## Standard Setup Import

The setup import is row-type based so one file can define the complete inspection plan for a part.

The in-app `Load Blank Template` button inserts headers only, with no sample part data. The import also supports the standardized Excel workbook sheet named `SPC-Star Import`.

The blank template uses readable columns grouped for manual entry. There is no `Section` column; SPC Star infers the row type from the column you fill in.

Primary readable columns:

`Part Number, Part Description, Product Group, Inspection Phase, Operation, Job Data Field, Material Name, Material Part Number, Material Description, Variable Name, Attribute Name, Required, Sort Order, Unit, Location, Inspection Method, Target, Lower Spec, Upper Spec, Lower Control, Upper Control, Drift Rule`

- Job data rows use `Job Data Field`, `Required`, and `Sort Order`.
- Material rows use `Material Name`, `Material Part Number`, `Material Description`, `Required`, and `Sort Order`.
- Use inspection-variable rows for Box/Tote/Serial identifiers that must be entered for each inspection. Use `Job Data Field` for persistent context such as an upstream job number, wire shipment or spool identifier. See [Sampling Workbook Fields](docs/sampling-workbook-fields.md) for section layouts and physical quantities.
- Bimetal lot, raw material lot, and other material lot traceability fields should be entered as Material rows, not Job Data rows. Use `Material Name`, `Material Part Number`, and `Material Description`; operators enter the actual lot number in the Materials section during inspection.
- Variable rows use `Variable Name`, `Operation`, `Unit`, `Location`, `Inspection Method`, `Target`, `Lower Spec`, `Upper Spec`, and sample/frequency columns. Legacy control-limit and drift-rule columns remain import-compatible; variable setup does not expose those controls.
- Attribute rows use `Attribute Name`, `Operation`, `Location`, `Inspection Method`, and sample/frequency columns.
- Universal inspection rows can use phase-specific columns such as `Startup Required`, `Startup Sample Size`, `Setup Required`, `Setup Sample Size`, `In Process Required`, `In Process Sample Size`, `CoilChange Required`, `CoilChange Sample Size`, `Spool Required`, `Spool Sample Size`, `End of Spool Required`, and `End of Spool Sample Size`.
- Quantity-based phases can also use optional `First Due` columns, such as `In Process First Due`. `Frequency` means the repeat interval. `First Due` is only needed when the first inspection happens at a different count than the repeat interval, for example first due at 5000 parts and then every 10000 parts after that.
- `Attribute/Variable`, `Tool Used`, `ParameterSeq`, and other standardized inspection-sheet conversion headers are accepted for bulk import workflows.

The importer also accepts the older technical column names for compatibility.

Initial endpoints include:

- `GET /health`
- `POST /auth/login`
- `GET /auth/me`
- `POST /setup/import-csv`
- `GET /setup/users`
- `POST /setup/users/import-xlsx`
- `GET /setup/resources`
- `GET /setup/roles`
- `GET /setup/settings`
- `POST /setup/settings`
- `POST /setup/users`
- `POST /setup/resources`
- `POST /setup/resources/import-xlsx`
- `DELETE /setup/users/{userName}`
- `DELETE /setup/resources/{resourceId}`
- `POST /setup/inspection-plans`
- `POST /setup/job-data-fields`
- `POST /setup/material-fields`
- `GET /setup/parts`
- `GET /setup/inspection-plans`
- `GET /sync/setup-snapshot`
- `POST /inspections/measurements`
- `POST /material-changes`
- `GET /jobs/{jobNum}/tags`
- `POST /jobs/{jobNum}/tags`
- `GET /jobs/{jobNum}/notes`
- `GET /jobs/{jobNum}/history`
- `POST /jobs/{jobNum}/notes`
- `POST /alerts/{alertId}/override`
- `POST /inspection-frequency/evaluate`
- `GET /work-context`
- `POST /charts/data`
- `POST /qa/summary`
- `POST /qa/summary.csv`
- `GET /qa/jobs/{jobNum}/variable-means`
- `GET /qa/jobs/{jobNum}/variable-means.csv`
- `GET /qa/job-variable-means`
- `GET /qa/job-variable-means.csv`
- `GET /review/part`
- `GET /review/job`
- `PATCH /review/measurements/{measurementId}`
- `POST /exports/inspection-data.csv`
- `GET /exports/jobs/{jobNum}/inspection-history.csv`
- `POST /exports/drift-alerts.csv`
- `POST /exports/material-changes.csv`
- `POST /history/top-issues`
- `POST /setup/backups/manual`
- `GET /setup/backups/files/{fileName}`
- `POST /setup/database/clear-history`
- `POST /setup/database/restore-latest`
- `POST /setup/archive/preview`
- `POST /setup/archive`
- `GET /setup/archive/files/{fileName}`
- `POST /sync/offline-changes`
- `GET /alerts/active`

The API also serves the browser/tablet inspection UI at `/`.

## Deploy On Local Network

For the fastest internal testing rollout, install SPC-Star on one Windows server and let operators open it through a browser from shop-floor computers.

Server install from the project folder:

```powershell
.\deploy\install-server.ps1
```

Server update after pulling newer code:

```powershell
.\deploy\update-server.ps1
```

Backup current local data:

```powershell
.\deploy\backup-data.ps1
```

The default server URL is:

```text
http://SERVER-NAME:5000/
```

The scripts publish the app to `C:\Program Files\SPCstar\app`, store data at `C:\Program Files\SPCstar\data\spcstar.db`, keep archive files at `C:\Program Files\SPCstar\data\archives`, keep backups in `C:\Program Files\SPCstar\backups`, run SPC-Star as the `SPC-Star` Windows Service, and create the `SPC-Star Daily Backup` scheduled task.

See `deploy/README.md` for the deployment workflow and `deploy/IT-SERVER-REFERENCE.md` for the IT handoff covering the Windows Service, backups, restore, archive folders, and health checks.

For the pilot server, SPC-Star runs through the `SPC-Star` Windows Service. Do not keep the app alive by leaving an Administrator PowerShell window open, and do not route the normal pilot install through IIS. See `deploy/IT-SERVER-REFERENCE.md`.

The API seeds one protected system manager account when the database is empty:

- User `Archon`
- Password `archon`
- Role `GOD` / System Manager permission level

There are no seeded operator, line tech, QA, or admin demo users in the production seed.

## Backup And Restore

SPC-Star supports database backups from the server script and from the browser UI.

Backup locations:

- Local development manual backups: `.appdata/backups`
- Server manual/script backups: `C:\Program Files\SPCstar\backups`
- Suspect pre-restore database copies should be stored separately in `C:\Program Files\SPCstar\quarantine`

Backup file naming uses the format `MMDDYY Backup HHMM.db`, for example `081226 Backup 1430.db`. Backups do not overwrite the existing backup file. If two backups are created in the same minute, SPC-Star appends seconds to keep the file unique.

Manual backup workflow:

1. Open `Admin > Archive` as a System Manager.
2. Use the `Database Backup` section.
3. Enter your System Manager credentials.
4. Click `Create Backup`.

The manual backup button creates a full SQLite database backup and provides the backup path and a download link.

Server backup script:

```powershell
.\deploy\backup-data.ps1
```

Server installs also create a daily scheduled backup task named `SPC-Star Daily Backup`. The default backup time is `2:00 AM`; pass `-BackupTime "HH:mm"` to `install-server.ps1` or `update-server.ps1` to choose a different time.

Restore approach:

1. Open `Admin > Archive` as a System Manager.
2. Use `Database Test / Restore`.
3. Enter your System Manager credentials.
4. Type `RESTORE`.
5. Click `Restore Latest Backup`.

SPC-Star restores the newest `.db` file from the backup folder and first saves the current database into quarantine using `MMDDYY Quarantine HHMM.db`.

Restore testing:

1. Create a manual backup first.
2. In `Database Test / Restore`, type `CLEAR HISTORY DATA`.
3. Click `Clear History Data`.
4. Verify users, machines, parts, inspections, rules, and setup data remain, while jobs/history/measurements/locks/notes/material changes are cleared.
5. Type `RESTORE`.
6. Click `Restore Latest Backup`.
7. Verify the cleared history data is restored from the newest backup.

## Archive Process

SPC-Star includes a System Manager-only `Admin > Archive` tab for long-term record retention and live database cleanup.

Archive workflow:

1. Open `Admin > Archive`.
2. Select a cutoff date. Records before that date are eligible for archive.
3. Click `Preview Archive` to review the record counts.
4. Enter your System Manager credentials.
5. Type `ARCHIVE` to confirm.
6. Click `Create Archive`.

The archive process writes a JSON file first, then removes matching records from the live database only after the file is created successfully. Archive files are stored in `.appdata/archives` for local development. Server installs write archive files to `C:\Program Files\SPCstar\data\archives` through `SPCSTAR_ARCHIVE_PATH`. The UI also provides a download link after the archive is created.

Archived historical record types:

- Inspection measurements
- Measurement edit audit records
- Job notes
- Inspection phase completion records
- Job data tag updates
- Process locks / alerts
- Drift rule violations
- Lock clear / override records
- Material lot change records

Archive does not remove setup master data. Parts, inspection plans, users, roles, machines, rules, specifications, and control limits stay in the live system.

Archive is blocked if active locks exist before the selected cutoff date. Those locks must be reviewed and cleared before the data can be archived.

## Current Data / Import Status

- Excel setup import is now supported. Upload workbooks with a sheet named `SPC-Star Import`; CSV import remains available as a fallback.
- User permissions workbook import is supported with a sheet named `SPC-Star User Import`. Columns include `UserName`, `TemporaryPassword`, `Role`, optional `Shift`, and one product-group access column per product group.
- Machine workbook import is supported with a sheet named `SPC-Star Machine Import`.
- Company configuration and operating records belong to each installed instance, not this source repository. A GitHub checkout does not reproduce an existing installation's parts, inspection plans, users, machines or history.

## Current Gaps / Next Work

- Continue production-floor pilot testing and collect feedback for the next update.
- Use the established packaged `UPDATE-SPCSTAR.ps1`: back up the current application/database/sessions, replace application files, import the bundled approved workbook while stopped, restart the Windows Service and verify `/health`. Preserve users, passwords, permissions, machines and operating history. Do not manually import the workbook again.
- Continue validating loaded inspection plans against source sheets when new part feedback is found.
- Production database backup/restore drill and internal user/session hardening.
- Fully relational EF Core/SQL Server storage if the pilot requires a separate database engine.
- Full offline queue UI with conflict handling.
- The previously accepted completed-reading retry/edit-audit limitation remains deferred; see the current release notes.
- WebHID/custom binary device profiles once the actual gauge models and report formats are known.
- Deeper History search/refinement for cross-job note text, machine issue trends, material event trends, full shift-based report cards, MES/OEE correlation, and saved QA report views.



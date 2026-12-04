# Sampling Workbook Fields

The parts/inspections workbook uses the same sampling configuration as variable setup.

| Field | Meaning |
| --- | --- |
| Sample Layout | `Standard`, `FrontBack`, or `LowerUpper` |
| Measurements Per Sample | Readings taken on each physical piece; one for Accept/Reject |
| `<phase> Samples Per Section` | Physical pieces in each section for that phase |
| `<phase> Physical Sample Size` | Total physical pieces across all sections |
| `<phase> Sample Size` | Total readings for measured variables; one for Accept/Reject |

Standard has one section. Front/Back and Upper/Lower each have two sections.
Measured reading count equals samples per section times sections times measurements per sample.
Accept/Reject records one result per section, independently of the number of physical pieces checked.

When the new sampling fields are supplied, all required phases must supply samples per section.
The importer rejects incomplete settings or conflicting reading/physical counts before applying changes.
Layout and measurements per sample must agree across phases of the same variable.

Older workbooks can omit the new fields and retain the existing legacy import behavior.
Existing sample-size columns have not been reinterpreted.

Setup exports include layout, measurements per sample, phase samples per section,
physical quantities, and exact phase-specific specification limits. Retired variables
without an active inspection plan are excluded from setup exports; their saved history
is not deleted.

Workbook maintenance continues to use the established stopped-server import procedure.

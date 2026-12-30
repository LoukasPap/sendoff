# Frontend structure

The frontend lives in `frontend/src`. Files are grouped by what they are for, in layers.
Each layer may import from the layers above it in this table, never from the ones below.
`domain/` and `lib/` are the base together: they may use each other, and nothing else.

| Folder | What goes here | May import |
| --- | --- | --- |
| `domain/` | Types and rules of the app, with no React: `types`, `statusHistory`, `filters`, `validation`, `salary`, `autofill`, `boardSettings` | `lib/` |
| `lib/` | Small helpers: `dates`, `focus`, `focusTrap`, `format`, `ids` | `domain/` types only |
| `data/` | Demo and seed data | `domain/`, `lib/` |
| `api/` | Talking to the backend, plus the local and mock versions of it | `domain/`, `lib/`, `data/` |
| `state/` | App-wide React state: the screen-reader announcer, the theme, the salary period (shown per year or month), the viewport (desktop, tablet or mobile) | `domain/`, `lib/` |
| `ui/` | Generic building blocks with no app knowledge: `Icon`, `Modal`, `BottomDrawer`, `ConfirmDialog`, `DatePickerModal`, `SegmentedControl`, `Tip` (with the `useCursorTip` and `useAnchoredTip` hooks) | `domain/`, `lib/`, `state/` |
| `shell/` | The page frame around the features: `Header`, `GuestImportDialog` | everything above, not `features/` |
| `features/<name>/` | One part of the app: its components, hooks and styles | everything above |
| `App.tsx`, `main.tsx` | Wiring the features into the page | everything |

## The import rule

- A lower layer never imports a higher one. `domain/` and `lib/` never import from `api/`,
  `state/`, `ui/`, `shell/` or `features/`.
- `ui/` never imports `features/`. If a building block needs app data, it takes it as props.
- Features do not import each other, with one exception: `features/applications` uses
  `features/status-history` (the table opens the history panel). `status-history` never imports
  `applications`.

## Features

### `features/applications/`

The applications list, in one of three layouts. `App.tsx` picks one by viewport: the table on
desktop, the stacked list on tablet, the cards and drawers on mobile.

| File | Role |
| --- | --- |
| `ApplicationsTable.tsx` | Desktop: the table with header, rows and footer |
| `ApplicationRow.tsx` | One table row: its cells, the status trigger and the row menu |
| `StackedApplications.tsx`, `StackedRow.tsx` | Tablet: one list item per application, the add form as a card above the list |
| `MobileApplications.tsx` | Mobile: one card per application; details and editing open in bottom drawers |
| `ApplicationDetailsDrawer.tsx` | Mobile: the details drawer, with the latest status and the full history on request |
| `ApplicationFormDrawer.tsx` | Mobile: the add and edit form drawer. Editing includes the status history, saved with the fields |
| `ApplicationForm.tsx`, `FormTextField.tsx` | The add and edit form fields, shared by the tablet card and the mobile drawer |
| `useRowControls.ts`, `RowExtras.tsx` | Shared by desktop and tablet: cell editing, the open history, the row menu, and the history panel and confirm dialogs under the rows |
| `EditableCell.tsx`, `InlineEditor.tsx`, `SaveFeedback.tsx`, `DateAppliedNote.tsx` | Editing one cell |
| `SalaryRangeInputs.tsx`, `SalaryRangeEditor.tsx` | The salary is a minimum and an optional maximum. The inputs are shared by the add row, the add and edit form and the cell editor, which edits both ends of one cell |
| `RecruiterEditor.tsx` | The recruiter cell: the name and the email, edited and saved together |
| `SalaryPeriodSwitch.tsx` | Shows salaries per year or month: in the toolbar, and in Board settings on mobile |
| `FloatingError.tsx` | An error message drawn on the page under an input, so it holds no space and the table can't clip it. Used by the add row and the salary editors |
| `DraftRow.tsx` | Desktop: the row for adding a new application |
| `RowActions.tsx` | The ⋯ menu on each row: open, add or edit the job link, archive, delete |
| `JobLinkDialog.tsx` | Adds, changes or removes the link to the job posting |
| `StaleWarning.tsx` | The warning on an open application whose status hasn't changed for the reminder period |
| `BoardSettingsDialog.tsx` | Which optional columns show, and the reminder period |
| `useBoardSettings.ts` | Loads and saves the board settings through the API (the account when signed in, this browser for guests) |
| `useMovedRows.ts`, `MovedNote.tsx` | Keeps a row whose status left the open status tab, greyed out with "Moved to …", until the filter changes |
| `TableStates.tsx` | Loading, error, empty and no-results states |
| `useAutofill.ts`, `AutofillPopover.tsx` | Fill from link: the popover that takes a job link or description |
| `useAutofillQueue.ts`, `AutofillRows.tsx` | The unsaved rows: the line of requests, kept in this browser until reviewed or dismissed |
| `useNewApplication.ts` | The one open new application form, empty or reviewing an autofill row |
| `AiMark.tsx` | The sparkle on a field the AI filled, in the review form |
| `MobileAddButton.tsx` | Mobile: the floating add button, with manual and autofill choices |
| `Toolbar.tsx` | Search, status filter and the board settings button |
| `useApplications.ts` | The store: loading, saving and pending edits |
| `useCellEditing.ts` | Which cell is being edited, and saving or dropping what was typed |
| `useHistoryView.ts` | Which status history is open or closing, and the discard question |

### `features/status-history/`

The status history: a panel under a row on desktop and tablet, a section of the edit drawer on
mobile.

| File | Role |
| --- | --- |
| `StatusHistoryPanel.tsx` | The panel under a row: head with Cancel and Save, then the steps |
| `StatusHistorySteps.tsx` | The editable steps, add menu and date picker, shared by the panel and the mobile edit drawer |
| `StatusHistoryTrigger.tsx` | The status cell button that opens the panel |
| `StepCard.tsx` | One step: status, date, edit and delete |
| `StepConnector.tsx` | The line between steps (insert button, days between) and the add button at the end |
| `useHistoryDraft.ts` | The unsaved copy of the history, and saving it |
| `StatusSelect.tsx`, `StatusBadge.tsx` | Picking and showing a status |

## Where a new file goes

1. A type or rule with no React → `domain/`.
2. A helper that knows nothing about applications → `lib/`.
3. A component any feature could use, with no app data → `ui/`.
4. Anything that belongs to one part of the app → that feature's folder. A new part of the app
   gets a new `features/<name>/` folder.
5. Keep a component's CSS module next to it, with the same name.
6. When a component file grows past about 250 lines, move its state into a `useX.ts` hook or
   split out a child component in the same folder.

Component files may export only components (the `react(only-export-components)` lint rule).
Types are fine. Put shared functions in a `.ts` file instead.

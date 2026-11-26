# Frontend structure

The frontend lives in `frontend/src`. Files are grouped by what they are for, in layers.
Each layer may import from the layers above it in this table, never from the ones below.
`domain/` and `lib/` are the base together: they may use each other, and nothing else.

| Folder | What goes here | May import |
| --- | --- | --- |
| `domain/` | Types and rules of the app, with no React: `types`, `statusHistory`, `filters`, `validation` | `lib/` |
| `lib/` | Small helpers: `dates`, `focus`, `format`, `ids` | `domain/` types only |
| `data/` | Demo and seed data | `domain/`, `lib/` |
| `api/` | Talking to the backend, plus the local and mock versions of it | `domain/`, `lib/`, `data/` |
| `state/` | App-wide React context: the screen-reader announcer, the theme | `domain/`, `lib/` |
| `ui/` | Generic building blocks with no app knowledge: `Icon`, `Modal`, `ConfirmDialog`, `DatePickerModal` | `domain/`, `lib/`, `state/` |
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

The applications table.

| File | Role |
| --- | --- |
| `ApplicationsTable.tsx` | The table: header, rows, footer, row actions and the confirm dialogs |
| `ApplicationRow.tsx` | One row: its cells, the status trigger and the row menu |
| `EditableCell.tsx`, `InlineEditor.tsx`, `NotesEditor.tsx`, `SaveFeedback.tsx`, `DateAppliedNote.tsx` | Editing one cell |
| `DraftRow.tsx` | The row for adding a new application |
| `RowActions.tsx` | The ⋯ menu on each row |
| `TableStates.tsx` | Loading, error, empty and no-results states |
| `Toolbar.tsx` | Search, status filter and the add button |
| `useApplications.ts` | The store: loading, saving and pending edits |
| `useCellEditing.ts` | Which cell is being edited, and saving or dropping what was typed |
| `useHistoryView.ts` | Which status history is open or closing, and the discard question |

### `features/status-history/`

The status history panel under a row.

| File | Role |
| --- | --- |
| `StatusHistoryPanel.tsx` | The panel: head, list of steps, add menu, date picker |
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

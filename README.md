# sendoff

A job-application tracker. Right now only the **frontend** exists, in `frontend/`: React 19 + TypeScript + Vite, with an in-memory mock API standing in for the backend that will come later.

## Run it

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build
npm run lint       # oxlint
```

## What it does

- Add an application with an in-table draft row (validation, Enter to add, Esc to cancel, confirm before discarding a dirty draft).
- Edit any cell in place: Enter saves, Esc cancels, Tab / Shift+Tab saves and moves to the neighbouring cell.
- Notes open in a floating editor (click, double-click or keyboard activation) that sits above the neighbouring rows, so the table never shifts. Text is centred; Enter adds a line, Ctrl/Cmd+Enter saves, clicking away saves, Esc discards.
- Status is a listbox popover; the applied date opens a keyboard-navigable calendar dialog.
- Search by role or company, filter by status tab, toggle date sort.
- While a cell edit is being saved, a single "Saving…" indicator shows in the toolbar, left of "Salaries in EUR / year". Failed saves stay on the cell with Retry / Discard.
- Each saved row has a ⋮ menu with **Archive** and **Delete** (delete asks for confirmation). Both act on the whole record, only one menu is open at a time, counts change only once the request succeeds, and a failure keeps the record and shows an error with Retry. Archived records are hidden from the table; archiving is separate from Status. Unsaved draft rows have no menu.
- Light and dark theme (persisted in `localStorage`, applied before first paint).
- Empty, loading, load-error and no-results states; screen-reader announcements for saves, filters and errors.

## Mock API scenarios

Add `?scenario=` to the URL to exercise states:

| Query | Effect |
| --- | --- |
| `?scenario=empty` | No applications |
| `?scenario=loading` | Load never finishes |
| `?scenario=load-error` | First load fails; Retry succeeds |
| `?scenario=save-error` | First save, archive or delete of each record fails; Retry succeeds |

## Structure

Everything below lives in `frontend/`.

```
src/
  api/mockApi.ts        async in-memory API (swap for real fetch calls later)
  data/seed.ts          sample applications
  state/                useApplications store, theme, live-region announcer
  lib/                  dates, formatting, validation, filtering, focus helpers
  components/           UI (each with a CSS module)
  assets/icons/         light/ and dark/ SVG sets from the Figma file
  index.css             design tokens (light + dark) and global styles
```

Design source: the "Application tracker" Figma file. The accent is mint (`#84E6C3`, with `#123D31` on top of it and `#167454` for accent text on light backgrounds). Dark-mode colours for the draft row, error and hover states are not in the file and were chosen to match the palette.

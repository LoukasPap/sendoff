# Salary range

An application's salary is a single value or a range. `salary` stays what it was and is the
single value, or the low end of a range. A new field, `salaryMax`, is the high end. This page is
the contract for the UI.

## Shape

Every application the API returns has both fields:

| Field       | Meaning                                                           |
| ----------- | ----------------------------------------------------------------- |
| `salary`    | `number \| null`: the salary, or the low end of a range           |
| `salaryMax` | `number \| null`: the high end. `null` means a single value       |

So `{ salary: 60000, salaryMax: null }` is "60,000" and `{ salary: 60000, salaryMax: 80000 }` is
"60,000 – 80,000". Applications saved before ranges read as `salaryMax: null`.

## Rules

- Both are non-negative numbers (or `null`).
- `salaryMax` needs a `salary`: no maximum without a minimum.
- `salaryMax` is not below `salary`. Equal is allowed (the same as a single value).
- A violation is a `400` with `issues: [{ path: 'salaryMax', message }]`:
  - `Enter a salary before its maximum.`
  - `The maximum can’t be below the salary.`
  - `Salary can’t be negative.`

## Writing

- **Create** (`POST /applications`) and **import**: `salaryMax` is optional. Left out, it is `null`.
- **Update** (`PATCH /applications/:id`): send either field, or both.
  - Sending one end is checked against the stored other end. `{ salaryMax: 90000 }` on a row with
    `salary: 60000` makes a range; `{ salary: 95000 }` on a row with `salaryMax: 90000` is a `400`.
  - `{ salaryMax: null }` turns a range back into a single value.
  - `{ salary: null }` clears the salary **and** the maximum.
  - A `400` changes nothing.
- To change the whole range at once, send both in one request. The pair is then checked as sent.

## Events

`application.created` and `application.updated` carry `salaryMax` like any other field (an update
lists it only when it changed). Rows saved before ranges are read as `salaryMax: null`, so adding a
maximum is the only change those events show.

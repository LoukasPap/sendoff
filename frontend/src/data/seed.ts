import { withDerived } from '../domain/statusHistory'
import type { Application, Status, StatusStep } from '../domain/types'

/** A history from `[status, date]` pairs, with ids made from the application's id. */
function history(appId: string, steps: [Status, string | null][]): StatusStep[] {
  return steps.map(([status, date], index) => ({ id: `${appId}-step-${index + 1}`, status, date }))
}

export const seedApplications = (): Application[] => [
  {
    id: 'app-1',
    role: 'Product Designer',
    company: 'Notion',
    salary: 145000,
    salaryMax: null,
    foundAt: 'Company website',
    notes: 'Portfolio and cover letter submitted.',
    url: 'https://www.notion.so/careers',
    statusHistory: history('app-1', [['Applied', '2026-10-27']]),
    archived: false,
  },
  {
    id: 'app-2',
    role: 'Senior Product Designer',
    company: 'Figma',
    salary: 170000,
    salaryMax: 190000,
    foundAt: 'Referral',
    notes: 'Portfolio review with Maya on Oct 30.',
    statusHistory: history('app-2', [
      ['Applied', '2026-10-24'],
      ['Interview', '2026-10-30'],
    ]),
    archived: false,
  },
  {
    id: 'app-3',
    role: 'Design Engineer',
    company: 'Vercel',
    salary: 160000,
    salaryMax: null,
    foundAt: 'LinkedIn',
    notes: 'Emphasized React and prototyping work.',
    statusHistory: history('app-3', [['Applied', '2026-10-23']]),
    archived: false,
  },
  {
    id: 'app-4',
    role: 'Product Designer',
    company: 'Ramp',
    salary: 155000,
    salaryMax: 165000,
    foundAt: 'Wellfound',
    notes: 'Review offer; respond by Nov 2.',
    statusHistory: history('app-4', [
      ['Applied', '2026-10-20'],
      ['Interview', '2026-10-24'],
      ['Interview', '2026-10-28'],
      ['Offer', '2026-10-31'],
    ]),
    archived: false,
  },
  {
    id: 'app-5',
    role: 'UX Designer',
    company: 'Spotify',
    salary: 135000,
    salaryMax: null,
    foundAt: 'Company website',
    notes: 'Team moved ahead with another candidate.',
    statusHistory: history('app-5', [
      ['Applied', '2026-10-19'],
      ['Interview', '2026-10-22'],
      ['Rejected', '2026-10-29'],
    ]),
    archived: false,
  },
  {
    id: 'app-6',
    role: 'Senior Product Designer',
    company: 'Stripe',
    salary: 175000,
    salaryMax: null,
    foundAt: 'Referral',
    notes: 'Prepare a payments case study.',
    statusHistory: history('app-6', [
      ['Applied', '2026-10-16'],
      ['Interview', '2026-10-21'],
    ]),
    archived: false,
  },
  {
    id: 'app-7',
    role: 'Product Designer',
    company: 'Webflow',
    salary: 140000,
    salaryMax: null,
    foundAt: 'LinkedIn',
    notes: 'Interested in the core editor team.',
    statusHistory: history('app-7', [
      ['Applied', '2026-10-14'],
      ['Interview', '2026-10-18'],
      ['Offer', '2026-10-22'],
      ['Negotiation', null],
      ['Offer', '2026-10-25'],
      ['Accepted', '2026-10-27'],
    ]),
    archived: false,
  },
  {
    id: 'app-8',
    role: 'Interaction Designer',
    company: 'Dropbox',
    salary: 150000,
    salaryMax: null,
    foundAt: 'Company website',
    notes: 'Keep in touch for future openings.',
    statusHistory: history('app-8', [
      ['Applied', '2026-10-12'],
      ['Rejected', '2026-10-09'],
    ]),
    archived: false,
  },
].map((app) => withDerived(app))

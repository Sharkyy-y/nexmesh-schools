# Nexmesh Skools

A multi-school management platform with separate experiences for administrators, teachers, students, and parents.

## Product areas

- **Administration:** students, teachers, parents, account credentials, grades, attendance, conduct, announcements, fees, timetable, and school calendar.
- **Teacher portal:** assigned students and subjects, grades, attendance, assignments, conduct, announcements, duty, timetable, messages, and profile.
- **Student portal:** timetable, assignments, grades, attendance, announcements, conduct, calendar, and profile.
- **Parent portal:** linked children, academic progress, attendance, assignments, conduct, announcements, teacher directory, communication, and family-centre features.

## Technology

- Static HTML, CSS, and browser JavaScript.
- Supabase Auth and Postgres for identity and application data.
- Supabase Row Level Security (RLS) for role-based and school-level data access.
- Supabase Edge Functions for privileged account-management workflows.
- GitHub Pages for static hosting.

## Repository layout

```text
/
├── *.html                 Portal and landing pages
├── css/
│   ├── style.css
│   ├── dashboard.css
│   ├── mobile-dashboard.css
│   ├── login.css
│   └── calendar.css
├── js/
│   ├── main.js             Shared application logic
│   ├── admin-parents.js
│   ├── calendar-page.js
│   └── parent-*.js         Parent authentication and password flows
├── supabase/
│   ├── functions/          Deployed Edge Function source
│   └── migrations/         Versioned database and policy changes
└── .github/workflows/      JavaScript and Deno validation
```

## Development

1. Clone this repository.
2. Open the project with a local static web server (for example, VS Code Live Server).
3. Use the configured Supabase project and a test account for the role you are testing.
4. Test changes with separate admin, teacher, student, and parent accounts.
5. Verify both desktop and mobile layouts before publishing.

Do not use production student or parent accounts for destructive tests.

## Security requirements

- Never place a Supabase service-role key, secret key, password-vault key, or other server secret in browser code or this repository.
- The browser may use only the Supabase publishable/anon key. All privileged account operations must remain server-side.
- Keep RLS enabled on every exposed data table.
- Every school-owned record must be constrained to the authenticated user's school. Do not remove the restrictive school-isolation policies to make a query succeed.
- Check role and active-account status on the server for privileged Edge Function operations; browser-side role checks are not authorization.
- Keep password-vault encryption keys in Edge Function secrets only.
- Do not log passwords, access tokens, recovery codes, or decrypted credentials.
- Review any new view, RPC function, trigger, or `SECURITY DEFINER` function for privilege escalation and cross-school access.
- Use test data when validating account creation, password resets, and school separation.

## Database change management

The repository now contains the initial versioned migration history under `supabase/migrations`. Every future schema, policy, index, function, and trigger change must be added as a reviewed migration and applied through the Supabase migration workflow. Keep deployed Edge Function source under `supabase/functions/<function-name>/index.ts` and ensure it matches the deployed function. Never make undocumented manual production changes.

## Release checklist

- [ ] Browser JavaScript syntax checks pass.
- [ ] Supabase Edge Functions pass Deno type checks.
- [ ] All portal pages load without console errors.
- [ ] Admin, teacher, student, and parent role access is verified.
- [ ] A user from one school cannot read or change another school's records.
- [ ] Account deactivation blocks access and privileged operations.
- [ ] Create, edit, and delete workflows are tested with appropriate roles.
- [ ] Empty states, loading states, and error states are understandable.
- [ ] Keyboard navigation, form labels, focus states, and contrast are checked.
- [ ] Mobile layouts are checked at narrow phone widths and tablet widths.
- [ ] Database migration history matches the live Supabase migration list.
- [ ] Production Edge Functions and their source are version-controlled and deployed deliberately.

# BuildSphere API

Node.js (TypeScript, Express 5) and PostgreSQL. It serves the ERP, contractor, supplier, client and super admin portals and the site app.

## Start

You need Node.js 22 or newer and PostgreSQL 14 or newer.

```
npm install
cp .env.example .env        # set the two database addresses and JWT_SECRET
createdb buildsphere
npm run db:migrate          # creates the tables and the API's own database login
npm run db:seed             # optional: sample companies, for development only
npm run dev                 # http://localhost:4000
```

`db:seed` prints the sample accounts and their password. Sign in with `POST /api/v1/auth/login` and `{"identifier": "nikhil@example.com", "password": "..."}`.

The full list of addresses and fields is at `http://localhost:4000/openapi.json`. You can import it into Postman or Swagger UI.

## How it works

- **126 record types** share the same addresses: `GET /projects`, `POST /projects`, `GET`, `PATCH` and `DELETE /projects/:id`, plus `/steps`, `/history`, `/comments` and `/files` on each record. They are defined in `src/registry/resources.ts` with the same field names as the web portals.
- **Statuses** change only through `POST /:type/:id/steps` with `{"to": "Approved", "reason": "..."}`. Each record lists the steps it can take next.
- **Business rules** are in `src/services`: buying, stock, contractor bills, accounts, attendance, phone sync, approvals.
- **Late invoices and expiring documents** are worked out from today's date.

### Who can see what

- Every query runs with the person's company, portal and projects set in PostgreSQL. Row-level security then limits the rows, so a mistake in the API code should not show another company's data.
- The API's database login does not own the tables and cannot switch this off.
- Contractors and suppliers have one account that works with every builder that adds them. The business registers once with `POST /auth/register`. Each builder then connects its own contractor or supplier record with `POST /contractors/:id/login` or `POST /suppliers/:id/login` and `{"identifier": "their mobile number or email"}`. `DELETE` on the same address disconnects it. Ordering from a supplier's quotation also connects it.
- The platform team cannot open a company's projects, money or documents.

### Rules PostgreSQL itself enforces

- Journal entries must balance, and must fall in an open period.
- Journals, the stock ledger, cost entries, approvals and the audit log cannot be edited or deleted.
- Stock cannot go below zero.
- Approved attendance changes only through an approved correction.
- A quotation can become only one purchase order.

## Phone entries

`POST /sync` turns what the site app saved into real records: attendance, corrections, issues, incidents, material requests, material used, goods receipts, daily reports, task progress, measurements, inspections, safety checks, equipment logs, leave and photos. An entry that breaks a rule is kept with the reason, so the phone can show it. Sending an entry twice changes nothing.

## After you change a record type

Edit `src/registry/resources.ts`, add a migration for the table, then run `npm run web:schema` to update the web portals.

## Settings a company can change

`PUT /settings/:key` with `{"value": ...}`:

| Key | Value | Default |
|---|---|---|
| `tax` | `{"gst": 18, "tds": 2}` | Example rates. Confirm them with a tax adviser. |
| `budgetCheck` | `"warn"` or `"block"` | `"warn"` |
| `allowSelfApproval` | `true` or `false` | `false` |
| `postingAccounts` | Account codes for automatic postings | The standard chart |

## Tests

```
TEST_OWNER_URL=postgres://postgres:postgres@localhost:5432/postgres npm test
```

The tests create their own database, run the whole API against it and remove it.

## Vercel

`vercel.json` and `api/index.ts` are ready. `"framework": null` must stay: without it Vercel looks for the API in `public` and the build fails. After deploying, open `/health`: it should show `{"status":"ok"}`. If something is missing, it says what, for example that `DATABASE_URL` is not set.

1. Create a PostgreSQL database and run `npm run db:migrate` from your computer.
2. Set `DATABASE_URL`, `JWT_SECRET`, `ALLOWED_ORIGINS` and `TRUST_PROXY=true` in Vercel. Do not set `MIGRATION_DATABASE_URL` there.
3. Behind the web portals' `/api` rewrite, the API may see one shared address for many people. Check that the `X-Forwarded-For` header reaches it, because sign-in limits count tries per address.
4. Use your provider's pooled address for `DATABASE_URL` and set `DB_POOL=2`.

Files are stored in PostgreSQL, up to 4 MB each, because Vercel refuses larger requests.

## Not connected yet

- **SMS, email and push.** Codes and invitations are saved in the `outbox` table. In development they are also printed in the log. Connect a provider before real use, or people cannot receive codes.
- **Payment gateway, GST and e-invoice services, maps, cameras and AI models.** Their records exist, but nothing outside is called.
- **Payroll.** Runs and wage slips are stored but not calculated from attendance.
- **Reminders on a timer**, such as approval escalation after 24 hours.

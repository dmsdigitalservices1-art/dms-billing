# DMS Billing Website (Vercel-ready)

Standalone single-file billing website for **DMS — Digital Marketing Service & Academy**.
Black + gold `#FFB000` + orange `#FF6A00`, English UI, mobile / tablet / laptop friendly.

## Files

- `index.html` — the complete app (opening animation, dashboard, bills, invoice PDF, Excel backup/restore)
- `vercel.json` — Vercel static-site settings (no build step needed)

## Features

- Dynamic opening: D (white) from left, M (orange) from top, S (white) from right join as DMS over a glowing orange cross/X, letters keep moving, services/platforms scattered floating (not rows), Skip + Replay, ~6.5 seconds
- Dashboard: today income, this-month income, pending balance, total bills, recent bills
- Create bill: customer, phone, service rows (qty × amount, no preset prices), discount, amount paid, Cash/UPI/Card/Bank, date, notes
- Partial payments keep the exact balance pending; collect the balance later from Bill History
- Bill history with search and Fully Paid / Pending filter, edit and delete
- DMS invoice with **Download PDF** and **Send PDF to Customer** (phone share sheet with the PDF attached where supported; otherwise PDF downloads and WhatsApp opens to the customer number to attach it)
- **Excel backend:** Download Excel Backup (.xlsx with `Bills`, `Items`, `Payments` sheets) and Import/Restore from Excel

## Important: where data lives

Bills are saved in the browser on the device being used (`localStorage`).
There is **no shared backend**, so bills created on the phone do not automatically
appear on the laptop. Use the Excel backup to move/restore data between devices,
and download a backup regularly. Anyone who can open the site on that device can
see the bills stored in that browser — there is no login in this version.

Excel and PDF generation load libraries from a CDN (SheetJS, jsPDF), so those two
actions need internet. Core billing works without them and shows a clear error
message if a library cannot load.

## Deploy on Vercel (free)

No build command, no framework, no environment variables.

Option A — GitHub (recommended, auto-deploys on every push):

1. Create a new GitHub repository, e.g. `dms-billing`.
2. Upload `index.html`, `vercel.json`, and this `README.md` to the repo root
   (GitHub web: **Add file → Upload files**).
3. Go to https://vercel.com → **Add New → Project** → import the `dms-billing` repo.
4. Framework Preset: **Other**. Build Command: leave empty. Output Directory: leave empty.
5. Click **Deploy**. Vercel gives a live link like `https://dms-billing.vercel.app`.

Option B — Vercel CLI:

```bash
cd dms-billing-vercel
npx vercel        # first time: log in and link the project
npx vercel --prod # deploy to production
```

## Local test

```bash
cd dms-billing-vercel
python3 -m http.server 8080
# open http://localhost:8080
```

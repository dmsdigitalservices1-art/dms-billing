# DMS Billing Website (Vercel + Google Drive Sheet backend)

Standalone billing website for **DMS — Digital Marketing Service & Academy**.
Black + gold `#FFB000` + orange `#FF6A00`, English UI, mobile / tablet / laptop friendly.

Bills live in Leo's own **Google Drive Sheet "DMS Billing"** (Muthu Maligai style),
so phone, tablet and laptop all see the same bills. Excel download is an extra backup.

## Files

- `index.html` — the complete app (opening animation, dashboard, bills, invoice PDF,
  Excel backup/restore, Drive sync + Name + Phone login gate)
- `apps-script/Code.gs` — Google Apps Script backend bound to the "DMS Billing" Sheet
- `vercel.json` — Vercel static-site settings (no build step needed)

## Features

- Dynamic opening: D (white) from left, M (orange) from top, S (white) from right join as DMS
  over a glowing orange cross/X, letters keep moving, services/platforms scattered floating
  (not rows), Skip + Replay, ~6.5 seconds
- **Name + Phone login (Muthu Maligai concept) — no PIN, no password.** First login
  registers the owner name + phone number in the Sheet `Settings`; later logins must use
  the same phone number (name can update; +91/91/0 prefixes accepted). Login
  **once per device** — the device stays remembered for **1 year** (365 days, auto-renewed
  when used near expiry), so phone/tablet/laptop open straight to billing with no login
  prompt. Each device gets its own session token; only its SHA-256 hash is stored in the
  Sheet. **Lock** button signs out that device only (revokes its token); other devices stay
  logged in. Name + phone is asked again only on a new device, after Lock, or if the
  token expires/is revoked.
- Dashboard: today income, this-month income, pending balance, total bills, recent bills,
  plus a sync status pill (Saving… / Saved to Drive ✓ / error with Retry)
- **New Customer Registration (Customers tab):** register and maintain customer details
  for Leo's work — name, phone (unique, duplicate phone is warned and never duplicated),
  business/shop name, address/area, optional email, service interest, notes, registered
  date. Search by name/phone/business, view details, edit, delete (with confirm), or tap
  Create Bill. In Create Bill, **Select Registered Customer** auto-fills customer name +
  phone (manual typing still works exactly as before). Customers save to the `Customers`
  tab in the same Drive Sheet and sync across devices like bills.
- Create bill: customer, phone, service rows (qty × amount, no preset prices), discount,
  amount paid, Cash/UPI/Card/Bank, date, notes
- Partial payments keep the exact balance pending; collect the balance later from Bill History
- Bill history with search and Fully Paid / Pending filter, edit and delete
- DMS invoice with **Download PDF** and **Send PDF to Customer** (phone share sheet with the
  PDF attached where supported; otherwise PDF downloads and WhatsApp opens to the customer number)
- **Excel backup:** Download Excel Backup (.xlsx with `Bills`, `Items`, `Payments`,
  `Customers` sheets) and Import/Restore from Excel (restore also saves back to the Drive
  Sheet when connected; old Excel files without a `Customers` sheet still restore fine
  and leave registered customers unchanged)

## Where data lives — honest version

- **Drive sync connected (`API_URL` set):** the Google Sheet "DMS Billing" in Leo's Drive is
  the real record. Tabs: `Bills`, `Items`, `Payments`, `Customers`, `Settings`. Every create / edit /
  delete / collect saves to the Sheet; the browser keeps only a cache copy for offline viewing,
  clearly labelled. If a Drive save fails, the change stays in the device cache and a
  **Retry Save to Drive** button appears — do not clear browser data until it says Saved to Drive ✓.
- **Drive sync not connected (`API_URL` empty):** bills are saved only in that browser on that
  device (`localStorage`), the site shows "Drive sync not connected yet", and phone/laptop do
  not sync. First login after connecting offers to upload existing device bills to the empty Sheet.
- **Security (personal use, honest version):** the Sheet itself stays **private in Leo's
  Drive — never share it**. The Apps Script web app runs as Leo with access "Anyone" so the
  website can call it, but every data action requires a valid remembered-device session
  token issued by the Name + Phone login; only hashes of session tokens (with expiry) are
  stored in the `Settings` tab, and no bill data is returned without a valid token.
  **Anyone who knows the registered phone number could login on a new device, so keep the
  website link private.** If the registered phone ever needs changing, Leo can open the
  Sheet himself and edit/clear the `ownerName` / `ownerPhone` rows in `Settings`, then
  login again with the new number (clearing `sessionTokens` signs out every device).

Excel and PDF generation load libraries from a CDN (SheetJS, jsPDF), so those two
actions need internet. Core billing shows a clear error message if a library cannot load.

## One-time setup: Google Drive Sheet backend

1. In the **DMS Google Drive** (dms.digitalservices1@gmail.com), create a new Google Sheet
   named exactly **DMS Billing**.
2. In that Sheet: **Extensions → Apps Script**. Delete any sample code, paste the full
   contents of `apps-script/Code.gs`, and save (name the project e.g. "DMS Billing Backend").
3. In Apps Script: **Deploy → New deployment → Web app**.
   - Description: `DMS Billing backend`
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Click **Deploy**, approve the permissions Google asks for (it is Leo's own Sheet).
4. Copy the **Web app URL** — it ends with `/exec`.
5. Open `index.html`, find `const API_URL = "";` near the top of the script
   (search for `API_URL`), and paste the URL between the quotes:
   `const API_URL = "https://script.google.com/macros/s/XXXX/exec";`
6. Push `index.html` (and this README + `apps-script/Code.gs` for reference) to the
   GitHub repo `dmsdigitalservices1-art/dms-billing`. Vercel auto-deploys.
   - Note: only `index.html` is served by Vercel; `Code.gs` in the repo is just a backup copy.
     The live backend is the Apps Script deployment in Drive. If `Code.gs` changes later,
     paste it into Apps Script again and use **Deploy → Manage deployments → Edit → New version**
     (keep the same `/exec` URL).
7. Open https://dms-billing.vercel.app — after the DMS opening, login with **name +
   phone number** (no PIN, no password). First login registers that phone number; bills
   now load/save from the Drive Sheet. Login once on each phone/tablet/laptop with the
   same phone number; that device then stays remembered for 1 year and opens straight
   to billing. Use **Lock** to sign out a device.

## Deploy on Vercel (free)

Already live at https://dms-billing.vercel.app (project `dms-billing`, team `dms-9368`,
imported from GitHub repo `dmsdigitalservices1-art/dms-billing`, Framework Preset **Other**,
no build command). Every push to `main` auto-deploys.

## Local test

```bash
cd dms-billing-vercel
python3 -m http.server 8080
# open http://localhost:8080
```

## Updating the backend

If `apps-script/Code.gs` changes (e.g. the Name + Phone login or Customer Registration update), paste the new code
into Apps Script, then **Deploy → Manage deployments → Edit → New version → Deploy** so the
same `/exec` URL serves the new code, and push the updated `index.html` to GitHub (Vercel
auto-deploys). Existing bills stay as they are; each device logs in once with name + phone
after the update and is then remembered for 1 year.

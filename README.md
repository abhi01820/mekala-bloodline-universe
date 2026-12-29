# Mekala Family Tree — Pure Next.js (No Database Required)

A collaborative family tree built purely with **Next.js (App Router)**, **React Flow**, and **Gmail SMTP (Nodemailer)** — **no Docker, no PostgreSQL, and no external database setup required.**

Data is automatically initialized and persisted locally in `data/family-tree.json` using atomic temp-file writes and an async serialized lock so concurrent submissions and approvals never overwrite one another.

Every visit or refresh starts centered on the **1st Generation root ancestors: Lachamaiah + Shivamma**. Visitors can zoom, pan, explore branches, and submit additions/edits — but **nothing becomes visible publicly until you approve it** via your Gmail approval email or the Admin Dashboard.

---

## Quick Start (3 Steps)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure `.env`
Fill in these 2 values inside `.env` (already created from `.env.example` with fresh random secrets):
- `ADMIN_PASSWORD` — your chosen password for logging in at `/admin/login`.
- `GMAIL_APP_PASSWORD` — your 16-character Google App Password (from Google Account → Security → 2-Step Verification → App passwords).

> Even before setting `GMAIL_APP_PASSWORD`, submissions are saved safely as **Pending** and can be reviewed or resent from `/admin`.

### 3. Run the App
```bash
npm run dev
```

That's it! No Docker or database commands needed. On first load, the app automatically creates `data/family-tree.json` seeded with **Lachamaiah + Shivamma (Generation 1)** and sample Gen 2–3 starter entries.

- **Live Family Tree:** `http://localhost:3000`
- **Admin Dashboard:** `http://localhost:3000/admin` (login at `/admin/login`)

---

## How Data Is Stored
- `data/family-tree.json` stores approved family members (`people`), `relationships`, `pendingChanges`, `auditLogs`, and `adminUsers` (auto-ignored by `.gitignore`).
- Multiple concurrent submissions and approvals are serialized atomically (`write tmp → rename`) so changes never corrupt or overwrite each other.
- Note for future cloud hosting: local JSON files persist on local machines and servers with persistent disk (VPS, Railway, Render with disk). On ephemeral serverless hosts like Vercel, swap `src/lib/store.ts` to a hosted store when ready.

---

## Scripts
- `npm run dev` — Start development server
- `npm run build` — Build production Next.js app
- `npm run start` — Start production server
- `npm run typecheck` — TypeScript strict check
- `npm run lint` — ESLint check
- `npm test` — Unit tests (tree layout, branch lineage, duplicate checks, cycle checks, diffing, email escaping)

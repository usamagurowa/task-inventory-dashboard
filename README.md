# OpsFlow — Task & Inventory Dashboard

A modern, responsive Task & Inventory Management Dashboard built with **HTML, CSS, JavaScript**, **Node.js + Express**, and persistent **JSON file storage**.

## Features
- **Operations Overview**: Live KPI cards (task completion bar, pending/high-priority count, total inventory value, and stock alerts) plus quick-action panels.
- **Full Task CRUD**: Create, edit, toggle completion, filter by status/priority, search, and delete tasks.
- **Full Inventory CRUD**: Add/edit SKUs, filter by stock health (`In Stock`, `Low Stock`, `Out of Stock`) and category, adjust stock live with `-` / `+` steppers, calculate total valuation, and export to CSV.
- **Persistent JSON Storage**: Every change saves cleanly to `data/store.json` on the Express backend.
- **Dark & Light Mode**: Built-in theme toggle persisted in `localStorage`.

## Run Locally

```bash
npm install
npm start
```

Open **http://localhost:4000** in your browser.

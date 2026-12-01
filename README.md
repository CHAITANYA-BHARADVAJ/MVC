# MVC Multi-URL App (Vercel Ready)

Three synchronized URLs implementing the **Model–View–Controller** pattern from `example.jpeg`:
- **`/model`** — Excel-style spreadsheet (`x=10, y=20, z=20`) with formula bar (`=SUM()`), inline editing, add/delete rows, presets, and CSV export/import.
- **`/view1`** — View 1: Interactive SVG **Pie Chart** + **Pie Chart Controller** (`% Share / Raw Value / Both`, slice selection, steppers, slider, rename, color picker).
- **`/view2`** — View 2: Interactive SVG **Bar Chart** + **Bar Chart Controller** (draggable bar handles, steppers, sorting, gridlines, `%` toggle).
- **`/`** — Presentation Hub linking all three URLs with sheet room selection.

## Deploy to Vercel with Cross-Device Sync

1. Push this folder to GitHub (or deploy directly via `vercel`).
2. In your Vercel project dashboard, go to **Storage / Marketplace → Upstash Redis** (free tier) and click **Connect Project**.
   - Vercel automatically injects `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` / `KV_REST_API_TOKEN`).
   - `api/model.js` detects these automatically with zero extra dependencies.
3. Open `https://<your-app>.vercel.app/model`, `/view1`, and `/view2` on separate laptops or phones.

## Local Preview
```powershell
npm run dev
```
Then open:
- `http://127.0.0.1:3000/model`
- `http://127.0.0.1:3000/view1`
- `http://127.0.0.1:3000/view2`

# BOLDSPAWN Leonida Atlas

Interactive community map of GTA VI's Leonida: community markers, curated against confirmed in-game counts, search, category filters, location details, saved places, completion tracking (local storage), shareable location links and a mobile layout. Static site, no build step, hosted on Cloudflare Pages.

Independent fan project. Not affiliated with Rockstar Games or Take-Two Interactive.

## Structure
- `index.html`, `styles.css`, `app.js`: the atlas (original BOLDSPAWN code, Leaflet 1.9.4 vendored in `vendor/`).
- `credits.html`: full credits, licences, versions and the list of changes.
- `data/atlas.json`: merged dataset built by `tools/build_data.py`.
- `data/districts.json`, `data/labels.json`, `tiles/`, `tiles-low/`: from Open GTA 6 Map, unchanged.

## Data and licences
- Open GTA 6 Map (fbritoferreira), https://github.com/fbritoferreira/gta6 — CC BY 4.0 (data and tiles; screenshots excluded).
- GTA VI Landmarks Data (CC BY 4.0) — https://map.gtadb.org (repo https://github.com/rolux/gtadb.org).
- GTA6Help, https://gta6help.com/map/data/ — CC BY 4.0, only rows with `source == gta6help`.
- GTAVIMap data, in-game screenshots, and State of Leonida / IGN / Rockstar assets are not used.
See `credits.html` and `NOTICE.md` for exact versions and modifications.

## Rebuild the data
Clone the three source repositories next to each other (see paths at the top of `tools/build_data.py`) and run `python3 tools/build_data.py`.

## Run locally
`python3 -m http.server 8000` in this folder, then open http://localhost:8000.

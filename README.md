# News-Collection

A categorized news reader website built with Flask, now also migrated to a **static archive site ready for GitHub Pages (`github.io`)** hosting with zero backend maintenance.

## Static Site (GitHub Pages)

The static version lives in [`docs/`](docs/) and preserves the original interface and features:

1. **Categorized news snapshot** (`Hot`, `Money`, `Entertainment`, `Technology`, `Sports`) stored in `docs/data/articles.json` with localized thumbnails in `docs/assets/thumbs/`.
2. **Pagination & keyword search** across all articles or within any category.
3. **Client-side user management & column subscription** (`localStorage`):
   - Log in / Register / Log out / Update password / Update email / Password reset / User information.
   - Column customization (`Subscription`) reorders your preferred 3 columns to the front of the navigation bar.
   - Pre-seeded demo account: `test@example.com` / `123456`.

### Deploy to GitHub Pages

After pushing to GitHub, choose either deployment source in **Settings → Pages**:

- **Deploy from a branch (simplest)**: Select branch `master` and folder `/docs`, then save.
- **GitHub Actions**: Select `GitHub Actions` as the source (uses [`.github/workflows/pages.yml`](.github/workflows/pages.yml)).

Your site will be live at `https://yangjufo.github.io/News-Collection/` (or bind a custom domain such as `news.jianyang995.com` in Settings → Pages / `docs/CNAME`).

### Preview Locally

```bash
python3 -m http.server 8000 --directory docs
# Open http://127.0.0.1:8000/
```

### (Optional) Refresh News Snapshot

Data does not need to update automatically, but if you ever want to fetch a fresh snapshot:

```bash
python3 scripts/fetch_news_snapshot.py
```

---

## Flask Backend Version

### Basic information

A website collects and shows news from the Internet, based on Flask.

Originally deployed on AWS, address: https://news.jianyang995.com/

### Support
1. Categorized news
2. User management (register, log in, password/email update, email verification, etc.)
3. Column customization
4. Auto-updated news (everyday)

### Requirements
1. Python 3.6+ / 3.10+
2. MySQL (optional: automatically falls back to SQLite for local development)

### How to run
#### Configuration
Change configuration in `app/config.py` or set environment variables (`DATABASE_URL`, `MYSQL_HOST`, etc.):
1. Change email setting: `my_email`, `MAIL_USERNAME`, `MAIL_SERVER`, `MAIL_PASSWORD` => It is similar with using a third party mail client to control your mailbox and send emails.
2. Change database setting: `DATABASE_URL` or `db_cfg` (`user`, `passwd`). If MySQL is not running locally, SQLite (`data.sqlite`) is automatically used.

#### Start server
1. Install requirements: `pip install -r requirements.txt`
2. Create table in database: run `python manage.py deploy` in root directory
3. Collect news:
   - From project root: `python manage.py crawl`
   - Or from directory `spiders`: `python news_spider.py` (or `./repeat.sh`)
   - Useful options: `--category Technology`, `--limit 10`, `--clear`, `--mock` (offline mode)
4. Run the server: run `python manage.py runserver` or `python wsgi.py`
5. Open link http://127.0.0.1:5000/

## Demo
### Homepage
![alt homepage](https://raw.githubusercontent.com/yangjufo/News-Collection/master/readme/homepage.png)
### Log in
![alt login page](https://raw.githubusercontent.com/yangjufo/News-Collection/master/readme/login.png)

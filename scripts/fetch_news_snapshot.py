#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Fetch a one-time news snapshot across the 5 categories of News-Collection
(Hot, Money, Entertainment, Technology, Sports), download thumbnails locally
into docs/assets/thumbs/, and save docs/data/articles.json for static hosting.
"""

import datetime
import email.utils
import hashlib
import json
import os
import re
import sys
import time
import xml.etree.ElementTree as ET
from urllib.parse import urlparse

import requests

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS_DIR = os.path.join(ROOT_DIR, "docs")
DATA_DIR = os.path.join(DOCS_DIR, "data")
THUMBS_DIR = os.path.join(DOCS_DIR, "assets", "thumbs")

CATEGORIES = ["Hot", "Money", "Entertainment", "Technology", "Sports"]
TARGET_PER_CATEGORY = 20

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
}

SINA_LIDS = {
    "Hot": "2509",
    "Money": "2516",
    "Entertainment": "2513",
    "Technology": "2515",
    "Sports": "2512",
}

CHINANEWS_RSS = {
    "Hot": "https://www.chinanews.com.cn/rss/importnews.xml",
    "Money": "https://www.chinanews.com.cn/rss/finance.xml",
    "Entertainment": "https://www.chinanews.com.cn/rss/entertainment.xml",
    "Technology": "https://www.chinanews.com.cn/rss/it.xml",
    "Sports": "https://www.chinanews.com.cn/rss/sports.xml",
}

GOOGLE_NEWS_RSS = {
    "Hot": "https://news.google.com/rss?hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
    "Money": "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
    "Entertainment": "https://news.google.com/rss/headlines/section/topic/ENTERTAINMENT?hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
    "Technology": "https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
    "Sports": "https://news.google.com/rss/headlines/section/topic/SPORTS?hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
}

CATEGORY_STYLES = {
    "Hot": ("#d9534f", "#f9ecec", "HOT NEWS", "热点资讯"),
    "Money": ("#2e7d32", "#edf7ed", "FINANCE", "财经要闻"),
    "Entertainment": ("#8e24aa", "#f5eaf8", "ENTERTAINMENT", "娱乐精选"),
    "Technology": ("#1565c0", "#e8f1fb", "TECHNOLOGY", "科技前沿"),
    "Sports": ("#ef6c00", "#fff3e0", "SPORTS", "体育速递"),
}


def ensure_dirs():
    os.makedirs(DATA_DIR, exist_ok=True)
    os.makedirs(THUMBS_DIR, exist_ok=True)


def create_category_placeholders():
    for cat, (accent, bg, en_label, zh_label) in CATEGORY_STYLES.items():
        svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240" viewBox="0 0 360 240">
  <defs>
    <linearGradient id="g_{cat}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="{bg}"/>
      <stop offset="100%" stop-color="#ffffff"/>
    </linearGradient>
  </defs>
  <rect width="360" height="240" fill="url(#g_{cat})"/>
  <rect x="0" y="0" width="360" height="8" fill="{accent}"/>
  <circle cx="315" cy="195" r="56" fill="{accent}" fill-opacity="0.08"/>
  <circle cx="45" cy="52" r="34" fill="{accent}" fill-opacity="0.07"/>
  <text x="28" y="108" font-family="system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif" font-size="16" font-weight="700" letter-spacing="2" fill="{accent}">{en_label}</text>
  <text x="28" y="146" font-family="system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif" font-size="28" font-weight="700" fill="#222222">{zh_label}</text>
  <text x="28" y="180" font-family="system-ui, -apple-system, sans-serif" font-size="13" fill="#777777">News Collection Snapshot</text>
</svg>
"""
        path = os.path.join(THUMBS_DIR, f"placeholder-{cat.lower()}.svg")
        with open(path, "w", encoding="utf-8") as f:
            f.write(svg)


def clean_html(text):
    if not text:
        return ""
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:200]


def normalize_url(url):
    if not url:
        return ""
    url = url.strip()
    if url.startswith("//"):
        return "https:" + url
    return url


def fetch_sina_category(category, session, limit=30):
    lid = SINA_LIDS[category]
    articles = []
    for page in (1, 2):
        if len(articles) >= limit:
            break
        api_url = (
            f"https://feed.mix.sina.com.cn/api/roll/get"
            f"?pageid=153&lid={lid}&k=&num=30&page={page}"
        )
        try:
            resp = session.get(api_url, timeout=12)
            resp.raise_for_status()
            payload = resp.json()
            items = payload.get("result", {}).get("data", [])
            if not items:
                break
            for item in items:
                title = (item.get("title") or "").strip()
                url = normalize_url(item.get("url") or item.get("wapurl") or "")
                if not title or not url:
                    continue
                img_url = ""
                img_obj = item.get("img")
                if isinstance(img_obj, dict) and img_obj.get("u"):
                    img_url = normalize_url(img_obj["u"])
                elif isinstance(item.get("images"), list) and item["images"]:
                    first_img = item["images"][0]
                    if isinstance(first_img, dict) and first_img.get("u"):
                        img_url = normalize_url(first_img["u"])

                ctime = item.get("ctime") or item.get("intime")
                try:
                    ts = int(ctime)
                    dt = datetime.datetime.fromtimestamp(ts)
                    publish_time = dt.strftime("%Y-%m-%d %H:%M:%S")
                except Exception:
                    publish_time = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")

                media = (item.get("media_name") or item.get("author") or "新浪新闻").strip()
                abstract = clean_html(item.get("intro") or item.get("summary") or "")

                articles.append(
                    {
                        "title": title,
                        "abstract": abstract,
                        "url": url,
                        "image_url": img_url,
                        "web_site": media,
                        "category": category,
                        "publish_time": publish_time,
                    }
                )
        except Exception as exc:
            print(f"[warn] Sina fetch failed for {category} page {page}: {exc}", file=sys.stderr)
            break
    return articles


def parse_rss_time(pub_date):
    if not pub_date:
        return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    try:
        dt = email.utils.parsedate_to_datetime(pub_date)
        if dt.tzinfo is not None:
            dt = dt.astimezone(datetime.timezone(datetime.timedelta(hours=8))).replace(tzinfo=None)
        return dt.strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        pass
    m = re.search(r"(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2})", pub_date)
    if m:
        return m.group(1).replace("T", " ")
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def fetch_rss_category(category, rss_url, default_site, session, limit=25):
    articles = []
    try:
        resp = session.get(rss_url, timeout=12)
        resp.raise_for_status()
        root = ET.fromstring(resp.content)
        for item in root.findall(".//item")[:limit]:
            title = (item.findtext("title") or "").strip()
            link = normalize_url(item.findtext("link") or "")
            if not title or not link:
                continue
            desc = item.findtext("description") or ""
            pub_date = item.findtext("pubDate") or ""
            source_el = item.find("source")
            web_site = (source_el.text.strip() if source_el is not None and source_el.text else default_site)

            img_url = ""
            m_img = re.search(r'<img[^>]+src=["\']([^"\']+)["\']', desc, re.IGNORECASE)
            if m_img:
                img_url = normalize_url(m_img.group(1))
            enclosure = item.find("enclosure")
            if not img_url and enclosure is not None and enclosure.attrib.get("url"):
                img_url = normalize_url(enclosure.attrib["url"])

            articles.append(
                {
                    "title": title,
                    "abstract": clean_html(desc),
                    "url": link,
                    "image_url": img_url,
                    "web_site": web_site,
                    "category": category,
                    "publish_time": parse_rss_time(pub_date),
                }
            )
    except Exception as exc:
        print(f"[warn] RSS fetch failed for {category} ({rss_url}): {exc}", file=sys.stderr)
    return articles


def download_thumb(img_url, article_id, session):
    if not img_url:
        return None
    try:
        parsed = urlparse(img_url)
        referer = f"{parsed.scheme}://{parsed.netloc}/" if parsed.netloc else ""
        headers = dict(HEADERS)
        if referer:
            headers["Referer"] = referer
        resp = session.get(img_url, headers=headers, timeout=10, stream=True)
        resp.raise_for_status()
        ctype = (resp.headers.get("Content-Type") or "").lower()
        if "image/" not in ctype:
            return None
        if "png" in ctype:
            ext = "png"
        elif "webp" in ctype:
            ext = "webp"
        elif "gif" in ctype:
            ext = "gif"
        else:
            ext = "jpg"

        chunks = []
        total = 0
        max_bytes = 350 * 1024
        for chunk in resp.iter_content(chunk_size=16384):
            if not chunk:
                continue
            total += len(chunk)
            if total > max_bytes:
                return None
            chunks.append(chunk)
        data = b"".join(chunks)
        if len(data) < 1024:
            return None

        filename = f"thumb-{article_id}.{ext}"
        out_path = os.path.join(THUMBS_DIR, filename)
        with open(out_path, "wb") as f:
            f.write(data)
        return f"assets/thumbs/{filename}"
    except Exception:
        return None


def main():
    ensure_dirs()
    create_category_placeholders()

    session = requests.Session()
    session.headers.update(HEADERS)

    seen_titles = set()
    seen_urls = set()
    collected = []

    for cat in CATEGORIES:
        print(f"Fetching category: {cat} ...")
        candidates = fetch_sina_category(cat, session, limit=40)
        print(f"  Sina returned {len(candidates)} items")

        if len(candidates) < TARGET_PER_CATEGORY:
            cn_items = fetch_rss_category(cat, CHINANEWS_RSS[cat], "中国新闻网", session, limit=30)
            print(f"  Chinanews returned {len(cn_items)} items")
            candidates.extend(cn_items)

        if len(candidates) < TARGET_PER_CATEGORY:
            gn_items = fetch_rss_category(cat, GOOGLE_NEWS_RSS[cat], "Google News", session, limit=30)
            print(f"  Google News returned {len(gn_items)} items")
            candidates.extend(gn_items)

        # Prefer articles that have an image URL
        candidates.sort(key=lambda x: (0 if x.get("image_url") else 1, x.get("publish_time", "")), reverse=False)
        # Re-sort within has-image / no-image groups by publish_time descending
        with_img = sorted(
            [c for c in candidates if c.get("image_url")],
            key=lambda x: x.get("publish_time", ""),
            reverse=True,
        )
        without_img = sorted(
            [c for c in candidates if not c.get("image_url")],
            key=lambda x: x.get("publish_time", ""),
            reverse=True,
        )
        ordered = with_img + without_img

        cat_count = 0
        for item in ordered:
            if cat_count >= TARGET_PER_CATEGORY:
                break
            title_key = item["title"].strip()
            url_key = item["url"].strip()
            if title_key in seen_titles or url_key in seen_urls:
                continue
            seen_titles.add(title_key)
            seen_urls.add(url_key)
            collected.append(item)
            cat_count += 1
        print(f"  Selected {cat_count} unique articles for {cat}")

    # Sort globally by publish_time desc
    collected.sort(key=lambda x: x.get("publish_time", ""), reverse=True)

    # Clear old thumb-* files before downloading fresh ones
    for fname in os.listdir(THUMBS_DIR):
        if fname.startswith("thumb-"):
            try:
                os.remove(os.path.join(THUMBS_DIR, fname))
            except OSError:
                pass

    final_articles = []
    downloaded_count = 0
    for idx, item in enumerate(collected, start=1):
        local_img = download_thumb(item.get("image_url"), idx, session)
        if local_img:
            downloaded_count += 1
        else:
            local_img = f"assets/thumbs/placeholder-{item['category'].lower()}.svg"

        final_articles.append(
            {
                "id": idx,
                "title": item["title"],
                "abstract": item.get("abstract", ""),
                "url": item["url"],
                "image": local_img,
                "web_site": item["web_site"],
                "category": item["category"],
                "publish_time": item["publish_time"],
            }
        )

    payload = {
        "generated_at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "categories": CATEGORIES,
        "articles": final_articles,
    }

    out_json = os.path.join(DATA_DIR, "articles.json")
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    print(
        f"Done! Saved {len(final_articles)} articles to {out_json} "
        f"({downloaded_count} localized thumbnails, {len(final_articles) - downloaded_count} SVG placeholders)."
    )


if __name__ == "__main__":
    main()

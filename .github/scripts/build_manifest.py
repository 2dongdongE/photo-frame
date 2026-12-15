#!/usr/bin/env python3
"""photos/ 폴더 안의 사진 목록을 photos/photos.json 으로 다시 만든다.

GitHub Actions 에서 photos/ 폴더에 파일이 올라올 때마다 자동 실행되며,
손으로 돌려도 된다:  python3 .github/scripts/build_manifest.py
"""
import json
import os
import re
import sys
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PHOTO_DIR = os.path.join(ROOT, "photos")
OUT_PATH = os.path.join(PHOTO_DIR, "photos.json")
EXTS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".svg"}


def natural_key(name):
    return [int(part) if part.isdigit() else part.lower()
            for part in re.split(r"(\d+)", name)]


def collect():
    if not os.path.isdir(PHOTO_DIR):
        return []
    names = []
    for name in os.listdir(PHOTO_DIR):
        if name.startswith("."):
            continue
        path = os.path.join(PHOTO_DIR, name)
        if not os.path.isfile(path):
            continue
        if os.path.splitext(name)[1].lower() in EXTS:
            names.append(name)
    names.sort(key=natural_key)
    return ["photos/" + name for name in names]


def main():
    photos = collect()

    # 사진 목록이 그대로면 파일을 건드리지 않는다 (불필요한 커밋·워크플로 반복 방지)
    if os.path.isfile(OUT_PATH):
        try:
            with open(OUT_PATH, encoding="utf-8") as handle:
                previous = json.load(handle)
            if isinstance(previous, dict) and previous.get("photos") == photos:
                print("photos.json: 변경 없음 (%d장)" % len(photos))
                return 0
        except Exception:
            pass

    payload = {
        "generated": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "count": len(photos),
        "photos": photos,
    }
    with open(OUT_PATH, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    print("photos.json: 사진 %d장" % len(photos))
    for item in photos:
        print("  - " + item)
    return 0


if __name__ == "__main__":
    sys.exit(main())

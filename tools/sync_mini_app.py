#!/usr/bin/env python3
"""미니앱 폴더 동기화: 저장소의 실행 파일을 mini-apps/three-body-simulator/ 로 복사한다.

미니앱은 index.html + style.css + js/ + sounds/ 만 있으면 된다.
저장소에는 원본(index.html, js/, style.css, sounds/)과 이 스크립트를 함께 둔다.

사용법: python3 tools/sync_mini_app.py
"""
from __future__ import annotations

import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.dirname(os.path.dirname(ROOT))
DST = os.path.join(WS, "mini-apps", "three-body-simulator")

FILES = ["index.html", "style.css"]
DIRS = ["js", "sounds"]


def main() -> None:
    os.makedirs(DST, exist_ok=True)
    for name in FILES:
        shutil.copy2(os.path.join(ROOT, name), os.path.join(DST, name))
        print(f"  ✔ {name}")
    for name in DIRS:
        dst = os.path.join(DST, name)
        if os.path.isdir(dst):
            shutil.rmtree(dst)
        shutil.copytree(os.path.join(ROOT, name), dst)
        print(f"  ✔ {name}/ ({len(os.listdir(dst))}개 파일)")
    print("미니앱 폴더:", DST)


if __name__ == "__main__":
    main()

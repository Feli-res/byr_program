"""邮智汇 课程演示数据一键导入。

用法（在项目根目录，服务已启动的前提下）：

    python seed_demo.py                       # 本机开发环境，默认 http://localhost:3000
    python seed_demo.py --base http://你的地址
    python seed_demo.py --skip-posts          # 只建账号和商品
    python seed_demo.py --only-g2             # 只补发 G2（演示中途用）

只依赖标准库，不需要 pip 安装任何东西。重复执行是安全的：
账号已存在会自动改成登录，帖子和商品按标题去重，不会重复创建。
"""
import argparse
import http.client
import http.cookiejar
import json
import mimetypes
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
IMAGES = HERE / "图片"
DATA = json.loads((HERE / "演示数据.json").read_text(encoding="utf-8"))


class Client:
    """带 cookie 与 CSRF 的最小客户端，行为对齐后端校验。"""

    def __init__(self, base, origin):
        self.base = base.rstrip("/")
        self.origin = origin
        self.jar = http.cookiejar.CookieJar()
        # 本机地址不走系统代理，否则请求会被代理吞掉
        self.opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({}),
            urllib.request.HTTPCookieProcessor(self.jar),
        )

    def _csrf(self):
        return self.call("GET", "/api/v1/csrf")["data"]["csrf_token"]

    def call(self, method, path, body=None, raw=None, headers=None, expect=(200, 201)):
        head = {"Connection": "close", "Origin": self.origin}
        data = raw
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode()
            head["Content-Type"] = "application/json"
        if method not in ("GET", "HEAD"):
            head["X-CSRF-Token"] = self._csrf()
        head.update(headers or {})
        req = urllib.request.Request(self.base + path, data=data, headers=head, method=method)
        try:
            resp = self.opener.open(req, timeout=30)
            status, payload = resp.status, resp.read()
            resp.close()
        except urllib.error.HTTPError as err:
            status, payload = err.code, err.read()
        except (OSError, http.client.HTTPException) as err:
            raise SystemExit(f"连不上 {self.base}：{type(err).__name__}。服务起了吗？") from None
        if status not in expect:
            raise SystemExit(f"{method} {path} 返回 {status}：{payload[:400].decode(errors='replace')}")
        return json.loads(payload) if payload else {}

    def upload(self, path, purpose):
        boundary = "byr" + uuid.uuid4().hex
        content = path.read_bytes()
        mime = mimetypes.guess_type(path.name)[0] or "image/png"
        head = (
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"purpose\"\r\n\r\n{purpose}\r\n"
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; "
            f"filename=\"{path.name}\"\r\nContent-Type: {mime}\r\n\r\n"
        ).encode()
        body = head + content + f"\r\n--{boundary}--\r\n".encode()
        result = self.call(
            "POST", "/api/v1/files", raw=body,
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
            expect=(201,),
        )
        return result["data"]["id"]

    def login(self, account, password):
        return self.call("POST", "/api/v1/auth/login", {"account": account, "password": password})

    def register(self, account, password, nickname):
        try:
            self.call("POST", "/api/v1/auth/register",
                      {"account": account, "password": password, "nickname": nickname}, expect=(201,))
            print(f"  新建账号 {account}")
        except SystemExit as err:
            if "409" not in str(err):
                raise
            print(f"  账号 {account} 已存在，直接登录")
        self.login(account, password)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:3000")
    ap.add_argument("--origin", default=None, help="默认与 --base 相同")
    ap.add_argument("--skip-posts", action="store_true")
    ap.add_argument("--skip-goods", action="store_true")
    ap.add_argument("--only-g2", action="store_true", help="只发第二件平板，演示中途用")
    args = ap.parse_args()
    origin = args.origin or args.base

    probe = Client(args.base, origin)
    probe.call("GET", "/health/ready")
    print(f"服务正常：{args.base}")

    boards = {b["name"]: str(b["id"]) for b in probe.call("GET", "/api/v1/boards")["data"]["items"]}
    cats = {c["name"]: str(c["id"]) for c in probe.call("GET", "/api/v1/goods-categories")["data"]}
    print(f"板块 {list(boards)}  类别 {list(cats)}")

    people = {}
    for item in DATA["accounts"]:
        print(f"[账号] {item['role']}")
        client = Client(args.base, origin)
        client.register(item["account"], item["password"], item["nickname"])
        people[item["account"]] = client

    seller = people["demo_seller"]
    buyer = people["demo_buyer"]

    existing_posts = {p["title"] for p in seller.call("GET", "/api/v1/me/posts?page_size=100")["data"]["items"]}
    existing_goods = {g["title"] for g in seller.call("GET", "/api/v1/me/goods?page_size=100")["data"]["items"]}

    if not args.skip_posts and not args.only_g2:
        for post in DATA["posts"]:
            if post["title"] in existing_posts:
                print(f"[帖子] 已存在，跳过：{post['title']}")
                continue
            image = seller.upload(IMAGES / post["image"], "post_image")
            seller.call("POST", "/api/v1/posts", {
                "board_id": boards[post["board"]],
                "title": post["title"],
                "body_markdown": post["body_markdown"],
                "image_file_ids": [image],
                "pdf_file_ids": [],
            }, expect=(201,))
            print(f"[帖子] 已发布：{post['title']}")

    if not args.skip_goods:
        targets = [g for g in DATA["goods"] if g["id"] == "G2"] if args.only_g2 else DATA["goods"]
        for goods in targets:
            if goods["title"] in existing_goods:
                print(f"[商品] 已存在，跳过：{goods['title']}")
                continue
            image = seller.upload(IMAGES / goods["image"], "goods_image")
            seller.call("POST", "/api/v1/goods", {
                "category_id": cats[goods["category"]],
                "campus_code": DATA["campuses"][goods["campus"]],
                "title": goods["title"],
                "description": goods["description"],
                "condition_code": goods["condition"],
                "price_cents": goods["price_cents"],
                "location_text": goods["location_text"],
                "image_file_ids": [image],
                "brand": goods["brand"],
                "model": goods["model"],
                "purpose": goods["purpose"],
                "attributes": {"stylus_support": goods["stylus_support"],
                               "storage_gb": goods["storage_gb"]},
            }, expect=(201,))
            print(f"[商品] 已发布：{goods['title']}（{goods['price_label']}）")

    print()
    print("完成。接下来：")
    print(f"  1) 用 {DATA['accounts'][0]['account']} / {DATA['accounts'][0]['password']} 登录，当买家")
    print(f"  2) 用 {DATA['accounts'][1]['account']} / {DATA['accounts'][1]['password']} 登录，当卖家")
    print(f"  3) 买家在商品页输入：{DATA['ai_query']}")
    print("  4) 演示中途需要第二件平板时执行：python seed_demo.py --only-g2")


if __name__ == "__main__":
    main()

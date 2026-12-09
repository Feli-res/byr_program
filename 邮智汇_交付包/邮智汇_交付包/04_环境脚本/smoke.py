"""演示前自检：确认四个关键点此刻确实是好的。

只读，不写数据，不会建账号也不会发内容。
在交付包根目录执行：

    python 04_环境脚本/smoke.py
    python 04_环境脚本/smoke.py --base http://localhost:3000 --buyer demo_buyer --password DemoBuyer2026
"""
import argparse
import http.cookiejar
import json
import sys
import urllib.error
import urllib.parse
import urllib.request

PASS, FAIL = "PASS", "FAIL"


class Client:
    def __init__(self, base):
        self.base = base.rstrip("/")
        self.origin = self.base
        jar = http.cookiejar.CookieJar()
        # 本机地址不走系统代理，否则请求会被代理吞掉
        self.opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({}),
            urllib.request.HTTPCookieProcessor(jar),
        )

    def call(self, method, path, body=None, expect=(200, 201)):
        head = {"Connection": "close", "Origin": self.origin}
        data = None
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode()
            head["Content-Type"] = "application/json"
        if method not in ("GET", "HEAD"):
            token = self.call("GET", "/api/v1/csrf")["data"]["csrf_token"]
            head["X-CSRF-Token"] = token
        req = urllib.request.Request(
            self.base + path, data=data, headers=head, method=method
        )
        try:
            with self.opener.open(req, timeout=25) as resp:
                status, payload = resp.status, resp.read()
        except urllib.error.HTTPError as err:
            status, payload = err.code, err.read()
        except urllib.error.URLError as err:
            raise RuntimeError(f"连不上 {self.base}（{err.reason}）") from None
        if status not in expect:
            text = payload[:200].decode(errors="replace")
            raise RuntimeError(f"{method} {path} -> {status} {text}")
        return json.loads(payload) if payload else {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:3000")
    ap.add_argument("--buyer", default="demo_buyer")
    ap.add_argument("--password", default="DemoBuyer2026")
    args = ap.parse_args()

    c = Client(args.base)
    rows = []

    def step(name, fn):
        try:
            rows.append((PASS, name, fn() or ""))
        except Exception as err:
            rows.append((FAIL, name, f"{type(err).__name__}: {err}"))

    def ready():
        r = c.call("GET", "/health/ready")
        return r.get("service", "ok")

    def login():
        c.call("POST", "/api/v1/auth/login",
               {"account": args.buyer, "password": args.password})
        me = c.call("GET", "/api/v1/me")["data"]
        return f"{me.get('account')}，角色 {me.get('role')}"

    def boards():
        names = [b["name"] for b in c.call("GET", "/api/v1/boards")["data"]["items"]]
        if "学习交流" not in names:
            raise AssertionError(f"板块只有 {names}，迁移可能没跑")
        return "、".join(names)

    def cats():
        names = [x["name"] for x in c.call("GET", "/api/v1/goods-categories")["data"]]
        if "数码设备" not in names:
            raise AssertionError(f"类别只有 {names}")
        return "、".join(names)

    def goods():
        items = c.call("GET", "/api/v1/goods?page_size=100")["data"]["items"]
        if not items:
            raise AssertionError("商品列表为空，演示数据还没导入")
        has_g1 = any("iPad 2021" in g["title"] for g in items)
        note = f"{len(items)} 件在售"
        return note + ("，G1 在" if has_g1 else "，但没看到 G1")

    def semantic():
        q = urllib.parse.quote("2000 元以内、沙河校区交易的二手平板，用来记笔记")
        r = c.call("GET", f"/api/v1/search?q={q}&kind=goods&mode=semantic")["data"]
        if r.get("degraded"):
            raise AssertionError("降级成了关键词搜索：向量服务没起，或 AI_EMBEDDING_URL 不是 127.0.0.1:18084")
        return f"{r['mode_used']}，{len(r['items'])} 条，共 {r['total']}"

    def reminders():
        r = c.call("GET", "/api/v1/subscriptions?page_size=100")["data"]
        items = r["items"]
        active = [s for s in items if s.get("state") == "active"]
        note = f"共 {len(items)} 个，启用 {len(active)} 个"
        if len(active) > 1:
            return note + "（多于一个，上台前先清理旧的）"
        return note

    step("后端就绪", ready)
    step("买家账号登录", login)
    step("初始板块", boards)
    step("商品类别", cats)
    step("演示商品", goods)
    step("语义搜索未降级", semantic)
    step("提醒任务", reminders)

    width = max(len(r[1]) for r in rows)
    print()
    for state, name, note in rows:
        print(f"{state}  {name.ljust(width)}  {note}")
    print()
    failed = [r for r in rows if r[0] == FAIL]
    if failed:
        print(f"{len(failed)} 项没过。先修，再上台。")
        sys.exit(1)
    print("全部通过。")


if __name__ == "__main__":
    main()

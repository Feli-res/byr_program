"""交付包自检。导入数据和演示之前先跑一遍，确认环境齐了。

在交付包根目录执行：

    python 04_环境脚本/check_env.py
    python 04_环境脚本/check_env.py --base http://localhost:3000

只读，不写数据，不会建账号也不会发内容。
"""
import argparse
import json
import shutil
import socket
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OK, BAD = "正常", "缺失"


def width(text):
    """中文按两个字符宽算，让表格对得齐。"""
    return sum(2 if ord(ch) > 127 else 1 for ch in text)


def pad(text, w):
    return text + " " * max(0, w - width(text))


def http(url, body=None, timeout=8):
    data = json.dumps(body).encode() if body is not None else None
    head = {"Content-Type": "application/json"} if data else {}
    req = urllib.request.Request(url, data=data, headers=head)
    # 本机地址不能走系统代理，否则请求会被代理吞掉
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req, timeout=timeout) as resp:
        return resp.status, json.load(resp)


def probe(url, timeout=5):
    try:
        status, _ = http(url, timeout=timeout)
        if status == 200:
            return True, url
        return False, f"返回 {status}"
    except urllib.error.HTTPError as err:
        return False, f"返回 {err.code}，服务在但这条路径不通"
    except urllib.error.URLError as err:
        reason = getattr(err, "reason", err)
        if isinstance(reason, ConnectionRefusedError):
            return False, "端口没人监听，服务没起"
        if isinstance(reason, (TimeoutError, socket.timeout)):
            return False, "连接超时，服务没响应"
        return False, f"连不上（{reason}）"
    except (TimeoutError, socket.timeout):
        return False, "连接超时，服务没响应"
    except Exception as err:
        return False, f"{type(err).__name__}"


def port_open(port):
    sock = socket.socket()
    sock.settimeout(1.5)
    try:
        sock.connect(("127.0.0.1", port))
        return True
    except OSError:
        return False
    finally:
        sock.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:3000")
    ap.add_argument("--api", default="http://127.0.0.1:8080")
    ap.add_argument("--embedding", default="http://127.0.0.1:18084")
    args = ap.parse_args()
    rows = []

    def add(name, ok, note=""):
        rows.append((name, OK if ok else BAD, note))

    add("Python 3.8+", sys.version_info >= (3, 8), sys.version.split()[0])

    node = shutil.which("node")
    if node:
        out = subprocess.run([node, "-v"], capture_output=True, text=True).stdout.strip()
        major = out.lstrip("v").split(".")[0]
        add("Node 主版本 24.x", major == "24", f"当前 {out}，package.json 要求 >=24 <25")
    else:
        add("Node 主版本 24.x", False, "没装 Node，前端起不来")

    add("cargo", bool(shutil.which("cargo")), "没装 Rust，后端编译不了")
    add("docker", bool(shutil.which("docker")), "没有 Docker，就没有 MySQL 和 Redis")
    add("MySQL 端口 23307", port_open(23307), "compose.dev.yaml 里的 mysql")
    add("Redis 端口 26380", port_open(26380), "compose.dev.yaml 里的 redis")

    ok, why = probe(args.api + "/health/ready")
    add("后端 /health/ready", ok, why)

    ok, why = probe(args.base + "/api/v1/boards")
    add("前端转发到接口", ok, why)

    emb_ok, emb_note = False, "未启动"
    try:
        status, vectors = http(
            args.embedding + "/embed", {"inputs": ["自检"], "truncate": True}, timeout=25
        )
        dim = len(vectors[0]) if isinstance(vectors, list) and vectors else 0
        emb_ok = status == 200 and dim == 512
        emb_note = f"返回 {dim} 维向量" if emb_ok else f"返回 {status}，维度 {dim}"
    except Exception as err:
        emb_note = "端口没人监听，服务没起" if isinstance(err, ConnectionRefusedError) else type(err).__name__
        if isinstance(err, urllib.error.URLError):
            reason = getattr(err, "reason", err)
            emb_note = "端口没人监听，服务没起" if isinstance(reason, ConnectionRefusedError) else str(reason)
    add("向量服务（语义搜索）", emb_ok, emb_note)

    files = [
        "02_演示数据/演示数据.json",
        "02_演示数据/seed_demo.py",
        "02_演示数据/图片/post-study.png",
        "02_演示数据/图片/goods-tablet-1800.png",
        "01_源码/byr_program-main/Cargo.toml",
        "01_源码/byr_program-main/apps/web/package-lock.json",
        "04_环境脚本/smoke.py",
    ]
    missing = [f for f in files if not (ROOT / f).exists()]
    add(f"包内关键文件（{len(files)} 项）", not missing, "、".join(missing) or "齐全")

    w = max(width(r[0]) for r in rows)
    print()
    for name, state, note in rows:
        print(f"{pad(name, w)}  {state}  {note}")
    print()
    bad = [r for r in rows if r[1] == BAD]
    if bad:
        print(f"有 {len(bad)} 项没就绪。")
        print("按 README 的场景一（用现成地址）或场景二（本机从零）补齐，再导入演示数据。")
        print("语义搜索那项不算阻塞：缺了它搜索退回关键词，功能还能用，只是汇报里那一屏看不到了。")
        return 1
    print("全部就绪。可以导入演示数据，或跑 01_源码 里的验收脚本。")
    return 0


if __name__ == "__main__":
    sys.exit(main())

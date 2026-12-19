#!/usr/bin/env python3
"""Fetch daily EUR, USD, CNY, AED, TRY, GBP, CAD, Gold 18K, Emami Coin, Global Gold Ounce, and BTC rates.

Uses Python standard library only. Designed for scheduled GitHub Actions runs
that publish rates.json to the separate `rates` branch.
"""

from __future__ import annotations

import argparse
import datetime
import json
import pathlib
import sys
import urllib.request
from typing import Any


UA = "Mozilla/5.0 Sarafi-Rates/1.0"
TEHRAN_TZ = datetime.timezone(datetime.timedelta(hours=3, minutes=30))

BOUNDS = {
    "CNY_toman": (1000, 15_000_000),
    "TRY_toman": (100, 15_000_000),
    "AED_toman": (1000, 15_000_000),
    "GBP_toman": (10000, 15_000_000),
    "CAD_toman": (10000, 15_000_000),
    "USD_toman": (10_000, 10_000_000),
    "EUR_toman": (10_000, 15_000_000),
    "GOLD18_toman": (100_000, 500_000_000),
    "SEKE_toman": (1_000_000, 5_000_000_000),
    "ONS_usd": (500.0, 20_000.0),
    "BTC_usd": (1_000.0, 2_000_000.0),
}


def g_to_j(gy: int, gm: int, gd: int) -> dict[str, int]:
    """Convert Gregorian (1-based gm, gd) to Jalali (1-based m, d) matching ledger.js."""
    g = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
    jy = 0 if gy <= 1600 else 979
    gy -= 621 if gy <= 1600 else 1600
    g2 = gy + 1 if gm > 2 else gy
    d = (
        (365 * gy)
        + ((g2 + 3) // 4)
        - ((g2 + 99) // 100)
        + ((g2 + 399) // 400)
        - 80
        + gd
        + g[gm - 1]
    )
    jy += 33 * (d // 12053)
    d %= 12053
    jy += 4 * (d // 1461)
    d %= 1461
    if d > 365:
        jy += (d - 1) // 365
        d = (d - 1) % 365
    jm = 1 + (d // 31) if d < 186 else 7 + ((d - 186) // 30)
    jd = 1 + (d % 31 if d < 186 else (d - 186) % 30)
    return {"y": jy, "m": jm, "d": jd}


def fetch_json(url: str, timeout: int = 12) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def parse_num(raw: Any) -> float | None:
    if raw is None:
        return None
    s = str(raw).strip().replace(",", "").replace("٬", "")
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def in_bounds(key: str, val: float | None) -> bool:
    if val is None:
        return False
    lo, hi = BOUNDS[key]
    return lo <= val <= hi


def fetch_tgju() -> dict[str, dict[str, Any]]:
    for url in ("https://call1.tgju.org/ajax.json", "https://call2.tgju.org/ajax.json"):
        try:
            payload = fetch_json(url)
            cur = payload.get("current") or {}
            if not isinstance(cur, dict) or not cur:
                continue
            out: dict[str, dict[str, Any]] = {}

            def rial_to_toman(k: str, bound_key: str) -> int | None:
                v = parse_num((cur.get(k) or {}).get("p"))
                if v is None:
                    return None
                t = round(v / 10.0)
                return t if in_bounds(bound_key, t) else None

            usd = rial_to_toman("price_dollar_rl", "USD_toman")
            eur = rial_to_toman("price_eur", "EUR_toman")
            if usd and eur and not (0.8 * usd <= eur <= 1.6 * usd):
                eur = None
            gold18 = rial_to_toman("geram18", "GOLD18_toman")
            seke = rial_to_toman("sekee", "SEKE_toman")

            ons_raw = parse_num((cur.get("ons") or {}).get("p"))
            ons = round(ons_raw, 2) if in_bounds("ONS_usd", ons_raw) else None

            btc_raw = parse_num((cur.get("crypto-bitcoin") or {}).get("p"))
            btc = round(btc_raw) if in_bounds("BTC_usd", btc_raw) else None

            if usd:
                out["USD"] = {"toman": usd, "source": "TGJU"}
            if eur:
                out["EUR"] = {"toman": eur, "source": "TGJU"}
            for code in ("CNY", "AED", "TRY", "GBP", "CAD"):
                quote = rial_to_toman("price_" + code.lower(), code + "_toman")
                if quote:
                    out[code] = {"toman": quote, "source": "TGJU"}
            if gold18:
                out["GOLD18"] = {"toman": gold18, "source": "TGJU"}
            if seke:
                out["SEKE"] = {"toman": seke, "source": "TGJU"}
            if ons:
                out["ONS"] = {"usd": ons, "source": "TGJU"}
            if btc:
                out["BTC"] = {"usd": btc, "source": "TGJU"}
            if out:
                return out
        except Exception:
            continue
    return {}


def fetch_fallbacks(rates: dict[str, dict[str, Any]]) -> None:
    nobitex_stats = None
    if "USD" not in rates or "EUR" not in rates or "BTC" not in rates:
        try:
            nobitex_stats = fetch_json(
                "https://apiv2.nobitex.ir/market/stats?srcCurrency=usdt,btc&dstCurrency=rls,usdt"
            ).get("stats", {})
        except Exception:
            nobitex_stats = {}

    if "USD" not in rates and isinstance(nobitex_stats, dict):
        usdt_rls = parse_num((nobitex_stats.get("usdt-rls") or {}).get("latest"))
        if usdt_rls:
            t = round(usdt_rls / 10.0)
            if in_bounds("USD_toman", t):
                rates["USD"] = {"toman": t, "source": "Nobitex"}

    if "EUR" not in rates and "USD" in rates:
        try:
            fx_data = fetch_json("https://open.er-api.com/v6/latest/USD")
            eur_per_usd = parse_num((fx_data.get("rates") or {}).get("EUR"))
            if eur_per_usd and eur_per_usd > 0:
                eur_toman = round(rates["USD"]["toman"] / eur_per_usd)
                if in_bounds("EUR_toman", eur_toman) and (0.8 * rates["USD"]["toman"] <= eur_toman <= 1.6 * rates["USD"]["toman"]):
                    src = "Nobitex+ER" if rates["USD"].get("source") == "Nobitex" else "TGJU+ER"
                    rates["EUR"] = {"toman": eur_toman, "source": src}
        except Exception:
            pass

    if "BTC" not in rates:
        btc_sources = [
            ("Coinbase", "https://api.coinbase.com/v2/prices/BTC-USD/spot", lambda d: (d.get("data") or {}).get("amount")),
            ("CoinGecko", "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd", lambda d: (d.get("bitcoin") or {}).get("usd")),
        ]
        for src_name, url, extract in btc_sources:
            try:
                v = parse_num(extract(fetch_json(url)))
                if in_bounds("BTC_usd", v):
                    rates["BTC"] = {"usd": round(v), "source": src_name}
                    break
            except Exception:
                continue
        if "BTC" not in rates and isinstance(nobitex_stats, dict):
            btc_usdt = parse_num((nobitex_stats.get("btc-usdt") or {}).get("latest"))
            if in_bounds("BTC_usd", btc_usdt):
                rates["BTC"] = {"usd": round(btc_usdt), "source": "Nobitex"}


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch daily Iranian & global rates for Sarafi-APP.")
    parser.add_argument("--prev", help="Optional path to previous rates.json for partial-outage fallback")
    parser.add_argument("--out", default="rates.json", help="Output JSON path (default: rates.json)")
    args = parser.parse_args()

    prev_rates: dict[str, Any] = {}
    if args.prev:
        prev_path = pathlib.Path(args.prev)
        if prev_path.is_file():
            try:
                prev_rates = json.loads(prev_path.read_text(encoding="utf-8")).get("rates", {}) or {}
            except Exception:
                prev_rates = {}

    rates = fetch_tgju()
    fetch_fallbacks(rates)

    now_ir = datetime.datetime.now(TEHRAN_TZ)
    for quote in rates.values():
        quote["fetchedMs"] = int(now_ir.timestamp() * 1000)
        quote["stale"] = False
        quote["proxy"] = quote.get("source") not in {"TGJU", "Coinbase", "CoinGecko"}
    # A previous price is not a new observation.
    for k in ("EUR", "USD", "CNY", "AED", "TRY", "GBP", "CAD", "GOLD18", "SEKE", "ONS", "BTC"):
        if k not in rates and isinstance(prev_rates.get(k), dict):
            rates[k] = dict(prev_rates[k], stale=True)

    if "EUR" not in rates and "USD" not in rates:
        print("ERROR: Neither EUR nor USD could be fetched and no previous fallback exists.", file=sys.stderr)
        return 1

    if "BTC" in rates:
        rates["BTC"].pop("toman", None)
    if all(k in rates and not rates[k].get("stale") and not rates[k].get("proxy") for k in ("BTC", "USD")) and "usd" in rates["BTC"] and "toman" in rates["USD"]:
        rates["BTC"]["toman"] = round(rates["BTC"]["usd"] * rates["USD"]["toman"])

    j = g_to_j(now_ir.year, now_ir.month, now_ir.day)
    out_doc = {
        "v": 2,
        "updatedAt": now_ir.isoformat(timespec="seconds"),
        "updatedMs": int(now_ir.timestamp() * 1000),
        "jalali": {"y": j["y"], "m": j["m"] - 1, "d": j["d"]},
        "jalaliText": f"{j['y']}/{j['m']:02d}/{j['d']:02d}",
        "rates": rates,
    }

    out_path = pathlib.Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {out_path} ({out_doc['jalaliText']}) with keys: {', '.join(sorted(rates.keys()))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

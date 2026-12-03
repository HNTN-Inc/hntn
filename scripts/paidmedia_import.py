#!/usr/bin/env python3
"""
PaidMedia.ca Planner/Explorer sheets (xlsx exports) -> Sigmere benchmark rows.

  python3 -I scripts/paidmedia_import.py PLANNER.xlsx EXPLORER.xlsx OUT_DIR [--local]

Writes OUT_DIR/benchmarks.csv (header: industry,geo_level,geo_code,metric,p25,p50,p75,n,source,as_of;
money in cents, same format parseBenchmarkCsv validates) and OUT_DIR/value_estimates.csv.
--local adds the ~400-city Explorer "Local geo data" (big); without it: Canada, provinces, 38 major cities.

Real numbers only: Keyword Planner and Statistics Canada values are copied as-is. PaidMedia.ca's
planning-model numbers (cost per lead, average sale) are estimates and keep source "paidmedia",
which the app always shows with "~" and "est.".
"""
import csv, os, sys, datetime
import openpyxl

# PaidMedia.ca key -> Sigmere industry key (only industries Sigmere knows)
IND = {"plumbing": "plumbing", "hvac": "hvac", "roofing": "roofing", "electrician": "electrical", "landscaping": "landscaping",
       "cleaning": "cleaning", "pest": "pest", "autorepair": "auto_repair", "homecare": "home_care", "physio": "physio",
       "dental": "dental", "law": "legal", "medspa": "medspa", "renovation": "renovation", "chiro": "chiro",
       "massage": "massage", "optometry": "optometry"}
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
CENSUS_DAY = "2021-05-11"

def norm(s): return "-".join(str(s).strip().lower().split())
def d(v):
    """ISO date, or None when the sheet has no date (such rows are skipped, never guessed)."""
    if isinstance(v, datetime.datetime): return v.date().isoformat()
    s = str(v or "")[:10]
    return s if len(s) == 10 and s[4] == "-" and s[7] == "-" else None
def num(v):
    try: return None if v is None or v == "" else float(v)
    except (TypeError, ValueError): return None

def rows(wb, tab):
    it = wb[tab].iter_rows(values_only=True)
    head = [str(h).strip() if h is not None else "" for h in next(it)]
    return [dict(zip(head, r)) for r in it if any(c is not None for c in r)]

def busiest_mask(r):
    """Top 3 months by search volume as a 12-bit mask (bit 0 = January). None if no monthly data."""
    vals = [(num(r.get(m)), i) for i, m in enumerate(MONTHS)]
    vals = [(v, i) for v, i in vals if v is not None]
    if len(vals) < 12 or max(v for v, _ in vals) <= 0: return None
    top = sorted(vals, key=lambda x: -x[0])[:3]
    return sum(1 << i for _, i in top)

def main():
    planner, explorer, out = sys.argv[1], sys.argv[2], sys.argv[3]
    local = "--local" in sys.argv
    p = openpyxl.load_workbook(planner, read_only=True, data_only=True)
    e = openpyxl.load_workbook(explorer, read_only=True, data_only=True)

    # geo_id -> (level, code)
    geo = {}
    for r in rows(p, "Geo locations") + rows(e, "Local places"):
        gid, t, prov, name = r.get("geo_id"), r.get("type"), r.get("province"), r.get("name")
        if gid is None: continue
        gid = int(gid)
        if t == "country": geo[gid] = ("country", "CA")
        elif t == "province" and prov: geo[gid] = ("region", str(prov).upper())
        elif t == "city" and prov and name: geo[gid] = ("city", f"{norm(prov)}:{norm(name)}")

    out_rows, seen = [], set()
    def add(ind, gid, metric, p25, p50, p75, source, as_of):
        g = geo.get(gid)
        if not g: return
        key = (ind, g[0], g[1], metric, source)
        if key in seen: return
        seen.add(key)
        out_rows.append([ind, g[0], g[1], metric, p25, p50, p75, 1, source, as_of])

    kp = rows(p, "Geo data") + (rows(e, "Local geo data") if local else [])
    for r in kp:
        ind = IND.get(r.get("industry"))
        if not ind or r.get("geo_id") is None: continue
        gid, as_of = int(r["geo_id"]), d(r.get("period_end"))
        if not as_of: continue
        lo, hi, vol = num(r.get("cpc_low")), num(r.get("cpc_high")), num(r.get("avg_monthly_searches"))
        if lo and hi and lo <= hi: add(ind, gid, "cpc", round(lo * 100), None, round(hi * 100), "keyword_planner", as_of)
        if vol is not None: add(ind, gid, "monthly_searches", None, round(vol), None, "keyword_planner", as_of)
        m = busiest_mask(r)
        if m: add(ind, gid, "busiest_months", None, m, None, "keyword_planner", as_of)

    for r in rows(e, "Demographics"):
        if r.get("geo_id") is None: continue
        gid = int(r["geo_id"])
        hh, inc = num(r.get("private_households")), num(r.get("median_household_income_2020"))
        if hh: add("all", gid, "households", None, round(hh), None, "statcan", CENSUS_DAY)
        if inc: add("all", gid, "median_income", None, round(inc * 100), None, "statcan", CENSUS_DAY)

    # Google cost per lead from the planning model (estimate): cpc / click-to-lead
    for r in rows(p, "Benchmarks"):
        ind = IND.get(r.get("industry"))
        if not ind or r.get("platform") != "google" or r.get("market") != "all": continue
        cl, ch, tl, th = (num(r.get(k)) for k in ("cpc_low_cad", "cpc_high_cad", "click_to_lead_low", "click_to_lead_high"))
        if cl and ch and tl and th and d(r.get("last_updated")): add(ind, 2124, "cpl", round(cl / th * 100), None, round(ch / tl * 100), "paidmedia", d(r.get("last_updated")))

    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "benchmarks.csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(["industry", "geo_level", "geo_code", "metric", "p25", "p50", "p75", "n", "source", "as_of"])
        w.writerows([["" if v is None else v for v in r] for r in out_rows])

    # Value of a new client (estimate): one sale .. a typical customer's purchases
    as_of = max(x for x in (d(r.get("last_updated")) for r in rows(p, "Benchmarks")) if x)
    with open(os.path.join(out, "value_estimates.csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(["industry", "geo_code", "value_cents_low", "value_cents_high", "source", "as_of"])
        for r in rows(p, "Industries"):
            ind, sale, buys = IND.get(r.get("key")), num(r.get("avg_sale_cad")), num(r.get("purchases_per_customer")) or 1
            if ind and sale: w.writerow([ind, "CA", round(sale * 100), round(sale * max(buys, 1) * 100), "paidmedia", as_of])
    print(f"{len(out_rows)} benchmark rows -> {out}")

if __name__ == "__main__":
    main()

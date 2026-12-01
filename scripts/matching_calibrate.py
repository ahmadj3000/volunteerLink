"""Tune how the match score is turned into the displayed %.

Raw Titan cosine between a profile and an opportunity sits in a narrow band (right
matches ~0.45-0.75, irrelevant ~0.06-0.52), so even a perfect fit showed ~80% and one
penalty dropped it below "Strong". This script grid-searches the whole score shape:

    cal(x)   = clamp((x - lo) / (hi - lo), 0, 1)           similarity -> 0..1
    credit   = 1 for a listed skill, else clamp((cos(skill, profile) - slo) / (shi - slo))
    coverage = 1 - (1 - share)^2, share = mean credit, or ns when the opportunity lists no skills
    "mult":  score = cal(cosine) x (1 - w + w x coverage) x penalties
    "blend": score = (w' x cal(cosine) + (1 - w') x coverage) x penalties
    penalties = avail if the time doesn't fit, x loc if both places differ

Each setting is scored on two hand-labelled sets, both with live Titan vectors and the
real text builders (backend/volunteer/matching/embeddings.py):

  probes  scripts/matching_calibration_probes.json  target % bands per controlled case
  ranking scripts/matching_eval_data.json           graded relevance (ndcg, false positives)

Run from the repo root:
    AWS_PROFILE=vl-vol AWS_DEFAULT_REGION=us-east-1 python scripts/matching_calibrate.py
    ... --show lo,hi,avail,loc,slo,shi,mode,w,ns  every probe and ranking row for one setting

On start it checks that score() with service.py's constants equals the deployed code
(service.calibrate x service.match_factor) on every pair, so the two can't drift apart.
"""

import argparse
import itertools
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "backend", "volunteer"))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
os.environ.setdefault("BEDROCK_MODEL_ID", "amazon.titan-embed-text-v2:0")
os.environ.setdefault("EMBED_DIMENSIONS", "512")

import matching_eval as ev  # noqa: E402
from matching import embeddings, service, similarity  # noqa: E402

LIVE = (service.SIMILARITY_FLOOR, service.SIMILARITY_CEILING, service.AVAILABILITY_MISMATCH,
        service.LOCATION_MISMATCH, service.SOFT_SKILL_LOW, service.SOFT_SKILL_HIGH, "mult", service.SKILL_WEIGHT,
        service.NO_SKILLS_SHARE)


def prepare(pairs, vec):
    """Everything that doesn't depend on the tuned parameters."""
    out = []
    for vol, opp in pairs:
        pv = vec(embeddings.profile_text(vol))
        have = service._skill_set(vol["skills"])
        cos = similarity.cosine(pv, vec(embeddings.opportunity_text(opp)))
        skill_vectors = {s: vec(service.skill_text(s)) for s in service._skill_set(opp["skills"])}
        out.append({
            "cos": cos,
            "deployed": service.calibrate(cos) * service.match_factor(vol, opp, pv, skill_vectors),
            # per required skill: None = listed exactly, else cosine of "Skills: <skill>" to the profile
            "skills": [None if s in have else similarity.cosine(vec(service.skill_text(s)), pv)
                       for s in sorted(service._skill_set(opp["skills"]))],
            "avail": service.availability_fit(vol["availability"], opp["startAt"]),
            "place": service.same_place(vol.get("location"), opp.get("location")),
        })
    return out


def score(p, lo, hi, avail, loc, slo, shi, mode, w, ns=1.0):
    clamp = lambda x: min(1.0, max(0.0, x))
    cal = clamp((p["cos"] - lo) / (hi - lo))
    if p["skills"]:
        share = sum(1.0 if c is None else clamp((c - slo) / (shi - slo)) for c in p["skills"]) / len(p["skills"])
    else:
        share = ns
    coverage = 1 - (1 - share) ** 2
    base = cal * (1 - w + w * coverage) if mode == "mult" else w * cal + (1 - w) * coverage
    return base * (1 if p["avail"] else avail) * (1 if p["place"] else loc)


def load(vec):
    with open(os.path.join(ROOT, "scripts", "matching_calibration_probes.json"), encoding="utf-8") as f:
        probes = json.load(f)
    rows = [(c["opportunity"]["id"], kind, v, c["opportunity"])
            for c in probes["cases"] for kind, v in c["volunteers"].items()]
    with open(os.path.join(ROOT, "scripts", "matching_eval_data.json"), encoding="utf-8") as f:
        data = json.load(f)
    pairs = [(v, o) for v in data["volunteers"] for o in data["opportunities"]]
    return probes["targets"], rows, prepare([(v, o) for _, _, v, o in rows], vec), data, pairs, prepare(pairs, vec)


def evaluator(targets, rows, probe_pre, data, pairs, rank_pre):
    def evaluate(params, show=False):
        ok = 0
        for (oid, kind, _, _), p in zip(rows, probe_pre):
            pct = round(100 * score(p, *params))
            lo_t, hi_t = targets[kind]
            ok += lo_t <= pct <= hi_t
            if show:
                print(f"  {oid} {kind:15s} cos={p['cos']:.3f} -> {pct:3d}%  target {lo_t}-{hi_t} "
                      f"{'ok' if lo_t <= pct <= hi_t else 'MISS'}")
        per_vol, rel, irr = {}, [], []
        for (vol, opp), p in zip(pairs, rank_pre):
            s = round(score(p, *params), 4)
            per_vol.setdefault(vol["id"], []).append((s, -p["cos"], opp["id"]))
            g = vol["relevant"].get(opp["id"], 0)
            if g == 2:
                rel.append(s)
            elif g == 0:
                irr.append(s)
        nd, best = [], []
        for vol in data["volunteers"]:
            ranked = [i for _, _, i in sorted(per_vol[vol["id"]], key=lambda x: (-x[0], x[1], x[2]))]
            nd.append(ev.ndcg_at(ranked, vol["relevant"]))
            best.append(vol["relevant"].get(ranked[0], 0) == 2)
        m = lambda xs: sum(xs) / len(xs) if xs else 0.0
        return {"probes": ok, "ndcg": round(m(nd), 3), "best": sum(best), "rel": round(100 * m(rel)),
                "rel_min": round(100 * min(rel, default=0)), "irr": round(100 * m(irr)), "irr_max": round(100 * max(irr, default=0)),
                "irr_good": sum(s >= 0.55 for s in irr), "irr_fair": sum(s >= 0.40 for s in irr),
                "rel_low": sum(s < 0.40 for s in rel)}
    return evaluate


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--show", help="lo,hi,avail,loc,slo,shi,mode,w,ns (9 values, e.g. 0.15,0.55,0.85,0.85,0.30,0.40,mult,0.7,1.0)")
    args = ap.parse_args()
    cache_path = os.path.join(ROOT, "scripts", ".matching_eval_cache.json")
    cache = ev.load_cache(cache_path)
    vec = ev.embedder(cache)
    targets, rows, probe_pre, data, pairs, rank_pre = load(vec)
    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(cache, f)
    evaluate = evaluator(targets, rows, probe_pre, data, pairs, rank_pre)
    drift = [abs(score(p, *LIVE) - p["deployed"]) for p in probe_pre + rank_pre]
    assert max(drift) < 1e-9, f"score() no longer matches service.py (max diff {max(drift)})"
    print(f"score() matches the deployed code on all {len(drift)} pairs")

    if args.show:
        *nums, mode, w, ns = args.show.split(",")
        print(json.dumps(evaluate((*map(float, nums), mode, float(w), float(ns)), show=True)))
        return

    n = len(rows)
    fmt = lambda p, r: (f"{p[0]:.2f} {p[1]:.2f} {p[2]:.2f} {p[3]:.2f} {p[4]:.2f} {p[5]:.2f} {p[6]:>5} {p[7]:.1f} | "
                        f"{r['probes']:2d}/{n} ndcg {r['ndcg']:.3f} best {r['best']}/12 rel {r['rel']} (min {r['rel_min']}) "
                        f"irr {r['irr']} (max {r['irr_max']}, >=40: {r['irr_fair']}) rel<40 {r['rel_low']}")
    print("lo   hi   avail loc  slo  shi   mode  w   |")
    print(fmt(LIVE, evaluate(LIVE)), " <- service.py now")
    grid = [p for p in itertools.product(
        [0.10, 0.15, 0.20], [0.50, 0.55, 0.60], [0.80, 0.85, 0.90], [0.80, 0.85, 0.90],
        [0.22, 0.26, 0.30], [0.40, 0.45, 0.50], ["mult", "blend"], [0.4, 0.5, 0.6, 0.7, 0.8])]
    results = [(p, evaluate(p)) for p in grid]
    # Ranking no worse than before, best match first for everyone, no irrelevant item
    # shown Good (with a margin), no right match shown Low.
    good = [(p, r) for p, r in results if r["ndcg"] >= 0.95 and r["best"] == 12
            and r["irr_max"] <= 52 and r["rel_low"] == 0]
    good.sort(key=lambda pr: (-pr[1]["probes"], pr[1]["irr_fair"], -pr[1]["ndcg"], pr[1]["irr"]))
    print(f"\n{len(good)} of {len(results)} settings meet the constraints; best 15:")
    for p, r in good[:15]:
        print(fmt(p, r))


if __name__ == "__main__":
    main()

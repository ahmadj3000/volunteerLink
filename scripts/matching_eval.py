"""Offline evaluation of VolunteerLink matching against hand-labelled data.

Uses the real text builders from backend/volunteer/matching and live Titan embeddings,
then scores several formula variants on the same vectors.

Run from the repo root (Volunteer account credentials, Bedrock Titan access):

    AWS_PROFILE=vl-vol AWS_DEFAULT_REGION=us-east-1 python scripts/matching_eval.py [--cache PATH]

Metrics, per volunteer then averaged:
  ndcg@3        graded ranking quality of the top 3 (1.0 = ideal order)
  top1_ok       share of volunteers whose first result is relevant (grade 1 or 2)
  top1_best     share whose first result is a grade-2 ("should be on top") item
  rel_mean      mean displayed score of grade-2 items
  irr_mean      mean displayed score of irrelevant items
  irr_good      irrelevant items shown as "Good" or better (>= 55%)
  rel_low       grade-2 items shown as "Low" (< 40%)
"""

import argparse
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "backend", "volunteer"))
os.environ.setdefault("BEDROCK_MODEL_ID", "amazon.titan-embed-text-v2:0")
os.environ.setdefault("EMBED_DIMENSIONS", "512")

from matching import embeddings, similarity  # noqa: E402
from matching.service import availability_fit, AVAILABILITY_MISMATCH  # noqa: E402


def load_cache(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def embedder(cache):
    def vec(text):
        if text not in cache:
            cache[text] = embeddings.embed(text)
        return cache[text]
    return vec


def norm(s):
    return str(s).strip().lower()


# --- skill share variants ---

def share_exact(mine, required, vec):
    req = {norm(x) for x in required if norm(x)}
    if not req:
        return None
    have = {norm(x) for x in mine if norm(x)}
    return len(req & have) / len(req)


def share_semantic(threshold):
    """A required skill counts as matched when any volunteer skill is that close in
    meaning (cosine of the bare skill words), or is the same word."""
    def share(mine, required, vec):
        req = sorted({norm(x) for x in required if norm(x)})
        if not req:
            return None
        have = sorted({norm(x) for x in mine if norm(x)})
        if not have:
            return 0.0
        hits = 0
        for r in req:
            best = max(1.0 if r == h else similarity.cosine(vec(r), vec(h)) for h in have)
            hits += best >= threshold
        return hits / len(req)
    return share


def share_soft_profile(lo=0.22, hi=0.40):
    """Exact skill = full credit. Otherwise partial credit from how close the bare
    skill ("Skills: <skill>") is to the volunteer's whole profile text, scaled so
    lo or below is 0 and hi or above is 1. Catches synonyms like paramedic / first aid
    that bare skill-to-skill similarity misses."""
    def share(mine, required, vec, profile_vec=None):
        req = sorted({norm(x) for x in required if norm(x)})
        if not req:
            return None
        have = {norm(x) for x in mine if norm(x)}
        total = 0.0
        for r in req:
            if r in have:
                total += 1.0
            elif profile_vec is not None:
                c = similarity.cosine(vec(f"Skills: {r}"), profile_vec)
                total += min(1.0, max(0.0, (c - lo) / (hi - lo)))
        return total / len(req)
    share.wants_profile = True
    return share


def curve(share):
    """Diminishing returns: covering part of the skills earns more than its share."""
    return 1 - (1 - share) ** 2


def same_place(a, b):
    a, b = norm(a or ""), norm(b or "")
    if not a or not b:
        return True
    return a in b or b in a


def make_variant(name, share_fn, skill_weight=0.5, no_skill_share=1.0, location_factor=1.0,
                 use_avail=True, use_curve=False):
    def score(vol, opp, cos, vec):
        if getattr(share_fn, "wants_profile", False):
            s = share_fn(vol["skills"], opp["skills"], vec, vec(embeddings.profile_text(vol)))
        else:
            s = share_fn(vol["skills"], opp["skills"], vec)
        s = no_skill_share if s is None else (curve(s) if use_curve else s)
        f = 1 - skill_weight + skill_weight * s
        if use_avail and not availability_fit(vol["availability"], opp["startAt"]):
            f *= AVAILABILITY_MISMATCH
        if not same_place(vol.get("location"), opp.get("location")):
            f *= location_factor
        return cos * f
    score.name = name
    return score


def ndcg_at(ranked_ids, grades, k=3):
    dcg = sum(grades.get(i, 0) / math.log2(n + 2) for n, i in enumerate(ranked_ids[:k]))
    ideal = sorted(grades.values(), reverse=True)[:k]
    idcg = sum(g / math.log2(n + 2) for n, g in enumerate(ideal))
    return dcg / idcg if idcg else 0.0


def evaluate(data, vec, variant, show=False):
    opps = data["opportunities"]
    rows = {"ndcg@3": [], "top1_ok": [], "top1_best": [], "rel": [], "irr": [], "irr_good": 0, "rel_low": 0}
    for vol in data["volunteers"]:
        pv = vec(embeddings.profile_text(vol))
        grades = vol["relevant"]
        scored = []
        for o in opps:
            cos = similarity.cosine(pv, vec(embeddings.opportunity_text(o)))
            scored.append((round(variant(vol, o, cos, vec), 4), o["id"]))
        scored.sort(key=lambda x: (-x[0], x[1]))
        ids = [i for _, i in scored]
        rows["ndcg@3"].append(ndcg_at(ids, grades))
        rows["top1_ok"].append(grades.get(ids[0], 0) >= 1)
        rows["top1_best"].append(grades.get(ids[0], 0) == 2)
        for sc, i in scored:
            g = grades.get(i, 0)
            if g == 2:
                rows["rel"].append(sc)
                rows["rel_low"] += sc < 0.40
            elif g == 0:
                rows["irr"].append(sc)
                rows["irr_good"] += sc >= 0.55
        if show:
            top = ", ".join(f"{i}{'*' * grades.get(i, 0)} {round(sc * 100)}" for sc, i in scored[:4])
            print(f"    {vol['id']:24s} {top}")
    mean = lambda xs: sum(xs) / len(xs) if xs else 0.0
    return {
        "ndcg@3": round(mean(rows["ndcg@3"]), 3),
        "top1_ok": round(mean(rows["top1_ok"]), 2),
        "top1_best": round(mean(rows["top1_best"]), 2),
        "rel_mean": round(100 * mean(rows["rel"])),
        "irr_mean": round(100 * mean(rows["irr"])),
        "irr_good": rows["irr_good"],
        "rel_low": rows["rel_low"],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=os.path.join(ROOT, "scripts", "matching_eval_data.json"))
    parser.add_argument("--cache", default=os.path.join(ROOT, "scripts", ".matching_eval_cache.json"))
    parser.add_argument("--show", action="store_true", help="print each volunteer's top 4 per variant")
    args = parser.parse_args()

    with open(args.data, encoding="utf-8") as f:
        data = json.load(f)
    cache = load_cache(args.cache)
    vec = embedder(cache)

    variants = [
        make_variant("A similarity only", share_exact, skill_weight=0.0, use_avail=False),
        make_variant("B live today (exact skills, avail)", share_exact),
        make_variant("C skill-to-skill semantic >=0.6", share_semantic(0.6)),
        make_variant("F exact, skill weight 0.3", share_exact, skill_weight=0.3),
        make_variant("G soft skill-to-profile", share_soft_profile()),
        make_variant("H exact + curve", share_exact, use_curve=True),
        make_variant("I soft + curve", share_soft_profile(), use_curve=True),
        make_variant("J I + location x0.9", share_soft_profile(), use_curve=True, location_factor=0.9),
        make_variant("K J + no-skill share 0.5", share_soft_profile(), use_curve=True, location_factor=0.9, no_skill_share=0.5),
        make_variant("L J + no-skill share 0.75", share_soft_profile(), use_curve=True, location_factor=0.9, no_skill_share=0.75),
    ]
    from matching import service

    def live_service(vol, opp, cos, vec):
        """The formula exactly as deployed (service.match_factor)."""
        skill_vectors = {s: vec(service.skill_text(s)) for s in service._skill_set(opp["skills"])}
        return service.calibrate(cos) * service.match_factor(vol, opp, vec(embeddings.profile_text(vol)), skill_vectors)
    # Not comparable with A-L above: those are raw cosine x factors, S is calibrated
    # (service.calibrate) like the app. matching_calibrate.py compares like with like.
    live_service.name = "S deployed code (calibrated %)"
    variants.append(live_service)

    print(f"{'variant':38s} ndcg@3 top1_ok top1_best rel_mean irr_mean irr_good rel_low")
    for v in variants:
        r = evaluate(data, vec, v)
        print(f"{v.name:38s} {r['ndcg@3']:6.3f} {r['top1_ok']:7.2f} {r['top1_best']:9.2f} "
              f"{r['rel_mean']:8d} {r['irr_mean']:8d} {r['irr_good']:8d} {r['rel_low']:7d}")
        if args.show:
            evaluate(data, vec, v, show=True)

    with open(args.cache, "w", encoding="utf-8") as f:
        json.dump(cache, f)


if __name__ == "__main__":
    main()

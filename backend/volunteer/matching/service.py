"""Matching logic: rank applicants, recommend opportunities, sync the index.
Owned by Tarek.

Public function for Ahmad's applicants code (same container, plain call):

    rank_volunteers(opportunity_id, volunteer_ids)
      -> [{"volunteerId": str, "score": float | None}]
         highest score first; equal scores ordered by volunteerId;
         volunteers without a vector last, in the order given, score None.
         Every id given comes back exactly once (duplicates collapsed).
         Never raises: if anything fails, everyone comes back unscored.
"""

from datetime import datetime, timezone

from matching import embeddings, similarity, store
from matching.embeddings import EmbeddingUnavailable

# At most this many Bedrock calls inside one request, so a cold start (many
# missing vectors) can't make a page slow. The rest are filled next time.
MAX_LAZY_EMBEDS = 10
# Separate, same-size limit for the per-skill vectors used by the skills credit.
MAX_LAZY_SKILL_EMBEDS = 10


def _log(message):
    print(f"matching: {message}", flush=True)


# --- vectors, made lazily ---

def volunteer_vector(volunteer_id, profile, stored=None, budget=None):
    """The current vector for this profile, embedding it if needed.
    Returns None if there's no usable text or Bedrock is unavailable."""
    text = embeddings.profile_text(profile or {})
    if not text:
        return None
    source_hash = embeddings.text_hash(text)
    vector = embeddings.vector_of(stored, source_hash)
    if vector is not None:
        return vector
    if budget is not None:
        if budget[0] <= 0:
            return None
        budget[0] -= 1
    try:
        vector, record = embeddings.new_record(text)
    except EmbeddingUnavailable as error:
        _log(f"embedding volunteer failed: {error}")
        return None
    try:
        store.put_volunteer_embedding(volunteer_id, record)
    except Exception as error:  # caching failed; the vector is still good for this request
        _log(f"saving volunteer vector failed: {type(error).__name__}")
    return vector


def opportunity_vector(item, budget=None):
    """The current vector for an index row, embedding it if needed."""
    text = embeddings.opportunity_text(item)
    if not text:
        return None
    vector = embeddings.vector_of(item, embeddings.text_hash(text))
    if vector is not None:
        return vector
    if budget is not None:
        if budget[0] <= 0:
            return None
        budget[0] -= 1
    try:
        vector, record = embeddings.new_record(text)
    except EmbeddingUnavailable as error:
        _log(f"embedding opportunity failed: {error}")
        return None
    try:
        store.attach_opportunity_embedding(item["opportunityId"], item["updatedAt"], record)
    except Exception as error:
        _log(f"saving opportunity vector failed: {type(error).__name__}")
    return vector


def skill_text(skill):
    """What we embed for one required skill. The label matches profile_text's line."""
    return f"Skills: {skill}"


def opportunity_skill_vectors(item, budget=None):
    """{skill: vector} for the opportunity's required skills (normalized names).
    Uses the vectors stored on the index row, makes missing ones within the budget
    and stores the result. Whatever can't be made now is simply absent: those
    skills then count only on an exact match until a later request fills them."""
    required = sorted(_skill_set(item.get("skills")))
    if not required:
        return {}
    stored = item.get("skillEmbeddings") or {}
    vectors = {}
    try:
        same_size = int(stored.get("dimensions", 0) or 0) == embeddings.dimensions()
    except (TypeError, ValueError):
        same_size = False
    if stored.get("modelId") == embeddings.model_id() and same_size:
        for skill, blob in (stored.get("vectors") or {}).items():
            vector = similarity.unpack(blob)
            if skill in required and vector is not None and len(vector) == embeddings.dimensions():
                vectors[skill] = vector
    made = False
    for skill in [x for x in required if x not in vectors]:
        if budget is not None:
            if budget[0] <= 0:
                break
            budget[0] -= 1
        try:
            vectors[skill] = embeddings.embed(skill_text(skill))
            made = True
        except EmbeddingUnavailable as error:
            _log(f"embedding skill failed: {error}")
            break
    if made and item.get("opportunityId") and item.get("updatedAt"):
        record = {
            "modelId": embeddings.model_id(),
            "dimensions": embeddings.dimensions(),
            "vectors": {skill: similarity.pack(v) for skill, v in vectors.items()},
        }
        try:
            store.attach_skill_embeddings(item["opportunityId"], item["updatedAt"], record)
        except Exception as error:
            _log(f"saving skill vectors failed: {type(error).__name__}")
    return vectors


def refresh_volunteer_embedding(volunteer_id):
    """Optional hook: run after a profile save (e.g. as a FastAPI BackgroundTask)
    so the vector is ready before the next ranking. Never raises."""
    try:
        profile = store.get_profile(volunteer_id)
        if profile:
            volunteer_vector(volunteer_id, profile, store.get_volunteer_embedding(volunteer_id))
    except Exception as error:
        _log(f"refresh failed: {type(error).__name__}")


# --- 1. ranking applicants (called by Ahmad's applicants code) ---

# --- availability ---
# Embeddings capture meaning well but hard constraints weakly, so availability is
# also applied as a rule: when the opportunity's day/time is outside what the
# volunteer chose, its score is multiplied by this factor. The text sent to Titan
# carries the same information, so this only settles what the vectors can't.
AVAILABILITY_MISMATCH = 0.85


def availability_fit(volunteer_availability, start_at):
    """True when the start fits the volunteer's chosen days/times, or when either
    side says nothing about time. "emergency" is not a time slot, so it is ignored."""
    wanted = {a for a in (volunteer_availability or []) if a != "emergency"}
    slot = embeddings.availability_of(start_at)
    if not wanted or not slot:
        return True
    return slot[0] in wanted or ("evenings" in slot and "evenings" in wanted)


# --- skills and location ---
# Text similarity alone rates two short profiles as close even when few skills are
# shared (a live case: 1 of 5 skills scored 68%), so the required skills are blended in:
#
#   credit(skill) = 1 if the volunteer lists it (trimmed, lower-case: same rule as the
#                   frontend's "How you match" panel), otherwise partial credit from how
#                   close "Skills: <skill>" is to the volunteer's whole profile vector,
#                   scaled so SOFT_SKILL_LOW or less is 0 and SOFT_SKILL_HIGH or more is 1.
#                   This catches synonyms (paramedic / first aid); comparing bare skill
#                   words to each other does not (Titan rates those 0.07 to 0.33).
#   share         = mean credit over the required skills; 1.0 when none are listed
#   coverage      = 1 - (1 - share)^2   (diminishing returns: one of three key skills
#                   for a multi-role opportunity still counts for a lot)
#   score         = calibrate(similarity) x (1 - SKILL_WEIGHT + SKILL_WEIGHT x coverage)
#                   x AVAILABILITY_MISMATCH if the time doesn't fit
#                   x LOCATION_MISMATCH if both places are given and differ
#
# calibrate() stretches Titan's narrow cosine band onto 0..1: unrelated pairs sit near
# 0.15-0.30 and excellent fits near 0.55-0.75, so raw cosine made a perfect fit show ~80%
# and one penalty pushed it below "Strong" (a live 5-of-5-skills case showed 69%). It
# runs before the factors, so a penalty always shows: a wrong day caps a match at 85%.
#
# Tuned with scripts/matching_calibrate.py on two hand-labelled sets, live Titan:
# 66 calibration probes (ideal volunteer + one change at a time, incl. bio-less
# profiles and skill-less postings; target bands written first) and
# scripts/matching_eval.py's 12 volunteers x 16 opportunities. Result: 60 of 66 probes
# in target (previous formula 30), right matches 86% on average (was 61%) and none shown
# "Low", irrelevant 9% (was 16%) with none shown "Good", best match first for all 12.
# 1,165 of 7,290 settings met the same constraints; every top one raised SOFT_SKILL_LOW
# to 0.30. Below that, nonsense or unrelated skill words got partial credit against
# short profiles (a live posting's "sskkd" earned 0.69). NO_SKILLS_SHARE stays 1.0:
# unrelated volunteers scored 12-20% on skill-less postings, and lowering it only
# pulled down the volunteers who fit.
SKILL_WEIGHT = 0.7
SOFT_SKILL_LOW = 0.30
SOFT_SKILL_HIGH = 0.40
LOCATION_MISMATCH = 0.85
SIMILARITY_FLOOR = 0.15
SIMILARITY_CEILING = 0.55
NO_SKILLS_SHARE = 1.0


def calibrate(similarity_score):
    """Cosine -> 0..1: SIMILARITY_FLOOR or less is 0, SIMILARITY_CEILING or more is 1."""
    span = SIMILARITY_CEILING - SIMILARITY_FLOOR
    return min(1.0, max(0.0, (similarity_score - SIMILARITY_FLOOR) / span))


def _skill_set(skills):
    return {str(x).strip().lower() for x in (skills or []) if str(x).strip()}


def skill_share(volunteer_skills, required_skills):
    """Share (0..1) of the required skills the volunteer has; 1.0 when none are required."""
    required = _skill_set(required_skills)
    if not required:
        return 1.0
    return len(required & _skill_set(volunteer_skills)) / len(required)


def soft_skill_credit(cosine):
    span = SOFT_SKILL_HIGH - SOFT_SKILL_LOW
    return min(1.0, max(0.0, (cosine - SOFT_SKILL_LOW) / span))


def skill_coverage(volunteer_skills, required_skills, profile_vector=None, skill_vectors=None):
    """0..1 after the diminishing-returns curve. When nothing is required the share is
    NO_SKILLS_SHARE (1.0: no skill penalty, so calibrated similarity alone decides; see
    the tuning note above for why it isn't lower).
    Without vectors (Bedrock down, or not made yet) only exact matches count."""
    required = sorted(_skill_set(required_skills))
    if not required:
        return 1 - (1 - NO_SKILLS_SHARE) ** 2
    have = _skill_set(volunteer_skills)
    total = 0.0
    for skill in required:
        if skill in have:
            total += 1.0
        elif profile_vector is not None and skill in (skill_vectors or {}):
            total += soft_skill_credit(similarity.cosine(skill_vectors[skill], profile_vector))
    share = total / len(required)
    return 1 - (1 - share) ** 2


def same_place(a, b):
    """True unless both places are given and neither contains the other
    ("Beirut" and "beirut verdun" count as the same place)."""
    a, b = str(a or "").strip().lower(), str(b or "").strip().lower()
    return not a or not b or a in b or b in a


def match_factor(profile, opportunity, profile_vector=None, skill_vectors=None):
    """Multiplier applied to the similarity: skills, availability, location."""
    coverage = skill_coverage(profile.get("skills"), opportunity.get("skills"), profile_vector, skill_vectors)
    factor = 1 - SKILL_WEIGHT + SKILL_WEIGHT * coverage
    if not availability_fit(profile.get("availability"), opportunity.get("startAt")):
        factor *= AVAILABILITY_MISMATCH
    if not same_place(profile.get("location"), opportunity.get("location")):
        factor *= LOCATION_MISMATCH
    return factor


def apply_factors(ranked, factors):
    """ranked: [(id, cosine | None)] from similarity.rank; factors: {id: multiplier}.
    Calibrates each cosine, scales it (rounded to 4 places like rank()), then re-sorts
    the same way rank() does (highest first, ties by id, unscored last in their original
    order). Scores clamped to the same value (0 below the floor, the factor above the
    ceiling) are ordered by cosine x factor, so fit still separates them."""
    unclamped = {i: s * factors.get(i, 1.0) for i, s in ranked if s is not None}
    adjusted = [(i, s if s is None else round(calibrate(s) * factors.get(i, 1.0), 4)) for i, s in ranked]
    scored = sorted((x for x in adjusted if x[1] is not None), key=lambda x: (-x[1], -unclamped[x[0]], x[0]))
    return scored + [x for x in adjusted if x[1] is None]


def apply_availability(ranked, fits):
    """Availability only: fits is {id: bool}; a misfit is multiplied by AVAILABILITY_MISMATCH."""
    return apply_factors(ranked, {i: 1.0 if ok else AVAILABILITY_MISMATCH for i, ok in fits.items()})


def rank_volunteers(opportunity_id, volunteer_ids):
    ids = list(dict.fromkeys(volunteer_ids))
    unranked = [{"volunteerId": v, "score": None} for v in ids]
    if not ids:
        return []
    try:
        budget = [MAX_LAZY_EMBEDS]
        opportunity = store.get_opportunity(opportunity_id)
        target = opportunity_vector(opportunity, budget) if opportunity else None
        if target is None:
            return unranked
        profiles = store.get_profiles(ids)
        stored = store.get_volunteer_embeddings(ids)
        candidates = [
            (v, volunteer_vector(v, profiles.get(v), stored.get(v), budget) if v in profiles else None)
            for v in ids
        ]
        skill_vectors = opportunity_skill_vectors(opportunity, [MAX_LAZY_SKILL_EMBEDS])
        vectors = dict(candidates)
        factors = {v: match_factor(profiles[v], opportunity, vectors.get(v), skill_vectors)
                   for v in ids if v in profiles}
        ranked = apply_factors(similarity.rank(target, candidates), factors)
        return [{"volunteerId": v, "score": s} for v, s in ranked]
    except Exception as error:
        _log(f"rank_volunteers fell back to unranked: {type(error).__name__}")
        return unranked


# --- 2. recommendations for the signed-in volunteer ---

def _parse_time(value):
    try:
        moment = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None
    return moment if moment.tzinfo else None


def is_recommendable(item, now):
    """Open and not started yet (applying to a started one is refused anyway)."""
    start = _parse_time(item.get("startAt"))
    return item.get("status") == "open" and start is not None and start > now


def recommend(volunteer_id, limit):
    """Returns {"items": [...], "ranked": bool, "reason": str | None}.
    Store errors propagate (the app turns them into 503); Bedrock errors don't."""
    now = datetime.now(timezone.utc)
    opportunities = [o for o in store.open_opportunities() if is_recommendable(o, now)]

    def row(item, score):
        return {
            "opportunityId": item["opportunityId"],
            "title": item.get("title"),
            "location": item.get("location"),
            "startAt": item.get("startAt"),
            "score": score,
        }

    profile = store.get_profile(volunteer_id)
    target = None
    reason = None
    if not profile or not embeddings.profile_text(profile):
        # No profile, or nothing to match on (e.g. only a name and location): the
        # browser asks for skills and availability, rather than blaming Bedrock.
        reason = "profile_missing"
    else:
        target = volunteer_vector(volunteer_id, profile, store.get_volunteer_embedding(volunteer_id))
        if target is None:
            reason = "matching_unavailable"

    if target is None:
        # Fallback: soonest first, unscored. Still useful, never an error.
        opportunities.sort(key=lambda o: (o["startAt"], o["opportunityId"]))
        return {"items": [row(o, None) for o in opportunities[:limit]],
                "ranked": False, "reason": reason}

    budget = [MAX_LAZY_EMBEDS]
    by_id = {o["opportunityId"]: o for o in opportunities}
    candidates = [(o["opportunityId"], opportunity_vector(o, budget)) for o in opportunities]
    skill_budget = [MAX_LAZY_SKILL_EMBEDS]
    factors = {o["opportunityId"]: match_factor(profile, o, target, opportunity_skill_vectors(o, skill_budget))
               for o in opportunities}
    ranked = apply_factors(similarity.rank(target, candidates), factors)
    return {"items": [row(by_id[i], s) for i, s in ranked[:limit]],
            "ranked": True, "reason": None}


# --- 3. keeping the opportunity index in sync ---

def normalize_time(moment):
    """Fixed-width UTC string, so plain string comparison in DynamoDB
    conditions orders versions correctly."""
    return moment.astimezone(timezone.utc).isoformat(timespec="microseconds")


def upsert_opportunity(opportunity_id, fields):
    """Save one opportunity sent by the NGO backend. Idempotent:
    same or older updatedAt -> nothing changes. Returns (result, item)."""
    item = {
        "opportunityId": opportunity_id,
        "ngoId": fields["ngoId"],
        "title": fields["title"],
        "description": fields["description"],
        "location": fields["location"],
        "skills": list(dict.fromkeys(s.lower() for s in fields["skills"])),
        "startAt": normalize_time(fields["startAt"]),
        "endAt": normalize_time(fields["endAt"]),
        "status": fields["status"],
        "updatedAt": normalize_time(fields["updatedAt"]),
        "syncedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }

    existing = store.get_opportunity(opportunity_id)
    if existing and existing.get("updatedAt", "") >= item["updatedAt"]:
        return ("unchanged" if existing["updatedAt"] == item["updatedAt"] else "stale"), None

    # Same text as before (e.g. only the status changed)? Keep the vector.
    source_hash = embeddings.text_hash(embeddings.opportunity_text(item))
    if existing and embeddings.is_current(existing, source_hash):
        item.update({k: existing[k] for k in embeddings.RECORD_FIELDS})
    # Skill vectors depend only on the skill word, so they survive any edit. Vectors
    # for skills that were removed are ignored, and dropped at the next save.
    if existing and existing.get("skillEmbeddings"):
        item["skillEmbeddings"] = existing["skillEmbeddings"]

    if not store.put_opportunity_if_newer(item):
        return "unchanged", None  # a newer or equal version won a race
    return ("updated" if existing else "created"), item


def embed_opportunity_later(item):
    """Background step after an upsert: never blocks or fails the sync call."""
    try:
        opportunity_vector(item)
        opportunity_skill_vectors(item)
    except Exception as error:
        _log(f"background opportunity embed failed: {type(error).__name__}")

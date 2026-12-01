"""Matching service + routes. DynamoDB and Bedrock are faked in memory.

Run with:  cd backend/volunteer && python -m pytest tests/test_matching.py
"""

import os

os.environ.setdefault("COGNITO_USER_POOL_ID", "us-east-1_test")
os.environ.setdefault("COGNITO_CLIENT_ID", "test-client")

import copy
import hashlib
import math
from datetime import datetime, timedelta, timezone

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient

import auth
from main import app
from matching import embeddings, service, store

client = TestClient(app)
CALLER = "arn:aws:sts::170813308606:assumed-role/vl-volunteer-internal-api-caller/vl-ngo-api"
INTERNAL = {"x-vl-caller-arn": CALLER}
DIMS = 256


def future(days=7):
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def past(days=1):
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


# --- fakes ---

def word_vector(text):
    """Deterministic stand-in for Titan: bag of words hashed into 256 slots,
    normalized. Texts sharing words point the same way."""
    v = [0.0] * DIMS
    for word in text.lower().replace(",", " ").replace(":", " ").split():
        v[int(hashlib.md5(word.encode()).hexdigest(), 16) % DIMS] += 1.0
    norm = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / norm for x in v]


class FakeStore:
    def __init__(self):
        self.profiles, self.vectors, self.index = {}, {}, {}
        self.fail = False

    def _check(self):
        if self.fail:
            raise ClientError({"Error": {"Code": "InternalServerError", "Message": "x"}}, "Op")

    def get_profile(self, vid):
        self._check()
        return copy.deepcopy(self.profiles.get(vid))

    def get_profiles(self, ids):
        self._check()
        return {i: copy.deepcopy(self.profiles[i]) for i in ids if i in self.profiles}

    def get_volunteer_embedding(self, vid):
        return copy.deepcopy(self.vectors.get(vid))

    def get_volunteer_embeddings(self, ids):
        return {i: copy.deepcopy(self.vectors[i]) for i in ids if i in self.vectors}

    def put_volunteer_embedding(self, vid, record):
        self.vectors[vid] = {"volunteerId": vid, **record}

    def get_opportunity(self, oid):
        self._check()
        return copy.deepcopy(self.index.get(oid))

    def put_opportunity_if_newer(self, item):
        old = self.index.get(item["opportunityId"])
        if old and not old["updatedAt"] < item["updatedAt"]:
            return False
        self.index[item["opportunityId"]] = copy.deepcopy(item)
        return True

    def attach_opportunity_embedding(self, oid, updated_at, record):
        row = self.index.get(oid)
        if not row or row["updatedAt"] != updated_at:
            return False
        row.update(record)
        return True

    def attach_skill_embeddings(self, oid, updated_at, record):
        row = self.index.get(oid)
        if not row or row["updatedAt"] != updated_at:
            return False
        row["skillEmbeddings"] = copy.deepcopy(record)
        return True

    def open_opportunities(self):
        self._check()
        return [copy.deepcopy(o) for o in self.index.values() if o.get("status") == "open"]


@pytest.fixture
def db(monkeypatch):
    fake = FakeStore()
    for name in ("get_profile", "get_profiles", "get_volunteer_embedding", "get_volunteer_embeddings",
                 "put_volunteer_embedding", "get_opportunity", "put_opportunity_if_newer",
                 "attach_opportunity_embedding", "attach_skill_embeddings", "open_opportunities"):
        monkeypatch.setattr(store, name, getattr(fake, name))
    return fake


class FakeTitan:
    def __init__(self):
        self.calls = 0
        self.down = False

    def embed(self, text):
        self.calls += 1
        if self.down:
            raise embeddings.EmbeddingUnavailable("ThrottlingException")
        return word_vector(text)


@pytest.fixture
def titan(monkeypatch):
    monkeypatch.setenv("EMBED_DIMENSIONS", str(DIMS))
    monkeypatch.delenv("BEDROCK_MODEL_ID", raising=False)
    fake = FakeTitan()
    monkeypatch.setattr(embeddings, "embed", fake.embed)
    return fake


@pytest.fixture
def as_user():
    def login(sub="vol-1", groups=("volunteer",)):
        app.dependency_overrides[auth.current_user] = lambda: {"userId": sub, "groups": list(groups)}
    yield login
    app.dependency_overrides.clear()


@pytest.fixture
def ngo_backend(monkeypatch):
    monkeypatch.setenv("NGO_BACKEND_CALLER_ARN", CALLER)


def add_opportunity(db, oid, title, skills, status="open", start=None, description=None):
    db.index[oid] = {
        "opportunityId": oid, "ngoId": "ngo-1", "title": title,
        "description": description or f"Help with {title.lower()}.",
        "location": "Beirut", "skills": skills, "startAt": start or future(),
        "endAt": future(30), "status": status, "updatedAt": "2026-11-20T10:00:00.000000+00:00",
    }


def sync_body(**overrides):
    body = {
        "ngoId": "ngo-1", "title": "Shelter kitchen", "description": "Cook hot meals for families.",
        "location": "Tripoli", "skills": ["Cooking", "cooking"], "startAt": future(),
        "endAt": future(8), "status": "open", "updatedAt": "2026-11-27T10:00:00+00:00",
    }
    body.update(overrides)
    return body


# --- rank_volunteers (Ahmad's applicants code calls this) ---

@pytest.fixture
def applicants(db, titan):
    add_opportunity(db, "opp-1", "First aid tent", ["first aid", "nursing"])
    db.profiles["medic"] = {"volunteerId": "medic", "skills": ["first aid", "nursing"]}
    db.profiles["driver"] = {"volunteerId": "driver", "skills": ["driving"]}
    db.profiles["mixed"] = {"volunteerId": "mixed", "skills": ["first aid", "driving"]}
    return db


def test_rank_orders_best_match_first(applicants):
    out = service.rank_volunteers("opp-1", ["driver", "mixed", "medic"])
    assert [r["volunteerId"] for r in out] == ["medic", "mixed", "driver"]
    scores = [r["score"] for r in out]
    assert scores == sorted(scores, reverse=True)
    assert all(isinstance(s, float) for s in scores)


def test_rank_volunteer_without_profile_goes_last_with_null_score(applicants):
    out = service.rank_volunteers("opp-1", ["ghost", "driver", "medic"])
    assert out[-1] == {"volunteerId": "ghost", "score": None}
    assert len(out) == 3  # never dropped


def test_rank_profile_with_no_text_is_unscored(applicants):
    applicants.profiles["name-only"] = {"volunteerId": "name-only", "fullName": "N"}
    out = service.rank_volunteers("opp-1", ["name-only", "medic"])
    assert out == [{"volunteerId": "medic", "score": out[0]["score"]},
                   {"volunteerId": "name-only", "score": None}]


def test_rank_ties_are_ordered_by_id(applicants):
    applicants.profiles["b-twin"] = {"volunteerId": "b-twin", "skills": ["driving"]}
    applicants.profiles["a-twin"] = {"volunteerId": "a-twin", "skills": ["driving"]}
    out = service.rank_volunteers("opp-1", ["b-twin", "a-twin"])
    assert [r["volunteerId"] for r in out] == ["a-twin", "b-twin"]
    assert out[0]["score"] == out[1]["score"]


def test_rank_collapses_duplicate_ids(applicants):
    out = service.rank_volunteers("opp-1", ["medic", "medic", "driver"])
    assert [r["volunteerId"] for r in out] == ["medic", "driver"]


def test_rank_empty_list():
    assert service.rank_volunteers("opp-1", []) == []


def test_rank_unknown_opportunity_returns_everyone_unscored(applicants):
    out = service.rank_volunteers("nope", ["medic", "driver"])
    assert out == [{"volunteerId": "medic", "score": None}, {"volunteerId": "driver", "score": None}]


def test_rank_bedrock_down_falls_back_to_unranked_not_error(applicants, titan):
    titan.down = True
    out = service.rank_volunteers("opp-1", ["driver", "medic"])
    assert out == [{"volunteerId": "driver", "score": None}, {"volunteerId": "medic", "score": None}]


def test_rank_dynamodb_down_falls_back_to_unranked_not_error(applicants):
    applicants.fail = True
    out = service.rank_volunteers("opp-1", ["driver", "medic"])
    assert [r["score"] for r in out] == [None, None]


def test_vectors_are_cached_and_only_remade_when_text_changes(applicants, titan):
    service.rank_volunteers("opp-1", ["medic", "driver"])
    first = titan.calls
    assert first == 5  # 1 opportunity + its 2 skills + 2 volunteers
    service.rank_volunteers("opp-1", ["medic", "driver"])
    assert titan.calls == first  # nothing changed -> no Bedrock calls
    applicants.profiles["driver"]["skills"] = ["driving", "first aid"]
    service.rank_volunteers("opp-1", ["medic", "driver"])
    assert titan.calls == first + 1  # only the changed profile


def test_lazy_embedding_is_capped_per_request(applicants, titan, monkeypatch):
    monkeypatch.setattr(service, "MAX_LAZY_EMBEDS", 2)
    monkeypatch.setattr(service, "MAX_LAZY_SKILL_EMBEDS", 0)
    out = service.rank_volunteers("opp-1", ["medic", "driver", "mixed"])
    assert titan.calls == 2  # opportunity + first volunteer
    assert [r["score"] is None for r in out] == [False, True, True]


def test_refresh_hook_never_raises(applicants, titan):
    titan.down = True
    service.refresh_volunteer_embedding("medic")  # no exception
    titan.down = False
    service.refresh_volunteer_embedding("medic")
    assert "medic" in applicants.vectors


# --- GET /me/recommendations ---

@pytest.fixture
def catalog(db, titan):
    add_opportunity(db, "opp-aid", "First aid tent", ["first aid", "nursing"])
    add_opportunity(db, "opp-food", "Shelter kitchen", ["cooking"])
    add_opportunity(db, "opp-drive", "Supply runs", ["driving"])
    add_opportunity(db, "opp-closed", "First aid closed", ["first aid", "nursing"], status="closed")
    add_opportunity(db, "opp-cancel", "First aid cancelled", ["first aid", "nursing"], status="cancelled")
    add_opportunity(db, "opp-started", "First aid started", ["first aid", "nursing"], start=past())
    db.profiles["vol-1"] = {"volunteerId": "vol-1", "fullName": "A", "skills": ["first aid", "nursing"]}
    db.profiles["vol-2"] = {"volunteerId": "vol-2", "fullName": "B", "skills": ["cooking"]}
    return db


def test_recommendations_need_a_token(catalog):
    assert client.get("/me/recommendations").status_code == 401


def test_recommendations_are_for_volunteers_only(catalog, as_user):
    as_user("ngo-1", groups=("ngo",))
    assert client.get("/me/recommendations").status_code == 403


def test_recommendations_ranked_and_shaped(catalog, as_user):
    as_user("vol-1")
    body = client.get("/me/recommendations").json()
    assert body["ranked"] is True and body["reason"] is None
    assert body["items"][0]["opportunityId"] == "opp-aid"
    assert set(body["items"][0]) == {"opportunityId", "title", "location", "startAt", "score"}
    scores = [i["score"] for i in body["items"]]
    assert scores == sorted(scores, reverse=True)


def test_closed_cancelled_and_started_opportunities_are_excluded(catalog, as_user):
    as_user("vol-1")
    ids = {i["opportunityId"] for i in client.get("/me/recommendations").json()["items"]}
    assert ids == {"opp-aid", "opp-food", "opp-drive"}


def test_limit_is_applied_and_bounded(catalog, as_user):
    as_user("vol-1")
    assert len(client.get("/me/recommendations?limit=1").json()["items"]) == 1
    assert client.get("/me/recommendations?limit=0").status_code == 422
    assert client.get("/me/recommendations?limit=51").status_code == 422


def test_volunteer_cannot_get_another_volunteers_recommendations(catalog, as_user):
    as_user("vol-2")
    # A volunteerId in the query is ignored: identity comes only from the token.
    body = client.get("/me/recommendations?volunteerId=vol-1").json()
    assert body["items"][0]["opportunityId"] == "opp-food"  # vol-2's best match, not vol-1's
    assert set(catalog.vectors) == {"vol-2"}  # only the caller's profile was read and embedded


def test_no_profile_gives_unranked_list_not_error(catalog, as_user):
    as_user("new-user")
    body = client.get("/me/recommendations").json()
    assert body["ranked"] is False and body["reason"] == "profile_missing"
    assert all(i["score"] is None for i in body["items"])
    assert len(body["items"]) == 3


def test_profile_with_nothing_to_match_on_asks_for_skills(catalog, as_user, titan):
    # Location is not embedded, so a name + location profile has no text to match.
    catalog.profiles["loc-only"] = {"volunteerId": "loc-only", "fullName": "A", "location": "Beirut"}
    as_user("loc-only")
    body = client.get("/me/recommendations").json()
    assert body["ranked"] is False and body["reason"] == "profile_missing"
    assert titan.calls == 0


def test_bedrock_down_gives_unranked_list_not_error(catalog, as_user, titan):
    titan.down = True
    as_user("vol-1")
    r = client.get("/me/recommendations")
    assert r.status_code == 200
    body = r.json()
    assert body["ranked"] is False and body["reason"] == "matching_unavailable"
    starts = [i["startAt"] for i in body["items"]]
    assert starts == sorted(starts)  # soonest first


def test_closed_rows_are_skipped_even_if_the_store_returns_them(catalog, as_user, monkeypatch):
    # The DynamoDB scan already filters status=open; the service checks again.
    monkeypatch.setattr(store, "open_opportunities", lambda: [copy.deepcopy(o) for o in catalog.index.values()])
    as_user("vol-1")
    ids = {i["opportunityId"] for i in client.get("/me/recommendations").json()["items"]}
    assert ids == {"opp-aid", "opp-food", "opp-drive"}


def test_closing_an_opportunity_via_sync_removes_it_from_recommendations(catalog, as_user, ngo_backend):
    client.put("/internal/opportunities/opp-new",
               json=sync_body(title="First aid nursing", skills=["first aid", "nursing"]), headers=INTERNAL)
    as_user("vol-1")
    ids = [i["opportunityId"] for i in client.get("/me/recommendations").json()["items"]]
    assert "opp-new" in ids
    client.put("/internal/opportunities/opp-new",
               json=sync_body(title="First aid nursing", skills=["first aid", "nursing"],
                              status="closed", updatedAt="2026-11-28T10:00:00+00:00"),
               headers=INTERNAL)
    ids = [i["opportunityId"] for i in client.get("/me/recommendations").json()["items"]]
    assert "opp-new" not in ids


def test_database_down_is_503(catalog, as_user):
    catalog.fail = True
    as_user("vol-1")
    assert client.get("/me/recommendations").status_code == 503


# --- PUT /internal/opportunities/{id} (opportunity sync) ---

def test_sync_refuses_callers_other_than_the_ngo_backend(db, titan, ngo_backend):
    assert client.put("/internal/opportunities/opp-9", json=sync_body()).status_code == 403
    r = client.put("/internal/opportunities/opp-9", json=sync_body(),
                   headers={"x-vl-caller-arn": "arn:aws:sts::1:assumed-role/someone/else"})
    assert r.status_code == 403
    assert db.index == {}


@pytest.mark.parametrize("caller,expected", [
    (CALLER, 200),
    # same role, different session name
    ("arn:aws:sts::170813308606:assumed-role/vl-volunteer-internal-api-caller/someone", 403),
    # different role, same session name
    ("arn:aws:sts::170813308606:assumed-role/AWSReservedSSO_AdministratorAccess_x/vl-ngo-api", 403),
    # right role path in another account
    ("arn:aws:sts::281780646139:assumed-role/vl-volunteer-internal-api-caller/vl-ngo-api", 403),
    (CALLER + " ", 403),
    ("", 403),
])
def test_sync_accepts_only_the_exact_ngo_backend_session(db, titan, ngo_backend, caller, expected):
    r = client.put("/internal/opportunities/opp-9", json=sync_body(),
                   headers={"x-vl-caller-arn": caller})
    assert r.status_code == expected
    assert ("opp-9" in db.index) == (expected == 200)


def test_sync_refused_when_expected_caller_is_not_configured(db, titan, monkeypatch):
    monkeypatch.delenv("NGO_BACKEND_CALLER_ARN", raising=False)
    assert client.put("/internal/opportunities/opp-9", json=sync_body(), headers=INTERNAL).status_code == 403
    assert db.index == {}


def test_every_internal_route_refuses_a_missing_or_wrong_caller(db, titan, ngo_backend):
    import re as regex
    routes = [(method.upper(), path)
              for path, ops in app.openapi()["paths"].items() if path.startswith("/internal/")
              for method in ops]
    assert ("PUT", "/internal/opportunities/{opportunity_id}") in routes
    for method, path in routes:
        url = regex.sub(r"\{[^}]+\}", "opp-1", path)
        for headers in ({}, {"x-vl-caller-arn": "arn:aws:sts::1:assumed-role/x/vl-ngo-api"}):
            r = client.request(method, url, json={}, headers=headers)
            assert r.status_code == 403, (method, path, headers)
    assert db.index == {}


def test_sync_creates_normalizes_and_embeds_after_responding(db, titan, ngo_backend):
    r = client.put("/internal/opportunities/opp-9", json=sync_body(), headers=INTERNAL)
    assert r.json() == {"opportunityId": "opp-9", "result": "created"}
    row = db.index["opp-9"]
    assert row["skills"] == ["cooking"]
    assert row["updatedAt"] == "2026-11-27T10:00:00.000000+00:00"
    assert row["modelId"] == "amazon.titan-embed-text-v2:0" and row["dimensions"] == DIMS
    assert set(row["skillEmbeddings"]["vectors"]) == {"cooking"}
    assert titan.calls == 2  # the opportunity + its one skill


def test_sync_same_version_twice_does_nothing(db, titan, ngo_backend):
    client.put("/internal/opportunities/opp-9", json=sync_body(), headers=INTERNAL)
    before = copy.deepcopy(db.index["opp-9"])
    r = client.put("/internal/opportunities/opp-9", json=sync_body(title="Changed"), headers=INTERNAL)
    assert r.json()["result"] == "unchanged"
    assert db.index["opp-9"] == before


def test_sync_older_version_never_overwrites_newer(db, titan, ngo_backend):
    client.put("/internal/opportunities/opp-9", json=sync_body(), headers=INTERNAL)
    r = client.put("/internal/opportunities/opp-9",
                   json=sync_body(title="Old title", updatedAt="2026-11-26T10:00:00+00:00"),
                   headers=INTERNAL)
    assert r.json()["result"] == "stale"
    assert db.index["opp-9"]["title"] == "Shelter kitchen"


def test_sync_equal_time_in_another_timezone_is_the_same_version(db, titan, ngo_backend):
    client.put("/internal/opportunities/opp-9", json=sync_body(), headers=INTERNAL)
    r = client.put("/internal/opportunities/opp-9",
                   json=sync_body(updatedAt="2026-11-27T12:00:00+02:00"), headers=INTERNAL)
    assert r.json()["result"] == "unchanged"


def test_sync_status_change_keeps_vector_without_bedrock(db, titan, ngo_backend):
    client.put("/internal/opportunities/opp-9", json=sync_body(), headers=INTERNAL)
    r = client.put("/internal/opportunities/opp-9",
                   json=sync_body(status="closed", updatedAt="2026-11-28T10:00:00+00:00"),
                   headers=INTERNAL)
    assert r.json()["result"] == "updated"
    assert db.index["opp-9"]["status"] == "closed" and db.index["opp-9"]["embedding"]
    assert db.index["opp-9"]["skillEmbeddings"]
    assert titan.calls == 2  # nothing re-made by the status change


def test_sync_text_change_re_embeds(db, titan, ngo_backend):
    client.put("/internal/opportunities/opp-9", json=sync_body(), headers=INTERNAL)
    client.put("/internal/opportunities/opp-9",
               json=sync_body(description="Now also first aid.", updatedAt="2026-11-28T10:00:00+00:00"),
               headers=INTERNAL)
    assert titan.calls == 3  # opportunity twice; the unchanged skill only once


def test_sync_succeeds_when_bedrock_is_down(db, titan, ngo_backend):
    titan.down = True
    r = client.put("/internal/opportunities/opp-9", json=sync_body(), headers=INTERNAL)
    assert r.status_code == 200 and r.json()["result"] == "created"
    assert "embedding" not in db.index["opp-9"]  # filled lazily later


@pytest.mark.parametrize("body", [
    sync_body(status="deleted"),
    sync_body(updatedAt="2026-11-27T10:00:00"),          # no timezone
    sync_body(embedding=[0.1, 0.2]),                     # clients can't set vectors
    {k: v for k, v in sync_body().items() if k != "ngoId"},
])
def test_sync_rejects_bad_bodies(db, titan, ngo_backend, body):
    assert client.put("/internal/opportunities/opp-9", json=body, headers=INTERNAL).status_code == 422


def test_sync_rejects_bad_id(db, titan, ngo_backend):
    assert client.put("/internal/opportunities/bad_id", json=sync_body(), headers=INTERNAL).status_code == 400


# --- store.py conditional writes (DynamoDB table faked) ---

class ConditionalTable:
    name = "vl-opportunity-index"

    def __init__(self, fail_condition):
        self.fail_condition, self.calls = fail_condition, []

    def _maybe_fail(self):
        if self.fail_condition:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException", "Message": "x"}}, "Op")

    def put_item(self, **kwargs):
        self.calls.append(kwargs)
        self._maybe_fail()

    def update_item(self, **kwargs):
        self.calls.append(kwargs)
        self._maybe_fail()


@pytest.mark.parametrize("fails,expected", [(False, True), (True, False)])
def test_store_upsert_condition(monkeypatch, fails, expected):
    table = ConditionalTable(fails)
    monkeypatch.setattr(store, "opportunity_index", lambda: table)
    assert store.put_opportunity_if_newer({"opportunityId": "o", "updatedAt": "t2"}) is expected
    call = table.calls[0]
    assert call["ConditionExpression"] == "attribute_not_exists(opportunityId) OR updatedAt < :u"
    assert call["ExpressionAttributeValues"] == {":u": "t2"}


def test_store_attach_only_to_the_version_it_was_made_from(monkeypatch):
    table = ConditionalTable(True)
    monkeypatch.setattr(store, "opportunity_index", lambda: table)
    record = {"embedding": b"x" * 4, "modelId": "m", "dimensions": 1,
              "sourceTextHash": "h", "embeddedAt": "now"}
    assert store.attach_opportunity_embedding("o", "t1", record) is False
    assert table.calls[0]["ConditionExpression"] == "updatedAt = :u"


# --- availability ---
# Fixed future dates so the Beirut weekday/evening is known: 2030-01-05 is a Saturday.
SAT_MORNING = "2030-01-05T08:00:00+00:00"   # Sat 10:00 Beirut
TUE_MORNING = "2030-01-08T08:00:00+00:00"   # Tue 10:00 Beirut
WED_EVENING = "2030-01-09T16:00:00+00:00"   # Wed 18:00 Beirut


@pytest.mark.parametrize("wanted, start, fits", [
    (["weekends"], SAT_MORNING, True),
    (["weekends"], TUE_MORNING, False),
    (["weekdays"], WED_EVENING, True),
    (["evenings"], WED_EVENING, True),
    (["evenings"], TUE_MORNING, False),
    ([], TUE_MORNING, True),                 # no preference: everything fits
    (["emergency"], TUE_MORNING, True),      # emergency is not a time slot
    (["weekends", "emergency"], TUE_MORNING, False),
    (["weekends"], "not a date", True),      # unknown time: never penalised
])
def test_availability_fit(wanted, start, fits):
    assert service.availability_fit(wanted, start) is fits


def test_weekend_volunteer_gets_the_weekend_shift_first(db, titan):
    # Same title, skills and description, so the vectors are almost identical:
    # availability has to decide the order.
    add_opportunity(db, "weekday", "First aid station", ["first aid"], start=TUE_MORNING)
    add_opportunity(db, "weekend", "First aid station", ["first aid"], start=SAT_MORNING)
    db.profiles["vol-1"] = {"volunteerId": "vol-1", "skills": ["first aid"], "availability": ["weekends"]}

    out = service.recommend("vol-1", 10)

    assert [i["opportunityId"] for i in out["items"]] == ["weekend", "weekday"]
    weekend, weekday = out["items"]
    assert weekday["score"] < weekend["score"]


def test_inconvenient_opportunities_are_listed_lower_not_dropped(db, titan):
    add_opportunity(db, "weekday", "First aid station", ["first aid"], start=TUE_MORNING)
    db.profiles["vol-1"] = {"volunteerId": "vol-1", "skills": ["first aid"], "availability": ["weekends"]}

    items = service.recommend("vol-1", 10)["items"]

    assert [i["opportunityId"] for i in items] == ["weekday"]
    assert items[0]["score"] is not None


def test_fitting_opportunity_gets_the_calibrated_cosine_score(db, titan):
    add_opportunity(db, "a", "First aid station", ["first aid"], start=TUE_MORNING)
    # The unrelated bio keeps the cosine inside the curve's linear part (not clamped).
    profile = {"volunteerId": "vol-1", "skills": ["first aid"], "availability": ["weekdays"],
               "bio": "I enjoy reading novels, hiking mountains, painting and cooking dinner for friends."}
    db.profiles["vol-1"] = profile

    score = service.recommend("vol-1", 10)["items"][0]["score"]

    cosine = round(sum(x * y for x, y in zip(
        word_vector(embeddings.profile_text(profile)),
        word_vector(embeddings.opportunity_text(db.index["a"])),
    )), 4)
    assert service.SIMILARITY_FLOOR < cosine < service.SIMILARITY_CEILING
    assert score == round((cosine - 0.15) / 0.40, 4)  # all skills, right day, same place: factor 1


@pytest.mark.parametrize("cosine, shown", [
    (0.10, 0.0), (0.15, 0.0), (0.35, 0.5), (0.55, 1.0), (0.80, 1.0),
])
def test_calibrate_maps_the_cosine_band_onto_0_to_1(cosine, shown):
    assert service.calibrate(cosine) == pytest.approx(shown)


def test_full_skill_match_with_only_availability_wrong_still_reads_strong():
    # The live complaint: 5 of 5 skills, same city, only the day wrong, shown 69%.
    opp = {"skills": ["first aid", "cpr", "fire", "rescue", "logistics"], "startAt": TUE_MORNING, "location": "Beirut"}
    vol = {"skills": ["first aid", "cpr", "fire", "rescue", "logistics"], "availability": ["weekends"], "location": "Beirut"}
    ranked = service.apply_factors([("x", 0.8108)], {"x": service.match_factor(vol, opp)})
    assert ranked == [("x", 0.85)]  # capped by the availability rule, still "Strong" (>= 70%)


def test_rank_volunteers_applies_availability_too(db, titan):
    add_opportunity(db, "opp", "First aid station", ["first aid"], start=SAT_MORNING)
    db.profiles["weekday"] = {"volunteerId": "weekday", "skills": ["first aid"], "availability": ["weekdays"]}
    db.profiles["weekend"] = {"volunteerId": "weekend", "skills": ["first aid"], "availability": ["weekends"]}

    ranked = service.rank_volunteers("opp", ["weekday", "weekend"])

    assert [r["volunteerId"] for r in ranked] == ["weekend", "weekday"]


def test_unscored_items_stay_last_after_adjustment():
    out = service.apply_availability([("a", 0.45), ("b", None), ("c", 0.35)], {"a": False, "c": True})
    # calibrate: a 0.45 -> 0.75 x 0.85 = 0.6375; c 0.35 -> 0.5
    assert out == [("a", 0.6375), ("c", 0.5), ("b", None)]


# --- skills blended into the score ---

@pytest.mark.parametrize("mine, required, share", [
    (["first aid", "arabic"], ["first aid", "cpr", "fire", "driving", "cooking"], 0.2),
    (["First Aid "], ["first aid"], 1.0),                 # trimmed, case-insensitive
    (["driving"], ["first aid", "nursing"], 0.0),
    (["anything"], [], 1.0),                              # no skills required: no penalty
    ([], ["first aid"], 0.0),
    (["cooking"], ["Cooking", "cooking"], 1.0),           # duplicates collapse
])
def test_skill_share(mine, required, share):
    assert service.skill_share(mine, required) == pytest.approx(share)


def test_match_factor_combines_skills_availability_and_location():
    opp = {"skills": ["first aid", "cpr"], "startAt": TUE_MORNING, "location": "Beirut"}
    full = {"skills": ["first aid", "cpr"], "availability": ["weekdays"], "location": "beirut hamra"}
    assert service.match_factor(full, opp) == pytest.approx(1.0)
    # 1 of 2 skills, no vectors: share 0.5 -> coverage 0.75 -> factor 0.3 + 0.7 x 0.75
    assert service.match_factor({**full, "skills": ["first aid"]}, opp) == pytest.approx(0.825)
    assert service.match_factor({**full, "skills": [], "availability": ["weekends"]}, opp) == pytest.approx(0.3 * 0.85)
    assert service.match_factor({**full, "location": "Tripoli"}, opp) == pytest.approx(0.85)
    assert service.match_factor({**full, "location": ""}, opp) == pytest.approx(1.0)  # unknown place: no penalty


def test_one_of_five_skills_scores_well_below_a_full_skill_match(db, titan):
    # The live case that started this: 1 of 5 skills must not look like a good match.
    add_opportunity(db, "few", "Volunteer help", ["help", "cpr", "fire", "rescue", "logistics"], start=SAT_MORNING)
    add_opportunity(db, "all", "Volunteer help", ["help"], start=SAT_MORNING)
    db.profiles["vol-1"] = {"volunteerId": "vol-1", "skills": ["help"], "availability": ["weekends"]}

    items = {i["opportunityId"]: i["score"] for i in service.recommend("vol-1", 10)["items"]}

    assert items["all"] > items["few"]


def test_skill_share_reorders_applicants(db, titan, monkeypatch):
    # Exact matches only here: the fake word vectors would give soft credit for the shared "Skills" label.
    monkeypatch.setattr(service, "SOFT_SKILL_LOW", 0.99)
    monkeypatch.setattr(service, "SOFT_SKILL_HIGH", 1.0)
    add_opportunity(db, "opp", "Clinic", ["first aid", "nursing"], start=SAT_MORNING)
    db.profiles["both"] = {"volunteerId": "both", "skills": ["first aid", "nursing"]}
    db.profiles["one"] = {"volunteerId": "one", "skills": ["first aid"]}

    ranked = service.rank_volunteers("opp", ["one", "both"])

    assert [r["volunteerId"] for r in ranked] == ["both", "one"]


def test_apply_factors_scales_and_resorts():
    out = service.apply_factors([("a", 0.55), ("b", None), ("c", 0.45)], {"a": 0.5, "c": 1.0})
    # calibrate: a 0.55 -> 1.0 x 0.5 = 0.5; c 0.45 -> 0.75
    assert out == [("c", 0.75), ("a", 0.5), ("b", None)]


def test_no_required_skills_uses_the_no_skills_share(monkeypatch):
    opp = {"skills": [], "startAt": TUE_MORNING, "location": "Beirut"}
    vol = {"skills": ["cooking"], "availability": ["weekdays"], "location": "Beirut"}
    assert service.match_factor(vol, opp) == pytest.approx(1.0)  # NO_SKILLS_SHARE 1.0: similarity decides
    monkeypatch.setattr(service, "NO_SKILLS_SHARE", 0.5)
    assert service.match_factor(vol, opp) == pytest.approx(0.3 + 0.7 * 0.75)


def test_apply_factors_keeps_cosine_order_when_scores_clamp():
    # Both below the floor -> 0.0; the closer one still ranks first.
    out = service.apply_factors([("a", 0.05), ("b", 0.12)], {})
    assert out == [("b", 0.0), ("a", 0.0)]


def test_clamped_ties_are_broken_by_fit_not_just_cosine():
    # Both clamp to 0.0: "a" is slightly closer in text but a poor fit (factor 0.3),
    # "b" fits (factor 1.0), so "b" ranks first.
    out = service.apply_factors([("a", 0.14), ("b", 0.12)], {"a": 0.3, "b": 1.0})
    assert out == [("b", 0.0), ("a", 0.0)]


# --- soft skill credit, coverage curve, location ---

def unit(*xs):
    n = math.sqrt(sum(x * x for x in xs))
    return [x / n for x in xs]


def test_soft_credit_scales_between_the_thresholds():
    lo, hi = service.SOFT_SKILL_LOW, service.SOFT_SKILL_HIGH
    assert service.soft_skill_credit(lo) == 0.0
    assert service.soft_skill_credit(hi) == 1.0
    assert service.soft_skill_credit((lo + hi) / 2) == pytest.approx(0.5)
    assert service.soft_skill_credit(-1) == 0.0 and service.soft_skill_credit(1) == 1.0


def test_synonym_gets_credit_through_the_profile_vector():
    profile_vec = unit(1, 0, 0)
    close = unit(1, 0.3, 0)        # cosine ~0.96 -> full credit
    far = unit(0, 1, 0)            # cosine 0 -> no credit
    vectors = {"first aid": close, "photography": far}
    assert service.skill_coverage(["paramedic"], ["first aid"], profile_vec, vectors) == pytest.approx(1.0)
    assert service.skill_coverage(["paramedic"], ["photography"], profile_vec, vectors) == pytest.approx(0.0)
    # Without vectors only exact matches count
    assert service.skill_coverage(["paramedic"], ["first aid"], None, None) == 0.0


def test_coverage_curve_rewards_partial_skills():
    # 1 of 3 exact: share 1/3 -> 1 - (2/3)^2 = 5/9
    assert service.skill_coverage(["first aid"], ["first aid", "driving", "distribution"]) == pytest.approx(5 / 9)
    assert service.skill_coverage([], ["first aid"]) == 0.0
    assert service.skill_coverage(["x"], []) == 1.0


def test_skill_vectors_are_stored_and_reused(db, titan):
    add_opportunity(db, "opp", "Clinic", ["first aid", "nursing"], start=SAT_MORNING)
    db.profiles["vol-1"] = {"volunteerId": "vol-1", "skills": ["first aid"]}
    service.recommend("vol-1", 10)
    calls = titan.calls
    assert set(db.index["opp"]["skillEmbeddings"]["vectors"]) == {"first aid", "nursing"}
    service.recommend("vol-1", 10)
    assert titan.calls == calls  # nothing re-made


def test_skill_vectors_respect_their_own_budget(db, titan, monkeypatch):
    monkeypatch.setattr(service, "MAX_LAZY_SKILL_EMBEDS", 1)
    add_opportunity(db, "opp", "Clinic", ["first aid", "nursing", "triage"], start=SAT_MORNING)
    db.profiles["vol-1"] = {"volunteerId": "vol-1", "skills": ["first aid"]}
    out = service.recommend("vol-1", 10)
    assert out["items"][0]["score"] is not None
    assert len(db.index["opp"]["skillEmbeddings"]["vectors"]) == 1  # the rest next time
    service.recommend("vol-1", 10)
    assert len(db.index["opp"]["skillEmbeddings"]["vectors"]) == 2


def test_bedrock_down_for_skills_falls_back_to_exact(db, titan):
    add_opportunity(db, "opp", "Clinic", ["first aid", "nursing"], start=SAT_MORNING)
    db.profiles["vol-1"] = {"volunteerId": "vol-1", "skills": ["first aid"]}
    service.recommend("vol-1", 10)  # vectors for the opportunity and profile exist now
    db.index["opp"].pop("skillEmbeddings")
    titan.down = True
    out = service.recommend("vol-1", 10)
    assert out["ranked"] and out["items"][0]["score"] is not None


def test_location_mismatch_lowers_but_keeps(db, titan):
    add_opportunity(db, "here", "First aid station", ["first aid"], start=SAT_MORNING)
    add_opportunity(db, "there", "First aid station", ["first aid"], start=SAT_MORNING)
    db.index["there"]["location"] = "Tripoli"
    db.profiles["vol-1"] = {"volunteerId": "vol-1", "skills": ["first aid"], "location": "Beirut"}
    items = service.recommend("vol-1", 10)["items"]
    assert [i["opportunityId"] for i in items] == ["here", "there"]

import os
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock

os.environ.setdefault("COGNITO_USER_POOL_ID", "us-east-1_test")
os.environ.setdefault("COGNITO_CLIENT_ID", "test-client")

import pytest
from fastapi import BackgroundTasks
from fastapi.testclient import TestClient

import main
import opportunities
import volunteer_client

client = TestClient(main.app)

OPPORTUNITY_ID = "11111111-1111-4111-8111-111111111111"


@pytest.fixture
def item():
    start = datetime.now(timezone.utc) + timedelta(days=30)
    return {
        "opportunityId": OPPORTUNITY_ID,
        "ngoId": "ngo-owner",
        "title": "Community support",
        "description": "Help our local community.",
        "location": "Beirut",
        "skills": ["first aid"],
        "startAt": start.isoformat(),
        "endAt": (start + timedelta(hours=2)).isoformat(),
        "status": "open",
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "capacity": 1,
        "isCrisis": False,
    }


@pytest.fixture(autouse=True)
def isolated_auth():
    original = main.app.dependency_overrides.copy()
    yield
    main.app.dependency_overrides.clear()
    main.app.dependency_overrides.update(original)


def test_sync_sends_only_allowed_fields(monkeypatch, item):
    call = Mock(return_value=(200, {"result": "created"}))
    monkeypatch.setattr(volunteer_client, "_call", call)

    volunteer_client.sync_opportunity(item)

    call.assert_called_once_with(
        "PUT",
        f"/internal/opportunities/{OPPORTUNITY_ID}",
        {key: item[key] for key in volunteer_client.SYNC_FIELDS},
    )
    assert len(call.call_args.args[2]) == 9


@pytest.mark.parametrize("result", ["created", "updated", "unchanged", "stale"])
def test_all_success_results_are_accepted(monkeypatch, item, result):
    monkeypatch.setattr(
        volunteer_client, "_call",
        Mock(return_value=(200, {"result": result})),
    )
    volunteer_client.sync_opportunity(item)


def test_failed_status_raises(monkeypatch, item):
    monkeypatch.setattr(
        volunteer_client, "_call",
        Mock(return_value=(422, {"detail": "Invalid field"})),
    )
    with pytest.raises(volunteer_client.VolunteerServiceUnavailable):
        volunteer_client.sync_opportunity(item)


def test_retries_then_succeeds(monkeypatch, item):
    sync = Mock(side_effect=[
        volunteer_client.VolunteerServiceUnavailable("unavailable"),
        None,
    ])
    sleep = Mock()
    monkeypatch.setattr(volunteer_client, "sync_opportunity", sync)
    monkeypatch.setattr("time.sleep", sleep)

    assert volunteer_client.sync_with_retries(item) is True
    assert sync.call_count == 2
    sleep.assert_called_once_with(0.2)


def test_exhausted_retries_log_and_return_false(monkeypatch, item, caplog):
    sync = Mock(side_effect=volunteer_client.VolunteerServiceUnavailable())
    sleep = Mock()
    monkeypatch.setattr(volunteer_client, "sync_opportunity", sync)
    monkeypatch.setattr("time.sleep", sleep)

    assert volunteer_client.sync_with_retries(item) is False
    assert sync.call_count == 4
    assert [call.args[0] for call in sleep.call_args_list] == [0.2, 0.5, 1]
    assert OPPORTUNITY_ID in caplog.text


@pytest.mark.parametrize("action", ["create", "edit", "close"])
def test_save_queues_saved_row_without_running_sync(monkeypatch, item, action):
    saved = deepcopy(item)
    if action == "close":
        saved["status"] = "closed"

    table = Mock()
    table.update_item.return_value = {"Attributes": saved}
    resource = Mock()
    resource.Table.return_value = table
    monkeypatch.setattr(opportunities.boto3, "resource", Mock(return_value=resource))
    sync = Mock()
    monkeypatch.setattr(opportunities, "sync_with_retries", sync)
    background = BackgroundTasks()
    user = {"userId": "ngo-owner", "groups": ["ngo"]}

    body_data = {
        key: item[key] for key in (
            "title", "description", "location", "skills",
            "startAt", "endAt", "capacity", "isCrisis",
        )
    }

    if action == "create":
        opportunities.create_opportunity(
            opportunities.OpportunityCreate(**body_data), background, user
        )
        expected = table.put_item.call_args.kwargs["Item"]
    elif action == "edit":
        opportunities.edit_opportunity(
            OPPORTUNITY_ID,
            opportunities.OpportunityEdit(
                **body_data, expectedUpdatedAt=item["updatedAt"]
            ),
            background,
            user,
        )
        expected = saved
    else:
        opportunities.close_opportunity(
            OPPORTUNITY_ID,
            opportunities.OpportunityClose(
                expectedUpdatedAt=item["updatedAt"]
            ),
            background,
            user,
        )
        expected = saved

    if action != "create":
        assert table.update_item.call_args.kwargs["ReturnValues"] == "ALL_NEW"

    sync.assert_not_called()
    assert len(background.tasks) == 1
    assert background.tasks[0].func is sync
    assert background.tasks[0].args == (expected,)


@pytest.mark.parametrize("groups", [[], ["ngo"], ["volunteer"]])
def test_non_admin_resync_denied_before_database(monkeypatch, groups):
    main.app.dependency_overrides[opportunities.current_user] = lambda: {
        "userId": "test-user", "groups": groups,
    }
    resource = Mock()
    monkeypatch.setattr(opportunities.boto3, "resource", resource)

    assert client.post("/admin/opportunities/resync").status_code == 403
    resource.assert_not_called()


def test_resync_reads_all_pages_and_reports_failures(monkeypatch, item):
    main.app.dependency_overrides[opportunities.current_user] = lambda: {
        "userId": "admin-user", "groups": ["admin"],
    }
    second = {**item, "opportunityId": "second-opportunity", "status": "closed"}
    cursor = {"opportunityId": OPPORTUNITY_ID}
    table = Mock()
    table.scan.side_effect = [
        {"Items": [item], "LastEvaluatedKey": cursor},
        {"Items": [second]},
    ]
    resource = Mock()
    resource.Table.return_value = table
    monkeypatch.setattr(opportunities.boto3, "resource", Mock(return_value=resource))
    sync = Mock(side_effect=[True, False])
    monkeypatch.setattr(opportunities, "sync_with_retries", sync)

    response = client.post("/admin/opportunities/resync")

    assert response.status_code == 200
    assert response.json() == {
        "scanned": 2,
        "synced": 1,
        "failed": 1,
        "failedOpportunityIds": ["second-opportunity"],
    }
    assert table.scan.call_args_list[1].kwargs["ExclusiveStartKey"] == cursor
    assert [call.args[0] for call in sync.call_args_list] == [item, second]
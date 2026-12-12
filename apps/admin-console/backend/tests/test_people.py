"""People, relayed to the registrar.

What these assert is the relay's shape rather than Keycloak's behavior: the
registrar is the one that holds a credential and decides, and a test here that
pretended otherwise would be testing a second implementation of a decision
that has one home.
"""

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import admin, people
from app.core import director
from app.core.config import Settings, get_settings


def _app(settings: Settings) -> FastAPI:
    app = FastAPI()
    app.include_router(people.router, prefix="/api/v1")
    app.include_router(admin.router, prefix="/api/v1")
    app.dependency_overrides[get_settings] = lambda: settings
    return app


def _settings(**over) -> Settings:
    base = {
        "AUTH_DISABLED": "true",
        "KERNEL_DOMAIN": "desk.gentian.org",
        "TENANT_ID": "platform",
        "DIRECTOR_URL": "http://director.test:8080",
        "REGISTRAR_URL": "http://registrar.test:8080",
        "GENTIAN_CLUSTER_ID": "demo",
    }
    base.update(over)
    return Settings(**base)


def _fake_client(monkeypatch, body, seen: dict, status: int = 200):
    class FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def request(self, method, url, params=None, json=None, headers=None):
            seen["method"], seen["url"] = method, url
            seen["params"], seen["json"] = params, json
            return httpx.Response(status, json=body, request=httpx.Request(method, url))

    monkeypatch.setattr(director.httpx, "AsyncClient", FakeClient)


def test_people_are_asked_of_the_tenant(monkeypatch):
    seen: dict = {}
    _fake_client(
        monkeypatch,
        {
            "tenant": "platform",
            "people": [{"id": "u1", "username": "ada@example.com", "pending": True}],
        },
        seen,
    )
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/people", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 200
    assert seen["url"] == "http://registrar.test:8080/v1/tenants/platform/people"
    # pending survives the relay: somebody invited who has not finished is not
    # the same as somebody who can sign in, and a list that flattened the two
    # would make a failed invitation invisible.
    assert r.json()["people"][0]["pending"] is True


def test_a_search_is_passed_through(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {"people": []}, seen)
    TestClient(_app(_settings())).get(
        "/api/v1/admin/people?search=ada&limit=10", headers={"Authorization": "Bearer t"}
    )
    assert seen["params"] == {"search": "ada", "limit": "10"}


def test_inviting_is_an_action_not_a_commit(monkeypatch):
    seen: dict = {}
    _fake_client(
        monkeypatch,
        {"person": {"id": "new", "email": "ada@example.com", "pending": True}, "mailed": True},
        seen,
        status=202,
    )
    r = TestClient(_app(_settings())).post(
        "/api/v1/admin/people/invite",
        json={"email": "ada@example.com", "positions": ["sales-manager"]},
        headers={"Authorization": "Bearer t"},
    )
    assert r.status_code == 202
    assert seen["method"] == "POST"
    # /actions/ is the registrar's way of saying this happens once and leaves
    # no commit. A PUT here would be declaring a person as state.
    assert seen["url"] == "http://registrar.test:8080/v1/tenants/platform/actions/invite-person"
    assert seen["json"] == {
        "email": "ada@example.com",
        "positions": ["sales-manager"],
    }


def test_an_invitation_whose_mail_failed_still_reports_the_person(monkeypatch):
    seen: dict = {}
    _fake_client(
        monkeypatch,
        {
            "person": {"id": "new", "email": "ada@example.com"},
            "mailed": False,
            "warning": "smtp down",
        },
        seen,
        status=202,
    )
    r = TestClient(_app(_settings())).post(
        "/api/v1/admin/people/invite",
        json={"email": "ada@example.com"},
        headers={"Authorization": "Bearer t"},
    )
    # The repair is to re-send, not to invite again, so the screen has to be
    # able to tell the two apart.
    assert r.json()["mailed"] is False
    assert r.json()["person"]["id"] == "new"


def test_the_realms_settings_for_the_member_screens_are_read(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {"realm": "platform", "loginDomain": "example.test"}, seen)
    client = TestClient(_app(_settings()))

    r = client.get("/api/v1/admin/identity", headers={"Authorization": "Bearer t"})
    assert r.json()["loginDomain"] == "example.test"
    assert seen["url"] == "http://registrar.test:8080/v1/tenants/platform/identity"


def test_groups_are_not_served(monkeypatch):
    """What a person holds is a position or a role, read and changed through
    the assignments routes. No route lists, makes or fills a group, and a
    group named in an invitation does not travel on."""
    seen: dict = {}
    _fake_client(monkeypatch, {}, seen)
    client = TestClient(_app(_settings()))
    for method, path in [
        ("GET", "/api/v1/admin/groups"),
        ("GET", "/api/v1/admin/groups/members?group=g"),
        ("POST", "/api/v1/admin/groups/create"),
        ("POST", "/api/v1/admin/groups/delete"),
        ("POST", "/api/v1/admin/groups/rename"),
        ("POST", "/api/v1/admin/people/membership"),
    ]:
        r = client.request(method, path, json={}, headers={"Authorization": "Bearer t"})
        assert r.status_code in (404, 405), (path, r.status_code)
    assert seen == {}


def test_a_realm_with_no_credential_is_relayed_as_the_platforms_problem(monkeypatch):
    """503, not 403.

    The caller holds the relation; what is missing is the credential the
    operator writes per realm. Telling them they are forbidden would send
    them to ask for a permission they already have.
    """
    seen: dict = {}
    _fake_client(
        monkeypatch,
        {"error": "this registrar holds no credential for that realm"},
        seen,
        status=503,
    )
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/people?tenant=demo", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 503
    assert "no credential" in r.json()["error"]


def test_an_invitation_relays_the_whole_form(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {"mailed": True}, seen, status=202)
    client = TestClient(_app(_settings()))
    res = client.post(
        "/api/v1/admin/people/invite",
        json={
            "email": "jane@example.org",
            "username": "jane-doe",
            "firstName": "Jane",
            "lastName": "Doe",
            "requireTotp": True,
            "settingsTemplate": "t1",
            "positions": ["p"],
            "groups": ["g"],
            "smuggled": "nope",
        },
        headers={"Authorization": "Bearer t"},
    )
    assert res.status_code == 202
    assert seen["url"].endswith("/v1/tenants/platform/actions/invite-person")
    assert seen["json"] == {
        "email": "jane@example.org",
        "username": "jane-doe",
        "firstName": "Jane",
        "lastName": "Doe",
        "requireTotp": True,
        "settingsTemplate": "t1",
        "positions": ["p"],
    }


def test_an_edit_relays_only_what_it_names(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {"id": "u1"}, seen)
    client = TestClient(_app(_settings()))
    res = client.post(
        "/api/v1/admin/people/update",
        json={"person": "u1", "enabled": False},
        headers={"Authorization": "Bearer t"},
    )
    assert res.status_code == 200
    assert seen["url"].endswith("/actions/update-person")
    assert seen["json"] == {"person": "u1", "enabled": False}


def test_member_actions_reach_their_registrar_actions(monkeypatch):
    client = TestClient(_app(_settings()))
    for path, action, body in [
        ("/api/v1/admin/people/remove", "remove-person", {"person": "u1"}),
        ("/api/v1/admin/people/reset-password", "send-password-reset", {"person": "u1"}),
        ("/api/v1/admin/people/invitation-link", "show-invitation-link", {"person": "u1"}),
        ("/api/v1/admin/people/require-totp", "require-totp", {"person": "u1", "mail": True}),
        ("/api/v1/admin/people/remove-totp", "remove-totp", {"person": "u1"}),
    ]:
        seen: dict = {}
        _fake_client(monkeypatch, {}, seen)
        assert (
            client.post(path, json=body, headers={"Authorization": "Bearer t"}).status_code == 200
        ), path
        assert seen["url"] == f"http://registrar.test:8080/v1/tenants/platform/actions/{action}", (
            path,
            seen["url"],
        )
        assert seen["json"] == body


def test_one_person_and_the_templates_are_the_registrars(monkeypatch):
    client = TestClient(_app(_settings()))
    for path, upstream, params in [
        ("/api/v1/admin/people/u1", "people/u1", None),
        ("/api/v1/admin/templates", "templates", None),
    ]:
        seen: dict = {}
        _fake_client(monkeypatch, {}, seen)
        assert client.get(path, headers={"Authorization": "Bearer t"}).status_code == 200, path
        assert seen["url"] == f"http://registrar.test:8080/v1/tenants/platform/{upstream}"
        assert seen["params"] == params


def test_without_a_registrar_it_says_so_and_asks_nobody(monkeypatch):
    """503 naming the setting, on a read and on a write alike.

    The director is configured here and is not asked instead: it answers 404
    on every one of these, and a console that fell back to it would show an
    unconfigured registrar as a tenant with nobody in it.
    """
    seen: dict = {}
    _fake_client(monkeypatch, {}, seen)
    client = TestClient(_app(_settings(REGISTRAR_URL=None)))
    for r in (
        client.get("/api/v1/admin/people", headers={"Authorization": "Bearer t"}),
        client.post(
            "/api/v1/admin/people/remove",
            json={"person": "u1"},
            headers={"Authorization": "Bearer t"},
        ),
    ):
        assert r.status_code == 503
        assert "registrar is not configured" in r.json()["detail"]
        assert "REGISTRAR_URL" in r.json()["detail"]
    assert seen == {}


def test_a_refused_change_to_a_platform_administrator_arrives_as_it_was_said(monkeypatch):
    """403 with the registrar's own sentence, under the key it used.

    The screen prints `error` beside the status; replacing it here with this
    API's wording would lose the one line that says why.
    """
    seen: dict = {}
    said = (
        "refused: ada is a platform administrator. "
        "Who administers the platform is not changed through the registrar."
    )
    _fake_client(monkeypatch, {"error": said, "request_id": "r1"}, seen, status=403)
    r = TestClient(_app(_settings())).post(
        "/api/v1/admin/people/remove",
        json={"person": "u1"},
        headers={"Authorization": "Bearer t"},
    )
    assert r.status_code == 403
    assert r.json()["error"] == said


def test_the_choice_about_a_mailbox_travels_with_the_removal(monkeypatch):
    """Archive or delete is the caller's answer and reaches the registrar as sent."""
    client = TestClient(_app(_settings()))
    for choice in ("archive", "delete"):
        seen: dict = {}
        _fake_client(monkeypatch, {"removed": True}, seen)
        r = client.post(
            "/api/v1/admin/people/remove",
            json={"person": "u1", "mailbox": choice, "anythingElse": "x"},
            headers={"Authorization": "Bearer t"},
        )
        assert r.status_code == 200
        assert seen["url"] == "http://registrar.test:8080/v1/tenants/platform/actions/remove-person"
        assert seen["json"] == {"person": "u1", "mailbox": choice}


def test_no_choice_is_made_for_the_caller(monkeypatch):
    """A removal that did not say is relayed without the field, and the refusal comes back.

    The console has no default for a person's mail. The registrar refuses a
    removal that needs the answer, and its sentence reaches the screen
    unchanged.
    """
    seen: dict = {}
    refusal = {"error": "this person has a mailbox, ada@example.com: say what becomes of it."}
    _fake_client(monkeypatch, refusal, seen, status=400)
    r = TestClient(_app(_settings())).post(
        "/api/v1/admin/people/remove",
        json={"person": "u1"},
        headers={"Authorization": "Bearer t"},
    )
    assert seen["json"] == {"person": "u1"}
    assert r.status_code == 400
    assert r.json() == refusal


def test_the_removed_mailboxes_are_asked_of_the_tenant(monkeypatch):
    seen: dict = {}
    body = {
        "tenant": "platform",
        "mailboxDomain": "example.com",
        "mailboxes": [{"id": "platform-abc12", "address": "ada@example.com", "state": "archived"}],
    }
    _fake_client(monkeypatch, body, seen)
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/removed-mailboxes?tenant=acme", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 200
    assert seen["method"] == "GET"
    assert seen["url"] == "http://registrar.test:8080/v1/tenants/acme/removed-mailboxes"
    assert r.json() == body


def test_deleting_an_archived_mailbox_is_the_registrars_action(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {"deletionRequested": True}, seen, status=202)
    r = TestClient(_app(_settings())).post(
        "/api/v1/admin/removed-mailboxes/delete",
        json={"mailbox": "platform-abc12", "address": "somebody.else@example.com"},
        headers={"Authorization": "Bearer t"},
    )
    assert r.status_code == 202
    assert (
        seen["url"]
        == "http://registrar.test:8080/v1/tenants/platform/actions/delete-archived-mailbox"
    )
    # The id and nothing else: which mailbox it is, is the registrar's record's
    # to say, not the request's.
    assert seen["json"] == {"mailbox": "platform-abc12"}


def test_a_position_is_given_and_taken_at_the_registrar(monkeypatch):
    """Who holds what is the registrar's to change. The console relays an
    assignment's own fields and nothing else, and the answer as it came."""
    client = TestClient(_app(_settings()))
    base = "http://registrar.test:8080/v1/tenants"
    auth = {"Authorization": "Bearer t"}

    seen: dict = {}
    _fake_client(monkeypatch, {"changed": True, "totpRequired": True}, seen)
    r = client.post(
        "/api/v1/admin/people/give",
        json={"person": "u1", "position": "tenant-administrator", "tenant": "other", "holds": True},
        headers=auth,
    )
    assert r.status_code == 200 and r.json()["totpRequired"] is True
    assert seen["url"] == f"{base}/platform/actions/give"
    assert seen["json"] == {"person": "u1", "position": "tenant-administrator"}

    seen = {}
    _fake_client(monkeypatch, {"changed": True}, seen)
    client.post(
        "/api/v1/admin/people/take?tenant=acme",
        json={"person": "u1", "app": "wiki", "role": "user"},
        headers=auth,
    )
    assert seen["url"] == f"{base}/acme/actions/take"
    assert seen["json"] == {"person": "u1", "app": "wiki", "role": "user"}

    # The last administrator keeps the role: the refusal is the registrar's
    # and reaches the caller as it is.
    seen = {}
    _fake_client(monkeypatch, {"error": "the tenant's last administrator"}, seen, status=409)
    r = client.post(
        "/api/v1/admin/people/take",
        json={"person": "u1", "position": "tenant-administrator"},
        headers=auth,
    )
    assert r.status_code == 409 and "last administrator" in r.json()["error"]


def test_what_a_person_was_given_is_read_at_the_registrar(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {"assignments": [{"position": "user"}]}, seen)
    client = TestClient(_app(_settings()))
    r = client.get("/api/v1/admin/people/u1/assignments", headers={"Authorization": "Bearer t"})
    assert r.json()["assignments"] == [{"position": "user"}]
    assert seen["url"] == "http://registrar.test:8080/v1/tenants/platform/people/u1/assignments"
    # An id cannot leave its path segment.
    client.get("/api/v1/admin/people/a%3Fb/assignments", headers={"Authorization": "Bearer t"})
    assert seen["url"] == "http://registrar.test:8080/v1/tenants/platform/people/a%3Fb/assignments"


def test_an_invitation_carries_its_positions(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {"person": {"id": "new"}, "mailed": True}, seen, status=202)
    TestClient(_app(_settings())).post(
        "/api/v1/admin/people/invite",
        json={"email": "ada@example.com", "positions": ["sales-manager"]},
        headers={"Authorization": "Bearer t"},
    )
    assert seen["json"]["positions"] == ["sales-manager"]


def test_a_place_in_a_team_is_given_and_taken_at_the_registrar(monkeypatch):
    """A place in a team, and leading it, are assignments like a position:
    the registrar's to change, relayed with their own fields only."""
    client = TestClient(_app(_settings()))
    base = "http://registrar.test:8080/v1/tenants"
    auth = {"Authorization": "Bearer t"}

    seen: dict = {}
    _fake_client(monkeypatch, {"changed": True, "team": "crm"}, seen)
    client.post(
        "/api/v1/admin/people/give",
        json={"person": "u1", "team": "crm", "tenant": "other"},
        headers=auth,
    )
    assert seen["url"] == f"{base}/platform/actions/give"
    assert seen["json"] == {"person": "u1", "team": "crm"}

    seen = {}
    _fake_client(monkeypatch, {"changed": True, "team": "crm", "lead": True}, seen)
    client.post(
        "/api/v1/admin/people/take?tenant=acme",
        json={"person": "u1", "team": "crm", "lead": True},
        headers=auth,
    )
    assert seen["url"] == f"{base}/acme/actions/take"
    assert seen["json"] == {"person": "u1", "team": "crm", "lead": True}


def test_a_teams_members_are_read_at_the_registrar(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {"team": "crm", "members": [{"id": "u1"}], "leads": []}, seen)
    client = TestClient(_app(_settings()))
    auth = {"Authorization": "Bearer t"}
    r = client.get("/api/v1/admin/teams/crm/members?tenant=acme", headers=auth)
    assert r.json()["members"] == [{"id": "u1"}]
    assert (seen["method"], seen["url"]) == (
        "GET",
        "http://registrar.test:8080/v1/tenants/acme/teams/crm/members",
    )
    # A team's name cannot leave its path segment.
    client.get("/api/v1/admin/teams/a%3Fb/members", headers=auth)
    assert seen["url"] == "http://registrar.test:8080/v1/tenants/platform/teams/a%3Fb/members"

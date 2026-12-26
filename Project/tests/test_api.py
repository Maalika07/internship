from __future__ import annotations

import uuid

import pytest


def _register(client, email: str | None = None) -> str:
    email = email or f"pytest-{uuid.uuid4().hex[:10]}@example.com"
    response = client.post(
        "/api/register",
        json={"name": "Pytest Passenger", "email": email, "password": "secret123"},
    )
    assert response.status_code == 200, response.text
    return email


def test_health_and_flight_feed(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] in {"ok", "degraded"}

    flights = client.get("/api/flights")
    assert flights.status_code == 200
    payload = flights.json()
    assert len(payload) > 100
    assert {"flight_id", "gate", "departure_delay_minutes"} <= set(payload[0])


def test_passenger_journey_planner_is_deterministic(client):
    body = {
        "flight_id": "AI302",
        "flight_time": "23:30",
        "checked_bags": "Yes",
        "special_assistance": "No",
    }
    first = client.post("/api/passenger/journey-planner", json=body)
    second = client.post("/api/passenger/journey-planner", json=body)
    assert first.status_code == 200
    assert first.json()["status"] in {"ON_TIME", "HURRY", "CRITICAL"}
    assert first.json()["gate"] == second.json()["gate"]
    assert first.json()["terminal"] == second.json()["terminal"]
    assert len(first.json()["timeline"]) >= 3


def test_navigation_route(client):
    response = client.post(
        "/api/passenger/navigate",
        json={"origin": "Main Entrance T3", "destination": "Gate B12"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "SUCCESS"
    assert payload["waypoints"][0]["name"] == "Main Entrance T3"
    assert payload["waypoints"][-1]["name"] == "Gate B12"
    assert payload["total_estimated_walking_minutes"] > 0


def test_passenger_rag_answers_offline(client):
    response = client.post(
        "/api/passenger/query",
        json={"query": "What are the baggage and check-in policies?"},
    )
    assert response.status_code == 200
    assert len(response.json()["answer"]) > 40


def test_passenger_rag_retrieves_relevant_policy(client):
    response = client.post(
        "/api/passenger/query",
        json={"query": "Can I carry a power bank?"},
    )
    assert response.status_code == 200
    answer = response.json()["answer"].lower()
    assert "power bank" in answer
    assert "cabin baggage" in answer


def test_ops_flights_by_date_defaults_to_latest_day(client):
    summary = client.get("/api/ops/flights/summary")
    assert summary.status_code == 200
    latest = summary.json()[-1]["date"]

    rows = client.get("/api/ops/flights/by-date")
    assert rows.status_code == 200
    assert rows.json()
    assert len(rows.json()) <= 30
    assert rows.json()[0]["flight_no"] == client.get(
        f"/api/ops/flights/by-date?date={latest}"
    ).json()[0]["flight_no"]


@pytest.fixture
def registered_passenger(client):
    email = _register(client)
    yield email
    from backend.database import SessionLocal
    from backend.services.phase_8_auth import User

    with SessionLocal() as db:
        db.query(User).filter(User.email == email).delete()
        db.commit()


def test_passenger_registration_and_two_factor(client, registered_passenger):
    email = registered_passenger

    login = client.post(
        "/api/login", json={"email": email, "password": "secret123"}
    )
    assert login.status_code == 200
    assert login.json()["status"] == "2fa_required"

    code = login.json()["debug_code"]
    verify = client.post(
        "/api/passenger/verify-2fa", json={"email": email, "code": code}
    )
    assert verify.status_code == 200
    assert verify.json()["role"] == "passenger"
    assert verify.json()["access_token"]


def test_agent_chat_offline_fallback(client):
    response = client.post(
        "/api/chat",
        json={"query": "How does Heavy Rain affect airport disruption patterns?"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["final_answer"]
    assert payload["selected_operation_id"] is None


def test_agent_chat_reports_unknown_flight(client):
    response = client.post(
        "/api/chat",
        json={"query": "Why is flight AI302 operationally high risk?"},
    )
    assert response.status_code == 200
    payload = response.json()
    answer = payload["final_answer"].lower()
    assert "ai302" in answer
    assert "no operational record" in answer
    assert payload["selected_operation_id"] is None


def test_agent_chat_resolves_known_flight(client):
    response = client.post(
        "/api/chat",
        json={"query": "Why is flight AI304 operationally high risk?"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["selected_operation_id"]
    assert "AI304" in payload["final_answer"]


def test_crew_key_flow_and_rbac(client):
    verify_key = client.post(
        "/api/crew/verify-key",
        json={"department": "Ground Handling", "secret_key": "GH-ALPHA-7291"},
    )
    assert verify_key.status_code == 200
    assert verify_key.json()["status"] == "2fa_required"

    verify_2fa = client.post(
        "/api/crew/verify-2fa",
        json={
            "email": "Ground Handling",
            "code": verify_key.json()["debug_code"],
        },
    )
    assert verify_2fa.status_code == 200
    token = verify_2fa.json()["access_token"]

    unauthorized = client.post(
        "/api/ops/broadcasts", json={"team": "Ramp", "message": "test"}
    )
    assert unauthorized.status_code == 401

    created = client.post(
        "/api/ops/broadcasts",
        json={"team": "Ramp", "message": "Runway inspection in progress"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert created.status_code == 200
    message_id = created.json()["id"]

    listing = client.get("/api/ops/broadcasts")
    assert any(item["id"] == message_id for item in listing.json())

    deleted = client.delete(
        f"/api/ops/broadcasts/{message_id}",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert deleted.status_code == 200


def test_crew_secret_key_rejects_invalid_value(client):
    response = client.post(
        "/api/crew/verify-key",
        json={"department": "Ground Handling", "secret_key": "wrong-key"},
    )
    assert response.status_code == 401


def _create_crew_member(employee_id: str, department: str, password: str) -> None:
    from backend.database import SessionLocal
    from backend.models import CrewUser
    from backend.services.phase_8_auth import AuthManager

    with SessionLocal() as db:
        existing = (
            db.query(CrewUser)
            .filter(CrewUser.employee_id == employee_id)
            .first()
        )
        if existing:
            db.delete(existing)
            db.commit()
        db.add(
            CrewUser(
                employee_id=employee_id,
                name="Pytest Crew",
                department=department,
                role="Staff",
                email=f"{employee_id.lower()}@airport.test",
                password_hash=AuthManager.get_password_hash(password),
            )
        )
        db.commit()


def _delete_crew_member(employee_id: str) -> None:
    from backend.database import SessionLocal
    from backend.models import CrewUser

    with SessionLocal() as db:
        db.query(CrewUser).filter(CrewUser.employee_id == employee_id).delete()
        db.commit()


@pytest.fixture
def crew_member():
    employee_id = f"PYT{uuid.uuid4().hex[:8].upper()}"
    _create_crew_member(employee_id, "Ground Handling", "crewpass123")
    yield employee_id
    _delete_crew_member(employee_id)


def test_crew_employee_login_and_otp(client, crew_member):
    employee_id = crew_member

    wrong_department = client.post(
        "/api/crew/login",
        json={
            "employee_id": employee_id,
            "password": "crewpass123",
            "department": "ramp_operations",
            "secret_key": "RAMP-BRAVO-4453",
        },
    )
    assert wrong_department.status_code == 403

    bad_key = client.post(
        "/api/crew/login",
        json={
            "employee_id": employee_id,
            "password": "crewpass123",
            "department": "ground_handling",
            "secret_key": "not-the-key",
        },
    )
    assert bad_key.status_code == 401

    login = client.post(
        "/api/crew/login",
        json={
            "employee_id": employee_id,
            "password": "crewpass123",
            "department": "Ground Handling",
            "secret_key": "GH-ALPHA-7291",
        },
    )
    assert login.status_code == 200, login.text
    assert login.json()["status"] == "2fa_required"

    verify = client.post(
        "/api/crew/verify-otp",
        json={"employee_id": employee_id, "code": login.json()["debug_code"]},
    )
    assert verify.status_code == 200
    payload = verify.json()
    assert payload["role"] == "crew"
    assert payload["department"] == "Ground Handling"

    authorized = client.post(
        "/api/ops/broadcasts",
        json={"team": "Ground Handling", "message": "Crew login flow verified"},
        headers={"Authorization": f"Bearer {payload['access_token']}"},
    )
    assert authorized.status_code == 200
    client.delete(
        f"/api/ops/broadcasts/{authorized.json()['id']}",
        headers={"Authorization": f"Bearer {payload['access_token']}"},
    )


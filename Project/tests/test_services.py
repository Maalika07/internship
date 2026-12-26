from __future__ import annotations

from backend.services.common import OPERATION_ID_COLUMN, load_airport_dataset
from backend.services.phase_1_knowledge_base import build_knowledge_base
from backend.services.phase_2_retrievers import KeywordRetriever, VectorRetriever
from backend.services.phase_3_rrf import reciprocal_rank_fusion
from backend.services.phase_4_graph_intelligence import AirportGraphIntelligence
from backend.services.phase_5_rl_optimizer import AirportResourceRL
from backend.services.phase_8_auth import AuthManager, CrewKeyManager, TwoFactorManager
from backend.services.phase_10_journey import JourneyPlannerAgent
from backend.services.phase_11_navigation import TerminalMapNavigator


def test_dataset_is_deterministic_and_unique():
    first = load_airport_dataset()
    second = load_airport_dataset()
    assert first[OPERATION_ID_COLUMN].is_unique
    assert first["runway_id"].tolist() == second["runway_id"].tolist()
    assert first["origin"].tolist() == second["origin"].tolist()


def test_hybrid_retrieval_and_rrf_dedup():
    docs = build_knowledge_base(refresh=False)
    vector_hits = VectorRetriever(docs).search("runway congestion mitigation", top_k=5)
    keyword_hits = KeywordRetriever(docs).search("fog diversion procedure", top_k=5)
    assert vector_hits and keyword_hits

    fused = reciprocal_rank_fusion([vector_hits, keyword_hits], top_k=5)
    assert fused
    assert len({hit.doc.doc_id for hit in fused}) == len(fused)


def test_graph_resolution_and_search():
    graph = AirportGraphIntelligence()
    try:
        frame = load_airport_dataset()
        duplicate_flight = frame[frame["flight_id"].duplicated(keep=False)]["flight_id"].iloc[0]
        operation_id = graph.resolve_operation(f"Why is flight {duplicate_flight} delayed?")
        assert operation_id is not None

        hits = graph.search(f"Why is flight {duplicate_flight} delayed?", top_k=3)
        assert hits
        assert OPERATION_ID_COLUMN in hits[0].doc.metadata
    finally:
        graph.close()


def test_rl_policy_reacts_to_maintenance_and_congestion():
    rl = AirportResourceRL()
    rl.train(episodes=300)

    maintenance = rl.recommend(
        "OP-TEST", {"delay": 40.0, "congestion": 85.0, "maintenance_flag": 1}
    )
    assert maintenance["action"] == "request_maintenance_fast_track"
    assert maintenance["projected_delay_minutes"] < 40.0

    nominal = rl.recommend(
        "OP-TEST", {"delay": 4.0, "congestion": 20.0, "maintenance_flag": 0}
    )
    assert nominal["action"] == "standard_ops"
    assert nominal["expected_delay_reduction_minutes"] >= 0


def test_auth_helpers():
    hashed = AuthManager.get_password_hash("secret123")
    assert AuthManager.verify_password("secret123", hashed)
    assert not AuthManager.verify_password("wrong", hashed)

    token = AuthManager.create_access_token({"sub": "tester", "role": "admin"})
    claims = AuthManager.decode_access_token(token)
    assert claims["sub"] == "tester"
    assert claims["role"] == "admin"

    CrewKeyManager.load_keys()
    assert CrewKeyManager.validate_key("Ground Handling", "GH-ALPHA-7291")
    assert not CrewKeyManager.validate_key("Ground Handling", "nope")

    code = TwoFactorManager.generate_code("pytest@example.com")
    assert TwoFactorManager.verify_code("pytest@example.com", code)
    assert not TwoFactorManager.verify_code("pytest@example.com", code)


def test_journey_planner_status_logic():
    planner = JourneyPlannerAgent()
    tight = planner.generate_itinerary(
        "AI101",
        "Domestic",
        "10:00 AM",
        "10:20 AM",
        {"check_in": 15, "security": 20, "immigration": 0, "walk_to_gate": 12},
        checked_bags="Yes",
    )
    assert tight["status"] == "CRITICAL"

    comfortable = planner.generate_itinerary(
        "AI102",
        "Domestic",
        "08:00 AM",
        "12:00 PM",
        {"check_in": 10, "security": 10, "immigration": 0, "walk_to_gate": 10},
        checked_bags="No",
    )
    assert comfortable["status"] == "ON_TIME"
    assert any(event["action"] == "Free Time" for event in comfortable["timeline"])


def test_navigation_local_graph():
    navigator = TerminalMapNavigator()
    try:
        route = navigator.find_path("Main Entrance T3", "Gate B14")
        assert route["status"] == "SUCCESS"
        assert route["waypoints"][0]["name"] == "Main Entrance T3"
        assert route["waypoints"][-1]["name"] == "Gate B14"

        missing = navigator.find_path("Main Entrance T3", "Nonexistent Gate")
        assert missing["status"] == "NOT_FOUND"
    finally:
        navigator.close()

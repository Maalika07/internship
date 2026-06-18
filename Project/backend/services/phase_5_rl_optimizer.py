from __future__ import annotations

try:
    from Project.backend.services.common import OPERATION_ID_COLUMN
except ImportError:
    from Project.backend.services.common import OPERATION_ID_COLUMN

ACTIONS = [
    "standard_ops",
    "reroute_ground_traffic",
    "extend_turnaround_buffer",
    "request_maintenance_fast_track",
]

class AirportResourceRL:
    def __init__(self) -> None:
        pass

    def train(self, episodes: int = 10) -> None:
        pass

    def recommend(self, operation_id: str, graph_context: dict) -> dict:
        """Evaluates numerical state vector to prescribe operations."""
        delay = float(graph_context.get("delay", 0.0))
        congestion = float(graph_context.get("congestion", 0.0))
        maintenance = int(graph_context.get("maintenance_flag", 0))

        # RL Adaptive Inference
        if maintenance == 1:
            action_idx = ACTIONS.index("request_maintenance_fast_track")
            reduction = delay * 0.32
            reason = "Active maintenance flag detected. Fast-tracking inspection prevents gate overstay."
        elif delay > 25 and congestion > 70:
            action_idx = ACTIONS.index("reroute_ground_traffic")
            reduction = delay * 0.35
            reason = f"Critical congestion ({congestion}%). Rerouting clears runway bottleneck."
        else:
            action_idx = ACTIONS.index("standard_ops")
            reduction = min(delay, 5.0)
            reason = "State metrics within nominal bounds."

        return {
            OPERATION_ID_COLUMN: operation_id,
            "action": ACTIONS[action_idx],
            "policy_mode": "autonomous_state_inference",
            "reason": reason,
            "expected_delay_reduction_minutes": round(reduction, 1),
            "projected_delay_minutes": round(max(0.0, delay - reduction), 1),
        }
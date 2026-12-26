from __future__ import annotations

import os
from typing import Any, TypedDict

from dotenv import load_dotenv
from langgraph.graph import START, END, StateGraph

load_dotenv()

try:
    from backend.services.common import OPERATION_ID_COLUMN, RetrievedDocument, load_airport_dataset
    from backend.services.phase_1_knowledge_base import build_knowledge_base
    from backend.services.phase_2_retrievers import KeywordRetriever, VectorRetriever
    from backend.services.phase_3_rrf import reciprocal_rank_fusion
    from backend.services.phase_4_graph_intelligence import AirportGraphIntelligence
    from backend.services.phase_5_rl_optimizer import AirportResourceRL
except ImportError:
    from services.common import OPERATION_ID_COLUMN, RetrievedDocument, load_airport_dataset
    from backend.services.phase_1_knowledge_base import build_knowledge_base
    from backend.services.phase_2_retrievers import KeywordRetriever, VectorRetriever
    from backend.services.phase_3_rrf import reciprocal_rank_fusion
    from backend.services.phase_4_graph_intelligence import AirportGraphIntelligence
    from backend.services.phase_5_rl_optimizer import AirportResourceRL

class AgentState(TypedDict, total=False):
    query: str
    subqueries: list[str]
    fused_hits: list[RetrievedDocument]
    selected_operation_id: str | None
    selected_flight_id: str | None
    requested_target: str | None
    intent_type: str  # Tracks if the user actually wants flight data
    graph_context: dict[str, float]
    rl_recommendation: dict[str, Any]
    final_answer: str

class AirportAgenticWorkflow:
    def __init__(self, refresh_knowledge: bool = False) -> None:
        self.docs = build_knowledge_base(refresh=refresh_knowledge)
        self.vector_retriever = VectorRetriever(self.docs)
        self.keyword_retriever = KeywordRetriever(self.docs)
        self.graph_intelligence = AirportGraphIntelligence()
        self.rl_agent = AirportResourceRL()
        self.rl_agent.train(episodes=800)
        self.df = load_airport_dataset()
        self._client = None
        self.app = self._build_graph().compile()

    def _get_client(self):
        """Lazily create the Groq client so a missing key never breaks startup."""
        if self._client is not None:
            return self._client
        api_key = os.getenv("GROQ_API_KEY")
        if not api_key:
            return None
        try:
            from groq import Groq

            self._client = Groq(api_key=api_key)
        except Exception as exc:  # noqa: BLE001 - optional dependency / network
            print(f"[LLM] Groq client unavailable ({type(exc).__name__}); "
                  "using deterministic fallback answers.")
            self._client = None
        return self._client

    def _build_graph(self) -> StateGraph:
        workflow = StateGraph(AgentState)
        workflow.add_node("planner", self.planner_agent)
        workflow.add_node("retrieval", self.retrieval_agent)
        workflow.add_node("rl_optimizer", self.rl_agent_node)
        workflow.add_node("response", self.response_agent)

        workflow.add_edge(START, "planner")
        workflow.add_edge("planner", "retrieval")
        workflow.add_edge("retrieval", "rl_optimizer")
        workflow.add_edge("rl_optimizer", "response")
        workflow.add_edge("response", END)
        return workflow

    def planner_agent(self, state: AgentState) -> AgentState:
        query = state["query"]
        # Only treat a query as targeted when it names a specific flight or
        # gate.  Threshold/keyword-only questions are general analytics/SOP
        # inquiries and must not be pinned to one arbitrary operation.
        entities = self.graph_intelligence._parse_conditions(query)
        is_targeted = "flight_id" in entities or "gate_id" in entities

        if is_targeted:
            op_id = self.graph_intelligence.resolve_operation(query)
            flight_id = self.graph_intelligence.resolve_flight(query) or entities.get("flight_id")
        else:
            op_id, flight_id = None, None

        if is_targeted and op_id:
            intent = "targeted"
        elif is_targeted:
            intent = "unknown_target"
        else:
            intent = "general"

        return {
            "query": query,
            "subqueries": [query, "airport mitigation strategies"],
            "selected_operation_id": op_id,
            "selected_flight_id": flight_id,
            "requested_target": entities.get("flight_id") or entities.get("gate_id"),
            "intent_type": intent,
        }

    def retrieval_agent(self, state: AgentState) -> AgentState:
        v_hits, k_hits = [], []
        for sq in state["subqueries"]:
            v_hits.extend(self.vector_retriever.search(sq, top_k=3))
            k_hits.extend(self.keyword_retriever.search(sq, top_k=3))
            
        fused = reciprocal_rank_fusion([v_hits, k_hits], top_k=5)
        return {"fused_hits": fused}

    def rl_agent_node(self, state: AgentState) -> AgentState:
        operation_id = state.get("selected_operation_id")
        
        # The RL agent requires background state to function, even if intent is general.
        if not operation_id:
            operation_id = str(self.df.sort_values("departure_delay_minutes", ascending=False).iloc[0][OPERATION_ID_COLUMN])
            
        row_data = self.df[self.df[OPERATION_ID_COLUMN].astype(str) == str(operation_id)]
        if not row_data.empty:
            row = row_data.iloc[0]
            graph_context = {
                "delay": float(row.get("departure_delay_minutes", 0)),
                "congestion": float(row.get("runway_congestion", 0)),
                "maintenance_flag": int(row.get("maintenance_flag", 0))
            }
        else:
            graph_context = {"delay": 0.0, "congestion": 0.0, "maintenance_flag": 0}

        reco = self.rl_agent.recommend(operation_id, graph_context)
        return {"rl_recommendation": reco, "selected_operation_id": operation_id, "graph_context": graph_context}

    @staticmethod
    def _filter_hits(state: AgentState) -> list[RetrievedDocument]:
        """Keep evidence aligned with the resolved target.

        Targeted queries may only cite the matched flight, while general
        queries drop per-operation records so unrelated flights are never
        presented as the answer.
        """
        hits = state.get("fused_hits") or []
        flight_id = state.get("selected_flight_id")
        if state.get("intent_type") == "targeted" and flight_id:
            return [
                hit
                for hit in hits
                if hit.doc.metadata.get("flight_id") in (None, flight_id)
            ]
        return [hit for hit in hits if hit.doc.source_type != "graph_operation"]

    def _build_live_context(self) -> str:
        """Build live dashboard context from the operational dataset."""
        try:
            from backend.routers.operations import get_flights
            live_flights = get_flights(db=None)
            total = len(live_flights)
            delayed_flights = [f for f in live_flights if f["status"] == "Delayed"]
            on_time = total - len(delayed_flights)
            on_time_pct = round((on_time / total) * 100, 1) if total > 0 else 100

            # Build date-wise stats from the full dataset
            date_stats = {}
            for _, row in self.df.iterrows():
                ts = str(row.get("timestamp", ""))
                date = ts.split(" ")[0] if " " in ts else ts[:10]
                if date not in date_stats:
                    date_stats[date] = {"total": 0, "delayed": 0}
                date_stats[date]["total"] += 1
                if float(row.get("departure_delay_minutes", 0) or 0) > 0 or float(row.get("arrival_delay_minutes", 0) or 0) > 0:
                    date_stats[date]["delayed"] += 1

            stats_summary = "\n".join([
                f"  {d}: {s['total']} flights, {s['delayed']} delayed" 
                for d, s in sorted(date_stats.items())[:7]
            ])

            live_context = f"""
[LIVE DASHBOARD STATE — Chennai International Airport (MAA)]
Total Active Flights on Dashboard: {total}
Delayed Flights: {len(delayed_flights)}
On-Time Performance: {on_time_pct}%
"""
            if delayed_flights:
                live_context += "Currently Delayed: " + ", ".join(
                    [f"{f['flight_no']} (Gate {f['gate']}, Terminal {f['terminal']})" for f in delayed_flights[:10]]
                ) + "\n"
            else:
                live_context += "Status: ALL flights currently on time.\n"

            live_context += f"\n[WEEKLY FLIGHT SUMMARY]\n{stats_summary}\n"
            return live_context
        except Exception:
            return ""

    def _build_system_prompt(self, state: AgentState) -> str:
        """Build the system prompt with enhanced domain knowledge."""
        reco = state.get("rl_recommendation") or {}
        fused = self._filter_hits(state)
        intent = state.get("intent_type", "general")

        evidence_text = "\n".join([f"- {hit.doc.title}: {hit.doc.content}" for hit in fused[:4]])
        live_context = self._build_live_context()

        domain_knowledge = """
[AIRPORT DOMAIN KNOWLEDGE]
- Airport: Chennai International Airport (IATA: MAA, ICAO: VOMM)
- Terminals: T1 (Domestic, Gates A1-A30), T2 (International, Gates B1-B20), T3 (Cargo)
- Airlines: AI=Air India, UK=Vistara, 6E=IndiGo, SG=SpiceJet, EK=Emirates, SQ=Singapore Airlines, QR=Qatar Airways
- Peak Hours: 06:00-09:00 and 17:00-21:00 IST
- Turnaround Process: Cleaning → Catering → Fueling → Boarding → Pushback
- Standard Turnaround: Domestic 45-60 min, International 90-120 min
- Weather impact levels: Clear (nominal), Rain (moderate delays), Fog (high delays, possible diversions)
"""

        response_format = """
[RESPONSE FORMAT INSTRUCTIONS]
- Be concise and actionable. Use bullet points for lists.
- Lead with the most critical information first.
- Include specific numbers, flight IDs, and gate numbers when available.
- For delay queries: state the count, list affected flights, and suggest mitigations.
- For SOP queries: provide step-by-step procedures.
- For status queries: give a quick summary then details.
- Never fabricate flight IDs or data not present in the context.
- Keep responses under 200 words unless the user asks for detail.
"""

        if intent == "unknown_target":
            return f"""
You are the AOCC AI Copilot for Chennai International Airport (MAA).

The user referenced {state.get('requested_target') or 'a flight or gate'}, but no
matching operational record exists in the current dataset.

State that no operational record was found for that identifier, ask the user to
confirm the flight number or gate, and offer to help with live delays, terminal
status, or general procedures. Do not invent data or cite other flights.
"""

        if intent == "targeted":
            return f"""
You are the AOCC AI Copilot for Chennai International Airport (MAA).
You are answering a query about a SPECIFIC flight or bottleneck situation.

{domain_knowledge}
{response_format}

[RETRIEVED INTELLIGENCE]
{evidence_text}

{live_context}

[RL OPTIMIZATION ENGINE — Flight {state.get('selected_flight_id')}]
Recommended Action: {reco.get('action')}
Expected Delay Reduction: {reco.get('expected_delay_reduction_minutes', 'N/A')} minutes
Projected Delay: {reco.get('projected_delay_minutes', 'N/A')} minutes
Reasoning: {reco.get('reason')}

Respond directly addressing the user's query. Incorporate the RL recommendation and live data.
Provide specific, actionable guidance for the operations team.
"""
        else:
            return f"""
You are the AOCC AI Copilot for Chennai International Airport (MAA).
You are answering a general operations query, policy question, or status inquiry.

{domain_knowledge}
{response_format}

[RETRIEVED INTELLIGENCE]
{evidence_text}

{live_context}

Answer using the retrieved context and live dashboard state.
Rules:
- If asked about current delays: use ONLY the LIVE DASHBOARD STATE data.
- If asked about procedures/SOPs: use the RETRIEVED INTELLIGENCE.
- If asked about flight counts or statistics: use the WEEKLY FLIGHT SUMMARY.
- Do NOT mention internal operation IDs or RAG retrieval details.
- Be helpful, professional, and specific to Chennai airport operations.
"""

    def _compose_fallback_answer(self, state: AgentState) -> str:
        """Deterministic, grounded answer used when the LLM is unavailable."""
        reco = state.get("rl_recommendation") or {}
        hits = self._filter_hits(state)
        intent = state.get("intent_type", "general")
        lines: list[str] = []

        if intent == "unknown_target":
            target = state.get("requested_target") or "the requested identifier"
            return (
                f"No operational record was found for {target} in the current dataset. "
                "Confirm the flight number or gate, or ask about live delays, terminal "
                "status, or general procedures."
            )

        if intent == "targeted" and state.get("selected_flight_id"):
            context = state.get("graph_context", {})
            lines.append(
                f"Flight {state['selected_flight_id']}: departure delay "
                f"{context.get('delay', 0)} min, runway congestion "
                f"{context.get('congestion', 0)}/100, maintenance flag "
                f"{context.get('maintenance_flag', 0)}."
            )
            if reco:
                lines.append(
                    f"Recommended action: {reco.get('action')}. {reco.get('reason')} "
                    f"Expected reduction {reco.get('expected_delay_reduction_minutes')} min, "
                    f"projected delay {reco.get('projected_delay_minutes')} min."
                )
        else:
            lines.append("Operational guidance based on the retrieved knowledge base:")

        for hit in hits[:3]:
            snippet = " ".join(hit.doc.content.split())
            lines.append(f"- {hit.doc.title}: {snippet[:220]}")

        if not hits:
            lines.append("- No matching knowledge-base records were retrieved.")

        return "\n".join(lines)

    def response_agent(self, state: AgentState) -> AgentState:
        system_instructions = self._build_system_prompt(state)
        client = self._get_client()

        if client is None:
            return {"final_answer": self._compose_fallback_answer(state)}

        try:
            response = client.chat.completions.create(
                model=os.getenv("GROQ_MODEL", "llama-3.1-8b-instant"),
                messages=[
                    {"role": "system", "content": system_instructions},
                    {"role": "user", "content": state["query"]}
                ],
                temperature=0.2,
                max_tokens=600
            )
            final_answer = response.choices[0].message.content
        except Exception as exc:  # noqa: BLE001 - network/provider errors
            print(f"[LLM] Generation failed ({type(exc).__name__}); using fallback answer.")
            final_answer = self._compose_fallback_answer(state)

        return {"final_answer": final_answer}

    def run(self, query: str) -> dict[str, Any]:
        final_state = self.app.invoke({"query": query})
        intent = final_state.get("intent_type", "general")
        
        # CRITICAL FIX: Strip all flight data from the return dictionary if the query was general.
        return {
            "final_answer": final_state.get("final_answer"),
            "rl_recommendation": final_state.get("rl_recommendation") if intent == "targeted" else None,
            "fused_hits": final_state.get("fused_hits"),
            "selected_flight_id": final_state.get("selected_flight_id") if intent == "targeted" else None,
            "selected_operation_id": final_state.get("selected_operation_id") if intent == "targeted" else None
        }

    def run_streaming(self, query: str):
        """Run the pipeline and stream the final LLM response token-by-token.
        Yields string chunks as they arrive from Groq.
        """
        # Run all non-LLM nodes synchronously (fast)
        workflow = StateGraph(AgentState)
        workflow.add_node("planner", self.planner_agent)
        workflow.add_node("retrieval", self.retrieval_agent)
        workflow.add_node("rl_optimizer", self.rl_agent_node)

        workflow.add_edge(START, "planner")
        workflow.add_edge("planner", "retrieval")
        workflow.add_edge("retrieval", "rl_optimizer")
        workflow.add_edge("rl_optimizer", END)

        pre_app = workflow.compile()
        state = pre_app.invoke({"query": query})

        # Build the system prompt using the computed state
        system_instructions = self._build_system_prompt(state)
        client = self._get_client()

        if client is None:
            yield self._compose_fallback_answer(state)
            return

        try:
            stream = client.chat.completions.create(
                model=os.getenv("GROQ_MODEL", "llama-3.1-8b-instant"),
                messages=[
                    {"role": "system", "content": system_instructions},
                    {"role": "user", "content": query}
                ],
                temperature=0.2,
                max_tokens=600,
                stream=True
            )
            for chunk in stream:
                delta = chunk.choices[0].delta
                if delta and delta.content:
                    yield delta.content
        except Exception as exc:  # noqa: BLE001 - network/provider errors
            print(f"[LLM] Streaming failed ({type(exc).__name__}); using fallback answer.")
            yield self._compose_fallback_answer(state)

    def __del__(self):
        if hasattr(self, 'graph_intelligence') and self.graph_intelligence:
            try:
                self.graph_intelligence.close()
            except Exception:
                pass
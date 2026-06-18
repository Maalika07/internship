from __future__ import annotations

import os
from typing import TypedDict, Any
from groq import Groq
from dotenv import load_dotenv
from langgraph.graph import START, END, StateGraph

load_dotenv()

try:
    from Project.backend.services.common import OPERATION_ID_COLUMN, RetrievedDocument, load_airport_dataset
    from Project.backend.services.phase_1_knowledge_base import build_knowledge_base
    from Project.backend.services.phase_2_retrievers import KeywordRetriever, VectorRetriever
    from Project.backend.services.phase_3_rrf import reciprocal_rank_fusion
    from Project.backend.services.phase_4_graph_intelligence import AirportGraphIntelligence
    from Project.backend.services.phase_5_rl_optimizer import AirportResourceRL
except ImportError:
    from Project.backend.services.common import OPERATION_ID_COLUMN, RetrievedDocument, load_airport_dataset
    from Project.backend.services.phase_1_knowledge_base import build_knowledge_base
    from Project.backend.services.phase_2_retrievers import KeywordRetriever, VectorRetriever
    from Project.backend.services.phase_3_rrf import reciprocal_rank_fusion
    from Project.backend.services.phase_4_graph_intelligence import AirportGraphIntelligence
    from Project.backend.services.phase_5_rl_optimizer import AirportResourceRL

class AgentState(TypedDict, total=False):
    query: str
    subqueries: list[str]
    fused_hits: list[RetrievedDocument]
    selected_operation_id: str | None
    selected_flight_id: str | None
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
        self.rl_agent.train()
        self.df = load_airport_dataset()
        self.client = Groq(api_key=os.getenv("GROQ_API_KEY"))
        self.app = self._build_graph().compile()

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
        op_id = self.graph_intelligence.resolve_operation(query)
        flight_id = self.graph_intelligence.resolve_flight(query)
        
        # Determine intent: Did the Cypher query actually find a targeted match?
        # If the user asks a general SOP question, op_id will be None.
        intent = "targeted" if op_id else "general"

        return {
            "query": query,
            "subqueries": [query, "airport mitigation strategies"],
            "selected_operation_id": op_id,
            "selected_flight_id": flight_id,
            "intent_type": intent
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

    def response_agent(self, state: AgentState) -> AgentState:
        reco = state["rl_recommendation"]
        fused = state.get("fused_hits", [])
        intent = state.get("intent_type", "general")
        
        evidence_text = "\n".join([f"- {hit.doc.title}: {hit.doc.content}" for hit in fused[:4]])
        
        # Inject live flight data!
        try:
            from Project.backend.routers.operations import get_flights
            live_flights = get_flights(db=None)
            delayed_flights = [f for f in live_flights if f["status"] == "Delayed"]
            if delayed_flights:
                live_context = "\n[LIVE DASHBOARD STATE]\nCurrently Delayed Flights on the Live Dashboard: " + ", ".join([f"{f['flight_no']} ({f['airline']})" for f in delayed_flights]) + ".\n"
            else:
                live_context = "\n[LIVE DASHBOARD STATE]\nThere are currently NO delayed flights on the live dashboard.\n"
        except Exception:
            live_context = ""

        # Dynamically build the prompt based strictly on intent
        if intent == "targeted":
            system_instructions = f"""
            You are an expert Airport Operations AI Copilot.
            The user is asking about a specific bottleneck or flight situation.
            
            Retrieved Context:
            {evidence_text}
            {live_context}
            
            RL Strategy for Flight {state.get('selected_flight_id')}:
            Action: {reco.get('action')}
            Reasoning: {reco.get('reason')}
            
            Respond directly to the user's query utilizing the RL Strategy and the LIVE DASHBOARD STATE. Provide exact flight and delay details.
            """
        else:
            system_instructions = f"""
            You are an expert Airport Operations AI Copilot.
            The user is asking a general policy or procedural question, or asking about current delays.
            
            Retrieved Context:
            {evidence_text}
            {live_context}
            
            Answer the query using ONLY the provided retrieved context and the LIVE DASHBOARD STATE. 
            If the user asks about delayed flights, ALWAYS use the LIVE DASHBOARD STATE.
            DO NOT mention specific historical flight IDs from the Retrieved Context if the user is asking about current live delays.
            """

        try:
            # Generate response via LLM
            response = self.client.chat.completions.create(
                model=os.getenv("GROQ_MODEL", "llama-3.1-8b-instant"),
                messages=[
                    {"role": "system", "content": system_instructions},
                    {"role": "user", "content": state["query"]}
                ],
                temperature=0.2
            )
            final_answer = response.choices[0].message.content
        except Exception as e:
            final_answer = f"Error generating LLM response ({e})."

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

    def __del__(self):
        if hasattr(self, 'graph_intelligence') and self.graph_intelligence:
            try:
                self.graph_intelligence.close()
            except Exception:
                pass
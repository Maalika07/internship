from __future__ import annotations

import os
import re
from typing import Any, Optional

import pandas as pd
from dotenv import load_dotenv

try:
    from neo4j import GraphDatabase
except ImportError:  # pragma: no cover - driver is an optional dependency
    GraphDatabase = None  # type: ignore[assignment]

try:
    from backend.services.common import (
        KnowledgeDocument,
        OPERATION_ID_COLUMN,
        RetrievedDocument,
        load_airport_dataset,
    )
except ImportError:  # direct execution from backend/
    from services.common import (  # type: ignore
        KnowledgeDocument,
        OPERATION_ID_COLUMN,
        RetrievedDocument,
        load_airport_dataset,
    )

load_dotenv()

FLIGHT_PATTERN = re.compile(r"\b([A-Z0-9]{2,3}\d{3,4})\b")
GATE_PATTERN = re.compile(r"\b((?:T\d-)?[A-E]\d{1,2})\b")
DELAY_THRESHOLD_PATTERN = re.compile(r"delay\s*(?:>|above|over|greater than)\s*(\d+)")
CONGESTION_THRESHOLD_PATTERN = re.compile(
    r"congestion\s*(?:>|above|over|greater than)\s*(\d+)"
)


class AirportGraphIntelligence:
    """Neo4j-backed operational graph with a local DataFrame fallback.

    When Neo4j is unreachable the class transparently resolves operations
    against the in-memory dataset so graph-assisted RAG keeps working.
    """

    def __init__(self) -> None:
        self.uri = os.getenv("NEO4J_URI", "bolt://localhost:7687")
        self.user = os.getenv("NEO4J_USERNAME", "neo4j")
        self.password = os.getenv("NEO4J_PASSWORD", "password")
        self.df = load_airport_dataset()
        self.driver = None
        self.available = False
        self._connect()

    def _connect(self) -> None:
        if GraphDatabase is None:
            print("[GRAPH] neo4j driver not installed - using local graph fallback.")
            return

        driver = None
        try:
            driver = GraphDatabase.driver(
                self.uri,
                auth=(self.user, self.password),
                max_connection_lifetime=200,
                connection_timeout=5,
            )
            driver.verify_connectivity()
            self.driver = driver
            self._build_graph()
            self.available = True
            print(f"[GRAPH] Connected to Neo4j at {self.uri}.")
        except Exception as exc:  # noqa: BLE001 - degrade on any driver error
            if driver is not None:
                try:
                    driver.close()
                except Exception:
                    pass
            self.driver = None
            self.available = False
            print(
                f"[GRAPH] Neo4j unavailable ({type(exc).__name__}) - "
                "using local graph fallback."
            )

    def _build_graph(self) -> None:
        clean_df = self.df.replace({pd.NA: None})
        rows_data = clean_df.to_dict(orient='records')

        cypher = """
        UNWIND $rows AS row
        MERGE (o:Operation {id: row.operation_id})
        MERGE (f:Flight {id: row.flight_id})
        MERGE (g:Gate {id: row.gate_id})
        MERGE (o)-[:BELONGS_TO]->(f)
        MERGE (o)-[:ASSIGNED_TO]->(g)
        
        SET o.delay = toInteger(row.departure_delay_minutes),
            o.congestion = toFloat(row.runway_congestion),
            o.gate_occupancy = toFloat(row.gate_occupancy_pct),
            o.maintenance_flag = toInteger(row.maintenance_flag),
            o.risk = toFloat(row.disruption_risk),
            o.peak = toInteger(row.peak_hour),
            o.flight_id = row.flight_id,
            o.gate = row.gate,
            o.weather = row.weather_condition
        """
        with self.driver.session() as session:
            session.execute_write(lambda tx: tx.run(cypher, rows=rows_data))

    @staticmethod
    def _parse_conditions(query: str) -> dict[str, Any]:
        q_low = query.lower()
        q_upper = query.upper()
        conditions: dict[str, Any] = {}

        flight_match = FLIGHT_PATTERN.search(q_upper)
        gate_match = GATE_PATTERN.search(q_upper)
        delay_match = DELAY_THRESHOLD_PATTERN.search(q_low)
        congestion_match = CONGESTION_THRESHOLD_PATTERN.search(q_low)

        if flight_match:
            conditions["flight_id"] = flight_match.group(1)
        if gate_match:
            conditions["gate_id"] = gate_match.group(1)
        if "maintenance" in q_low:
            conditions["maintenance_flag"] = 1
        if "peak" in q_low:
            conditions["peak_hour"] = 1
        if delay_match:
            conditions["min_delay"] = int(delay_match.group(1))
        if congestion_match:
            conditions["min_congestion"] = int(congestion_match.group(1))

        conditions["order_by"] = (
            "disruption_risk" if "risk" in q_low else "departure_delay_minutes"
        )
        return conditions

    def _local_filter(self, query: str) -> pd.DataFrame:
        conditions = self._parse_conditions(query)
        mask = pd.Series(True, index=self.df.index)

        if "flight_id" in conditions:
            mask &= self.df["flight_id"] == conditions["flight_id"]
        if "gate_id" in conditions:
            gate = conditions["gate_id"]
            mask &= (self.df["gate_id"] == gate) | (self.df["gate"] == gate)
        if "maintenance_flag" in conditions:
            mask &= self.df["maintenance_flag"] == conditions["maintenance_flag"]
        if "peak_hour" in conditions:
            mask &= self.df["peak_hour"] == conditions["peak_hour"]
        if "min_delay" in conditions:
            mask &= self.df["departure_delay_minutes"] > conditions["min_delay"]
        if "min_congestion" in conditions:
            mask &= self.df["runway_congestion"] > conditions["min_congestion"]

        return self.df[mask].sort_values(conditions["order_by"], ascending=False)

    def resolve_operation(self, query: str) -> Optional[str]:
        """Resolve the most relevant operation id for a natural-language query."""
        if self.available and self.driver is not None:
            try:
                return self._resolve_operation_cypher(query)
            except Exception as exc:  # noqa: BLE001 - fall back to local data
                print(
                    f"[GRAPH] Cypher resolution failed ({type(exc).__name__}), "
                    "falling back to local index."
                )
        subset = self._local_filter(query)
        if subset.empty:
            return None
        return str(subset.iloc[0][OPERATION_ID_COLUMN])

    def _resolve_operation_cypher(self, query: str) -> Optional[str]:
        conditions = self._parse_conditions(query)
        cypher_conditions: list[str] = []
        params: dict[str, Any] = {}

        if "flight_id" in conditions:
            cypher_conditions.append("o.flight_id = $flight_id")
            params["flight_id"] = conditions["flight_id"]
        if "gate_id" in conditions:
            cypher_conditions.append("(g.id = $gate_id OR o.gate = $gate_id)")
            params["gate_id"] = conditions["gate_id"]
        if "maintenance_flag" in conditions:
            cypher_conditions.append("o.maintenance_flag = 1")
        if "peak_hour" in conditions:
            cypher_conditions.append("o.peak = 1")
        if "min_delay" in conditions:
            cypher_conditions.append("o.delay > $min_delay")
            params["min_delay"] = conditions["min_delay"]
        if "min_congestion" in conditions:
            cypher_conditions.append("o.congestion > $min_congestion")
            params["min_congestion"] = conditions["min_congestion"]

        match_clause = "MATCH (o:Operation)"
        if "gate_id" in conditions:
            match_clause += "-[:ASSIGNED_TO]->(g:Gate)"

        where_clause = (
            "WHERE " + " AND ".join(cypher_conditions) if cypher_conditions else ""
        )
        order_by = (
            "o.risk DESC"
            if conditions["order_by"] == "disruption_risk"
            else "o.delay DESC"
        )
        cypher = (
            f"{match_clause} {where_clause} "
            f"RETURN o.id AS op_id ORDER BY {order_by} LIMIT 1"
        )

        with self.driver.session() as session:
            result = session.run(cypher, **params).single()
            return result["op_id"] if result else None

    def resolve_flight(self, query: str) -> Optional[str]:
        op_id = self.resolve_operation(query)
        if not op_id:
            return None
        row = self.df[self.df[OPERATION_ID_COLUMN].astype(str) == str(op_id)]
        if row.empty:
            return None
        return str(row.iloc[0]["flight_id"])

    def search(self, query: str, top_k: int = 3) -> list[RetrievedDocument]:
        """Return graph-derived evidence documents for a query.

        The matched operation(s) are surfaced as ``RetrievedDocument``
        instances so they can be fused with the vector and keyword retrievers.
        """
        if top_k < 1:
            raise ValueError("top_k must be at least 1.")

        subset = self._local_filter(query)
        if subset.empty:
            return []

        backend = "graph:neo4j" if self.available else "graph:local"
        order_by = self._parse_conditions(query)["order_by"]
        results: list[RetrievedDocument] = []
        for rank, (_, row) in enumerate(subset.head(top_k).iterrows(), start=1):
            metadata = {
                OPERATION_ID_COLUMN: str(row[OPERATION_ID_COLUMN]),
                "flight_id": str(row["flight_id"]),
                "gate_id": str(row["gate_id"]),
                "terminal": str(row["terminal"]),
                "runway_id": str(row["runway_id"]),
                "weather_condition": str(row["weather_condition"]),
                "runway_congestion": int(row["runway_congestion"]),
                "gate_occupancy_pct": int(row["gate_occupancy_pct"]),
                "maintenance_flag": int(row["maintenance_flag"]),
                "departure_delay_minutes": int(row["departure_delay_minutes"]),
                "disruption_risk": float(row["disruption_risk"]),
            }
            content = (
                f"Operation {row[OPERATION_ID_COLUMN]} for flight {row['flight_id']} "
                f"at gate {row['gate_id']} ({row['terminal']}) used runway "
                f"{row['runway_id']}. Weather {row['weather_condition']}, runway "
                f"congestion {int(row['runway_congestion'])}/100, gate occupancy "
                f"{int(row['gate_occupancy_pct'])}%, maintenance flag "
                f"{int(row['maintenance_flag'])}. Resulting departure delay "
                f"{int(row['departure_delay_minutes'])} minutes."
            )
            doc = KnowledgeDocument(
                doc_id=f"graph::{row[OPERATION_ID_COLUMN]}",
                title=f"Graph record for {row['flight_id']} ({row[OPERATION_ID_COLUMN]})",
                content=content,
                source_type="graph_operation",
                metadata=metadata,
            )
            results.append(
                RetrievedDocument(
                    doc=doc,
                    score=float(row[order_by]),
                    retriever=backend,
                    rank=rank,
                )
            )
        return results

    def close(self) -> None:
        if self.driver is not None:
            try:
                self.driver.close()
            finally:
                self.driver = None
                self.available = False
from __future__ import annotations
import os
import re
import pandas as pd
from typing import Optional
from dotenv import load_dotenv
from neo4j import GraphDatabase

try:
    from Project.backend.services.common import KnowledgeDocument, RetrievedDocument, OPERATION_ID_COLUMN, load_airport_dataset
except ImportError:
    from Project.backend.services.common import KnowledgeDocument, RetrievedDocument, OPERATION_ID_COLUMN, load_airport_dataset

load_dotenv()

class AirportGraphIntelligence:
    def __init__(self) -> None:
        self.uri = os.getenv("NEO4J_URI", "bolt://localhost:7687")
        self.user = os.getenv("NEO4J_USERNAME", "neo4j")
        self.password = os.getenv("NEO4J_PASSWORD", "password")
        
        self.driver = GraphDatabase.driver(
            self.uri, 
            auth=(self.user, self.password),
            max_connection_lifetime=200
        )
        self.df = load_airport_dataset()
        self._build_graph()

    def _build_graph(self) -> None:
        """Pushes the dataset to Neo4j, creating nodes for robust Cypher filtering."""
        clean_df = self.df.replace({pd.NA: None, float('nan'): None})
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
            o.weather = row.weather_condition
        """
        with self.driver.session() as session:
            session.execute_write(lambda tx: tx.run(cypher, rows=rows_data))

    def resolve_operation(self, query: str) -> Optional[str]:
        """
        EXTREMELY ACCURATE CYPHER RESOLUTION:
        Reads exact conditions and builds a flawless database query.
        """
        q_low = query.lower()
        q_upper = query.upper()
        conditions = []
        params = {}

        # 1. Explicit Entity Matching
        flight_match = re.search(r"\b([A-Z0-9]{2,3}\d{3,4})\b", q_upper)
        gate_match = re.search(r"\b(T\d-G\d{1,2})\b", q_upper)

        if flight_match:
            conditions.append("o.flight_id = $flight_id")
            params["flight_id"] = flight_match.group(1)
        if gate_match:
            conditions.append("g.id = $gate_id")
            params["gate_id"] = gate_match.group(1)

        # 2. Dynamic Condition Matching
        if "maintenance" in q_low:
            conditions.append("o.maintenance_flag = 1")
        if "peak" in q_low:
            conditions.append("o.peak = 1")
            
        delay_match = re.search(r'delay\s*(?:>|above|over|greater than)\s*(\d+)', q_low)
        if delay_match:
            conditions.append(f"o.delay > {delay_match.group(1)}")
            
        congestion_match = re.search(r'congestion\s*(?:>|above|over|greater than)\s*(\d+)', q_low)
        if congestion_match:
            conditions.append(f"o.congestion > {congestion_match.group(1)}")

        # 3. Construct the perfect Cypher Query
        match_clause = "MATCH (o:Operation)"
        if gate_match:
            match_clause += "-[:ASSIGNED_TO]->(g:Gate)"
            
        where_clause = "WHERE " + " AND ".join(conditions) if conditions else ""
        order_clause = "o.risk DESC" if "risk" in q_low else "o.delay DESC"
        
        cypher = f"{match_clause} {where_clause} RETURN o.id AS op_id ORDER BY {order_clause} LIMIT 1"
        
        with self.driver.session() as session:
            result = session.run(cypher, **params).single()
            return result["op_id"] if result else None

    def resolve_flight(self, query: str) -> Optional[str]:
        op_id = self.resolve_operation(query)
        if op_id:
            row = self.df[self.df[OPERATION_ID_COLUMN].astype(str) == str(op_id)]
            if not row.empty:
                return str(row.iloc[0]['flight_id'])
        return None

    def search(self, query: str, top_k: int = 3) -> list:
        return [] 

    def close(self) -> None:
        self.driver.close()
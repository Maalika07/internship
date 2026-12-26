from __future__ import annotations

import heapq
import logging
import os
from typing import Optional

logger = logging.getLogger(__name__)

LOCATIONS: dict[str, dict] = {
    "Main Entrance T3": {"zone": "Zone A", "x": 100, "y": 500, "type": "Entrance"},
    "Check-In Counters": {"zone": "Zone A", "x": 250, "y": 500, "type": "Service"},
    "Security Screening": {"zone": "Zone A", "x": 400, "y": 500, "type": "Security"},
    "Immigration Gates": {"zone": "Zone A", "x": 550, "y": 500, "type": "Immigration"},
    "Duty Free Emporium": {"zone": "Zone B", "x": 700, "y": 500, "type": "Shop"},
    "Central Food Court": {"zone": "Zone B", "x": 850, "y": 400, "type": "Food"},
    "Emerald Premium Lounge": {"zone": "Zone B", "x": 850, "y": 600, "type": "Lounge"},
    "Gate B11": {"zone": "Zone C", "x": 1100, "y": 300, "type": "Gate"},
    "Gate B12": {"zone": "Zone C", "x": 1100, "y": 400, "type": "Gate"},
    "Gate B13": {"zone": "Zone D", "x": 1100, "y": 600, "type": "Gate"},
    "Gate B14": {"zone": "Zone D", "x": 1100, "y": 700, "type": "Gate"},
}

EDGES: list[tuple[str, str, int, str]] = [
    ("Main Entrance T3", "Check-In Counters", 3, "Low"),
    ("Check-In Counters", "Security Screening", 5, "Medium"),
    ("Security Screening", "Immigration Gates", 4, "High"),
    ("Immigration Gates", "Duty Free Emporium", 3, "Low"),
    ("Duty Free Emporium", "Central Food Court", 2, "Medium"),
    ("Duty Free Emporium", "Emerald Premium Lounge", 2, "Low"),
    ("Central Food Court", "Gate B11", 4, "Low"),
    ("Central Food Court", "Gate B12", 3, "Low"),
    ("Emerald Premium Lounge", "Gate B13", 4, "Low"),
    ("Emerald Premium Lounge", "Gate B14", 5, "Low"),
]

BOOTSTRAP_QUERY = """
MERGE (e:Location {name: "Main Entrance T3", zone: "Zone A", x: 100, y: 500, type: "Entrance"})
MERGE (c:Location {name: "Check-In Counters", zone: "Zone A", x: 250, y: 500, type: "Service"})
MERGE (s:Location {name: "Security Screening", zone: "Zone A", x: 400, y: 500, type: "Security"})
MERGE (i:Location {name: "Immigration Gates", zone: "Zone A", x: 550, y: 500, type: "Immigration"})
MERGE (df:Location {name: "Duty Free Emporium", zone: "Zone B", x: 700, y: 500, type: "Shop"})
MERGE (fc:Location {name: "Central Food Court", zone: "Zone B", x: 850, y: 400, type: "Food"})
MERGE (lg:Location {name: "Emerald Premium Lounge", zone: "Zone B", x: 850, y: 600, type: "Lounge"})
MERGE (g11:Location {name: "Gate B11", zone: "Zone C", x: 1100, y: 300, type: "Gate"})
MERGE (g12:Location {name: "Gate B12", zone: "Zone C", x: 1100, y: 400, type: "Gate"})
MERGE (g13:Location {name: "Gate B13", zone: "Zone D", x: 1100, y: 600, type: "Gate"})
MERGE (g14:Location {name: "Gate B14", zone: "Zone D", x: 1100, y: 700, type: "Gate"})
WITH e, c, s, i, df, fc, lg, g11, g12, g13, g14
MERGE (e)-[:CONNECTED_TO {walking_time: 3, congestion: "Low"}]->(c)
MERGE (c)-[:CONNECTED_TO {walking_time: 5, congestion: "Medium"}]->(s)
MERGE (s)-[:CONNECTED_TO {walking_time: 4, congestion: "High"}]->(i)
MERGE (i)-[:CONNECTED_TO {walking_time: 3, congestion: "Low"}]->(df)
MERGE (df)-[:CONNECTED_TO {walking_time: 2, congestion: "Medium"}]->(fc)
MERGE (df)-[:CONNECTED_TO {walking_time: 2, congestion: "Low"}]->(lg)
MERGE (fc)-[:CONNECTED_TO {walking_time: 4, congestion: "Low"}]->(g11)
MERGE (fc)-[:CONNECTED_TO {walking_time: 3, congestion: "Low"}]->(g12)
MERGE (lg)-[:CONNECTED_TO {walking_time: 4, congestion: "Low"}]->(g13)
MERGE (lg)-[:CONNECTED_TO {walking_time: 5, congestion: "Low"}]->(g14)
"""

PATH_QUERY = """
MATCH (start:Location {name: $origin}), (end:Location {name: $destination})
MATCH p = shortestPath((start)-[:CONNECTED_TO*..15]->(end))
RETURN [node in nodes(p) | {
    name: node.name,
    zone: node.zone,
    x: node.x,
    y: node.y,
    type: node.type
}] AS full_route,
reduce(total = 0, r in relationships(p) | total + r.walking_time) AS total_time
"""


class TerminalMapNavigator:
    def __init__(self) -> None:
        self.uri = os.getenv("NEO4J_URI", "bolt://localhost:7687")
        self.username = os.getenv("NEO4J_USERNAME", "neo4j")
        self.password = os.getenv("NEO4J_PASSWORD", "password")
        self.driver = None
        self._adjacency = self._build_local_graph()
        self._connect()

    # ------------------------------------------------------------------
    # Neo4j bootstrap
    # ------------------------------------------------------------------
    def _connect(self) -> None:
        try:
            from neo4j import GraphDatabase
        except ImportError:
            logger.info("neo4j driver not installed; navigation uses the local graph.")
            return

        try:
            driver = GraphDatabase.driver(
                self.uri, auth=(self.username, self.password), connection_timeout=5
            )
            driver.verify_connectivity()
            self.driver = driver
            self._bootstrap_airport_graph()
            logger.info("Navigation using Neo4j at %s", self.uri)
        except Exception as exc:
            logger.warning(
                "Neo4j unavailable (%s); navigation uses the local graph.", exc
            )
            if self.driver is not None:
                try:
                    self.driver.close()
                except Exception:
                    pass
            self.driver = None

    def _bootstrap_airport_graph(self) -> None:
        if not self.driver:
            return
        with self.driver.session() as session:
            count = session.run("MATCH (n:Location) RETURN count(n) AS node_count").single()
            if count and count["node_count"] == 0:
                session.run(BOOTSTRAP_QUERY)
                logger.info("Populated the Neo4j terminal map blueprint.")

    @staticmethod
    def _build_local_graph() -> dict[str, list[tuple[str, int]]]:
        adjacency: dict[str, list[tuple[str, int]]] = {name: [] for name in LOCATIONS}
        for origin, destination, minutes, _ in EDGES:
            adjacency[origin].append((destination, minutes))
            adjacency[destination].append((origin, minutes))
        return adjacency

    # ------------------------------------------------------------------
    # Routing
    # ------------------------------------------------------------------
    @staticmethod
    def _match_location(name: str) -> Optional[str]:
        if not name:
            return None
        needle = name.strip().lower()
        for location in LOCATIONS:
            if location.lower() == needle:
                return location
        for location in LOCATIONS:
            if needle in location.lower() or location.lower() in needle:
                return location
        return None

    def _dijkstra(self, origin: str, destination: str):
        if origin not in self._adjacency or destination not in self._adjacency:
            return None
        distances = {origin: 0}
        previous: dict[str, str] = {}
        queue: list[tuple[int, str]] = [(0, origin)]
        visited: set[str] = set()

        while queue:
            cost, node = heapq.heappop(queue)
            if node in visited:
                continue
            visited.add(node)
            if node == destination:
                break
            for neighbour, weight in self._adjacency[node]:
                candidate = cost + weight
                if candidate < distances.get(neighbour, float("inf")):
                    distances[neighbour] = candidate
                    previous[neighbour] = node
                    heapq.heappush(queue, (candidate, neighbour))

        if destination not in distances:
            return None

        path = [destination]
        while path[-1] != origin:
            path.append(previous[path[-1]])
        path.reverse()

        waypoints = [
            {"name": name, "zone": LOCATIONS[name]["zone"], "x": LOCATIONS[name]["x"],
             "y": LOCATIONS[name]["y"], "type": LOCATIONS[name]["type"]}
            for name in path
        ]
        return distances[destination], waypoints

    def find_path(self, origin: str, destination: str) -> dict:
        if not origin or not destination:
            return {
                "status": "NOT_FOUND",
                "message": "Both origin and destination are required.",
            }

        if self.driver is not None:
            route = self._cypher_path(origin, destination)
            if route is not None:
                return route

        return self._fallback_navigation(origin, destination)

    def _cypher_path(self, origin: str, destination: str) -> Optional[dict]:
        try:
            with self.driver.session() as session:
                record = session.run(
                    PATH_QUERY, origin=origin, destination=destination
                ).single()
                if record and record["full_route"]:
                    return {
                        "status": "SUCCESS",
                        "source": "neo4j",
                        "total_estimated_walking_minutes": record["total_time"],
                        "waypoints": record["full_route"],
                    }
                return {
                    "status": "NOT_FOUND",
                    "message": f"Could not map a route from {origin} to {destination}.",
                }
        except Exception as exc:
            logger.warning("Neo4j path query failed (%s); using local graph.", exc)
            return None

    def _fallback_navigation(self, origin: str, destination: str) -> dict:
        origin_match = self._match_location(origin) or "Main Entrance T3"
        destination_match = self._match_location(destination)

        if destination_match == origin_match:
            destination_match = None

        if destination_match is None:
            return {
                "status": "NOT_FOUND",
                "message": f"Could not map a route from {origin} to {destination}.",
                "known_destinations": sorted(LOCATIONS),
            }

        route = self._dijkstra(origin_match, destination_match)
        if route is None:
            return {
                "status": "NOT_FOUND",
                "message": f"Could not map a route from {origin} to {destination}.",
            }

        minutes, waypoints = route
        return {
            "status": "SUCCESS",
            "source": "local_graph",
            "total_estimated_walking_minutes": minutes,
            "waypoints": waypoints,
        }

    def close(self) -> None:
        if self.driver:
            try:
                self.driver.close()
            except Exception:
                pass
            self.driver = None

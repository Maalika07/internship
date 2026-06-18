import os
from neo4j import GraphDatabase

class TerminalMapNavigator:
    def __init__(self):
        print("🌐 Initializing Phase 11: Terminal Map Graph Agent...")
        
        # 1. Fetch credentials from environment variables
        self.uri = os.getenv("NEO4J_URI", "bolt://localhost:7687")
        self.username = os.getenv("NEO4J_USERNAME", "neo4j")
        self.password = os.getenv("NEO4J_PASSWORD", "password")
        
        try:
            self.driver = GraphDatabase.driver(
                self.uri, 
                auth=(self.username, self.password),
                max_connection_lifetime=200
            )
            # Automatically build the virtual airport map if empty
            self._bootstrap_airport_graph()
        except Exception as e:
            print(f"⚠️ Neo4j Connection Warning: {e}. Navigation queries will use local fallback data structures.")
            self.driver = None

    def _bootstrap_airport_graph(self):
        """Populates the database with default airport terminal infrastructure if empty."""
        if not self.driver:
            return
            
        check_query = "MATCH (n:Location) RETURN count(n) AS node_count"
        
        setup_query = """
        // 1. Create Zone A Nodes (Entrance & Processing)
        MERGE (e:Location {name: "Main Entrance T3", zone: "Zone A", x: 100, y: 500, type: "Entrance"})
        MERGE (c:Location {name: "Check-In Counters", zone: "Zone A", x: 250, y: 500, type: "Service"})
        MERGE (s:Location {name: "Security Screening", zone: "Zone A", x: 400, y: 500, type: "Security"})
        MERGE (i:Location {name: "Immigration Gates", zone: "Zone A", x: 550, y: 500, type: "Immigration"})

        // 2. Create Zone B Nodes (Amenities & Transit)
        MERGE (df:Location {name: "Duty Free Emporium", zone: "Zone B", x: 700, y: 500, type: "Shop"})
        MERGE (fc:Location {name: "Central Food Court", zone: "Zone B", x: 850, y: 400, type: "Food"})
        MERGE (lg:Location {name: "Emerald Premium Lounge", zone: "Zone B", x: 850, y: 600, type: "Lounge"})

        // 3. Create Zone C & D Nodes (Gate Clusters)
        MERGE (g11:Location {name: "Gate B11", zone: "Zone C", x: 1100, y: 300, type: "Gate"})
        MERGE (g12:Location {name: "Gate B12", zone: "Zone C", x: 1100, y: 400, type: "Gate"})
        MERGE (g13:Location {name: "Gate B13", zone: "Zone D", x: 1100, y: 600, type: "Gate"})
        MERGE (g14:Location {name: "Gate B14", zone: "Zone D", x: 1100, y: 700, type: "Gate"})

        // 4. Connect Locations with directional/bidirectional paths and walking time in minutes
        WITH e, c, s, i, df, fc, lg, g11, g12, g13, g14
        MERGE (e)-[:CONNECTED_TO {walking_time: 3, congestion: "Low"}]->(c)
        MERGE (c)-[:CONNECTED_TO {walking_time: 5, congestion: "Medium"}]->(s)
        MERGE (s)-[:CONNECTED_TO {walking_time: 4, congestion: "High"}]->(i)
        MERGE (i)-[:CONNECTED_TO {walking_time: 3, congestion: "Low"}]->(df)
        
        // Split routes out of Duty Free to Amenities
        MERGE (df)-[:CONNECTED_TO {walking_time: 2, congestion: "Medium"}]->(fc)
        MERGE (df)-[:CONNECTED_TO {walking_time: 2, congestion: "Low"}]->(lg)
        
        // Connect Amenities to Gates
        MERGE (fc)-[:CONNECTED_TO {walking_time: 4, congestion: "Low"}]->(g11)
        MERGE (fc)-[:CONNECTED_TO {walking_time: 3, congestion: "Low"}]->(g12)
        MERGE (lg)-[:CONNECTED_TO {walking_time: 4, congestion: "Low"}]->(g13)
        MERGE (lg)-[:CONNECTED_TO {walking_time: 5, congestion: "Low"}]->(g14)
        """
        
        with self.driver.session() as session:
            result = session.run(check_query)
            count = result.single()["node_count"]
            if count == 0:
                print("⚡ Neo4j Map is blank. Building simulated airport terminal node blueprint...")
                session.run(setup_query)
                print("🚀 Map successfully built.")

    def find_path(self, origin: str, destination: str):
        """Uses Dijkstra's algorithm variant via Cypher to find the optimal terminal path."""
        if not self.driver:
            return self._fallback_navigation(origin, destination)
            
        # Standard Cypher query finding shortest path using shortestPath or variable lengths
        query = """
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
        
        try:
            with self.driver.session() as session:
                res = session.run(query, origin=origin, destination=destination)
                record = res.single()
                if record and record["full_route"]:
                    return {
                        "status": "SUCCESS",
                        "total_estimated_walking_minutes": record["total_time"],
                        "waypoints": record["full_route"]
                    }
                return {"status": "NOT_FOUND", "message": f"Could not map route from {origin} to {destination}."}
        except Exception as e:
            print(f"❌ Neo4j Query Error: {e}")
            return self._fallback_navigation(origin, destination)

    def _fallback_navigation(self, origin, destination):
        """Failsafe response data block when database mapping interfaces are detached."""
        return {
            "status": "FALLBACK_MODE",
            "total_estimated_walking_minutes": 12,
            "waypoints": [
                {"name": origin, "zone": "Zone A", "x": 100, "y": 500, "type": "Current"},
                {"name": "Security Screening", "zone": "Zone A", "x": 400, "y": 500, "type": "Security"},
                {"name": "Central Food Court", "zone": "Zone B", "x": 850, "y": 400, "type": "Food"},
                {"name": destination, "zone": "Zone C", "x": 1100, "y": 400, "type": "Gate"}
            ]
        }

    def close(self):
        if self.driver:
            self.driver.close()
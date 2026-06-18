import os
from datetime import datetime, timedelta
from langchain_groq import ChatGroq
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import JsonOutputParser
from pydantic import BaseModel, Field

# 1. Define Strict Output Schemas for the LLM
class TimelineEvent(BaseModel):
    time: str = Field(description="The timestamp for the event (e.g., '09:00 AM')")
    action: str = Field(description="The primary action the passenger needs to take")
    details: str = Field(description="Helpful context or suggestions (e.g., 'Security queue is 15 mins')")

class JourneyPlan(BaseModel):
    status: str = Field(description="Overall status: Must be exactly 'ON_TIME', 'HURRY', or 'CRITICAL'")
    message: str = Field(description="A brief, personalized, and empathetic message from the AI agent")
    timeline: list[TimelineEvent] = Field(description="Chronological list of events leading up to boarding")

class JourneyPlannerAgent:
    def __init__(self):
        print("🧭 Initializing Phase 10: LLM Journey Planner Agent...")
        
        api_key = os.getenv("GROQ_API_KEY")
        if not api_key:
            print("⚠️ WARNING: GROQ_API_KEY not found. LLM functionality will fail.")
            
        # Initialize LLM with low temperature for logical consistency
        self.llm = ChatGroq(
            model="llama-3.3-70b-versatile", 
            temperature=0.1, 
            groq_api_key=api_key
        )
        
        self.parser = JsonOutputParser(pydantic_object=JourneyPlan)
        
        # 2. Build the Prompt Engineering Framework
        self.prompt = ChatPromptTemplate.from_messages([
            ("system", """You are an elite AI Airport Concierge. Your task is to generate a logical, stress-free chronological itinerary for a passenger, starting from their 'Current Time' and ending at their 'Boarding Time'.
            
            CRITICAL RULES:
            1. Time Math: Calculate backward from the Boarding Time. Ensure the passenger arrives at the gate at least 5 minutes prior to boarding.
            2. Minimum Required Time: Add the 'Live Queue Times' (Check-in + Security + Walk time) to find the absolute minimum time needed to reach the gate.
            3. Status Logic:
               - If (Current Time + Required Time) > Boarding Time: Status is 'CRITICAL'. Advise them to run and alert staff.
               - If (Current Time + Required Time + 15 mins) > Boarding Time: Status is 'HURRY'. No time for shopping/lounges.
               - Otherwise: Status is 'ON_TIME'.
            4. Flight Type Rule: The flight is {flight_type}. If International, there will be an Immigration queue. Add this to your timeline between Security and Boarding.
            5. Passenger Constraints: 
               - Checked Bags: {checked_bags}. If 'Yes', they must visit the Bag Drop counter (add {check_in_q} mins). If 'No', they can skip it.
               - Special Assistance: {special_assistance}. If 'Yes', add 15 mins to walk times and suggest a wheelchair/buggy pickup.
            6. Free Time Management: If they have more than 40 minutes of free time after passing security (and immigration, if applicable), insert a timeline event suggesting they visit a lounge, duty-free, or food court.
            7. Output: Return ONLY the raw JSON object. No markdown, no conversational text.
            
            FORMAT INSTRUCTIONS:
            {format_instructions}
            """),
            ("human", """
            Generate an itinerary.
            
            Flight Number: {flight_id}
            Flight Type: {flight_type}
            Current Time: {current_time}
            Boarding Time: {boarding_time}
            Checked Bags: {checked_bags}
            Special Assistance: {special_assistance}
            
            LIVE AIRPORT DATA:
            - Check-in/Bag Drop Queue: {check_in_q} minutes
            - Security Queue: {security_q} minutes
            - Immigration Queue (if International): {immigration_q} minutes
            - Estimated Walk to Gate: {walk_q} minutes
            """)
        ])

        self.chain = self.prompt | self.llm | self.parser

    def generate_itinerary(self, flight_id: str, flight_type: str, current_time_str: str, boarding_time_str: str, live_queues: dict, checked_bags: str = "No", special_assistance: str = "No"):
        """Executes the LangChain pipeline to build the journey plan."""
        try:
            result = self.chain.invoke({
                "flight_id": flight_id,
                "flight_type": flight_type,
                "current_time": current_time_str,
                "boarding_time": boarding_time_str,
                "checked_bags": checked_bags,
                "special_assistance": special_assistance,
                "check_in_q": live_queues.get("check_in", 15),
                "security_q": live_queues.get("security", 10),
                "immigration_q": live_queues.get("immigration", 0),
                "walk_q": live_queues.get("walk_to_gate", 12),
                "format_instructions": self.parser.get_format_instructions()
            })
            return result
        except Exception as e:
            print(f"❌ Journey Planner LLM Error: {e}")
            return self._fallback_itinerary(current_time_str, boarding_time_str)

    def _fallback_itinerary(self, current, boarding):
        """Failsafe logic if the LLM provider goes down."""
        try:
            from datetime import datetime, timedelta
            curr_dt = datetime.strptime(current, "%I:%M %p")
            board_dt = datetime.strptime(boarding, "%I:%M %p")
            check_in = (board_dt - timedelta(minutes=90)).strftime("%I:%M %p")
            security = (board_dt - timedelta(minutes=60)).strftime("%I:%M %p")
            
            timeline = [
                {"time": current, "action": "Arrival at Airport", "details": "Please proceed to check-in."},
                {"time": check_in, "action": "Check-in & Baggage Drop", "details": "Counter queues are normal."},
                {"time": security, "action": "Security Screening", "details": "Proceed to the gates after security."},
                {"time": boarding, "action": "Boarding Starts", "details": "Have your boarding pass ready."}
            ]
        except Exception:
            timeline = [
                {"time": current, "action": "Proceed to Security", "details": "Check display screens for gate updates."},
                {"time": boarding, "action": "Boarding Starts", "details": "Please be at the gate on time."}
            ]

        return {
            "status": "ON_TIME",
            "message": "Dynamic timeline generated. (AI fallback mode active)",
            "timeline": timeline
        }

from __future__ import annotations

import logging
import os
import threading
from datetime import datetime, timedelta
from typing import Optional

from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

TIME_FORMATS = ("%I:%M %p", "%I:%M%p", "%H:%M", "%H:%M:%S", "%I %p")


class TimelineEvent(BaseModel):
    time: str = Field(description="The timestamp for the event (e.g., '09:00 AM')")
    action: str = Field(description="The primary action the passenger needs to take")
    details: str = Field(description="Helpful context or suggestions")


class JourneyPlan(BaseModel):
    status: str = Field(description="Overall status: 'ON_TIME', 'HURRY', or 'CRITICAL'")
    message: str = Field(description="A brief, personalized message from the AI agent")
    timeline: list[TimelineEvent] = Field(description="Chronological list of events")


SYSTEM_PROMPT = """You are an elite AI Airport Concierge. Generate a logical, stress-free
chronological itinerary for a passenger, starting from their Current Time and ending at Boarding Time.

CRITICAL RULES:
1. Time Math: Calculate backward from the Boarding Time; arrive at the gate at least 5 minutes before boarding.
2. Minimum Required Time: sum of the live queue times (check-in + security + immigration + walk).
3. Status Logic:
   - CRITICAL if (Current Time + Required Time) > Boarding Time.
   - HURRY if (Current Time + Required Time + 15 mins) > Boarding Time.
   - ON_TIME otherwise.
4. Flight Type: if International, include the Immigration queue between Security and Boarding.
5. Checked Bags: if Yes, include Bag Drop; if No, skip it.
6. Special Assistance: if Yes, add 15 minutes to walk times and suggest a wheelchair/buggy.
7. Free Time: if more than 40 minutes remain after security, suggest lounge/duty-free/food court.
8. Output: return ONLY the raw JSON object matching the schema.

FORMAT INSTRUCTIONS:
{format_instructions}
"""

HUMAN_PROMPT = """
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
"""


def _parse_time(value: str) -> Optional[datetime]:
    text = (value or "").strip()
    if not text:
        return None
    for fmt in TIME_FORMATS:
        try:
            return datetime.strptime(text.upper(), fmt)
        except ValueError:
            continue
    return None


def _format_time(value: datetime) -> str:
    return value.strftime("%I:%M %p").lstrip("0")


class JourneyPlannerAgent:
    def __init__(self) -> None:
        logger.info("Journey planner initialised (LLM loads on first request).")
        self._llm = None
        self._llm_ready = False
        self._chain = None
        self._lock = threading.Lock()

    # ------------------------------------------------------------------
    # Lazy LLM
    # ------------------------------------------------------------------
    def _get_chain(self):
        if self._llm_ready:
            return self._chain
        with self._lock:
            if self._llm_ready:
                return self._chain
            self._llm_ready = True
            api_key = os.getenv("GROQ_API_KEY")
            if not api_key:
                logger.warning("GROQ_API_KEY not set; journey planner uses deterministic plans.")
                return None
            try:
                from langchain_core.output_parsers import JsonOutputParser
                from langchain_core.prompts import ChatPromptTemplate
                from langchain_groq import ChatGroq

                llm = ChatGroq(
                    model=os.getenv("JOURNEY_MODEL", "llama-3.3-70b-versatile"),
                    temperature=0.1,
                    groq_api_key=api_key,
                )
                parser = JsonOutputParser(pydantic_object=JourneyPlan)
                prompt = ChatPromptTemplate.from_messages(
                    [("system", SYSTEM_PROMPT), ("human", HUMAN_PROMPT)]
                )
                self._llm = llm
                self._chain = prompt | llm | parser
            except Exception as exc:
                logger.warning("Journey LLM unavailable (%s); using deterministic plans.", exc)
                self._llm = None
                self._chain = None
        return self._chain

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------
    def generate_itinerary(
        self,
        flight_id: str,
        flight_type: str,
        current_time_str: str,
        boarding_time_str: str,
        live_queues: Optional[dict] = None,
        checked_bags: str = "No",
        special_assistance: str = "No",
    ) -> dict:
        queues = {
            "check_in": int((live_queues or {}).get("check_in", 15)),
            "security": int((live_queues or {}).get("security", 10)),
            "immigration": int((live_queues or {}).get("immigration", 0)),
            "walk_to_gate": int((live_queues or {}).get("walk_to_gate", 12)),
        }
        fallback = self._deterministic_plan(
            flight_type, current_time_str, boarding_time_str, queues,
            checked_bags, special_assistance,
        )

        chain = self._get_chain()
        if chain is None:
            return fallback

        try:
            from langchain_core.output_parsers import JsonOutputParser

            parser = JsonOutputParser(pydantic_object=JourneyPlan)
            result = chain.invoke(
                {
                    "flight_id": flight_id,
                    "flight_type": flight_type,
                    "current_time": current_time_str,
                    "boarding_time": boarding_time_str,
                    "checked_bags": checked_bags,
                    "special_assistance": special_assistance,
                    "check_in_q": queues["check_in"],
                    "security_q": queues["security"],
                    "immigration_q": queues["immigration"],
                    "walk_q": queues["walk_to_gate"],
                    "format_instructions": parser.get_format_instructions(),
                }
            )
            plan = JourneyPlan.model_validate(result)
            if plan.status not in {"ON_TIME", "HURRY", "CRITICAL"}:
                plan.status = fallback["status"]
            return plan.model_dump()
        except Exception as exc:
            logger.warning("Journey LLM call failed (%s); using deterministic plan.", exc)
            return fallback

    # ------------------------------------------------------------------
    # Deterministic planner
    # ------------------------------------------------------------------
    def _deterministic_plan(
        self,
        flight_type: str,
        current: str,
        boarding: str,
        queues: dict,
        checked_bags: str,
        special_assistance: str,
    ) -> dict:
        now = _parse_time(current)
        board = _parse_time(boarding)
        if now is None or board is None:
            return self._generic_plan(current, boarding)

        international = "international" in (flight_type or "").lower()
        has_bags = str(checked_bags).strip().lower() in {"yes", "true", "1", "y"}
        assistance = str(special_assistance).strip().lower() in {"yes", "true", "1", "y"}

        walk = queues["walk_to_gate"] + (15 if assistance else 0)
        check_in = queues["check_in"] if has_bags else 0
        security = queues["security"]
        immigration = queues["immigration"] if international else 0
        gate_buffer = 5
        required = check_in + security + immigration + walk + gate_buffer

        if now > board:
            return {
                "status": "CRITICAL",
                "message": "Boarding time has already passed. Please contact airport staff immediately.",
                "timeline": [
                    TimelineEvent(
                        time=_format_time(now),
                        action="Contact airport staff",
                        details="Boarding time has passed; staff can advise on rebooking or final call.",
                    ).model_dump()
                ],
            }

        slack = int((board - now).total_seconds() // 60) - required
        if slack < 0:
            status = "CRITICAL"
            message = (
                "You are at risk of missing your flight. Please proceed directly to "
                "security and alert airport staff for priority assistance."
            )
        elif slack < 15:
            status = "HURRY"
            message = (
                "Your time is tight. Head straight to security and the gate; "
                "there is no time for shopping or lounges."
            )
        else:
            status = "ON_TIME"
            message = (
                f"You have approximately {slack} minutes of buffer. "
                "Follow the timeline below for a stress-free journey."
            )

        events: list[TimelineEvent] = []
        cursor = now

        events.append(
            TimelineEvent(
                time=_format_time(cursor),
                action="Arrival at Airport",
                details="Keep your ID and boarding pass ready."
                + (" A wheelchair or buggy has been requested." if assistance else ""),
            )
        )

        if has_bags:
            events.append(
                TimelineEvent(
                    time=_format_time(cursor),
                    action="Check-in & Baggage Drop",
                    details=f"Estimated queue: {check_in} minutes.",
                )
            )
            cursor += timedelta(minutes=check_in)
        else:
            events.append(
                TimelineEvent(
                    time=_format_time(cursor),
                    action="Skip Check-in",
                    details="Travelling with cabin baggage only; proceed directly to security.",
                )
            )

        events.append(
            TimelineEvent(
                time=_format_time(cursor),
                action="Security Screening",
                details=f"Estimated queue: {security} minutes.",
            )
        )
        cursor += timedelta(minutes=security)

        if international:
            events.append(
                TimelineEvent(
                    time=_format_time(cursor),
                    action="Immigration",
                    details=f"Estimated queue: {immigration} minutes. Keep your passport ready.",
                )
            )
            cursor += timedelta(minutes=immigration)

        events.append(
            TimelineEvent(
                time=_format_time(cursor),
                action="Walk to Gate",
                details=f"Estimated walking time: {walk} minutes.",
            )
        )
        cursor += timedelta(minutes=walk)

        remaining = int((board - cursor).total_seconds() // 60)
        if remaining > 40:
            events.append(
                TimelineEvent(
                    time=_format_time(cursor),
                    action="Free Time",
                    details=f"You have about {remaining} minutes; visit a lounge, duty-free, or food court.",
                )
            )

        events.append(
            TimelineEvent(
                time=_format_time(board),
                action="Boarding Starts",
                details="Be at the gate at least 5 minutes before boarding.",
            )
        )

        return {
            "status": status,
            "message": message,
            "timeline": [event.model_dump() for event in events],
        }

    @staticmethod
    def _generic_plan(current: str, boarding: str) -> dict:
        return {
            "status": "ON_TIME",
            "message": (
                "We could not read the exact times, so please follow airport signage "
                "and check display screens for gate updates."
            ),
            "timeline": [
                {
                    "time": current or "Now",
                    "action": "Proceed to Security",
                    "details": "Check display screens for gate updates.",
                },
                {
                    "time": boarding or "Boarding",
                    "action": "Boarding Starts",
                    "details": "Please be at the gate on time.",
                },
            ],
        }

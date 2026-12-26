/**
 * Shared response types for the UGOCC API layer.
 *
 * These mirror the payload shapes returned by the FastAPI backend
 * (backend/routers/*). Keeping them in one place lets the dashboard pages
 * consume API data with real types instead of `any`.
 */

/* ------------------------------------------------------------------ *
 * Ground operations (/api/ops/*)
 * ------------------------------------------------------------------ */

export interface FlightSummary {
  date: string;
  total_flights: number;
  arrivals: number;
  departures: number;
  delayed: number;
  on_time_pct: number;
  avg_delay_mins: number;
  total_passengers: number;
  weather_distribution: Record<string, number>;
}

export interface DateFlight {
  flight_no: string;
  airline: string;
  aircraft: string;
  gate: string;
  terminal: string;
  time: string;
  type: string;
  flight_category: string;
  arrival_delay: number;
  departure_delay: number;
  status: string;
  passengers: number;
  weather: string;
  staff_availability: string;
}

export interface BaggageItem {
  bag_id: string;
  flight: string;
  status: string;
  belt: string;
  delay_mins: number;
}

export interface TurnaroundItem {
  flight: string;
  cleaning: boolean;
  catering: boolean;
  fueling: boolean;
  boarding: boolean;
  pushback: boolean;
}

export type TurnaroundField = "cleaning" | "catering" | "fueling" | "boarding" | "pushback";

export interface FuelItem {
  aircraft: string;
  flight: string;
  fuel_required: number;
  fuel_loaded: number;
  status: string;
}

export interface SecurityItem {
  alert_id: string;
  type: string;
  location: string;
  severity: string;
  passengers: number;
}

export interface CargoItem {
  cargo_id: string;
  shipment: string;
  status: string;
  destination: string;
}

export interface MaintenanceItem {
  aircraft: string;
  flight: string;
  issue: string;
  priority: string;
  status: string;
}

export interface TerminalItem {
  terminal: string;
  security_wait: number;
  immigration_wait: number;
  occupancy: number;
}

export interface Broadcast {
  id: string;
  team: string;
  message: string;
  timestamp: string;
}

export interface TwinAircraft {
  id?: string;
  flight?: string;
  gate?: string;
  status?: string;
  [key: string]: unknown;
}

export interface TwinVehicle {
  id?: string;
  type?: string;
  location?: string;
  status?: string;
  [key: string]: unknown;
}

export interface TwinData {
  aircraft: TwinAircraft[];
  vehicles: TwinVehicle[];
}

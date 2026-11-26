import { readFileSync } from "node:fs";
import { CLINIC_FILE } from "./config";

export type Clinic = { name: string; phone: string; afterHours?: string };

/** Practice name and phone numbers from config/clinic.json. */
export function getClinic(): Clinic {
  try {
    const c = JSON.parse(readFileSync(CLINIC_FILE, "utf8")) as Partial<Clinic>;
    return { name: c.name || "Your clinic", phone: c.phone || "", afterHours: c.afterHours || undefined };
  } catch {
    return { name: "Your clinic", phone: "" };
  }
}

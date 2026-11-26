/**
 * Fixed app text for the patient copy. The model never writes these lines.
 *
 * - Section titles, in each language.
 * - The "when to get help" block: 911, the clinic's phone, and the 988 line,
 *   which a plain keyword check adds whenever the note mentions mood,
 *   depression, suicide or self-harm. The check only ever adds the line.
 */
import type { Clinic } from "./clinic";
import type { Audience, Language, SectionKey } from "./types";

export const SECTION_ORDER: SectionKey[] = ["why", "found", "medicines", "tests", "home", "next", "warning"];

export const SECTION_TITLES: Record<Language, Record<SectionKey, string>> = {
  en: {
    why: "Why you came in",
    found: "What we found",
    medicines: "Your medicines",
    tests: "Tests and referrals",
    home: "What to do at home",
    next: "Your next visit",
    warning: "Call us or get help if",
  },
  es: {
    why: "Por qué vino",
    found: "Lo que encontramos",
    medicines: "Sus medicinas",
    tests: "Pruebas y referidos",
    home: "Qué hacer en casa",
    next: "Su próxima cita",
    warning: "Llámenos o busque ayuda si",
  },
};

/** For a parent or caregiver, the "you" in titles means the person giving care. */
export function sectionTitle(language: Language, key: SectionKey, audience: Audience): string {
  if (audience === "caregiver" && language === "en") {
    if (key === "why") return "Why your child came in";
    if (key === "medicines") return "Your child's medicines";
    if (key === "next") return "Your child's next visit";
  }
  if (audience === "caregiver" && language === "es") {
    if (key === "why") return "Por qué vino su hijo o hija";
    if (key === "medicines") return "Las medicinas de su hijo o hija";
    if (key === "next") return "La próxima cita de su hijo o hija";
  }
  return SECTION_TITLES[language][key];
}

export const DOC_TITLE: Record<Language, string> = { en: "Your visit summary", es: "Resumen de su visita" };

const MENTAL_HEALTH = /\b(suicid\w*|self[- ]harm|hurt(ing)? (him|her|them)sel(f|ves)|SI\b|HI\b|depress\w*|PHQ-?9|988|crisis line|safety plan)/i;

/** True when the note touches mood or safety; the 988 line is then always added. */
export function needsCrisisLine(note: string): boolean {
  return MENTAL_HEALTH.test(note);
}

export function safetyLines(language: Language, clinic: Clinic, crisis: boolean): string[] {
  const phone = clinic.phone ? (language === "es" ? ` al ${clinic.phone}` : ` at ${clinic.phone}`) : "";
  const after = clinic.afterHours ? (language === "es" ? ` Fuera de horario: ${clinic.afterHours}.` : ` After hours: ${clinic.afterHours}.`) : "";
  if (language === "es") {
    return [
      "Si cree que es una emergencia, llame al 911.",
      ...(crisis ? ["Si tiene pensamientos de hacerse daño, llame o envíe un mensaje de texto al 988 en cualquier momento."] : []),
      `¿Preguntas? Llame a ${clinic.name}${phone}.${after}`,
    ];
  }
  return [
    "If you think it is an emergency, call 911.",
    ...(crisis ? ["If you have thoughts of hurting yourself, call or text 988 any time."] : []),
    `Questions? Call ${clinic.name}${phone}.${after}`,
  ];
}

export const DISCLAIMER: Record<Language, string> = {
  en: "Your care team wrote this summary from your visit note and checked it. If anything here is different from what you were told, call us.",
  es: "Su equipo de atención escribió este resumen a partir de la nota de su visita y lo revisó. Si algo aquí es diferente de lo que le dijeron, llámenos.",
};

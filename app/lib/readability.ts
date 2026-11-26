/**
 * Reading level, measured by plain code (never asked of the model).
 *
 * English: Flesch-Kincaid grade = 0.39 x words per sentence + 11.8 x syllables per word - 15.59.
 * Spanish: Crawford grade = -0.205 x sentences per 100 words + 0.049 x syllables per 100 words - 3.407.
 *
 * Medicine names are left out of the count: the patient needs them exactly as
 * written on the bottle, and "atorvastatin" alone would add a grade.
 */
import type { Language, Readability } from "./types";

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

export function words(text: string): string[] {
  return text.match(WORD) ?? [];
}

/** Splits text into sentences on . ! ? (keeping decimals like 8.9 and "a.m." together). */
export function splitSentences(text: string): string[] {
  return text
    .replace(/(\d)\.(\d)/g, "$1·$2")
    .replace(/\b(a|p)\.m\./gi, "$1m")
    .split(/(?<=[.!?¿¡:;])\s+|\n+/)
    .map((x) => x.trim())
    .filter((x) => words(x).length > 0);
}

export function syllablesEn(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 1; // numbers and symbols count as one
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

const ES_VOWEL = /[aeiouáéíóúü]/;
const ES_STRONG = /[aeoáéóíú]/; // accented i and u break a diphthong

export function syllablesEs(word: string): number {
  const w = word.toLowerCase().replace(/[^a-záéíóúüñ]/g, "").replace(/qu([ei])/g, "q$1").replace(/gu([ei])/g, "g$1");
  if (!w) return 1;
  let count = 0;
  let i = 0;
  while (i < w.length) {
    if (!ES_VOWEL.test(w[i])) {
      i++;
      continue;
    }
    // A run of vowels: one syllable, plus one for each pair of strong vowels side by side (hiato).
    let j = i;
    while (j < w.length && ES_VOWEL.test(w[j])) j++;
    const run = w.slice(i, j);
    count += 1;
    for (let k = 1; k < run.length; k++) if (ES_STRONG.test(run[k - 1]) && ES_STRONG.test(run[k])) count++;
    i = j;
  }
  return Math.max(1, count);
}

export function measure(texts: string[], language: Language, skipWords: string[] = []): Readability {
  const skip = new Set(skipWords.map((w) => w.toLowerCase()));
  let sentenceCount = 0;
  let wordCount = 0;
  let syllables = 0;
  for (const t of texts) {
    for (const sentence of splitSentences(t)) {
      const ws = words(sentence).filter((w) => !skip.has(w.toLowerCase()));
      if (!ws.length) continue;
      sentenceCount++;
      wordCount += ws.length;
      for (const w of ws) syllables += language === "es" ? syllablesEs(w) : syllablesEn(w);
    }
  }
  if (!wordCount) return { grade: 0, words: 0, sentences: 0, formula: language === "es" ? "Crawford" : "Flesch-Kincaid" };
  if (language === "es") {
    const perHundredSentences = (sentenceCount / wordCount) * 100;
    const perHundredSyllables = (syllables / wordCount) * 100;
    const grade = -0.205 * perHundredSentences + 0.049 * perHundredSyllables - 3.407;
    return { grade: round(grade), words: wordCount, sentences: sentenceCount, formula: "Crawford" };
  }
  const grade = 0.39 * (wordCount / sentenceCount) + 11.8 * (syllables / wordCount) - 15.59;
  return { grade: round(grade), words: wordCount, sentences: sentenceCount, formula: "Flesch-Kincaid" };
}

function round(n: number): number {
  return Math.round(Math.max(0, n) * 10) / 10;
}

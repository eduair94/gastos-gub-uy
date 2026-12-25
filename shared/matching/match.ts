/**
 * Pure watch↔call matcher. No DB, no I/O — exhaustively unit testable. Lives in
 * shared/ so both the cron matcher (src/jobs) and the watch dry-run endpoint
 * (app/server) use one implementation.
 *
 * A call matches a watch when a TRIGGER fires AND all REFINEMENTS pass:
 *   triggers (OR)     : category intersection, or keyword hit (any/all)
 *   refinements (AND) : buyer, value range, procurement method
 * A watch with no category/keyword triggers but a buyer/method filter is treated
 * as buyer-/method-triggered (matches every call satisfying that refinement).
 */
import type { IWebhookFilters } from "../types/monitor";
import { supplierKey } from "../utils/supplier-id";
import { keywordMatcher, splitKeywords } from "../utils/text";

export interface WatchInput {
  categories: string[];
  keywords: string[];
  keywordMode: "any" | "all";
  buyers: string[];
  minValue?: number | undefined;
  maxValue?: number | undefined;
  procurementMethods?: string[] | undefined;
}

export interface OpenCallMatchView {
  classificationSet: string[];
  /** Already normalized (shared/utils/text.normalizeText). */
  searchText: string;
  buyerId?: string | undefined;
  estimatedValue?: number | undefined;
  procurementMethodDetails?: string | undefined;
}

export interface MatchReason {
  categories: string[];
  keywords: string[];
}

interface Keyword { text: string; matches: (searchText: string) => boolean }

/** Una alerta se compara contra miles de llamados: sus palabras se preparan una sola vez. */
const prepared = new WeakMap<string[], Keyword[]>();

function prepareKeywords(keywords: string[]): Keyword[] {
  let out = prepared.get(keywords);
  if (!out) {
    out = splitKeywords(keywords).map(text => ({ text, matches: keywordMatcher(text) }));
    prepared.set(keywords, out);
  }
  return out;
}

function passesRefinements(watch: WatchInput, call: OpenCallMatchView): boolean {
  if (watch.buyers?.length) {
    if (!call.buyerId || !watch.buyers.includes(call.buyerId)) return false;
  }
  if (watch.procurementMethods?.length) {
    if (!call.procurementMethodDetails || !watch.procurementMethods.includes(call.procurementMethodDetails)) {
      return false;
    }
  }
  // Value range only excludes a call that HAS a value outside the range. A call
  // with no published estimate is never excluded (deadlines matter more).
  if (typeof call.estimatedValue === "number") {
    if (typeof watch.minValue === "number" && call.estimatedValue < watch.minValue) return false;
    if (typeof watch.maxValue === "number" && call.estimatedValue > watch.maxValue) return false;
  }
  return true;
}

export function watchMatchesCall(watch: WatchInput, call: OpenCallMatchView): MatchReason | null {
  // --- Refinements (cheap rejects) ---
  if (!passesRefinements(watch, call)) return null;

  const categories = watch.categories ?? [];
  const keywords = prepareKeywords(watch.keywords ?? []);
  const hasTriggers = categories.length > 0 || keywords.length > 0;

  // --- No category/keyword triggers: buyer-/method-only watch ---
  if (!hasTriggers) {
    if ((watch.buyers?.length ?? 0) > 0 || (watch.procurementMethods?.length ?? 0) > 0) {
      return { categories: [], keywords: [] };
    }
    return null; // an empty watch matches nothing
  }

  // --- Triggers (OR) ---
  const matchedCategories = categories.filter(c => call.classificationSet.includes(c));

  let matchedKeywords: string[] = [];
  if (keywords.length) {
    const hits = keywords.filter(k => k.matches(call.searchText)).map(k => k.text);
    matchedKeywords = watch.keywordMode === "all"
      ? (hits.length === keywords.length ? hits : [])
      : hits;
  }

  if (matchedCategories.length === 0 && matchedKeywords.length === 0) return null;
  return { categories: matchedCategories, keywords: matchedKeywords };
}

/**
 * Si un llamado cumple los filtros de un webhook. Sin rubro ni palabra pasan todos los llamados:
 * una alerta vacía no pide nada, y un webhook sin filtros pide todo.
 */
export function callMatchesFilters(filters: IWebhookFilters, call: OpenCallMatchView): boolean {
  const watch: WatchInput = {
    categories: filters.categories ?? [],
    keywords: filters.keywords ?? [],
    keywordMode: "any",
    buyers: filters.buyers ?? [],
    minValue: filters.minAmount,
  };
  const hasTriggers = watch.categories.length > 0 || watch.keywords.length > 0;
  return hasTriggers ? watchMatchesCall(watch, call) !== null : passesRefinements(watch, call);
}

export interface AwardMatchView {
  supplierIds: string[];
  buyerId?: string | undefined;
  amount?: number | undefined;
}

/** Si una adjudicación cumple los filtros de un webhook. El proveedor coincide en cualquier grafía de su RUT. */
export function awardMatchesFilters(filters: IWebhookFilters, award: AwardMatchView): boolean {
  if (filters.supplierId) {
    const wanted = supplierKey(filters.supplierId);
    if (!award.supplierIds.some(id => supplierKey(id) === wanted)) return false;
  }
  if (filters.buyers?.length && !(award.buyerId && filters.buyers.includes(award.buyerId))) return false;
  return filters.minAmount == null || (typeof award.amount === "number" && award.amount >= filters.minAmount);
}

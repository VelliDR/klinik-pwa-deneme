/**
 * TAKVİYE, VİTAMİN & BİTKİ ÇAYI ETKİLEŞİM MOTORU (HDI / SDI — TEMİZ-ODA)
 *
 * Temel İlkeler:
 * 1. Ana TİTCK ilaç arama kataloğunu (medicines.json) kalabalıklaştırmaz; ayrı kategori ve
 *    izole arama üzerinden yalnızca kullanıcı açıkça seçtiğinde çalışır.
 * 2. Sıfır Gürültü Değişmezi (Zero-Noise Invariant): `selectedSupplements` boşsa O(1)
 *    short-circuit ile sıfır uyarı, sıfır maliyet ve sıfır sayaç etkisi üretir.
 * 3. Rota & Formülasyon Duyarlılığı:
 *    - `ORAL_ENTERAL_ONLY` şelasyon/adsorpsiyon kuralları parenteral/topikal ilaçlarda bastırılır.
 *    - Demleme çay vs. konsantre ekstrakt ve standart vs. yüksek doz ayrımı uygulanır.
 * 4. Anti-Halüsinasyon ve Clean-Room: Tüm kayıtlar yalnızca EMA HMPC, NIH ODS/NaPDI/LiverTox,
 *    FDA Safety Comm., EFSA, TİTCK KÜB, OpenFDA SPL ve ANSM 2023 kaynaklarından derlenir.
 */

import type { SelectedSupplementItem, SupplementCategory } from '../types/clinical';
import type {
  ActionTier,
  LiverpoolGradeLevel,
  ReviewStatus,
  SupplementSourceType
} from '../schemas/pddiMonographSchema';
import {
  isLocalNonSystemicRoute,
  isOralOrEnteralRoute,
  type DrugRouteCode
} from './drugRouteEngine';

export interface SupplementFormulationOption {
  code: string;
  label_tr: string;
  is_default?: boolean;
}

export interface SupplementPerioperativeGuidance {
  stop_days_before_surgery: number;
  tapering_required?: boolean;
  rationale_tr: string;
  preop_labs?: string[];
}

export type TranslationalEvidenceTier =
  | 'HUMAN_CLINICAL_PK_OR_RCT'
  | 'PBPK_OR_CONSENSUS'
  | 'CASE_REPORT_ONLY'
  | 'IN_VITRO_OR_ANIMAL_ONLY';

export interface SupplementCatalogItem {
  id: string;
  category: SupplementCategory;
  name_tr: string;
  latin_or_chem_name: string;
  short_tag_tr: string;
  synonyms_tr: string[];
  equivalent_atc_prefixes?: string[];
  formulations?: SupplementFormulationOption[];
  livertox_score?: 'A' | 'B' | 'C' | 'D' | 'E' | null;
  sedation_burden?: number;
  perioperative?: SupplementPerioperativeGuidance;
  adulteration_alert_tr?: string;
  botanical_confusion_tr?: string;
  is_safe_reference?: boolean;
  legacy_ids?: string[];
  /** Faz 8: ConPhyMP / CONSORT Botanik Standardizasyon ve Ontoloji Kimliği */
  fda_unii?: string;
  umls_cui?: string;
  plant_part_tr?: string;
  conphymp_extract_type?: 'A_QUANTIFIED' | 'B_STANDARDIZED' | 'C_WHOLE_OR_OTHER';
  marker_compound_threshold_tr?: string;
}

export interface SupplementMonitoringItem {
  parameter_tr: string;
  loinc_code: string | null;
  ucum_unit: string | null;
  timing_tr: string;
  threshold_tr: string;
}

export interface SupplementSourceAssertion {
  source_type: SupplementSourceType;
  identifier: string;
  effective_date?: string;
  section: string;
  url: string;
  source_quote_verbatim?: string;
  note_tr: string;
}

export interface SupplementSourceRegistryEntry {
  source_type: SupplementSourceType;
  identifier: string;
  effective_date: string;
  url: string;
  source_quote_verbatim: string;
}

export interface SupplementSourceRef {
  ref: string;
  section: string;
  note_tr: string;
}

export interface TurkishHerbalMixturePreset {
  id: string;
  name_tr: string;
  short_desc_tr: string;
  component_ids: Array<{ id: string; formulation?: string }>;
  adulteration_warning_tr?: string;
}

export type SupplementRouteScope = 'ORAL_ENTERAL_ONLY' | 'SYSTEMIC_ALL' | 'ANY_INCLUDING_LAB';

export type SupplementSpecialContext =
  | 'STANDALONE_LAB'
  | 'PREGNANCY'
  | 'CHILD_UNDER_1'
  | 'CHILD_UNDER_2'
  | 'CHILD_UNDER_4'
  | 'CIRRHOSIS_CHILD_PUGH'
  | 'CKD_EGFR_LT30'
  | 'DEINDUCTION_14D'
  | 'TOXIC_STANDALONE'
  | 'PERIOPERATIVE_ELECTIVE'
  | 'ASTHMA_ATOPY'
  | 'BILIARY_OBSTRUCTION'
  | 'EPILEPSY_HISTORY'
  | 'HORMONE_SENSITIVE_CANCER'
  | 'G6PD_DEFICIENCY';

export interface SupplementInteractionRule {
  rule_id: string;
  supplement_ids: string[];
  applies_to_formulations?: string[];
  required_formulations?: Record<string, string[]>;
  target_atc_prefixes?: string[];
  exclude_atc_prefixes?: string[];
  target_group_label_tr: string;
  route_scope: SupplementRouteScope;
  special_context?: SupplementSpecialContext;
  action_tier: ActionTier;
  liverpool_grade: LiverpoolGradeLevel;
  /** Faz 8: NaPDI Translasyonel Kanıt Katmanı (IN_VITRO_OR_ANIMAL_ONLY asla Tier X/D üretemez) */
  translational_tier?: TranslationalEvidenceTier;
  dedupe_tier_rule_ids?: string[];
  summary_tr: string;
  mechanism_tr: string;
  primary_directive_tr: string;
  onset_washout_tr: string;
  monitoring: SupplementMonitoringItem[];
  source_assertions: SupplementSourceAssertion[];
  source_refs?: SupplementSourceRef[];
}

export type SupplementStackingMatchMode =
  | 'PAIR_GROUPS'
  | 'THRESHOLD_POOL'
  | 'ANY_WITH_OTHERS'
  | 'TOTAL_SELECTED';

export interface SupplementStackingRule {
  rule_id: string;
  match_mode: SupplementStackingMatchMode;
  group_a_ids?: string[];
  group_b_ids?: string[];
  pool_ids?: string[];
  trigger_ids?: string[];
  required_formulations?: Record<string, string[]>;
  min_count?: number;
  min_other_count?: number;
  superseded_by_rule_id?: string;
  domain_label_tr: string;
  action_tier: ActionTier;
  liverpool_grade: LiverpoolGradeLevel;
  summary_tr: string;
  mechanism_tr: string;
  primary_directive_tr: string;
  onset_washout_tr: string;
  monitoring: SupplementMonitoringItem[];
  source_assertions: SupplementSourceAssertion[];
  source_refs?: SupplementSourceRef[];
}

export interface SupplementCatalogPayload {
  schema_version: string;
  generated_at: string;
  license: string;
  review_status: ReviewStatus;
  supplements: SupplementCatalogItem[];
  sources_registry?: Record<string, SupplementSourceRegistryEntry>;
  mixture_presets?: TurkishHerbalMixturePreset[];
  rules: SupplementInteractionRule[];
  stacking_rules?: SupplementStackingRule[];
}

export interface SupplementPerioperativeAlertItem {
  supplementId: string;
  supplementNameTr: string;
  stopDaysBeforeSurgery: number;
  taperingRequired: boolean;
  rationaleTr: string;
  preopLabs: string[];
}

export interface SupplementAdvisoryNote {
  supplementId: string;
  supplementNameTr: string;
  kind: 'ADULTERATION' | 'BOTANICAL_CONFUSION';
  textTr: string;
}

export interface SupplementAlertMatch {
  ruleId: string;
  supplementId: string;
  supplementNameTr: string;
  supplementCategory: SupplementCategory;
  formulationCode?: string;
  formulationLabelTr?: string;
  matchedDrugs: Array<{ brand: string; generic: string; atcCode: string }>;
  involvedSupplements?: Array<{ id: string; nameTr: string }>;
  targetLabelTr: string;
  actionTier: ActionTier;
  liverpoolGrade: LiverpoolGradeLevel;
  translationalTier?: TranslationalEvidenceTier;
  conphympNoteTr?: string;
  summaryTr: string;
  mechanismTr: string;
  primaryDirectiveTr: string;
  onsetWashoutTr: string;
  monitoring: SupplementMonitoringItem[];
  sourceAssertions: SupplementSourceAssertion[];
  isStandaloneContext: boolean;
  isStackingRule?: boolean;
  specialContext?: SupplementSpecialContext;
}

export interface SupplementDuplicationAlert {
  supplementId: string;
  supplementNameTr: string;
  matchedDrugBrand: string;
  matchedDrugAtc: string;
  noteTr: string;
}

export interface SupplementEvaluationContext {
  egfr?: number | null;
  ageYears?: number | null;
  ageMonths?: number | null;
  ageDays?: number | null;
  isPregnant?: boolean;
  trimester?: number | null;
  childPughClass?: 'A' | 'B' | 'C' | null;
  existingTierRuleIds?: Set<string>;
  isPerioperativeElective?: boolean;
  hasAsthmaAtopy?: boolean;
  hasBiliaryObstruction?: boolean;
  hasEpilepsyHistory?: boolean;
  hasHormoneSensitiveCancer?: boolean;
  hasG6pdDeficiency?: boolean;
}

export interface SupplementDrugInput {
  brand: string;
  generic: string;
  atcCode: string;
  route: DrugRouteCode;
}

export interface SupplementEvaluationResult {
  selectedCount: number;
  alerts: SupplementAlertMatch[];
  duplications: SupplementDuplicationAlert[];
  perioperativeGuidance: SupplementPerioperativeAlertItem[];
  advisoryNotes: SupplementAdvisoryNote[];
  safeReferenceItems: Array<{ id: string; nameTr: string }>;
  actionableCount: number;
  monitoringCount: number;
  hasCritical: boolean;
  hasSedationContribution: boolean;
}

export const SUPPLEMENT_CATEGORY_LABELS_TR: Record<SupplementCategory, string> = {
  vitamin_mineral: 'Vitamin & Mineral',
  supplement_pill: 'Takviye Hapı',
  herbal_tea: 'Bitki Çayı & Bitkisel'
};

// ----------------------------------------------------------------------------
// BELLEK İÇİ KATALOG ÖNBELLEĞİ (TARAYICI + NODE TEST UYUMLU)
// ----------------------------------------------------------------------------
let cachedCatalog: SupplementCatalogPayload | null = null;
let catalogLoadingPromise: Promise<SupplementCatalogPayload | null> | null = null;
const supplementById = new Map<string, SupplementCatalogItem>();
const legacyIdToCanonical = new Map<string, string>();

export function isSupplementCatalogReady(): boolean {
  return cachedCatalog !== null;
}

export function getSupplementCatalogSync(): SupplementCatalogPayload | null {
  return cachedCatalog;
}

export function getTurkishMixturePresetsSync(): TurkishHerbalMixturePreset[] {
  return cachedCatalog?.mixture_presets || [];
}

export function resolveSupplementId(id: string): string {
  return legacyIdToCanonical.get(id) || id;
}

export function getSupplementByIdSync(id: string): SupplementCatalogItem | null {
  return supplementById.get(resolveSupplementId(id)) || null;
}

function hydrateRuleSources(
  rule: { source_assertions?: SupplementSourceAssertion[]; source_refs?: SupplementSourceRef[] },
  registry?: Record<string, SupplementSourceRegistryEntry>
): void {
  if (Array.isArray(rule.source_assertions) && rule.source_assertions.length > 0) return;
  if (!Array.isArray(rule.source_refs) || !registry) {
    rule.source_assertions = [];
    return;
  }
  const hydrated: SupplementSourceAssertion[] = [];
  for (const sr of rule.source_refs) {
    const base = registry[sr.ref];
    if (!base) continue;
    hydrated.push({
      source_type: base.source_type,
      identifier: base.identifier,
      effective_date: base.effective_date,
      section: sr.section,
      url: base.url,
      source_quote_verbatim: base.source_quote_verbatim,
      note_tr: sr.note_tr
    });
  }
  rule.source_assertions = hydrated;
}

export function setSupplementCatalogCache(payload: SupplementCatalogPayload): void {
  const reg = payload.sources_registry;
  if (reg) {
    for (const r of payload.rules || []) hydrateRuleSources(r, reg);
    for (const sr of payload.stacking_rules || []) hydrateRuleSources(sr, reg);
  }
  cachedCatalog = payload;
  supplementById.clear();
  legacyIdToCanonical.clear();
  for (const item of payload.supplements || []) {
    supplementById.set(item.id, item);
    for (const leg of item.legacy_ids || []) {
      legacyIdToCanonical.set(leg, item.id);
    }
  }
}

export async function ensureSupplementCatalogReady(): Promise<SupplementCatalogPayload | null> {
  if (cachedCatalog) return cachedCatalog;
  if (catalogLoadingPromise) return catalogLoadingPromise;

  catalogLoadingPromise = (async () => {
    if (typeof fetch !== 'undefined') {
      const candidatePaths = [
        './data/supplement_interactions_tr.json',
        '/data/supplement_interactions_tr.json',
        'data/supplement_interactions_tr.json'
      ];
      for (const p of candidatePaths) {
        try {
          const res = await fetch(p);
          if (res && res.ok) {
            const parsed = (await res.json()) as SupplementCatalogPayload;
            if (parsed && Array.isArray(parsed.supplements)) {
              setSupplementCatalogCache(parsed);
              return parsed;
            }
          }
        } catch {
          // sonraki yolu dene
        }
      }
    }

    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
      try {
        const fsMod = 'fs';
        const pathMod = 'path';
        const fs = await import(/* @vite-ignore */ fsMod);
        const path = await import(/* @vite-ignore */ pathMod);
        const fsCandidates = [
          path.join(process.cwd(), 'public', 'data', 'supplement_interactions_tr.json'),
          path.join(process.cwd(), 'dist', 'data', 'supplement_interactions_tr.json')
        ];
        for (const fp of fsCandidates) {
          if (fs.existsSync(fp)) {
            const parsed = JSON.parse(fs.readFileSync(fp, 'utf8')) as SupplementCatalogPayload;
            if (parsed && Array.isArray(parsed.supplements)) {
              setSupplementCatalogCache(parsed);
              return parsed;
            }
          }
        }
      } catch {
        // yoksay
      }
    }

    return null;
  })();

  try {
    return await catalogLoadingPromise;
  } finally {
    catalogLoadingPromise = null;
  }
}

// ----------------------------------------------------------------------------
// İZOLE TAKVİYE ARAMASI (TÜRKÇE NORMALİZASYONLU, ANA İLAÇ ARAMASINDAN AYRI)
// ----------------------------------------------------------------------------
export function normalizeSupplementSearchText(raw: string): string {
  return String(raw || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/[^a-z0-9+/\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getDefaultFormulation(item: SupplementCatalogItem): SupplementFormulationOption | null {
  if (!Array.isArray(item.formulations) || item.formulations.length === 0) return null;
  return item.formulations.find(f => f.is_default) || item.formulations[0];
}

export function searchSupplementCatalog(
  query: string = '',
  category: SupplementCategory | 'all' = 'all'
): SupplementCatalogItem[] {
  if (!cachedCatalog) return [];
  const normQ = normalizeSupplementSearchText(query);
  const tokens = normQ ? normQ.split(' ').filter(Boolean) : [];

  const pool = cachedCatalog.supplements.filter(item =>
    category === 'all' ? true : item.category === category
  );

  if (tokens.length === 0) return pool;

  const scored: Array<{ item: SupplementCatalogItem; score: number }> = [];
  for (const item of pool) {
    const nameNorm = normalizeSupplementSearchText(item.name_tr);
    const latinNorm = normalizeSupplementSearchText(item.latin_or_chem_name);
    const tagNorm = normalizeSupplementSearchText(item.short_tag_tr);
    const synNorms = (item.synonyms_tr || []).map(normalizeSupplementSearchText);
    const combined = `${nameNorm} ${latinNorm} ${tagNorm} ${synNorms.join(' ')}`;

    const allMatch = tokens.every(tok => combined.includes(tok));
    if (!allMatch) continue;

    let score = 10;
    if (nameNorm.startsWith(normQ)) score += 100;
    else if (nameNorm.includes(normQ)) score += 60;
    if (synNorms.some(s => s === normQ)) score += 90;
    else if (synNorms.some(s => s.startsWith(normQ))) score += 50;
    else if (synNorms.some(s => s.includes(normQ))) score += 30;
    if (latinNorm.includes(normQ)) score += 20;

    scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score || a.item.name_tr.localeCompare(b.item.name_tr, 'tr'));
  return scored.map(x => x.item);
}

// ----------------------------------------------------------------------------
// ETKİLEŞİM DEĞERLENDİRME MOTORU (ZERO-NOISE INVARIANT)
// ----------------------------------------------------------------------------
const TIER_RANK: Record<ActionTier, number> = { X: 4, D: 3, C: 2, B: 1, A: 0 };
const GRADE_RANK: Record<LiverpoolGradeLevel, number> = {
  HIGH_1: 4,
  MODERATE_2: 3,
  LOW_3: 2,
  VERY_LOW_4: 1
};

function matchesAgeUnderYears(
  ctx: SupplementEvaluationContext,
  limitYears: number
): boolean {
  const limitDays = Math.round(limitYears * 365.25);
  if (typeof ctx.ageDays === 'number' && !Number.isNaN(ctx.ageDays)) {
    return ctx.ageDays >= 0 && ctx.ageDays < limitDays;
  }
  if (typeof ctx.ageMonths === 'number' && !Number.isNaN(ctx.ageMonths)) {
    return ctx.ageMonths >= 0 && ctx.ageMonths < limitYears * 12;
  }
  if (typeof ctx.ageYears === 'number' && !Number.isNaN(ctx.ageYears)) {
    return ctx.ageYears >= 0 && ctx.ageYears < limitYears;
  }
  return false;
}

function evaluateSpecialContext(
  specialContext: SupplementSpecialContext,
  ctx: SupplementEvaluationContext
): boolean {
  switch (specialContext) {
    case 'STANDALONE_LAB':
    case 'DEINDUCTION_14D':
    case 'TOXIC_STANDALONE':
      return true;
    case 'PREGNANCY':
      return Boolean(ctx.isPregnant || (typeof ctx.trimester === 'number' && ctx.trimester > 0));
    case 'CHILD_UNDER_1':
      return matchesAgeUnderYears(ctx, 1);
    case 'CHILD_UNDER_2':
      return matchesAgeUnderYears(ctx, 2);
    case 'CHILD_UNDER_4':
      return matchesAgeUnderYears(ctx, 4);
    case 'CIRRHOSIS_CHILD_PUGH':
      return Boolean(ctx.childPughClass);
    case 'CKD_EGFR_LT30':
      return typeof ctx.egfr === 'number' && !Number.isNaN(ctx.egfr) && ctx.egfr < 30;
    case 'PERIOPERATIVE_ELECTIVE':
      return Boolean(ctx.isPerioperativeElective);
    case 'ASTHMA_ATOPY':
      return Boolean(ctx.hasAsthmaAtopy);
    case 'BILIARY_OBSTRUCTION':
      return Boolean(ctx.hasBiliaryObstruction);
    case 'EPILEPSY_HISTORY':
      return Boolean(ctx.hasEpilepsyHistory);
    case 'HORMONE_SENSITIVE_CANCER':
      return Boolean(ctx.hasHormoneSensitiveCancer);
    case 'G6PD_DEFICIENCY':
      return Boolean(ctx.hasG6pdDeficiency);
    default:
      return false;
  }
}

export function evaluateSupplementInteractions(
  enrichedDrugs: SupplementDrugInput[],
  selectedSupplements: SelectedSupplementItem[] | undefined | null,
  ctx: SupplementEvaluationContext = {}
): SupplementEvaluationResult {
  // SIFIR GÜRÜLTÜ DEĞİŞMEZİ: Takviye seçilmemişse O(1) boş dönüş
  if (!Array.isArray(selectedSupplements) || selectedSupplements.length === 0) {
    return {
      selectedCount: 0,
      alerts: [],
      duplications: [],
      perioperativeGuidance: [],
      advisoryNotes: [],
      safeReferenceItems: [],
      actionableCount: 0,
      monitoringCount: 0,
      hasCritical: false,
      hasSedationContribution: false
    };
  }

  if (!cachedCatalog) {
    return {
      selectedCount: selectedSupplements.length,
      alerts: [],
      duplications: [],
      perioperativeGuidance: [],
      advisoryNotes: [],
      safeReferenceItems: [],
      actionableCount: 0,
      monitoringCount: 0,
      hasCritical: false,
      hasSedationContribution: false
    };
  }

  const drugs = Array.isArray(enrichedDrugs) ? enrichedDrugs : [];
  const alerts: SupplementAlertMatch[] = [];
  const duplications: SupplementDuplicationAlert[] = [];
  const perioperativeGuidance: SupplementPerioperativeAlertItem[] = [];
  const advisoryNotes: SupplementAdvisoryNote[] = [];
  const safeReferenceItems: Array<{ id: string; nameTr: string }> = [];
  const seenRuleSuppKeys = new Set<string>();
  const explicitCoveredDupPairs = new Set<string>();
  const seenSelectedIds = new Set<string>();
  let hasSedationContribution = false;

  for (const sel of selectedSupplements) {
    const canonicalId = resolveSupplementId(sel.id);
    const item = supplementById.get(canonicalId);
    if (!item) continue;

    if ((item.sedation_burden || 0) > 0) {
      hasSedationContribution = true;
    }

    const defForm = getDefaultFormulation(item);
    const activeFormCode = sel.formulation || defForm?.code;
    const activeFormLabel =
      sel.formulationLabelTr ||
      item.formulations?.find(f => f.code === activeFormCode)?.label_tr ||
      defForm?.label_tr;

    // Perioperatif kesim rehberi & tağşiş / tür karışıklığı / güvenli referans notları
    if (!seenSelectedIds.has(item.id)) {
      seenSelectedIds.add(item.id);
      if (item.is_safe_reference) {
        safeReferenceItems.push({ id: item.id, nameTr: item.name_tr });
      }
      if (item.adulteration_alert_tr) {
        advisoryNotes.push({
          supplementId: item.id,
          supplementNameTr: item.name_tr,
          kind: 'ADULTERATION',
          textTr: item.adulteration_alert_tr
        });
      }
      if (item.botanical_confusion_tr) {
        advisoryNotes.push({
          supplementId: item.id,
          supplementNameTr: item.name_tr,
          kind: 'BOTANICAL_CONFUSION',
          textTr: item.botanical_confusion_tr
        });
      }
      if (ctx.isPerioperativeElective && item.perioperative) {
        const skipTopicalOrStopped =
          activeFormCode === 'topical_oil' ||
          activeFormCode === 'stopped_14d' ||
          activeFormCode === 'ceylon_or_culinary' ||
          activeFormCode === 'tea_spice';
        if (!skipTopicalOrStopped) {
          perioperativeGuidance.push({
            supplementId: item.id,
            supplementNameTr: item.name_tr,
            stopDaysBeforeSurgery: item.perioperative.stop_days_before_surgery,
            taperingRequired: Boolean(item.perioperative.tapering_required),
            rationaleTr: item.perioperative.rationale_tr,
            preopLabs: item.perioperative.preop_labs || []
          });
        }
      }
    }

    for (const rule of cachedCatalog.rules) {
      if (!rule.supplement_ids.includes(item.id)) continue;

      // Formülasyon / doz filtresi (örn. çay vs. konsantre ekstre, yüksek doz vs. standart)
      if (Array.isArray(rule.applies_to_formulations) && rule.applies_to_formulations.length > 0) {
        if (!activeFormCode || !rule.applies_to_formulations.includes(activeFormCode)) {
          continue;
        }
      }
      if (rule.required_formulations && Array.isArray(rule.required_formulations[item.id])) {
        const allowed = rule.required_formulations[item.id];
        if (allowed.length > 0 && (!activeFormCode || !allowed.includes(activeFormCode))) {
          continue;
        }
      }

      // Mevcut interactionTierEngine kuralıyla tekilleştirme
      if (
        ctx.existingTierRuleIds &&
        Array.isArray(rule.dedupe_tier_rule_ids) &&
        rule.dedupe_tier_rule_ids.some(id => ctx.existingTierRuleIds!.has(id))
      ) {
        continue;
      }

      const hasDrugTargets = Array.isArray(rule.target_atc_prefixes) && rule.target_atc_prefixes.length > 0;
      const hasSpecial = Boolean(rule.special_context);

      if (hasSpecial && !evaluateSpecialContext(rule.special_context!, ctx)) {
        continue;
      }

      let matchedDrugs: Array<{ brand: string; generic: string; atcCode: string }> = [];
      if (hasDrugTargets) {
        const prefixes = rule.target_atc_prefixes!.map(p => p.toUpperCase());
        const excludes = (rule.exclude_atc_prefixes || []).map(p => p.toUpperCase());

        matchedDrugs = drugs
          .filter(d => {
            const atc = String(d.atcCode || '').toUpperCase();
            if (!atc) return false;
            if (!prefixes.some(p => atc.startsWith(p))) return false;
            if (excludes.some(e => atc.startsWith(e))) return false;
            // Rota güvenliği: parenteral/topikal yanlış pozitif bastırması
            if (rule.route_scope === 'ORAL_ENTERAL_ONLY') {
              return isOralOrEnteralRoute(d.route);
            }
            if (rule.route_scope === 'SYSTEMIC_ALL') {
              return !isLocalNonSystemicRoute(d.route);
            }
            return true;
          })
          .map(d => ({
            brand: d.brand,
            generic: d.generic,
            atcCode: d.atcCode
          }));

        if (matchedDrugs.length === 0) continue;
      } else if (!hasSpecial) {
        continue;
      }

      const dedupeKey = `${rule.rule_id}::${item.id}`;
      if (seenRuleSuppKeys.has(dedupeKey)) continue;
      seenRuleSuppKeys.add(dedupeKey);

      // Kırmızı maya pirinci + statin gibi zaten X/D uyarısı veren duplikasyonları ikinci kez sayma
      if (item.id === 'red_yeast_rice' && rule.rule_id === 'SUP_HDI_022') {
        for (const md of matchedDrugs) {
          explicitCoveredDupPairs.add(`${item.id}::${md.atcCode.toUpperCase()}`);
        }
      }

      // Faz 8 NaPDI Translasyonel Koruma: Yalnızca in vitro / hayvan verisine dayanan bir kural
      // ASLA kesintili X/D alarmı üretemez -> en fazla pasif C/B izleme indirilir!
      const effectiveTier: ActionTier =
        rule.translational_tier === 'IN_VITRO_OR_ANIMAL_ONLY' && (rule.action_tier === 'X' || rule.action_tier === 'D')
          ? 'C'
          : rule.action_tier;

      const conphympParts: string[] = [];
      if (item.plant_part_tr) conphympParts.push(`Kısım: ${item.plant_part_tr}`);
      if (item.marker_compound_threshold_tr) conphympParts.push(`İşaretçi: ${item.marker_compound_threshold_tr}`);

      alerts.push({
        ruleId: rule.rule_id,
        supplementId: item.id,
        supplementNameTr: item.name_tr,
        supplementCategory: item.category,
        formulationCode: activeFormCode,
        formulationLabelTr: activeFormLabel,
        matchedDrugs,
        targetLabelTr: rule.target_group_label_tr,
        actionTier: effectiveTier,
        liverpoolGrade: rule.liverpool_grade,
        translationalTier: rule.translational_tier,
        conphympNoteTr: conphympParts.length > 0 ? conphympParts.join(' · ') : undefined,
        summaryTr: rule.summary_tr,
        mechanismTr: rule.mechanism_tr,
        primaryDirectiveTr: rule.primary_directive_tr,
        onsetWashoutTr: rule.onset_washout_tr,
        monitoring: rule.monitoring || [],
        sourceAssertions: rule.source_assertions || [],
        isStandaloneContext: !hasDrugTargets && hasSpecial,
        specialContext: rule.special_context
      });
    }

    // TİTCK Reçete İlacı ile Takviye Duplikasyonu Tespiti (ör. Ferrosanol + Demir, Kalinor + Potasyum)
    if (Array.isArray(item.equivalent_atc_prefixes) && item.equivalent_atc_prefixes.length > 0 && drugs.length > 0) {
      const eqPrefixes = item.equivalent_atc_prefixes.map(p => p.toUpperCase());
      for (const d of drugs) {
        const atc = String(d.atcCode || '').toUpperCase();
        if (!atc || isLocalNonSystemicRoute(d.route)) continue;
        if (!eqPrefixes.some(p => atc.startsWith(p))) continue;
        const dupKey = `${item.id}::${atc}`;
        if (explicitCoveredDupPairs.has(dupKey)) continue;
        explicitCoveredDupPairs.add(dupKey);
        duplications.push({
          supplementId: item.id,
          supplementNameTr: item.name_tr,
          matchedDrugBrand: d.brand,
          matchedDrugAtc: atc,
          noteTr: `Reçetedeki ${d.brand} (${atc}) ile seçilen "${item.name_tr}" aynı etken/sınıf grubundadır; çift doz ve birikim toksisitesini önlemek için OTC takviyeye ara verilmelidir.`
        });
      }
    }
  }

  // 2. TAKVİYE ↔ TAKVİYE (SSI) VE KÜMÜLATİF YIĞILMA DEĞERLENDİRMESİ (İlaçsız dahi çalışır)
  const resolvedSelected = selectedSupplements
    .map(sel => {
      const item = supplementById.get(resolveSupplementId(sel.id));
      if (!item) return null;
      const defForm = getDefaultFormulation(item);
      const activeFormCode = sel.formulation || defForm?.code;
      return { item, activeFormCode };
    })
    .filter((x): x is { item: SupplementCatalogItem; activeFormCode: string | undefined } => x !== null);

  if (resolvedSelected.length >= 2 && Array.isArray(cachedCatalog.stacking_rules) && cachedCatalog.stacking_rules.length > 0) {
    const matchesForm = (
      entry: { item: SupplementCatalogItem; activeFormCode: string | undefined },
      reqForms?: Record<string, string[]>
    ): boolean => {
      if (!reqForms) return true;
      const allowed = reqForms[entry.item.id];
      if (!Array.isArray(allowed) || allowed.length === 0) return true;
      return Boolean(entry.activeFormCode && allowed.includes(entry.activeFormCode));
    };

    const candidateStacking: Array<{
      rule: SupplementStackingRule;
      involved: Array<{ id: string; nameTr: string }>;
    }> = [];

    for (const srule of cachedCatalog.stacking_rules) {
      let involved: Array<{ id: string; nameTr: string }> = [];

      if (srule.match_mode === 'PAIR_GROUPS') {
        const setA = new Set(srule.group_a_ids || []);
        const setB = new Set(srule.group_b_ids || []);
        const hitsA = resolvedSelected.filter(e => setA.has(e.item.id) && matchesForm(e, srule.required_formulations));
        const hitsB = resolvedSelected.filter(e => setB.has(e.item.id) && matchesForm(e, srule.required_formulations));
        const hasDistinctPair = hitsA.some(a => hitsB.some(b => b.item.id !== a.item.id));
        if (hasDistinctPair) {
          const uniq = new Map<string, string>();
          for (const x of [...hitsA, ...hitsB]) uniq.set(x.item.id, x.item.name_tr);
          involved = Array.from(uniq.entries()).map(([id, nameTr]) => ({ id, nameTr }));
        }
      } else if (srule.match_mode === 'THRESHOLD_POOL') {
        const pool = new Set(srule.pool_ids || []);
        const hits = resolvedSelected.filter(e => pool.has(e.item.id) && matchesForm(e, srule.required_formulations));
        const uniq = new Map<string, string>();
        for (const x of hits) uniq.set(x.item.id, x.item.name_tr);
        if (uniq.size >= (srule.min_count || 2)) {
          involved = Array.from(uniq.entries()).map(([id, nameTr]) => ({ id, nameTr }));
        }
      } else if (srule.match_mode === 'ANY_WITH_OTHERS') {
        const trig = new Set(srule.trigger_ids || []);
        const trigHits = resolvedSelected.filter(e => trig.has(e.item.id) && matchesForm(e, srule.required_formulations));
        const otherHits = resolvedSelected.filter(e => !trig.has(e.item.id));
        if (trigHits.length > 0 && otherHits.length >= (srule.min_other_count || 1)) {
          const uniq = new Map<string, string>();
          for (const x of trigHits) uniq.set(x.item.id, x.item.name_tr);
          for (const x of otherHits.slice(0, 5)) uniq.set(x.item.id, x.item.name_tr);
          involved = Array.from(uniq.entries()).map(([id, nameTr]) => ({ id, nameTr }));
        }
      } else if (srule.match_mode === 'TOTAL_SELECTED') {
        if (resolvedSelected.length >= (srule.min_count || 5)) {
          involved = resolvedSelected.slice(0, 6).map(x => ({ id: x.item.id, nameTr: x.item.name_tr }));
        }
      }

      if (involved.length > 0) {
        candidateStacking.push({ rule: srule, involved });
      }
    }

    const activeStackIds = new Set(candidateStacking.map(c => c.rule.rule_id));
    for (const { rule: srule, involved } of candidateStacking) {
      if (srule.superseded_by_rule_id && activeStackIds.has(srule.superseded_by_rule_id)) {
        continue;
      }
      const primaryItem = supplementById.get(involved[0].id);
      const extraCount =
        srule.match_mode === 'TOTAL_SELECTED' && resolvedSelected.length > involved.length
          ? ` (+${resolvedSelected.length - involved.length} diğer)`
          : srule.match_mode === 'ANY_WITH_OTHERS' && resolvedSelected.length > involved.length
            ? ` (+${resolvedSelected.length - involved.length} diğer)`
            : '';
      const involvedLabel = involved.map(x => x.nameTr.split('(')[0].trim()).join(' + ') + extraCount;

      alerts.push({
        ruleId: srule.rule_id,
        supplementId: involved[0].id,
        supplementNameTr: srule.domain_label_tr,
        supplementCategory: primaryItem?.category || 'supplement_pill',
        matchedDrugs: [],
        involvedSupplements: involved,
        targetLabelTr: involvedLabel,
        actionTier: srule.action_tier,
        liverpoolGrade: srule.liverpool_grade,
        summaryTr: srule.summary_tr,
        mechanismTr: srule.mechanism_tr,
        primaryDirectiveTr: srule.primary_directive_tr,
        onsetWashoutTr: srule.onset_washout_tr,
        monitoring: srule.monitoring || [],
        sourceAssertions: srule.source_assertions || [],
        isStandaloneContext: true,
        isStackingRule: true
      });
    }
  }

  alerts.sort((a, b) => {
    const tDiff = (TIER_RANK[b.actionTier] || 0) - (TIER_RANK[a.actionTier] || 0);
    if (tDiff !== 0) return tDiff;
    return (GRADE_RANK[b.liverpoolGrade] || 0) - (GRADE_RANK[a.liverpoolGrade] || 0);
  });

  const actionableAlerts = alerts.filter(a => a.actionTier === 'X' || a.actionTier === 'D');
  const monitoringAlerts = alerts.filter(a => a.actionTier === 'C' || a.actionTier === 'B');

  return {
    selectedCount: selectedSupplements.length,
    alerts,
    duplications,
    perioperativeGuidance,
    advisoryNotes,
    safeReferenceItems,
    actionableCount: actionableAlerts.length + duplications.length,
    monitoringCount: monitoringAlerts.length,
    hasCritical: alerts.some(a => a.actionTier === 'X'),
    hasSedationContribution
  };
}

// ----------------------------------------------------------------------------
// RUSS (2014) KAYDIRMASIZ KART + TİLSON (2016) PASİF AKORDEON RENDER
// ----------------------------------------------------------------------------
function escapeHtml(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const GRADE_LABEL_TR: Record<LiverpoolGradeLevel, string> = {
  HIGH_1: 'GRADE Yüksek (1)',
  MODERATE_2: 'GRADE Orta (2)',
  LOW_3: 'GRADE Düşük (3)',
  VERY_LOW_4: 'GRADE Çok Düşük (4)'
};

const TIER_LABEL_TR: Record<ActionTier, string> = {
  X: 'Kademe X · Hard Stop',
  D: 'Kademe D · Kaçın / Ayarla',
  C: 'Kademe C · İzlem / Ayrım',
  B: 'Kademe B · Pasif Bilgi',
  A: 'Kademe A'
};

const TRANSLATIONAL_TIER_BADGE: Record<TranslationalEvidenceTier, { labelTr: string; cls: string; titleTr: string }> = {
  HUMAN_CLINICAL_PK_OR_RCT: {
    labelTr: 'NaPDI: İnsan PK/RKÇ',
    cls: 'bg-emerald-950/80 text-emerald-200 border-emerald-500/70',
    titleTr: 'İnsan klinik farmakokinetik çalışması veya randomize kontrollü çalışma ile doğrulanmıştır.'
  },
  PBPK_OR_CONSENSUS: {
    labelTr: 'NaPDI: PBPK / Uzlaşı',
    cls: 'bg-sky-950/80 text-sky-200 border-sky-500/70',
    titleTr: 'Resmi düzenleyici uzlaşı (EMA HMPC / FDA / TİTCK) veya doğrulanmış PBPK modeline dayanır.'
  },
  CASE_REPORT_ONLY: {
    labelTr: 'NaPDI: Olgu Bildirimi (İhtiyat)',
    cls: 'bg-amber-950/80 text-amber-200 border-amber-500/70',
    titleTr: 'Yalnızca klinik olgu bildirimlerine dayanır; Babos (2021) derlemesinde HDI olgularının %37,4\'ünde nedensellik doğrulanamamıştır (BABINE/DIPS ile değerlendiriniz).'
  },
  IN_VITRO_OR_ANIMAL_ONLY: {
    labelTr: 'NaPDI: İn Vitro / Hayvan',
    cls: 'bg-slate-800 text-slate-300 border-slate-600',
    titleTr: 'Yalnızca in vitro veya hayvan verisine dayanır; insanda klinik olarak doğrulanmadığından kesintili X/D alarmı üretmez.'
  }
};

export function renderSupplementAlertsHTML(res?: SupplementEvaluationResult | null): string {
  if (
    !res ||
    res.selectedCount === 0 ||
    (res.alerts.length === 0 &&
      res.duplications.length === 0 &&
      (res.perioperativeGuidance?.length || 0) === 0 &&
      (res.advisoryNotes?.length || 0) === 0 &&
      (res.safeReferenceItems?.length || 0) === 0)
  ) {
    return '';
  }

  const majorAlerts = res.alerts.filter(a => a.actionTier === 'X' || a.actionTier === 'D');
  const passiveAlerts = res.alerts.filter(a => a.actionTier === 'C' || a.actionTier === 'B');

  const renderCard = (a: SupplementAlertMatch): string => {
    const isX = a.actionTier === 'X';
    const isD = a.actionTier === 'D';
    const boxCls = isX
      ? 'bg-rose-950/65 border-rose-500/85 text-rose-100'
      : isD
      ? 'bg-amber-950/55 border-amber-500/80 text-amber-100'
      : 'bg-teal-950/35 border-teal-700/60 text-slate-100';
    const tierBadgeCls = isX
      ? 'bg-rose-900/90 text-rose-100 border-rose-400'
      : isD
      ? 'bg-amber-900/85 text-amber-100 border-amber-400/80'
      : 'bg-teal-900/70 text-teal-200 border-teal-500/70';

    const matchedText = a.matchedDrugs.length > 0
      ? a.matchedDrugs.map(d => d.brand).join(', ')
      : a.targetLabelTr;

    const monText = a.monitoring.length > 0
      ? a.monitoring.map(m => `${m.parameter_tr}${m.loinc_code ? ` [LOINC ${m.loinc_code}]` : ''} — ${m.timing_tr}`).join(' • ')
      : 'Rutin semptom ve zaman ayrımı uyumu kontrolü.';

    const labButtons = a.monitoring.slice(0, 2).map(m => {
      const orderText = `${m.parameter_tr}${m.loinc_code ? ` (LOINC ${m.loinc_code})` : ''}: ${m.timing_tr} — ${m.threshold_tr}`;
      return `<button type="button" class="btn-cds-action btn-compact px-2 py-1 rounded bg-cyan-950/80 hover:bg-cyan-900 text-cyan-200 border border-cyan-600/70 text-[0.6875rem] font-semibold transition-colors" data-cds-action="ADD_LAB_ORDER" data-lab-order="${escapeHtml(orderText)}">+ İzlem: ${escapeHtml(m.parameter_tr)}</button>`;
    }).join('');

    const removeSuppBtn = a.isStackingRule
      ? ''
      : `<button type="button" class="btn-cds-action btn-compact px-2 py-1 rounded bg-rose-950/80 hover:bg-rose-900 text-rose-200 border border-rose-600/70 text-[0.6875rem] font-semibold transition-colors" data-cds-action="REMOVE_SUPPLEMENT" data-supplement-id="${escapeHtml(a.supplementId)}">Takviyeyi Kaldır</button>`;

    const stackTagCls = a.isStackingRule
      ? 'bg-fuchsia-950/85 border-fuchsia-500/75 text-fuchsia-200'
      : 'bg-teal-950/85 border-teal-500/70 text-teal-200';
    const stackTagLabel = a.isStackingRule ? 'KÜMÜLATİF YIĞILMA' : 'TAKVİYE/BİTKİ';
    const headerTitle = a.isStackingRule
      ? `${escapeHtml(a.supplementNameTr)} — <span class="font-normal opacity-90">${escapeHtml(a.targetLabelTr)}</span>`
      : `${escapeHtml(a.supplementNameTr)} + ${escapeHtml(matchedText)}`;

    const sourcesHtml = a.sourceAssertions.length > 0
      ? `
        <details class="pt-1 border-t border-white/10">
          <summary class="text-[0.6875rem] text-sky-300 hover:underline cursor-pointer select-none">Mekanizma &amp; Resmi Kaynaklar (${a.sourceAssertions.length})</summary>
          <div class="mt-1 space-y-1 text-[0.75rem] text-slate-300 leading-relaxed">
            <div><strong class="text-slate-100">Mekanizma:</strong> ${escapeHtml(a.mechanismTr)}</div>
            ${a.sourceAssertions.map(s => `
              <div class="space-y-0.5">
                <div>• <span class="font-mono text-[0.6875rem] text-teal-300">[${escapeHtml(s.source_type)}]</span> <strong>${escapeHtml(s.identifier)}</strong>${s.effective_date ? ` <span class="text-slate-400 font-mono text-[0.625rem]">(${escapeHtml(s.effective_date)})</span>` : ''} (${escapeHtml(s.section)}): ${escapeHtml(s.note_tr)}</div>
                ${s.source_quote_verbatim ? `<div class="pl-3 text-[0.6875rem] italic text-slate-400 border-l border-teal-700/50">"${escapeHtml(s.source_quote_verbatim)}"</div>` : ''}
              </div>
            `).join('')}
          </div>
        </details>
      `
      : '';

    const transBadge = a.translationalTier && TRANSLATIONAL_TIER_BADGE[a.translationalTier]
      ? `<span class="px-1.5 py-0.5 rounded border text-[0.625rem] font-mono ${TRANSLATIONAL_TIER_BADGE[a.translationalTier].cls}" data-translational-tier="${a.translationalTier}" title="${escapeHtml(TRANSLATIONAL_TIER_BADGE[a.translationalTier].titleTr)}">${escapeHtml(TRANSLATIONAL_TIER_BADGE[a.translationalTier].labelTr)}</span>`
      : '';

    return `
      <div class="p-2.5 rounded-lg border ${boxCls} space-y-1.5 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-1.5">
          <div class="font-bold text-xs flex flex-wrap items-center gap-1.5">
            <span class="px-1.5 py-0.5 rounded border text-[0.625rem] uppercase tracking-wider font-mono ${stackTagCls}">${stackTagLabel}</span>
            <span>${headerTitle}</span>
          </div>
          <div class="flex flex-wrap items-center gap-1">
            ${transBadge}
            <span class="text-[0.6875rem] font-mono px-1.5 py-0.5 rounded border ${tierBadgeCls}">${escapeHtml(TIER_LABEL_TR[a.actionTier])}</span>
          </div>
        </div>
        ${a.conphympNoteTr ? `<div class="text-[0.6875rem] text-teal-200/85 font-mono">ConPhyMP: ${escapeHtml(a.conphympNoteTr)}</div>` : ''}
        <div class="text-[0.75rem] font-semibold leading-snug">${escapeHtml(a.summaryTr)}</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[0.75rem]">
          <div class="p-1.5 rounded bg-slate-950/60 border border-white/10">
            <div class="text-[0.625rem] uppercase tracking-wider font-bold text-emerald-300">Önerilen Eylem</div>
            <div class="text-white leading-snug">${escapeHtml(a.primaryDirectiveTr)}</div>
          </div>
          <div class="p-1.5 rounded bg-slate-950/60 border border-white/10">
            <div class="text-[0.625rem] uppercase tracking-wider font-bold text-sky-300">Kanıt / DRIVE-GRADE</div>
            <div class="text-slate-200 leading-snug font-mono">${escapeHtml(GRADE_LABEL_TR[a.liverpoolGrade])} · ${a.sourceAssertions.length} kaynak${a.formulationLabelTr ? ` · ${escapeHtml(a.formulationLabelTr)}` : ''}</div>
          </div>
          <div class="p-1.5 rounded bg-slate-950/60 border border-white/10">
            <div class="text-[0.625rem] uppercase tracking-wider font-bold text-amber-300">Başlangıç / Arınma</div>
            <div class="text-slate-200 leading-snug">${escapeHtml(a.onsetWashoutTr)}</div>
          </div>
          <div class="p-1.5 rounded bg-slate-950/60 border border-white/10">
            <div class="text-[0.625rem] uppercase tracking-wider font-bold text-cyan-300">Klinik / Lab İzlemi</div>
            <div class="text-slate-200 leading-snug">${escapeHtml(monText)}</div>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
          ${removeSuppBtn}
          ${labButtons}
        </div>
        ${sourcesHtml}
      </div>
    `;
  };

  const dupHtml = res.duplications.length > 0
    ? `
      <div class="p-2.5 rounded-lg border bg-amber-950/45 border-amber-600/70 text-amber-100 text-xs space-y-1">
        <div class="font-bold text-amber-300">Reçete İlacı – Takviye Duplikasyonu (${res.duplications.length})</div>
        ${res.duplications.map(d => `<div class="text-[0.75rem] leading-relaxed">• ${escapeHtml(d.noteTr)}</div>`).join('')}
      </div>
    `
    : '';

  const majorHtml = majorAlerts.map(renderCard).join('');
  const passiveHtml = passiveAlerts.length > 0
    ? `
      <details class="rounded-lg border border-teal-700/50 bg-teal-950/20 overflow-hidden group">
        <summary class="px-2.5 py-2 cursor-pointer select-none flex items-center justify-between gap-2 list-none [&::-webkit-details-marker]:hidden text-teal-200 font-semibold text-xs hover:bg-teal-950/35">
          <span>${passiveAlerts.length} Takviye / Bitki Çayı İzlem &amp; Zaman Ayrımı Uyarısı (Kademe C/B) — İncele</span>
          <span class="text-teal-300 group-open:rotate-180 transition-transform">▾</span>
        </summary>
        <div class="px-2 pb-2 pt-1.5 border-t border-teal-800/40 space-y-1.5 max-h-60 overflow-y-auto">
          ${passiveAlerts.map(renderCard).join('')}
        </div>
      </details>
    `
    : '';

  const periopHtml = (res.perioperativeGuidance || []).length > 0
    ? `
      <div class="p-2.5 rounded-lg border bg-orange-950/50 border-orange-500/80 text-orange-100 text-xs space-y-1.5" data-periop-herbal="true">
        <div class="flex flex-wrap items-center justify-between gap-1">
          <div class="font-bold text-orange-200">Elektif Cerrahi Öncesi Bitkisel/Takviye Kesim Takvimi (ASA / SPAQI 2021 / PLASTIC-S 2026)</div>
          <span class="px-1.5 py-0.5 rounded bg-orange-900/80 border border-orange-400/70 text-[0.625rem] font-mono">PRE-OP ${res.perioperativeGuidance.length} ÖĞE</span>
        </div>
        ${res.perioperativeGuidance.map(p => `
          <div class="p-1.5 rounded bg-slate-950/60 border border-white/10 space-y-0.5 text-[0.75rem]">
            <div class="font-semibold flex flex-wrap items-center gap-1.5">
              <span>${escapeHtml(p.supplementNameTr)}</span>
              ${p.taperingRequired
                ? `<span class="px-1.5 py-0.5 rounded bg-rose-900/90 border border-rose-400 text-rose-100 text-[0.625rem] font-mono">ANİDEN KESMEYİN · KADEMELİ AZALTIN</span>`
                : `<span class="px-1.5 py-0.5 rounded bg-amber-900/80 border border-amber-500/70 text-amber-100 text-[0.625rem] font-mono">≥${p.stopDaysBeforeSurgery} GÜN ÖNCE KES</span>`}
            </div>
            <div class="text-slate-200 leading-snug">${escapeHtml(p.rationaleTr)}</div>
            ${p.preopLabs.length > 0 ? `<div class="text-[0.6875rem] text-cyan-300 font-mono">Pre-op Kontrol: ${escapeHtml(p.preopLabs.join(' • '))}</div>` : ''}
          </div>
        `).join('')}
      </div>
    `
    : '';

  const advisoryHtml = (res.advisoryNotes || []).length > 0
    ? `
      <details class="rounded-lg border border-fuchsia-700/60 bg-fuchsia-950/25 overflow-hidden group" open>
        <summary class="px-2.5 py-1.5 cursor-pointer select-none flex items-center justify-between gap-2 list-none [&::-webkit-details-marker]:hidden text-fuchsia-200 font-semibold text-xs hover:bg-fuchsia-950/40">
          <span>Tağşiş &amp; Botanik Tür Karışıklığı Güvenlik Notu (${res.advisoryNotes.length})</span>
          <span class="text-fuchsia-300 group-open:rotate-180 transition-transform">▾</span>
        </summary>
        <div class="px-2.5 pb-2 pt-1 border-t border-fuchsia-800/40 space-y-1 text-[0.75rem] text-fuchsia-100/95">
          ${res.advisoryNotes.map(n => `
            <div>• <span class="font-mono text-[0.625rem] px-1 py-0.5 rounded ${n.kind === 'ADULTERATION' ? 'bg-rose-900/80 text-rose-100' : 'bg-indigo-900/80 text-indigo-100'}">${n.kind === 'ADULTERATION' ? 'TAĞŞİŞ RİSKİ' : 'TÜR KARIŞIKLIĞI'}</span> <strong>${escapeHtml(n.supplementNameTr.split('(')[0].trim())}:</strong> ${escapeHtml(n.textTr)}</div>
          `).join('')}
        </div>
      </details>
    `
    : '';

  const safeRefHtml = (res.safeReferenceItems || []).length > 0 && res.alerts.length === 0 && res.duplications.length === 0
    ? `
      <div class="p-2 rounded-lg border bg-emerald-950/35 border-emerald-600/60 text-emerald-100 text-[0.75rem]">
        <strong class="text-emerald-300">Düşük Riskli Türkiye Referans Bitki Çayı:</strong> ${escapeHtml(res.safeReferenceItems.map(x => x.nameTr.split('(')[0].trim()).join(', '))} için bilinen yüksek riskli CYP450/P-gp ilaç etkileşimi bulunmamaktadır (standart demleme tüketiminde güvenli referans).
      </div>
    `
    : '';

  return [majorHtml, periopHtml, dupHtml, advisoryHtml, passiveHtml, safeRefHtml].filter(Boolean).join('');
}

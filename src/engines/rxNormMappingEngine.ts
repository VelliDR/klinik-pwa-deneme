/**
 * klinik-pwa - Offline RxNorm CUI & ATC Drug Concept Mapping Engine (TypeScript)
 * 
 * Clinical & Regulatory Context:
 * 1. NLM RxNav Drug Interaction API Deprecation:
 *    The upstream public US National Library of Medicine (NLM) RxNav Drug-Drug Interaction
 *    API (rxnav.nlm.nih.gov) was permanently discontinued/sunset in 2024. Web applications
 *    depending on remote RxNav API endpoints fail, hang, or introduce network vulnerabilities.
 * 2. 100% Offline-First Architectural Mandate:
 *    For critical pediatric and emergency CDSS (resuscitation, intensive care, radiology, rural,
 *    and offline progressive web app scenarios), all drug concept identification and interaction
 *    mechanisms MUST execute synchronously and deterministically in-memory without external HTTP calls.
 * 3. Licensing & Standardized Ontologies:
 *    Third-party academic interaction datasets (such as DDInter 2.0) carry restrictive Non-Commercial
 *    (CC BY-NC) licenses that prevent embedding in permissive open-source (MIT) systems. This engine
 *    utilizes public-domain standard RxNorm Concept Unique Identifiers (RxCUI) mapped to WHO ATC codes
 *    and Turkish Medicines and Medical Devices Agency (TİTCK) approved active substances and trade names.
 * 
 * Standards & References:
 * - US National Library of Medicine (NLM) RxNorm Concept Architecture (Standard CUIs)
 * - WHO Collaborating Centre for Drug Statistics Methodology (Anatomical Therapeutic Chemical - ATC)
 * - T.C. Sağlık Bakanlığı TİTCK Ruhsatlı İlaçlar Listesi ve Etkin Madde Standartları
 * - NLM Discontinuation of RxNav Interaction API Service Notice (2024)
 */

import type { DrugInputItem } from '../types/engines';
import { inferDrugRoute, type DrugRouteCode } from './drugRouteEngine';

export interface RxNormConceptDefinition {
  canonicalKey: string;
  rxCui: string;
  fdaGsrsUnii?: string;
  displayNameTr: string;
  displayNameEn: string;
  atcCodes: string[];
  aliases: string[];
  drugClasses: string[];
  isControlledSubstance?: boolean;
  pediatricHighAlert?: boolean;
  boxedWarning?: boolean;
  halfLifeHours?: number;
  substrateSensitivity?: 'sensitive' | 'moderate_sensitive' | 'weak';
  doseDependentInhibition?: {
    enzyme: string;
    noteTr: string;
  };
  cypMetabolism?: {
    substrates?: string[];
    inhibitors?: string[];
    inducers?: string[];
  };
  renalEliminationPercent?: number;
}

export type ConceptMatchConfidence =
  | 'EXACT_CUI'
  | 'EXACT_ATC'
  | 'CANONICAL_KEY'
  | 'EXACT_GENERIC'
  | 'BRAND_ALIAS'
  | 'TOKEN_MATCH';

export interface ResolvedRxConcept {
  canonicalKey: string;
  displayNameTr: string;
  displayNameEn: string;
  rxCui: string;
  fdaGsrsUnii?: string;
  atcCodes: string[];
  drugClasses: string[];
  isControlledSubstance: boolean;
  pediatricHighAlert: boolean;
  boxedWarning: boolean;
  dataSource: 'OFFLINE_RXNORM_TITCK_ONTOLOGY';
  rawInput: string | Record<string, unknown>;
  route: DrugRouteCode;
  confidence: ConceptMatchConfidence;
}

export interface OfflineOntologyStats {
  totalConcepts: number;
  totalAliases: number;
  totalAtcCodes: number;
  version: string;
  lastUpdated: string;
  license: string;
  offlineGuaranteed: boolean;
  rxNavApiStatus: 'PERMANENTLY_DEPRECATED_UPSTREAM';
}

/**
 * Turkish and international string normalization helper
 * Properly handles Turkish dotted/dotless I (İ/i, I/ı), diacritics, and punctuation.
 */
export function normalizeRxText(text: unknown): string {
  if (!text) return '';
  return String(text)
    .trim()
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFC')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s/+-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const KEYWORD_REGEX_CACHE = new Map<string, RegExp | null>();

function getWordBoundaryRegex(rawKeyword: string): RegExp | null {
  let cached = KEYWORD_REGEX_CACHE.get(rawKeyword);
  if (cached !== undefined) return cached;
  const normK = normalizeRxText(rawKeyword);
  if (!normK) {
    KEYWORD_REGEX_CACHE.set(rawKeyword, null);
    return null;
  }
  const escaped = normK.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  cached = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`);
  KEYWORD_REGEX_CACHE.set(rawKeyword, cached);
  return cached;
}

/**
 * Safe word-boundary token matching for ALL keyword lengths (prevents substring collisions
 * such as "citalopram" in "escitalopram", "chloroquine" in "hydroxychloroquine",
 * "lopid" in "clopidogrel", or "tamol" in "salbutamol").
 */
function containsKeywordSafe(normText: string, rawKeyword: string): boolean {
  if (!normText || !rawKeyword) return false;
  const regex = getWordBoundaryRegex(rawKeyword);
  if (!regex) return false;
  return regex.test(normText);
}

/**
 * Comprehensive Offline RxNorm & ATC Concept Mapping Database (136 curated concepts)
 */
export const OFFLINE_RXNORM_CONCEPTS: RxNormConceptDefinition[] = [
  // --- 1. ANTIMICROBIALS & ANTIBIOTICS ---
  {
    canonicalKey: 'ceftriaxone',
    rxCui: '2193',
    fdaGsrsUnii: '75J73V1629',
    displayNameTr: 'Seftriakson',
    displayNameEn: 'Ceftriaxone',
    atcCodes: ['J01DD04'],
    aliases: ['rocephin', 'novosef', 'unacefin', 'iesef', 'desefin', 'ceftinex', 'forsef', 'ceforce', 'metcef', 'seftriakson', 'ceftriaxone sodium'],
    drugClasses: ['cephalosporin_3g', 'antibacterial', 'beta_lactam', 'calcium_incompatible_neonatal', 'qt_prolonging_conditional'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'cefotaxime',
    rxCui: '2186',
    fdaGsrsUnii: 'N2GI8B1GK7',
    displayNameTr: 'Sefotaksim',
    displayNameEn: 'Cefotaxime',
    atcCodes: ['J01DD01'],
    aliases: ['claforan', 'sefotaksim', 'taxim', 'cefotaxime sodium'],
    drugClasses: ['cephalosporin_3g', 'antibacterial', 'beta_lactam'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ampicillin',
    rxCui: '733',
    fdaGsrsUnii: '7C782967RD',
    displayNameTr: 'Ampisilin',
    displayNameEn: 'Ampicillin',
    atcCodes: ['J01CA01'],
    aliases: ['ampisina', 'alfasilin', 'makrosilin', 'ampisilin', 'pentrexyl'],
    drugClasses: ['aminopenicillin', 'antibacterial', 'beta_lactam'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'gentamicin',
    rxCui: '1596450',
    fdaGsrsUnii: 'T6Z9V48IKG',
    displayNameTr: 'Gentamisin',
    displayNameEn: 'Gentamicin',
    atcCodes: ['J01GB03', 'S01AA11', 'S03AA06'],
    aliases: ['gentagut', 'getamisin', 'gentamisin', 'gensina', 'garamycin', 'genthaver'],
    drugClasses: ['aminoglycoside', 'antibacterial', 'nephrotoxic', 'ototoxic', 'narrow_therapeutic_index', 'nmba_potentiator'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'vancomycin',
    rxCui: '11124',
    fdaGsrsUnii: '6Q205EH1VU',
    displayNameTr: 'Vankomisin',
    displayNameEn: 'Vancomycin',
    atcCodes: ['J01XA01', 'A07AA09'],
    aliases: ['vancocin', 'vankomisin', 'vancotek', 'edicin', 'vancomax'],
    drugClasses: ['glycopeptide', 'antibacterial', 'nephrotoxic', 'narrow_therapeutic_index', 'nmba_potentiator'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'piperacillin_tazobactam',
    rxCui: '74169',
    fdaGsrsUnii: 'X00B0D5O0E',
    displayNameTr: 'Piperasilin / Tazobaktam',
    displayNameEn: 'Piperacillin / Tazobactam',
    atcCodes: ['J01CR05'],
    aliases: ['tazocin', 'pipraks', 'tazopril', 'piperasilin', 'tazobaktam', 'tazocin ef', 'pip-tazo'],
    drugClasses: ['antipseudomonal_penicillin', 'beta_lactamase_inhibitor', 'antibacterial', 'beta_lactam'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'cefepime',
    rxCui: '20481',
    fdaGsrsUnii: '807PW4VQE3',
    displayNameTr: 'Sefepim',
    displayNameEn: 'Cefepime',
    atcCodes: ['J01DE01'],
    aliases: ['maxipime', 'sefepim', 'cefepim', 'unepim'],
    drugClasses: ['cephalosporin_4g', 'antibacterial', 'beta_lactam', 'neurotoxic_risk'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'meropenem',
    rxCui: '29561',
    fdaGsrsUnii: 'FV9J3JU8B1',
    displayNameTr: 'Meropenem',
    displayNameEn: 'Meropenem',
    atcCodes: ['J01DH02'],
    aliases: ['meronem', 'meropenem', 'meropen', 'meropenem trihidrat'],
    drugClasses: ['carbapenem', 'antibacterial', 'beta_lactam', 'valproate_incompatible'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ertapenem',
    rxCui: '325642',
    fdaGsrsUnii: 'G32F6EID2H',
    displayNameTr: 'Ertapenem',
    displayNameEn: 'Ertapenem',
    atcCodes: ['J01DH03'],
    aliases: ['invanz', 'ertapenem'],
    drugClasses: ['carbapenem', 'antibacterial', 'beta_lactam', 'valproate_incompatible'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'imipenem_cilastatin',
    rxCui: '34482',
    fdaGsrsUnii: '71OTZ9ZE0A',
    displayNameTr: 'İmipenem / Silastatin',
    displayNameEn: 'Imipenem / Cilastatin',
    atcCodes: ['J01DH51'],
    aliases: ['tienam', 'imipenem', 'silastatin', 'cilastatin'],
    drugClasses: ['carbapenem', 'antibacterial', 'beta_lactam', 'valproate_incompatible'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'amoxicillin',
    rxCui: '723',
    fdaGsrsUnii: '804826J2HU',
    displayNameTr: 'Amoksisilin',
    displayNameEn: 'Amoxicillin',
    atcCodes: ['J01CA04'],
    aliases: ['largopen', 'alfoxil', 'amoksisilin', 'amoxicillin trihydrate'],
    drugClasses: ['aminopenicillin', 'antibacterial', 'beta_lactam'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'amoxicillin_clavulanate',
    rxCui: '19711',
    fdaGsrsUnii: '804826J2HU',
    displayNameTr: 'Amoksisilin / Klavulanat',
    displayNameEn: 'Amoxicillin / Clavulanate',
    atcCodes: ['J01CR02'],
    aliases: ['augmentin', 'amoklavin', 'klamoks', 'bioment', 'croxilex', 'amoksilav', 'klavunat', 'aktil', 'amoxiclav'],
    drugClasses: ['aminopenicillin', 'beta_lactamase_inhibitor', 'antibacterial'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'cefuroxime',
    rxCui: '2194',
    fdaGsrsUnii: 'O1R9FJ93ED',
    displayNameTr: 'Sefuroksim',
    displayNameEn: 'Cefuroxime',
    atcCodes: ['J01DC02', 'J01DC14'],
    aliases: ['zinnat', 'sefuroksim', 'cefuroxime axetil', 'aksef', 'cefaks'],
    drugClasses: ['cephalosporin_2g', 'antibacterial', 'beta_lactam'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ciprofloxacin',
    rxCui: '2551',
    fdaGsrsUnii: '5E8K9I0O4U',
    displayNameTr: 'Siprofloksasin',
    displayNameEn: 'Ciprofloxacin',
    atcCodes: ['J01MA02', 'S01AE03', 'S02AA15'],
    aliases: ['cipro', 'ciflosin', 'roksin', 'siprofloksasin', 'ciprasel', 'siprosan'],
    drugClasses: ['fluoroquinolone', 'antibacterial', 'cartilage_toxicity_pediatric', 'qt_prolonging_known', 'cyp1a2_strong_inhibitor'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'levofloxacin',
    rxCui: '82122',
    fdaGsrsUnii: '6GNT3Y5LMF',
    displayNameTr: 'Levofloksasin',
    displayNameEn: 'Levofloxacin',
    atcCodes: ['J01MA12', 'S01AE05'],
    aliases: ['tavanic', 'levofloksasin', 'kravit', 'levonidin', 'levocur'],
    drugClasses: ['fluoroquinolone', 'antibacterial', 'cartilage_toxicity_pediatric', 'qt_prolonging_known'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'moxifloxacin',
    rxCui: '139462',
    fdaGsrsUnii: 'U188XYD42P',
    displayNameTr: 'Moksifloksasin',
    displayNameEn: 'Moxifloxacin',
    atcCodes: ['J01MA14', 'S01AE07'],
    aliases: ['avelox', 'moksifloksasin', 'moxitec', 'ataflok', 'pitavel'],
    drugClasses: ['fluoroquinolone', 'antibacterial', 'qt_prolonging_known', 'cartilage_toxicity_pediatric'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'clarithromycin',
    rxCui: '21212',
    fdaGsrsUnii: 'H1250JIK0A',
    displayNameTr: 'Klaritromisin',
    displayNameEn: 'Clarithromycin',
    atcCodes: ['J01FA09'],
    aliases: ['klacid', 'klaritromisin', 'macrol', 'claricide', 'uniclar', 'laricid'],
    drugClasses: ['macrolide', 'antibacterial', 'cyp3a4_strong_inhibitor', 'pgp_inhibitor', 'qt_prolonging_known', 'nmba_potentiator', 'nmba_potentiator_macrolide'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'erythromycin',
    rxCui: '4053',
    fdaGsrsUnii: '63937KV33D',
    displayNameTr: 'Eritromisin',
    displayNameEn: 'Erythromycin',
    atcCodes: ['J01FA01', 'D10AF02'],
    aliases: ['erythrocin', 'eritromisin', 'erythro'],
    drugClasses: ['macrolide', 'antibacterial', 'cyp3a4_strong_inhibitor', 'cyp3a4_moderate_inhibitor', 'qt_prolonging_known', 'nmba_potentiator', 'nmba_potentiator_macrolide'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'azithromycin',
    rxCui: '18631',
    fdaGsrsUnii: 'F94OW58Y8V',
    displayNameTr: 'Azitromisin',
    displayNameEn: 'Azithromycin',
    atcCodes: ['J01FA10', 'S01AA26'],
    aliases: ['azitro', 'zitromax', 'azitromisin', 'azeltin', 'tremac'],
    drugClasses: ['azalide', 'macrolide_derivative', 'antibacterial', 'cyp3a4_safe_alternative', 'qt_prolonging_known', 'nmba_potentiator', 'nmba_potentiator_macrolide'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'trimethoprim_sulfamethoxazole',
    rxCui: '10831',
    fdaGsrsUnii: 'AN164J8Y0X',
    displayNameTr: 'Trimetoprim / Sülfametoksazol',
    displayNameEn: 'Trimethoprim / Sulfamethoxazole',
    atcCodes: ['J01EE01'],
    aliases: ['bactrim', 'kemoprim', 'trifen', 'metoprim', 'kotrimoksazol', 'co-trimoxazole', 'tmp-smx', 'sulfametoksazol', 'trimetoprim'],
    drugClasses: ['sulfonamide', 'folate_antagonist', 'antibacterial', 'enac_blocker', 'hyperkalemic', 'neonatal_kernicterus_risk'],
    pediatricHighAlert: true,
    boxedWarning: false
  },
  {
    canonicalKey: 'metronidazole',
    rxCui: '6922',
    fdaGsrsUnii: '140QMO216E',
    displayNameTr: 'Metronidazol',
    displayNameEn: 'Metronidazole',
    atcCodes: ['J01XD01', 'P01AB01'],
    aliases: ['flagyl', 'metronidazol', 'nidazol', 'metrajil', 'polgyl'],
    drugClasses: ['nitroimidazole', 'antibacterial', 'antiprotozoal', 'cyp2c9_inhibitor', 'cyp2c9_moderate_inhibitor'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'linezolid',
    rxCui: '190376',
    fdaGsrsUnii: 'ISQ9I6J12J',
    displayNameTr: 'Linezolid',
    displayNameEn: 'Linezolid',
    atcCodes: ['J01XX08'],
    aliases: ['zyvoxid', 'linezolid', 'linerez', 'linezid', 'lizid'],
    drugClasses: ['oxazolidinone', 'antibacterial', 'maoi_activity', 'serotonin_syndrome_hard_stop', 'myelosuppressive'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'doxycycline',
    rxCui: '3640',
    fdaGsrsUnii: 'N12000U13O',
    displayNameTr: 'Doksisiklin',
    displayNameEn: 'Doxycycline',
    atcCodes: ['J01AA02'],
    aliases: ['monodox', 'monodoks', 'tetradox', 'doksisiklin', 'doxycycline hyclate'],
    drugClasses: ['tetracycline', 'tetracycline_antibiotic', 'antibacterial', 'dental_discoloration_pediatric'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'tetracycline',
    rxCui: '10395',
    fdaGsrsUnii: 'F8VB5M810T',
    displayNameTr: 'Tetrasiklin',
    displayNameEn: 'Tetracycline',
    atcCodes: ['J01AA07'],
    aliases: ['tetrasiklin', 'tetracycline'],
    drugClasses: ['tetracycline', 'antibacterial', 'dental_discoloration_pediatric'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'chloramphenicol',
    rxCui: '2348',
    fdaGsrsUnii: '66974FR9Q1',
    displayNameTr: 'Kloramfenikol',
    displayNameEn: 'Chloramphenicol',
    atcCodes: ['J01BA01', 'S01AA01'],
    aliases: ['kemicetine', 'kloramfenikol', 'chloramphenicol'],
    drugClasses: ['amphenicol', 'antibacterial', 'neonatal_gray_baby_syndrome', 'bone_marrow_suppression'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'nitrofurantoin',
    rxCui: '7454',
    fdaGsrsUnii: '927AH8112L',
    displayNameTr: 'Nitrofurantoin',
    displayNameEn: 'Nitrofurantoin',
    atcCodes: ['J01XE01'],
    aliases: ['piyeloseptil', 'pyeloseptyl', 'nitrofurantoin'],
    drugClasses: ['nitrofuran', 'antibacterial', 'renal_egfr_cutoff_30', 'pulmonary_toxicity'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'rifampin',
    rxCui: '9384',
    fdaGsrsUnii: 'VJT6J7R4TR',
    displayNameTr: 'Rifampisin',
    displayNameEn: 'Rifampin',
    atcCodes: ['J04AB02'],
    aliases: ['rifadin', 'rifampisin', 'rifampin'],
    drugClasses: ['rifamycin', 'antimycobacterial', 'cyp3a4_strong_inducer', 'pgp_inducer'],
    pediatricHighAlert: false
  },

  // --- 2. ANTIFUNGALS & ANTIVIRALS ---
  {
    canonicalKey: 'fluconazole',
    rxCui: '4450',
    fdaGsrsUnii: '8VZV102JFY',
    displayNameTr: 'Flukonazol',
    displayNameEn: 'Fluconazole',
    atcCodes: ['J02AC01'],
    aliases: ['diflucan', 'flukonazol', 'flucan', 'triflucan', 'kandizol', 'fluzole'],
    drugClasses: ['triazole_antifungal', 'cyp2c19_strong_inhibitor', 'cyp2c9_moderate_inhibitor', 'cyp3a4_moderate_inhibitor', 'qt_prolonging_known'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'itraconazole',
    rxCui: '28031',
    fdaGsrsUnii: '304NUG5GF4',
    displayNameTr: 'İtrakonazol',
    displayNameEn: 'Itraconazole',
    atcCodes: ['J02AC02'],
    aliases: ['sporanox', 'itrakonazol', 'funxit', 'itraspor'],
    drugClasses: ['triazole_antifungal', 'cyp3a4_strong_inhibitor', 'pgp_inhibitor', 'qt_prolonging_conditional'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ketoconazole',
    rxCui: '6135',
    fdaGsrsUnii: 'R9400W927I',
    displayNameTr: 'Ketokonazol',
    displayNameEn: 'Ketoconazole',
    atcCodes: ['J02AB02', 'D01AC08'],
    aliases: ['fungoral', 'ketokonazol', 'nizoral', 'ketoral'],
    drugClasses: ['imidazole_antifungal', 'cyp3a4_strong_inhibitor', 'pgp_inhibitor', 'hepatotoxic', 'qt_prolonging_conditional'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'voriconazole',
    rxCui: '121243',
    fdaGsrsUnii: 'JFU09I87TR',
    displayNameTr: 'Vorikonazol',
    displayNameEn: 'Voriconazole',
    atcCodes: ['J02AC03'],
    aliases: ['vfend', 'vorikonazol', 'v-fend'],
    drugClasses: ['triazole_antifungal', 'cyp2c19_strong_inhibitor', 'cyp2c19_inhibitor', 'cyp2c9_moderate_inhibitor', 'cyp3a4_strong_inhibitor', 'cyp3a4_inhibitor', 'qt_prolonging_conditional'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'posaconazole',
    rxCui: '282446',
    fdaGsrsUnii: '6TK1G07BHZ',
    displayNameTr: 'Posakonazol',
    displayNameEn: 'Posaconazole',
    atcCodes: ['J02AC04'],
    aliases: ['noxafil', 'posakonazol'],
    drugClasses: ['triazole_antifungal', 'cyp3a4_strong_inhibitor', 'qt_prolonging_conditional'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'acyclovir',
    rxCui: '281',
    fdaGsrsUnii: 'X4HES1O11F',
    displayNameTr: 'Asiklovir',
    displayNameEn: 'Acyclovir',
    atcCodes: ['J05AB01', 'D06BB03', 'S01AD03'],
    aliases: ['zovirax', 'asiklovir', 'aklovir', 'hernivex', 'virosil'],
    drugClasses: ['antiviral', 'guanosine_analogue', 'nephrotoxic_crystalluria'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'oseltamivir',
    rxCui: '260101',
    fdaGsrsUnii: '20O93L6F9H',
    displayNameTr: 'Oseltamivir',
    displayNameEn: 'Oseltamivir',
    atcCodes: ['J05AH02'],
    aliases: ['tamiflu', 'oseltamivir', 'enfluvir', 'oseltavir'],
    drugClasses: ['neuraminidase_inhibitor', 'antiviral'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ritonavir',
    rxCui: '85762',
    fdaGsrsUnii: 'O3J8G9O825',
    displayNameTr: 'Ritonavir',
    displayNameEn: 'Ritonavir',
    atcCodes: ['J05AE03'],
    aliases: ['norvir', 'ritonavir', 'kaletra', 'paxlovid'],
    drugClasses: ['protease_inhibitor', 'antiviral', 'cyp3a4_strong_inhibitor', 'pgp_inhibitor'],
    pediatricHighAlert: true
  },

  // --- 3. CARDIOVASCULAR, DIURETICS & ANTITHROMBOTICS ---
  {
    canonicalKey: 'spironolactone',
    rxCui: '9997',
    fdaGsrsUnii: '27O7W4T232',
    displayNameTr: 'Spironolakton',
    displayNameEn: 'Spironolactone',
    atcCodes: ['C03DA01'],
    aliases: ['aldactone', 'spironolakton', 'aldactazide'],
    drugClasses: ['aldosterone_antagonist', 'potassium_sparing_diuretic', 'hyperkalemic', 'triple_whammy_diuretic'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'eplerenone',
    rxCui: '298869',
    fdaGsrsUnii: '6995V82D0B',
    displayNameTr: 'Eplerenon',
    displayNameEn: 'Eplerenone',
    atcCodes: ['C03DA04'],
    aliases: ['inspra', 'eplerenon'],
    drugClasses: ['aldosterone_antagonist', 'potassium_sparing_diuretic', 'hyperkalemic', 'triple_whammy_diuretic'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'furosemide',
    rxCui: '4603',
    fdaGsrsUnii: '7LXU5N7ZO5',
    displayNameTr: 'Furosemid',
    displayNameEn: 'Furosemide',
    atcCodes: ['C03CA01'],
    aliases: ['lasix', 'desal', 'furosemid', 'furomid'],
    drugClasses: ['loop_diuretic', 'triple_whammy_diuretic', 'ototoxic_risk'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'hydrochlorothiazide',
    rxCui: '5487',
    fdaGsrsUnii: '0J48LPH2TH',
    displayNameTr: 'Hidroklorotiyazid',
    displayNameEn: 'Hydrochlorothiazide',
    atcCodes: ['C03AA03'],
    aliases: ['hidroklorotiyazid', 'hctz', 'co-diovan', 'hyzaar', 'co-hyzaar', 'karvezid', 'micardis plus', 'delix plus', 'atacand plus', 'aldactazide'],
    drugClasses: ['thiazide_diuretic', 'triple_whammy_diuretic', 'lithium_clearance_reducer'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ramipril',
    rxCui: '35296',
    fdaGsrsUnii: 'L35JN3I7SJ',
    displayNameTr: 'Ramipril',
    displayNameEn: 'Ramipril',
    atcCodes: ['C09AA05'],
    aliases: ['delix', 'ramipril', 'ramicard', 'delix plus'],
    drugClasses: ['ace_inhibitor', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'enalapril',
    rxCui: '3827',
    fdaGsrsUnii: '69PN84IO1A',
    displayNameTr: 'Enalapril',
    displayNameEn: 'Enalapril',
    atcCodes: ['C09AA02'],
    aliases: ['enap', 'renitec', 'enalapril', 'konveril'],
    drugClasses: ['ace_inhibitor', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'lisinopril',
    rxCui: '29046',
    fdaGsrsUnii: 'E7199S1YWR',
    displayNameTr: 'Lisinopril',
    displayNameEn: 'Lisinopril',
    atcCodes: ['C09AA03'],
    aliases: ['sinopril', 'zestril', 'lisinopril', 'rilis'],
    drugClasses: ['ace_inhibitor', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'perindopril',
    rxCui: '54552',
    fdaGsrsUnii: 'Y5GMK36KGY',
    displayNameTr: 'Perindopril',
    displayNameEn: 'Perindopril',
    atcCodes: ['C09AA04'],
    aliases: ['coversyl', 'perindopril'],
    drugClasses: ['ace_inhibitor', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'captopril',
    rxCui: '1998',
    fdaGsrsUnii: '9G64RSX1XD',
    displayNameTr: 'Kaptopril',
    displayNameEn: 'Captopril',
    atcCodes: ['C09AA01'],
    aliases: ['kapril', 'kaptopril', 'captopril'],
    drugClasses: ['ace_inhibitor', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'losartan',
    rxCui: '52175',
    fdaGsrsUnii: 'JMS50MPO89',
    displayNameTr: 'Losartan',
    displayNameEn: 'Losartan',
    atcCodes: ['C09CA01'],
    aliases: ['cozaar', 'losartan', 'sarvas', 'hyzaar', 'co-hyzaar'],
    drugClasses: ['arb', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'valsartan',
    rxCui: '69749',
    fdaGsrsUnii: '80M03YXJ7I',
    displayNameTr: 'Valsartan',
    displayNameEn: 'Valsartan',
    atcCodes: ['C09CA03'],
    aliases: ['diovan', 'valsartan', 'co-diovan'],
    drugClasses: ['arb', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'irbesartan',
    rxCui: '83818',
    fdaGsrsUnii: 'J0E2756Z7N',
    displayNameTr: 'İrbesartan',
    displayNameEn: 'Irbesartan',
    atcCodes: ['C09CA04'],
    aliases: ['karvea', 'karvezid', 'irbesartan', 'irprestan'],
    drugClasses: ['arb', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'telmisartan',
    rxCui: '73494',
    fdaGsrsUnii: 'U5SYW473RQ',
    displayNameTr: 'Telmisartan',
    displayNameEn: 'Telmisartan',
    atcCodes: ['C09CA07'],
    aliases: ['micardis', 'micardis plus', 'telmisartan', 'telsartan'],
    drugClasses: ['arb', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'candesartan',
    rxCui: '214354',
    fdaGsrsUnii: 'S8Q36MD2XX',
    displayNameTr: 'Kandesartan',
    displayNameEn: 'Candesartan',
    atcCodes: ['C09CA06'],
    aliases: ['atacand', 'kandesartan', 'candesartan', 'ayra', 'atacand plus'],
    drugClasses: ['arb', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'sacubitril_valsartan',
    rxCui: '1656339',
    fdaGsrsUnii: '17ERJ0MKGI',
    displayNameTr: 'Sakubitril / Valsartan',
    displayNameEn: 'Sacubitril / Valsartan',
    atcCodes: ['C09DX04'],
    aliases: ['entresto', 'sakubitril valsartan'],
    drugClasses: ['arni', 'raas_blocker', 'triple_whammy_ras', 'hyperkalemic', 'fetotoxic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'sildenafil',
    rxCui: '136411',
    fdaGsrsUnii: '3M7OB98Y7H',
    displayNameTr: 'Sildenafil',
    displayNameEn: 'Sildenafil',
    atcCodes: ['G04BE03'],
    aliases: ['viagra', 'revatio', 'sildenafil', 'degra', 'sinegra', 'vigrande', 'sildegra'],
    drugClasses: ['pde5_inhibitor', 'nitrate_contraindicated_hard_stop', 'vasodilator'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'tadalafil',
    rxCui: '358263',
    fdaGsrsUnii: '742SXX0ICT',
    displayNameTr: 'Tadalafil',
    displayNameEn: 'Tadalafil',
    atcCodes: ['G04BE08'],
    aliases: ['cialis', 'adcirca', 'tadalafil', 'lifta', 'lex'],
    drugClasses: ['pde5_inhibitor', 'nitrate_contraindicated_hard_stop', 'vasodilator'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'nitroglycerin',
    rxCui: '4917',
    fdaGsrsUnii: 'G59M7S0WS3',
    displayNameTr: 'Nitrogliserin',
    displayNameEn: 'Nitroglycerin',
    atcCodes: ['C01DA02'],
    aliases: ['nitrogliserin', 'nitroglycerin', 'perlinganit', 'nitroderm', 'nitrolingual', 'glyceryl trinitrate', 'gliseril trinitrat'],
    drugClasses: ['nitrate_vasodilator', 'pde5_contraindicated_hard_stop', 'antianginal'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'isosorbide_dinitrate',
    rxCui: '6058',
    fdaGsrsUnii: 'IA7306519N',
    displayNameTr: 'İzosorbid Dinitrat',
    displayNameEn: 'Isosorbide Dinitrate',
    atcCodes: ['C01DA08'],
    aliases: ['isordil', 'izosorbid', 'izosorbid dinitrat', 'isosorbide dinitrate'],
    drugClasses: ['nitrate_vasodilator', 'pde5_contraindicated_hard_stop', 'antianginal'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'digoxin',
    rxCui: '3407',
    fdaGsrsUnii: '73K4184T59',
    displayNameTr: 'Digoksin',
    displayNameEn: 'Digoxin',
    atcCodes: ['C01AA05'],
    aliases: ['digoksin', 'digoxin', 'digoxine'],
    drugClasses: ['cardiac_glycoside', 'inotropic', 'pgp_substrate', 'narrow_therapeutic_index', 'bradycardia_agent', 'amiodarone_interaction_50pct_reduction'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'amiodarone',
    rxCui: '703',
    fdaGsrsUnii: 'N3RQ532IUT',
    displayNameTr: 'Amiodaron',
    displayNameEn: 'Amiodarone',
    atcCodes: ['C01BD01'],
    aliases: ['cordarone', 'amiodaron', 'amiodarone'],
    drugClasses: ['antiarrhythmic_class_3', 'qt_prolonging_known', 'bradycardia_agent', 'cyp3a4_moderate_inhibitor', 'cyp2c9_moderate_inhibitor', 'cyp2c9_inhibitor', 'cyp2d6_moderate_inhibitor', 'pgp_inhibitor'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'verapamil',
    rxCui: '11170',
    fdaGsrsUnii: 'CJ0O37KU29',
    displayNameTr: 'Verapamil',
    displayNameEn: 'Verapamil',
    atcCodes: ['C08DA01'],
    aliases: ['isoptin', 'verapamil'],
    drugClasses: ['calcium_channel_blocker_ndhp', 'antiarrhythmic_class_4', 'bradycardia_agent', 'nmba_potentiator', 'cyp3a4_moderate_inhibitor', 'pgp_inhibitor'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'diltiazem',
    rxCui: '3443',
    fdaGsrsUnii: 'EE92BBP03H',
    displayNameTr: 'Diltiazem',
    displayNameEn: 'Diltiazem',
    atcCodes: ['C08DB01'],
    aliases: ['diltizem', 'altizem', 'diltiazem'],
    drugClasses: ['calcium_channel_blocker_benzothiazepine', 'bradycardia_agent', 'nmba_potentiator', 'cyp3a4_moderate_inhibitor'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'sotalol',
    rxCui: '9947',
    fdaGsrsUnii: 'A6D97U294I',
    displayNameTr: 'Sotalol',
    displayNameEn: 'Sotalol',
    atcCodes: ['C07AA07'],
    aliases: ['darob', 'talozin', 'sotalol'],
    drugClasses: ['beta_blocker', 'beta_blocker_nonselective', 'bradycardia_agent', 'antiarrhythmic_class_3', 'qt_prolonging_known'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'warfarin',
    rxCui: '11289',
    fdaGsrsUnii: '5Q7ZVV76EI',
    displayNameTr: 'Varfarin',
    displayNameEn: 'Warfarin',
    atcCodes: ['B01AA03'],
    aliases: ['coumadin', 'varfarin', 'warfarin'],
    drugClasses: ['vitamin_k_antagonist', 'anticoagulant', 'bleeding_anticoagulant', 'narrow_therapeutic_index', 'cyp2c9_substrate', 'cyp3a4_substrate', 'teratogenic_pregnancy'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'apixaban',
    rxCui: '1364430',
    fdaGsrsUnii: '3Z9Y7UWC1J',
    displayNameTr: 'Apiksaban',
    displayNameEn: 'Apixaban',
    atcCodes: ['B01AF02'],
    aliases: ['eliquis', 'apiksaban', 'apixaban'],
    drugClasses: ['doac', 'factor_xa_inhibitor', 'anticoagulant', 'bleeding_anticoagulant', 'cyp3a4_substrate', 'pgp_substrate', 'cockcroft_gault_mandatory'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'rivaroxaban',
    rxCui: '1114195',
    fdaGsrsUnii: '9NDF7JZ4M3',
    displayNameTr: 'Rivaroksaban',
    displayNameEn: 'Rivaroxaban',
    atcCodes: ['B01AF01'],
    aliases: ['xarelto', 'rivaroksaban', 'rivaroxaban'],
    drugClasses: ['doac', 'factor_xa_inhibitor', 'anticoagulant', 'bleeding_anticoagulant', 'cyp3a4_substrate', 'pgp_substrate', 'cockcroft_gault_mandatory'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'dabigatran',
    rxCui: '1037042',
    fdaGsrsUnii: '2E18WX195X',
    displayNameTr: 'Dabigatran',
    displayNameEn: 'Dabigatran',
    atcCodes: ['B01AE07'],
    aliases: ['pradaxa', 'dabigatran', 'dabigatran etexilate'],
    drugClasses: ['doac', 'direct_thrombin_inhibitor', 'anticoagulant', 'bleeding_anticoagulant', 'pgp_substrate', 'cockcroft_gault_mandatory', 'renal_egfr_cutoff_30'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'clopidogrel',
    rxCui: '32968',
    fdaGsrsUnii: 'A74586SNO7',
    displayNameTr: 'Klopidogrel',
    displayNameEn: 'Clopidogrel',
    atcCodes: ['B01AC04'],
    aliases: ['plavix', 'klopidogrel', 'clopidogrel', 'karum', 'opirel', 'aterix'],
    drugClasses: ['p2y12_inhibitor', 'antiplatelet', 'bleeding_antiplatelet', 'cyp2c19_prodrug', 'omeprazole_inhibited'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'enoxaparin',
    rxCui: '67108',
    fdaGsrsUnii: 'E47C0NF7LV',
    displayNameTr: 'Enoksaparin',
    displayNameEn: 'Enoxaparin',
    atcCodes: ['B01AB05'],
    aliases: ['clexane', 'innohep', 'oxapar', 'enoksaparin', 'enoxaparin'],
    drugClasses: ['lmwh', 'anticoagulant', 'bleeding_anticoagulant', 'renal_egfr_cutoff_30'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'heparin',
    rxCui: '5224',
    displayNameTr: 'Heparin',
    displayNameEn: 'Heparin',
    atcCodes: ['B01AB01'],
    aliases: ['heparin', 'nevparin'],
    drugClasses: ['unfractionated_heparin', 'anticoagulant', 'bleeding_anticoagulant', 'hyperkalemic'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'simvastatin',
    rxCui: '36567',
    fdaGsrsUnii: 'AGG2FN16EV',
    displayNameTr: 'Simvastatin',
    displayNameEn: 'Simvastatin',
    atcCodes: ['C10AA01'],
    aliases: ['zocor', 'lipovas', 'simva', 'simvastatin'],
    drugClasses: ['hmg_coa_reductase_inhibitor', 'statin', 'cyp3a4_dependent_rhabdo_high_risk'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'atorvastatin',
    rxCui: '83367',
    fdaGsrsUnii: 'A0JWA85V8F',
    displayNameTr: 'Atorvastatin',
    displayNameEn: 'Atorvastatin',
    atcCodes: ['C10AA05'],
    aliases: ['lipitor', 'tarden', 'kolestor', 'ator', 'atordep', 'ateroz', 'saphire', 'caduet', 'atorvastatin'],
    drugClasses: ['hmg_coa_reductase_inhibitor', 'statin', 'cyp3a4_dependent_rhabdo_risk'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'rosuvastatin',
    rxCui: '301542',
    fdaGsrsUnii: '413KH5ZJ73',
    displayNameTr: 'Rosuvastatin',
    displayNameEn: 'Rosuvastatin',
    atcCodes: ['C10AA07'],
    aliases: ['crestor', 'rosuvastatin', 'rosuvas'],
    drugClasses: ['hmg_coa_reductase_inhibitor', 'statin', 'cyp3a4_safe_alternative'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'lovastatin',
    rxCui: '6472',
    fdaGsrsUnii: '9LHU78OQFD',
    displayNameTr: 'Lovastatin',
    displayNameEn: 'Lovastatin',
    atcCodes: ['C10AA02'],
    aliases: ['lovastatin'],
    drugClasses: ['hmg_coa_reductase_inhibitor', 'statin', 'cyp3a4_dependent_rhabdo_high_risk'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'pravastatin',
    rxCui: '42463',
    fdaGsrsUnii: 'KXO2KT9N0G',
    displayNameTr: 'Pravastatin',
    displayNameEn: 'Pravastatin',
    atcCodes: ['C10AA03'],
    aliases: ['pravastatin', 'pravachol'],
    drugClasses: ['hmg_coa_reductase_inhibitor', 'statin', 'cyp3a4_safe_alternative'],
    pediatricHighAlert: false
  },

  // --- 4. NEUROLOGY, PSYCHIATRY & ANALGESIA ---
  {
    canonicalKey: 'valproic_acid',
    rxCui: '11118',
    fdaGsrsUnii: '614OI1Z5WI',
    displayNameTr: 'Valproik Asit / Sodyum Valproat',
    displayNameEn: 'Valproic Acid / Sodium Valproate',
    atcCodes: ['N03AG01'],
    aliases: ['depakin', 'convulex', 'valproik asit', 'valproate', 'sodyum valproat', 'sodium valproate'],
    drugClasses: ['anticonvulsant', 'mood_stabilizer', 'teratogenic_pregnancy', 'carbapenem_incompatible_hard_stop', 'hepatotoxic'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'carbamazepine',
    rxCui: '2002',
    fdaGsrsUnii: '33CM23913M',
    displayNameTr: 'Karbamazepin',
    displayNameEn: 'Carbamazepine',
    atcCodes: ['N03AF01'],
    aliases: ['tegretol', 'karbamazepin', 'carbamazepine', 'finlepsin'],
    drugClasses: ['anticonvulsant', 'cyp3a4_strong_inducer', 'cyp_autoinducer', 'pgp_inducer', 'narrow_therapeutic_index'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'phenytoin',
    rxCui: '8183',
    fdaGsrsUnii: '6158TKW0C5',
    displayNameTr: 'Fenitoin',
    displayNameEn: 'Phenytoin',
    atcCodes: ['N03AB02'],
    aliases: ['epdantoin', 'fenitoin', 'phenytoin', 'epitoin'],
    drugClasses: ['anticonvulsant', 'cyp_inducer', 'narrow_therapeutic_index', 'teratogenic_pregnancy'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'phenobarbital',
    rxCui: '8134',
    fdaGsrsUnii: 'YQE403BP4D',
    displayNameTr: 'Fenobarbital',
    displayNameEn: 'Phenobarbital',
    atcCodes: ['N03AA02'],
    aliases: ['luminal', 'luminaletten', 'fenobarbital', 'phenobarbital'],
    drugClasses: ['barbiturate', 'anticonvulsant', 'cyp_inducer', 'respiratory_depressant'],
    isControlledSubstance: true,
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'levetiracetam',
    rxCui: '114477',
    fdaGsrsUnii: '44YRR34555',
    displayNameTr: 'Levetirasetam',
    displayNameEn: 'Levetiracetam',
    atcCodes: ['N03AX14'],
    aliases: ['keppra', 'levetirasetam', 'epixx', 'matever'],
    drugClasses: ['anticonvulsant', 'sv2a_ligand'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'diazepam',
    rxCui: '3322',
    fdaGsrsUnii: 'Q3JTX2Q7TU',
    displayNameTr: 'Diazepam',
    displayNameEn: 'Diazepam',
    atcCodes: ['N05BA01'],
    aliases: ['diazem', 'nervium', 'diazepam', 'diaksi'],
    drugClasses: ['benzodiazepine', 'sedative', 'anticonvulsant', 'cns_depressant_bzd', 'respiratory_depressant', 'cyp2c19_substrate', 'cyp3a4_substrate', 'opioid_respiratory_synergy_hard_stop'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'midazolam',
    rxCui: '6960',
    fdaGsrsUnii: 'R60L0SM5BC',
    displayNameTr: 'Midazolam',
    displayNameEn: 'Midazolam',
    atcCodes: ['N05CD08'],
    aliases: ['dormicum', 'midazolam', 'sedozolam', 'demizolam'],
    drugClasses: ['benzodiazepine', 'sedative', 'cns_depressant_bzd', 'respiratory_depressant', 'cyp3a4_substrate', 'opioid_respiratory_synergy_hard_stop'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'lorazepam',
    rxCui: '6470',
    fdaGsrsUnii: 'O26FZP769L',
    displayNameTr: 'Lorazepam',
    displayNameEn: 'Lorazepam',
    atcCodes: ['N05BA06'],
    aliases: ['ativan', 'lorazepam'],
    drugClasses: ['benzodiazepine', 'sedative', 'anticonvulsant', 'opioid_respiratory_synergy_hard_stop'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'clonazepam',
    rxCui: '2598',
    fdaGsrsUnii: '5PE9FDE8GB',
    displayNameTr: 'Klonazepam',
    displayNameEn: 'Clonazepam',
    atcCodes: ['N03AE01'],
    aliases: ['rivotril', 'klonazepam', 'clonazepam'],
    drugClasses: ['benzodiazepine', 'anticonvulsant', 'opioid_respiratory_synergy_hard_stop'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'morphine',
    rxCui: '7052',
    fdaGsrsUnii: '76I7G6D29C',
    displayNameTr: 'Morfin',
    displayNameEn: 'Morphine',
    atcCodes: ['N02AA01'],
    aliases: ['morfin', 'morphine', 'morfia', 'mst contin'],
    drugClasses: ['opioid_analgesic', 'mu_opioid_agonist', 'respiratory_depressant', 'benzodiazepine_synergy_hard_stop'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'fentanyl',
    rxCui: '4337',
    fdaGsrsUnii: 'UF599785JZ',
    displayNameTr: 'Fentanil',
    displayNameEn: 'Fentanyl',
    atcCodes: ['N02AB03', 'N01AH01'],
    aliases: ['durogesic', 'fentanil', 'fentanyl', 'fentanyl citrate'],
    drugClasses: ['synthetic_opioid', 'serotonergic_opioid', 'respiratory_depressant', 'cyp3a4_substrate'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'tramadol',
    rxCui: '10689',
    fdaGsrsUnii: '39J1LGJ30J',
    displayNameTr: 'Tramadol',
    displayNameEn: 'Tramadol',
    atcCodes: ['N02AX02', 'N02AJ13'],
    aliases: ['contramal', 'tramosel', 'ramadex', 'tramadolor', 'ultracet', 'tramadol'],
    drugClasses: ['opioid_analgesic', 'serotonergic_opioid', 'pediatric_under_12_hard_stop', 'post_tonsillectomy_hard_stop', 'cyp2d6_prodrug'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'codeine',
    rxCui: '2670',
    fdaGsrsUnii: 'Q830PW7520',
    displayNameTr: 'Kodein',
    displayNameEn: 'Codeine',
    atcCodes: ['N02AA59', 'N02AJ06', 'N02AJ09', 'R05DA04'],
    aliases: ['kodein', 'codeine', 'geralgine k', 'geralgine-k', 'geralgine plus', 'apranax plus', 'doladamon'],
    drugClasses: ['opioid_analgesic', 'cyp2d6_prodrug', 'cyp3a4_shunt_risk', 'pediatric_under_12_hard_stop', 'post_tonsillectomy_hard_stop', 'respiratory_depressant'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'ketamine',
    rxCui: '6130',
    fdaGsrsUnii: '690G0D6V8H',
    displayNameTr: 'Ketamin',
    displayNameEn: 'Ketamine',
    atcCodes: ['N01AX03'],
    aliases: ['ketalar', 'ketamin', 'ketamine'],
    drugClasses: ['nmda_antagonist', 'general_anesthetic', 'iv_anesthetic', 'cns_depressant_anesthetic', 'dissociative'],
    isControlledSubstance: true,
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'paracetamol',
    rxCui: '161',
    fdaGsrsUnii: '362O9ITL9D',
    displayNameTr: 'Parasetamol',
    displayNameEn: 'Paracetamol / Acetaminophen',
    atcCodes: ['N02BE01'],
    aliases: ['parol', 'calpol', 'minoset', 'tylol', 'parasetamol', 'acetaminophen', 'perfalgan', 'tamol'],
    drugClasses: ['analgesic', 'antipyretic', 'hepatotoxic_overdose', 'triple_whammy_safe_alternative'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ibuprofen',
    rxCui: '5640',
    fdaGsrsUnii: 'WK2XYI10QM',
    displayNameTr: 'İbuprofen',
    displayNameEn: 'Ibuprofen',
    atcCodes: ['M01AE01'],
    aliases: ['dolven', 'pedifen', 'ibufen', 'nurofen', 'advil', 'iprofen', 'ibuprofen'],
    drugClasses: ['nsaid', 'bleeding_nsaid', 'triple_whammy_nsaid', 'hyperkalemic', 'pregnancy_3rd_trimester_hard_stop', 'peptic_ulcer_risk'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'naproxen',
    rxCui: '7258',
    fdaGsrsUnii: '57Y76R9ATQ',
    displayNameTr: 'Naproksen',
    displayNameEn: 'Naproxen',
    atcCodes: ['M01AE02'],
    aliases: ['apranax', 'naprosyn', 'naproksen', 'aleve', 'aprol'],
    drugClasses: ['nsaid', 'bleeding_nsaid', 'triple_whammy_nsaid', 'hyperkalemic', 'pregnancy_3rd_trimester_hard_stop'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'diclofenac',
    rxCui: '3355',
    fdaGsrsUnii: '144O8QL0L1',
    displayNameTr: 'Diklofenak',
    displayNameEn: 'Diclofenac',
    atcCodes: ['M01AB05'],
    aliases: ['voltaren', 'dolorex', 'diklofenak', 'diclomec', 'dikloron'],
    drugClasses: ['nsaid', 'bleeding_nsaid', 'triple_whammy_nsaid', 'hyperkalemic', 'pregnancy_3rd_trimester_hard_stop'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'meloxicam',
    rxCui: '41493',
    fdaGsrsUnii: 'VG2QF83CGL',
    displayNameTr: 'Meloksikam',
    displayNameEn: 'Meloxicam',
    atcCodes: ['M01AC06'],
    aliases: ['melox', 'meloksikam', 'zeloxim', 'exen'],
    drugClasses: ['nsaid', 'bleeding_nsaid', 'triple_whammy_nsaid', 'hyperkalemic', 'pregnancy_3rd_trimester_hard_stop'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'dexketoprofen',
    rxCui: '237162',
    displayNameTr: 'Deksketoprofen',
    displayNameEn: 'Dexketoprofen',
    atcCodes: ['M01AE17'],
    aliases: ['arveles', 'deksketoprofen', 'rastel', 'ketavel'],
    drugClasses: ['nsaid', 'bleeding_nsaid', 'triple_whammy_nsaid', 'hyperkalemic', 'pregnancy_3rd_trimester_hard_stop'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'fluoxetine',
    rxCui: '4493',
    fdaGsrsUnii: '01K63SUP8D',
    displayNameTr: 'Fluoksetin',
    displayNameEn: 'Fluoxetine',
    atcCodes: ['N06AB03'],
    aliases: ['prozac', 'deprex', 'zedprex', 'fulsac', 'fluoksetin'],
    drugClasses: ['ssri', 'serotonergic', 'bleeding_ssri_snri', 'cyp2d6_strong_inhibitor', 'cyp2d6_inhibitor', 'cyp2c19_strong_inhibitor', 'cyp2c19_inhibitor', 'qt_prolonging_conditional', 'long_half_life_washout_5wk'],
    doseDependentInhibition: {
      enzyme: 'CYP2C19',
      noteTr: 'Malavé (2025, CPT): Fluoksetin ≥40–60 mg/gün ve biriken norfluoksetin ile güçlü CYP2C19 ve CYP2D6 inhibitörüdür.'
    },
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'sertraline',
    rxCui: '36437',
    fdaGsrsUnii: 'QUC7NX6WMB',
    displayNameTr: 'Sertralin',
    displayNameEn: 'Sertraline',
    atcCodes: ['N06AB06'],
    aliases: ['lustral', 'selectra', 'serdep', 'misol', 'sertralin'],
    drugClasses: ['ssri', 'serotonergic', 'bleeding_ssri_snri', 'qt_prolonging_conditional'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'escitalopram',
    rxCui: '321988',
    fdaGsrsUnii: '4O4S742ANY',
    displayNameTr: 'Essitalopram',
    displayNameEn: 'Escitalopram',
    atcCodes: ['N06AB10'],
    aliases: ['cipralex', 'citoles', 'eslorex', 'secita', 'esmax', 'essitalopram'],
    drugClasses: ['ssri', 'serotonergic', 'bleeding_ssri_snri', 'qt_prolonging_known', 'cyp2c19_substrate', 'cyp3a4_substrate'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'citalopram',
    rxCui: '2556',
    fdaGsrsUnii: '0DHU5B8D6V',
    displayNameTr: 'Sitalopram',
    displayNameEn: 'Citalopram',
    atcCodes: ['N06AB04'],
    aliases: ['cipram', 'citol', 'vodalex', 'sitalopram'],
    drugClasses: ['ssri', 'serotonergic', 'bleeding_ssri_snri', 'qt_prolonging_known', 'cyp2c19_substrate', 'cyp3a4_substrate'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'paroxetine',
    rxCui: '32937',
    fdaGsrsUnii: '41VRH5220H',
    displayNameTr: 'Paroksetin',
    displayNameEn: 'Paroxetine',
    atcCodes: ['N06AB05'],
    aliases: ['paxil', 'seroxat', 'paxera', 'paroksetin'],
    drugClasses: ['ssri', 'serotonergic', 'bleeding_ssri_snri', 'cyp2d6_strong_inhibitor', 'teratogenic_pregnancy'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'venlafaxine',
    rxCui: '39786',
    fdaGsrsUnii: 'GRZ5RCB1QG',
    displayNameTr: 'Venlafaksin',
    displayNameEn: 'Venlafaxine',
    atcCodes: ['N06AX16'],
    aliases: ['efexor', 'venegis', 'dorex', 'venlafaksin'],
    drugClasses: ['snri', 'serotonergic', 'bleeding_ssri_snri', 'qt_prolonging_possible'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'duloxetine',
    rxCui: '72625',
    fdaGsrsUnii: 'O5TNM5N07U',
    displayNameTr: 'Duloksetin',
    displayNameEn: 'Duloxetine',
    atcCodes: ['N06AX21'],
    aliases: ['cymbalta', 'duxet', 'dulsevia', 'nexetin', 'duloksetin'],
    drugClasses: ['snri', 'serotonergic', 'bleeding_ssri_snri', 'cyp2d6_moderate_inhibitor'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'amitriptyline',
    rxCui: '704',
    fdaGsrsUnii: '1806D8D52K',
    displayNameTr: 'Amitriptilin',
    displayNameEn: 'Amitriptyline',
    atcCodes: ['N06AA09'],
    aliases: ['laroxyl', 'amitriptilin', 'amitriptyline'],
    drugClasses: ['tca', 'serotonergic', 'anticholinergic', 'qt_prolonging_conditional'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'moclobemide',
    rxCui: '30121',
    displayNameTr: 'Moklobemid',
    displayNameEn: 'Moclobemide',
    atcCodes: ['N06AG02'],
    aliases: ['aurorix', 'moklobemid'],
    drugClasses: ['maoi_reversible', 'maoi_activity', 'serotonin_syndrome_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'selegiline',
    rxCui: '9639',
    fdaGsrsUnii: '2K1V7GP655',
    displayNameTr: 'Selegilin',
    displayNameEn: 'Selegiline',
    atcCodes: ['N04BD01'],
    aliases: ['movergan', 'selegilin'],
    drugClasses: ['maoi_b_inhibitor', 'maoi_activity', 'serotonin_syndrome_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'rasagiline',
    rxCui: '134748',
    fdaGsrsUnii: '003N66TS6T',
    displayNameTr: 'Rasajilin',
    displayNameEn: 'Rasagiline',
    atcCodes: ['N04BD02'],
    aliases: ['azilect', 'rasajilin'],
    drugClasses: ['maoi_b_inhibitor', 'maoi_activity', 'serotonin_syndrome_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'haloperidol',
    rxCui: '5093',
    fdaGsrsUnii: 'J6292F8L3D',
    displayNameTr: 'Haloperidol',
    displayNameEn: 'Haloperidol',
    atcCodes: ['N05AD01'],
    aliases: ['norodol', 'haloperidol'],
    drugClasses: ['typical_antipsychotic', 'd2_antagonist', 'qt_prolonging_known'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'lithium',
    rxCui: '6448',
    fdaGsrsUnii: '9FN79X2M3F',
    displayNameTr: 'Lityum',
    displayNameEn: 'Lithium',
    atcCodes: ['N05AN01'],
    aliases: ['lituril', 'lityum', 'lithium carbonate'],
    drugClasses: ['mood_stabilizer', 'narrow_therapeutic_index', 'nmba_potentiator', 'qt_prolonging_possible', 'thiazide_nsaid_acei_toxicity_hard_stop', 'teratogenic_ebstein'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'gabapentin',
    rxCui: '25480',
    fdaGsrsUnii: '6CW7F3G59X',
    displayNameTr: 'Gabapentin',
    displayNameEn: 'Gabapentin',
    atcCodes: ['N02BF01'],
    aliases: ['neurontin', 'gabateva', 'neruda', 'gabapentin'],
    drugClasses: ['gabapentinoid', 'neuropathic_pain', 'respiratory_depression_with_opioid', 'renal_egfr_cutoff_60'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'pregabalin',
    rxCui: '187832',
    fdaGsrsUnii: '55JG375S6M',
    displayNameTr: 'Pregabalin',
    displayNameEn: 'Pregabalin',
    atcCodes: ['N02BF02'],
    aliases: ['lyrica', 'gerica', 'neopres', 'pregabalin'],
    drugClasses: ['gabapentinoid', 'neuropathic_pain', 'respiratory_depression_with_opioid', 'renal_egfr_cutoff_60'],
    isControlledSubstance: true,
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'sumatriptan',
    rxCui: '37418',
    fdaGsrsUnii: '8R78F6L9VO',
    displayNameTr: 'Sumatriptan',
    displayNameEn: 'Sumatriptan',
    atcCodes: ['N02CC01'],
    aliases: ['imigran', 'sumatriptan'],
    drugClasses: ['triptan', 'serotonin_5ht1b_1d_agonist', 'coronary_vasoconstrictor'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'zolmitriptan',
    rxCui: '135775',
    fdaGsrsUnii: '2FS66TH3YW',
    displayNameTr: 'Zolmitriptan',
    displayNameEn: 'Zolmitriptan',
    atcCodes: ['N02CC03'],
    aliases: ['zomig', 'zolmitriptan'],
    drugClasses: ['triptan', 'serotonin_5ht1b_1d_agonist'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'dextromethorphan',
    rxCui: '3289',
    fdaGsrsUnii: '7355X3ROTS',
    displayNameTr: 'Dekstrometorfan',
    displayNameEn: 'Dextromethorphan',
    atcCodes: ['R05DA09'],
    aliases: ['benical', 'tylol hot', 'vicks', 'dekstrometorfan'],
    drugClasses: ['antitussive', 'serotonergic', 'serotonin_syndrome_risk'],
    pediatricHighAlert: false
  },

  // --- 5. IMMUNOSUPPRESSIVE, ANTIGOUT & ONCOLOGY ---
  {
    canonicalKey: 'methotrexate',
    rxCui: '6851',
    fdaGsrsUnii: 'YL5FZ2Y5U1',
    displayNameTr: 'Metotreksat',
    displayNameEn: 'Methotrexate',
    atcCodes: ['L01BA01', 'L04AX03'],
    aliases: ['metotreksat', 'emthexate', 'trexan', 'methotrexate'],
    drugClasses: ['antimetabolite', 'folate_antagonist', 'tmp_smx_nsaid_toxic_synergy_hard_stop', 'teratogenic_pregnancy', 'narrow_therapeutic_index'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'azathioprine',
    rxCui: '1256',
    fdaGsrsUnii: 'MRK240IY2L',
    displayNameTr: 'Azatioprin',
    displayNameEn: 'Azathioprine',
    atcCodes: ['L04AX01'],
    aliases: ['imuran', 'azatioprin', 'azathioprine'],
    drugClasses: ['purine_antagonist', 'immunosuppressive', 'allopurinol_toxic_myelosuppression_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'mercaptopurine',
    rxCui: '103',
    fdaGsrsUnii: 'E7WED276I5',
    displayNameTr: 'Merkaptopürin (6-MP)',
    displayNameEn: 'Mercaptopurine (6-MP)',
    atcCodes: ['L01BB02'],
    aliases: ['puri-nethol', 'merkaptopurin', '6-mp'],
    drugClasses: ['purine_antagonist', 'antineoplastic', 'allopurinol_toxic_myelosuppression_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'allopurinol',
    rxCui: '519',
    fdaGsrsUnii: '63CZ7GJN5I',
    displayNameTr: 'Allopürinol',
    displayNameEn: 'Allopurinol',
    atcCodes: ['M04AA01'],
    aliases: ['allopurinol', 'allopürinol', 'ürikoliz', 'uricid', 'zyloric'],
    drugClasses: ['xanthine_oxidase_inhibitor', 'antigout', 'thiopurine_interaction_hard_stop', 'renal_egfr_cutoff_50'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'febuxostat',
    rxCui: '73689',
    fdaGsrsUnii: '101V0R1N2E',
    displayNameTr: 'Febuksostat',
    displayNameEn: 'Febuxostat',
    atcCodes: ['M04AA03'],
    aliases: ['adenuric', 'febuksostat', 'febuxostat'],
    drugClasses: ['xanthine_oxidase_inhibitor', 'antigout', 'thiopurine_interaction_hard_stop'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'colchicine',
    rxCui: '2683',
    fdaGsrsUnii: 'SML2Y3J35T',
    displayNameTr: 'Kolşisin',
    displayNameEn: 'Colchicine',
    atcCodes: ['M04AC01'],
    aliases: ['kolşisin', 'colchicine', 'kolsin', 'kolposin', 'colchicum-dispert', 'colchicum dispert', 'colchicum'],
    drugClasses: ['antigout', 'cyp3a4_pgp_inhibitor_fatal_toxicity_hard_stop', 'cyp3a4_substrate', 'pgp_substrate', 'narrow_therapeutic_index', 'renal_egfr_cutoff_50'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'methylprednisolone',
    rxCui: '6902',
    fdaGsrsUnii: 'X4W7ZR7023',
    displayNameTr: 'Metilprednizolon',
    displayNameEn: 'Methylprednisolone',
    atcCodes: ['H02AB04'],
    aliases: ['prednol', 'metilprednizolon', 'methylprednisolone'],
    drugClasses: ['systemic_corticosteroid', 'antiinflammatory', 'fluoroquinolone_tendon_rupture_risk'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'dexamethasone',
    rxCui: '3264',
    fdaGsrsUnii: '7S5I7G3JQL',
    displayNameTr: 'Deksametazon',
    displayNameEn: 'Dexamethasone',
    atcCodes: ['H02AB02', 'S01BA01'],
    aliases: ['dekort', 'onadron', 'deksametazon', 'dexamethasone'],
    drugClasses: ['systemic_corticosteroid', 'antiinflammatory', 'fluoroquinolone_tendon_rupture_risk'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'prednisolone',
    rxCui: '8638',
    fdaGsrsUnii: '9PHQ9Y1OLM',
    displayNameTr: 'Prednizolon',
    displayNameEn: 'Prednisolone',
    atcCodes: ['H02AB06'],
    aliases: ['deltacortril', 'prednizolon', 'prednisolone'],
    drugClasses: ['systemic_corticosteroid', 'antiinflammatory', 'fluoroquinolone_tendon_rupture_risk'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'budesonide',
    rxCui: '19831',
    fdaGsrsUnii: 'Q3OKS62Q6X',
    displayNameTr: 'Budezonid',
    displayNameEn: 'Budesonide',
    atcCodes: ['R03BA02', 'A07EA06'],
    aliases: ['pulmicort', 'budesonid', 'budesonide', 'cortair', 'inflacort'],
    drugClasses: ['inhaled_corticosteroid', 'corticosteroid_cyp3a4_cushing_risk', 'antiinflammatory'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'cyclosporine',
    rxCui: '3008',
    fdaGsrsUnii: '83HN0GTJ6D',
    displayNameTr: 'Siklosporin',
    displayNameEn: 'Cyclosporine',
    atcCodes: ['L04AD01', 'S01XA18'],
    aliases: ['sandimmun', 'cylorin', 'siklosporin', 'cyclosporine', 'ciclosporin'],
    drugClasses: ['calcineurin_inhibitor', 'immunosuppressive', 'cyp3a4_substrate', 'pgp_substrate', 'cyp3a4_moderate_inhibitor', 'pgp_strong_inhibitor', 'pgp_inhibitor', 'oatp1b1_inhibitor', 'hyperkalemic', 'nephrotoxic', 'narrow_therapeutic_index'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'tacrolimus',
    rxCui: '42316',
    fdaGsrsUnii: 'WM0HAQ4WNM',
    displayNameTr: 'Takrolimus',
    displayNameEn: 'Tacrolimus',
    atcCodes: ['L04AD02', 'D11AH01'],
    aliases: ['prograf', 'advagraf', 'takrolimus', 'tacrolimus'],
    drugClasses: ['calcineurin_inhibitor', 'immunosuppressive', 'cyp3a4_substrate', 'pgp_substrate', 'qt_prolonging_possible', 'hyperkalemic', 'nephrotoxic', 'narrow_therapeutic_index'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'isotretinoin',
    rxCui: '6064',
    fdaGsrsUnii: 'EH28UP18IF',
    displayNameTr: 'İzotretinoin',
    displayNameEn: 'Isotretinoin',
    atcCodes: ['D10BA01'],
    aliases: ['roaccutane', 'zoretanin', 'aknetrent', 'izotretinoin', 'isotretinoin'],
    drugClasses: ['retinoid', 'acne_treatment', 'teratogenic_pregnancy_category_x_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },

  // --- 6. RESUSCITATION, GI, ELECTROLYTES & METABOLIC ---
  {
    canonicalKey: 'omeprazole',
    rxCui: '7646',
    fdaGsrsUnii: 'KG60484QX9',
    displayNameTr: 'Omeprazol',
    displayNameEn: 'Omeprazole',
    atcCodes: ['A02BC01'],
    aliases: ['losec', 'omeprazid', 'omeprazol', 'demeprazol'],
    drugClasses: ['ppi', 'cyp2c19_weak_inhibitor', 'cyp2c19_inhibitor', 'clopidogrel_inhibitor', 'qt_prolonging_conditional'],
    doseDependentInhibition: {
      enzyme: 'CYP2C19',
      noteTr: 'Malavé (2025, CPT): 20–40 mg/gün dozunda CYP2C19 üzerine genel inhibitör gücü zayıftır (AUCR <2); ancak klopidogrel biyoaktivasyon blokajı kuralı korunur.'
    },
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'esomeprazole',
    rxCui: '283742',
    fdaGsrsUnii: 'N3PA6559FT',
    displayNameTr: 'Esomeprazol',
    displayNameEn: 'Esomeprazole',
    atcCodes: ['A02BC05'],
    aliases: ['nexium', 'esomeprazol', 'esom'],
    drugClasses: ['ppi', 'cyp2c19_weak_inhibitor', 'cyp2c19_inhibitor', 'clopidogrel_inhibitor', 'qt_prolonging_conditional'],
    doseDependentInhibition: {
      enzyme: 'CYP2C19',
      noteTr: 'Malavé (2025, CPT): Esomeprazol genel CYP2C19 substratlarında zayıf inhibitör sınıfındadır; klopidogrel biyoaktivasyon kuralı korunur.'
    },
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'pantoprazole',
    rxCui: '40790',
    fdaGsrsUnii: 'D8TST4O562',
    displayNameTr: 'Pantoprazol',
    displayNameEn: 'Pantoprazole',
    atcCodes: ['A02BC02'],
    aliases: ['pantpas', 'pantactive', 'pantoprazol', 'pulcet'],
    drugClasses: ['ppi', 'clopidogrel_safe_alternative'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ondansetron',
    rxCui: '26225',
    fdaGsrsUnii: '4AF302ESOS',
    displayNameTr: 'Ondansetron',
    displayNameEn: 'Ondansetron',
    atcCodes: ['A04AA01'],
    aliases: ['zofran', 'ondansetron', 'zofer', 'vocheron', 'kemoset'],
    drugClasses: ['5ht3_antagonist', 'antiemetic', 'qt_prolonging_known'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'metoclopramide',
    rxCui: '6915',
    fdaGsrsUnii: 'L4YEB44I46',
    displayNameTr: 'Metoklopramid',
    displayNameEn: 'Metoclopramide',
    atcCodes: ['A03FA01'],
    aliases: ['metpamid', 'metoklopramid', 'primperan'],
    drugClasses: ['d2_antagonist', 'antiemetic', 'prokinetic', 'qt_prolonging_conditional', 'extrapyramidal_risk_pediatric'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'epinephrine',
    rxCui: '3992',
    fdaGsrsUnii: 'YKH834O4BH',
    displayNameTr: 'Epinefrin (Adrenalin)',
    displayNameEn: 'Epinephrine (Adrenaline)',
    atcCodes: ['C01CA24', 'R01AA14', 'R03AK01'],
    aliases: ['adrenalin', 'epinephrine', 'epinefrin'],
    drugClasses: ['vasopressor', 'inotropic', 'sympathomimetic', 'anaphylaxis_first_line'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'salbutamol',
    rxCui: '435',
    fdaGsrsUnii: 'QF8SVZ843E',
    displayNameTr: 'Salbutamol',
    displayNameEn: 'Salbutamol (Albuterol)',
    atcCodes: ['R03AC02', 'R03CC02'],
    aliases: ['ventolin', 'salbutamol', 'albuterol'],
    drugClasses: ['beta2_agonist', 'bronchodilator', 'hypokalemic'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ipratropium',
    rxCui: '7213',
    fdaGsrsUnii: 'GR88G0I6UL',
    displayNameTr: 'İpratropium Bromür',
    displayNameEn: 'Ipratropium Bromide',
    atcCodes: ['R03BB01'],
    aliases: ['atrovent', 'ipratropium'],
    drugClasses: ['anticholinergic', 'bronchodilator'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'calcium_gluconate',
    rxCui: '1908',
    fdaGsrsUnii: 'SQE6VB453K',
    displayNameTr: 'Kalsiyum Glukonat',
    displayNameEn: 'Calcium Gluconate',
    atcCodes: ['A12AA03'],
    aliases: ['kalsiyum glukonat', 'calcium gluconate'],
    drugClasses: ['calcium_salt', 'electrolyte', 'ceftriaxone_neonatal_incompatible_hard_stop'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'calcium_chloride',
    rxCui: '1901',
    fdaGsrsUnii: 'M4I0D6VV5M',
    displayNameTr: 'Kalsiyum Klorür',
    displayNameEn: 'Calcium Chloride',
    atcCodes: ['A12AA07', 'B05XA07'],
    aliases: ['kalsiyum klorur', 'calcium chloride'],
    drugClasses: ['calcium_salt', 'electrolyte', 'ceftriaxone_neonatal_incompatible_hard_stop'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'potassium_chloride',
    rxCui: '8591',
    fdaGsrsUnii: '660YQ98I10',
    displayNameTr: 'Potasyum Klorür',
    displayNameEn: 'Potassium Chloride',
    atcCodes: ['A12BA01', 'B05XA01'],
    aliases: ['potasyum klorur', 'potassium chloride', 'k-contin', 'kardiyolit', 'kalinor', 'kcl', 'potasyum sitrat', 'potassium citrate', 'potasyum glukonat', 'potassium gluconate', 'potasyum takviyesi', 'potassium supplement'],
    drugClasses: ['potassium_salt', 'electrolyte', 'potassium_sparing_diuretic_synergy_hard_stop'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'ringer_lactate',
    rxCui: '1008377',
    displayNameTr: 'Ringer Laktat',
    displayNameEn: 'Lactated Ringer Solution',
    atcCodes: ['B05BB01'],
    aliases: ['ringer laktat', 'lactated ringer', 'hartmann', 'ringer'],
    drugClasses: ['iv_fluid', 'calcium_containing_solution', 'ceftriaxone_neonatal_incompatible_hard_stop'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'metformin',
    rxCui: '6809',
    fdaGsrsUnii: '9100L32L2N',
    displayNameTr: 'Metformin',
    displayNameEn: 'Metformin',
    atcCodes: ['A10BA02'],
    aliases: ['glukofen', 'glucophage', 'diaformin', 'matofin', 'glifor', 'metformin'],
    drugClasses: ['biguanide', 'antidiabetic', 'lactic_acidosis_risk', 'renal_egfr_cutoff_30'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'oral_rehydration_salts',
    rxCui: '1007563',
    displayNameTr: 'Oral Rehidrasyon Sıvısı (ORS)',
    displayNameEn: 'Oral Rehydration Salts',
    atcCodes: ['A07CA'],
    aliases: ['ors', 'ge-oral', 'oral rehidrasyon', 'rehidrasyon'],
    drugClasses: ['oral_electrolyte', 'rehydration'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'zinc_sulfate',
    rxCui: '39954',
    fdaGsrsUnii: '89DS0H96TB',
    displayNameTr: 'Çinko Sülfat',
    displayNameEn: 'Zinc Sulfate',
    atcCodes: ['A12CB01'],
    aliases: ['zinco', 'cinko sulfat', 'cinko sulfit', 'zinc sulfate', 'cinko'],
    drugClasses: ['trace_element', 'mineral_supplement'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'methylene_blue',
    rxCui: '6878',
    fdaGsrsUnii: 'T42P99266K',
    displayNameTr: 'Metilen Mavisi (Methylthioninium)',
    displayNameEn: 'Methylene Blue',
    atcCodes: ['V03AB17'],
    aliases: ['metilen mavisi', 'methylene blue'],
    drugClasses: ['antidote', 'maoi_activity', 'serotonin_syndrome_hard_stop'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'isosorbide_mononitrate',
    rxCui: '28004',
    fdaGsrsUnii: 'LX1OH63030',
    displayNameTr: 'İzosorbid Mononitrat',
    displayNameEn: 'Isosorbide Mononitrate',
    atcCodes: ['C01DA14'],
    aliases: ['monodur', 'monoket', 'isomonit', 'izosorbid mononitrat', 'isosorbide mononitrate', 'monodur durules'],
    drugClasses: ['nitrate', 'vasodilator', 'antianginal', 'pde5_synergy_hypotension_hard_stop'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'acitretin',
    rxCui: '16818',
    fdaGsrsUnii: 'LCH760E9T7',
    displayNameTr: 'Asitretin',
    displayNameEn: 'Acitretin',
    atcCodes: ['D05BB02'],
    aliases: ['neotigason', 'asitretin', 'acitretin'],
    drugClasses: ['retinoid', 'teratogenic_pregnancy', 'teratogenic_pregnancy_category_x_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'iodinated_contrast',
    rxCui: '5956',
    displayNameTr: 'İyotlu Kontrast Madde (İKM)',
    displayNameEn: 'Iodinated Radiocontrast Agent',
    atcCodes: ['V08AB'],
    aliases: ['iyotlu kontrast', 'opak madde', 'kontrast madde', 'omnipaque', 'visipaque', 'ultravist', 'iopamidol', 'iohexol', 'iodixanol', 'ikm'],
    drugClasses: ['contrast_media', 'radiopaque', 'metformin_contrast_lactic_acidosis_risk'],
    pediatricHighAlert: false
  },

  // --- 7. ANESTHESIA, ICU SEDATIVES & NEUROMUSCULAR BLOCKERS (FAZ 1) ---
  {
    canonicalKey: 'propofol',
    rxCui: '8782',
    fdaGsrsUnii: 'YI7VU623SF',
    displayNameTr: 'Propofol',
    displayNameEn: 'Propofol',
    atcCodes: ['N01AX10'],
    aliases: ['propofol', 'propofol-pf', 'propofol-lipuro', 'pofol', 'diprivan', 'propofol fresenius'],
    drugClasses: ['iv_anesthetic', 'general_anesthetic', 'cns_depressant_anesthetic', 'hemodynamic_cardiodepressant', 'respiratory_depressant', 'pediatric_pris_under_16'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'etomidate',
    rxCui: '4177',
    fdaGsrsUnii: 'Z22628B598',
    displayNameTr: 'Etomidat',
    displayNameEn: 'Etomidate',
    atcCodes: ['N01AX07'],
    aliases: ['etomidat', 'etomidate', 'etomidate-lipuro', 'hypnomidate'],
    drugClasses: ['iv_anesthetic', 'general_anesthetic', 'cns_depressant_anesthetic', 'respiratory_depressant'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'thiopental',
    rxCui: '10493',
    displayNameTr: 'Tiyopental Sodyum',
    displayNameEn: 'Thiopental',
    atcCodes: ['N01AF03'],
    aliases: ['tiyopental', 'thiopental', 'pental', 'pentothal'],
    drugClasses: ['iv_anesthetic', 'barbiturate', 'general_anesthetic', 'cns_depressant_anesthetic', 'hemodynamic_cardiodepressant', 'respiratory_depressant'],
    isControlledSubstance: true,
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'dexmedetomidine',
    rxCui: '48937',
    fdaGsrsUnii: '67VB76HONO',
    displayNameTr: 'Deksmedetomidin',
    displayNameEn: 'Dexmedetomidine',
    atcCodes: ['N05CM18'],
    aliases: ['deksmedetomidin', 'dexmedetomidine', 'precedex', 'dexdor', 'sedodomi'],
    drugClasses: ['alpha2_agonist_sedative', 'cns_depressant_anesthetic', 'bradycardia_agent', 'hemodynamic_cardiodepressant'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'sevoflurane',
    rxCui: '36453',
    fdaGsrsUnii: '38LVP0K73A',
    displayNameTr: 'Sevofluran',
    displayNameEn: 'Sevoflurane',
    atcCodes: ['N01AB08'],
    aliases: ['sevofluran', 'sevoflurane', 'sevorane', 'sojourn'],
    drugClasses: ['inhaled_anesthetic', 'general_anesthetic', 'cns_depressant_anesthetic', 'nmba_potentiator', 'nmba_potentiator_inhaled', 'qt_prolonging_known'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'isoflurane',
    rxCui: '6026',
    fdaGsrsUnii: 'CYS9AKD70P',
    displayNameTr: 'İzofluran',
    displayNameEn: 'Isoflurane',
    atcCodes: ['N01AB06'],
    aliases: ['izofluran', 'isoflurane', 'forane', 'isoran'],
    drugClasses: ['inhaled_anesthetic', 'general_anesthetic', 'cns_depressant_anesthetic', 'nmba_potentiator', 'nmba_potentiator_inhaled'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'desflurane',
    rxCui: '27340',
    fdaGsrsUnii: 'CRS35BZ94Q',
    displayNameTr: 'Desfluran',
    displayNameEn: 'Desflurane',
    atcCodes: ['N01AB07'],
    aliases: ['desfluran', 'desflurane', 'suprane'],
    drugClasses: ['inhaled_anesthetic', 'general_anesthetic', 'cns_depressant_anesthetic', 'nmba_potentiator', 'nmba_potentiator_inhaled'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'rocuronium',
    rxCui: '68139',
    fdaGsrsUnii: 'WRE554RFEZ',
    displayNameTr: 'Roküronyum Bromür',
    displayNameEn: 'Rocuronium',
    atcCodes: ['M03AC09'],
    aliases: ['rokuronyum', 'roküronyum', 'rocuronium', 'esmeron', 'muscobloc', 'myocron'],
    drugClasses: ['nmba_nondepolarizing', 'neuromuscular_blocker'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'vecuronium',
    rxCui: '71535',
    fdaGsrsUnii: '5438723848',
    displayNameTr: 'Veküronyum Bromür',
    displayNameEn: 'Vecuronium',
    atcCodes: ['M03AC03'],
    aliases: ['vekuronyum', 'veküronyum', 'vecuronium', 'norcuron', 'bloker'],
    drugClasses: ['nmba_nondepolarizing', 'neuromuscular_blocker'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'atracurium',
    rxCui: '1218',
    fdaGsrsUnii: '2GQ1IRY63P',
    displayNameTr: 'Atraküryum Besilat',
    displayNameEn: 'Atracurium',
    atcCodes: ['M03AC04'],
    aliases: ['atrakuryum', 'atraküryum', 'atracurium', 'tracrium', 'dematrac'],
    drugClasses: ['nmba_nondepolarizing', 'neuromuscular_blocker'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'cisatracurium',
    rxCui: '319864',
    fdaGsrsUnii: 'QX62KLI41N',
    displayNameTr: 'Sisatraküryum',
    displayNameEn: 'Cisatracurium',
    atcCodes: ['M03AC11'],
    aliases: ['sisatrakuryum', 'sisatraküryum', 'cisatracurium', 'nimbex'],
    drugClasses: ['nmba_nondepolarizing', 'neuromuscular_blocker'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'succinylcholine',
    rxCui: '10154',
    fdaGsrsUnii: 'J2R869A8YF',
    displayNameTr: 'Süksinilkolin (Süksametonyum)',
    displayNameEn: 'Succinylcholine',
    atcCodes: ['M03AB01'],
    aliases: ['suksinilkolin', 'süksinilkolin', 'suksametonyum', 'succinylcholine', 'suxamethonium', 'lysthenon'],
    drugClasses: ['nmba_depolarizing', 'neuromuscular_blocker', 'hyperkalemic'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'sugammadex',
    rxCui: '1726988',
    fdaGsrsUnii: '361LPM2T56',
    displayNameTr: 'Sugammadeks',
    displayNameEn: 'Sugammadex',
    atcCodes: ['V03AB35'],
    aliases: ['sugammadeks', 'sugammadex', 'bridion'],
    drugClasses: ['nmba_reversal', 'renal_egfr_cutoff_30'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'neostigmine',
    rxCui: '7315',
    fdaGsrsUnii: '3982TWQ96G',
    displayNameTr: 'Neostigmin',
    displayNameEn: 'Neostigmine',
    atcCodes: ['N07AA01'],
    aliases: ['neostigmin', 'neostigmine', 'prostigmin'],
    drugClasses: ['nmba_reversal', 'cholinesterase_inhibitor', 'bradycardia_agent'],
    pediatricHighAlert: false
  },

  // --- 8. BETA-BLOCKERS & BRADYCARDIC AGENTS (FAZ 1) ---
  {
    canonicalKey: 'metoprolol',
    rxCui: '6918',
    fdaGsrsUnii: 'GEB06NHM23',
    displayNameTr: 'Metoprolol',
    displayNameEn: 'Metoprolol',
    atcCodes: ['C07AB02'],
    aliases: ['metoprolol', 'beloc', 'beloc zok', 'beloc durules', 'problok', 'sanor', 'lopresor', 'metoprolol tartarat', 'metoprolol suksinat'],
    drugClasses: ['beta_blocker', 'bradycardia_agent', 'cyp2d6_substrate'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'propranolol',
    rxCui: '8787',
    fdaGsrsUnii: '9Y8NXQ24VQ',
    displayNameTr: 'Propranolol',
    displayNameEn: 'Propranolol',
    atcCodes: ['C07AA05'],
    aliases: ['propranolol', 'dideral', 'inderal'],
    drugClasses: ['beta_blocker', 'beta_blocker_nonselective', 'bradycardia_agent', 'cyp1a2_substrate', 'cyp2d6_substrate'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'bisoprolol',
    rxCui: '19484',
    fdaGsrsUnii: 'Y41JS2NL6U',
    displayNameTr: 'Bisoprolol',
    displayNameEn: 'Bisoprolol',
    atcCodes: ['C07AB07'],
    aliases: ['bisoprolol', 'concor', 'soprano', 'soprol'],
    drugClasses: ['beta_blocker', 'bradycardia_agent'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'carvedilol',
    rxCui: '20352',
    fdaGsrsUnii: '0K47UL67F2',
    displayNameTr: 'Karvedilol',
    displayNameEn: 'Carvedilol',
    atcCodes: ['C07AG02'],
    aliases: ['karvedilol', 'carvedilol', 'dilatrend', 'coronis', 'kinetra'],
    drugClasses: ['beta_blocker', 'bradycardia_agent', 'cyp2d6_substrate', 'pgp_inhibitor'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'nebivolol',
    rxCui: '31555',
    fdaGsrsUnii: '030Y90569U',
    displayNameTr: 'Nebivolol',
    displayNameEn: 'Nebivolol',
    atcCodes: ['C07AB12'],
    aliases: ['nebivolol', 'vasoxen', 'nexivol', 'nebilet'],
    drugClasses: ['beta_blocker', 'bradycardia_agent', 'cyp2d6_substrate'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'esmolol',
    rxCui: '49737',
    fdaGsrsUnii: 'MDY902UXSR',
    displayNameTr: 'Esmolol',
    displayNameEn: 'Esmolol',
    atcCodes: ['C07AB09'],
    aliases: ['esmolol', 'brevibloc', 'esmocard'],
    drugClasses: ['beta_blocker', 'bradycardia_agent', 'hemodynamic_cardiodepressant'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'atenolol',
    rxCui: '1202',
    fdaGsrsUnii: '50VV3VW0TI',
    displayNameTr: 'Atenolol',
    displayNameEn: 'Atenolol',
    atcCodes: ['C07AB03'],
    aliases: ['atenolol', 'tensinor', 'nortan'],
    drugClasses: ['beta_blocker', 'bradycardia_agent'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ivabradine',
    rxCui: '1649480',
    fdaGsrsUnii: '3H48L0LPZQ',
    displayNameTr: 'İvabradin',
    displayNameEn: 'Ivabradine',
    atcCodes: ['C01EB17'],
    aliases: ['ivabradin', 'ivabradine', 'coralan', 'procoralan'],
    drugClasses: ['bradycardia_agent', 'cyp3a4_substrate', 'qt_prolonging_conditional'],
    pediatricHighAlert: false
  },

  // --- 9. QT PROLONGING, ANTIARRHYTHMICS & ANTIPSYCHOTICS (FAZ 1) ---
  {
    canonicalKey: 'domperidone',
    rxCui: '3626',
    fdaGsrsUnii: '5587267Z69',
    displayNameTr: 'Domperidon',
    displayNameEn: 'Domperidone',
    atcCodes: ['A03FA03'],
    aliases: ['domperidon', 'domperidone', 'motilium', 'duel'],
    drugClasses: ['prokinetic', 'antiemetic', 'qt_prolonging_known', 'cyp3a4_substrate'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'chlorpromazine',
    rxCui: '2403',
    fdaGsrsUnii: 'U42B7VYA4P',
    displayNameTr: 'Klorpromazin',
    displayNameEn: 'Chlorpromazine',
    atcCodes: ['N05AA01'],
    aliases: ['klorpromazin', 'chlorpromazine', 'largactil'],
    drugClasses: ['typical_antipsychotic', 'qt_prolonging_known', 'anticholinergic'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'quetiapine',
    rxCui: '51272',
    fdaGsrsUnii: 'BGL0JSY5SI',
    displayNameTr: 'Ketiapin',
    displayNameEn: 'Quetiapine',
    atcCodes: ['N05AH04'],
    aliases: ['ketiapin', 'quetiapine', 'seroquel', 'cedrina', 'gyrex', 'ketya'],
    drugClasses: ['atypical_antipsychotic', 'qt_prolonging_conditional', 'cyp3a4_substrate'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'olanzapine',
    rxCui: '61381',
    fdaGsrsUnii: 'N7U69T4SZR',
    displayNameTr: 'Olanzapin',
    displayNameEn: 'Olanzapine',
    atcCodes: ['N05AH03'],
    aliases: ['olanzapin', 'olanzapine', 'zyprexa', 'rexapin', 'oferta', 'ozaprin'],
    drugClasses: ['atypical_antipsychotic', 'qt_prolonging_conditional', 'cyp1a2_substrate'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'risperidone',
    rxCui: '35636',
    fdaGsrsUnii: 'L6UH7ZF8HC',
    displayNameTr: 'Risperidon',
    displayNameEn: 'Risperidone',
    atcCodes: ['N05AX08'],
    aliases: ['risperidon', 'risperidone', 'risperdal', 'rixper', 'rispeks'],
    drugClasses: ['atypical_antipsychotic', 'qt_prolonging_conditional', 'cyp2d6_substrate'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ziprasidone',
    rxCui: '115698',
    fdaGsrsUnii: '6UKA5VEJ6X',
    displayNameTr: 'Ziprasidon',
    displayNameEn: 'Ziprasidone',
    atcCodes: ['N05AE04'],
    aliases: ['ziprasidon', 'ziprasidone', 'zeldox'],
    drugClasses: ['atypical_antipsychotic', 'qt_prolonging_known'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'pimozide',
    rxCui: '8331',
    fdaGsrsUnii: '1HIZ4DL86F',
    displayNameTr: 'Pimozid',
    displayNameEn: 'Pimozide',
    atcCodes: ['N05AG02'],
    aliases: ['pimozid', 'pimozide', 'norofren', 'orap'],
    drugClasses: ['typical_antipsychotic', 'qt_prolonging_known', 'cyp3a4_substrate', 'cyp2d6_substrate', 'onc_pimozide'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'hydroxyzine',
    rxCui: '5553',
    fdaGsrsUnii: '30S50YM8OG',
    displayNameTr: 'Hidroksizin',
    displayNameEn: 'Hydroxyzine',
    atcCodes: ['N05BB01'],
    aliases: ['hidroksizin', 'hydroxyzine', 'atarax', 'hidrax'],
    drugClasses: ['antihistamine', 'sedative', 'anticholinergic', 'qt_prolonging_conditional'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'trazodone',
    rxCui: '10737',
    fdaGsrsUnii: 'YBK48BXK30',
    displayNameTr: 'Trazodon',
    displayNameEn: 'Trazodone',
    atcCodes: ['N06AX05'],
    aliases: ['trazodon', 'trazodone', 'desyrel'],
    drugClasses: ['serotonergic', 'sedative', 'cyp3a4_substrate', 'qt_prolonging_conditional'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'flecainide',
    rxCui: '4441',
    fdaGsrsUnii: 'K94FTS1806',
    displayNameTr: 'Flekainid',
    displayNameEn: 'Flecainide',
    atcCodes: ['C01BC04'],
    aliases: ['flekainid', 'flecainide', 'tambocor'],
    drugClasses: ['antiarrhythmic_class_1c', 'qt_prolonging_known', 'cyp2d6_substrate', 'narrow_therapeutic_index'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'propafenone',
    rxCui: '8754',
    fdaGsrsUnii: '68IQX3T69U',
    displayNameTr: 'Propafenon',
    displayNameEn: 'Propafenone',
    atcCodes: ['C01BC03'],
    aliases: ['propafenon', 'propafenone', 'rytmonorm'],
    drugClasses: ['antiarrhythmic_class_1c', 'bradycardia_agent', 'cyp2d6_substrate', 'cyp3a4_substrate', 'narrow_therapeutic_index'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'procainamide',
    rxCui: '8700',
    fdaGsrsUnii: 'L39WTC366D',
    displayNameTr: 'Prokainamid',
    displayNameEn: 'Procainamide',
    atcCodes: ['C01BA02'],
    aliases: ['prokainamid', 'procainamide', 'pronestyl'],
    drugClasses: ['antiarrhythmic_class_1a', 'qt_prolonging_known', 'nmba_potentiator'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'quinidine',
    rxCui: '9068',
    fdaGsrsUnii: 'ITX08688JL',
    displayNameTr: 'Kinidin',
    displayNameEn: 'Quinidine',
    atcCodes: ['C01BA01'],
    aliases: ['kinidin', 'quinidine'],
    drugClasses: ['antiarrhythmic_class_1a', 'qt_prolonging_known', 'nmba_potentiator', 'cyp2d6_strong_inhibitor', 'pgp_inhibitor'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'methadone',
    rxCui: '6813',
    fdaGsrsUnii: 'UC6VBE7V1Z',
    displayNameTr: 'Metadon',
    displayNameEn: 'Methadone',
    atcCodes: ['N07BC02'],
    aliases: ['metadon', 'methadone'],
    drugClasses: ['opioid_analgesic', 'serotonergic_opioid', 'respiratory_depressant', 'qt_prolonging_known', 'cyp3a4_substrate', 'cyp2b6_substrate'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'chloroquine',
    rxCui: '2393',
    fdaGsrsUnii: '886U3H6UFF',
    displayNameTr: 'Klorokin',
    displayNameEn: 'Chloroquine',
    atcCodes: ['P01BA01'],
    aliases: ['klorokin', 'chloroquine'],
    drugClasses: ['antimalarial', 'qt_prolonging_known'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'hydroxychloroquine',
    rxCui: '5521',
    fdaGsrsUnii: '4QWG6N8QKH',
    displayNameTr: 'Hidroksiklorokin',
    displayNameEn: 'Hydroxychloroquine',
    atcCodes: ['P01BA02'],
    aliases: ['hidroksiklorokin', 'hydroxychloroquine', 'plaquenil', 'quensyl'],
    drugClasses: ['antimalarial', 'dmard', 'qt_prolonging_known'],
    pediatricHighAlert: false
  },

  // --- 10. NMBA POTENTIATORS, MULTI-CYP, PRODRUG, NTI, ONC-15 & BLEEDING (FAZ 1) ---
  {
    canonicalKey: 'amikacin',
    rxCui: '641',
    fdaGsrsUnii: '84319SGC3C',
    displayNameTr: 'Amikasin',
    displayNameEn: 'Amikacin',
    atcCodes: ['J01GB06'],
    aliases: ['amikasin', 'amikacin', 'amikozit', 'amiketem', 'mikasin'],
    drugClasses: ['aminoglycoside', 'antibacterial', 'nephrotoxic', 'ototoxic', 'narrow_therapeutic_index', 'nmba_potentiator'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'tobramycin',
    rxCui: '10627',
    fdaGsrsUnii: 'VZ8RRZ51VK',
    displayNameTr: 'Tobramisin',
    displayNameEn: 'Tobramycin',
    atcCodes: ['J01GB01', 'S01AA12'],
    aliases: ['tobramisin', 'tobramycin', 'tobrex', 'tobrased', 'bramitob'],
    drugClasses: ['aminoglycoside', 'antibacterial', 'nephrotoxic', 'ototoxic', 'nmba_potentiator'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'clindamycin',
    rxCui: '2582',
    fdaGsrsUnii: '3U02EL437C',
    displayNameTr: 'Klindamisin',
    displayNameEn: 'Clindamycin',
    atcCodes: ['J01FF01'],
    aliases: ['klindamisin', 'clindamycin', 'klindan', 'cleocin', 'klindaver', 'klinoksin'],
    drugClasses: ['lincosamide', 'antibacterial', 'nmba_potentiator'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'colistin',
    rxCui: '2709',
    fdaGsrsUnii: 'Z67X93HJG1',
    displayNameTr: 'Kolistin (Kolistimetat)',
    displayNameEn: 'Colistin',
    atcCodes: ['J01XB01'],
    aliases: ['kolistin', 'kolistimetat', 'colistin', 'colimycin', 'colis'],
    drugClasses: ['polymyxin', 'antibacterial', 'nephrotoxic', 'nmba_potentiator'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'polymyxin_b',
    rxCui: '8536',
    fdaGsrsUnii: 'J2VZ07J96K',
    displayNameTr: 'Polimiksin B',
    displayNameEn: 'Polymyxin B',
    atcCodes: ['J01XB02'],
    aliases: ['polimiksin b', 'polymyxin b'],
    drugClasses: ['polymyxin', 'antibacterial', 'nephrotoxic', 'nmba_potentiator'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'magnesium_sulfate',
    rxCui: '6585',
    fdaGsrsUnii: 'DE08037SAB',
    displayNameTr: 'Magnezyum Sülfat',
    displayNameEn: 'Magnesium Sulfate',
    atcCodes: ['B05XA05'],
    aliases: ['magnezyum sulfat', 'magnezyum sülfat', 'magnesium sulfate', 'mgso4'],
    drugClasses: ['electrolyte', 'nmba_potentiator'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'lidocaine',
    rxCui: '6387',
    fdaGsrsUnii: '98PI200987',
    displayNameTr: 'Lidokain',
    displayNameEn: 'Lidocaine',
    atcCodes: ['N01BB02', 'C01BB01'],
    aliases: ['lidokain', 'lidocaine', 'aritmal', 'jetokain', 'xylocaine'],
    drugClasses: ['local_anesthetic', 'antiarrhythmic_class_1b', 'nmba_potentiator', 'cyp1a2_substrate', 'cyp3a4_substrate'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'bupivacaine',
    rxCui: '1815',
    fdaGsrsUnii: 'Y8335394RO',
    displayNameTr: 'Bupivakain',
    displayNameEn: 'Bupivacaine',
    atcCodes: ['N01BB01'],
    aliases: ['bupivakain', 'bupivacaine', 'marcaine', 'bustesin'],
    drugClasses: ['local_anesthetic', 'nmba_potentiator'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'tamoxifen',
    rxCui: '10324',
    fdaGsrsUnii: '094ZI81Y45',
    displayNameTr: 'Tamoksifen',
    displayNameEn: 'Tamoxifen',
    atcCodes: ['L02BA01'],
    aliases: ['tamoksifen', 'tamoxifen', 'nolvadex', 'tamoxifen-teva'],
    drugClasses: ['antineoplastic', 'serm', 'cyp2d6_prodrug', 'qt_prolonging_possible'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'repaglinide',
    rxCui: '73044',
    fdaGsrsUnii: '668Z8C33LU',
    displayNameTr: 'Repaglinid',
    displayNameEn: 'Repaglinide',
    atcCodes: ['A10BX02'],
    aliases: ['repaglinid', 'repaglinide', 'novonorm', 'diafree'],
    drugClasses: ['antidiabetic', 'meglitinide', 'cyp2c8_substrate', 'cyp3a4_substrate'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'gemfibrozil',
    rxCui: '4719',
    fdaGsrsUnii: 'Q8X02027X3',
    displayNameTr: 'Gemfibrozil',
    displayNameEn: 'Gemfibrozil',
    atcCodes: ['C10AB04'],
    aliases: ['gemfibrozil', 'lopid', 'lopizil'],
    drugClasses: ['fibrate', 'cyp2c8_strong_inhibitor', 'oatp1b1_inhibitor', 'pediatric_unestablished'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'theophylline',
    rxCui: '10438',
    fdaGsrsUnii: 'C137DTR5RG',
    displayNameTr: 'Teofilin',
    displayNameEn: 'Theophylline',
    atcCodes: ['R03DA04'],
    aliases: ['teofilin', 'theophylline', 'teokap', 'theo-dur', 'talotren'],
    drugClasses: ['xanthine_bronchodilator', 'cyp1a2_substrate', 'narrow_therapeutic_index'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'clozapine',
    rxCui: '2626',
    fdaGsrsUnii: 'J60AR2IKIC',
    displayNameTr: 'Klozapin',
    displayNameEn: 'Clozapine',
    atcCodes: ['N05AH02'],
    aliases: ['klozapin', 'clozapine', 'leponex', 'clonex'],
    drugClasses: ['atypical_antipsychotic', 'cyp1a2_substrate', 'cyp3a4_substrate', 'narrow_therapeutic_index', 'qt_prolonging_possible'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'fluvoxamine',
    rxCui: '42355',
    fdaGsrsUnii: 'O4L1XPO44W',
    displayNameTr: 'Fluvoksamin',
    displayNameEn: 'Fluvoxamine',
    atcCodes: ['N06AB08'],
    aliases: ['fluvoksamin', 'fluvoxamine', 'faverin'],
    drugClasses: ['ssri', 'serotonergic', 'bleeding_ssri_snri', 'cyp1a2_strong_inhibitor', 'cyp2c19_strong_inhibitor', 'qt_prolonging_conditional'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'bupropion',
    rxCui: '42347',
    fdaGsrsUnii: '01ZG3TPX31',
    displayNameTr: 'Bupropion',
    displayNameEn: 'Bupropion',
    atcCodes: ['N06AX12'],
    aliases: ['bupropion', 'wellbutrin', 'zyban'],
    drugClasses: ['antidepressant', 'cyp2d6_strong_inhibitor', 'seizure_threshold_lowering'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'irinotecan',
    rxCui: '51499',
    fdaGsrsUnii: '7673326042',
    displayNameTr: 'İrinotekan',
    displayNameEn: 'Irinotecan',
    atcCodes: ['L01CE02'],
    aliases: ['irinotekan', 'irinotecan', 'campto', 'irino'],
    drugClasses: ['antineoplastic', 'cyp3a4_substrate', 'onc_irinotecan'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'ramelteon',
    rxCui: '596205',
    fdaGsrsUnii: '901AS54I69',
    displayNameTr: 'Ramelteon',
    displayNameEn: 'Ramelteon',
    atcCodes: ['N05CH02'],
    aliases: ['ramelteon', 'rozerem'],
    drugClasses: ['sedative', 'cyp1a2_substrate', 'onc_ramelteon'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'tizanidine',
    rxCui: '57258',
    fdaGsrsUnii: '6AI06C00GW',
    displayNameTr: 'Tizanidin',
    displayNameEn: 'Tizanidine',
    atcCodes: ['M03BX02'],
    aliases: ['tizanidin', 'tizanidine', 'sirdalud'],
    drugClasses: ['muscle_relaxant', 'cyp1a2_substrate', 'onc_tizanidine'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'ergotamine',
    rxCui: '4025',
    fdaGsrsUnii: 'PR834Q503T',
    displayNameTr: 'Ergotamin',
    displayNameEn: 'Ergotamine',
    atcCodes: ['N02CA02', 'N02CA52'],
    aliases: ['ergotamin', 'ergotamine', 'cafergot', 'avmigran'],
    drugClasses: ['ergot_alkaloid', 'cyp3a4_substrate', 'onc_ergot'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'tranylcypromine',
    rxCui: '10734',
    fdaGsrsUnii: '3E3V44J4Z9',
    displayNameTr: 'Tranilsipromin',
    displayNameEn: 'Tranylcypromine',
    atcCodes: ['N06AF04'],
    aliases: ['tranilsipromin', 'tranylcypromine', 'parnate'],
    drugClasses: ['maoi_irreversible', 'maoi_activity', 'serotonin_syndrome_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'phenelzine',
    rxCui: '8123',
    fdaGsrsUnii: 'O408N561GF',
    displayNameTr: 'Fenelzin',
    displayNameEn: 'Phenelzine',
    atcCodes: ['N06AF03'],
    aliases: ['fenelzin', 'phenelzine', 'nardil'],
    drugClasses: ['maoi_irreversible', 'maoi_activity', 'serotonin_syndrome_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'meperidine',
    rxCui: '6754',
    fdaGsrsUnii: '9E338QE28F',
    displayNameTr: 'Meperidin (Petidin)',
    displayNameEn: 'Meperidine (Pethidine)',
    atcCodes: ['N02AB02'],
    aliases: ['meperidin', 'petidin', 'meperidine', 'pethidine', 'aldolan', 'petholan'],
    drugClasses: ['opioid_analgesic', 'serotonergic_opioid', 'respiratory_depressant'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'aspirin',
    rxCui: '1191',
    fdaGsrsUnii: 'R16CO5Y76E',
    displayNameTr: 'Asetilsalisilik Asit (Aspirin)',
    displayNameEn: 'Aspirin',
    atcCodes: ['B01AC06', 'N02BA01'],
    aliases: ['aspirin', 'asetilsalisilik asit', 'coraspin', 'ecopirin', 'dispril'],
    drugClasses: ['antiplatelet', 'bleeding_antiplatelet', 'salicylate'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'ticagrelor',
    rxCui: '1116632',
    fdaGsrsUnii: 'GLH0314RVC',
    displayNameTr: 'Tikagrelor',
    displayNameEn: 'Ticagrelor',
    atcCodes: ['B01AC24'],
    aliases: ['tikagrelor', 'ticagrelor', 'brilinta', 'brilique'],
    drugClasses: ['p2y12_inhibitor', 'antiplatelet', 'bleeding_antiplatelet', 'cyp3a4_substrate'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'prasugrel',
    rxCui: '613391',
    fdaGsrsUnii: '34K66TBT99',
    displayNameTr: 'Prasugrel',
    displayNameEn: 'Prasugrel',
    atcCodes: ['B01AC22'],
    aliases: ['prasugrel', 'effient', 'efient'],
    drugClasses: ['p2y12_inhibitor', 'antiplatelet', 'bleeding_antiplatelet'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'edoxaban',
    rxCui: '1599538',
    fdaGsrsUnii: 'NDU3J18APO',
    displayNameTr: 'Edoksaban',
    displayNameEn: 'Edoxaban',
    atcCodes: ['B01AF03'],
    aliases: ['edoksaban', 'edoxaban', 'lixiana'],
    drugClasses: ['doac', 'factor_xa_inhibitor', 'anticoagulant', 'bleeding_anticoagulant', 'pgp_substrate', 'cockcroft_gault_mandatory'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'alprazolam',
    rxCui: '596',
    fdaGsrsUnii: 'YU55MQ3IZY',
    displayNameTr: 'Alprazolam',
    displayNameEn: 'Alprazolam',
    atcCodes: ['N05BA12'],
    aliases: ['alprazolam', 'xanax', 'ansiox'],
    drugClasses: ['benzodiazepine', 'sedative', 'cns_depressant_bzd', 'respiratory_depressant', 'cyp3a4_substrate'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'zolpidem',
    rxCui: '39993',
    fdaGsrsUnii: '7K383OQI23',
    displayNameTr: 'Zolpidem',
    displayNameEn: 'Zolpidem',
    atcCodes: ['N05CF02'],
    aliases: ['zolpidem', 'stilnox'],
    drugClasses: ['sedative', 'z_drug', 'respiratory_depressant', 'cyp3a4_substrate'],
    isControlledSubstance: true,
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'oxycodone',
    rxCui: '7804',
    fdaGsrsUnii: 'CD35PMG570',
    displayNameTr: 'Oksikodon',
    displayNameEn: 'Oxycodone',
    atcCodes: ['N02AA05'],
    aliases: ['oksikodon', 'oxycodone', 'oxopane', 'oxycontin'],
    drugClasses: ['opioid_analgesic', 'respiratory_depressant', 'cyp3a4_substrate', 'cyp2d6_substrate'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'fluticasone',
    rxCui: '41126',
    fdaGsrsUnii: 'CUT2W21N7U',
    displayNameTr: 'Flutikazon',
    displayNameEn: 'Fluticasone',
    atcCodes: ['R03BA05', 'R01AD08'],
    aliases: ['flutikazon', 'fluticasone', 'flixotide', 'seretide', 'flixonase', 'avamys'],
    drugClasses: ['inhaled_corticosteroid', 'corticosteroid_cyp3a4_cushing_risk', 'cyp3a4_substrate'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'triamcinolone',
    rxCui: '10759',
    fdaGsrsUnii: '1ZK20VI6TY',
    displayNameTr: 'Triamsinolon',
    displayNameEn: 'Triamcinolone',
    atcCodes: ['H02AB08', 'R01AD11'],
    aliases: ['triamsinolon', 'triamcinolone', 'kenacort', 'sinakort'],
    drugClasses: ['systemic_corticosteroid', 'corticosteroid_cyp3a4_cushing_risk', 'cyp3a4_substrate'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'rimegepant',
    rxCui: '2282307',
    fdaGsrsUnii: '997WVV895X',
    displayNameTr: 'Rimegepant',
    displayNameEn: 'Rimegepant',
    atcCodes: ['N02CD06'],
    aliases: ['rimegepant', 'vydura', 'nurtec'],
    drugClasses: ['cgrp_antagonist', 'cyp3a4_substrate', 'child_pugh_c_contraindicated'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'gliclazide',
    rxCui: '4816',
    displayNameTr: 'Gliklazid',
    displayNameEn: 'Gliclazide',
    atcCodes: ['A10BB09'],
    aliases: ['diamicron', 'betanorm', 'glumikron', 'gliklazid', 'gliclazide'],
    drugClasses: ['sulfonylurea', 'hypoglycemic', 'cyp2c9_substrate'],
    pediatricHighAlert: false
  },

  // --- 10. HIGH-RISK ORAL ANTINEOPLASTICS (ONCOLOGY — FAZ 6; Bossaer 2022 / Carollo 2024) ---
  {
    canonicalKey: 'imatinib',
    rxCui: '282388',
    displayNameTr: 'İmatinib',
    displayNameEn: 'Imatinib',
    atcCodes: ['L01EA01'],
    aliases: ['glivec', 'gleevec', 'glimatine', 'imatinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'cyp3a4_substrate', 'cyp3a4_moderate_inhibitor', 'pgp_substrate'],
    substrateSensitivity: 'moderate_sensitive',
    pediatricHighAlert: true,
    boxedWarning: false
  },
  {
    canonicalKey: 'dasatinib',
    rxCui: '475342',
    displayNameTr: 'Dasatinib',
    displayNameEn: 'Dasatinib',
    atcCodes: ['L01EA02'],
    aliases: ['sprycel', 'sprytinib', 'dafanib', 'dasatinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'gastric_ph_dependent_tki', 'cyp3a4_substrate', 'qt_prolonging_possible', 'bleeding_antiplatelet'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'nilotinib',
    rxCui: '662281',
    displayNameTr: 'Nilotinib',
    displayNameEn: 'Nilotinib',
    atcCodes: ['L01EA03'],
    aliases: ['tasigna', 'nitinab', 'nilotinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'gastric_ph_dependent_tki', 'cyp3a4_substrate', 'qt_prolonging_known', 'narrow_therapeutic_index'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'bosutinib',
    rxCui: '1307619',
    displayNameTr: 'Bosutinib',
    displayNameEn: 'Bosutinib',
    atcCodes: ['L01EA04'],
    aliases: ['bosulif', 'bosutinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'gastric_ph_dependent_tki', 'cyp3a4_substrate', 'pgp_substrate'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'ponatinib',
    rxCui: '1364347',
    displayNameTr: 'Ponatinib',
    displayNameEn: 'Ponatinib',
    atcCodes: ['L01EA05'],
    aliases: ['iclusig', 'ponatinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'cyp3a4_substrate'],
    substrateSensitivity: 'moderate_sensitive',
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'osimertinib',
    rxCui: '1721560',
    displayNameTr: 'Osimertinib',
    displayNameEn: 'Osimertinib',
    atcCodes: ['L01EB04'],
    aliases: ['tagrisso', 'osimertinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'cyp3a4_substrate', 'qt_prolonging_possible'],
    substrateSensitivity: 'moderate_sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'erlotinib',
    rxCui: '337525',
    displayNameTr: 'Erlotinib',
    displayNameEn: 'Erlotinib',
    atcCodes: ['L01EB02'],
    aliases: ['tarceva', 'ertinob', 'sevastra', 'erlotinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'gastric_ph_dependent_tki', 'cyp3a4_substrate', 'cyp1a2_substrate'],
    substrateSensitivity: 'moderate_sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'gefitinib',
    rxCui: '328134',
    displayNameTr: 'Gefitinib',
    displayNameEn: 'Gefitinib',
    atcCodes: ['L01EB01'],
    aliases: ['iressa', 'gefira', 'gefitinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'gastric_ph_dependent_tki', 'cyp3a4_substrate', 'cyp2d6_substrate'],
    substrateSensitivity: 'moderate_sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'afatinib',
    rxCui: '1430438',
    displayNameTr: 'Afatinib',
    displayNameEn: 'Afatinib',
    atcCodes: ['L01EB03'],
    aliases: ['giotrif', 'afatinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'pgp_substrate'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'crizotinib',
    rxCui: '1148495',
    displayNameTr: 'Krizotinib',
    displayNameEn: 'Crizotinib',
    atcCodes: ['L01ED01'],
    aliases: ['xalkori', 'krizotinib', 'crizotinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'cyp3a4_substrate', 'cyp3a4_moderate_inhibitor', 'qt_prolonging_known', 'bradycardia_agent'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'alectinib',
    rxCui: '1727455',
    displayNameTr: 'Alektinib',
    displayNameEn: 'Alectinib',
    atcCodes: ['L01ED03'],
    aliases: ['alecensa', 'alektinib', 'alectinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'cyp3a4_substrate', 'bradycardia_agent'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'ibrutinib',
    rxCui: '1442981',
    displayNameTr: 'İbrutinib',
    displayNameEn: 'Ibrutinib',
    atcCodes: ['L01EL01'],
    aliases: ['imbruvica', 'ibrutinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'cyp3a4_substrate', 'bleeding_antiplatelet', 'narrow_therapeutic_index'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'acalabrutinib',
    rxCui: '1986808',
    displayNameTr: 'Akalabrutinib',
    displayNameEn: 'Acalabrutinib',
    atcCodes: ['L01EL02'],
    aliases: ['calquence', 'akalabrutinib', 'acalabrutinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'gastric_ph_dependent_tki', 'cyp3a4_substrate', 'bleeding_antiplatelet'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'venetoclax',
    rxCui: '1747556',
    displayNameTr: 'Venetoklaks',
    displayNameEn: 'Venetoclax',
    atcCodes: ['L01XX52'],
    aliases: ['venclyxto', 'venetoklaks', 'venetoclax'],
    drugClasses: ['oral_antineoplastic', 'cyp3a4_substrate', 'pgp_substrate', 'narrow_therapeutic_index'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'ribociclib',
    rxCui: '1873916',
    displayNameTr: 'Ribosiklib',
    displayNameEn: 'Ribociclib',
    atcCodes: ['L01EF02'],
    aliases: ['kisqali', 'valamor', 'ribosiklib', 'ribociclib'],
    drugClasses: ['oral_antineoplastic', 'cdk46_inhibitor', 'cyp3a4_substrate', 'cyp3a4_strong_inhibitor', 'qt_prolonging_known', 'narrow_therapeutic_index'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'palbociclib',
    rxCui: '1601374',
    displayNameTr: 'Palbosiklib',
    displayNameEn: 'Palbociclib',
    atcCodes: ['L01EF01'],
    aliases: ['ibrance', 'paldibo', 'reampla', 'palbosiklib', 'palbociclib'],
    drugClasses: ['oral_antineoplastic', 'cdk46_inhibitor', 'cyp3a4_substrate'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'abemaciclib',
    rxCui: '1946825',
    displayNameTr: 'Abemasiklib',
    displayNameEn: 'Abemaciclib',
    atcCodes: ['L01EF03'],
    aliases: ['verzenios', 'yulareb', 'abemasiklib', 'abemaciclib'],
    drugClasses: ['oral_antineoplastic', 'cdk46_inhibitor', 'cyp3a4_substrate'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'enzalutamide',
    rxCui: '1307298',
    displayNameTr: 'Enzalutamid',
    displayNameEn: 'Enzalutamide',
    atcCodes: ['L02BB04'],
    aliases: ['xtandi', 'enzadre', 'enzalutamid', 'enzalutamide'],
    drugClasses: ['oral_antineoplastic', 'antiandrogen', 'cyp3a4_strong_inducer', 'cyp2c9_moderate_inducer', 'cyp2c19_moderate_inducer', 'seizure_threshold_lowering'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'apalutamide',
    rxCui: '1999574',
    displayNameTr: 'Apalutamid',
    displayNameEn: 'Apalutamide',
    atcCodes: ['L02BB05'],
    aliases: ['erleada', 'apalutamit', 'apalutamid', 'apalutamide'],
    drugClasses: ['oral_antineoplastic', 'antiandrogen', 'cyp3a4_strong_inducer', 'cyp2c19_strong_inducer', 'pgp_inducer'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'olaparib',
    rxCui: '1597582',
    displayNameTr: 'Olaparib',
    displayNameEn: 'Olaparib',
    atcCodes: ['L01XK01'],
    aliases: ['lynparza', 'olaparib'],
    drugClasses: ['oral_antineoplastic', 'parp_inhibitor', 'cyp3a4_substrate'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'sorafenib',
    rxCui: '495881',
    displayNameTr: 'Sorafenib',
    displayNameEn: 'Sorafenib',
    atcCodes: ['L01EX02'],
    aliases: ['nexavar', 'prokinib', 'sofexan', 'sorafenib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'cyp3a4_substrate', 'qt_prolonging_possible'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'sunitinib',
    rxCui: '357977',
    displayNameTr: 'Sunitinib',
    displayNameEn: 'Sunitinib',
    atcCodes: ['L01EX01'],
    aliases: ['sutent', 'suno', 'sunitinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'cyp3a4_substrate', 'qt_prolonging_possible'],
    substrateSensitivity: 'moderate_sensitive',
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'pazopanib',
    rxCui: '714438',
    displayNameTr: 'Pazopanib',
    displayNameEn: 'Pazopanib',
    atcCodes: ['L01EX03'],
    aliases: ['votrient', 'vopazzi', 'pazopanib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'gastric_ph_dependent_tki', 'cyp3a4_substrate', 'qt_prolonging_possible'],
    substrateSensitivity: 'moderate_sensitive',
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'cabozantinib',
    rxCui: '1363268',
    displayNameTr: 'Kabozantinib',
    displayNameEn: 'Cabozantinib',
    atcCodes: ['L01EX07'],
    aliases: ['cabometyx', 'kabozantinib', 'cabozantinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'cyp3a4_substrate'],
    substrateSensitivity: 'moderate_sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'lenvatinib',
    rxCui: '1603296',
    displayNameTr: 'Lenvatinib',
    displayNameEn: 'Lenvatinib',
    atcCodes: ['L01EX08'],
    aliases: ['lenvima', 'lenvapem', 'lenvatinib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'qt_prolonging_possible'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'capecitabine',
    rxCui: '194000',
    displayNameTr: 'Kapesitabin',
    displayNameEn: 'Capecitabine',
    atcCodes: ['L01BC06'],
    aliases: ['xeloda', 'capetabin', 'kapeda', 'kapesitabin', 'capecitabine'],
    drugClasses: ['oral_antineoplastic', 'fluoropyrimidine', 'cyp2c9_moderate_inhibitor', 'warfarin_capecitabine_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'regorafenib',
    rxCui: '1312397',
    displayNameTr: 'Regorafenib',
    displayNameEn: 'Regorafenib',
    atcCodes: ['L01EX05'],
    aliases: ['stivarga', 'regorafenib'],
    drugClasses: ['oral_antineoplastic', 'tki', 'cyp3a4_substrate'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'ruxolitinib',
    rxCui: '1193326',
    displayNameTr: 'Ruksolitinib',
    displayNameEn: 'Ruxolitinib',
    atcCodes: ['L01EJ01'],
    aliases: ['jakavi', 'ruksolitinib', 'ruxolitinib'],
    drugClasses: ['oral_antineoplastic', 'jak_inhibitor', 'cyp3a4_substrate'],
    substrateSensitivity: 'moderate_sensitive',
    pediatricHighAlert: true
  },

  // --- 11. TRANSPLANT IMMUNOSUPPRESSANTS (FAZ 6; Pehlivanli 2022) ---
  {
    canonicalKey: 'everolimus',
    rxCui: '141704',
    displayNameTr: 'Everolimus',
    displayNameEn: 'Everolimus',
    atcCodes: ['L01EG02', 'L04AH02'],
    aliases: ['afinitor', 'certican', 'evaxmus', 'everolimus'],
    drugClasses: ['mtor_inhibitor', 'immunosuppressive', 'oral_antineoplastic', 'cyp3a4_substrate', 'pgp_substrate', 'narrow_therapeutic_index'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'sirolimus',
    rxCui: '35302',
    displayNameTr: 'Sirolimus',
    displayNameEn: 'Sirolimus',
    atcCodes: ['L04AH01'],
    aliases: ['rapamune', 'sirolimus', 'rapamisin'],
    drugClasses: ['mtor_inhibitor', 'immunosuppressive', 'cyp3a4_substrate', 'pgp_substrate', 'narrow_therapeutic_index'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'mycophenolate',
    rxCui: '7145',
    displayNameTr: 'Mikofenolat',
    displayNameEn: 'Mycophenolate',
    atcCodes: ['L04AA06'],
    aliases: ['cellcept', 'myfortic', 'celptu', 'mikotu', 'mikofenolat', 'mycophenolic acid', 'mycophenolate mofetil'],
    drugClasses: ['immunosuppressive', 'chelation_target_oral', 'teratogenic_pregnancy_category_x_hard_stop'],
    pediatricHighAlert: true,
    boxedWarning: true
  },

  // --- 12. HIV / HCV / ANTIVIRAL BOOSTERS (FAZ 6) ---
  {
    canonicalKey: 'efavirenz',
    rxCui: '195085',
    displayNameTr: 'Efavirenz',
    displayNameEn: 'Efavirenz',
    atcCodes: ['J05AG03'],
    aliases: ['stocrin', 'sustiva', 'efavirenz'],
    drugClasses: ['antiretroviral', 'nnrti', 'cyp3a4_moderate_inducer', 'cyp2b6_inducer', 'qt_prolonging_possible'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'dolutegravir',
    rxCui: '1433868',
    displayNameTr: 'Dolutegravir',
    displayNameEn: 'Dolutegravir',
    atcCodes: ['J05AJ03'],
    aliases: ['tivicay', 'dolusev', 'dolutegravir'],
    drugClasses: ['antiretroviral', 'integrase_inhibitor', 'chelation_target_oral', 'oct2_inhibitor'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'bictegravir',
    rxCui: '1999660',
    displayNameTr: 'Biktegravir',
    displayNameEn: 'Bictegravir',
    atcCodes: ['J05AJ04'],
    aliases: ['biktarvy', 'biktegravir', 'bictegravir'],
    drugClasses: ['antiretroviral', 'integrase_inhibitor', 'cyp3a4_substrate', 'chelation_target_oral', 'oct2_inhibitor'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'cobicistat',
    rxCui: '1306284',
    displayNameTr: 'Kobisistat',
    displayNameEn: 'Cobicistat',
    atcCodes: ['V03AX03'],
    aliases: ['tybost', 'genvoya', 'stribild', 'kobisistat', 'cobicistat'],
    drugClasses: ['antiretroviral', 'pk_booster', 'cyp3a4_strong_inhibitor', 'cyp2d6_weak_inhibitor', 'pgp_strong_inhibitor', 'pgp_inhibitor', 'oatp1b1_inhibitor'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'tenofovir',
    rxCui: '300195',
    displayNameTr: 'Tenofovir',
    displayNameEn: 'Tenofovir Disoproxil',
    atcCodes: ['J05AF07'],
    aliases: ['viread', 'abavir', 'evasif', 'hiverac', 'truvada', 'tenofovir'],
    drugClasses: ['antiretroviral', 'nrti', 'nephrotoxic'],
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'sofosbuvir',
    rxCui: '1484911',
    displayNameTr: 'Sofosbuvir',
    displayNameEn: 'Sofosbuvir',
    atcCodes: ['J05AP08', 'J05AP51', 'J05AP56'],
    aliases: ['sovaldi', 'harvoni', 'vosevi', 'epclusa', 'sofosbuvir'],
    drugClasses: ['hcv_direct_antiviral', 'pgp_substrate', 'amiodarone_bradycardia_hard_stop'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'glecaprevir',
    rxCui: '1940635',
    displayNameTr: 'Glekaprevir / Pibrentasvir',
    displayNameEn: 'Glecaprevir',
    atcCodes: ['J05AP57'],
    aliases: ['maviret', 'glekaprevir', 'glecaprevir'],
    drugClasses: ['hcv_direct_antiviral', 'pgp_inhibitor', 'oatp1b1_inhibitor', 'cyp3a4_substrate'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'nirmatrelvir',
    rxCui: '2587892',
    displayNameTr: 'Nirmatrelvir / Ritonavir (Paxlovid)',
    displayNameEn: 'Nirmatrelvir',
    atcCodes: ['J05AE30'],
    aliases: ['paxlovid', 'nirmatrelvir'],
    drugClasses: ['antiviral', 'cyp3a4_strong_inhibitor', 'pgp_strong_inhibitor', 'pgp_inhibitor'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'darunavir',
    rxCui: '460132',
    displayNameTr: 'Darunavir',
    displayNameEn: 'Darunavir',
    atcCodes: ['J05AE10'],
    aliases: ['prezista', 'darunavir'],
    drugClasses: ['antiretroviral', 'protease_inhibitor', 'cyp3a4_strong_inhibitor', 'cyp3a4_substrate'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'atazanavir',
    rxCui: '343047',
    displayNameTr: 'Atazanavir',
    displayNameEn: 'Atazanavir',
    atcCodes: ['J05AE08'],
    aliases: ['reyataz', 'atazanavir'],
    drugClasses: ['antiretroviral', 'protease_inhibitor', 'cyp3a4_strong_inhibitor', 'gastric_ph_dependent_tki'],
    pediatricHighAlert: true
  },
  {
    canonicalKey: 'lopinavir',
    rxCui: '195088',
    displayNameTr: 'Lopinavir / Ritonavir',
    displayNameEn: 'Lopinavir',
    atcCodes: ['J05AE06', 'J05AR10'],
    aliases: ['kaletra', 'orvical', 'lopinavir'],
    drugClasses: ['antiretroviral', 'protease_inhibitor', 'cyp3a4_strong_inhibitor', 'pgp_inhibitor', 'qt_prolonging_possible'],
    pediatricHighAlert: true
  },

  // --- 13. PSYCHIATRY / FAERS SEROTONIN / ANTIPSYCHOTICS (FAZ 6; Xu 2025/2026) ---
  {
    canonicalKey: 'aripiprazole',
    rxCui: '89013',
    displayNameTr: 'Aripiprazol',
    displayNameEn: 'Aripiprazole',
    atcCodes: ['N05AX12'],
    aliases: ['abilify', 'abizol', 'aripa', 'aripiprazol', 'aripiprazole'],
    drugClasses: ['antipsychotic', 'cyp2d6_substrate', 'cyp3a4_substrate', 'qt_prolonging_possible', 'serotonergic'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'vortioxetine',
    rxCui: '1455099',
    displayNameTr: 'Vortioksetin',
    displayNameEn: 'Vortioxetine',
    atcCodes: ['N06AX26'],
    aliases: ['brintellix', 'fonksera', 'sordena', 'vortioksetin', 'vortioxetine'],
    drugClasses: ['antidepressant', 'serotonergic', 'bleeding_ssri_snri', 'cyp2d6_substrate'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'tapentadol',
    rxCui: '787390',
    displayNameTr: 'Tapentadol',
    displayNameEn: 'Tapentadol',
    atcCodes: ['N02AX06'],
    aliases: ['palexia', 'nucynta', 'tapentadol'],
    drugClasses: ['opioid', 'cns_depressant', 'serotonergic', 'seizure_threshold_lowering'],
    isControlledSubstance: true,
    pediatricHighAlert: true,
    boxedWarning: true
  },
  {
    canonicalKey: 'mirtazapine',
    rxCui: '15996',
    displayNameTr: 'Mirtazapin',
    displayNameEn: 'Mirtazapine',
    atcCodes: ['N06AX11'],
    aliases: ['remeron', 'mirtaron', 'redepra', 'mirtazapin', 'mirtazapine'],
    drugClasses: ['antidepressant', 'serotonergic', 'cns_depressant', 'qt_prolonging_possible'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'clomipramine',
    rxCui: '2597',
    displayNameTr: 'Klomipramin',
    displayNameEn: 'Clomipramine',
    atcCodes: ['N06AA04'],
    aliases: ['anafranil', 'klomipramin', 'clomipramine'],
    drugClasses: ['tca', 'antidepressant', 'serotonergic', 'anticholinergic', 'cns_depressant', 'qt_prolonging_possible', 'seizure_threshold_lowering', 'cyp2d6_substrate', 'cyp2c19_substrate'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'paliperidone',
    rxCui: '679314',
    displayNameTr: 'Paliperidon',
    displayNameEn: 'Paliperidone',
    atcCodes: ['N05AX13'],
    aliases: ['invega', 'xeplion', 'trevicta', 'byannli', 'paliperidon', 'paliperidone'],
    drugClasses: ['antipsychotic', 'cns_depressant', 'qt_prolonging_possible'],
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'lurasidone',
    rxCui: '1040028',
    displayNameTr: 'Lurasidon',
    displayNameEn: 'Lurasidone',
    atcCodes: ['N05AE05'],
    aliases: ['latuda', 'ledason', 'lurasidon', 'lurasidone'],
    drugClasses: ['antipsychotic', 'cyp3a4_substrate', 'cns_depressant'],
    substrateSensitivity: 'sensitive',
    pediatricHighAlert: false,
    boxedWarning: true
  },
  {
    canonicalKey: 'amisulpride',
    rxCui: '46303',
    displayNameTr: 'Amisülprid',
    displayNameEn: 'Amisulpride',
    atcCodes: ['N05AL05'],
    aliases: ['solian', 'paxiprid', 'amisulprid', 'amisulpride'],
    drugClasses: ['antipsychotic', 'cns_depressant', 'qt_prolonging_known'],
    pediatricHighAlert: false
  },
  {
    canonicalKey: 'safinamide',
    rxCui: '1922448',
    displayNameTr: 'Safinamid',
    displayNameEn: 'Safinamide',
    atcCodes: ['N04BD03'],
    aliases: ['xadago', 'safinamid', 'safinamide'],
    drugClasses: ['maoi_activity', 'maob_inhibitor', 'serotonergic'],
    pediatricHighAlert: false
  }
];

// Inverted index maps for O(1) resolution speed
const BY_CUI_MAP = new Map<string, RxNormConceptDefinition>();
const BY_CANONICAL_MAP = new Map<string, RxNormConceptDefinition>();
const BY_ATC_MAP = new Map<string, RxNormConceptDefinition>();

// Populate indexes once at module load
for (const concept of OFFLINE_RXNORM_CONCEPTS) {
  BY_CUI_MAP.set(concept.rxCui, concept);
  BY_CANONICAL_MAP.set(concept.canonicalKey.toLowerCase(), concept);
  for (const atc of concept.atcCodes) {
    BY_ATC_MAP.set(atc.toUpperCase(), concept);
  }
}

/**
 * Check if the upstream NLM RxNav Drug Interaction API is deprecated
 * Always returns true.
 */
export function isRxNavApiDeprecated(): boolean {
  return true;
}

/**
 * Returns offline metadata and health statistics
 */
export function getOfflineOntologyStats(): OfflineOntologyStats {
  const allAliases = new Set<string>();
  const allAtcs = new Set<string>();

  for (const c of OFFLINE_RXNORM_CONCEPTS) {
    c.aliases.forEach(a => allAliases.add(a.toLowerCase()));
    c.atcCodes.forEach(atc => allAtcs.add(atc.toUpperCase()));
  }

  return {
    totalConcepts: OFFLINE_RXNORM_CONCEPTS.length,
    totalAliases: allAliases.size,
    totalAtcCodes: allAtcs.size,
    version: '2026.11-PWA-OFFLINE-RXNORM-TITCK-V3',
    lastUpdated: '2026-11-24T20:00:00Z',
    license: 'PolyForm-Noncommercial-1.0.0 (Code) / CC-BY-NC-SA-4.0 (Curated Clinical Tags); NLM RxNorm Public Domain',
    offlineGuaranteed: true,
    rxNavApiStatus: 'PERMANENTLY_DEPRECATED_UPSTREAM'
  };
}

/**
 * Retrieve concept directly by standard RxNorm CUI
 */
export function getRxNormConceptByCui(cui: string | number): ResolvedRxConcept | null {
  if (!cui) return null;
  const def = BY_CUI_MAP.get(String(cui).trim());
  if (!def) return null;
  return buildResolvedConcept(def, String(cui), 'EXACT_CUI');
}

/**
 * Retrieve concept directly by ATC Code
 */
export function getRxNormConceptByAtc(atcCode: string): ResolvedRxConcept | null {
  if (!atcCode) return null;
  const cleanAtc = atcCode.trim().toUpperCase();
  if (!cleanAtc || cleanAtc === 'BELIRTILMEDI' || cleanAtc === 'BELİRTİLMEDİ') return null;
  const def = BY_ATC_MAP.get(cleanAtc);
  if (def) {
    return buildResolvedConcept(def, atcCode, 'EXACT_ATC');
  }

  // Prefix match only when input is a full 7-char ATC and concept defines a class-level 5-char ATC (e.g. V08AB, A07CA)
  if (cleanAtc.length >= 7) {
    for (const [key, concept] of BY_ATC_MAP.entries()) {
      if (key.length >= 5 && cleanAtc.startsWith(key)) {
        return buildResolvedConcept(concept, atcCode, 'EXACT_ATC');
      }
    }
  }

  return null;
}

/**
 * Retrieve concept directly by canonical key
 */
export function getRxNormConceptByKey(canonicalKey: string): ResolvedRxConcept | null {
  if (!canonicalKey) return null;
  const def = BY_CANONICAL_MAP.get(canonicalKey.trim().toLowerCase());
  if (!def) return null;
  return buildResolvedConcept(def, canonicalKey, 'CANONICAL_KEY');
}

/**
 * Resolve any drug input (string, object with name, brand, generic, or atcCode)
 * to its standard RxNorm Concept Unique Identifier and Canonical Concept.
 * 
 * Works 100% OFFLINE without any external network latency or RxNav dependency.
 */
export function resolveToRxNormConcept(input: DrugInputItem | string | null | undefined): ResolvedRxConcept | null {
  if (!input) return null;

  let rawString = '';
  let atc = '';
  let cui = '';
  let originalInput: string | Record<string, unknown> = '';

  if (typeof input === 'string') {
    rawString = input;
    originalInput = input;
  } else if (typeof input === 'object') {
    originalInput = input as Record<string, unknown>;
    const brand = (input.brand || input.brandName || input.name || '') as string;
    const generic = (input.generic || '') as string;
    rawString = `${brand} ${generic}`.trim();
    atc = (input.atcCode || input.atc || '') as string;
    cui = ((input as any).rxCui || (input as any).rxcui || (input as any).cui || '') as string;
  }

  // 1. Direct RxCUI match if provided
  if (cui) {
    const byCui = getRxNormConceptByCui(cui);
    if (byCui) return { ...byCui, rawInput: originalInput };
  }

  // 2. Direct ATC match if provided
  if (atc) {
    const byAtc = getRxNormConceptByAtc(atc);
    if (byAtc) return { ...byAtc, rawInput: originalInput };
  }

  const norm = normalizeRxText(rawString);
  if (!norm) return null;

  // 3. Exact Canonical Key match
  if (BY_CANONICAL_MAP.has(norm)) {
    return buildResolvedConcept(BY_CANONICAL_MAP.get(norm)!, originalInput, 'CANONICAL_KEY');
  }

  // 4. Exact Generic Name match (English or Turkish)
  for (const concept of OFFLINE_RXNORM_CONCEPTS) {
    if (
      normalizeRxText(concept.displayNameEn) === norm ||
      normalizeRxText(concept.displayNameTr) === norm
    ) {
      return buildResolvedConcept(concept, originalInput, 'EXACT_GENERIC');
    }
  }

  // 5. Brand Alias exact or safe token match
  for (const concept of OFFLINE_RXNORM_CONCEPTS) {
    for (const alias of concept.aliases) {
      if (normalizeRxText(alias) === norm) {
        return buildResolvedConcept(concept, originalInput, 'BRAND_ALIAS');
      }
    }
  }

  // 6. Substring / Word token search across aliases and names
  // We prioritize high-confidence matches with word boundary check
  for (const concept of OFFLINE_RXNORM_CONCEPTS) {
    // Check canonical key
    if (containsKeywordSafe(norm, concept.canonicalKey)) {
      return buildResolvedConcept(concept, originalInput, 'TOKEN_MATCH');
    }
    // Check display names
    if (containsKeywordSafe(norm, concept.displayNameEn) || containsKeywordSafe(norm, concept.displayNameTr)) {
      return buildResolvedConcept(concept, originalInput, 'TOKEN_MATCH');
    }
    // Check aliases
    for (const alias of concept.aliases) {
      if (containsKeywordSafe(norm, alias)) {
        return buildResolvedConcept(concept, originalInput, 'TOKEN_MATCH');
      }
    }
  }

  return null;
}

// Sabit doz kombinasyon (FDC) ATC önekleri: bunlarda birden fazla etken madde açılır.
// Tek etkenli (veya zaten tek konsept olarak modellenen J01CR02 / C09DX04 / J01EE01) kesin ATC'lerde
// ikincil metin taraması yapılmaz; böylece marka/salt/alt-dize çapraz kirlenmesi önlenir.
const FDC_MULTI_EXPANSION_ATC_PREFIXES = [
  'N02AJ', 'N02BE51', 'N02CC51',
  'C09BA', 'C09BB', 'C09BX', 'C09DA', 'C09DB', 'C09DX01', 'C09DX02', 'C09DX03', 'C09DX05', 'C09DX06', 'C09DX07', 'C09DX08',
  'C03EA', 'C03EB', 'C10BA', 'C10BX',
  'A10BD', 'A02BD', 'R03AL', 'R03AK', 'R01BA52', 'J01RA', 'M01AE51', 'B01AC30'
];

function isFdcMultiExpansionAtc(atc: string): boolean {
  const clean = String(atc || '').trim().toUpperCase();
  if (!clean) return false;
  return FDC_MULTI_EXPANSION_ATC_PREFIXES.some(p => clean.startsWith(p));
}

/**
 * Resolve a drug input that may contain multiple active ingredients (Fixed-Dose Combinations - FDC)
 * e.g., Co-Diovan -> [valsartan, hydrochlorothiazide], Karvezid -> [irbesartan, hydrochlorothiazide]
 */
export function resolveToRxNormConceptsMulti(
  input: DrugInputItem | string | null | undefined
): ResolvedRxConcept[] {
  if (!input) return [];

  let rawString = '';
  let atc = '';
  let cui = '';
  let originalInput: string | Record<string, unknown> = '';

  if (typeof input === 'string') {
    rawString = input;
    originalInput = input;
  } else if (typeof input === 'object') {
    originalInput = input as Record<string, unknown>;
    const brand = (input.brand || input.brandName || input.name || '') as string;
    const generic = (input.generic || '') as string;
    rawString = `${brand} ${generic}`.trim();
    atc = (input.atcCode || input.atc || '') as string;
    cui = ((input as any).rxCui || (input as any).rxcui || (input as any).cui || '') as string;
  }

  const norm = normalizeRxText(rawString);
  if (!norm && !cui && !atc) return [];

  const matchedConcepts: ResolvedRxConcept[] = [];
  const matchedKeys = new Set<string>();

  const addConcept = (c: RxNormConceptDefinition, conf: ConceptMatchConfidence) => {
    if (!matchedKeys.has(c.canonicalKey)) {
      matchedKeys.add(c.canonicalKey);
      matchedConcepts.push(buildResolvedConcept(c, originalInput, conf));
    }
  };

  // 1. Direct CUI
  if (cui) {
    const byCui = BY_CUI_MAP.get(String(cui).trim());
    if (byCui) addConcept(byCui, 'EXACT_CUI');
  }

  // 2. Direct ATC
  if (atc) {
    const byAtc = getRxNormConceptByAtc(atc);
    if (byAtc) {
      const def = BY_CANONICAL_MAP.get(byAtc.canonicalKey);
      if (def) addConcept(def, 'EXACT_ATC');
    }
  }

  // Tek etkenli (veya birleşik tek konseptli) kesin CUI/ATC eşleşmesinde ikincil metin kirliliğini engelle
  if (matchedConcepts.length > 0 && !isFdcMultiExpansionAtc(atc)) {
    return matchedConcepts;
  }

  if (!norm) {
    return matchedConcepts;
  }

  // 3. Exact Canonical Key / bare electrolyte exact input
  if (BY_CANONICAL_MAP.has(norm)) {
    addConcept(BY_CANONICAL_MAP.get(norm)!, 'CANONICAL_KEY');
  }
  if (norm === 'potassium' || norm === 'potasyum' || norm === 'potasium') {
    const kcl = BY_CANONICAL_MAP.get('potassium_chloride');
    if (kcl) addConcept(kcl, 'EXACT_GENERIC');
  }
  if (norm === 'calcium' || norm === 'kalsiyum') {
    const ca = BY_CANONICAL_MAP.get('calcium_gluconate');
    if (ca) addConcept(ca, 'EXACT_GENERIC');
  }

  // 4. Exact Generic Name match
  for (const concept of OFFLINE_RXNORM_CONCEPTS) {
    if (
      normalizeRxText(concept.displayNameEn) === norm ||
      normalizeRxText(concept.displayNameTr) === norm
    ) {
      addConcept(concept, 'EXACT_GENERIC');
    }
  }

  // 5. Brand Alias exact match across all concepts (captures multiple FDC active ingredients)
  for (const concept of OFFLINE_RXNORM_CONCEPTS) {
    for (const alias of concept.aliases) {
      if (normalizeRxText(alias) === norm) {
        addConcept(concept, 'BRAND_ALIAS');
      }
    }
  }

  // 6. Substring / Token matches if nothing matched yet, or expand partial aliases
  for (const concept of OFFLINE_RXNORM_CONCEPTS) {
    if (containsKeywordSafe(norm, concept.canonicalKey)) {
      addConcept(concept, 'TOKEN_MATCH');
      continue;
    }
    if (containsKeywordSafe(norm, concept.displayNameEn) || containsKeywordSafe(norm, concept.displayNameTr)) {
      addConcept(concept, 'TOKEN_MATCH');
      continue;
    }
    for (const alias of concept.aliases) {
      if (containsKeywordSafe(norm, alias)) {
        addConcept(concept, 'TOKEN_MATCH');
        break;
      }
    }
  }

  // Fallback to single resolve if multi returned empty
  if (matchedConcepts.length === 0) {
    const single = resolveToRxNormConcept(input);
    if (single) matchedConcepts.push(single);
  }

  return matchedConcepts;
}

/**
 * Batch resolve a list of drugs, automatically expanding Fixed-Dose Combinations (FDC)
 */
export function resolveBatchRxNormConcepts(
  inputs: (DrugInputItem | string | null | undefined)[]
): ResolvedRxConcept[] {
  if (!Array.isArray(inputs)) return [];
  const results: ResolvedRxConcept[] = [];
  const seenCanonicalKeys = new Set<string>();

  for (const item of inputs) {
    const concepts = resolveToRxNormConceptsMulti(item);
    if (concepts.length > 0) {
      for (const c of concepts) {
        if (!seenCanonicalKeys.has(c.canonicalKey)) {
          seenCanonicalKeys.add(c.canonicalKey);
          results.push(c);
        }
      }
    } else {
      const single = resolveToRxNormConcept(item);
      if (single && !seenCanonicalKeys.has(single.canonicalKey)) {
        seenCanonicalKeys.add(single.canonicalKey);
        results.push(single);
      }
    }
  }
  return results;
}

/**
 * Helper to construct a standard ResolvedRxConcept object
 */
function buildResolvedConcept(
  def: RxNormConceptDefinition,
  rawInput: string | Record<string, unknown>,
  confidence: ConceptMatchConfidence
): ResolvedRxConcept {
  const obj = typeof rawInput === 'object' && rawInput !== null ? rawInput : null;
  const route = inferDrugRoute({
    route: obj ? String(obj.route || obj.rt || '') : '',
    brand: obj ? String(obj.brand || obj.brandName || obj.name || '') : String(rawInput || ''),
    atcCode: obj ? String(obj.atcCode || obj.atc || def.atcCodes[0] || '') : (def.atcCodes[0] || '')
  });
  return {
    canonicalKey: def.canonicalKey,
    displayNameTr: def.displayNameTr,
    displayNameEn: def.displayNameEn,
    rxCui: def.rxCui,
    fdaGsrsUnii: def.fdaGsrsUnii,
    atcCodes: [...def.atcCodes],
    drugClasses: [...def.drugClasses],
    isControlledSubstance: !!def.isControlledSubstance,
    pediatricHighAlert: !!def.pediatricHighAlert,
    boxedWarning: !!def.boxedWarning,
    dataSource: 'OFFLINE_RXNORM_TITCK_ONTOLOGY',
    rawInput,
    route,
    confidence
  };
}

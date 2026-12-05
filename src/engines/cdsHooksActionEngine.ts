/**
 * CDS HOOKS EYLEME DÖNÜK ÖNERİLER (SUGGESTIONS[]) & KODLU OVERRIDE DENETİM GÜNLÜĞÜ (FAZ 4)
 *
 * Bilimsel Dayanaklar:
 * - HL7 CDS Hooks 2.0 `suggestions[]` & `overrideReasons[]`
 * - Payne TH et al., JAMIA 2015; Russ AL et al., JAMIA 2014; Marcilly R et al., JBI 2018
 * - Tilson H et al., AJHP 2016 (3 görsel davranış + düşük bilişsel yük)
 */

import { getStoredMeta, putStoredMeta } from '../db/kubArchiveIndexedDB';

export interface CdsSafeAlternativeSpec {
  targetKey: string;
  targetNameTr: string;
  alternativeBrand: string;
  alternativeGeneric: string;
  alternativeAtc: string;
  alternativeLabelTr: string;
  rationaleTr: string;
}

export interface CdsHookActionSuggestion {
  id: string;
  actionType: 'REMOVE_DRUG' | 'SWITCH_ALTERNATIVE' | 'ADD_LAB_ORDER';
  labelTr: string;
  targetDrugKey?: string;
  targetDrugBrand?: string;
  targetDrugAtc?: string;
  replacementBrand?: string;
  replacementGeneric?: string;
  replacementAtc?: string;
  labOrderText?: string;
  loincCode?: string | null;
}

export interface CodedOverrideReason {
  code: string;
  display: string;
}

export interface OverrideAuditLogEntry {
  cardUuid: string;
  ruleId: string;
  pairLabel: string;
  overrideCode: string;
  overrideDisplay: string;
  note?: string;
  timestampIso: string;
}

/**
 * CHK-16 uyumlu kodlu geçersiz kılma (override) gerekçeleri (<=4 buton, <=2 kelime)
 */
export const CODED_OVERRIDE_REASONS: CodedOverrideReason[] = [
  { code: 'specialist-approval', display: 'Uzman onayı' },
  { code: 'drug-discontinued', display: 'İlaç kesildi' },
  { code: 'no-alternative', display: 'Alternatif yok' },
  { code: 'monitored-use', display: 'Yakın izlem' }
];

const SAFE_ALTERNATIVES_MAP: Record<string, CdsSafeAlternativeSpec> = {
  clarithromycin: {
    targetKey: 'clarithromycin',
    targetNameTr: 'Klaritromisin',
    alternativeBrand: 'AZITRO 500 MG FILM TABLET',
    alternativeGeneric: 'Azitromisin',
    alternativeAtc: 'J01FA10',
    alternativeLabelTr: 'Azitromisin\'e Geç',
    rationaleTr: 'CYP3A4/P-gp inhibisyonu minimaldir'
  },
  omeprazole: {
    targetKey: 'omeprazole',
    targetNameTr: 'Omeprazol',
    alternativeBrand: 'PANTPAS 40 MG ENTERIK TABLET',
    alternativeGeneric: 'Pantoprazol',
    alternativeAtc: 'A02BC02',
    alternativeLabelTr: 'Pantoprazol\'e Geç',
    rationaleTr: 'CYP2C19 inhibisyonu düşüktür (klopidogrel uyumlu)'
  },
  esomeprazole: {
    targetKey: 'esomeprazole',
    targetNameTr: 'Esomeprazol',
    alternativeBrand: 'PANTPAS 40 MG ENTERIK TABLET',
    alternativeGeneric: 'Pantoprazol',
    alternativeAtc: 'A02BC02',
    alternativeLabelTr: 'Pantoprazol\'e Geç',
    rationaleTr: 'CYP2C19 inhibisyonu düşüktür'
  },
  fluticasone: {
    targetKey: 'fluticasone',
    targetNameTr: 'Flutikazon',
    alternativeBrand: 'BECLAZONE 250 MCG INHALER',
    alternativeGeneric: 'Beklometazon',
    alternativeAtc: 'R03BA01',
    alternativeLabelTr: 'Beklometazon\'a Geç',
    rationaleTr: 'CYP3A4 bağımsız esteraz metabolizması (Cushing riski düşük)'
  },
  budesonide: {
    targetKey: 'budesonide',
    targetNameTr: 'Budezonid',
    alternativeBrand: 'BECLAZONE 250 MCG INHALER',
    alternativeGeneric: 'Beklometazon',
    alternativeAtc: 'R03BA01',
    alternativeLabelTr: 'Beklometazon\'a Geç',
    rationaleTr: 'CYP3A4 bağımlılığı düşüktür'
  },
  paroxetine: {
    targetKey: 'paroxetine',
    targetNameTr: 'Paroksetin',
    alternativeBrand: 'EFEXOR XR 75 MG KAPSUL',
    alternativeGeneric: 'Venlafaksin',
    alternativeAtc: 'N06AX16',
    alternativeLabelTr: 'Venlafaksin\'e Geç',
    rationaleTr: 'CYP2D6 inhibisyonu minimaldir (tamoksifen/ön-ilaç uyumlu)'
  },
  fluoxetine: {
    targetKey: 'fluoxetine',
    targetNameTr: 'Fluoksetin',
    alternativeBrand: 'EFEXOR XR 75 MG KAPSUL',
    alternativeGeneric: 'Venlafaksin',
    alternativeAtc: 'N06AX16',
    alternativeLabelTr: 'Venlafaksin\'e Geç',
    rationaleTr: 'CYP2D6 inhibisyonu minimaldir'
  },
  simvastatin: {
    targetKey: 'simvastatin',
    targetNameTr: 'Simvastatin',
    alternativeBrand: 'PRAVACHOL 40 MG TABLET',
    alternativeGeneric: 'Pravastatin',
    alternativeAtc: 'C10AA03',
    alternativeLabelTr: 'Pravastatin\'e Geç',
    rationaleTr: 'CYP3A4 ile metabolize olmaz'
  },
  atorvastatin: {
    targetKey: 'atorvastatin',
    targetNameTr: 'Atorvastatin',
    alternativeBrand: 'PRAVACHOL 40 MG TABLET',
    alternativeGeneric: 'Pravastatin',
    alternativeAtc: 'C10AA03',
    alternativeLabelTr: 'Pravastatin\'e Geç',
    rationaleTr: 'CYP3A4 bağımsız statin alternatifi'
  },
  verapamil: {
    targetKey: 'verapamil',
    targetNameTr: 'Verapamil',
    alternativeBrand: 'NORVASC 5 MG TABLET',
    alternativeGeneric: 'Amlodipin',
    alternativeAtc: 'C08CA01',
    alternativeLabelTr: 'Amlodipin\'e Geç',
    rationaleTr: 'AV düğümü baskılamaz'
  },
  diltiazem: {
    targetKey: 'diltiazem',
    targetNameTr: 'Diltiazem',
    alternativeBrand: 'NORVASC 5 MG TABLET',
    alternativeGeneric: 'Amlodipin',
    alternativeAtc: 'C08CA01',
    alternativeLabelTr: 'Amlodipin\'e Geç',
    rationaleTr: 'AV düğümü baskılamaz'
  },
  diclofenac: {
    targetKey: 'diclofenac',
    targetNameTr: 'Diklofenak',
    alternativeBrand: 'PAROL 500 MG TABLET',
    alternativeGeneric: 'Parasetamol',
    alternativeAtc: 'N02BE01',
    alternativeLabelTr: 'Parasetamol\'e Geç',
    rationaleTr: 'Nefrotoksik/GİS kanama riski taşımaz'
  },
  ibuprofen: {
    targetKey: 'ibuprofen',
    targetNameTr: 'İbuprofen',
    alternativeBrand: 'PAROL 500 MG TABLET',
    alternativeGeneric: 'Parasetamol',
    alternativeAtc: 'N02BE01',
    alternativeLabelTr: 'Parasetamol\'e Geç',
    rationaleTr: 'Nefrotoksik/GİS kanama riski taşımaz'
  },
  naproxen: {
    targetKey: 'naproxen',
    targetNameTr: 'Naproksen',
    alternativeBrand: 'PAROL 500 MG TABLET',
    alternativeGeneric: 'Parasetamol',
    alternativeAtc: 'N02BE01',
    alternativeLabelTr: 'Parasetamol\'e Geç',
    rationaleTr: 'Nefrotoksik/GİS kanama riski taşımaz'
  },
  dexketoprofen: {
    targetKey: 'dexketoprofen',
    targetNameTr: 'Deksketoprofen',
    alternativeBrand: 'PAROL 500 MG TABLET',
    alternativeGeneric: 'Parasetamol',
    alternativeAtc: 'N02BE01',
    alternativeLabelTr: 'Parasetamol\'e Geç',
    rationaleTr: 'Nefrotoksik/GİS kanama riski taşımaz'
  },
  trimethoprim_sulfamethoxazole: {
    targetKey: 'trimethoprim_sulfamethoxazole',
    targetNameTr: 'TMP-SMX (Bactrim)',
    alternativeBrand: 'MONUROL 3 G SASE',
    alternativeGeneric: 'Fosfomisin',
    alternativeAtc: 'J01XX01',
    alternativeLabelTr: 'Fosfomisin\'e Geç',
    rationaleTr: 'ENaC blokajı / hiperkalemi riski yoktur'
  },
  metoprolol: {
    targetKey: 'metoprolol',
    targetNameTr: 'Metoprolol',
    alternativeBrand: 'CONCOR 5 MG FILM KAPLI TABLET',
    alternativeGeneric: 'Bisoprolol',
    alternativeAtc: 'C07AB07',
    alternativeLabelTr: 'Bisoprolol\'e Geç',
    rationaleTr: 'CYP2D6 bağımsızdır; güçlü CYP2D6 inhibitörleriyle bradikardi/düşme riski artmaz (EJCP 2022)'
  },
  carvedilol: {
    targetKey: 'carvedilol',
    targetNameTr: 'Karvedilol',
    alternativeBrand: 'CONCOR 5 MG FILM KAPLI TABLET',
    alternativeGeneric: 'Bisoprolol',
    alternativeAtc: 'C07AB07',
    alternativeLabelTr: 'Bisoprolol\'e Geç',
    rationaleTr: 'CYP2D6 bağımsız beta-bloker alternatifi (düşme/bradikardi riskini azaltır)'
  },
  pantoprazole: {
    targetKey: 'pantoprazole',
    targetNameTr: 'Pantoprazol',
    alternativeBrand: 'FAMODIN 40 MG TABLET',
    alternativeGeneric: 'Famotidin',
    alternativeAtc: 'A02BA03',
    alternativeLabelTr: 'Famotidin (Aralıklı)\'e Geç',
    rationaleTr: 'Gastrik pH-bağımlı oral TKI (dasatinib/erlotinib/gefitinib) emilim kaybını önlemek için aralıklı H2RA'
  }
};

const QT_PARTNER_KEYS = new Set([
  'amiodarone', 'sotalol', 'dronedarone', 'flecainide', 'propafenone', 'quinidine', 'procainamide',
  'haloperidol', 'pimozide', 'chlorpromazine', 'ziprasidone', 'droperidol', 'domperidone', 'ondansetron',
  'citalopram', 'escitalopram', 'moxifloxacin', 'levofloxacin', 'ciprofloxacin', 'methadone', 'fluconazole',
  'hydroxychloroquine', 'chloroquine', 'arsenic trioxide', 'vandetanib', 'ribociclib', 'nilotinib'
]);

const NMBA_PARTNER_KEYS = new Set([
  'rocuronium', 'vecuronium', 'cisatracurium', 'atracurium', 'succinylcholine', 'suxamethonium', 'pancuronium', 'mivacurium'
]);

const SEROTONERGIC_OR_MAOI_PARTNERS = new Set([
  'moclobemide', 'linezolid', 'selegiline', 'rasagiline', 'phenelzine', 'tranylcypromine', 'safinamide',
  'methylene_blue', 'tramadol', 'meperidine', 'pethidine', 'fentanyl', 'methadone', 'tapentadol',
  'lithium', 'sumatriptan', 'zolmitriptan', 'rizatriptan', 'eletriptan',
  'fluoxetine', 'sertraline', 'paroxetine', 'citalopram', 'escitalopram', 'fluvoxamine',
  'venlafaxine', 'duloxetine', 'amitriptyline', 'clomipramine', 'imipramine', 'trazodone', 'mirtazapine', 'vortioxetine'
]);

const CYP2D6_PRODRUG_PARTNERS = new Set(['tamoxifen', 'codeine']);
const CYP2D6_STRONG_INHIBITOR_PARTNERS = new Set(['paroxetine', 'fluoxetine', 'bupropion', 'quinidine', 'terbinafine', 'duloxetine']);
const GASTRIC_PH_TKI_PARTNERS = new Set(['dasatinib', 'erlotinib', 'gefitinib', 'nilotinib', 'pazopanib', 'acalabrutinib', 'bosutinib']);

function selectContextSafeAlternative(
  targetKey: string,
  partnerKey: string,
  partnerAtc: string,
  ruleId: string,
  categories: string[]
): CdsSafeAlternativeSpec | null {
  const base = SAFE_ALTERNATIVES_MAP[targetKey];
  if (!base) return null;

  const pKey = partnerKey.toLowerCase();
  const pAtc = partnerAtc.toUpperCase();
  const catSet = new Set(categories.map(c => c.toUpperCase()));
  const rUp = ruleId.toUpperCase();

  // 1. Klaritromisin -> Azitromisin YALNIZCA CYP3A4/P-gp sorunlarında güvenlidir;
  //    QT/TdP veya NMBA uyarılarında Azitromisin de QT/NMBA riski taşıdığından önerilemez!
  if (targetKey === 'clarithromycin') {
    const isQtContext =
      catSet.has('QT_PROLONGATION') ||
      catSet.has('ARRHYTHMIA_TDP') ||
      rUp.includes('QT') ||
      QT_PARTNER_KEYS.has(pKey) ||
      pAtc.startsWith('C01B') ||
      pAtc === 'C07AA07' ||
      pAtc.startsWith('N05A');
    const isNmbaContext =
      catSet.has('NMBA_POTENTIATION') ||
      rUp.includes('NMBA') ||
      NMBA_PARTNER_KEYS.has(pKey) ||
      pAtc.startsWith('M03AC') ||
      pAtc.startsWith('M03AB');

    if (isNmbaContext) {
      // Makrolid/aminoglikozid/tetrasiklin yerine beta-laktam tercih edilir
      return {
        targetKey: 'clarithromycin',
        targetNameTr: 'Klaritromisin',
        alternativeBrand: 'LARGOPEN 1 G TABLET',
        alternativeGeneric: 'Amoksisilin',
        alternativeAtc: 'J01CA04',
        alternativeLabelTr: "Amoksisilin'e Geç",
        rationaleTr: 'NMBA blokajını potansiyalize etmez ve QTc uzatmaz'
      };
    }
    if (isQtContext) {
      return {
        targetKey: 'clarithromycin',
        targetNameTr: 'Klaritromisin',
        alternativeBrand: 'LARGOPEN 1 G TABLET',
        alternativeGeneric: 'Amoksisilin',
        alternativeAtc: 'J01CA04',
        alternativeLabelTr: "Amoksisilin'e Geç",
        rationaleTr: 'QTc uzatmaz (Azitromisin de CredibleMeds Known QT riski taşır)'
      };
    }
  }

  // 2. Fluoksetin / Paroksetin -> Venlafaksin (SNRI!) YALNIZCA CYP2D6 ön-ilaç (tamoksifen/kodein)
  //    uyarılarında geçerlidir; Serotonin Sendromu / MAOI / Linezolid / Tramadol / SSRI çiftlerinde KESİNLİKLE önerilmez!
  if (targetKey === 'fluoxetine' || targetKey === 'paroxetine') {
    const isSerotoninContext =
      catSet.has('SEROTONIN_SYNDROME') ||
      rUp.includes('SERO') ||
      SEROTONERGIC_OR_MAOI_PARTNERS.has(pKey) ||
      pAtc === 'J01XX08' ||
      pAtc.startsWith('N06AF') ||
      pAtc.startsWith('N06AG') ||
      pAtc.startsWith('N04BD') ||
      pAtc.startsWith('N06A') ||
      pAtc === 'N02AX02';
    if (isSerotoninContext) return null;
    if (pKey && !CYP2D6_PRODRUG_PARTNERS.has(pKey) && !catSet.has('CYP2D6_PRODRUG')) {
      return null;
    }
  }

  // 3. Simvastatin / Atorvastatin -> Pravastatin, Siklosporin ile OATP1B1 majör etkileşimi nedeniyle
  //    Siklosporin eşliğinde önerilmez (Fluvastatin düşük doz veya kesim değerlendirilir).
  if (targetKey === 'simvastatin' || targetKey === 'atorvastatin') {
    if (pKey === 'ciclosporin' || pKey === 'cyclosporine' || pAtc === 'L04AD01') {
      return {
        targetKey,
        targetNameTr: base.targetNameTr,
        alternativeBrand: 'LESCOL XL 80 MG TABLET',
        alternativeGeneric: 'Fluvastatin',
        alternativeAtc: 'C10AA04',
        alternativeLabelTr: "Fluvastatin'e Geç",
        rationaleTr: 'Siklosporinle CYP3A4/OATP1B1 etkileşimi en düşük statindir (AHA 2016)'
      };
    }
  }

  // 4. TMP-SMX -> Fosfomisin 3g saşe yalnızca komplike olmayan İYE / hiperkalemi bağlamında geçerlidir;
  //    Metotreksat (PJP profilaksisi / sistemik enfeksiyon) ile otomatik tek-tık Fosfomisin önerilmez.
  if (targetKey === 'trimethoprim_sulfamethoxazole') {
    if (pKey === 'methotrexate' || pAtc === 'L01BA01' || pAtc === 'L04AX03') {
      return null;
    }
  }

  // 5. NSAİİ -> Parasetamol: Varfarin ile kronik yüksek doz parasetamol de INR artırabildiğinden
  //    (PDDI D) otomatik tek-tık geçiş yerine düşük doz/izlem uyarısı gerekir — yalnızca kanama dışı / Triple Whammy bağlamında öner.
  if (['diclofenac', 'ibuprofen', 'naproxen', 'dexketoprofen'].includes(targetKey)) {
    if (pKey === 'warfarin' || pAtc === 'B01AA03') {
      return null;
    }
  }

  // 6. Metoprolol / Karvedilol -> Bisoprolol YALNIZCA CYP2D6 inhibitörü bağlamında önerilir
  //    (Verapamil/Diltiazem AV blok uyarısında Bisoprolol de aynı AV blok riskini taşır!)
  if (targetKey === 'metoprolol' || targetKey === 'carvedilol') {
    const isCyp2d6Context =
      rUp.includes('CYP2D6') ||
      rUp.includes('FALL') ||
      CYP2D6_STRONG_INHIBITOR_PARTNERS.has(pKey);
    if (!isCyp2d6Context) {
      return null;
    }
  }

  // 7. PPİ -> Famotidin (aralıklı H2RA) YALNIZCA gastrik pH bağımlı oral TKI bağlamında önerilir
  if (targetKey === 'pantoprazole') {
    if (!GASTRIC_PH_TKI_PARTNERS.has(pKey) && !rUp.includes('TKI_PPI') && !rUp.includes('GASTRIC_PH')) {
      return null;
    }
  }
  if ((targetKey === 'omeprazole' || targetKey === 'esomeprazole') && (GASTRIC_PH_TKI_PARTNERS.has(pKey) || rUp.includes('TKI_PPI'))) {
    // Gastrik pH bağımlı TKI'lerde Pantoprazol de pH yükselttiği için Famotidin önerilmelidir!
    return {
      targetKey,
      targetNameTr: base.targetNameTr,
      alternativeBrand: 'FAMODIN 40 MG TABLET',
      alternativeGeneric: 'Famotidin',
      alternativeAtc: 'A02BA03',
      alternativeLabelTr: "Famotidin (Aralıklı)'e Geç",
      rationaleTr: 'Tüm PPİ\'ler gastrik pH\'ı artırarak TKI emilimini düşürür; zaman-aralıklı H2RA tercih edilir (Carollo 2024)'
    };
  }

  return base;
}

/**
 * Bir etkileşim çifti veya uyarısı için bağlam-duyarlı, tek tıkla uygulanabilir CDS Hooks `suggestions[]` üretir.
 */
export function buildCdsHookSuggestions(params: {
  cardId: string;
  ruleId?: string;
  interactionCategories?: string[];
  drugAKey?: string;
  drugABrand?: string;
  drugAAtc?: string;
  drugBKey?: string;
  drugBBrand?: string;
  drugBAtc?: string;
  missingLabs?: Array<{ labelTr: string; loincCode: string | null }>;
}): CdsHookActionSuggestion[] {
  const out: CdsHookActionSuggestion[] = [];
  const keyA = String(params.drugAKey || '').toLowerCase();
  const keyB = String(params.drugBKey || '').toLowerCase();
  const atcA = String(params.drugAAtc || '').toUpperCase();
  const atcB = String(params.drugBAtc || '').toUpperCase();
  const ruleId = String(params.ruleId || params.cardId || '');
  const categories = Array.isArray(params.interactionCategories) ? params.interactionCategories : [];

  // 1. Bağlam-duyarlı Güvenli Alternatife Geç önerisi (öncelikli eylem!)
  const altA = selectContextSafeAlternative(keyA, keyB, atcB, ruleId, categories);
  const altB = selectContextSafeAlternative(keyB, keyA, atcA, ruleId, categories);
  if (altA) {
    out.push({
      id: `${params.cardId}-switch-a`,
      actionType: 'SWITCH_ALTERNATIVE',
      labelTr: altA.alternativeLabelTr,
      targetDrugKey: keyA,
      targetDrugBrand: params.drugABrand,
      targetDrugAtc: params.drugAAtc,
      replacementBrand: altA.alternativeBrand,
      replacementGeneric: altA.alternativeGeneric,
      replacementAtc: altA.alternativeAtc
    });
  } else if (altB) {
    out.push({
      id: `${params.cardId}-switch-b`,
      actionType: 'SWITCH_ALTERNATIVE',
      labelTr: altB.alternativeLabelTr,
      targetDrugKey: keyB,
      targetDrugBrand: params.drugBBrand,
      targetDrugAtc: params.drugBAtc,
      replacementBrand: altB.alternativeBrand,
      replacementGeneric: altB.alternativeGeneric,
      replacementAtc: altB.alternativeAtc
    });
  }

  // 2. İlacı Kaldır (tetikleyici / ikinci ilaç)
  const removableBrand = params.drugBBrand || params.drugABrand;
  const removableAtc = params.drugBBrand ? params.drugBAtc : params.drugAAtc;
  const removableKey = params.drugBBrand ? keyB : keyA;
  if (removableBrand) {
    out.push({
      id: `${params.cardId}-remove`,
      actionType: 'REMOVE_DRUG',
      labelTr: `${removableBrand.split(' ')[0]} Kaldır`,
      targetDrugKey: removableKey,
      targetDrugBrand: removableBrand,
      targetDrugAtc: removableAtc
    });
  }

  // 3. Eksik Lab / İzlem Notuna Ekle (çevrimdışı missing_context_fallback)
  if (Array.isArray(params.missingLabs) && params.missingLabs.length > 0) {
    const lab = params.missingLabs[0];
    const loincPart = lab.loincCode ? ` [LOINC ${lab.loincCode}]` : '';
    out.push({
      id: `${params.cardId}-lab`,
      actionType: 'ADD_LAB_ORDER',
      labelTr: `İzlem Ekle: ${lab.labelTr}`,
      labOrderText: `İzlem İstemi: ${lab.labelTr}${loincPart}`,
      loincCode: lab.loincCode
    });
  }

  return out;
}

const OVERRIDE_LOG_STORAGE_KEY = 'klinik_cds_override_audit_v1';
const OVERRIDE_LOG_IDB_KEY = 'cds_override_audit_log_v2';

export interface OverrideRuleMetric {
  ruleId: string;
  pairSample: string;
  count: number;
  topReasonCode: string;
  overrideRatePct: number | null;
  highNoiseFlag: boolean;
}

export interface OverrideAnalyticsReport {
  totalOverrides: number;
  uniqueRulesCount: number;
  byReason: Record<string, number>;
  byRule: OverrideRuleMetric[];
  highNoiseRules: OverrideRuleMetric[];
}

export type PeerReviewerRole = 'clinical_pharmacologist' | 'clinical_pharmacist';
export type PeerReviewDecision = 'APPROVED' | 'REVISION_REQUIRED' | 'REJECTED';

export interface PeerReviewSignoffPacket {
  schemaVersion: '1.0';
  monographId: string;
  canonicalPairKey?: string;
  reviewerRole: PeerReviewerRole;
  reviewerName: string;
  credentialId: string;
  institution?: string;
  decision: PeerReviewDecision;
  reviewedAtIso: string;
  notes?: string;
  contentSha256?: string;
}

export interface DualPeerReviewValidationResult {
  eligibleForPeerReviewedStatus: boolean;
  targetReviewStatus: 'peer_reviewed_approved' | 'author_draft_unreviewed';
  errors: string[];
  signoffSummaryTr: string;
}

export function loadOverrideAuditLog(): OverrideAuditLogEntry[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(OVERRIDE_LOG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as OverrideAuditLogEntry[];
      }
    }
  } catch {
    // Çevrimdışı/Node ortamında sessiz geç
  }
  return [];
}

/**
 * IndexedDB kalıcı deposundan tam (200 kayıt sınırı olmayan) override denetim geçmişini yükler
 * ve localStorage ile birleştirerek tekilleştirir.
 */
export async function loadOverrideAuditLogAsync(): Promise<OverrideAuditLogEntry[]> {
  const localEntries = loadOverrideAuditLog();
  let idbEntries: OverrideAuditLogEntry[] = [];
  try {
    const stored = await getStoredMeta<OverrideAuditLogEntry[]>(OVERRIDE_LOG_IDB_KEY);
    if (Array.isArray(stored)) {
      idbEntries = stored;
    }
  } catch {
    // Node/IDB yok ortamında localStorage ile devam
  }

  const seen = new Set<string>();
  const merged: OverrideAuditLogEntry[] = [];
  for (const item of [...localEntries, ...idbEntries]) {
    if (!item || !item.ruleId) continue;
    const key = `${item.cardUuid}::${item.ruleId}::${item.timestampIso}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  merged.sort((a, b) => String(b.timestampIso || '').localeCompare(String(a.timestampIso || '')));
  return merged;
}

async function persistOverrideEntryToIndexedDB(entry: OverrideAuditLogEntry): Promise<void> {
  try {
    const existing = await getStoredMeta<OverrideAuditLogEntry[]>(OVERRIDE_LOG_IDB_KEY);
    const list = Array.isArray(existing) ? existing : [];
    const dedupKey = `${entry.cardUuid}::${entry.ruleId}::${entry.timestampIso}`;
    const alreadyExists = list.some(e => `${e.cardUuid}::${e.ruleId}::${e.timestampIso}` === dedupKey);
    const next = alreadyExists ? list : [entry, ...list];
    await putStoredMeta(OVERRIDE_LOG_IDB_KEY, next);
  } catch {
    // IndexedDB desteklenmeyen ortamda sessiz geç
  }
}

export function recordOverrideAuditEntry(entry: Omit<OverrideAuditLogEntry, 'timestampIso'>): OverrideAuditLogEntry {
  const full: OverrideAuditLogEntry = {
    ...entry,
    timestampIso: new Date().toISOString()
  };
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = loadOverrideAuditLog();
      const updated = [full, ...existing].slice(0, 500);
      localStorage.setItem(OVERRIDE_LOG_STORAGE_KEY, JSON.stringify(updated));
    }
  } catch {
    // Kota/Node ortamı yoksay
  }
  void persistOverrideEntryToIndexedDB(full);
  return full;
}

/**
 * Alarm yorgunluğu (alert fatigue) analitiği:
 * Kural bazında geçersiz kılma sıklığını, baskın gerekçeyi ve yüksek gürültülü kuralları hesaplar
 * (>= %90 geçersiz kılma oranı [en az 3 olay] veya maruziyet sayacı yoksa >= 5 tekrarlı override).
 */
export function computeOverrideAnalytics(
  entries: OverrideAuditLogEntry[],
  ruleExposureCounts?: Record<string, number>
): OverrideAnalyticsReport {
  const byReason: Record<string, number> = {};
  const ruleBuckets = new Map<string, { pairSample: string; count: number; reasons: Record<string, number> }>();

  for (const e of entries) {
    if (!e || !e.ruleId) continue;
    const reason = e.overrideCode || 'unspecified';
    byReason[reason] = (byReason[reason] || 0) + 1;

    const bucket = ruleBuckets.get(e.ruleId) || {
      pairSample: e.pairLabel || e.ruleId,
      count: 0,
      reasons: {}
    };
    bucket.count += 1;
    bucket.reasons[reason] = (bucket.reasons[reason] || 0) + 1;
    if (!bucket.pairSample && e.pairLabel) bucket.pairSample = e.pairLabel;
    ruleBuckets.set(e.ruleId, bucket);
  }

  const byRule: OverrideRuleMetric[] = [];
  for (const [ruleId, bucket] of ruleBuckets.entries()) {
    let topReasonCode = 'unspecified';
    let topReasonCount = -1;
    for (const [code, cnt] of Object.entries(bucket.reasons)) {
      if (cnt > topReasonCount) {
        topReasonCount = cnt;
        topReasonCode = code;
      }
    }
    const exposures = ruleExposureCounts?.[ruleId];
    const overrideRatePct =
      typeof exposures === 'number' && exposures > 0
        ? Math.min(100, Math.round((bucket.count / exposures) * 1000) / 10)
        : null;
    const highNoiseFlag =
      overrideRatePct !== null
        ? overrideRatePct >= 90 && bucket.count >= 3
        : bucket.count >= 5;

    byRule.push({
      ruleId,
      pairSample: bucket.pairSample,
      count: bucket.count,
      topReasonCode,
      overrideRatePct,
      highNoiseFlag
    });
  }

  byRule.sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId));

  return {
    totalOverrides: entries.length,
    uniqueRulesCount: byRule.length,
    byReason,
    byRule,
    highNoiseRules: byRule.filter(r => r.highNoiseFlag)
  };
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Kurumsal klinik denetim / P&T komitesi incelemesi için RFC 4180 CSV dışa aktarımı üretir.
 */
export function exportOverrideAuditCsv(entries: OverrideAuditLogEntry[]): string {
  const headers = ['timestamp_iso', 'card_uuid', 'rule_id', 'pair_label', 'override_code', 'override_display', 'note'];
  const lines = [headers.join(',')];
  for (const e of entries) {
    lines.push([
      escapeCsvCell(e.timestampIso),
      escapeCsvCell(e.cardUuid),
      escapeCsvCell(e.ruleId),
      escapeCsvCell(e.pairLabel),
      escapeCsvCell(e.overrideCode),
      escapeCsvCell(e.overrideDisplay),
      escapeCsvCell(e.note || '')
    ].join(','));
  }
  return lines.join('\n');
}

/**
 * Analitik özeti içeren JSON denetim raporu üretir.
 */
export function exportOverrideAuditJson(
  entries: OverrideAuditLogEntry[],
  ruleExposureCounts?: Record<string, number>
): string {
  return JSON.stringify({
    schemaVersion: '1.0',
    generatedAtIso: new Date().toISOString(),
    analytics: computeOverrideAnalytics(entries, ruleExposureCounts),
    entries
  }, null, 2);
}

/**
 * İkili Bağımsız Hakem (1 Klinik Farmakolog + 1 Klinik Eczacı) dışa aktarım onay paketi oluşturur.
 */
export function buildPeerReviewExportPacket(params: {
  monographId: string;
  canonicalPairKey?: string;
  reviewerRole: PeerReviewerRole;
  reviewerName: string;
  credentialId: string;
  institution?: string;
  decision: PeerReviewDecision;
  notes?: string;
  contentSha256?: string;
  reviewedAtIso?: string;
}): PeerReviewSignoffPacket {
  return {
    schemaVersion: '1.0',
    monographId: String(params.monographId || '').trim(),
    canonicalPairKey: params.canonicalPairKey ? String(params.canonicalPairKey).trim() : undefined,
    reviewerRole: params.reviewerRole,
    reviewerName: String(params.reviewerName || '').trim(),
    credentialId: String(params.credentialId || '').trim(),
    institution: params.institution ? String(params.institution).trim() : undefined,
    decision: params.decision,
    reviewedAtIso: params.reviewedAtIso || new Date().toISOString(),
    notes: params.notes ? String(params.notes).trim() : undefined,
    contentSha256: params.contentSha256 ? String(params.contentSha256).trim() : undefined
  };
}

/**
 * Bir monografın `author_draft_unreviewed` durumundan `peer_reviewed_approved` durumuna geçebilmesi için
 * iki FARKLI ve bağımsız uzmanın (1 Klinik Farmakolog + 1 Klinik Eczacı) eksiksiz onayını zorunlu kılar.
 */
export function validateDualPeerReviewSignoff(
  packetA: PeerReviewSignoffPacket,
  packetB: PeerReviewSignoffPacket
): DualPeerReviewValidationResult {
  const errors: string[] = [];
  const isoRe = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2}))?$/;

  if (!packetA?.monographId || !packetB?.monographId) {
    errors.push('Her iki onay paketinde geçerli monographId zorunludur.');
  } else if (packetA.monographId !== packetB.monographId) {
    errors.push(`Monograf ID uyuşmazlığı: ${packetA.monographId} != ${packetB.monographId}`);
  }

  if (packetA.contentSha256 && packetB.contentSha256 && packetA.contentSha256 !== packetB.contentSha256) {
    errors.push('İki hakemin onayladığı içerik SHA-256 özeti birbirinden farklı.');
  }

  const roles = new Set([packetA.reviewerRole, packetB.reviewerRole]);
  if (!roles.has('clinical_pharmacologist') || !roles.has('clinical_pharmacist')) {
    errors.push('İkili onay için 1 Klinik Farmakolog ve 1 Klinik Eczacı imzası zorunludur.');
  }

  const norm = (s: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!norm(packetA.reviewerName) || !norm(packetB.reviewerName)) {
    errors.push('Her iki hakemin ad-soyad bilgisi doldurulmalıdır.');
  } else if (norm(packetA.reviewerName) === norm(packetB.reviewerName)) {
    errors.push('Öz-onay engellendi: İki hakem aynı kişi olamaz (ad-soyad çakışması).');
  }

  if (String(packetA.credentialId || '').trim().length < 4 || String(packetB.credentialId || '').trim().length < 4) {
    errors.push('Her iki hakem için geçerli sicil / ORCID / diploma numarası (>=4 karakter) zorunludur.');
  } else if (norm(packetA.credentialId) === norm(packetB.credentialId)) {
    errors.push('Öz-onay engellendi: İki hakemin sicil / ORCID numarası aynı olamaz.');
  }

  if (packetA.decision !== 'APPROVED' || packetB.decision !== 'APPROVED') {
    errors.push(`Her iki hakem kararı APPROVED olmalıdır (mevcut: ${packetA.decision}, ${packetB.decision}).`);
  }

  if (!isoRe.test(String(packetA.reviewedAtIso || '')) || !isoRe.test(String(packetB.reviewedAtIso || ''))) {
    errors.push('Hakem onay tarihleri geçerli ISO-8601 biçiminde olmalıdır.');
  }

  const ok = errors.length === 0;
  return {
    eligibleForPeerReviewedStatus: ok,
    targetReviewStatus: ok ? 'peer_reviewed_approved' : 'author_draft_unreviewed',
    errors,
    signoffSummaryTr: ok
      ? `İkili bağımsız hakem onayı doğrulandı (${packetA.monographId}: ${packetA.reviewerName} [${packetA.reviewerRole}] + ${packetB.reviewerName} [${packetB.reviewerRole}]).`
      : `Hakem onayı tamamlanmadı (${errors.length} eksik/engel); durum author_draft_unreviewed olarak korundu.`
  };
}

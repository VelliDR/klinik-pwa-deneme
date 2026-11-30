/**
 * CDS HOOKS EYLEME DÖNÜK ÖNERİLER (SUGGESTIONS[]) & KODLU OVERRIDE DENETİM GÜNLÜĞÜ (FAZ 4)
 *
 * Bilimsel Dayanaklar:
 * - HL7 CDS Hooks 2.0 `suggestions[]` & `overrideReasons[]`
 * - Payne TH et al., JAMIA 2015; Russ AL et al., JAMIA 2014; Marcilly R et al., JBI 2018
 * - Tilson H et al., AJHP 2016 (3 görsel davranış + düşük bilişsel yük)
 */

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

export function recordOverrideAuditEntry(entry: Omit<OverrideAuditLogEntry, 'timestampIso'>): OverrideAuditLogEntry {
  const full: OverrideAuditLogEntry = {
    ...entry,
    timestampIso: new Date().toISOString()
  };
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = loadOverrideAuditLog();
      const updated = [full, ...existing].slice(0, 200);
      localStorage.setItem(OVERRIDE_LOG_STORAGE_KEY, JSON.stringify(updated));
    }
  } catch {
    // Kota/Node ortamı yoksay
  }
  return full;
}

import assert from 'assert';
import {
  OFFLINE_RXNORM_CONCEPTS,
  resolveToRxNormConcept
} from '../src/engines/rxNormMappingEngine';
import { evaluatePrescriptionInteractions } from '../src/engines/interactionTierEngine';
import { ensureDdiMatrixReady } from '../src/engines/ddiMatrixEngine';
import {
  ensurePddiMonographsReady,
  evaluatePddiMonographsForPrescription
} from '../src/engines/pddiMonographEngine';
import {
  ensureSupplementCatalogReady,
  evaluateSupplementInteractions
} from '../src/engines/supplementInteractionEngine';
import {
  evaluateUnifiedPrescriptionSafety,
  renderQuickSafetySummaryHTML,
  renderPddiMonographsHTML
} from '../src/engines/unifiedSafetyOrchestrator';
import {
  calculateStaticAucr,
  evaluateLivePrescriptionAucr,
  calculateGeriatricDbi
} from '../src/engines/advancedPharmacologyEngine';
import {
  calculateDipsScore,
  calculateBabineHdiScore,
  calculateRucamScore
} from '../src/engines/causalityAssessmentEngine';
import {
  buildCdsHookSuggestions,
  computeOverrideAnalytics,
  exportOverrideAuditCsv,
  exportOverrideAuditJson,
  buildPeerReviewExportPacket,
  validateDualPeerReviewSignoff,
  type OverrideAuditLogEntry
} from '../src/engines/cdsHooksActionEngine';
import type { SelectedDrugItem } from '../src/types/clinical';

console.log('===================================================================');
console.log('📊 EXTERNAL LITERATURE BENCHMARK SUITE (FAZ 6–9: DDI & HDI)');
console.log('===================================================================');

await ensureDdiMatrixReady();
const pddiBundle = await ensurePddiMonographsReady();
await ensureSupplementCatalogReady();

assert.ok(pddiBundle && pddiBundle.monographs.length >= 4000, 'W3C PDDI-CDS kataloğu yüklenmeli (>=4000 monograf)');
assert.ok(OFFLINE_RXNORM_CONCEPTS.length >= 260, `RxNorm kavram sayısı >=260 olmalı (mevcut: ${OFFLINE_RXNORM_CONCEPTS.length})`);

// Yardımcı ilaç kurucu
function mkDrug(brand: string, generic: string, atcCode: string, extras?: Partial<SelectedDrugItem>): SelectedDrugItem {
  return {
    brand,
    generic,
    atcCode,
    ...extras
  };
}

// ============================================================================
// 1. KARŞILAŞTIRMALI DDI DUYARLILIK / ÖZGÜLLÜK BENCHMARK MATRİSİ (TP / TN / FP / FN)
//    Kaynaklar: Malavé 2025 (CPT), Carollo 2024, Bossaer 2022, Pehlivanli 2022,
//               EJCP 2022 (PMID:35871665), PMC7417902, EHRA 2021, FDA Safety
// ============================================================================
console.log('\n--- 1. DDI DUYARLILIK & ÖZGÜLLÜK BENCHMARK MATRİSİ (TP / TN) ---');

interface DdiBenchmarkCase {
  id: string;
  source: string;
  expectedInterruptive: boolean; // true = TP (Tier 1/2 veya X/D), false = TN (Negatif Kontrol: 0 interruptive)
  drugs: SelectedDrugItem[];
  context?: Parameters<typeof evaluateUnifiedPrescriptionSafety>[1];
  expectedRuleSubstring?: string;
}

const DDI_BENCHMARK_CASES: DdiBenchmarkCase[] = [
  // --- POZİTİF VAKALAR (TRUE POSITIVES) ---
  {
    id: 'TP-01',
    source: 'Malavé 2025 (CPT) — Fluoksetin güçlü CYP2C19 inhibitörü + Klopidogrel',
    expectedInterruptive: true,
    drugs: [
      mkDrug('PLAVIX 75 MG TABLET', 'Klopidogrel', 'B01AC04'),
      mkDrug('PROZAC 20 MG KAPSUL', 'Fluoksetin', 'N06AB03')
    ]
  },
  {
    id: 'TP-02',
    source: 'CPIC 2022 / Malavé 2025 — Omeprazol + Klopidogrel (zaman ayrımı etkisiz)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('PLAVIX 75 MG TABLET', 'Klopidogrel', 'B01AC04'),
      mkDrug('OMEPROL 20 MG KAPSUL', 'Omeprazol', 'A02BC01', { timingSeparated2to4h: true })
    ],
    expectedRuleSubstring: 'CLOPIDOGREL'
  },
  {
    id: 'TP-03',
    source: 'Carollo 2024 / Bossaer 2022 — Dasatinib + Omeprazol (Gastrik pH emilim kaybı)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('SPRYCEL 100 MG TABLET', 'Dasatinib', 'L01EA02'),
      mkDrug('OMEPROL 20 MG KAPSUL', 'Omeprazol', 'A02BC01', { timingSeparated2to4h: true })
    ],
    expectedRuleSubstring: 'ONC_TKI_GASTRIC_PH_PPI_001'
  },
  {
    id: 'TP-04',
    source: 'Carollo 2024 / Bossaer 2022 — Erlotinib + Pantoprazol (Tüm PPİ sınıfı)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('TARCEVA 150 MG TABLET', 'Erlotinib', 'L01EB02'),
      mkDrug('PANTPAS 40 MG TABLET', 'Pantoprazol', 'A02BC02')
    ],
    expectedRuleSubstring: 'ONC_TKI_GASTRIC_PH_PPI_001'
  },
  {
    id: 'TP-05',
    source: 'FDA Boxed Warning / Camidge 2005 — Kapesitabin + Varfarin (Tier 1 Hard Stop)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('XELODA 500 MG TABLET', 'Kapesitabin', 'L01BC06'),
      mkDrug('COUMADIN 5 MG TABLET', 'Varfarin', 'B01AA03')
    ],
    expectedRuleSubstring: 'ONC_CAPECITABINE_WARFARIN_001'
  },
  {
    id: 'TP-06',
    source: 'Carollo 2024 — Venetoklaks + Klaritromisin (Güçlü CYP3A4 inh -> TLS Hard Stop)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('VENCLYXTO 100 MG TABLET', 'Venetoklaks', 'L01XX52'),
      mkDrug('KLACID 500 MG TABLET', 'Klaritromisin', 'J01FA09')
    ],
    expectedRuleSubstring: 'ONC_ORAL_CYP3A4_INH'
  },
  {
    id: 'TP-07',
    source: 'Carollo 2024 — İbrutinib + Vorikonazol (Güçlü CYP3A4 inh -> kanama/AF)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('IMBRUVICA 140 MG KAPSUL', 'İbrutinib', 'L01EL01'),
      mkDrug('VFEND 200 MG TABLET', 'Vorikonazol', 'J02AC03')
    ],
    expectedRuleSubstring: 'ONC_ORAL_CYP3A4_INH'
  },
  {
    id: 'TP-08',
    source: 'Carollo 2024 — İmatinib + Rifampisin (Güçlü CYP3A4 indükleyici -> etkinlik kaybı)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('GLIVEC 400 MG TABLET', 'İmatinib', 'L01EA01'),
      mkDrug('RIFCAP 300 MG KAPSUL', 'Rifampisin', 'J04AB02')
    ],
    expectedRuleSubstring: 'ONC_ORAL_CYP3A4_IND'
  },
  {
    id: 'TP-09',
    source: 'Pehlivanli 2022 — Everolimus + Vorikonazol (Böbrek nakli mTOR toksisitesi)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('CERTICAN 0.75 MG TABLET', 'Everolimus', 'L04AH02'),
      mkDrug('VFEND 200 MG TABLET', 'Vorikonazol', 'J02AC03')
    ],
    expectedRuleSubstring: 'TRANSPLANT_MTOR_CYP3A4'
  },
  {
    id: 'TP-10',
    source: 'Pehlivanli 2022 — Sirolimus + Rifampisin (Graft rejeksiyonu riski)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('RAPAMUNE 1 MG TABLET', 'Sirolimus', 'L04AH01'),
      mkDrug('RIFCAP 300 MG KAPSUL', 'Rifampisin', 'J04AB02')
    ],
    expectedRuleSubstring: 'TRANSPLANT_MTOR_CYP3A4'
  },
  {
    id: 'TP-11',
    source: 'EJCP 2022 (PMID:35871665) — Metoprolol + Paroksetin (CYP2D6 bradikardi/düşme)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('BELOC ZOK 50 MG TABLET', 'Metoprolol', 'C07AB02'),
      mkDrug('PAXIL 20 MG TABLET', 'Paroksetin', 'N06AB05')
    ],
    expectedRuleSubstring: 'CYP2D6_METOPROLOL_FALL_001'
  },
  {
    id: 'TP-12',
    source: 'PMC7417902 — 3-İlaçlı Çift Yolak: Apiksaban + Flukonazol (CYP3A4) + Amiodaron (P-gp)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('ELIQUIS 5 MG TABLET', 'Apiksaban', 'B01AF02'),
      mkDrug('FLUCAN 150 MG KAPSUL', 'Flukonazol', 'J02AC01'),
      mkDrug('CORDARONE 200 MG TABLET', 'Amiodaron', 'C01BD01')
    ],
    context: { egfr: 38 },
    expectedRuleSubstring: 'DUAL_PATHWAY_CYP3A4_PGP_APIXABAN'
  },
  {
    id: 'TP-13',
    source: 'FDA Safety Warning (PMID:32611956) — Sofosbuvir + Amiodaron (Ölümcül bradikardi)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('SOVALDI 400 MG TABLET', 'Sofosbuvir', 'J05AP08'),
      mkDrug('CORDARONE 200 MG TABLET', 'Amiodaron', 'C01BD01')
    ],
    expectedRuleSubstring: 'HCV_SOFOSBUVIR_AMIODARONE_001'
  },
  {
    id: 'TP-14',
    source: 'AHA 2016 (PMID:27754879) — Simvastatin + Klaritromisin (Rabdomiyoliz Hard Stop)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('ZOCOR 40 MG TABLET', 'Simvastatin', 'C10AA01'),
      mkDrug('KLACID 500 MG TABLET', 'Klaritromisin', 'J01FA09')
    ]
  },
  {
    id: 'TP-15',
    source: 'Antoniou BMJ 2011 / CMAJ 2015 — Spironolakton + TMP-SMX (Hiperkalemi / Ani ölüm)',
    expectedInterruptive: true,
    drugs: [
      mkDrug('ALDACTONE 25 MG TABLET', 'Spironolakton', 'C03DA01'),
      mkDrug('BACTRIM 800/160 MG TABLET', 'Trimetoprim + Sulfametoksazol', 'J01EE01')
    ]
  },

  // --- NEGATİF KONTROLLER (TRUE NEGATIVES — SIFIR KESİNTİLİ / YANLIŞ POZİTİF ALARM) ---
  {
    id: 'TN-01',
    source: 'Malavé 2025 / CPIC — Pantoprazol + Klopidogrel (Güvenli PPİ kontrolü)',
    expectedInterruptive: false,
    drugs: [
      mkDrug('PLAVIX 75 MG TABLET', 'Klopidogrel', 'B01AC04'),
      mkDrug('PANTPAS 40 MG TABLET', 'Pantoprazol', 'A02BC02')
    ]
  },
  {
    id: 'TN-02',
    source: 'Malavé 2025 — Pantoprazol + Sitalopram (CYP2C19 negatif kontrolü)',
    expectedInterruptive: false,
    drugs: [
      mkDrug('CIPRAM 20 MG TABLET', 'Sitalopram', 'N06AB04'),
      mkDrug('PANTPAS 40 MG TABLET', 'Pantoprazol', 'A02BC02')
    ]
  },
  {
    id: 'TN-03',
    source: 'Malavé 2025 — Pantoprazol + Varfarin (CYP2C19/2C9 negatif kontrolü)',
    expectedInterruptive: false,
    drugs: [
      mkDrug('COUMADIN 5 MG TABLET', 'Varfarin', 'B01AA03'),
      mkDrug('PANTPAS 40 MG TABLET', 'Pantoprazol', 'A02BC02')
    ]
  },
  {
    id: 'TN-04',
    source: 'Carollo 2024 / Bossaer 2022 — İmatinib + Omeprazol (pH-bağımsız TKI negatif kontrolü)',
    expectedInterruptive: false,
    drugs: [
      mkDrug('GLIVEC 400 MG TABLET', 'İmatinib', 'L01EA01'),
      mkDrug('OMEPROL 20 MG KAPSUL', 'Omeprazol', 'A02BC01')
    ]
  },
  {
    id: 'TN-05',
    source: 'Carollo 2024 — Ponatinib + Omeprazol (pH-bağımsız TKI negatif kontrolü)',
    expectedInterruptive: false,
    drugs: [
      mkDrug('ICLUSIG 45 MG TABLET', 'Ponatinib', 'L01EA05'),
      mkDrug('OMEPROL 20 MG KAPSUL', 'Omeprazol', 'A02BC01')
    ]
  },
  {
    id: 'TN-06',
    source: 'EJCP 2022 — Bisoprolol + Fluoksetin (CYP2D6-bağımsız beta-bloker negatif kontrolü)',
    expectedInterruptive: false,
    drugs: [
      mkDrug('CONCOR 5 MG TABLET', 'Bisoprolol', 'C07AB07'),
      mkDrug('PROZAC 20 MG KAPSUL', 'Fluoksetin', 'N06AB03')
    ]
  },
  {
    id: 'TN-07',
    source: 'EJCP 2022 — Atenolol + Paroksetin (Renal atılımlı beta-bloker negatif kontrolü)',
    expectedInterruptive: false,
    drugs: [
      mkDrug('TENSINOR 50 MG TABLET', 'Atenolol', 'C07AB03'),
      mkDrug('PAXIL 20 MG TABLET', 'Paroksetin', 'N06AB05')
    ]
  },
  {
    id: 'TN-08',
    source: 'AHA 2016 — Azitromisin + Simvastatin (CYP3A4-bağımsız makrolid negatif kontrolü)',
    expectedInterruptive: false,
    drugs: [
      mkDrug('AZITRO 500 MG TABLET', 'Azitromisin', 'J01FA10'),
      mkDrug('ZOCOR 40 MG TABLET', 'Simvastatin', 'C10AA01')
    ]
  },
  {
    id: 'TN-09',
    source: 'AHA 2016 — Azitromisin + Atorvastatin (CYP3A4-bağımsız makrolid negatif kontrolü)',
    expectedInterruptive: false,
    drugs: [
      mkDrug('AZITRO 500 MG TABLET', 'Azitromisin', 'J01FA10'),
      mkDrug('LIPITOR 20 MG TABLET', 'Atorvastatin', 'C10AA05')
    ]
  },
  {
    id: 'TN-10',
    source: 'Zaman Ayrımı Etkin — Siprofloksasin + Kalsiyum (ORAL_GI_ONLY, 2-4 saat ayrılmış)',
    expectedInterruptive: false,
    drugs: [
      mkDrug('CIPRO 500 MG TABLET', 'Siprofloksasin', 'J01MA02', { timingSeparated2to4h: true }),
      mkDrug('CALCIDAY 1000 MG TABLET', 'Kalsiyum Karbonat', 'A12AA04', { timingSeparated2to4h: true })
    ]
  }
];

let tp = 0, tn = 0, fp = 0, fn = 0;
const failures: string[] = [];

const tier1Of = (r: { alerts: Array<{ tier: number; ruleId: string }> }) => r.alerts.filter(a => a.tier === 1);
const tier2Of = (r: { alerts: Array<{ tier: number; ruleId: string }> }) => r.alerts.filter(a => a.tier === 2);
const tier3Of = (r: { alerts: Array<{ tier: number; ruleId: string }> }) => r.alerts.filter(a => a.tier === 3);

for (const tc of DDI_BENCHMARK_CASES) {
  const res = evaluateUnifiedPrescriptionSafety(tc.drugs, tc.context || {});
  const t1 = tier1Of(res.interactions);
  const t2 = tier2Of(res.interactions);
  const hasInterruptiveTier = t1.length > 0 || t2.length > 0;
  const hasInterruptivePddi = res.pddiMatches.some(m => m.escalatedTier === 'X' || m.escalatedTier === 'D');
  const firedInterruptive = hasInterruptiveTier || hasInterruptivePddi;

  if (tc.expectedInterruptive) {
    if (firedInterruptive) {
      tp++;
      if (tc.expectedRuleSubstring) {
        const allIds = [
          ...res.interactions.alerts.map(a => a.ruleId),
          ...res.pddiMatches.map(m => m.monograph.monograph_id),
          ...res.pddiMatches.map(m => m.monograph.canonical_pair_key)
        ];
        if (!allIds.some(id => id.toUpperCase().includes(tc.expectedRuleSubstring!.toUpperCase()))) {
          failures.push(`${tc.id}: Beklenen kural (${tc.expectedRuleSubstring}) bulunamadı; bulunanlar: ${allIds.join(', ')}`);
        }
      }
    } else {
      fn++;
      failures.push(`${tc.id} [FN]: ${tc.source} — beklenen kesintili alarm TETİKLENMEDİ`);
    }
  } else {
    if (!firedInterruptive) {
      tn++;
    } else {
      fp++;
      const firedIds = [
        ...t1.map(a => `T1:${a.ruleId}`),
        ...t2.map(a => `T2:${a.ruleId}`),
        ...res.pddiMatches.filter(m => m.escalatedTier === 'X' || m.escalatedTier === 'D').map(m => `PDDI(${m.escalatedTier}):${m.monograph.canonical_pair_key}`)
      ];
      failures.push(`${tc.id} [FP]: ${tc.source} — yanlış pozitif alarm: ${firedIds.join(', ')}`);
    }
  }
}

const sensitivity = (tp / (tp + fn)) * 100;
const specificity = (tn / (tn + fp)) * 100;
const ppv = (tp / Math.max(1, tp + fp)) * 100;
const npv = (tn / Math.max(1, tn + fn)) * 100;

console.log(`✓ DDI Benchmark Karışıklık Matrisi: TP=${tp}, TN=${tn}, FP=${fp}, FN=${fn}`);
console.log(`  • Duyarlılık (Sensitivity): %${sensitivity.toFixed(1)} | Özgüllük (Specificity): %${specificity.toFixed(1)}`);
console.log(`  • PPD (PPV): %${ppv.toFixed(1)} | NPD (NPV): %${npv.toFixed(1)}`);
assert.strictEqual(failures.length, 0, `DDI Benchmark başarısızlıkları:\n  - ${failures.join('\n  - ')}`);
assert.strictEqual(sensitivity, 100, 'Duyarlılık %100 olmalı');
assert.strictEqual(specificity, 100, 'Özgüllük %100 olmalı');

// Malavé (2025) doğrudan RxNorm etiket doğrulaması
const fluox = resolveToRxNormConcept({ brand: 'PROZAC 20 MG', generic: 'Fluoksetin', atcCode: 'N06AB03' });
const omep = resolveToRxNormConcept({ brand: 'OMEPROL 20 MG', generic: 'Omeprazol', atcCode: 'A02BC01' });
assert.ok(fluox?.drugClasses.includes('cyp2c19_strong_inhibitor'), 'Malavé 2025: Fluoksetin cyp2c19_strong_inhibitor taşımalı');
assert.ok(omep?.drugClasses.includes('cyp2c19_weak_inhibitor') && omep?.drugClasses.includes('clopidogrel_inhibitor'), 'Malavé 2025: Omeprazol cyp2c19_weak_inhibitor + clopidogrel_inhibitor korumalı');

// ============================================================================
// 2. KLOMP (2020) DDGI & FENOKONVERSİYON (CYP2D6 / CYP2C19)
// ============================================================================
console.log('\n--- 2. KLOMP (2020) FARMAKOGENETİK DDGI & FENOKONVERSİYON ---');

// 2a. CYP2D6 UM + Kodein -> Erişkinde dahi Tier 1 Hard Stop
const pgxUmCodeine = evaluatePrescriptionInteractions(
  [mkDrug('GERALGINE-K 500/30 MG TABLET', 'Kodein + Parasetamol', 'N02AJ06')],
  { ageYears: 40, pgxProfile: { cyp2d6: 'UM' } }
);
assert.ok(
  tier1Of(pgxUmCodeine).some(a => a.ruleId === 'PGX_CYP2D6_UM_OPIOID_001'),
  'CYP2D6 UM + Kodein erişkinde Tier 1 PGX_CYP2D6_UM_OPIOID_001 tetiklemeli'
);

// 2b. CYP2D6 PM + Metoprolol + Paroksetin -> PGx uyarısı çıkar, gereksiz enzim inhibisyonu DDI baskılanır!
const pgxPmMeto = evaluatePrescriptionInteractions(
  [
    mkDrug('BELOC ZOK 50 MG TABLET', 'Metoprolol', 'C07AB02'),
    mkDrug('PAXIL 20 MG TABLET', 'Paroksetin', 'N06AB05')
  ],
  { pgxProfile: { cyp2d6: 'PM' } }
);
assert.ok(
  pgxPmMeto.alerts.some(a => a.ruleId === 'PGX_CYP2D6_PM_TOXICITY_001'),
  'CYP2D6 PM + Metoprolol PGX_CYP2D6_PM_TOXICITY_001 tetiklemeli'
);
assert.ok(
  !pgxPmMeto.alerts.some(a => a.ruleId === 'CYP2D6_METOPROLOL_FALL_001'),
  'Klomp 2020: Genetik CYP2D6 PM hastada gereksiz CYP2D6_METOPROLOL_FALL_001 DDI baskılanmalı'
);

// 2c. CYP2C19 PM + Klopidogrel + Omeprazol -> Tier 1 PGx çıkar, gereksiz DDI_CLOPIDOGREL_PPI_001 baskılanır!
const pgxPmClop = evaluatePrescriptionInteractions(
  [
    mkDrug('PLAVIX 75 MG TABLET', 'Klopidogrel', 'B01AC04'),
    mkDrug('OMEPROL 20 MG KAPSUL', 'Omeprazol', 'A02BC01')
  ],
  { pgxProfile: { cyp2c19: 'PM' } }
);
assert.ok(
  tier1Of(pgxPmClop).some(a => a.ruleId === 'PGX_CYP2C19_PM_CLOPIDOGREL_001'),
  'CYP2C19 PM + Klopidogrel Tier 1 PGX_CYP2C19_PM_CLOPIDOGREL_001 tetiklemeli'
);
assert.ok(
  !pgxPmClop.alerts.some(a => a.ruleId === 'DDI_CLOPIDOGREL_PPI_001'),
  'Klomp 2020: Genetik CYP2C19 PM hastada gereksiz DDI_CLOPIDOGREL_PPI_001 baskılanmalı'
);
console.log('✓ Klomp (2020) DDGI fenokonversiyon (UM opioid, PM metoprolol baskılama, PM klopidogrel baskılama) doğrulandı');

// ============================================================================
// 3. BAKKER (2024, THE LANCET) SIMPLIFY YOĞUN BAKIM PROFİLİ & BAĞLAMSAL DE-ESKALASYON
// ============================================================================
console.log('\n--- 3. BAKKER (2024) SIMPLIFY ICU, DUKE (2013) LAB & LAPI (2013) <=30G ---');

// 3a. ICU'da Erişkin Opioid+Benzodiazepin (DDI_OPIOID_BZD_001) SIMPLIFY profiliyle Tier 3 YBÜ Monitörize katmanına de-eskale edilir; gerçek Hard Stop (Sildenafil+Nitrat) kilitli kalır!
const outpatientCns = evaluatePrescriptionInteractions(
  [
    mkDrug('DORMICUM 5 MG AMPUL', 'Midazolam', 'N05CD08'),
    mkDrug('FENTANYL 0.1 MG AMPUL', 'Fentanil', 'N01AH01')
  ],
  { ageYears: 45, admissionUnit: 'OUTPATIENT' }
);
const icuCns = evaluatePrescriptionInteractions(
  [
    mkDrug('DORMICUM 5 MG AMPUL', 'Midazolam', 'N05CD08'),
    mkDrug('FENTANYL 0.1 MG AMPUL', 'Fentanil', 'N01AH01')
  ],
  { ageYears: 45, admissionUnit: 'ICU' }
);
assert.ok(tier2Of(outpatientCns).some(a => a.ruleId === 'DDI_OPIOID_BZD_001'), 'Poliklinikte Midazolam+Fentanil (DDI_OPIOID_BZD_001) Tier 2 olmalı');
assert.ok(
  !tier2Of(icuCns).some(a => a.ruleId === 'DDI_OPIOID_BZD_001') &&
  tier3Of(icuCns).some(a => a.ruleId === 'DDI_OPIOID_BZD_001' && a.badgeLabel.includes('SIMPLIFY')),
  'Bakker 2024 ICU profilinde erişkin opioid+BZD analgosedasyonu Tier 3 YBÜ Monitörize (SIMPLIFY) katmanına de-eskale edilmeli'
);

const icuHardStop = evaluatePrescriptionInteractions(
  [
    mkDrug('VIAGRA 50 MG TABLET', 'Sildenafil', 'G04BE03'),
    mkDrug('MONOKET 20 MG TABLET', 'İzosorbid Mononitrat', 'C01DA14')
  ],
  { admissionUnit: 'ICU' }
);
assert.ok(tier1Of(icuHardStop).some(a => a.ruleId === 'DDI_PDE5_NITRATE_001'), 'ICU profilinde gerçek Tier 1 Hard Stop (Nitrat+PDE5) ASLA baskılanmamalı');

// 3b. Duke (2013) Çift Yönlü Normal Lab De-Eskalasyonu (genç + eGFR >= 90 + K <= 4.3 -> D'den C'ye; yaşlı KBH + K 5.1 -> X'e)
const dukeDrugs = [
  mkDrug('DELIX 5 MG TABLET', 'Ramipril', 'C09AA05'),
  mkDrug('BACTRIM 800/160 MG TABLET', 'Trimetoprim + Sulfametoksazol', 'J01EE01')
];
const dukeYoungPddi = evaluatePddiMonographsForPrescription(dukeDrugs, { ageYears: 34, egfr: 108, baselineK: 4.0 });
const dukeElderlyPddi = evaluatePddiMonographsForPrescription(dukeDrugs, { ageYears: 76, egfr: 38, baselineK: 5.1 });
assert.ok(
  dukeYoungPddi.length > 0 && dukeYoungPddi[0].escalatedTier === 'C' && dukeYoungPddi[0].escalationNotes.some(n => n.includes('Duke (2013)')),
  'Duke 2013: Genç ve normal eGFR/K+ hastada Ramipril+TMP-SMX hiperkalemi uyarısı D -> C izleme de-eskale edilmeli'
);
assert.ok(
  dukeElderlyPddi.length > 0 && dukeElderlyPddi[0].escalatedTier === 'X',
  'Yaşlı + KBH (eGFR 38) + K+ 5.1 hastada Ramipril+TMP-SMX Tier X kademesine eskale edilmeli'
);

// 3c. Lapi (2013, BMJ) İlk 30 Gün Triple Whammy Pik Uyarısı (RR 1.82)
const lapiNewStart = evaluatePrescriptionInteractions(
  [
    mkDrug('DELIX 5 MG TABLET', 'Ramipril', 'C09AA05'),
    mkDrug('LASIX 40 MG TABLET', 'Furosemid', 'C03CA01'),
    mkDrug('VOLTAREN 50 MG TABLET', 'Diklofenak', 'M01AB05', { isNewStartLt30d: true })
  ],
  {}
);
const twAlert = lapiNewStart.alerts.find(a => a.ruleId === 'DDI_TRIPLE_WHAMMY_001');
assert.ok(twAlert && twAlert.message.includes('1,82'), 'Lapi 2013: Yeni başlanan (<=30g) NSAİİ ile Triple Whammy pik hazard (RR 1,82) uyarısı eklenmeli');

// 3d. CDS Hooks Bağlam-Duyarlı Tek-Tık Alternatifler (Metoprolol->Bisoprolol, Dasatinib+PPİ->Famotidin)
const metoSuggestions = buildCdsHookSuggestions({
  cardId: 'test-meto',
  ruleId: 'CYP2D6_METOPROLOL_FALL_001',
  drugAKey: 'metoprolol',
  drugABrand: 'BELOC ZOK 50 MG',
  drugAAtc: 'C07AB02',
  drugBKey: 'paroxetine',
  drugBBrand: 'PAXIL 20 MG',
  drugBAtc: 'N06AB05'
});
assert.ok(metoSuggestions.some(s => s.actionType === 'SWITCH_ALTERNATIVE' && s.replacementAtc === 'C07AB07'), 'CYP2D6 bağlamında Metoprolol -> Bisoprolol tek-tık geçiş önerilmeli');

const tkiPpiSuggestions = buildCdsHookSuggestions({
  cardId: 'test-tki-ppi',
  ruleId: 'ONC_TKI_GASTRIC_PH_PPI_001',
  drugAKey: 'dasatinib',
  drugABrand: 'SPRYCEL 100 MG',
  drugAAtc: 'L01EA02',
  drugBKey: 'omeprazole',
  drugBBrand: 'OMEPROL 20 MG',
  drugBAtc: 'A02BC01'
});
assert.ok(tkiPpiSuggestions.some(s => s.actionType === 'SWITCH_ALTERNATIVE' && s.replacementAtc === 'A02BA03'), 'Gastrik pH TKI bağlamında PPİ -> Famotidin (A02BA03) tek-tık geçiş önerilmeli');
console.log('✓ SIMPLIFY ICU, Duke (2013) normal-lab de-eskalasyonu, Lapi (2013) <=30g RR 1,82 ve bağlam-duyarlı tek-tık öneriler doğrulandı');

// ============================================================================
// 4. YEUNG (2015) RENAL f_e CANLI AUCR & GERİATRİK DBI (BMC MEDICINE 2026)
// ============================================================================
console.log('\n--- 4. YEUNG (2015) RENAL AUCR & GERİATRİK DBI ---');

const aucrNormal = calculateStaticAucr(
  { CYP3A4: 0.25 },
  [{ name: 'Klaritromisin', enzyme: 'CYP3A4', iOverKi: 4.0 }],
  { feRenal: 0.27, egfr: 95, transporterFactor: 1.4 }
);
const aucrCkd = calculateStaticAucr(
  { CYP3A4: 0.25 },
  [{ name: 'Klaritromisin', enzyme: 'CYP3A4', iOverKi: 4.0 }],
  { feRenal: 0.27, egfr: 28, transporterFactor: 1.4 }
);
assert.ok(aucrCkd.aucr > aucrNormal.aucr && aucrCkd.renalAmplificationApplied, `Yeung 2015: eGFR 28 AUCR (${aucrCkd.aucr}x) > eGFR 95 AUCR (${aucrNormal.aucr}x) olmalı`);

const liveAucr = evaluateLivePrescriptionAucr(
  [
    resolveToRxNormConcept('ZOCOR 40 MG')!,
    resolveToRxNormConcept('KLACID 500 MG')!
  ],
  { egfr: 45 }
);
assert.ok(liveAucr.length > 0 && liveAucr[0].aucr >= 4.0, 'Simvastatin + Klaritromisin canlı AUCR >= 4x hesaplanmalı');

const dbiSenior = calculateGeriatricDbi(
  [
    resolveToRxNormConcept('LAROXYL 25 MG')!,
    resolveToRxNormConcept('DIAZEM 5 MG')!,
    resolveToRxNormConcept('ATARAX 25 MG')!,
    resolveToRxNormConcept('CONTRAMAL 50 MG')!
  ],
  74
);
assert.ok(dbiSenior.isGeriatricPatient && dbiSenior.totalDbi >= 2.0 && dbiSenior.riskTier === 'HIGH', `Geriatrik DBI >= 2.0 HIGH bekleniyor (bulunan: ${dbiSenior.totalDbi})`);

const unifiedSenior = evaluateUnifiedPrescriptionSafety(
  [
    mkDrug('LAROXYL 25 MG TABLET', 'Amitriptilin', 'N06AA09'),
    mkDrug('DIAZEM 5 MG KAPSUL', 'Diazepam', 'N05BA01'),
    mkDrug('ATARAX 25 MG TABLET', 'Hidroksizin', 'N05BB01'),
    mkDrug('CONTRAMAL 50 MG KAPSUL', 'Tramadol', 'N02AX02')
  ],
  { ageYears: 74 }
);
const summaryHtml = renderQuickSafetySummaryHTML(unifiedSenior);
assert.ok(summaryHtml.includes('data-geriatric-dbi="true"'), 'QuickSafetySummary HTML geriatrik DBI rozetini (data-geriatric-dbi) basmalı');
console.log(`✓ Yeung (2015) Renal AUCR (${aucrNormal.aucr}x -> ${aucrCkd.aucr}x) & Geriatrik DBI (${dbiSenior.totalDbi}, ${dbiSenior.riskTier}) doğrulandı`);

// ============================================================================
// 5. HDI / SDI DERİNLEŞTİRME (TAĞŞİŞ KALKANI, ONKOLOJİ HDI, NaPDI & NEDENSELLİK)
// ============================================================================
console.log('\n--- 5. HDI/SDI TAĞŞİŞ KALKANI, NaPDI & DIPS/BABINE/RUCAM ---');

// 5a. Tağşiş Kalkanı: Cinsel performans ürünü + Nitrat -> Tier X (Tucker 2018 JAMA Netw Open)
const adultNitrate = evaluateSupplementInteractions(
  [{ brand: 'ISORDIL 10 MG TABLET', generic: 'İzosorbid Dinitrat', atcCode: 'C01DA08', route: 'ORAL' }],
  [{ id: 'adulterated_sexual_enhancement', nameTr: 'Bitkisel Cinsel Performans Ürünü', category: 'supplement_pill' }]
);
assert.ok(
  adultNitrate.alerts.some(f => f.ruleId === 'SUP_HDI_117' && f.actionTier === 'X'),
  'Tucker 2018: Tağşişli cinsel performans ürünü + Nitrat Tier X (SUP_HDI_117) üretmeli'
);

// 5b. Yeşil Çay EGCG Ekstresi + Bortezomib -> Tier X (Golden Blood 2009)
const egcgBortezomib = evaluateSupplementInteractions(
  [{ brand: 'VELCADE 3.5 MG FLAKON', generic: 'Bortezomib', atcCode: 'L01XG01', route: 'IV' }],
  [{ id: 'green_tea', nameTr: 'Yeşil Çay', category: 'herbal_tea', formulation: 'extract_capsule' }]
);
assert.ok(
  egcgBortezomib.alerts.some(f => f.ruleId === 'SUP_HDI_124' && f.actionTier === 'X'),
  'Golden 2009: Yeşil çay EGCG ekstresi + Bortezomib Tier X (SUP_HDI_124) üretmeli'
);

// 5c. Berberin + Siklosporin -> Tier D (Wu 2005 EJCP)
const berberineCni = evaluateSupplementInteractions(
  [{ brand: 'SANDIMMUN NEORAL 100 MG', generic: 'Siklosporin', atcCode: 'L04AD01', route: 'ORAL' }],
  [{ id: 'berberine', nameTr: 'Berberin', category: 'supplement_pill' }]
);
assert.ok(
  berberineCni.alerts.some(f => f.ruleId === 'SUP_HDI_123' && f.actionTier === 'D'),
  'Wu 2005: Berberin + Siklosporin Tier D (SUP_HDI_123) üretmeli'
);

// 5d. NaPDI Çevirisel Tavan Koruyucusu: Silymarin (IN_VITRO_OR_ANIMAL_ONLY) ASLA X/D üretemez!
const silymarinMidazolam = evaluateSupplementInteractions(
  [{ brand: 'DORMICUM 15 MG TABLET', generic: 'Midazolam', atcCode: 'N05CD08', route: 'ORAL' }],
  [{ id: 'silymarin', nameTr: 'Deve Dikeni (Silymarin)', category: 'supplement_pill' }]
);
const silyFinding = silymarinMidazolam.alerts.find(f => f.ruleId === 'SUP_HDI_126');
assert.ok(
  silyFinding && silyFinding.translationalTier === 'IN_VITRO_OR_ANIMAL_ONLY' && !['X', 'D'].includes(silyFinding.actionTier),
  'NaPDI koruyucusu: IN_VITRO_OR_ANIMAL_ONLY (Silymarin+Midazolam) asla X veya D kademesine yükselememeli'
);

// 5e. İnteraktif DIPS (Horn 2007), BABINE (Cnudde 2024) ve Updated RUCAM (Danan 2016)
const dips = calculateDipsScore({
  q1PreviousCredibleReports: 'YES',
  q2ConsistentWithPrecipitantProps: 'YES',
  q3ConsistentWithObjectProps: 'YES',
  q4TimeCourseReasonable: 'YES',
  q5DechallengeResolved: 'YES',
  q6RechallengeRecurred: 'YES',
  q7AlternativeCausesExist: 'NO',
  q8ObjectConcentrationAltered: 'YES',
  q9ObjectiveEvidenceOfInteraction: 'YES',
  q10DoseResponseObserved: 'UNKNOWN'
}, { precipitantName: 'Klaritromisin', objectName: 'Kolşisin', eventDescription: 'Pansitopeni' });
assert.strictEqual(dips.category, 'HIGHLY_PROBABLE', `DIPS tam pozitif olgu HIGHLY_PROBABLE olmalı (skor=${dips.score})`);
assert.ok(dips.tufamReportDraftTr.includes('Klaritromisin'), 'DIPS TÜFAM taslağı ilaç adını içermeli');

const babine = calculateBabineHdiScore({
  plausibleHdiMechanismOrLiterature: 'YES',
  botanicalIdentityAndFormVerified: 'YES',
  adulterationOrContaminationRuledOut: 'YES',
  compatibleTimeCourse: 'YES',
  dechallengeImproved: 'YES',
  rechallengePositive: 'UNKNOWN',
  objectiveLabOrTdmChange: 'YES',
  alternativeCausesExcluded: 'YES'
}, { herbName: 'Sarı Kantaron', drugName: 'Takrolimus', eventDescription: 'Vadi düzey düşüşü' });
assert.strictEqual(babine.category, 'HIGHLY_PROBABLE', `BABINE güçlü olgu HIGHLY_PROBABLE olmalı (skor=${babine.score})`);

const rucam = calculateRucamScore({
  altUlnRatio: 12.5,
  alpUlnRatio: 1.4,
  timeToOnsetPoints: 2,
  courseAfterCessationPoints: 3,
  riskFactorsPoints: 1,
  concomitantDrugsPoints: 0,
  nonDrugCausesPoints: 2,
  previousHepatotoxInfoPoints: 2,
  rechallengePoints: 0
}, { agentName: 'Yeşil Çay Ekstresi (EGCG)' });
assert.strictEqual(rucam.injuryType, 'HEPATOCELLULAR', 'ALT/ALP R=8.93 >= 5 Hepatoselüler sınıflanmalı');
assert.strictEqual(rucam.category, 'HIGHLY_PROBABLE', `RUCAM 10 puan HIGHLY_PROBABLE olmalı (skor=${rucam.score})`);
console.log(`✓ HDI/SDI (Tağşiş X, EGCG-Bortezomib X, NaPDI tavan) & Nedensellik (DIPS=${dips.score}, BABINE=${babine.score}, RUCAM=${rucam.score} R=${rucam.rRatio}) doğrulandı`);

// ============================================================================
// 6. KAYNAKLAR ARASI UYUŞMAZLIK ŞEFFAFLIĞI (DISCORDANCE UI) + OVERRIDE ANALİTİĞİ + İKİLİ HAKEM KAPISI
// ============================================================================
console.log('\n--- 6. DISCORDANCE UI, OVERRIDE ANALİTİĞİ & İKİLİ HAKEM YÖNETİŞİMİ ---');

// 6a. Discordant monograf HTML çıktısı
const discordantMono = pddiBundle.monographs.find(m => m.discordance_flag && m.source_assertions.length >= 2);
assert.ok(discordantMono, 'Katalogda en az 1 discordance_flag=true monograf bulunmalı');
const discMatches = evaluatePddiMonographsForPrescription([
  { brand: discordantMono.drug_a_tr, generic: discordantMono.drug_a_en, atcCode: discordantMono.atc_a },
  { brand: discordantMono.drug_b_tr, generic: discordantMono.drug_b_en, atcCode: discordantMono.atc_b }
]);
const discHtml = renderPddiMonographsHTML(discMatches);
assert.ok(discHtml.includes('data-discordance-badge="true"'), 'Uyuşmazlık rozeti (data-discordance-badge) HTML çıktısında yer almalı');
assert.ok(discHtml.includes('data-discordance-table="true"'), 'Kaynak bazlı karşılaştırma tablosu (data-discordance-table) HTML çıktısında yer almalı');

// 6b. Override Analitiği & CSV/JSON Export
const sampleOverrides: OverrideAuditLogEntry[] = [
  { cardUuid: 'c1', ruleId: 'DDI_QT_POSSIBLE_001', pairLabel: 'Ondansetron + Sitalopram', overrideCode: 'monitored-use', overrideDisplay: 'Yakın izlem', timestampIso: '2026-12-05T10:00:00Z' },
  { cardUuid: 'c2', ruleId: 'DDI_QT_POSSIBLE_001', pairLabel: 'Ondansetron + Sitalopram', overrideCode: 'monitored-use', overrideDisplay: 'Yakın izlem', timestampIso: '2026-12-05T10:05:00Z' },
  { cardUuid: 'c3', ruleId: 'DDI_QT_POSSIBLE_001', pairLabel: 'Ondansetron + Sitalopram', overrideCode: 'specialist-approval', overrideDisplay: 'Uzman onayı', timestampIso: '2026-12-05T10:10:00Z' },
  { cardUuid: 'c4', ruleId: 'DDI_HYPERK_DUAL_001', pairLabel: 'Ramipril + Spironolakton', overrideCode: 'no-alternative', overrideDisplay: 'Alternatif yok', timestampIso: '2026-12-05T10:15:00Z' }
];
const analytics = computeOverrideAnalytics(sampleOverrides, { DDI_QT_POSSIBLE_001: 3, DDI_HYPERK_DUAL_001: 10 });
assert.strictEqual(analytics.totalOverrides, 4);
assert.strictEqual(analytics.highNoiseRules.length, 1, 'DDI_QT_POSSIBLE_001 (%100 override, 3/3) yüksek gürültülü olarak işaretlenmeli');
assert.strictEqual(analytics.highNoiseRules[0].ruleId, 'DDI_QT_POSSIBLE_001');
const csv = exportOverrideAuditCsv(sampleOverrides);
assert.ok(csv.startsWith('timestamp_iso,card_uuid,rule_id,') && csv.includes('DDI_QT_POSSIBLE_001'), 'CSV dışa aktarımı geçerli RFC 4180 başlık ve satır üretmeli');
const jsonExport = JSON.parse(exportOverrideAuditJson(sampleOverrides, { DDI_QT_POSSIBLE_001: 3 }));
assert.strictEqual(jsonExport.analytics.highNoiseRules.length, 1);

// 6c. İkili Bağımsız Hakem Kapısı (Öz-onay reddi + geçerli ikili onay kabulü)
const selfReviewA = buildPeerReviewExportPacket({
  monographId: 'PDDI_TR_0001',
  reviewerRole: 'clinical_pharmacologist',
  reviewerName: 'Dr. Ayşe Yılmaz',
  credentialId: 'ORCID-0000-0001-2345-6789',
  decision: 'APPROVED',
  reviewedAtIso: '2026-12-05T11:00:00Z'
});
const selfReviewB = buildPeerReviewExportPacket({
  monographId: 'PDDI_TR_0001',
  reviewerRole: 'clinical_pharmacist',
  reviewerName: 'Dr. Ayşe Yılmaz',
  credentialId: 'ORCID-0000-0001-2345-6789',
  decision: 'APPROVED',
  reviewedAtIso: '2026-12-05T11:05:00Z'
});
const selfCheck = validateDualPeerReviewSignoff(selfReviewA, selfReviewB);
assert.strictEqual(selfCheck.eligibleForPeerReviewedStatus, false, 'Aynı kişinin çift imza atması (öz-onay) KESİNLİKLE reddedilmeli');
assert.strictEqual(selfCheck.targetReviewStatus, 'author_draft_unreviewed');

const validPharmacist = buildPeerReviewExportPacket({
  monographId: 'PDDI_TR_0001',
  reviewerRole: 'clinical_pharmacist',
  reviewerName: 'Uzm. Ecz. Mehmet Kaya',
  credentialId: 'TEB-34-99887',
  decision: 'APPROVED',
  reviewedAtIso: '2026-12-05T11:10:00Z'
});
const validCheck = validateDualPeerReviewSignoff(selfReviewA, validPharmacist);
assert.strictEqual(validCheck.eligibleForPeerReviewedStatus, true, 'İki farklı uzman (Farmakolog + Klinik Eczacı) onayı kabul edilmeli');
assert.strictEqual(validCheck.targetReviewStatus, 'peer_reviewed_approved');

console.log('✓ Discordance UI şeffaflığı, Override Analitiği (CSV/JSON) ve İkili Bağımsız Hakem Kapısı doğrulandı');
console.log('\n===================================================================');
console.log(`🎉 EXTERNAL LITERATURE BENCHMARK %100 YEŞİL! (Sens %${sensitivity.toFixed(1)} / Spec %${specificity.toFixed(1)})`);
console.log('===================================================================');

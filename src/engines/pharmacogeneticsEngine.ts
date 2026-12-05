/**
 * FARMAKOGENETİK & FENOKONVERSİYON MOTORU (DDGI — DRUG-DRUG-GENE INTERACTIONS)
 *
 * Bilimsel Dayanaklar:
 * - Klomp SD et al., "Phenoconversion of Cytochrome P450 Metabolism: A Systematic Review",
 *   J Clin Med 2020;9(9):2890 (PMID: 32906709)
 * - CPIC Guideline for Clopidogrel and CYP2C19 (Lee CR et al., CPT 2022, PMID: 35034351)
 * - CPIC Guideline for Opioids and CYP2D6 (Crews KR et al., CPT 2021, PMID: 33387367)
 * - CPIC Guideline for SSRIs/TCAs and CYP2D6/CYP2C19 (Bousman CA et al., CPT 2023)
 * - CPIC Guideline for Voriconazole and CYP2C19 (Moriyama B et al., CPT 2017)
 *
 * Temel İlke:
 *   1. Genetik NM/IM + Güçlü İnhibitör => Fenotipik PM (Fenokonversiyon: risk artışı).
 *   2. Genetik PM + Güçlü İnhibitör => Enzim zaten genetik olarak yok; gereksiz "enzim inhibisyonu
 *      DDI" alarmı bastırılır ve doğrudan CPIC Genetik PM doz/alternatif uyarısı üretilir!
 *   3. Genetik UM + Kodein/Tramadol => Yaştan bağımsız Tier 1 Hard Stop (fatal morfin birikimi).
 */

import type { ResolvedRxConcept } from './rxNormMappingEngine';
import type { DrugInvolvedRef, InteractionAlert } from './interactionTierEngine';
import { isLocalNonSystemicRoute } from './drugRouteEngine';

export type CypPhenotype = 'UNKNOWN_NM' | 'UM' | 'NM' | 'IM' | 'PM';

export interface PatientPgxProfile {
  cyp2d6?: CypPhenotype | null;
  cyp2c19?: CypPhenotype | null;
}

export interface PhenoconversionSummary {
  enzyme: 'CYP2D6' | 'CYP2C19';
  geneticPhenotype: CypPhenotype;
  effectivePhenotype: CypPhenotype;
  convertedBy: string[];
  phenoconverted: boolean;
  noteTr: string;
}

export interface PgxEvaluationResult {
  conversions: PhenoconversionSummary[];
  alerts: InteractionAlert[];
  /** Genetik PM hastada zaten enzim yokluğundan ötürü mükerrer inhibisyon uyarısı bastırılacak substrat-enzim çiftleri */
  suppressedRedundantInhibitionPairs: Array<{ substrateKey: string; enzyme: 'CYP2D6' | 'CYP2C19' }>;
  hasActiveGenotype: boolean;
}

function makeRef(c: ResolvedRxConcept): DrugInvolvedRef {
  return {
    raw: typeof c.rawInput === 'string'
      ? c.rawInput
      : String((c.rawInput as Record<string, unknown>)?.brand || (c.rawInput as Record<string, unknown>)?.name || c.displayNameTr),
    canonicalKey: c.canonicalKey,
    rxCui: c.rxCui,
    displayNameTr: c.displayNameTr,
    displayNameEn: c.displayNameEn
  };
}

const CYP2D6_PRODRUG_KEYS = new Set(['codeine', 'tramadol', 'tamoxifen']);
const CYP2D6_TOXICITY_SUBSTRATES = new Set([
  'metoprolol', 'carvedilol', 'nebivolol', 'propranolol',
  'amitriptyline', 'clomipramine', 'venlafaxine', 'vortioxetine',
  'aripiprazole', 'haloperidol', 'risperidone', 'propafenone', 'oxycodone'
]);

const CYP2C19_TOXICITY_SUBSTRATES = new Set([
  'citalopram', 'escitalopram', 'amitriptyline', 'clomipramine', 'voriconazole', 'diazepam', 'sertraline'
]);

function phenoLabelTr(p: CypPhenotype): string {
  switch (p) {
    case 'UM': return 'Ultrahızlı Metabolizör (UM)';
    case 'NM': return 'Normal Metabolizör (NM)';
    case 'IM': return 'Orta Düzey Metabolizör (IM)';
    case 'PM': return 'Zayıf Metabolizör (PM)';
    default: return 'Bilinmiyor (Varsayılan NM)';
  }
}

/**
 * Klomp (2020) Fenokonversiyon & CPIC İlaç-İlaç-Gen (DDGI) değerlendiricisi.
 */
export function evaluatePharmacogeneticsAndPhenoconversion(
  resolvedConcepts: ResolvedRxConcept[],
  pgx?: PatientPgxProfile | null
): PgxEvaluationResult {
  const g2d6: CypPhenotype = pgx?.cyp2d6 || 'UNKNOWN_NM';
  const g2c19: CypPhenotype = pgx?.cyp2c19 || 'UNKNOWN_NM';
  const hasActiveGenotype = g2d6 !== 'UNKNOWN_NM' || g2c19 !== 'UNKNOWN_NM';

  const systemic = resolvedConcepts.filter(c => !isLocalNonSystemicRoute(c.route));
  const conversions: PhenoconversionSummary[] = [];
  const alerts: InteractionAlert[] = [];
  const suppressedRedundantInhibitionPairs: Array<{ substrateKey: string; enzyme: 'CYP2D6' | 'CYP2C19' }> = [];

  if (systemic.length === 0) {
    return { conversions, alerts, suppressedRedundantInhibitionPairs, hasActiveGenotype };
  }

  // Güçlü ve orta inhibitörleri topla
  const strong2d6 = systemic.filter(c => c.drugClasses.includes('cyp2d6_strong_inhibitor'));
  const mod2d6 = systemic.filter(c => c.drugClasses.includes('cyp2d6_moderate_inhibitor'));
  const strong2c19 = systemic.filter(c => c.drugClasses.includes('cyp2c19_strong_inhibitor'));
  const mod2c19 = systemic.filter(c => c.drugClasses.includes('cyp2c19_moderate_inhibitor'));

  // --------------------------------------------------------------------------
  // 1. CYP2D6 FENOKONVERSİYON HESAPLAMASI (Klomp et al., 2020)
  // --------------------------------------------------------------------------
  let eff2d6: CypPhenotype = g2d6 === 'UNKNOWN_NM' ? 'NM' : g2d6;
  const conv2d6By: string[] = [];
  if (strong2d6.length > 0) {
    conv2d6By.push(...strong2d6.map(d => d.displayNameTr));
    if (eff2d6 === 'NM' || eff2d6 === 'IM') eff2d6 = 'PM';
    else if (eff2d6 === 'UM') eff2d6 = 'IM';
  } else if (mod2d6.length > 0) {
    conv2d6By.push(...mod2d6.map(d => d.displayNameTr));
    if (eff2d6 === 'NM') eff2d6 = 'IM';
    else if (eff2d6 === 'IM') eff2d6 = 'PM';
  }

  const base2d6 = g2d6 === 'UNKNOWN_NM' ? 'NM' : g2d6;
  if (hasActiveGenotype || conv2d6By.length > 0) {
    const isConv = eff2d6 !== base2d6;
    conversions.push({
      enzyme: 'CYP2D6',
      geneticPhenotype: g2d6,
      effectivePhenotype: eff2d6,
      convertedBy: conv2d6By,
      phenoconverted: isConv,
      noteTr: g2d6 === 'PM' && conv2d6By.length > 0
        ? `CYP2D6 genetik PM hastada enzim zaten yok; ${conv2d6By.join(' / ')} ek enzimatik inhibisyon oluşturmaz (Klomp 2020 — doğrudan CPIC PM kuralı geçerlidir).`
        : isConv
          ? `CYP2D6 Fenokonversiyon: Genetik ${base2d6} → Efektif ${eff2d6} (${conv2d6By.join(' + ')} etkisi).`
          : `CYP2D6 Efektif Fenotip: ${phenoLabelTr(eff2d6)}`
    });
  }

  // --------------------------------------------------------------------------
  // 2. CYP2C19 FENOKONVERSİYON HESAPLAMASI (Klomp et al., 2020)
  // --------------------------------------------------------------------------
  let eff2c19: CypPhenotype = g2c19 === 'UNKNOWN_NM' ? 'NM' : g2c19;
  const conv2c19By: string[] = [];
  if (strong2c19.length > 0) {
    conv2c19By.push(...strong2c19.map(d => d.displayNameTr));
    if (eff2c19 === 'NM' || eff2c19 === 'IM') eff2c19 = 'PM';
    else if (eff2c19 === 'UM') eff2c19 = 'IM';
  } else if (mod2c19.length > 0) {
    conv2c19By.push(...mod2c19.map(d => d.displayNameTr));
    if (eff2c19 === 'NM') eff2c19 = 'IM';
    else if (eff2c19 === 'IM') eff2c19 = 'PM';
  }

  const base2c19 = g2c19 === 'UNKNOWN_NM' ? 'NM' : g2c19;
  if (hasActiveGenotype || conv2c19By.length > 0) {
    const isConv = eff2c19 !== base2c19;
    conversions.push({
      enzyme: 'CYP2C19',
      geneticPhenotype: g2c19,
      effectivePhenotype: eff2c19,
      convertedBy: conv2c19By,
      phenoconverted: isConv,
      noteTr: g2c19 === 'PM' && conv2c19By.length > 0
        ? `CYP2C19 genetik PM hastada enzim zaten yok; ${conv2c19By.join(' / ')} ek inhibisyon oluşturmaz (Klomp 2020 — doğrudan CPIC PM kuralı geçerlidir).`
        : isConv
          ? `CYP2C19 Fenokonversiyon: Genetik ${base2c19} → Efektif ${eff2c19} (${conv2c19By.join(' + ')} etkisi).`
          : `CYP2C19 Efektif Fenotip: ${phenoLabelTr(eff2c19)}`
    });
  }

  // --------------------------------------------------------------------------
  // 3. CPIC & DDGI KLİNİK UYARI KURALLARI (Sadece ilgili genotip aktifse veya
  //    genetik IM + orta inhibitör fenokonversiyonu yeni risk doğurduysa!)
  // --------------------------------------------------------------------------

  // 3a. CYP2D6 UM + Kodein / Tramadol -> YAŞTAN BAĞIMSIZ HARD STOP (CPIC 2021)
  if (g2d6 === 'UM') {
    const umOpioids = systemic.filter(c => c.canonicalKey === 'codeine' || c.canonicalKey === 'tramadol');
    if (umOpioids.length > 0) {
      alerts.push({
        ruleId: 'PGX_CYP2D6_UM_OPIOID_001',
        tier: 1,
        alertTier: 'TIER_1_HARD_STOP',
        alertLevel: 'HARD_STOP_CONTRAINDICATION',
        alertTitle: `FARMAKOGENETİK HARD STOP (CYP2D6 UM): ${umOpioids.map(o => o.displayNameTr).join(' / ')} — Fatal Solunum Depresyonu`,
        message: `Hasta CYP2D6 Ultrahızlı Metabolizör (UM) genotipindedir! ${umOpioids.map(o => o.displayNameTr).join(' / ')} hızla aşırı aktif morfin / O-desmetiltramadol metabolitine dönüşerek yaştan bağımsız ölümcül solunum depresyonu ve komaya yol açar.`,
        mechanism: 'CYP2D6 gen duplikasyonu (UM) -> ön-ilaç opioidlerin ultra-hızlı aktifleşmesi (CPIC 2021 Düzey A).',
        clinicalSeverity: 'CRITICAL',
        interruptive: true,
        blocksConfirmation: true,
        evidenceLevel: 'CPIC Opioid/CYP2D6 Kılavuzu (2021, PMID: 33387367) & FDA Boxed Warning',
        guidelineSource: 'Crews KR et al., Clin Pharmacol Ther 2021 (PMID: 33387367)',
        recommendations: [
          'Kodein ve Tramadol KESİNLİKLE KONTRENDİKEDİR.',
          'CYP2D6 aktivasyonu gerektirmeyen Parasetamol, NSAİİ veya doğrudan etkili Morfin / Hidromorfon tercih ediniz.'
        ],
        involvedDrugs: umOpioids.map(makeRef),
        alertClass: 'danger',
        badgeLabel: '🧬 CYP2D6 UM HARD STOP (X)'
      });
    }
  }

  // 3b. CYP2D6 Genetik PM (veya IM + inhibitör -> PM fenokonversiyonu)
  if (g2d6 === 'PM' || (g2d6 === 'IM' && eff2d6 === 'PM')) {
    const isGeneticPm = g2d6 === 'PM';
    const prodrugs2d6 = systemic.filter(c => CYP2D6_PRODRUG_KEYS.has(c.canonicalKey));
    const toxSubs2d6 = systemic.filter(c => CYP2D6_TOXICITY_SUBSTRATES.has(c.canonicalKey));

    if (prodrugs2d6.length > 0) {
      if (isGeneticPm) {
        for (const p of prodrugs2d6) suppressedRedundantInhibitionPairs.push({ substrateKey: p.canonicalKey, enzyme: 'CYP2D6' });
      }
      alerts.push({
        ruleId: 'PGX_CYP2D6_PM_PRODRUG_001',
        tier: 2,
        alertTier: 'TIER_2_SOFT_STOP',
        alertLevel: 'SOFT_STOP_WARNING',
        alertTitle: `${isGeneticPm ? 'CPIC GENETİK PM' : 'DDGI FENOKONVERSİYON (IM→PM)'}: CYP2D6 Ön-İlaç Etkinlik Kaybı (${prodrugs2d6.map(d => d.displayNameTr).join(' / ')})`,
        message: isGeneticPm
          ? `Hasta genetik CYP2D6 Zayıf Metabolizör (PM) olduğundan ${prodrugs2d6.map(d => d.displayNameTr).join(' / ')} aktif metabolitine (morfin / endoksifen) dönüşemez ve tedavi başarısız olur.${conv2d6By.length > 0 ? ` (${conv2d6By.join(' / ')} ek enzimatik inhibisyon yaratmaz — Klomp 2020).` : ''}`
          : `CYP2D6 IM genotipli hastada ${conv2d6By.join(' / ')} kullanımı fenokonversiyonla efektif PM tablosu yaratarak ${prodrugs2d6.map(d => d.displayNameTr).join(' / ')} etkinliğini sıfırlar (Klomp 2020).`,
        mechanism: 'CYP2D6 enzim aktivite kaybı -> ön-ilaç biyoaktivasyon blokajı (CPIC / Klomp 2020).',
        clinicalSeverity: 'MAJOR',
        interruptive: true,
        blocksConfirmation: false,
        evidenceLevel: 'CPIC CYP2D6 Kılavuzu & Klomp (2020) Fenokonversiyon Sistematik Derlemesi',
        guidelineSource: 'CPIC 2021; Klomp SD et al., J Clin Med 2020 (PMID: 32906709)',
        recommendations: [
          'Kodein/Tramadol yerine CYP2D6 bağımsız analjezik (Morfin/Parasetamol) seçiniz.',
          'Tamoksifen kullanıyorsa postmenopozal hastada aromataz inhibitörü (Anastrozol/Letrozol) değerlendiriniz.'
        ],
        involvedDrugs: prodrugs2d6.map(makeRef),
        alertClass: 'warning',
        badgeLabel: isGeneticPm ? '🧬 CYP2D6 PM ÖN-İLAÇ (D)' : '🧬 DDGI IM→PM ÖN-İLAÇ (D)'
      });
    }

    if (toxSubs2d6.length > 0) {
      if (isGeneticPm) {
        for (const s of toxSubs2d6) suppressedRedundantInhibitionPairs.push({ substrateKey: s.canonicalKey, enzyme: 'CYP2D6' });
      }
      alerts.push({
        ruleId: 'PGX_CYP2D6_PM_TOXICITY_001',
        tier: 2,
        alertTier: 'TIER_2_SOFT_STOP',
        alertLevel: 'SOFT_STOP_WARNING',
        alertTitle: `${isGeneticPm ? 'CPIC GENETİK PM' : 'DDGI FENOKONVERSİYON (IM→PM)'}: CYP2D6 Substrat Toksisitesi (${toxSubs2d6.map(d => d.displayNameTr).join(' / ')})`,
        message: isGeneticPm
          ? `Hasta genetik CYP2D6 PM olduğundan ${toxSubs2d6.map(d => d.displayNameTr).join(' / ')} klirensi belirgin düşüktür (bradikardi/düşme, antikolinerjik toksisite veya aritmi riski).${conv2d6By.length > 0 ? ` (${conv2d6By.join(' / ')} ile mükerrer enzim-inhibisyon DDI uyarısı Klomp 2020 gereği bastırıldı).` : ''}`
          : `CYP2D6 IM genotipli hastada ${conv2d6By.join(' / ')} kullanımı efektif PM fenokonversiyonu oluşturarak ${toxSubs2d6.map(d => d.displayNameTr).join(' / ')} toksisite riskini katlar.`,
        mechanism: 'Genetik veya fenokonversiyon kaynaklı CYP2D6 klirens kaybı (3–5× maruziyet artışı).',
        clinicalSeverity: 'MAJOR',
        interruptive: true,
        blocksConfirmation: false,
        evidenceLevel: 'CPIC CYP2D6 & DPWG Kılavuzları; Klomp (2020)',
        guidelineSource: 'CPIC/DPWG Guidelines; Klomp SD et al., 2020 (PMID: 32906709)',
        recommendations: [
          'Başlangıç dozunu %50 azaltınız veya CYP2D6 bağımsız alternatif seçiniz (örn. Metoprolol → Bisoprolol/Atenolol).'
        ],
        involvedDrugs: toxSubs2d6.map(makeRef),
        alertClass: 'warning',
        badgeLabel: isGeneticPm ? '🧬 CYP2D6 PM DOZ AZALT (D)' : '🧬 DDGI IM→PM TOKSİSİTE (D)'
      });
    }
  }

  // 3c. CYP2C19 Genetik PM / IM (veya IM + inhibitör -> PM) + Klopidogrel (CPIC 2022 Hard Stop!)
  const clopidogrel = systemic.find(c => c.canonicalKey === 'clopidogrel');
  if (clopidogrel && (g2c19 === 'PM' || g2c19 === 'IM' || (g2c19 !== 'UNKNOWN_NM' && eff2c19 === 'PM'))) {
    const isPm = g2c19 === 'PM' || eff2c19 === 'PM';
    if (g2c19 === 'PM') {
      suppressedRedundantInhibitionPairs.push({ substrateKey: 'clopidogrel', enzyme: 'CYP2C19' });
    }
    alerts.push({
      ruleId: 'PGX_CYP2C19_PM_CLOPIDOGREL_001',
      tier: isPm ? 1 : 2,
      alertTier: isPm ? 'TIER_1_HARD_STOP' : 'TIER_2_SOFT_STOP',
      alertLevel: isPm ? 'HARD_STOP_CONTRAINDICATION' : 'SOFT_STOP_WARNING',
      alertTitle: `${g2c19 === 'PM' ? 'CPIC HARD STOP (CYP2C19 PM)' : 'CPIC/DDGI CYP2C19 YETERSİZLİĞİ'}: Klopidogrel Stent Trombozu Riski`,
      message: `Hasta CYP2C19 ${phenoLabelTr(g2c19)} genotipindedir${conv2c19By.length > 0 && g2c19 !== 'PM' ? ` (+ ${conv2c19By.join(' / ')} fenokonversiyonu → efektif ${eff2c19})` : ''}. Klopidogrel aktif tiyol metabolitine dönüşemez; AKS/PKG hastalarında stent trombozu ve majör kardiyovasküler olay (MACE) riski belirgin artar (CPIC 2022).`,
      mechanism: 'CYP2C19 fonksiyon kaybı alelleri (*2/*3) nedeniyle klopidogrel biyoaktivasyon blokajı.',
      clinicalSeverity: isPm ? 'CRITICAL' : 'MAJOR',
      interruptive: true,
      blocksConfirmation: isPm,
      evidenceLevel: 'CPIC Clopidogrel/CYP2C19 2022 Kılavuzu (PMID: 35034351) & FDA Boxed Warning',
      guidelineSource: 'Lee CR et al., Clin Pharmacol Ther 2022 (PMID: 35034351)',
      recommendations: [
        'Klopidogrel yerine CYP2C19 bağımsız P2Y12 inhibitörü Prasugrel (EFFİENT) veya Tikagrelor (BRİLİNTА) kullanınız.',
        'Genetik PM hastada PPİ değişimi tek başına yeterli değildir; antitrombositer ajanın kendisi değiştirilmelidir.'
      ],
      involvedDrugs: [makeRef(clopidogrel)],
      alertClass: isPm ? 'danger' : 'warning',
      badgeLabel: isPm ? '🧬 CYP2C19 PM KLOPİDOGREL (X)' : '🧬 CYP2C19 IM KLOPİDOGREL (D)'
    });
  }

  // 3d. CYP2C19 Genetik PM (veya IM→PM fenokonversiyonu) + Hassas CYP2C19 Substratları (Sitalopram, Essitalopram, Amitriptilin, Vorikonazol)
  if (g2c19 === 'PM' || (g2c19 === 'IM' && eff2c19 === 'PM')) {
    const subs2c19 = systemic.filter(c => CYP2C19_TOXICITY_SUBSTRATES.has(c.canonicalKey));
    if (subs2c19.length > 0) {
      if (g2c19 === 'PM') {
        for (const s of subs2c19) suppressedRedundantInhibitionPairs.push({ substrateKey: s.canonicalKey, enzyme: 'CYP2C19' });
      }
      alerts.push({
        ruleId: 'PGX_CYP2C19_PM_SUBSTRATE_001',
        tier: 2,
        alertTier: 'TIER_2_SOFT_STOP',
        alertLevel: 'SOFT_STOP_WARNING',
        alertTitle: `${g2c19 === 'PM' ? 'CPIC GENETİK PM' : 'DDGI FENOKONVERSİYON (IM→PM)'}: CYP2C19 Substrat Birikimi (${subs2c19.map(s => s.displayNameTr).join(' / ')})`,
        message: `CYP2C19 efektif PM durumunda ${subs2c19.map(s => s.displayNameTr).join(' / ')} maruziyeti belirgin artar (Sitalopram/Essitalopram: QTc uzaması ve TdP; Vorikonazol: hepatotoksisite/nörotoksisite; TCA: kardiyotoksisite).`,
        mechanism: 'CYP2C19 klirens kaybı sonucu yavaşlamış eliminasyon (CPIC 2023).',
        clinicalSeverity: 'MAJOR',
        interruptive: true,
        blocksConfirmation: false,
        evidenceLevel: 'CPIC SSRI/TCA/Voriconazole Guidelines (PMID: 37032427; PMID: 27981572)',
        guidelineSource: 'Bousman et al., CPT 2023; Moriyama et al., CPT 2017',
        recommendations: [
          'Başlangıç dozunu %50 azaltınız (Sitalopram maks 20 mg, Essitalopram maks 10 mg) veya CYP2C19 dışı alternatif seçiniz.'
        ],
        involvedDrugs: subs2c19.map(makeRef),
        alertClass: 'warning',
        badgeLabel: '🧬 CYP2C19 PM DOZ AZALT (D)'
      });
    }
  }

  // 3e. CYP2C19 UM + Vorikonazol -> Tedavi Başarısızlığı (CPIC 2017)
  const voriconazole = systemic.find(c => c.canonicalKey === 'voriconazole');
  if (voriconazole && g2c19 === 'UM') {
    alerts.push({
      ruleId: 'PGX_CYP2C19_UM_VORICONAZOLE_001',
      tier: 2,
      alertTier: 'TIER_2_SOFT_STOP',
      alertLevel: 'SOFT_STOP_WARNING',
      alertTitle: 'CPIC FARMAKOGENETİK UYARI (CYP2C19 UM): Vorikonazol Terapötik Başarısızlık Riski',
      message: 'CYP2C19 Ultrahızlı Metabolizör (UM) hastalarda vorikonazol hızla metabolize olarak subterapötik düzeyde kalır; invaziv aspergilloz/fungal enfeksiyonda tedavi başarısızlığı ve mortalite riski yüksektir.',
      mechanism: 'CYP2C19*17/*17 ultra-hızlı metabolizması ile hedef vadi konsantrasyonuna (<1 mg/L) ulaşılamaması.',
      clinicalSeverity: 'MAJOR',
      interruptive: true,
      blocksConfirmation: false,
      evidenceLevel: 'CPIC Voriconazole/CYP2C19 Guideline (PMID: 27981572)',
      guidelineSource: 'Moriyama B et al., Clin Pharmacol Ther 2017 (PMID: 27981572)',
      recommendations: [
        'CYP2C19 bağımsız alternatif antifungal (Lipozomal Amfoterisin B, Posakonazol veya İsavukonazol) tercih ediniz.'
      ],
      involvedDrugs: [makeRef(voriconazole)],
      alertClass: 'warning',
      badgeLabel: '🧬 CYP2C19 UM VORİKONAZOL (D)'
    });
  }

  return {
    conversions,
    alerts,
    suppressedRedundantInhibitionPairs,
    hasActiveGenotype
  };
}

/**
 * ETKİLEŞİMLİ NEDENSELLİK DEĞERLENDİRME MOTORU (DIPS + BABINE + RUCAM — FAZ 8)
 *
 * Bilimsel Dayanaklar:
 * 1. DIPS (Drug Interaction Probability Scale): Horn JR, Hansten PD, Chan LN.
 *    Ann Pharmacother 2007;41(4):674-680 (PMID: 17389673)
 * 2. BABINE (Herb-Drug Interaction Causality Scale): Cnudde C et al. (2024)
 *    — Bitkisel ürün doğrulaması, kimyasal içerik/tağşiş kontrolü, doz-yanıt ve
 *    dechallenge/rechallenge parametrelerini içeren HDI'ye özgü nedensellik ölçeği
 * 3. RUCAM (Updated Roussel Uclaf Causality Assessment Method): Danan G, Teschke R.
 *    Int J Mol Sci 2016;17(1):14 (PMID: 26712741) — İlaç/bitkisel kaynaklı karaciğer
 *    hasarı (DILI / HILI) nedensellik skorlaması (R-oranı: Hepatoselüler vs Kolestatik/Mikst)
 */

export type TriStateAnswer = 'YES' | 'NO' | 'UNKNOWN';

// ============================================================================
// 1. DIPS — DRUG INTERACTION PROBABILITY SCALE (HORN ET AL., 2007)
// ============================================================================

export interface DipsInput {
  q1PreviousCredibleReports: TriStateAnswer;       // +1 / -1 / 0
  q2ConsistentWithPrecipitantProps: TriStateAnswer; // +1 / -1 / 0
  q3ConsistentWithObjectProps: TriStateAnswer;      // +1 / -1 / 0
  q4TimeCourseReasonable: TriStateAnswer;           // +1 / -1 / 0
  q5DechallengeResolved: TriStateAnswer;            // +1 / -2 / 0
  q6RechallengeRecurred: TriStateAnswer;            // +2 / -1 / 0
  q7AlternativeCausesExist: TriStateAnswer;         // -1 (YES) / +1 (NO) / 0
  q8ObjectConcentrationAltered: TriStateAnswer;     // +1 / 0 / 0
  q9ObjectiveEvidenceOfInteraction: TriStateAnswer; // +1 / 0 / 0
  q10DoseResponseObserved: TriStateAnswer;          // +1 / -1 / 0
}

export interface CausalityScoreResult {
  scale: 'DIPS' | 'BABINE' | 'RUCAM';
  score: number;
  maxPossibleScore: number;
  category: 'HIGHLY_PROBABLE' | 'PROBABLE' | 'POSSIBLE' | 'DOUBTFUL' | 'UNLIKELY_OR_EXCLUDED';
  categoryLabelTr: string;
  clinicalInterpretationTr: string;
  tufamReportDraftTr: string;
}

const DIPS_WEIGHTS: Array<{ key: keyof DipsInput; labelTr: string; yes: number; no: number; unknown: number }> = [
  { key: 'q1PreviousCredibleReports', labelTr: '1. Bu etkileşim için insanlarda güvenilir önceki bildirimler var mı?', yes: 1, no: -1, unknown: 0 },
  { key: 'q2ConsistentWithPrecipitantProps', labelTr: '2. Etkileşim, tetikleyici ilacın (perpetrator) bilinen özellikleriyle uyumlu mu?', yes: 1, no: -1, unknown: 0 },
  { key: 'q3ConsistentWithObjectProps', labelTr: '3. Etkileşim, etkilenen ilacın (object) bilinen PK/PD özellikleriyle uyumlu mu?', yes: 1, no: -1, unknown: 0 },
  { key: 'q4TimeCourseReasonable', labelTr: '4. Klinik olayın başlangıç zamanlaması etkileşim mekanizmasıyla uyumlu mu?', yes: 1, no: -1, unknown: 0 },
  { key: 'q5DechallengeResolved', labelTr: '5. Tetikleyici kesildiğinde (dechallenge) etkileşim geriledi mi?', yes: 1, no: -2, unknown: 0 },
  { key: 'q6RechallengeRecurred', labelTr: '6. Tetikleyici yeniden verildiğinde (rechallenge) etkileşim tekrarladı mı?', yes: 2, no: -1, unknown: 0 },
  { key: 'q7AlternativeCausesExist', labelTr: '7. Klinik olayı açıklayabilecek makul alternatif neden(ler) var mı?', yes: -1, no: 1, unknown: 0 },
  { key: 'q8ObjectConcentrationAltered', labelTr: '8. Etkilenen ilacın plazma/kan düzeyi (TDM) etkileşimle uyumlu değişti mi?', yes: 1, no: 0, unknown: 0 },
  { key: 'q9ObjectiveEvidenceOfInteraction', labelTr: '9. Etkileşimi doğrulayan nesnel laboratuvar/EKG kanıtı (INR, QTc, K⁺ vb.) var mı?', yes: 1, no: 0, unknown: 0 },
  { key: 'q10DoseResponseObserved', labelTr: '10. Tetikleyici dozu artırıldığında/azaltıldığında etkileşim şiddeti değişti mi?', yes: 1, no: -1, unknown: 0 }
];

export const DIPS_QUESTIONS = DIPS_WEIGHTS;

export function calculateDipsScore(
  input: Partial<DipsInput>,
  context?: { precipitantName?: string; objectName?: string; eventDescription?: string }
): CausalityScoreResult {
  let score = 0;
  for (const q of DIPS_WEIGHTS) {
    const ans = input[q.key] || 'UNKNOWN';
    if (ans === 'YES') score += q.yes;
    else if (ans === 'NO') score += q.no;
    else score += q.unknown;
  }

  let category: CausalityScoreResult['category'];
  let categoryLabelTr: string;
  let clinicalInterpretationTr: string;

  if (score > 8) {
    category = 'HIGHLY_PROBABLE';
    categoryLabelTr = 'Yüksek Olasılıklı (>8 puan)';
    clinicalInterpretationTr = 'İlaç-ilaç etkileşimi çok güçlü klinik/farmakokinetik nedensellik göstermektedir; TÜFAM farmakovijilans bildirimi ve tedavi revizyonu önerilir.';
  } else if (score >= 5) {
    category = 'PROBABLE';
    categoryLabelTr = 'Olası (5–8 puan)';
    clinicalInterpretationTr = 'Etkileşim klinik tablonun muhtemel nedenidir; tetikleyici değişimi veya doz uyarlaması + izlem önerilir.';
  } else if (score >= 2) {
    category = 'POSSIBLE';
    categoryLabelTr = 'Mümkün (2–4 puan)';
    clinicalInterpretationTr = 'Etkileşim olası faktörlerden biridir; alternatif klinik nedenler dışlanırken yakın izlem sürdürülmelidir.';
  } else {
    category = 'DOUBTFUL';
    categoryLabelTr = 'Şüpheli (<2 puan)';
    clinicalInterpretationTr = 'Mevcut verilerle nedensellik zayıftır; birincil hastalık progresyonu veya diğer komorbid nedenler araştırılmalıdır.';
  }

  const pairStr = `${context?.precipitantName || 'Tetikleyici İlaç'} + ${context?.objectName || 'Etkilenen İlaç'}`;
  const tufamReportDraftTr = `DIPS Nedensellik Özeti (Horn 2007): ${pairStr} | Olay: ${context?.eventDescription || 'Advers etkileşim şüphesi'} | Skor: ${score}/11 (${categoryLabelTr}).`;

  return {
    scale: 'DIPS',
    score,
    maxPossibleScore: 11,
    category,
    categoryLabelTr,
    clinicalInterpretationTr,
    tufamReportDraftTr
  };
}

// ============================================================================
// 2. BABINE — HERB-DRUG INTERACTION (HDI) NEDENSELLİK ÖLÇEĞİ (CNUDDE 2024)
// ============================================================================

export interface BabineHdiInput {
  plausibleHdiMechanismOrLiterature: TriStateAnswer; // +2 / -1 / 0
  botanicalIdentityAndFormVerified: TriStateAnswer;  // +2 / -1 / 0 (ConPhyMP/tür/ekstre doğrulaması)
  adulterationOrContaminationRuledOut: TriStateAnswer; // +1 / -2 / 0 (tağşiş dışlandı mı?)
  compatibleTimeCourse: TriStateAnswer;              // +2 / -2 / 0
  dechallengeImproved: TriStateAnswer;               // +2 / -2 / 0
  rechallengePositive: TriStateAnswer;               // +2 / -1 / 0
  objectiveLabOrTdmChange: TriStateAnswer;           // +2 / 0 / 0
  alternativeCausesExcluded: TriStateAnswer;         // +1 / -2 / 0
}

export const BABINE_QUESTIONS: Array<{ key: keyof BabineHdiInput; labelTr: string; yes: number; no: number; unknown: number }> = [
  { key: 'plausibleHdiMechanismOrLiterature', labelTr: '1. Bitkisel ürün-ilaç çifti için insan PK/klinik literatür veya makul mekanizma var mı?', yes: 2, no: -1, unknown: 0 },
  { key: 'botanicalIdentityAndFormVerified', labelTr: '2. Bitkinin Latince türü, kullanılan kısmı ve ekstre/çay formu (ConPhyMP) doğrulandı mı?', yes: 2, no: -1, unknown: 0 },
  { key: 'adulterationOrContaminationRuledOut', labelTr: '3. Üründe farmasötik tağşiş (gizli ilaç/ağır metal) olasılığı dışlandı mı?', yes: 1, no: -2, unknown: 0 },
  { key: 'compatibleTimeCourse', labelTr: '4. Bitkisel ürün başlangıcı/kesimi ile klinik olay arasındaki süre uyumlu mu?', yes: 2, no: -2, unknown: 0 },
  { key: 'dechallengeImproved', labelTr: '5. Bitkisel ürün kesildiğinde (dechallenge) klinik/lab tablo düzeldi mi?', yes: 2, no: -2, unknown: 0 },
  { key: 'rechallengePositive', labelTr: '6. Bitkisel ürün yeniden alındığında (rechallenge) olay tekrarladı mı?', yes: 2, no: -1, unknown: 0 },
  { key: 'objectiveLabOrTdmChange', labelTr: '7. Etkileşim nesnel lab/TDM ölçümüyle (INR, takrolimus vadi, ALT/AST vb.) doğrulandı mı?', yes: 2, no: 0, unknown: 0 },
  { key: 'alternativeCausesExcluded', labelTr: '8. Eşzamanlı reçeteli ilaç değişimi ve altta yatan hastalık alevlenmesi dışlandı mı?', yes: 1, no: -2, unknown: 0 }
];

export function calculateBabineHdiScore(
  input: Partial<BabineHdiInput>,
  context?: { herbName?: string; drugName?: string; eventDescription?: string }
): CausalityScoreResult {
  let score = 0;
  for (const q of BABINE_QUESTIONS) {
    const ans = input[q.key] || 'UNKNOWN';
    if (ans === 'YES') score += q.yes;
    else if (ans === 'NO') score += q.no;
    else score += q.unknown;
  }

  let category: CausalityScoreResult['category'];
  let categoryLabelTr: string;
  let clinicalInterpretationTr: string;

  if (score >= 10) {
    category = 'HIGHLY_PROBABLE';
    categoryLabelTr = 'Yüksek Olasılıklı HDI (≥10 puan)';
    clinicalInterpretationTr = 'Botanik kimlik, zamanlama ve klinik/lab verileri bitkisel-ilaç etkileşimini güçlü biçimde doğrulamaktadır; ürünün kesilmesi ve TÜFAM bildirimi önerilir.';
  } else if (score >= 6) {
    category = 'PROBABLE';
    categoryLabelTr = 'Olası HDI (6–9 puan)';
    clinicalInterpretationTr = 'Bitkisel-ilaç etkileşimi muhtemeldir; ürünün kesilerek hedefin (INR/TDM/enzim) izlenmesi ve ürün ambalajının incelenmesi önerilir.';
  } else if (score >= 3) {
    category = 'POSSIBLE';
    categoryLabelTr = 'Mümkün HDI (3–5 puan)';
    clinicalInterpretationTr = 'HDI olasıdır ancak botanik kimlik veya tağşiş belirsizliği sürebilir (Babos 2021: HDI olgularının %37,4\'ü nedensel olarak kanıtlanamamıştır).';
  } else {
    category = 'DOUBTFUL';
    categoryLabelTr = 'Şüpheli / Zayıf HDI (<3 puan)';
    clinicalInterpretationTr = 'Mevcut kanıtlarla nedensel HDI ilişkisi zayıftır; reçeteli ilaçlar, gizli tağşiş veya komorbid nedenler öncelikle araştırılmalıdır.';
  }

  const pairStr = `${context?.herbName || 'Bitkisel Ürün'} + ${context?.drugName || 'İlaç'}`;
  const tufamReportDraftTr = `BABINE HDI Nedensellik Özeti (Cnudde 2024): ${pairStr} | Olay: ${context?.eventDescription || 'HDI şüphesi'} | Skor: ${score}/14 (${categoryLabelTr}).`;

  return {
    scale: 'BABINE',
    score,
    maxPossibleScore: 14,
    category,
    categoryLabelTr,
    clinicalInterpretationTr,
    tufamReportDraftTr
  };
}

// ============================================================================
// 3. UPDATED RUCAM — DILI / HILI HEPATOTOKSİSİTE NEDENSELLİK ÖLÇEĞİ (DANAN 2016)
// ============================================================================

export type RucamInjuryType = 'HEPATOCELLULAR' | 'CHOLESTATIC_MIXED';

export interface RucamInput {
  /** ALT / ULN oranı (opsiyonel R-oranı hesabı için) */
  altUlnRatio?: number | null;
  /** ALP / ULN oranı (opsiyonel R-oranı hesabı için) */
  alpUlnRatio?: number | null;
  /** Manuel yaralanma tipi (ALT/ALP verilmezse kullanılır) */
  injuryType?: RucamInjuryType;
  /** 1. Başlangıç zamanlaması: +2 (5–90 gün), +1 (<5 veya >90 gün ya da kesim sonrası ≤15/30g), 0 (uyumsuz) */
  timeToOnsetPoints: 2 | 1 | 0;
  /** 2. Kesim sonrası seyir (dechallenge): +3 (≥%50 düşüş ≤8g), +2 (≥%50 düşüş ≤30g), +1 (kolestatik ≥%50 ≤180g), 0 (bilinmiyor), -2 (düşmedi/arttı) */
  courseAfterCessationPoints: 3 | 2 | 1 | 0 | -2;
  /** 3. Risk faktörleri: alkol/gebelik (+1) + yaş ≥55 (+1) => 0..2 */
  riskFactorsPoints: 0 | 1 | 2;
  /** 4. Eşzamanlı hepatotoksik ilaçlar: 0 (yok), -1 (uyumlu başlangıç), -2 (bilinen hepatotoksin), -3 (başka ajan kanıtlı) */
  concomitantDrugsPoints: 0 | -1 | -2 | -3;
  /** 5. İlaç dışı nedenlerin dışlanması (viral hepatit A/B/C/E, biliyer obstrüksiyon, iskemi, otoimmün): +2 (tümü dışlandı) .. -3 (alternatif neden olası) */
  nonDrugCausesPoints: 2 | 1 | 0 | -2 | -3;
  /** 6. Önceki hepatotoksisite bilgisi (LiverTox/KÜB): +2 (etikette/LiverTox A-B), +1 (yayınlanmış), 0 (bilinmiyor) */
  previousHepatotoxInfoPoints: 2 | 1 | 0;
  /** 7. Rechallenge yanıtı: +3 (pozitif ≥2×ULN), +1 (uyumlu), 0 (yapılmadı), -2 (negatif) */
  rechallengePoints: 3 | 1 | 0 | -2;
}

export interface RucamResult extends CausalityScoreResult {
  rRatio: number | null;
  injuryType: RucamInjuryType;
  injuryLabelTr: string;
}

export function calculateRucamScore(
  input: RucamInput,
  context?: { agentName?: string }
): RucamResult {
  let rRatio: number | null = null;
  let injuryType: RucamInjuryType = input.injuryType || 'HEPATOCELLULAR';

  if (
    typeof input.altUlnRatio === 'number' && input.altUlnRatio > 0 &&
    typeof input.alpUlnRatio === 'number' && input.alpUlnRatio > 0
  ) {
    rRatio = Number((input.altUlnRatio / input.alpUlnRatio).toFixed(2));
    injuryType = rRatio >= 5 ? 'HEPATOCELLULAR' : 'CHOLESTATIC_MIXED';
  }

  const injuryLabelTr = injuryType === 'HEPATOCELLULAR'
    ? `Hepatoselüler Tip${rRatio !== null ? ` (R = ${rRatio} ≥ 5)` : ''}`
    : `Kolestatik / Mikst Tip${rRatio !== null ? ` (R = ${rRatio} < 5)` : ''}`;

  const score =
    (Number(input.timeToOnsetPoints) || 0) +
    (Number(input.courseAfterCessationPoints) || 0) +
    (Number(input.riskFactorsPoints) || 0) +
    (Number(input.concomitantDrugsPoints) || 0) +
    (Number(input.nonDrugCausesPoints) || 0) +
    (Number(input.previousHepatotoxInfoPoints) || 0) +
    (Number(input.rechallengePoints) || 0);

  let category: CausalityScoreResult['category'];
  let categoryLabelTr: string;
  let clinicalInterpretationTr: string;

  if (score >= 9) {
    category = 'HIGHLY_PROBABLE';
    categoryLabelTr = 'Yüksek Olasılıklı DILI/HILI (≥9 puan)';
    clinicalInterpretationTr = 'Güncel RUCAM (2016) skoruna göre ilaç/bitkisel kaynaklı karaciğer hasarı çok yüksek olasılıklıdır; şüpheli ajan derhal kesilmeli, Hy Yasası (ALT >3×ULN + Bilirubin >2×ULN) açısından acil izlem ve TÜFAM bildirimi yapılmalıdır.';
  } else if (score >= 6) {
    category = 'PROBABLE';
    categoryLabelTr = 'Olası DILI/HILI (6–8 puan)';
    clinicalInterpretationTr = 'Şüpheli ajanın karaciğer hasarına yol açma olasılığı yüksektir; ajanın kesilmesi ve 48–72 saatte bir ALT/AST/INR/Bilirubin takibi önerilir.';
  } else if (score >= 3) {
    category = 'POSSIBLE';
    categoryLabelTr = 'Mümkün DILI/HILI (3–5 puan)';
    clinicalInterpretationTr = 'DILI/HILI olasıdır; viral hepatitler (HAV/HBV/HCV/HEV), biliyer ultrason ve otoimmün panelin tamamlanması gerekir.';
  } else if (score >= 1) {
    category = 'DOUBTFUL';
    categoryLabelTr = 'Olasılık Düşük (1–2 puan)';
    clinicalInterpretationTr = 'Nedensel ilişki zayıftır; ilaç dışı hepatobiliyer nedenler öncelikle araştırılmalıdır.';
  } else {
    category = 'UNLIKELY_OR_EXCLUDED';
    categoryLabelTr = 'Dışlandı (≤0 puan)';
    clinicalInterpretationTr = 'Güncel RUCAM skoruna göre şüpheli ajan kaynaklı hepatotoksisite dışlanmıştır.';
  }

  const tufamReportDraftTr = `Updated RUCAM DILI/HILI Özeti (Danan 2016): ${context?.agentName || 'Şüpheli Ajan'} | Patern: ${injuryLabelTr} | Skor: ${score}/14 (${categoryLabelTr}).`;

  return {
    scale: 'RUCAM',
    score,
    maxPossibleScore: 14,
    category,
    categoryLabelTr,
    clinicalInterpretationTr,
    tufamReportDraftTr,
    rRatio,
    injuryType,
    injuryLabelTr
  };
}

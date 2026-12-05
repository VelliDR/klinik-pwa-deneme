// ============================================================================
// SAFETY ALERTS & DRUG SEARCH CONTROLLER
// Akılcı İlaç, Güvenlik Kalkanı, TİTCK Arama ve Tedavi Listesi Denetleyicisi
// ============================================================================
import { appState } from '../state';
import { escapeHtml, getEl, getNum, getChk } from '../utils/domUtils';
import { getSvgIcon, replaceEmojisWithSvg } from '../utils/icons';
import type { PatientAgeResult } from './biometryController';
import { getTdmGuidance } from '../engines/safetyPrescriptionEngine';
import {
    evaluateUnifiedPrescriptionSafety,
    renderQuickSafetySummaryHTML,
    renderTier12ActionCardHTML,
    renderPddiMonographsHTML,
    renderTier34CollapsibleHTML
} from '../engines/unifiedSafetyOrchestrator';
import { DISCONTINUED_LOOKBACK_PRESETS } from '../engines/advancedPharmacologyEngine';
import {
    ensurePddiMonographsReady,
    isPddiMonographsReady
} from '../engines/pddiMonographEngine';
import { parseItsBarcode } from '../engines/itsBarcodeParser';
import {
    isDrugCatalogReady,
    ensureDrugCatalogReady,
    searchDrugsAsync,
    findCatalogDrugSync,
    type DrugSearchMode,
    type DrugFilterOptions,
    type NormalizedDrugRecord
} from '../db/titckIndexedDB';
import {
    ensureIcd10DictionaryReady,
    getAtcIndicationBadges,
    getAtcIcd10Profile
} from '../engines/icd10DictionaryEngine';
import {
    ensureDdiMatrixReady,
    isDdiMatrixReady
} from '../engines/ddiMatrixEngine';
import {
    ensureSupplementCatalogReady,
    isSupplementCatalogReady,
    searchSupplementCatalog,
    getSupplementByIdSync,
    getDefaultFormulation,
    getTurkishMixturePresetsSync,
    renderSupplementAlertsHTML,
    SUPPLEMENT_CATEGORY_LABELS_TR
} from '../engines/supplementInteractionEngine';
import type { SupplementCategory } from '../types/clinical';
import { findMonographSync } from '../monographEngine';
import { formatTlPrice, getDrugBadgesHTML } from '../drugEngine';
import { openDrugEquivalentsModal } from './equivalentsModalController';

export type { DrugSearchMode };

declare global {
    interface Window {
        removeDrug?: (index: number) => void;
    }
}

let onTabsUpdateCallback: () => void = () => {};
let ddiRefreshPending = false;
let pddiRefreshPending = false;
let supplementRefreshPending = false;
let currentSupplementCategory: SupplementCategory | 'all' = 'all';
const boundDocuments = new WeakSet<Document>();

export function setDrugUpdateCallback(callback: () => void): void {
    onTabsUpdateCallback = callback;
}

// ----------------------------------------------------------------------------
// 1. GÜVENLİK VE AKILCI REÇETE KONTROLÜ
// ----------------------------------------------------------------------------
export function updateSafetyAlertsCard(ageData: PatientAgeResult): void {
    const isNeonate = (ageData.days !== null && ageData.days !== undefined && ageData.days <= 28);
    const selectedDrugs = (appState.treatment && appState.treatment.selectedDrugs) ? appState.treatment.selectedDrugs : [];
    appState.safetyPrescription.selectedSafetyDrugs = selectedDrugs;
    const safetyEgfrEl = getEl<HTMLInputElement>('input-safety-egfr');
    if (safetyEgfrEl && (typeof document === 'undefined' || document.activeElement !== safetyEgfrEl)) {
        safetyEgfrEl.placeholder = appState.biometry.egfr !== null ? `Global: ${appState.biometry.egfr} mL/dk` : 'Biyometriden otomatik';
    }
    const safetyEgfr = getNum('input-safety-egfr') ?? appState.biometry.egfr;
    const safetyTrimEl = getEl<HTMLSelectElement>('select-safety-trimester');
    if (safetyTrimEl) {
        if (!safetyTrimEl.dataset.listenerBound) {
            safetyTrimEl.dataset.listenerBound = 'true';
            safetyTrimEl.addEventListener('change', () => {
                safetyTrimEl.dataset.userModified = 'true';
            });
        }
        if (!safetyTrimEl.dataset.userModified &&
            (typeof document === 'undefined' || document.activeElement !== safetyTrimEl)) {
            const activeTrim = appState.obgyn.trimester || appState.obgyn.eddData?.trimester || 0;
            safetyTrimEl.value = String(activeTrim);
        }
    }
    const safetyTrim = getNum('select-safety-trimester') || (appState.obgyn.trimester || appState.obgyn.eddData?.trimester || appState.medicine.pregnancyTrimester || 0);

    const outInteractions = getEl('output-safety-interactions');
    const outSupplements = getEl('output-safety-supplements');
    const outDdinter = getEl('output-safety-ddinter');
    const outDuplication = getEl('output-safety-duplication');
    const outCounseling = getEl('output-safety-counseling');
    const outWhammy = getEl('output-safety-triple-whammy');
    const outSerotonin = getEl('output-safety-serotonin');
    const outHyperkalemia = getEl('output-safety-hyperkalemia');
    const outCypStatin = getEl('output-safety-cyp-statin');
    const outRenal = getEl('output-safety-renal');
    const outPreg = getEl('output-safety-pregnancy');
    const badgeSafety = getEl('badge-safety-status');
    const selectedSupplements = appState.safetyPrescription.selectedSupplements || [];

    if (selectedDrugs.length > 0 || selectedSupplements.length > 0) {
        const patientAgeYears = ageData.y !== undefined && ageData.y !== null ? ageData.y : (appState.biometry.ageYears ?? null);
        const scrVal = getNum('input-creatinine');
        const baselineK = getNum('input-serum-k') ?? getNum('input-bg-k');
        const gestationalWeeks = appState.obgyn.eddData?.weeks;
        const pretermGw = getChk('chk-preterm') ? getNum('input-gestational-weeks') : null;
        const isPediatricOrNeonate = isNeonate || (patientAgeYears !== null && patientAgeYears < 18);

        if (selectedSupplements.length > 0 && !isSupplementCatalogReady() && !supplementRefreshPending) {
            supplementRefreshPending = true;
            void ensureSupplementCatalogReady()
                .then(loaded => {
                    if (loaded && (appState.safetyPrescription.selectedSupplements?.length || 0) > 0) {
                        onTabsUpdateCallback();
                    }
                })
                .catch(() => {
                    // Çevrimdışı veya takviye kataloğu yüklenemezse diğer kalkanlar çalışmaya devam eder
                })
                .finally(() => {
                    supplementRefreshPending = false;
                });
        }

        if (!isDdiMatrixReady() && !ddiRefreshPending) {
            ddiRefreshPending = true;
            void ensureDdiMatrixReady()
                .then(loaded => {
                    if (loaded && appState.treatment?.selectedDrugs?.length) {
                        onTabsUpdateCallback();
                    }
                })
                .catch(() => {
                    // Çevrimdışı veya DDI matrisi yüklenemezse çekirdek kalkanlar çalışmaya devam eder
                })
                .finally(() => {
                    ddiRefreshPending = false;
                });
        }

        if (!isPddiMonographsReady() && !pddiRefreshPending) {
            pddiRefreshPending = true;
            void ensurePddiMonographsReady()
                .then(loaded => {
                    if (loaded && appState.treatment?.selectedDrugs?.length) {
                        onTabsUpdateCallback();
                    }
                })
                .catch(() => {
                    // PDDI monografları yüklenemezse çekirdek motorlar çalışmaya devam eder
                })
                .finally(() => {
                    pddiRefreshPending = false;
                });
        }

        const cpState = appState.medicine.childPugh;
        const meldState = appState.medicine.meld3;
        const cardiacQtc = (appState.other?.cardiac as { bazett?: number; fridericia?: number } | null);
        const baselineQtcMs = typeof cardiacQtc?.fridericia === 'number'
            ? cardiacQtc.fridericia
            : (typeof cardiacQtc?.bazett === 'number' ? cardiacQtc.bazett : null);

        // Tek Doğruluk Kaynağı: Birleşik Güvenlik Orkestratörü (Ana Panel & Reçete Modalı %100 Senkron)
        const unified = evaluateUnifiedPrescriptionSafety(selectedDrugs, {
            egfr: safetyEgfr,
            serumCreatinineMgDl: scrVal,
            ageYears: patientAgeYears,
            ageMonths: appState.biometry.ageMonths,
            ageDays: ageData.days ?? appState.biometry.ageDays ?? null,
            isNeonate,
            gestationalAgeWeeks: pretermGw,
            heightCm: appState.biometry.heightCm,
            weightKg: appState.biometry.weightKg,
            gender: appState.biometry.gender,
            trimester: safetyTrim,
            isPregnant: safetyTrim > 0 || (typeof gestationalWeeks === 'number' && gestationalWeeks > 0),
            pregnancyWeeks: typeof gestationalWeeks === 'number' ? gestationalWeeks : null,
            baselineK,
            baselineQtcMs,
            childPughClass: cpState?.childClass ?? null,
            childPughScore: cpState?.score ?? null,
            meldScore: meldState?.score ?? null,
            recentDiscontinuedDrugs: appState.safetyPrescription.recentDiscontinuedDrugs || [],
            admissionUnit: appState.safetyPrescription.admissionUnit || 'OUTPATIENT',
            pgxProfile: appState.safetyPrescription.pgxProfile || null,
            selectedSupplements,
            isPerioperativeElective: Boolean(appState.safetyPrescription.isPerioperativeElective || appState.surgery?.asaPs),
            diagnosis: getEl<HTMLInputElement>('input-print-diagnosis')?.value || undefined
        });

        const interactionsRes = unified.interactions;
        appState.safetyPrescription.interactions = interactionsRes;
        appState.safetyPrescription.supplementSafety = unified.supplementSafety;

        // 0b. Takviye, Vitamin & Bitki Çayı Etkileşimleri (Yalnızca kullanıcı açıkça seçtiğinde render edilir)
        if (outSupplements) {
            const suppHtml = renderSupplementAlertsHTML(unified.supplementSafety);
            if (suppHtml) {
                outSupplements.classList.remove('hidden');
                outSupplements.innerHTML = replaceEmojisWithSvg(suppHtml);
            } else {
                outSupplements.classList.add('hidden');
                outSupplements.innerHTML = '';
            }
        }

        // 0. Hızlı Özet + Klinik Bağlam Seçici (SIMPLIFY Servis / Opsiyonel PGx) + Tisdale QTc + Janusmed 9-Alan + Tier 1/2 + W3C PDDI-CDS
        if (outInteractions) {
            const curUnit = appState.safetyPrescription.admissionUnit || 'OUTPATIENT';
            const cur2d6 = appState.safetyPrescription.pgxProfile?.cyp2d6 || 'UNKNOWN_NM';
            const cur2c19 = appState.safetyPrescription.pgxProfile?.cyp2c19 || 'UNKNOWN_NM';
            const hasCustomCtx = curUnit !== 'OUTPATIENT' || cur2d6 !== 'UNKNOWN_NM' || cur2c19 !== 'UNKNOWN_NM';
            const contextBarHtml = `
              <details class="rounded-lg border ${hasCustomCtx ? 'border-indigo-600/70 bg-indigo-950/25' : 'border-slate-800 bg-slate-950/55'} text-[0.75rem]" ${hasCustomCtx ? 'open' : ''}>
                <summary class="px-2.5 py-1.5 cursor-pointer select-none flex items-center justify-between gap-2 list-none [&::-webkit-details-marker]:hidden text-slate-300 hover:text-white">
                  <span class="font-semibold text-[0.6875rem] uppercase tracking-wide text-indigo-300">Klinik Bağlam (Servis Profili / PGx Genotip)</span>
                  <span class="text-[0.6875rem] font-mono text-slate-400">${curUnit === 'OUTPATIENT' ? 'Poliklinik' : curUnit} · 2D6:${cur2d6 === 'UNKNOWN_NM' ? 'NM?' : cur2d6} · 2C19:${cur2c19 === 'UNKNOWN_NM' ? 'NM?' : cur2c19} ▾</span>
                </summary>
                <div class="px-2.5 pb-2 pt-1.5 border-t border-slate-800/70 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <label class="flex flex-col gap-0.5 text-[0.6875rem] text-slate-400">
                    <span>Klinik Servis (SIMPLIFY)</span>
                    <select id="select-cds-admission-unit" class="h-7 px-2 rounded bg-slate-900 border border-slate-700 text-slate-100 text-[0.75rem]">
                      <option value="OUTPATIENT"${curUnit === 'OUTPATIENT' ? ' selected' : ''}>Poliklinik / Ayaktan</option>
                      <option value="ICU"${curUnit === 'ICU' ? ' selected' : ''}>Yoğun Bakım (SIMPLIFY YBÜ)</option>
                      <option value="EMERGENCY"${curUnit === 'EMERGENCY' ? ' selected' : ''}>Acil Servis</option>
                      <option value="ONCOLOGY_TRANSPLANT"${curUnit === 'ONCOLOGY_TRANSPLANT' ? ' selected' : ''}>Onkoloji / Organ Nakli</option>
                    </select>
                  </label>
                  <label class="flex flex-col gap-0.5 text-[0.6875rem] text-slate-400">
                    <span>CYP2D6 Fenotip (CPIC/DDGI)</span>
                    <select id="select-cds-pgx-cyp2d6" class="h-7 px-2 rounded bg-slate-900 border border-slate-700 text-slate-100 text-[0.75rem]">
                      <option value="UNKNOWN_NM"${cur2d6 === 'UNKNOWN_NM' ? ' selected' : ''}>Bilinmiyor (Varsayılan NM)</option>
                      <option value="UM"${cur2d6 === 'UM' ? ' selected' : ''}>UM (Ultrahızlı Metabolizör)</option>
                      <option value="NM"${cur2d6 === 'NM' ? ' selected' : ''}>NM (Normal Metabolizör)</option>
                      <option value="IM"${cur2d6 === 'IM' ? ' selected' : ''}>IM (Orta Metabolizör)</option>
                      <option value="PM"${cur2d6 === 'PM' ? ' selected' : ''}>PM (Zayıf Metabolizör)</option>
                    </select>
                  </label>
                  <label class="flex flex-col gap-0.5 text-[0.6875rem] text-slate-400">
                    <span>CYP2C19 Fenotip (CPIC/DDGI)</span>
                    <select id="select-cds-pgx-cyp2c19" class="h-7 px-2 rounded bg-slate-900 border border-slate-700 text-slate-100 text-[0.75rem]">
                      <option value="UNKNOWN_NM"${cur2c19 === 'UNKNOWN_NM' ? ' selected' : ''}>Bilinmiyor (Varsayılan NM)</option>
                      <option value="UM"${cur2c19 === 'UM' ? ' selected' : ''}>UM (Ultrahızlı Metabolizör)</option>
                      <option value="NM"${cur2c19 === 'NM' ? ' selected' : ''}>NM (Normal Metabolizör)</option>
                      <option value="IM"${cur2c19 === 'IM' ? ' selected' : ''}>IM (Orta Metabolizör)</option>
                      <option value="PM"${cur2c19 === 'PM' ? ' selected' : ''}>PM (Zayıf Metabolizör)</option>
                    </select>
                  </label>
                </div>
              </details>
            `;
            const summaryHtml = renderQuickSafetySummaryHTML(unified);
            const importantAlerts = (interactionsRes?.alerts || []).filter((a: any) => a.tier === 1 || a.tier === 2);
            const tier12Html = importantAlerts.map((a: any) => renderTier12ActionCardHTML(a, unified.missingLabs)).join('');
            const pddiHtml = renderPddiMonographsHTML(unified.pddiMatches, unified.missingLabs);
            const tier34Html = renderTier34CollapsibleHTML(interactionsRes?.alerts || []);

            const combinedTopHtml = [contextBarHtml, summaryHtml, tier12Html, pddiHtml, tier34Html].filter(Boolean).join('');
            if (combinedTopHtml) {
                outInteractions.classList.remove('hidden');
                outInteractions.innerHTML = replaceEmojisWithSvg(`<div class="space-y-2">${combinedTopHtml}</div>`);
            } else {
                outInteractions.classList.add('hidden');
                outInteractions.innerHTML = '';
            }
        }

        // 1. Triple Whammy AKI (Tier motoruyla tekilleştirildi)
        const whammyRes = unified.tripleWhammy;
        appState.safetyPrescription.tripleWhammy = whammyRes;
        if (!unified.dedupedFlags.tripleWhammyCovered && (whammyRes.isTripleWhammy || whammyRes.isDoubleRisk)) {
            if (outWhammy) {
                outWhammy.classList.remove('hidden');
                outWhammy.className = `p-2.5 rounded-lg border tabular-nums space-y-1 text-xs ${whammyRes.alertClass === 'danger' ? 'bg-rose-950/50 border-rose-600/70 text-rose-200' : 'bg-amber-950/50 border-amber-600/70 text-amber-200'}`;
                outWhammy.innerHTML = replaceEmojisWithSvg(`
                    <div class="font-bold text-xs">${escapeHtml(whammyRes.title)}</div>
                    <div class="text-xs leading-relaxed">${escapeHtml(whammyRes.mechanism || '')}</div>
                    <div class="text-xs">${escapeHtml((whammyRes.recommendations || []).join(' '))}</div>
                `);
            }
        } else if (outWhammy) {
            outWhammy.classList.add('hidden');
        }

        // 2. Serotonin Sendromu Kalkanı (Hunter Kriterleri Uyumlu; MAOI kuralıyla tekilleştirildi)
        const seroRes = unified.serotoninSyndrome;
        appState.safetyPrescription.serotoninSyndrome = seroRes;
        if (!unified.dedupedFlags.serotoninCovered && seroRes.isHighRisk) {
            if (outSerotonin) {
                outSerotonin.classList.remove('hidden');
                outSerotonin.className = `p-2.5 rounded-lg border tabular-nums space-y-1 text-xs ${seroRes.alertClass === 'danger' ? 'bg-rose-950/50 border-rose-600/70 text-rose-200' : 'bg-amber-950/50 border-amber-600/70 text-amber-200'}`;
                outSerotonin.innerHTML = replaceEmojisWithSvg(`
                    <div class="font-bold text-xs">${escapeHtml(seroRes.title)}</div>
                    <div class="text-xs leading-relaxed">${escapeHtml(seroRes.mechanism || '')}</div>
                    <div class="text-xs text-slate-300 italic">${escapeHtml(seroRes.hunterCriteriaInfo || '')}</div>
                    <div class="text-xs">• <strong>Öneriler:</strong> ${escapeHtml((seroRes.recommendations || []).join(' '))}</div>
                `);
            }
        } else if (outSerotonin) {
            outSerotonin.classList.add('hidden');
        }

        // 3. Ölümcül Hiperkalemi Kalkanı
        const hyperKRes = unified.hyperkalemiaRisk;
        appState.safetyPrescription.hyperkalemiaRisk = hyperKRes;
        if (!unified.dedupedFlags.hyperkalemiaCovered && hyperKRes.isAtRisk) {
            if (outHyperkalemia) {
                outHyperkalemia.classList.remove('hidden');
                outHyperkalemia.className = `p-2.5 rounded-lg border tabular-nums space-y-1 text-xs ${hyperKRes.alertClass === 'danger' ? 'bg-rose-950/50 border-rose-600/70 text-rose-200' : 'bg-amber-950/50 border-amber-600/70 text-amber-200'}`;
                outHyperkalemia.innerHTML = replaceEmojisWithSvg(`
                    <div class="font-bold text-xs">${escapeHtml(hyperKRes.title)}</div>
                    <div class="text-xs leading-relaxed">${escapeHtml(hyperKRes.mechanism || '')}</div>
                    ${hyperKRes.riskFactorsIdentified.length > 0 ? `<div class="text-xs text-amber-300 font-semibold">• Tespit Edilen Riskler: ${escapeHtml(hyperKRes.riskFactorsIdentified.join(' | '))}</div>` : ''}
                    <div class="text-xs">• <strong>Klinik Eylem:</strong> ${escapeHtml((hyperKRes.recommendations || []).join(' '))}</div>
                `);
            }
        } else if (outHyperkalemia) {
            outHyperkalemia.classList.add('hidden');
        }

        // 4. CYP3A4 Güçlü İnhibisyonu & Statin Rabdomiyoliz Kalkanı
        const cypStatinRes = unified.cypStatinInteraction;
        appState.safetyPrescription.cypStatinInteraction = cypStatinRes;
        if (!unified.dedupedFlags.cypStatinCovered && cypStatinRes.hasInteraction) {
            if (outCypStatin) {
                outCypStatin.classList.remove('hidden');
                outCypStatin.className = `p-2.5 rounded-lg border tabular-nums space-y-1 text-xs ${cypStatinRes.alertClass === 'danger' ? 'bg-rose-950/50 border-rose-600/70 text-rose-200' : 'bg-amber-950/50 border-amber-600/70 text-amber-200'}`;
                outCypStatin.innerHTML = replaceEmojisWithSvg(`
                    <div class="font-bold text-xs">${escapeHtml(cypStatinRes.title)}</div>
                    <div class="text-xs leading-relaxed">${escapeHtml(cypStatinRes.mechanism || '')}</div>
                    <div class="text-xs text-emerald-300">• <strong>Güvenli Alternatif:</strong> ${escapeHtml([...cypStatinRes.safeAlternatives.antibiotics, ...cypStatinRes.safeAlternatives.statins].join(' | '))}</div>
                    <div class="text-xs">• <strong>Öneriler:</strong> ${escapeHtml((cypStatinRes.recommendations || []).join(' '))}</div>
                `);
            }
        } else if (outCypStatin) {
            outCypStatin.classList.add('hidden');
        }

        // 5. DOAC ve Renal Doz Kesintileri (eGFR / CrCl)
        const hasDoacLock = unified.hasDoacLock;
        const renalRes = unified.renalAdjustments;
        appState.safetyPrescription.renalAdjustments = renalRes;
        if (safetyEgfr) {
            if (renalRes && (renalRes.alertsCount ?? 0) > 0) {
                if (outRenal) {
                    outRenal.classList.remove('hidden');
                    outRenal.className = `p-2.5 rounded-lg border tabular-nums space-y-1 text-xs ${renalRes.hasContraindication ? 'bg-rose-950/50 border-rose-600/70 text-rose-200' : 'bg-amber-950/50 border-amber-600/70 text-amber-200'}`;
                    
                    let headerTitle = `Renal Dozaj Uyarısı (eGFR: ${escapeHtml(renalRes.egfr)} mL/dk)`;
                    if (renalRes.comprehensiveEvaluation?.isObesityDiscordant && typeof renalRes.cockcroftGaultCrCl === 'number') {
                        headerTitle = `[KRİTİK UYARI] Renal Dozaj & DOAC Obezite Uyuşmazlığı (eGFR: ${escapeHtml(renalRes.egfr)} vs CrCl: ${escapeHtml(renalRes.cockcroftGaultCrCl)} mL/dk)`;
                    } else if (typeof renalRes.deindexedAbsoluteGfr === 'number' && Math.abs(renalRes.deindexedAbsoluteGfr - (renalRes.egfr || 0)) >= 5) {
                        headerTitle = `Renal Dozaj (eGFR: ${escapeHtml(renalRes.egfr)} | Mutlak GFR: ${escapeHtml(renalRes.deindexedAbsoluteGfr)} mL/dk)`;
                    }

                    const alertsHtml = (renalRes.comprehensiveEvaluation?.clinicalAlerts || [])
                        .filter((a: any) => a.severity === 'CRITICAL')
                        .map((a: any) => `<div class="p-1.5 rounded bg-red-900/40 border border-red-700/60 text-red-200 font-sans font-bold text-xs">${escapeHtml(a.title)}: ${escapeHtml(a.message)}</div>`)
                        .join('');

                    outRenal.innerHTML = replaceEmojisWithSvg(`
                        <div class="font-bold text-xs">${headerTitle}</div>
                        ${alertsHtml}
                        ${(renalRes.warnings || []).map((w: any) => {
                            const tdmGuide = w.tdmGuidance || getTdmGuidance(w.drug);
                            const tdmBadge = tdmGuide ? `<span class="inline-block px-1.5 py-0.5 rounded text-[0.75rem] bg-purple-900/60 border border-purple-500 text-purple-200 font-bold uppercase mr-1">TDM ŞART</span>` : '';
                            const tdmHtml = tdmGuide ? `<div class="mt-0.5 text-[0.8125rem] text-purple-300 font-semibold">• <strong>TDM Kılavuzu:</strong> ${escapeHtml(tdmGuide)}</div>` : '';
                            return `<div class="text-xs leading-relaxed">• ${tdmBadge}<strong>${escapeHtml(w.drug)}</strong>: ${escapeHtml(w.message)}${tdmHtml}</div>`;
                        }).join('')}
                    `);
                }
            } else if (outRenal) {
                outRenal.classList.add('hidden');
            }
        } else {
            if (outRenal) {
                if (hasDoacLock) {
                    outRenal.classList.remove('hidden');
                    outRenal.className = 'p-2.5 rounded-lg border tabular-nums space-y-1 text-xs bg-rose-950/60 border-rose-600 text-rose-200';
                    outRenal.innerHTML = `
                        <div class="font-bold text-xs uppercase tracking-wide text-rose-300 flex items-center gap-1.5">${getSvgIcon('ban', 'w-4 h-4 text-rose-400 shrink-0')}<span>DOAC RENAL GÜVENLİK KİLİDİ</span></div>
                        <div class="text-xs leading-relaxed font-semibold text-rose-300">DOAC (Apiksaban/Rivaroksaban/Dabigatran/Edoksaban) reçetelerinde Cockcroft-Gault CrCl kontrolü zorunludur. Lütfen kreatinin giriniz! Obez veya renal riskli hastalarda eGFR ile doz tayini majör fatal kanama riski oluşturur.</div>
                    `;
                } else if (unified.hasPedRenalRisk) {
                    outRenal.classList.remove('hidden');
                    outRenal.className = 'p-2.5 rounded-lg border tabular-nums space-y-1 text-xs bg-rose-950/50 border-rose-600/70 text-rose-200';
                    outRenal.innerHTML = `
                        <div class="font-bold text-xs uppercase tracking-wide text-rose-300">[DİKKAT] Pediatrik Renal Dozaj Güvenlik Kalkanı Riski</div>
                        <div class="text-xs leading-relaxed font-semibold text-rose-300">Serum Kreatinini (${escapeHtml(scrVal)} mg/dL) yüksek ancak Boy (cm) girilmediği için Schwartz renal klerensi hesaplanamadı! Böbrek yetmezliği riski ve nefrotoksisite nedeniyle lütfen boy giriniz.</div>
                    `;
                } else {
                    outRenal.classList.add('hidden');
                }
            }
        }

        // 6. Gebelik & Fetal Risk (Tier motoruyla tekilleştirildi)
        const pregRes = unified.pregnancySafety;
        appState.safetyPrescription.pregnancySafety = pregRes;
        if (!unified.dedupedFlags.pregnancyCovered && pregRes && pregRes.alertsCount > 0) {
            if (outPreg) {
                outPreg.classList.remove('hidden');
                outPreg.className = `p-2.5 rounded-lg border tabular-nums space-y-1 text-xs ${pregRes.hasSevereFetalRisk ? 'bg-rose-950/50 border-rose-600/70 text-rose-200' : 'bg-amber-950/50 border-amber-600/70 text-amber-200'}`;
                outPreg.innerHTML = replaceEmojisWithSvg(`
                    <div class="font-bold text-xs">Gebelik ve Fetotoksisite Uyarısı (${escapeHtml(safetyTrim || (gestationalWeeks ? Math.ceil(gestationalWeeks / 13) : ''))}. Trimester${gestationalWeeks ? ` - ${gestationalWeeks}. Hafta` : ''})</div>
                    ${pregRes.alerts.map((a: any) => `<div class="text-xs leading-relaxed">• <strong>${escapeHtml(a.drugName)} (Kategori ${escapeHtml(a.category)})</strong>: ${escapeHtml(a.warning)}</div>`).join('')}
                `);
            }
        } else if (outPreg) {
            outPreg.classList.add('hidden');
        }

        // 7. Yenidoğan İlaç Toksisite ve Kontrendikasyon Kalkanı
        const outNeoDrug = getEl('output-safety-neonatal');
        const neoDrugRes = unified.neonatalDrugSafety;
        appState.safetyPrescription.neonatalDrugSafety = neoDrugRes;
        if (!unified.dedupedFlags.neonatalCovered && neoDrugRes && neoDrugRes.alertsCount > 0) {
            if (outNeoDrug) {
                outNeoDrug.classList.remove('hidden');
                outNeoDrug.className = `p-2.5 rounded-lg border tabular-nums space-y-1 text-xs ${neoDrugRes.hasContraindication ? 'bg-rose-950/50 border-rose-600/70 text-rose-200' : 'bg-amber-950/50 border-amber-600/70 text-amber-200'}`;
                outNeoDrug.innerHTML = replaceEmojisWithSvg(`
                    <div class="font-bold text-xs">Yenidoğan İlaç Güvenlik Kalkanı</div>
                    ${neoDrugRes.alerts.map((a: any) => `<div class="text-xs leading-relaxed">• <strong>${escapeHtml(a.drugName)}</strong>: ${escapeHtml(a.warning)}</div>`).join('')}
                `);
            }
        } else if (outNeoDrug) {
            outNeoDrug.classList.add('hidden');
        }

        // 7b. Hepatik İlaç Güvenliği & Child-Pugh / LiverTox DILI Kalkanı
        const outHepatic = getEl('output-safety-hepatic');
        const hepRes = unified.hepaticSafety;
        appState.safetyPrescription.hepaticSafety = hepRes;
        if (cpState?.childClass && hepRes && hepRes.alertsCount > 0) {
            if (outHepatic) {
                outHepatic.classList.remove('hidden');
                outHepatic.className = `p-2.5 rounded-lg border tabular-nums space-y-1.5 text-xs ${hepRes.hasContraindication ? 'bg-rose-950/55 border-rose-600/75 text-rose-100' : 'bg-amber-950/50 border-amber-600/70 text-amber-100'}`;
                outHepatic.innerHTML = `
                    <div class="flex flex-wrap items-center justify-between gap-1.5">
                        <span class="font-bold text-xs">Hepatik İlaç Güvenlik Kalkanı (Child-Pugh Sınıf ${escapeHtml(cpState.childClass)}${meldState ? ` • MELD 3.0: ${meldState.score}` : ''})</span>
                        <span class="text-[0.6875rem] font-mono px-1.5 py-0.2 rounded border ${hepRes.hasContraindication ? 'bg-rose-900/80 text-rose-200 border-rose-500/70' : 'bg-amber-900/80 text-amber-200 border-amber-500/70'}">${hepRes.hasContraindication ? 'Kontrendike / Kaçının' : 'Doz / İzlem'}</span>
                    </div>
                    ${hepRes.alerts.map(a => `
                        <div class="text-[0.75rem] leading-relaxed">
                            • <strong>${escapeHtml(a.drugName)}</strong> <span class="font-mono text-[0.6875rem] px-1 rounded bg-slate-900/70 border border-white/15">${escapeHtml(a.weersinkCategory)}</span>${a.highExtractionRatioShunt ? ' <span class="font-mono text-[0.6875rem] text-fuchsia-200">[EH&gt;0,7 Şant]</span>' : ''}${a.diliScore ? ` <span class="font-mono text-[0.6875rem] opacity-85">[DILI ${escapeHtml(a.diliScore)}]</span>` : ''}: ${escapeHtml(a.warning)} <span class="opacity-90">${escapeHtml(a.recommendation)}</span>
                        </div>
                    `).join('')}
                `;
            }
        } else if (outHepatic) {
            outHepatic.classList.add('hidden');
            outHepatic.innerHTML = '';
        }

        // 8. DDInter 2.0 (Tier 1-2 ve Kanıtlı PDDI Monograflarıyla tekilleştirilmiş)
        const ddiEval = unified.ddiMatrix;

        // 8a. DDInter 2.0 & 28 Küratörlü Türkçe Etkileşim Çıktısı (Major açık, Moderate kapalı akordeon!)
        if (outDdinter) {
            const topDdiAlerts = [...ddiEval.curatedAlerts, ...ddiEval.majorAlerts];
            const modAlerts = ddiEval.moderateAlerts;

            if (topDdiAlerts.length > 0 || modAlerts.length > 0) {
                outDdinter.classList.remove('hidden');
                const topHtml = topDdiAlerts.map(a => {
                    const isCrit = a.severity === 'K';
                    const cls = isCrit
                        ? 'bg-rose-950/50 border-rose-600/75 text-rose-100'
                        : 'bg-amber-950/50 border-amber-600/70 text-amber-100';
                    const badgeCls = isCrit
                        ? 'bg-rose-900/80 text-rose-200 border-rose-500/70'
                        : 'bg-amber-900/80 text-amber-200 border-amber-500/70';
                    return `
                        <div class="p-2.5 rounded-lg border ${cls} space-y-1">
                            <div class="flex flex-wrap items-center justify-between gap-1.5">
                                <span class="font-bold text-xs">${escapeHtml(a.title)}</span>
                                <span class="text-[0.6875rem] font-mono px-1.5 py-0.2 rounded border ${badgeCls}">${escapeHtml(a.severityLabel)}</span>
                            </div>
                            <div class="text-[0.75rem] leading-relaxed opacity-95">${escapeHtml(a.message)}</div>
                        </div>
                    `;
                }).join('');

                const modHtml = modAlerts.length > 0
                    ? `
                        <details class="rounded-lg border border-amber-700/50 bg-amber-950/20 overflow-hidden group">
                            <summary class="px-2.5 py-2 cursor-pointer select-none flex items-center justify-between gap-2 list-none [&::-webkit-details-marker]:hidden text-amber-200 font-semibold text-xs hover:bg-amber-950/35">
                                <span>${modAlerts.length} Orta Düzey (DDInter 2.0) İlaç Etkileşimi — İncele</span>
                                <span class="text-amber-300 group-open:rotate-180 transition-transform">▾</span>
                            </summary>
                            <div class="px-2.5 pb-2.5 pt-1 border-t border-amber-800/40 space-y-1.5 max-h-48 overflow-y-auto">
                                ${modAlerts.map(a => `
                                    <div class="text-[0.75rem] text-amber-100 leading-relaxed">
                                        • <strong>${escapeHtml(a.genericA)} + ${escapeHtml(a.genericB)}</strong> <span class="text-slate-400">(${escapeHtml(a.drugA)} / ${escapeHtml(a.drugB)})</span>: ${escapeHtml(a.message)}
                                    </div>
                                `).join('')}
                            </div>
                        </details>
                    `
                    : '';

                outDdinter.innerHTML = `${topHtml}${modHtml}`;
            } else {
                outDdinter.classList.add('hidden');
                outDdinter.innerHTML = '';
            }
        }

        // 8b. Terapötik Duplikasyon Uyarısı
        if (outDuplication) {
            if (ddiEval.duplications.length > 0) {
                outDuplication.classList.remove('hidden');
                outDuplication.className = 'p-2.5 rounded-lg border bg-amber-950/45 border-amber-600/70 text-amber-100 text-xs space-y-1';
                outDuplication.innerHTML = `
                    <div class="font-bold text-amber-300">Terapötik Duplikasyon Uyarısı (${ddiEval.duplications.length})</div>
                    ${ddiEval.duplications.map(dup => `
                        <div class="text-[0.75rem] leading-relaxed">
                            • <strong>${escapeHtml(dup.groupLabelTr)}:</strong> ${dup.drugs.map(x => escapeHtml(x.brand)).join(' + ')}
                        </div>
                    `).join('')}
                `;
            } else {
                outDuplication.classList.add('hidden');
                outDuplication.innerHTML = '';
            }
        }

        // 8c. Besin, Alkol & Hasta Danışmanlığı Özet Şeridi (Ansiklopediye dönmeden tek kompakt kart!)
        if (outCounseling) {
            const c = ddiEval.counseling;
            if (c.totalSignals > 0) {
                outCounseling.classList.remove('hidden');
                outCounseling.className = 'p-2.5 rounded-lg border bg-sky-950/30 border-sky-800/60 text-slate-200 text-xs space-y-2';

                const foodPills = c.foods.length > 0
                    ? `
                        <div class="space-y-1">
                            <div class="text-[0.6875rem] uppercase tracking-wider font-bold text-sky-300">Besin &amp; Alkol Uyarıları</div>
                            <div class="flex flex-wrap gap-1.5">
                                ${c.foods.map(f => {
                                    const pillCls = f.severity === 'K'
                                        ? 'bg-rose-950/70 text-rose-200 border-rose-600/70 font-semibold'
                                        : f.severity === 'O'
                                        ? 'bg-amber-950/60 text-amber-200 border-amber-700/60'
                                        : 'bg-slate-800/80 text-slate-200 border-slate-700';
                                    return `<span class="px-2 py-0.5 rounded-md border text-[0.75rem] ${pillCls}" title="${escapeHtml(f.shortGuidanceTr)} (${escapeHtml(f.drugs.join(', '))})">${escapeHtml(f.foodLabelTr)}</span>`;
                                }).join('')}
                            </div>
                            <details class="pt-0.5">
                                <summary class="text-[0.75rem] text-sky-400 hover:underline cursor-pointer select-none">Besin etkileşim detaylarını göster (${c.foods.length})</summary>
                                <div class="mt-1 space-y-1 text-[0.75rem] text-slate-300 leading-relaxed">
                                    ${c.foods.map(f => `<div>• <strong class="text-slate-100">${escapeHtml(f.foodLabelTr)}</strong> <span class="text-slate-400">[${escapeHtml(f.drugs.join(', '))}]</span>: ${escapeHtml(f.shortGuidanceTr)}</div>`).join('')}
                                </div>
                            </details>
                        </div>
                    `
                    : '';

                const usageLines: string[] = [];
                if (c.mealTimings.length > 0) {
                    usageLines.push(`<div><strong class="text-emerald-300">Aç/Tok:</strong> ${c.mealTimings.map(m => `${escapeHtml(m.drug)} (${escapeHtml(m.timing)})`).join(' • ')}</div>`);
                }
                if (c.drivingWarnings.length > 0) {
                    usageLines.push(`<div><strong class="text-amber-300">Araç/Makine:</strong> ${c.drivingWarnings.map(w => `${escapeHtml(w.drug)} — ${escapeHtml(w.risk)}`).join(' • ')}</div>`);
                }
                if (c.criticalExcipients.length > 0) {
                    usageLines.push(`<div><strong class="text-violet-300">Kritik Eksipiyan:</strong> ${c.criticalExcipients.map(e => `${escapeHtml(e.excipient)} (${escapeHtml(e.drugs.join(', '))})`).join(' • ')}</div>`);
                }

                outCounseling.innerHTML = `
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-bold text-sky-300 uppercase tracking-wide text-[0.75rem]">Reçete Besin &amp; Hasta Danışmanlığı</span>
                        <span class="text-[0.6875rem] font-mono text-slate-400">${c.totalSignals} ipucu</span>
                    </div>
                    ${foodPills}
                    ${usageLines.length > 0 ? `<div class="space-y-1 text-[0.75rem] text-slate-200 leading-relaxed ${foodPills ? 'pt-1.5 border-t border-slate-800/80' : ''}">${usageLines.join('')}</div>` : ''}
                `;
            } else {
                outCounseling.classList.add('hidden');
                outCounseling.innerHTML = '';
            }
        }

        // Status Badge Update (Birleşik Orkestratör ile %100 senkron)
        if (badgeSafety) {
            const { hasCritical, totalActionable, totalMonitoring } = unified.counts;
            if (hasCritical) {
                badgeSafety.textContent = totalActionable > 0 ? `Kritik Uyarı (${totalActionable})` : 'Kritik Uyarı';
                badgeSafety.className = 'text-xs tabular-nums px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 font-bold';
            } else if (totalActionable > 0) {
                badgeSafety.textContent = `${totalActionable} Uyarı`;
                badgeSafety.className = 'text-xs tabular-nums px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700 font-semibold';
            } else if (totalMonitoring > 0) {
                badgeSafety.textContent = `${totalMonitoring} İzlem`;
                badgeSafety.className = 'text-xs tabular-nums px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-700 font-semibold';
            } else {
                badgeSafety.textContent = 'Güvenli';
                badgeSafety.className = 'text-xs tabular-nums px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 font-semibold';
            }
        }
    } else {
        const outInteractions = getEl('output-safety-interactions');
        const outNeoDrug = getEl('output-safety-neonatal');
        const outHepatic = getEl('output-safety-hepatic');
        appState.safetyPrescription.interactions = null;
        appState.safetyPrescription.tripleWhammy = null;
        appState.safetyPrescription.serotoninSyndrome = null;
        appState.safetyPrescription.hyperkalemiaRisk = null;
        appState.safetyPrescription.cypStatinInteraction = null;
        appState.safetyPrescription.renalAdjustments = null;
        appState.safetyPrescription.pregnancySafety = null;
        appState.safetyPrescription.neonatalDrugSafety = null;
        appState.safetyPrescription.hepaticSafety = null;
        appState.safetyPrescription.supplementSafety = null;
        if (outInteractions) {
            outInteractions.classList.add('hidden');
            outInteractions.innerHTML = '';
        }
        if (outSupplements) {
            outSupplements.classList.add('hidden');
            outSupplements.innerHTML = '';
        }
        if (outDdinter) {
            outDdinter.classList.add('hidden');
            outDdinter.innerHTML = '';
        }
        if (outDuplication) {
            outDuplication.classList.add('hidden');
            outDuplication.innerHTML = '';
        }
        if (outCounseling) {
            outCounseling.classList.add('hidden');
            outCounseling.innerHTML = '';
        }
        if (outWhammy) outWhammy.classList.add('hidden');
        if (outSerotonin) outSerotonin.classList.add('hidden');
        if (outHyperkalemia) outHyperkalemia.classList.add('hidden');
        if (outCypStatin) outCypStatin.classList.add('hidden');
        if (outRenal) outRenal.classList.add('hidden');
        if (outPreg) outPreg.classList.add('hidden');
        if (outNeoDrug) outNeoDrug.classList.add('hidden');
        if (outHepatic) {
            outHepatic.classList.add('hidden');
            outHepatic.innerHTML = '';
        }
        if (badgeSafety) {
            badgeSafety.textContent = 'Aktif';
            badgeSafety.className = 'text-xs tabular-nums px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700';
        }
    }
}

// ----------------------------------------------------------------------------
// 2. SEÇİLEN İLAÇLARIN RENDER EDİLMESİ
// ----------------------------------------------------------------------------
export function renderSelectedDrugs(): void {
    const container = getEl('container-selected-drugs');
    if (!container) return;
    if (!appState.treatment || !appState.treatment.selectedDrugs || appState.treatment.selectedDrugs.length === 0) {
        container.innerHTML = '';
        return;
    }
    
    container.innerHTML = appState.treatment.selectedDrugs.map((d: any, index: number) => {
        const validKt = d.kt && /^https?:\/\//i.test(d.kt) ? escapeHtml(d.kt) : '';
        const validKub = d.kub && /^https?:\/\//i.test(d.kub) ? escapeHtml(d.kub) : '';
        const safeBrand = escapeHtml(d.brand || '');
        const safeGeneric = escapeHtml(d.generic || '');
        const safeAtc = escapeHtml(d.atcCode || d.atc || '');
        const safeBarcode = escapeHtml(d.barcode || '');
        const safeRx = escapeHtml(d.rx || '');
        const dataAttrs = `data-brand="${safeBrand}" data-generic="${safeGeneric}" data-atc="${safeAtc}" data-barcode="${safeBarcode}" data-rx="${safeRx}" data-kt="${validKt}" data-kub="${validKub}"`;
        const hasMonograph = Boolean(findMonographSync(d));
        const tlLabel = formatTlPrice(d.retailPriceTl);
        const icdProf = d.atcCode || d.atc ? getAtcIcd10Profile(d.atcCode || d.atc) : null;
        const displayGeneric = escapeHtml(icdProf?.activeIngredientTr || d.generic || '');

        return `
        <div class="flex justify-between items-center bg-slate-900/70 p-2.5 rounded-lg border border-slate-700/70 mb-1.5">
            <div class="flex flex-col flex-1 pr-2 min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="text-xs text-slate-100 font-bold">${safeBrand}</span>
                    ${tlLabel ? `<span class="text-[0.6875rem] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700 tabular-nums">${tlLabel}</span>` : ''}
                    ${d.isExtraMonitoring ? `<span class="text-[0.6875rem] px-1.5 py-0.5 rounded bg-violet-950/70 text-violet-200 border border-violet-600/70 font-semibold">▼ Ek İzlem</span>` : ''}
                    ${d.rx && d.rx !== 'Normal' ? `<span class="text-[0.6875rem] px-1.5 py-0.5 rounded ${d.rx === 'Kırmızı' ? 'bg-rose-950/70 text-rose-200 border border-rose-700/70' : 'bg-emerald-950/60 text-emerald-200 border border-emerald-700/60'} font-semibold">${safeRx}</span>` : ''}
                </div>
                <span class="text-[0.75rem] text-slate-400 mt-0.5">${displayGeneric}${d.mealTiming ? ` • <span class="text-cyan-300">${escapeHtml(d.mealTiming)}</span>` : ''}${d.company ? ` • <span class="text-slate-500">${escapeHtml(d.company)}</span>` : ''}</span>
                <div class="flex flex-wrap items-center gap-2 mt-1">
                    <button type="button" class="btn-open-monograph inline-flex items-center gap-0.5 text-[0.75rem] ${hasMonograph ? 'text-emerald-300 hover:text-emerald-200 font-semibold' : 'text-sky-300 hover:text-sky-200 font-semibold'} hover:underline" ${dataAttrs}>${hasMonograph ? 'Monograf' : 'Klinik Detay'}</button>
                    ${(validKt || validKub) ? `
                        ${validKt ? `<a href="${validKt}" target="_blank" rel="noopener noreferrer" class="btn-pdf-link inline-flex items-center gap-0.5 text-[0.75rem] text-amber-300 hover:text-amber-200 hover:underline" ${dataAttrs}>Prospektüs</a>` : ''}
                        ${validKub ? `<a href="${validKub}" target="_blank" rel="noopener noreferrer" class="btn-pdf-link inline-flex items-center gap-0.5 text-[0.75rem] text-sky-300 hover:text-sky-200 hover:underline" ${dataAttrs}>KÜB</a>` : ''}
                    ` : `
                        <a href="https://www.google.com/search?q=${encodeURIComponent((d.brand || '') + ' prospektüs kub titck pdf')}" target="_blank" rel="noopener noreferrer" class="btn-ext-drug-bridge inline-flex items-center gap-0.5 text-[0.75rem] text-slate-300 hover:text-sky-300 hover:underline" ${dataAttrs} title="Google / Web üzerinde prospektüs ara">Web'de Ara</a>
                        <a href="https://titck.gov.tr/ilac/kub-kt" target="_blank" rel="noopener noreferrer" class="btn-ext-drug-bridge inline-flex items-center gap-0.5 text-[0.75rem] text-slate-300 hover:text-sky-300 hover:underline" ${dataAttrs} title="TİTCK Resmi KÜB/KT Portalı">TİTCK Portalı</a>
                    `}
                </div>
            </div>
            <button class="text-slate-400 hover:text-rose-300 p-1.5 rounded hover:bg-slate-800 transition-colors flex items-center justify-center shrink-0" onclick="window.removeDrug(${index})" title="İlacı Kaldır">${getSvgIcon('close', 'w-3.5 h-3.5')}</button>
        </div>
        `;
    }).join('');
}

export function renderSelectedSupplementsUI(): void {
    const list = appState.safetyPrescription.selectedSupplements || [];
    const box = getEl('container-selected-supplements');
    const badge = getEl('badge-supplement-count');
    if (badge) {
        badge.textContent = String(list.length);
        if (list.length > 0) badge.classList.remove('hidden');
        else badge.classList.add('hidden');
    }
    if (!box) return;
    box.innerHTML = list.map((s, idx) => {
        const formHint = s.formulationLabelTr ? ` · ${s.formulationLabelTr.split('(')[0].trim()}` : '';
        return `
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-950/75 text-teal-100 border border-teal-600/75 text-[0.6875rem] font-medium">
                <span>${escapeHtml(s.nameTr)}${escapeHtml(formHint)}</span>
                <button type="button" class="btn-remove-supplement text-teal-300 hover:text-white font-bold px-0.5" data-supp-idx="${idx}" title="Takviyeyi Kaldır">×</button>
            </span>
        `;
    }).join('');
}

// Global window function for inline onclick removal
if (typeof window !== 'undefined') {
    window.removeDrug = function(index: number): void {
        if (appState.treatment && appState.treatment.selectedDrugs) {
            appState.treatment.selectedDrugs.splice(index, 1);
            renderSelectedDrugs();
            onTabsUpdateCallback();
        }
    };
}

// ----------------------------------------------------------------------------
// 3. TİTCK İLAÇ ARAMA MOTORU & ETKİLEŞİM ARAYÜZÜ
// ----------------------------------------------------------------------------
let currentDrugSearchMode: DrugSearchMode = 'all';
let currentDrugSearchSeq = 0;
let drugSearchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
const activeDrugFilters: DrugFilterOptions = {
    onlyActive: false,
    onlySgk: false,
    pregnancySafeOnly: false,
    onlyColdChain: false,
    onlyExtraMonitoring: false
};

function getEffectiveFilters(): DrugFilterOptions | undefined {
    const hasAny = Boolean(
        activeDrugFilters.onlyActive ||
        activeDrugFilters.onlySgk ||
        activeDrugFilters.pregnancySafeOnly ||
        activeDrugFilters.onlyColdChain ||
        activeDrugFilters.onlyExtraMonitoring
    );
    return hasAny ? { ...activeDrugFilters } : undefined;
}

export function updateSearchModeUI(newMode: DrugSearchMode): void {
    currentDrugSearchMode = newMode;
    const modeButtons = document.querySelectorAll<HTMLButtonElement>('.drug-search-mode-btn');
    modeButtons.forEach(btn => {
        const mode = btn.dataset.mode as DrugSearchMode;
        if (mode === currentDrugSearchMode) {
            btn.className = 'drug-search-mode-btn flex-1 min-w-fit whitespace-nowrap py-1.5 px-2.5 rounded-md border text-center transition-all bg-sky-950/70 text-sky-200 border-sky-500/70 font-semibold shadow-sm text-[0.75rem]';
        } else {
            btn.className = 'drug-search-mode-btn flex-1 min-w-fit whitespace-nowrap py-1.5 px-2.5 rounded-md border text-center transition-all bg-slate-800/60 text-slate-300 border-slate-700/80 hover:text-slate-100 hover:border-slate-600 font-normal text-[0.75rem]';
        }
    });

    const drugInput = getEl<HTMLInputElement>('input-drug-search');
    if (drugInput) {
        if (currentDrugSearchMode === 'brand') {
            drugInput.placeholder = 'İlaç / Müstahzar ticari adı ile ara (örn. Parol, Augmentin)...';
        } else if (currentDrugSearchMode === 'generic') {
            drugInput.placeholder = 'Etken madde / jenerik molekül adı ile ara (örn. Parasetamol, Amoksisilin)...';
        } else if (currentDrugSearchMode === 'indication') {
            drugInput.placeholder = 'Tanı adı veya ICD-10 kodu ile ara (örn. Hipertansiyon, Diyabet, I10, E11.9)...';
        } else if (currentDrugSearchMode === 'barcode') {
            drugInput.placeholder = 'Barkod numarası veya ATC kodu ile ara (örn. 8699..., N02BE01)...';
        } else if ((currentDrugSearchMode as string) === 'esdeger') {
            drugInput.placeholder = 'SGK Eşdeğer Grubu Kodu ile ara (örn. E267A, E712B, E595A)...';
        } else {
            drugInput.placeholder = 'İlaç adı, etken madde, endikasyon, ICD-10, barkod, eşdeğer kodu...';
        }

        const q = drugInput.value.trim();
        if (q.length >= 2) {
            if (drugSearchDebounceTimer) {
                clearTimeout(drugSearchDebounceTimer);
                drugSearchDebounceTimer = null;
            }
            void executeDrugSearch(q);
        }
    }
}

export function addCatalogDrugToPrescription(
    drug: Partial<NormalizedDrugRecord> & { brand: string; generic?: string; atcCode?: string; barcode?: string; rx?: string; kt?: string; kub?: string },
    options: { triggerUpdate?: boolean } = {}
): { added: boolean; alreadyInList: boolean; label: string } {
    const brand = String(drug.brand || '').trim();
    if (!brand) return { added: false, alreadyInList: false, label: '' };

    const catalog = findCatalogDrugSync({
        barcode: drug.barcode,
        brand,
        atc: drug.atcCode
    });

    if (!appState.treatment) appState.treatment = { selectedDrugs: [] };
    if (!appState.treatment.selectedDrugs) appState.treatment.selectedDrugs = [];

    const existing = appState.treatment.selectedDrugs.find((d: any) =>
        (drug.barcode && d.barcode && d.barcode === drug.barcode) || d.brand === brand
    );
    if (existing) {
        return { added: false, alreadyInList: true, label: catalog?.brand || brand };
    }

    appState.treatment.selectedDrugs.push({
        brand: catalog?.brand || brand,
        generic: catalog?.generic || drug.generic || '',
        atcCode: catalog?.atcCode || drug.atcCode || '',
        barcode: catalog?.barcode || drug.barcode || '',
        rx: catalog?.prescriptionType || drug.rx || 'Normal',
        company: catalog?.company || drug.company || '',
        kt: catalog?.kt_pdf_prospektus_url || drug.kt || '',
        kub: catalog?.kub_pdf_url || drug.kub || '',
        esdegerGroup: catalog?.esdegerGroup || drug.esdegerGroup || '',
        sgkReimbursed: catalog?.sgkReimbursed ?? drug.sgkReimbursed,
        retailPriceTl: catalog?.retailPriceTl ?? drug.retailPriceTl ?? null,
        isExtraMonitoring: catalog?.isExtraMonitoring ?? drug.isExtraMonitoring,
        allergens: catalog?.allergens || drug.allergens || [],
        mealTiming: catalog?.mealTiming || drug.mealTiming || '',
        mealTimingCode: catalog?.mealTimingCode ?? drug.mealTimingCode ?? 0,
        drivingRisk: catalog?.drivingRisk || drug.drivingRisk || '',
        drivingRiskCode: catalog?.drivingRiskCode ?? drug.drivingRiskCode ?? 0,
        route: catalog?.route || drug.route || undefined
    });

    renderSelectedDrugs();
    if (options.triggerUpdate !== false) {
        onTabsUpdateCallback();
    }
    return { added: true, alreadyInList: false, label: catalog?.brand || brand };
}

export async function executeDrugSearch(q: string): Promise<void> {
    const drugResult = getEl('container-search-results');
    if (!drugResult) return;
    if (q.length < 2) {
        drugResult.innerHTML = '';
        drugResult.classList.add('hidden');
        return;
    }

    // USB barkod okuyucu / yapıştırılan İTS GS1 DataMatrix (01...) metninden otomatik EAN-13 çıkar
    let effectiveQuery = q;
    if (q.length >= 14 && (q.startsWith('01') || q.includes('(01)') || q.startsWith('\x1d') || q.startsWith(']'))) {
        const parsedIts = parseItsBarcode(q);
        if (parsedIts.ean13) {
            effectiveQuery = parsedIts.ean13;
        }
    }

    const thisSeq = ++currentDrugSearchSeq;

    if (!isDrugCatalogReady()) {
        drugResult.classList.remove('hidden');
        drugResult.innerHTML = '<div class="p-3 text-xs text-sky-400 bg-slate-900 text-center rounded flex items-center justify-center gap-2"><span>TİTCK İlaç Kataloğu hazırlanıyor, aranıyor...</span></div>';
    }

    try {
        const res = await searchDrugsAsync(effectiveQuery, currentDrugSearchMode, getEffectiveFilters());
        if (thisSeq !== currentDrugSearchSeq) return;

        if (res && res.length > 0) {
            drugResult.classList.remove('hidden');
            drugResult.innerHTML = res.map((r: any) => {
                const rawKtUrl = r.kt_pdf_prospektus_url || r.kt || '';
                const rawKubUrl = r.kub_pdf_url || r.kub || '';
                const ktUrl = /^https?:\/\//i.test(rawKtUrl) ? rawKtUrl : '';
                const kubUrl = /^https?:\/\//i.test(rawKubUrl) ? rawKubUrl : '';
                const rxBorder = r.prescriptionType === 'Kırmızı' ? 'border-rose-500/80' :
                                 r.prescriptionType === 'Yeşil' ? 'border-emerald-500/80' :
                                 (r.prescriptionType === 'Mor' || r.prescriptionType === 'Turuncu') ? 'border-purple-500/80' :
                                 'border-sky-500/60';

                const icdProfile = r.atcCode ? getAtcIcd10Profile(r.atcCode) : null;
                const displayGeneric = icdProfile?.activeIngredientTr || r.generic;

                const safeBrand = escapeHtml(r.brand);
                const safeGeneric = escapeHtml(r.generic);
                const safeDisplayGeneric = escapeHtml(displayGeneric);
                const safeAtc = escapeHtml(r.atcCode || '');
                const safeBarcode = escapeHtml(r.barcode || '');
                const safeRx = escapeHtml(r.prescriptionType || 'Normal');
                const safeCompany = escapeHtml(r.company || '');
                const safeEg = escapeHtml(r.esdegerGroup || '');
                const safeDiscount = escapeHtml(r.sgkDiscount || '');
                const safeKamuNo = escapeHtml(r.sgkKamuNo || '');
                const safePregnancy = escapeHtml(r.pregnancyCategory || '');
                const safeColdChain = r.isColdChain ? '1' : '0';
                const safeSgk = String(r.sgkReimbursed ?? 0);
                const safeKtUrl = escapeHtml(ktUrl);
                const safeKubUrl = escapeHtml(kubUrl);

                const genericHighlightClass = currentDrugSearchMode === 'generic' 
                    ? 'text-emerald-300 font-bold bg-emerald-950/60 px-1 py-0.5 rounded border border-emerald-700/60'
                    : 'text-emerald-300/90 font-semibold';

                const brandHighlightClass = currentDrugSearchMode === 'brand'
                    ? 'text-sky-200 underline decoration-sky-400/70 font-bold'
                    : 'text-slate-100 font-bold';

                const hasMonograph = Boolean(findMonographSync(r));
                // Ansiklopedi karşıtı disiplin: Kartta yalnızca eşleşen en fazla 2 endikasyon çipi
                const indBadges = getAtcIndicationBadges(
                    r.atcCode,
                    (currentDrugSearchMode === 'indication' || currentDrugSearchMode === 'all') ? q : undefined,
                    2
                );
                const showIndBadges = indBadges.length > 0 && (currentDrugSearchMode === 'indication' || indBadges.some(b => b.matched));
                const indBadgesHtml = showIndBadges
                    ? `<div class="flex flex-wrap items-center gap-1 mt-1">${indBadges.map(ind => {
                        const pillCls = ind.matched
                            ? 'bg-sky-950/75 text-sky-200 border-sky-600/70 font-semibold'
                            : 'bg-slate-800/70 text-slate-300 border-slate-700/70';
                        const codeTag = ind.code ? `<span class="font-mono text-[0.6875rem] opacity-85">[${escapeHtml(ind.code)}]</span>` : '';
                        return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[0.6875rem] leading-tight ${pillCls}">${codeTag}<span>${escapeHtml(ind.nameTr)}</span></span>`;
                    }).join('')}</div>`
                    : '';

                // Mikro klinik ipuçları (yalnızca pratik değer taşıyanlar, maks 2 ipucu)
                const microHints: string[] = [];
                if (r.mealTimingCode === 1) microHints.push('<span class="text-cyan-300">Aç karnına</span>');
                else if (r.mealTimingCode === 2) microHints.push('<span class="text-cyan-300">Tok karnına</span>');
                if (r.drivingRiskCode === 4) microHints.push('<span class="text-rose-300 font-medium">Araç: Yasak/Yüksek Risk</span>');
                if (icdProfile?.dili && (icdProfile.dili.startsWith('A') || icdProfile.dili.startsWith('B'))) {
                    microHints.push(`<span class="text-amber-300" title="LiverTox Hepatotoksisite Skoru">DILI:${escapeHtml(icdProfile.dili)}</span>`);
                }

                const dataAttrs = `data-brand="${safeBrand}" data-generic="${safeGeneric}" data-atc="${safeAtc}" data-barcode="${safeBarcode}" data-rx="${safeRx}" data-esdeger="${safeEg}" data-sgk="${safeSgk}" data-pregnancy="${safePregnancy}" data-kt="${safeKtUrl}" data-kub="${safeKubUrl}"`;

                return `
                <div class="mb-1.5 p-2.5 border-l-2 ${rxBorder} bg-slate-900/65 border border-slate-700/60 rounded-r-lg shadow-sm space-y-1.5 transition-colors hover:bg-slate-800/60">
                    <div class="flex items-start justify-between gap-2">
                        <div class="cursor-pointer flex-1 min-w-0 drug-item-add" 
                             data-brand="${safeBrand}" 
                             data-generic="${safeGeneric}" 
                             data-atc="${safeAtc}" 
                             data-barcode="${safeBarcode}" 
                             data-rx="${safeRx}" 
                             data-esdeger="${safeEg}" 
                             data-company="${safeCompany}" 
                             data-kt="${safeKtUrl}" 
                             data-kub="${safeKubUrl}">
                            <!-- Satır 1: İlaç Adı + Yüksek Sinyalli Kompakt Rozetler -->
                            <div class="${brandHighlightClass} text-xs sm:text-sm flex flex-wrap items-center gap-1.5 leading-snug">
                                <span>${safeBrand}</span>
                                ${getDrugBadgesHTML(r, { compact: true })}
                            </div>
                            <!-- Satır 2: Etken Madde + ATC + Tıklanabilir E-Kodu + Pratik Mikro İpuçları -->
                            <div class="text-[0.75rem] text-slate-300 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <span class="${genericHighlightClass}">${safeDisplayGeneric}</span>
                                ${r.atcCode ? `<span class="text-slate-400 font-mono text-[0.6875rem]">• ${safeAtc}</span>` : ''}
                                ${r.esdegerGroup ? `<span class="text-sky-300 font-mono text-[0.6875rem] cursor-pointer hover:underline badge-esdeger-tag" data-esdeger="${safeEg}" title="SGK Eşdeğer Grubunu Filtrele">• E:${safeEg}</span>` : ''}
                                ${microHints.length > 0 ? `<span class="text-slate-500">•</span> ${microHints.slice(0, 2).join(' <span class="text-slate-500">•</span> ')}` : ''}
                            </div>
                            ${indBadgesHtml}
                        </div>
                        <!-- Sağ Hızlı Aksiyonlar -->
                        <div class="flex items-center gap-1 flex-shrink-0">
                            <button type="button" class="btn-quick-add-rx btn-compact bg-emerald-950/75 hover:bg-emerald-900 text-emerald-200 border border-emerald-700/70 text-[0.75rem] px-2 py-1 rounded font-semibold transition-colors"
                                data-brand="${safeBrand}" data-generic="${safeGeneric}" data-atc="${safeAtc}" data-barcode="${safeBarcode}" data-rx="${safeRx}" data-esdeger="${safeEg}" data-company="${safeCompany}" data-kt="${safeKtUrl}" data-kub="${safeKubUrl}"
                                title="Reçete ve etkileşim listesine ekle">+ Ekle</button>
                            <button type="button" class="btn-open-monograph btn-compact ${hasMonograph ? 'bg-sky-950/75 border-sky-600/70 text-sky-200 hover:bg-sky-900/75' : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'} border text-[0.75rem] px-2 py-1 rounded font-medium transition-colors" ${dataAttrs} title="5 Sekmeli Klinik Monograf, KÜB, Etkileşim & Fiyat">${hasMonograph ? 'Monograf' : 'Detay'}</button>
                            <button type="button" class="btn-muadil btn-compact bg-slate-800 border border-slate-700 hover:bg-slate-700 text-[0.75rem] px-2 py-1 rounded text-slate-200 transition-colors" data-id="${escapeHtml(r.id || '')}" data-brand="${safeBrand}" data-generic="${safeGeneric}" data-atc="${safeAtc}" data-barcode="${safeBarcode}" data-company="${safeCompany}" data-rx="${escapeHtml(r.prescriptionType || '')}" data-esdeger="${safeEg}" data-discount="${safeDiscount}" data-kamuno="${safeKamuNo}" data-pregnancy="${safePregnancy}" data-coldchain="${safeColdChain}" data-sgk="${safeSgk}" data-kt="${safeKtUrl}" data-kub="${safeKubUrl}" title="Eşdeğer / Muadil İlaçları ve Fiyatları Karşılaştır">Muadil</button>
                        </div>
                    </div>
                    ${(ktUrl || kubUrl) ? `
                    <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70 text-[0.6875rem]">
                        <span class="text-slate-500 truncate">${safeCompany}</span>
                        <div class="flex items-center gap-2 shrink-0">
                            ${ktUrl ? `<a href="${safeKtUrl}" target="_blank" rel="noopener noreferrer" class="btn-pdf-link text-amber-300/90 hover:text-amber-200 hover:underline font-medium" ${dataAttrs}>Prospektüs (KT)</a>` : ''}
                            ${kubUrl ? `<a href="${safeKubUrl}" target="_blank" rel="noopener noreferrer" class="btn-pdf-link text-sky-300/90 hover:text-sky-200 hover:underline font-medium" ${dataAttrs}>KÜB PDF</a>` : ''}
                        </div>
                    </div>
                    ` : (safeCompany ? `<div class="text-[0.6875rem] text-slate-500 truncate">${safeCompany}</div>` : '')}
                </div>
                `;
            }).join('');
        } else {
            drugResult.classList.remove('hidden');
            let emptyMsg = 'Eşleşen ilaç bulunamadı';
            if (currentDrugSearchMode === 'generic') {
                emptyMsg = 'Etken madde modunda eşleşme bulunamadı.<br><span class="text-slate-400 text-[0.8125rem] block mt-1">Aradığınız bir ticari marka ise (örn. Parol, Augmentin), yukarıdan <strong class="text-sky-300">"İlaç Adı"</strong> veya <strong class="text-sky-300">"Tümü"</strong> sekmesine geçebilirsiniz.</span>';
            } else if (currentDrugSearchMode === 'brand') {
                emptyMsg = 'İlaç adı modunda eşleşme bulunamadı.<br><span class="text-slate-400 text-[0.8125rem] block mt-1">Aradığınız bir molekül veya tanı ise (örn. Parasetamol, Hipertansiyon), yukarıdan <strong class="text-emerald-300">"Etken Madde"</strong>, <strong class="text-indigo-300">"Endikasyon / ICD-10"</strong> veya <strong class="text-sky-300">"Tümü"</strong> sekmesine geçebilirsiniz.</span>';
            } else if (currentDrugSearchMode === 'indication') {
                emptyMsg = 'Endikasyon veya ICD-10 modunda eşleşme bulunamadı.<br><span class="text-slate-400 text-[0.8125rem] block mt-1">Türkçe tanı adı (örn. Hipertansiyon, Tip 2 Diyabet, Astım) veya ICD-10 kodu (örn. I10, E11.9) ile arayabilir ya da <strong class="text-sky-300">"Tümü"</strong> sekmesine geçebilirsiniz.</span>';
            } else if (currentDrugSearchMode === 'barcode') {
                emptyMsg = 'Barkod veya ATC modunda eşleşme bulunamadı.<br><span class="text-slate-400 text-[0.8125rem] block mt-1">Barkod numarasını (13 hane) veya ATC kodunu (örn. N02BE01) kontrol ediniz.</span>';
            }
            drugResult.innerHTML = `<div class="p-3 text-xs text-slate-300 bg-slate-900 text-center rounded leading-relaxed border border-slate-800">${emptyMsg}</div>`;
        }
    } catch (err) {
        console.error('Arama hatası:', err);
        drugResult.innerHTML = '<div class="p-3 text-xs text-rose-400 bg-slate-900 text-center rounded">Arama sırasında bir sorun oluştu</div>';
    }
}

export function resetDrugSearchUi(): void {
    if (drugSearchDebounceTimer) {
        clearTimeout(drugSearchDebounceTimer);
        drugSearchDebounceTimer = null;
    }
    currentDrugSearchSeq++;
    activeDrugFilters.onlyActive = false;
    activeDrugFilters.onlySgk = false;
    activeDrugFilters.pregnancySafeOnly = false;
    activeDrugFilters.onlyColdChain = false;
    activeDrugFilters.onlyExtraMonitoring = false;

    if (typeof document === 'undefined') return;
    const drugInput = getEl<HTMLInputElement>('input-drug-search');
    if (drugInput) drugInput.value = '';
    const clearBtn = getEl('btn-clear-search');
    if (clearBtn) clearBtn.classList.add('hidden');
    const drugResult = getEl('container-search-results');
    if (drugResult) {
        drugResult.innerHTML = '';
        drugResult.classList.add('hidden');
    }
    if (typeof document.querySelectorAll === 'function') {
        document.querySelectorAll<HTMLButtonElement>('.drug-filter-chip').forEach(chip => {
            chip.setAttribute('aria-pressed', 'false');
            chip.className = 'drug-filter-chip btn-compact px-2 py-1 rounded-md border bg-slate-800/60 text-slate-300 border-slate-700/80 hover:border-slate-500 transition-colors';
        });
    }
    for (const outId of [
        'output-safety-interactions',
        'output-safety-supplements',
        'output-safety-ddinter',
        'output-safety-duplication',
        'output-safety-counseling',
        'output-safety-triple-whammy',
        'output-safety-serotonin',
        'output-safety-hyperkalemia',
        'output-safety-cyp-statin',
        'output-safety-renal',
        'output-safety-pregnancy',
        'output-safety-neonatal',
        'output-safety-hepatic'
    ]) {
        const el = getEl(outId);
        if (el) {
            el.classList.add('hidden');
            el.innerHTML = '';
        }
    }
    appState.safetyPrescription.selectedSupplements = [];
    appState.safetyPrescription.supplementSafety = null;
    appState.safetyPrescription.isPerioperativeElective = false;
    currentSupplementCategory = 'all';
    const chkSuppPeriop = getEl<HTMLInputElement>('chk-supplement-perioperative');
    if (chkSuppPeriop) chkSuppPeriop.checked = false;
    const suppPanel = getEl('panel-supplement-picker');
    if (suppPanel) suppPanel.classList.add('hidden');
    const suppToggle = getEl('btn-toggle-supplement-picker');
    if (suppToggle) suppToggle.setAttribute('aria-expanded', 'false');
    const suppSearch = getEl<HTMLInputElement>('input-supplement-search');
    if (suppSearch) suppSearch.value = '';
    const suppClear = getEl('btn-clear-supplement-search');
    if (suppClear) suppClear.classList.add('hidden');
    const suppChips = getEl('container-selected-supplements');
    if (suppChips) suppChips.innerHTML = '';
    const suppBadge = getEl('badge-supplement-count');
    if (suppBadge) {
        suppBadge.textContent = '0';
        suppBadge.classList.add('hidden');
    }
    const badgeSafety = getEl('badge-safety-status');
    if (badgeSafety) {
        badgeSafety.textContent = 'Aktif';
        badgeSafety.className = 'text-xs tabular-nums px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700';
    }
}

export function initDrugSearch(onUpdateTabs: () => void): void {
    onTabsUpdateCallback = onUpdateTabs;
    if (typeof document === 'undefined' || boundDocuments.has(document)) return;
    boundDocuments.add(document);

    void ensureIcd10DictionaryReady().catch(() => {});
    void ensureDdiMatrixReady().catch(() => {});
    void ensurePddiMonographsReady().catch(() => {});

    const clearBtn = getEl('btn-clear-search');
    const drugInput = getEl<HTMLInputElement>('input-drug-search');
    const drugResult = getEl('container-search-results');
    const modeButtons = document.querySelectorAll<HTMLButtonElement>('.drug-search-mode-btn');
    const filterChips = document.querySelectorAll<HTMLButtonElement>('.drug-filter-chip');

    modeButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.mode as DrugSearchMode;
            if (mode) {
                updateSearchModeUI(mode);
            }
        });
    });

    // İsteğe bağlı hızlı klinik filtre çipleri (tümü varsayılan kapalı)
    filterChips.forEach(chip => {
        chip.addEventListener('click', () => {
            const key = chip.dataset.filter as keyof DrugFilterOptions | undefined;
            if (!key) return;
            const nextVal = !activeDrugFilters[key];
            activeDrugFilters[key] = nextVal;
            chip.setAttribute('aria-pressed', nextVal ? 'true' : 'false');
            if (nextVal) {
                chip.className = 'drug-filter-chip btn-compact px-2 py-1 rounded-md border bg-sky-950/75 text-sky-200 border-sky-500/70 font-semibold transition-colors';
            } else {
                chip.className = 'drug-filter-chip btn-compact px-2 py-1 rounded-md border bg-slate-800/60 text-slate-300 border-slate-700/80 hover:border-slate-500 transition-colors';
            }
            const q = drugInput?.value.trim() || '';
            if (q.length >= 2) {
                void executeDrugSearch(q);
            }
        });
    });

    if (drugInput) {
        drugInput.addEventListener('keydown', (e: KeyboardEvent) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const q = drugInput.value.trim();
                if (q.length >= 2) {
                    if (drugSearchDebounceTimer) {
                        clearTimeout(drugSearchDebounceTimer);
                        drugSearchDebounceTimer = null;
                    }
                    void executeDrugSearch(q);
                }
            }
        });

        drugInput.addEventListener('input', (e: Event) => {
            const target = e.target as HTMLInputElement;
            const q = target.value.trim();
            if (clearBtn) {
                if (q.length > 0) {
                    clearBtn.classList.remove('hidden');
                } else {
                    clearBtn.classList.add('hidden');
                }
            }

            if (drugSearchDebounceTimer) {
                clearTimeout(drugSearchDebounceTimer);
                drugSearchDebounceTimer = null;
            }

            if (q.length < 2) {
                if (drugResult) {
                    drugResult.innerHTML = '';
                    drugResult.classList.add('hidden');
                }
                return;
            }

            if (e.isTrusted === false) {
                void executeDrugSearch(q);
            } else {
                drugSearchDebounceTimer = setTimeout(() => {
                    void executeDrugSearch(q);
                }, 150);
            }
        });
    }

    if (clearBtn && drugInput && drugResult) {
        clearBtn.addEventListener('click', () => {
            drugInput.value = '';
            clearBtn.classList.add('hidden');
            drugResult.innerHTML = '';
            drugResult.classList.add('hidden');
        });
    }

    // İsteğe bağlı (Lazy-Loaded) İTS Karekod & Barkod Kamera Tarayıcı
    const scanBtn = getEl('btn-scan-barcode');
    if (scanBtn && !scanBtn.dataset.listenerBound) {
        scanBtn.dataset.listenerBound = 'true';
        scanBtn.addEventListener('click', async () => {
            try {
                void ensureDrugCatalogReady().catch(() => {});
                const { openBarcodeScannerModal } = await import('../utils/barcodeScanner');
                await openBarcodeScannerModal({
                    onDecoded: async (parsed) => {
                        await ensureDrugCatalogReady();
                        const found = parsed.ean13 ? findCatalogDrugSync({ barcode: parsed.ean13 }) : null;
                        if (!found) {
                            return { matched: false, label: parsed.ean13 || parsed.raw };
                        }
                        const res = addCatalogDrugToPrescription(found, { triggerUpdate: true });
                        return {
                            matched: true,
                            label: res.label,
                            alreadyInList: res.alreadyInList
                        };
                    }
                });
            } catch (err) {
                console.error('[BarcodeScanner] Tarayıcı başlatılamadı:', err);
            }
        });
    }

    if (drugResult) {
        drugResult.addEventListener('click', async (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            if (target.closest('.btn-pdf-link, .btn-ext-drug-bridge, .btn-open-monograph')) {
                return;
            }

            const badgeEsdeger = target.closest('.badge-esdeger-tag');
            if (badgeEsdeger && drugInput) {
                const esdeger = badgeEsdeger.getAttribute('data-esdeger') || '';
                if (esdeger) {
                    updateSearchModeUI('esdeger');
                    drugInput.value = esdeger;
                    drugInput.dispatchEvent(new Event('input'));
                    return;
                }
            }

            const btnMuadil = target.closest('.btn-muadil');
            if (btnMuadil) {
                const id = btnMuadil.getAttribute('data-id') || '';
                const brand = btnMuadil.getAttribute('data-brand') || '';
                const generic = btnMuadil.getAttribute('data-generic') || '';
                const atcCode = btnMuadil.getAttribute('data-atc') || '';
                const barcode = btnMuadil.getAttribute('data-barcode') || '';
                const company = btnMuadil.getAttribute('data-company') || '';
                const prescriptionType = btnMuadil.getAttribute('data-rx') || '';
                const esdegerGroup = btnMuadil.getAttribute('data-esdeger') || '';
                const sgkDiscount = btnMuadil.getAttribute('data-discount') || '';
                const sgkKamuNo = btnMuadil.getAttribute('data-kamuno') || '';
                const pregnancyCategory = btnMuadil.getAttribute('data-pregnancy') || '';
                const isColdChain = btnMuadil.getAttribute('data-coldchain') === '1';
                const sgkReimbursed = Number(btnMuadil.getAttribute('data-sgk') || 0);
                const kt_pdf_prospektus_url = btnMuadil.getAttribute('data-kt') || '';
                const kub_pdf_url = btnMuadil.getAttribute('data-kub') || '';
                const catalog = findCatalogDrugSync({ barcode, brand, atc: atcCode });

                try {
                    await openDrugEquivalentsModal({
                        id,
                        brand,
                        generic,
                        atcCode,
                        barcode,
                        company,
                        prescriptionType,
                        esdegerGroup,
                        sgkDiscount,
                        sgkKamuNo,
                        pregnancyCategory,
                        isColdChain,
                        sgkReimbursed,
                        retailPriceTl: catalog?.retailPriceTl ?? null,
                        isExtraMonitoring: catalog?.isExtraMonitoring,
                        kt_pdf_prospektus_url,
                        kub_pdf_url
                    });
                } catch (err) {
                    console.error('[EquivalentsModal] Muadil penceresi açılamadı:', err);
                }
                return;
            }

            if (target.closest('.btn-price-date-bubble')) {
                return;
            }

            const item = target.closest('.btn-quick-add-rx, .drug-item-add');
            if (item) {
                const brand = item.getAttribute('data-brand') || '';
                const generic = item.getAttribute('data-generic') || '';
                const atcCode = item.getAttribute('data-atc') || '';
                const barcode = item.getAttribute('data-barcode') || '';
                const rx = item.getAttribute('data-rx') || 'Normal';
                const company = item.getAttribute('data-company') || '';
                const kt = item.getAttribute('data-kt') || '';
                const kub = item.getAttribute('data-kub') || '';
                const esdegerGroup = item.getAttribute('data-esdeger') || '';

                const outcome = addCatalogDrugToPrescription({
                    brand,
                    generic,
                    atcCode,
                    barcode,
                    rx,
                    company,
                    kt,
                    kub,
                    esdegerGroup
                }, { triggerUpdate: true });

                if (item.classList.contains('btn-quick-add-rx')) {
                    const prevText = item.textContent || '+ Ekle';
                    item.textContent = outcome.alreadyInList ? 'Zaten Listede' : '✓ Eklendi';
                    setTimeout(() => {
                        item.textContent = prevText;
                    }, 900);
                }
            }
        });
    }

    // Faz 3: Son 14–35 Günde Kesilen İlaç Seçici & Çip Yönetimi
    const renderDiscontinuedChips = (): void => {
        const list = appState.safetyPrescription.recentDiscontinuedDrugs || [];
        const badge = getEl('badge-discontinued-count');
        if (badge) badge.textContent = String(list.length);
        const box = getEl('container-discontinued-chips');
        if (!box) return;
        box.innerHTML = list.map((d, idx) => `
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-950/60 text-rose-200 border border-rose-700/70 text-[0.6875rem] font-medium">
                <span>${escapeHtml(d.displayNameTr || d.canonicalKey)} (${d.stoppedDaysAgo}g önce)</span>
                <button type="button" class="btn-remove-discontinued text-rose-300 hover:text-white font-bold px-0.5" data-disc-idx="${idx}" title="Kaldır">×</button>
            </span>
        `).join('');
    };

    const renderClinicalLabOrders = (): void => {
        const box = getEl('output-safety-lab-orders');
        const orders = appState.safetyPrescription.clinicalMonitoringOrders || [];
        if (!box) return;
        if (orders.length === 0) {
            box.classList.add('hidden');
            box.innerHTML = '';
            return;
        }
        box.classList.remove('hidden');
        box.innerHTML = `
            <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-cyan-300 uppercase tracking-wide text-[0.6875rem]">Eklenen LOINC İzlem İstemleri (${orders.length})</span>
                <button type="button" class="btn-clear-lab-orders text-[0.6875rem] text-slate-400 hover:text-white">Temizle</button>
            </div>
            <div class="space-y-0.5">${orders.map(o => `<div>• ${escapeHtml(o)}</div>`).join('')}</div>
        `;
    };

    const btnAddDisc = getEl('btn-add-discontinued-drug');
    if (btnAddDisc) {
        btnAddDisc.addEventListener('click', () => {
            const sel = getEl<HTMLSelectElement>('select-discontinued-drug');
            const daysInp = getEl<HTMLInputElement>('input-discontinued-days');
            const key = sel?.value?.trim() || '';
            if (!key) return;
            const days = Math.max(0, Math.min(60, parseInt(daysInp?.value || '5', 10) || 0));
            const preset = DISCONTINUED_LOOKBACK_PRESETS.find(p => p.canonicalKey === key);
            const list = appState.safetyPrescription.recentDiscontinuedDrugs || [];
            const existingIdx = list.findIndex(x => x.canonicalKey === key);
            const entry = { canonicalKey: key, displayNameTr: preset?.displayNameTr || key, stoppedDaysAgo: days };
            if (existingIdx >= 0) list[existingIdx] = entry;
            else list.push(entry);
            appState.safetyPrescription.recentDiscontinuedDrugs = list;
            if (sel) sel.value = '';
            renderDiscontinuedChips();
            onTabsUpdateCallback();
        });
    }

    // Faz 4: Ana Panel Tek Tıkla CDS Hooks Aksiyonları (İlacı Kaldır / Güvenli Alternatife Geç / İzlem Ekle)
    const outSafetyRoot = getEl('output-safety-interactions');
    if (outSafetyRoot) {
        outSafetyRoot.addEventListener('click', (e: MouseEvent) => {
            const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.btn-cds-action');
            if (!btn) return;
            const action = btn.dataset.cdsAction || '';
            const targetBrand = (btn.dataset.targetBrand || '').toLowerCase();
            const targetAtc = (btn.dataset.targetAtc || '').toUpperCase();
            const targetKey = (btn.dataset.targetKey || '').toLowerCase();
            const drugs = appState.treatment?.selectedDrugs || [];

            const findDrugIdx = (): number => drugs.findIndex((d: any) => {
                const b = String(d.brand || d.name || '').toLowerCase();
                const g = String(d.generic || '').toLowerCase();
                const a = String(d.atcCode || d.atc || '').toUpperCase();
                return (targetAtc && a === targetAtc) || (targetBrand && b === targetBrand) || (targetKey && (b.includes(targetKey) || g.includes(targetKey)));
            });

            if (action === 'REMOVE_DRUG') {
                const idx = findDrugIdx();
                if (idx >= 0) {
                    drugs.splice(idx, 1);
                    renderSelectedDrugs();
                    onTabsUpdateCallback();
                }
            } else if (action === 'SWITCH_ALTERNATIVE') {
                const idx = findDrugIdx();
                const repBrand = btn.dataset.repBrand || '';
                const repGeneric = btn.dataset.repGeneric || '';
                const repAtc = btn.dataset.repAtc || '';
                if (repBrand && repAtc) {
                    const catMatch = findCatalogDrugSync({ atc: repAtc, brand: repBrand });
                    const replacement = catMatch
                        ? {
                            brand: catMatch.brand,
                            name: catMatch.brand,
                            generic: catMatch.generic,
                            atcCode: catMatch.atcCode,
                            barcode: catMatch.barcode,
                            rx: catMatch.prescriptionType,
                            company: catMatch.company,
                            kt: catMatch.kt_pdf_prospektus_url,
                            kub: catMatch.kub_pdf_url,
                            route: catMatch.route
                        }
                        : { brand: repBrand, name: repBrand, generic: repGeneric, atcCode: repAtc, rx: 'Normal' };
                    if (idx >= 0) drugs[idx] = replacement;
                    else drugs.push(replacement);
                    renderSelectedDrugs();
                    onTabsUpdateCallback();
                }
            } else if (action === 'ADD_LAB_ORDER') {
                const orderText = btn.dataset.labOrder || '';
                if (orderText) {
                    const orders = appState.safetyPrescription.clinicalMonitoringOrders || [];
                    if (!orders.includes(orderText)) orders.push(orderText);
                    appState.safetyPrescription.clinicalMonitoringOrders = orders;
                    renderClinicalLabOrders();
                    const notesEl = getEl<HTMLTextAreaElement>('input-print-clinical-notes');
                    if (notesEl && !notesEl.value.includes(orderText)) {
                        notesEl.value = notesEl.value ? `${notesEl.value}\n${orderText}` : orderText;
                    }
                    onTabsUpdateCallback();
                }
            }
        });
    }

    // Ayrı Kategorili Takviye, Vitamin & Bitki Çayı Seçicisi (Yalnızca Tıklandığında Yüklenir)
    const renderSelectedSupplementChips = (): void => {
        renderSelectedSupplementsUI();
    };

    const renderSupplementPickerList = (): void => {
        const listBox = getEl('list-supplement-results');
        const searchInp = getEl<HTMLInputElement>('input-supplement-search');
        if (!listBox) return;
        if (!isSupplementCatalogReady()) {
            listBox.innerHTML = '<div class="p-2 text-[0.75rem] text-slate-400 text-center">Takviye kataloğu yükleniyor...</div>';
            return;
        }
        const q = searchInp?.value.trim() || '';
        const items = searchSupplementCatalog(q, currentSupplementCategory);
        const selectedIds = new Set((appState.safetyPrescription.selectedSupplements || []).map(x => x.id));

        if (items.length === 0) {
            listBox.innerHTML = '<div class="p-2.5 text-[0.75rem] text-slate-400 text-center">Eşleşen takviye, vitamin veya bitki çayı bulunamadı.</div>';
            return;
        }

        listBox.innerHTML = items.map(item => {
            const isAdded = selectedIds.has(item.id);
            const catLabel = SUPPLEMENT_CATEGORY_LABELS_TR[item.category] || '';
            const defForm = getDefaultFormulation(item);
            const formSelect = Array.isArray(item.formulations) && item.formulations.length > 1
                ? `<select class="select-supp-form h-6 bg-[#0c1322] border border-slate-700/80 rounded px-1.5 text-[0.6875rem] text-slate-200 focus:border-teal-400 focus:outline-none max-w-[210px]" data-supp-id="${escapeHtml(item.id)}">
                    ${item.formulations.map(f => `<option value="${escapeHtml(f.code)}" ${f.code === defForm?.code ? 'selected' : ''}>${escapeHtml(f.label_tr)}</option>`).join('')}
                   </select>`
                : '';

            return `
                <div class="flex flex-wrap items-center justify-between gap-1.5 p-1.5 rounded border ${isAdded ? 'bg-teal-950/40 border-teal-600/70' : 'bg-slate-900/75 border-slate-800 hover:border-slate-600'} transition-colors">
                    <div class="min-w-0 flex-1">
                        <div class="text-[0.75rem] font-semibold text-slate-100 leading-snug flex flex-wrap items-center gap-1.5">
                            <span>${escapeHtml(item.name_tr)}</span>
                            <span class="text-[0.625rem] px-1 py-0 rounded bg-slate-800 text-slate-400 border border-slate-700/70 font-normal">${escapeHtml(catLabel)}</span>
                        </div>
                        <div class="text-[0.6875rem] text-slate-400 truncate">${escapeHtml(item.short_tag_tr)}</div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        ${formSelect}
                        <button
                            type="button"
                            class="btn-add-supplement btn-compact px-2 py-1 rounded border text-[0.6875rem] font-semibold transition-colors ${isAdded ? 'bg-teal-900/80 text-teal-100 border-teal-500' : 'bg-slate-800 hover:bg-teal-950 text-teal-200 border-teal-700/70'}"
                            data-supp-id="${escapeHtml(item.id)}"
                        >${isAdded ? '✓ Seçili' : '+ Ekle'}</button>
                    </div>
                </div>
            `;
        }).join('');
    };

    const renderTurkishMixturePresets = (): void => {
        const presetBox = getEl('container-turkish-mixture-presets');
        if (!presetBox) return;
        if (!isSupplementCatalogReady()) {
            presetBox.innerHTML = '';
            return;
        }
        const presets = getTurkishMixturePresetsSync();
        if (presets.length === 0) {
            presetBox.innerHTML = '';
            return;
        }
        presetBox.innerHTML =
            '<span class="text-[0.625rem] uppercase tracking-wider font-semibold text-fuchsia-300/90 mr-0.5">Hazır Aktar Karışımı:</span>' +
            presets.map(pr => `
                <button
                    type="button"
                    class="btn-apply-mixture-preset btn-compact px-1.5 py-0.5 rounded border border-fuchsia-700/60 bg-fuchsia-950/35 hover:bg-fuchsia-900/60 text-fuchsia-200 transition-colors"
                    data-preset-id="${escapeHtml(pr.id)}"
                    title="${escapeHtml(pr.short_desc_tr)}"
                >+ ${escapeHtml(pr.name_tr)}</button>
            `).join('');
    };

    const btnToggleSupp = getEl('btn-toggle-supplement-picker');
    const panelSupp = getEl('panel-supplement-picker');
    const inpSuppSearch = getEl<HTMLInputElement>('input-supplement-search');
    const btnClearSuppSearch = getEl('btn-clear-supplement-search');
    const chkSuppPeriop = getEl<HTMLInputElement>('chk-supplement-perioperative');
    const presetContainer = getEl('container-turkish-mixture-presets');

    if (chkSuppPeriop) {
        chkSuppPeriop.addEventListener('change', () => {
            appState.safetyPrescription.isPerioperativeElective = chkSuppPeriop.checked;
            onTabsUpdateCallback();
        });
    }

    if (presetContainer) {
        presetContainer.addEventListener('click', (e: MouseEvent) => {
            const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.btn-apply-mixture-preset');
            if (!btn) return;
            const presetId = btn.dataset.presetId || '';
            const preset = getTurkishMixturePresetsSync().find(p => p.id === presetId);
            if (!preset) return;
            const list = appState.safetyPrescription.selectedSupplements || [];
            for (const comp of preset.component_ids) {
                const item = getSupplementByIdSync(comp.id);
                if (!item) continue;
                const defForm = getDefaultFormulation(item);
                const formCode = comp.formulation || defForm?.code;
                const formLabel = item.formulations?.find(f => f.code === formCode)?.label_tr || defForm?.label_tr;
                const existingIdx = list.findIndex(x => x.id === item.id);
                const entry = {
                    id: item.id,
                    nameTr: item.name_tr,
                    category: item.category,
                    formulation: formCode,
                    formulationLabelTr: formLabel
                };
                if (existingIdx >= 0) list[existingIdx] = entry;
                else list.push(entry);
            }
            appState.safetyPrescription.selectedSupplements = list;
            renderSelectedSupplementChips();
            renderSupplementPickerList();
            onTabsUpdateCallback();
        });
    }

    if (btnToggleSupp && panelSupp) {
        btnToggleSupp.addEventListener('click', async () => {
            const willOpen = panelSupp.classList.contains('hidden');
            panelSupp.classList.toggle('hidden', !willOpen);
            btnToggleSupp.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
            if (willOpen) {
                renderSupplementPickerList();
                renderTurkishMixturePresets();
                if (!isSupplementCatalogReady()) {
                    await ensureSupplementCatalogReady();
                    renderSupplementPickerList();
                    renderTurkishMixturePresets();
                }
                inpSuppSearch?.focus();
            }
        });
    }

    document.querySelectorAll<HTMLButtonElement>('.supplement-cat-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const cat = (btn.dataset.suppCat || 'all') as SupplementCategory | 'all';
            currentSupplementCategory = cat;
            document.querySelectorAll<HTMLButtonElement>('.supplement-cat-btn').forEach(b => {
                const active = (b.dataset.suppCat || 'all') === currentSupplementCategory;
                b.className = active
                    ? 'supplement-cat-btn px-2 py-1 rounded border bg-teal-950/80 text-teal-200 border-teal-500/70 font-semibold transition-colors'
                    : 'supplement-cat-btn px-2 py-1 rounded border bg-slate-900/80 text-slate-300 border-slate-700 hover:text-white transition-colors';
            });
            renderSupplementPickerList();
        });
    });

    if (inpSuppSearch) {
        inpSuppSearch.addEventListener('input', () => {
            const q = inpSuppSearch.value.trim();
            if (btnClearSuppSearch) {
                btnClearSuppSearch.classList.toggle('hidden', q.length === 0);
            }
            renderSupplementPickerList();
        });
    }

    if (btnClearSuppSearch && inpSuppSearch) {
        btnClearSuppSearch.addEventListener('click', () => {
            inpSuppSearch.value = '';
            btnClearSuppSearch.classList.add('hidden');
            renderSupplementPickerList();
            inpSuppSearch.focus();
        });
    }

    const listSuppResults = getEl('list-supplement-results');
    if (listSuppResults) {
        listSuppResults.addEventListener('click', (e: MouseEvent) => {
            const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.btn-add-supplement');
            if (!btn) return;
            const suppId = btn.dataset.suppId || '';
            const item = getSupplementByIdSync(suppId);
            if (!item) return;

            const row = btn.closest('div')?.parentElement;
            const formSel = row?.querySelector<HTMLSelectElement>('.select-supp-form');
            const defForm = getDefaultFormulation(item);
            const formCode = formSel?.value || defForm?.code;
            const formLabel = item.formulations?.find(f => f.code === formCode)?.label_tr || defForm?.label_tr;

            const list = appState.safetyPrescription.selectedSupplements || [];
            const existingIdx = list.findIndex(x => x.id === item.id);
            const entry = {
                id: item.id,
                nameTr: item.name_tr,
                category: item.category,
                formulation: formCode,
                formulationLabelTr: formLabel
            };
            if (existingIdx >= 0) {
                if (list[existingIdx].formulation === formCode) {
                    list.splice(existingIdx, 1);
                } else {
                    list[existingIdx] = entry;
                }
            } else {
                list.push(entry);
            }
            appState.safetyPrescription.selectedSupplements = list;
            renderSelectedSupplementChips();
            renderSupplementPickerList();
            onTabsUpdateCallback();
        });

        listSuppResults.addEventListener('change', (e: Event) => {
            const sel = (e.target as HTMLElement | null)?.closest<HTMLSelectElement>('.select-supp-form');
            if (!sel) return;
            const suppId = sel.dataset.suppId || '';
            const item = getSupplementByIdSync(suppId);
            if (!item) return;
            const list = appState.safetyPrescription.selectedSupplements || [];
            const existingIdx = list.findIndex(x => x.id === item.id);
            if (existingIdx < 0) return;
            const formCode = sel.value;
            const formLabel = item.formulations?.find(f => f.code === formCode)?.label_tr;
            list[existingIdx] = {
                ...list[existingIdx],
                formulation: formCode,
                formulationLabelTr: formLabel
            };
            appState.safetyPrescription.selectedSupplements = list;
            renderSelectedSupplementChips();
            onTabsUpdateCallback();
        });
    }

    const outSuppRoot = getEl('output-safety-supplements');
    if (outSuppRoot) {
        outSuppRoot.addEventListener('click', (e: MouseEvent) => {
            const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.btn-cds-action');
            if (!btn) return;
            const action = btn.dataset.cdsAction || '';
            if (action === 'REMOVE_SUPPLEMENT') {
                const suppId = btn.dataset.supplementId || '';
                const list = appState.safetyPrescription.selectedSupplements || [];
                const next = list.filter(x => x.id !== suppId);
                appState.safetyPrescription.selectedSupplements = next;
                renderSelectedSupplementChips();
                if (panelSupp && !panelSupp.classList.contains('hidden')) {
                    renderSupplementPickerList();
                }
                onTabsUpdateCallback();
            } else if (action === 'ADD_LAB_ORDER') {
                const orderText = btn.dataset.labOrder || '';
                if (orderText) {
                    const orders = appState.safetyPrescription.clinicalMonitoringOrders || [];
                    if (!orders.includes(orderText)) orders.push(orderText);
                    appState.safetyPrescription.clinicalMonitoringOrders = orders;
                    renderClinicalLabOrders();
                    const notesEl = getEl<HTMLTextAreaElement>('input-print-clinical-notes');
                    if (notesEl && !notesEl.value.includes(orderText)) {
                        notesEl.value = notesEl.value ? `${notesEl.value}\n${orderText}` : orderText;
                    }
                    onTabsUpdateCallback();
                }
            }
        });
    }

    document.addEventListener('change', (e: Event) => {
        const target = e.target as HTMLSelectElement | null;
        if (!target) return;
        if (target.id === 'select-cds-admission-unit') {
            appState.safetyPrescription.admissionUnit = target.value as 'OUTPATIENT' | 'ICU' | 'EMERGENCY' | 'ONCOLOGY_TRANSPLANT';
            onTabsUpdateCallback();
        } else if (target.id === 'select-cds-pgx-cyp2d6') {
            appState.safetyPrescription.pgxProfile = {
                ...(appState.safetyPrescription.pgxProfile || {}),
                cyp2d6: target.value as 'UNKNOWN_NM' | 'UM' | 'NM' | 'IM' | 'PM'
            };
            onTabsUpdateCallback();
        } else if (target.id === 'select-cds-pgx-cyp2c19') {
            appState.safetyPrescription.pgxProfile = {
                ...(appState.safetyPrescription.pgxProfile || {}),
                cyp2c19: target.value as 'UNKNOWN_NM' | 'UM' | 'NM' | 'IM' | 'PM'
            };
            onTabsUpdateCallback();
        }
    });

    document.addEventListener('click', (e: MouseEvent) => {
        const rmSupp = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.btn-remove-supplement');
        if (rmSupp) {
            const idx = parseInt(rmSupp.dataset.suppIdx || '-1', 10);
            const list = appState.safetyPrescription.selectedSupplements || [];
            if (idx >= 0 && idx < list.length) {
                list.splice(idx, 1);
                appState.safetyPrescription.selectedSupplements = list;
                renderSelectedSupplementChips();
                if (panelSupp && !panelSupp.classList.contains('hidden')) {
                    renderSupplementPickerList();
                }
                onTabsUpdateCallback();
            }
            return;
        }
        const rmDisc = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.btn-remove-discontinued');
        if (rmDisc) {
            const idx = parseInt(rmDisc.dataset.discIdx || '-1', 10);
            const list = appState.safetyPrescription.recentDiscontinuedDrugs || [];
            if (idx >= 0 && idx < list.length) {
                list.splice(idx, 1);
                appState.safetyPrescription.recentDiscontinuedDrugs = list;
                renderDiscontinuedChips();
                onTabsUpdateCallback();
            }
            return;
        }
        const clearLab = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.btn-clear-lab-orders');
        if (clearLab) {
            appState.safetyPrescription.clinicalMonitoringOrders = [];
            renderClinicalLabOrders();
            onTabsUpdateCallback();
        }
    });
}

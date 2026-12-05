/**
 * TÜRKİYE İLAÇ KLİNİK MASTER MONOGRAF & TAM KESMESİZ TÜRKÇE KÜB ARŞİV ÜRETİCİSİ (v3 — FAZ 5)
 *
 * Girdi:
 *   1. busy-shannon/output/turkiye_ilac_klinik_master.json (18.212 kayıt)
 *   2. busy-shannon/hibrit_ilac_etl/cache/storage/kub_full_archive.db (v2 tam kesmesiz KÜB PDF arşivi)
 *
 * Çıktı:
 *   1. public/data/clinical_monographs_master.json + .json.gz
 *      (1.794 tekil ATC — TÜM capText ve slice(0, 60) kısıtları KALDIRILMIŞ tam klinik profil)
 *   2. public/data/kub/kub_index.json + public/data/kub/shards/kub_{ATC2}.json.gz
 *      (~85–95 ATC-2 alt-shard, 20 bölüm TAM METİN, 1.600 krk sınırı KALDIRILMIŞ,
 *       rota-bazlı varyantlar + Gahr 2022 jenerikler arası ek uyarı birleştiricisi,
 *       0 EBYS/TÜFAM artefaktı)
 */

import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import crypto from 'crypto';
import { DatabaseSync } from 'node:sqlite';

const ROOT_DIR = process.cwd();
const CANDIDATE_INPUTS = [
  process.env.DRUG_MASTER_JSON,
  path.resolve(ROOT_DIR, '..', 'antigravity', 'busy-shannon', 'output', 'turkiye_ilac_klinik_master.json'),
  '/home/vellli/antigravity/busy-shannon/output/turkiye_ilac_klinik_master.json',
  path.join(ROOT_DIR, 'turkiye_ilac_klinik_master.json')
].filter(Boolean);

const CANDIDATE_ARCHIVE_DBS = [
  process.env.KUB_ARCHIVE_DB,
  path.resolve(ROOT_DIR, '..', 'antigravity', 'busy-shannon', 'hibrit_ilac_etl', 'cache', 'storage', 'kub_full_archive.db'),
  '/home/vellli/antigravity/busy-shannon/hibrit_ilac_etl/cache/storage/kub_full_archive.db'
].filter(Boolean);

const INPUT_FILE = CANDIDATE_INPUTS.find(p => fs.existsSync(p));
const ARCHIVE_DB_FILE = CANDIDATE_ARCHIVE_DBS.find(p => fs.existsSync(p));

const OUTPUT_FILE = path.join(ROOT_DIR, 'public', 'data', 'clinical_monographs_master.json');
const OUTPUT_GZ_FILE = path.join(ROOT_DIR, 'public', 'data', 'clinical_monographs_master.json.gz');
const DIST_FILE = path.join(ROOT_DIR, 'dist', 'data', 'clinical_monographs_master.json');
const DIST_GZ_FILE = path.join(ROOT_DIR, 'dist', 'data', 'clinical_monographs_master.json.gz');

const KUB_DIR = path.join(ROOT_DIR, 'public', 'data', 'kub');
const KUB_SHARDS_DIR = path.join(KUB_DIR, 'shards');
const DIST_KUB_DIR = path.join(ROOT_DIR, 'dist', 'data', 'kub');
const DIST_KUB_SHARDS_DIR = path.join(DIST_KUB_DIR, 'shards');

// TİTCK PDF e-imza artefaktı (tüm resmi EBYS, sütun kırılım ve OCR varyantları) ve TÜFAM bildirim kalıpları
const EBYS_PATTERNS = [
  /(?:Bu\s+)?belge,?\s*güvenli\s+elektronik\s+imza\s+ile\s+imzalanmıştır\.?/gi,
  /(?:Bu\s+belge\s+)?5070\s+sayılı\s+Elektronik[\s\S]{0,260}?(?:kontrol\s+edilebilir|imzalanmıştır|uyarınc\S*)\.?/gi,
  /5070\s+sayılı\s+Elektronik\s+İmza\s+Kanunu[^.\n]*\.?/gi,
  /İmza\s+Kanunu\s+uyarınca\s+elektronik\s+olarak\s+imzalanmıştır\.?/gi,
  /(?:[ \t]*elektronik\s+olarak\s+imzalanmıştır\.?)/gi,
  /(?:Bu\s+)?belge,?\s*[^\n]{0,60}?(?:elektronik\s*imza|güvenli\S*)\s*[^\n]{0,40}?\s+i?mzalanmıştır\.?/gi,
  /(?:güvenli\S*\s+)?(?:bir\s+)?(?:elektronik\S*\s+)?imza\s+ile\S*\s+i?mzalanmıştır\.?/gi,
  /Bu\s+belge,?\s*(?:güvenli\s+)?(?:elektronik\s+)?(?:ile\s+)?i?mzalanmıştır\.?/gi,
  /Güvenli\s+elektronik\s+imza\s+aslı\s+ile\s+aynıdır\.?/gi,
  /güvenli\s+elektronik\s+imza\s*(?:ile\s+imzalanmıştır\.?)?/gi,
  /\S*ile\s+i?mzalanmıştır\.?/gi,
  /Dokümanın\s+\S{0,20}\s*doğrulama\s+kodu\s*:?\s*[A-Za-z0-9+/=_-]+/gi,
  /Belge[\s\S]{0,20}?Doğrulama\s+Kodu\s*:?\s*(?:[^\n]{0,36}?\s+)?[A-Za-z0-9+/=_-]{8,}/gi,
  /Belge[\s\S]{0,20}?Doğrulama\s+Kodu\s*:?/gi,
  /Doğrulama\s+Kodu\s*:?\s*[A-Za-z0-9+/=_-]{6,}/gi,
  /Doğrulama\s+Kodu\s*:/gi,
  /(?:Belge\s+)?(?:Takip\s+)?Adresi\s*:\s*https?:\S*/gi,
  /Belge\s+Takip\s+Adresi[\s.:]*/gi,
  /Doküman\s+https?:\/\/\S+(?:\s+adresinden\s+kontrol\s+edilebilir\.?)?/gi,
  /https?:\/\/(?:www\.)?(?:turkiye\.gov\.tr\/saglik-titck-ebys\S*|ebs\.titck\.gov\.tr\S*)/gi,
  /(?:www\.)?(?:turkiye\.gov\.tr\/saglik-titck-ebys\S*|ebs\.titck\.gov\.tr\S*)/gi,
  /(?:çiftElektronik|TırnakKodu:\s*)/gi
];
const TUFAM_TAIL_RE = /Şüpheli advers reaksiyonların raporlanması[\s\S]*$/i;
const TUFAM_INLINE_RE = /[^.\n]{0,200}Türkiye\s+Farmakovijilans\s+Merkezi\s*\(TÜFAM\)[\s\S]{0,420}?(?:tufam@titck\.[gs]ov\.tr|bildirmeleri\s+gerekmektedir|bildirilmelidir)[^.\n]{0,120}\.?/gi;
const TUFAM_MENTION_RE = /[^.\n]{0,200}Türkiye\s+Farmakovijilans\s+Merkezi\s*\(TÜFAM\)[^.\n]{0,200}\.?/gi;
const TUFAM_CONTACT_RE = /[^.\n]{0,120}(?:tufam@titck\.[gs]ov\.tr|0\s*800\s*314\s*00\s*08)[^.\n]{0,120}\.?/gi;

function cleanKubText(raw, stripTufam = false) {
  if (!raw) return '';
  let text = String(raw);
  const low = text.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
  if (
    low.includes('imza') ||
    low.includes('doğrulama') ||
    low.includes('dogrulama') ||
    low.includes('ebys') ||
    low.includes('ebs.titck') ||
    low.includes('takip adresi') ||
    low.includes('5070') ||
    low.includes('elektronik')
  ) {
    for (const re of EBYS_PATTERNS) {
      text = text.replace(re, '');
    }
  }
  if (low.includes('tüfam') || low.includes('tufam') || low.includes('314') || low.includes('farmakovijilans')) {
    text = text.replace(TUFAM_INLINE_RE, '');
    text = text.replace(TUFAM_MENTION_RE, '');
    text = text.replace(TUFAM_CONTACT_RE, '');
  }
  if (stripTufam && low.includes('advers reaksiyonların raporlanması')) {
    text = text.replace(TUFAM_TAIL_RE, '');
  }
  text = text.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

function stripHtmlTags(raw) {
  return String(raw || '').replace(/<\/?(?:sub|sup|b|i|br|p)[^>]*>/gi, '').trim();
}

function normSentenceKey(s) {
  return String(s || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLocaleLowerCase('tr-TR')
    .replace(/[^a-zçğıöşü0-9]+/g, ' ')
    .trim();
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function classifyRouteForKub(brandName, explicitRoute) {
  const exp = String(explicitRoute || '').trim().toUpperCase();
  if (exp && exp !== 'UNKNOWN') return exp;
  const b = String(brandName || '').replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR');
  if (/(göz|goz)\s*(damla|merhem|jel)|oftalmik/.test(b)) return 'OPH';
  if (/kulak\s*damla|otik/.test(b)) return 'OTIC';
  if (/burun\s*sprey|nazal/.test(b)) return 'NASAL';
  if (/inhaler|inhalasyon|neb[üu]l|diskus|turbuhaler|aerolizer|sprey\s*s[üu]spansiyon/.test(b)) return 'INH';
  if (/transdermal|flaster|\bpatch\b/.test(b)) return 'TD';
  if (/rektal|supozituar|suppozituar|fitil|lavman|enema/.test(b)) return 'RECT';
  if (/vajinal|ov[üu]l|peser/.test(b)) return 'VAG';
  if (/(krem|merhem|pomad|losyon|[şs]ampuan|topikal|dermal|kutan[öo]z|\bjel\b)/.test(b) && !/oral\s*jel|kaps[üu]l/.test(b)) return 'TOP';
  if (/dil\s*alt[ıi]|sublingual/.test(b)) return 'SL';
  if (/inf[üu]zyon|intraven[öo]z|\bi\.?v\.?\b|perfuzyon|perf[üu]zyon/.test(b)) return 'IV';
  if (/subkutan|\bs\.?c\.?\b|kullan[ıi]ma\s*haz[ıi]r\s*(kalem|enjekt[öo]r)/.test(b)) return 'SC';
  if (/intram[üu]sk[üu]ler|\bi\.?m\.?\b/.test(b)) return 'IM';
  if (/ampul|flakon|enjeksiyon|liyofilize|parenteral/.test(b)) return 'PARENTERAL';
  if (/tablet|kaps[üu]l|[şs]urup|oral|sa[şs]e|draje|gran[üu]l|pastil|damla/.test(b)) return 'ORAL';
  return 'UNKNOWN';
}

function routePriorityBonus(route, atc) {
  const systemicOralBias = !/^(D|S|G01|R01|R03A|R03B)/.test(atc);
  if (route === 'ORAL') return systemicOralBias ? 4.5 : 1.5;
  if (route === 'IV' || route === 'PARENTERAL') return systemicOralBias ? 2.5 : 1.0;
  if (route === 'IM' || route === 'SC' || route === 'SL' || route === 'TD') return 1.5;
  if (route === 'INH') return atc.startsWith('R03') ? 4.5 : 0.5;
  if (route === 'OPH') return atc.startsWith('S01') ? 4.5 : -3.0;
  if (route === 'TOP') return atc.startsWith('D') ? 4.0 : -3.5;
  if (route === 'RECT' || route === 'VAG') return (atc.startsWith('G01') || atc.startsWith('C05A')) ? 3.5 : -4.5;
  return 0;
}

function extractKubSectionsObject(sec) {
  if (!sec || typeof sec !== 'object') return {};
  const map = {
    bil: cleanKubText(sec.kub_bilesim_tr),
    frm: cleanKubText(sec.kub_farmasotik_form_tr),
    ind: cleanKubText(sec.kub_endikasyonlar_tr),
    poz: cleanKubText(sec.kub_pozoloji_tr),
    kon: cleanKubText(sec.kub_kontrendikasyonlar_tr),
    uyr: cleanKubText(sec.kub_ozel_uyarilar_tr),
    etk: cleanKubText(sec.kub_etkilesimler_tr),
    geb: cleanKubText(sec.kub_gebelik_laktasyon_tr),
    arc: cleanKubText(sec.kub_arac_makine_etkisi),
    yan: cleanKubText(sec.kub_yan_etkiler_tr, true),
    ovr: cleanKubText(sec.kub_doz_asimi_antidot_tr),
    pd: cleanKubText(sec.kub_farmakodinamik_tr),
    pk: cleanKubText(sec.kub_farmakokinetik_tr),
    pre: cleanKubText(sec.kub_klinik_oncesi_tr),
    exc: cleanKubText(sec.kub_yardimci_maddeler),
    iv: cleanKubText(sec.kub_gecimsizlikler_tr),
    raf: cleanKubText(sec.kub_raf_omru_saklama_tr),
    amb: cleanKubText(sec.kub_ambalaj_tr),
    imh: cleanKubText(sec.kub_imha_tr),
    yen: cleanKubText(sec.kub_yenilenme_tarihi)
  };
  const out = {};
  for (const [k, v] of Object.entries(map)) {
    if (v) out[k] = v;
  }
  return out;
}

function scoreArchiveDoc(doc, atc) {
  const s = doc.sections;
  let score = 0;
  if (s.ind) score += 3;
  if (s.poz) score += 4;
  if (s.kon) score += 2.5;
  if (s.uyr) score += 2.5;
  if (s.etk) score += 4;
  if (s.geb) score += 1.5;
  if (s.yan) score += 2;
  if (s.ovr) score += 1;
  if (s.pk) score += 1.5;
  if (s.pd) score += 0.5;
  // Tam metin zenginlik bonusu (kesmesiz uzun 4.5/4.2 belgeleri öne alır)
  score += Math.min(3.0, (doc.rawTextChars || 0) / 15000);
  if (String(doc.licenseStatus || '').toLowerCase() === 'aktif') score += 1.0;
  if (!doc.ocrUsed) score += 0.5;
  score += routePriorityBonus(doc.route, atc);
  return score;
}

/**
 * Gahr (2022) jenerikler arası SmPC tutarsızlık çıkarıcısı:
 * Aynı ATC/rota içindeki diğer jenerik PDF'lerdeki 4.3, 4.4 ve 4.5 bölümlerinden,
 * referans belgede geçmeyen anlamlı ek klinik cümle/uyarıları ayıklar.
 */
function extractGenericDiffs(primaryDoc, peerDocs) {
  const diffs = [];
  const sectionsToCheck = [
    { key: 'kon', label: '4.3' },
    { key: 'etk', label: '4.5' },
    { key: 'uyr', label: '4.4' }
  ];

  for (const { key, label } of sectionsToCheck) {
    const baseText = normSentenceKey(primaryDoc.sections[key] || '');
    const seenExtra = new Set();

    for (const peer of peerDocs) {
      if (peer === primaryDoc) continue;
      // Lokal formu sistemik referansın jenerik farkına karıştırma
      if (
        (primaryDoc.route === 'ORAL' || primaryDoc.route === 'IV' || primaryDoc.route === 'PARENTERAL') &&
        (peer.route === 'TOP' || peer.route === 'OPH' || peer.route === 'OTIC' || peer.route === 'RECT' || peer.route === 'VAG')
      ) {
        continue;
      }
      const peerText = peer.sections[key] || '';
      if (!peerText || peerText.length < 40) continue;

      const sentences = peerText
        .split(/(?<=[.!?])\s+|\n{2,}/)
        .map(s => s.trim())
        .filter(s => s.length >= 45 && s.length <= 600);

      for (const sent of sentences) {
        const norm = normSentenceKey(sent);
        if (norm.length < 35) continue;
        // 25 karakterlik çekirdek parça ana metinde varsa tekrardır -> atla
        const probe = norm.slice(0, Math.min(48, norm.length));
        if (baseText.includes(probe) || seenExtra.has(probe)) continue;
        // Klinik sinyal filtresi (sadece anlamlı etkileşim/kontrendikasyon/uyarı cümleleri)
        if (!/(kontrendike|kullanılmamalı|etkileşim|inhibitör|indükley|artırır|azaltır|toksisite|kanama|qt|hiperkalemi|hipokalemi|böbrek|karaciğer|gebelik|cyp|p-gp|uyarı|risk)/i.test(sent)) {
          continue;
        }
        seenExtra.add(probe);
        diffs.push({
          sec: label,
          src: peer.productName || peer.atc,
          txt: sent
        });
        if (diffs.length >= 30) return diffs;
      }
    }
  }
  return diffs;
}

console.log('=================================================================');
console.log('🚀 [KLİNİK MASTER v3 — FAZ 5] Kesmesiz Monograf + ATC-2 KÜB Arşivi');
console.log('=================================================================');

if (!INPUT_FILE) {
  console.error('❌ Hata: Kaynak master JSON bulunamadı!');
  process.exit(1);
}

const inputStats = fs.statSync(INPUT_FILE);
console.log(`📁 Master JSON   : ${INPUT_FILE} (${(inputStats.size / (1024 * 1024)).toFixed(2)} MB)`);

const rawRecords = JSON.parse(fs.readFileSync(INPUT_FILE, 'utf8'));
if (!Array.isArray(rawRecords) || rawRecords.length === 0) {
  console.error('❌ Hata: JSON dizisi geçersiz veya boş!');
  process.exit(1);
}

// 0. kub_full_archive.db içindeki TÜM v2 kesmesiz KÜB belgelerini yükle
const archiveDocsByAtc = new Map();
let archiveDocTotal = 0;
let archiveOcrTotal = 0;
if (ARCHIVE_DB_FILE) {
  console.log(`🗄️  KÜB Arşiv DB  : ${ARCHIVE_DB_FILE}`);
  const db = new DatabaseSync(ARCHIVE_DB_FILE, { open: true, readOnly: true });
  const rows = db.prepare(
    `SELECT url_hash, pdf_url, atc_code, product_name, route_code, license_status, approval_date, ocr_used, raw_text_chars, sections_json
     FROM kub_documents WHERE status = 'ok' AND sections_json IS NOT NULL AND sections_json != ''`
  ).all();
  db.close();

  for (const row of rows) {
    let parsedSec = null;
    try {
      parsedSec = JSON.parse(String(row.sections_json));
    } catch {
      continue;
    }
    const atc = String(row.atc_code || '').trim().toUpperCase();
    if (!atc) continue;
    const sections = extractKubSectionsObject(parsedSec);
    if (Object.keys(sections).length === 0) continue;

    const doc = {
      urlHash: String(row.url_hash),
      pdfUrl: String(row.pdf_url || ''),
      atc,
      productName: String(row.product_name || '').trim(),
      route: classifyRouteForKub(row.product_name, parsedSec.kub_uygulama_yolu || row.route_code),
      licenseStatus: String(row.license_status || ''),
      approvalDate: String(row.approval_date || ''),
      ocrUsed: Boolean(row.ocr_used),
      rawTextChars: Number(row.raw_text_chars) || 0,
      cyp: Array.isArray(parsedSec.kub_cyp_enzimleri_tr) ? parsedSec.kub_cyp_enzimleri_tr : [],
      halfLife: cleanKubText(parsedSec.kub_yari_omur_tr),
      sections
    };
    if (!archiveDocsByAtc.has(atc)) archiveDocsByAtc.set(atc, []);
    archiveDocsByAtc.get(atc).push(doc);
    archiveDocTotal++;
    if (doc.ocrUsed) archiveOcrTotal++;
  }
  console.log(`📚 v2 Kesmesiz KÜB: ${archiveDocTotal.toLocaleString('tr-TR')} belge (${archiveDocsByAtc.size.toLocaleString('tr-TR')} ATC, ${archiveOcrTotal} OCR kurtarılmış)`);
}

// 1. Master JSON'dan ATC bazında markalar, CYP birleşimi ve temel kayıtları grupla
const brandsByAtc = {};
const bestRecordByAtc = {};
const masterScoreByAtc = {};
const cypUnionByAtc = {};
const recordsByAtc = {};

function scoreMasterRecord(d, atc) {
  let score = 0;
  if (d['KÜB Endikasyonlar (Türkçe)']) score += 3;
  if (d['KÜB Pozoloji (Türkçe)']) score += 4;
  if (d['KÜB Kontrendikasyonlar (Türkçe)']) score += 2;
  if (d['KÜB Etkileşimler (Türkçe)']) score += 2.5;
  if (d['KÜB Yan Etkiler (Türkçe)']) score += 2;
  if (d['Yetişkin Dozajı ve Pozoloji']) score += 1.5;
  if (d['Durumu'] === 'Aktif') score += 0.75;
  const rt = classifyRouteForKub(d['İlaç Adı']);
  score += routePriorityBonus(rt, atc);
  return score;
}

for (const d of rawRecords) {
  const atc = (d['ATC Kodu'] || '').trim().toUpperCase();
  if (!atc) continue;

  if (!recordsByAtc[atc]) recordsByAtc[atc] = [];
  recordsByAtc[atc].push(d);

  const brand = (d['İlaç Adı'] || '').trim();
  if (brand) {
    if (!brandsByAtc[atc]) brandsByAtc[atc] = [];
    if (!brandsByAtc[atc].includes(brand)) {
      brandsByAtc[atc].push(brand);
    }
  }

  const cyps = [
    ...(Array.isArray(d['Metabolizma Enzimleri (CYP)']) ? d['Metabolizma Enzimleri (CYP)'] : []),
    ...(Array.isArray(d['KÜB CYP Enzimleri']) ? d['KÜB CYP Enzimleri'] : [])
  ].filter(Boolean);
  if (cyps.length > 0) {
    if (!cypUnionByAtc[atc]) cypUnionByAtc[atc] = new Set();
    for (const c of cyps) cypUnionByAtc[atc].add(String(c).trim());
  }

  const sc = scoreMasterRecord(d, atc);
  if (!bestRecordByAtc[atc] || sc > (masterScoreByAtc[atc] ?? -99)) {
    bestRecordByAtc[atc] = d;
    masterScoreByAtc[atc] = sc;
  }
}

// Arşiv belgelerinden gelen CYP enzimlerini de cypUnionByAtc içine kat
for (const [atc, docs] of archiveDocsByAtc.entries()) {
  for (const doc of docs) {
    if (doc.cyp.length > 0) {
      if (!cypUnionByAtc[atc]) cypUnionByAtc[atc] = new Set();
      for (const c of doc.cyp) cypUnionByAtc[atc].add(String(c).trim());
    }
  }
}

function buildFallbackKubFromMaster(primary, peers) {
  const pickLongest = (field, stripTufam = false) => {
    let best = cleanKubText(primary[field], stripTufam);
    for (const peer of peers) {
      if (peer === primary) continue;
      const cand = cleanKubText(peer[field], stripTufam);
      if (cand.length > best.length + 100) best = cand;
    }
    return best;
  };
  const obj = {
    ind: pickLongest('KÜB Endikasyonlar (Türkçe)'),
    poz: cleanKubText(primary['KÜB Pozoloji (Türkçe)']),
    kon: pickLongest('KÜB Kontrendikasyonlar (Türkçe)'),
    uyr: pickLongest('KÜB Özel Uyarılar (Türkçe)'),
    etk: pickLongest('KÜB Etkileşimler (Türkçe)'),
    geb: pickLongest('KÜB Gebelik ve Laktasyon (Türkçe)'),
    yan: cleanKubText(primary['KÜB Yan Etkiler (Türkçe)'], true),
    ovr: pickLongest('KÜB Doz Aşımı / Antidot (Türkçe)'),
    pk: pickLongest('KÜB Farmakokinetik (Türkçe)'),
    iv: cleanKubText(primary['KÜB IV Geçimsizlikler']),
    arc: cleanKubText(primary['KÜB Araç/Makine Kullanım Etkisi']),
    raf: cleanKubText(primary['KÜB Raf Ömrü ve Saklama']),
    exc: cleanKubText(primary['KÜB Yardımcı Maddeler'])
  };
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v) clean[k] = v;
  }
  return clean;
}

// 2. Master Monografları + ATC-2 Tam Kesmesiz KÜB Shard'larını inşa et
const monographsByAtc = {};
const kubShardsByAtc2 = {};

let kubAtcCount = 0;
let kubFullV2AtcCount = 0;
let kubMultiRouteAtcCount = 0;
let kubGenericDiffAtcCount = 0;
let foodAtcCount = 0;
let diseaseAtcCount = 0;
let diliAtcCount = 0;
let cypAtcCount = 0;
let dupAtcCount = 0;
let blackBoxCount = 0;
let sec44Count = 0;
let sec46Count = 0;
let sec45Gt1600Count = 0;

for (const [atc, d] of Object.entries(bestRecordByAtc)) {
  const peers = recordsByAtc[atc] || [d];
  const availableRoutes = Array.from(new Set(peers.map(p => classifyRouteForKub(p['İlaç Adı'])).filter(r => r !== 'UNKNOWN')));

  // Öncelik 1: kub_full_archive.db (v2 tam kesmesiz 20 bölüm + rota varyantları + Gahr 2022 farkları)
  const archDocs = archiveDocsByAtc.get(atc) || [];
  let cleanKubEntry = null;
  let kubHalfLifeFromArchive = '';

  if (archDocs.length > 0) {
    archDocs.sort((a, b) => scoreArchiveDoc(b, atc) - scoreArchiveDoc(a, atc));
    const primaryDoc = archDocs[0];
    kubHalfLifeFromArchive = primaryDoc.halfLife || '';

    cleanKubEntry = {
      ...primaryDoc.sections,
      src: primaryDoc.productName || String(d['İlaç Adı'] || '').trim(),
      rt: primaryDoc.route !== 'UNKNOWN' ? primaryDoc.route : undefined,
      rts: availableRoutes.length > 1 ? availableRoutes : undefined,
      docCnt: archDocs.length,
      v: 2
    };
    if (primaryDoc.ocrUsed) cleanKubEntry.ocr = 1;
    if (primaryDoc.approvalDate) cleanKubEntry.apv = primaryDoc.approvalDate;

    // Ek uygulama yolu varyantları (ör. aynı ATC'de ORAL + IV + TOP)
    const bestByRoute = new Map();
    for (const doc of archDocs) {
      if (doc === primaryDoc || doc.route === 'UNKNOWN' || doc.route === primaryDoc.route) continue;
      if (!bestByRoute.has(doc.route) || scoreArchiveDoc(doc, atc) > scoreArchiveDoc(bestByRoute.get(doc.route), atc)) {
        bestByRoute.set(doc.route, doc);
      }
    }
    if (bestByRoute.size > 0) {
      cleanKubEntry.routes = {};
      for (const [rtCode, rDoc] of bestByRoute.entries()) {
        cleanKubEntry.routes[rtCode] = {
          src: rDoc.productName,
          ...rDoc.sections
        };
      }
      kubMultiRouteAtcCount++;
    }

    // Gahr (2022) jenerikler arası tutarsızlık / ek uyarı birleşimi
    if (archDocs.length > 1) {
      const diffs = extractGenericDiffs(primaryDoc, archDocs);
      if (diffs.length > 0) {
        cleanKubEntry.gdiff = diffs;
        kubGenericDiffAtcCount++;
      }
    }

    kubFullV2AtcCount++;
  } else {
    // Yedek: Master JSON içindeki mevcut KÜB alanları (arşivde PDF'i yoksa)
    const fb = buildFallbackKubFromMaster(d, peers);
    if (Object.keys(fb).length > 0) {
      const repRoute = classifyRouteForKub(d['İlaç Adı']);
      cleanKubEntry = {
        ...fb,
        src: String(d['İlaç Adı'] || '').trim(),
        rt: repRoute !== 'UNKNOWN' ? repRoute : undefined,
        rts: availableRoutes.length > 1 ? availableRoutes : undefined,
        docCnt: 1,
        v: 1
      };
    }
  }

  // undefined alanları temizle
  const hasKub = Boolean(cleanKubEntry);
  if (cleanKubEntry) {
    for (const k of Object.keys(cleanKubEntry)) {
      if (cleanKubEntry[k] === undefined) delete cleanKubEntry[k];
    }
    if (cleanKubEntry.uyr) sec44Count++;
    if (cleanKubEntry.geb) sec46Count++;
    if ((cleanKubEntry.etk || '').length > 1600) sec45Gt1600Count++;

    const atc2 = atc.length >= 3 ? atc.slice(0, 3) : atc.charAt(0);
    if (!kubShardsByAtc2[atc2]) kubShardsByAtc2[atc2] = {};
    kubShardsByAtc2[atc2][atc] = cleanKubEntry;
    kubAtcCount++;
  }

  // Yapılandırılmış Master Klinik Monograf — TÜM capText & slice(0, 60) KISITLARI KALDIRILDI!
  const contraDiseases = Array.isArray(d['Kontrendike Hastalıklar (MED-RT)'])
    ? d['Kontrendike Hastalıklar (MED-RT)'].filter(Boolean)
    : [];
  const indications = Array.isArray(d['Onaylı Klinik Endikasyonlar (MED-RT)'])
    ? d['Onaylı Klinik Endikasyonlar (MED-RT)'].filter(Boolean)
    : [];

  const adultDose = String(d['Yetişkin Dozajı ve Pozoloji'] || '').trim();
  const pedDose = String(d['Pediatrik Kullanım ve Doz'] || '').trim();
  const pregPllr = String(d['Gebelik Risk Özeti (PLLR)'] || '').trim();
  const organImpairment = String(d['Böbrek ve Karaciğer Yetmezliği Doz Ayarı'] || '').trim();
  const rawBlackBox = String(d['Kara Kutu ve Kritik Uyarılar'] || '').trim();
  const blackBox = (rawBlackBox && !rawBlackBox.includes('Standart kullanım önlemleri geçerlidir'))
    ? rawBlackBox
    : '';
  const rawMutlak = String(d['Mutlak Kontrendikasyonlar'] || '').trim();
  const contraindications = (rawMutlak && !rawMutlak.includes('None. None.'))
    ? rawMutlak
    : '';

  if (blackBox) blackBoxCount++;

  // DDInter Besin Etkileşimleri (KESMESİZ TAM METİN)
  const rawFoods = Array.isArray(d['Besin Etkileşimleri (DDInter)']) ? d['Besin Etkileşimleri (DDInter)'] : [];
  const foodList = rawFoods
    .filter(item => item && item.food)
    .map(item => ({
      f: String(item.food).trim(),
      l: String(item.level || 'Moderate').trim(),
      m: String(item.mechanism || '').trim(),
      i: String(item.interaction || '').trim(),
      g: String(item.management || '').trim()
    }));
  if (foodList.length > 0) foodAtcCount++;

  // DDInter Hastalık Etkileşimleri
  const rawDiseases = Array.isArray(d['Hastalık Etkileşimleri (DDInter)']) ? d['Hastalık Etkileşimleri (DDInter)'] : [];
  const diseaseList = rawDiseases
    .filter(item => item && item.disease)
    .map(item => ({
      d: String(item.disease).trim(),
      l: String(item.level || 'Moderate').trim()
    }));
  if (diseaseList.length > 0) diseaseAtcCount++;

  // DDInter Major Etkileşim Özeti (slice(0, 60) KALDIRILDI!)
  const ddiM = Number(d['DDInter Major Etkileşim Sayısı']) || 0;
  const ddiO = Number(d['DDInter Moderate Etkileşim Sayısı']) || 0;
  const ddiMin = Number(d['DDInter Minor Etkileşim Sayısı']) || 0;
  const ddiMajorList = Array.isArray(d['DDInter Major Etkileşen Maddeler'])
    ? d['DDInter Major Etkileşen Maddeler'].filter(Boolean)
    : [];

  // Terapötik Duplikasyon Grubu
  const dupGroup = Array.isArray(d['Terapötik Duplikasyon Grubu'])
    ? d['Terapötik Duplikasyon Grubu'].filter(Boolean)
    : [];
  if (dupGroup.length > 0) dupAtcCount++;

  // LiverTox DILI (KESMESİZ)
  const dili = String(d['LiverTox DILI Skoru'] || '').trim();
  const diliSum = String(d['LiverTox DILI Özeti'] || '').trim();
  const diliUrl = String(d['LiverTox Monograf Bağlantısı'] || '').trim();
  if (dili) diliAtcCount++;

  // CYP Enzimleri
  const cypList = cypUnionByAtc[atc] ? Array.from(cypUnionByAtc[atc]).sort() : [];
  if (cypList.length > 0) cypAtcCount++;

  // PK, MoA, PubChem (KESMESİZ)
  const kubHalfLife = kubHalfLifeFromArchive || cleanKubText(d['KÜB Yarı Ömür (Türkçe)']);
  const halfLife = kubHalfLife || stripHtmlTags(d['Farmakokinetik Yarı Ömür']);
  const moa = String(d['Etki Mekanizması'] || '').trim();
  const metabolism = String(d['Metabolizma ve Atılım'] || '').trim();
  const proteinBinding = String(d['Protein Bağlanma'] || '').trim();
  const ddd = String(d['WHO Tanımlı Günlük Doz (DDD)'] || '').trim();
  const route = String(d['WHO Uygulama Yolu'] || '').trim();
  const formula = String(d['Kimyasal Formül'] || '').trim();
  const mw = String(d['Molekül Ağırlığı'] || '').trim();
  const pubchem = d['PubChem CID'] ? String(d['PubChem CID']) : '';

  const rec = {
    atc,
    genericTr: String(d['Etkin Madde (Türkçe)'] || d['ATC Adı'] || d['Uluslararası INN Adı'] || '').trim(),
    genericEn: String(d['Uluslararası INN Adı'] || d['ATC Adı'] || '').trim(),
    drugClass: String(d['ATC Seviye 2 (Terapötik Grup)'] || '').trim(),
    l1: String(d['ATC Seviye 1 (Anatomik Sistem)'] || '').trim(),
    l3: String(d['ATC Seviye 3 (Farmakolojik Grup)'] || '').trim(),
    l4: String(d['ATC Seviye 4 (Kimyasal Grup)'] || '').trim(),
    adultDose,
    pediatricDose: pedDose,
    pregnancyFda: String(d['Gebelik Kategorisi (FDA)'] || '').trim(),
    pregnancyPllr: pregPllr,
    lactation: String(d['Laktasyon ve Anne Sütü Özeti'] || '').trim(),
    lactmed: String(d['LactMed Monograf Bağlantısı'] || '').trim(),
    organImpairment,
    blackBox,
    contraindications,
    contraDiseases,
    indications,
    rxnorm: String(d['RxNorm RxCUI'] || '').trim(),
    chembl: String(d['ChEMBL Kimliği'] || '').trim(),
    phase: String(d['Klinik Geliştirme Fazı'] || '').trim(),
    storage: String(d['Saklama Koşulu'] || '').trim(),
    dailyMedSpl: String(d['DailyMed SPL XML'] || '').trim(),
    brands: brandsByAtc[atc] || [],
    hasKub,
    ...(foodList.length > 0 ? { food: foodList } : {}),
    ...(diseaseList.length > 0 ? { disease: diseaseList } : {}),
    ...((ddiM + ddiO + ddiMin) > 0 ? { ddiCnt: [ddiM, ddiO, ddiMin] } : {}),
    ...(ddiMajorList.length > 0 ? { ddiMajor: ddiMajorList } : {}),
    ...(dupGroup.length > 0 ? { dupGroup } : {}),
    ...(dili ? { dili } : {}),
    ...(diliSum ? { diliSum } : {}),
    ...(diliUrl ? { diliUrl } : {}),
    ...(cypList.length > 0 ? { cyp: cypList } : {}),
    ...(moa ? { moa } : {}),
    ...(halfLife ? { halfLife } : {}),
    ...(metabolism ? { metabolism } : {}),
    ...(proteinBinding ? { proteinBinding } : {}),
    ...(ddd ? { ddd } : {}),
    ...(route ? { route } : {}),
    ...(formula ? { formula } : {}),
    ...(mw ? { mw } : {}),
    ...(pubchem ? { pubchem } : {})
  };

  monographsByAtc[atc] = rec;
}

// Master Monograf yaz (.json + .json.gz)
fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
const outputJson = JSON.stringify(monographsByAtc);
const outputBuffer = Buffer.from(outputJson, 'utf8');
const gzippedBuffer = zlib.gzipSync(outputBuffer, { level: 9 });
fs.writeFileSync(OUTPUT_FILE, outputJson, 'utf8');
fs.writeFileSync(OUTPUT_GZ_FILE, gzippedBuffer);
if (fs.existsSync(path.dirname(DIST_FILE))) {
  fs.writeFileSync(DIST_FILE, outputJson, 'utf8');
  fs.writeFileSync(DIST_GZ_FILE, gzippedBuffer);
}

// Eski 14 kesilmiş ATC-1 kub_{HARF}.json dosyalarını temizle, yeni ATC-2 .json.gz shard'larını yaz
fs.mkdirSync(KUB_SHARDS_DIR, { recursive: true });
for (const f of fs.readdirSync(KUB_DIR)) {
  if (/^kub_[A-Z]\.json$/.test(f)) {
    fs.unlinkSync(path.join(KUB_DIR, f));
  }
}
for (const f of fs.readdirSync(KUB_SHARDS_DIR)) {
  if (f.endsWith('.json.gz')) {
    fs.unlinkSync(path.join(KUB_SHARDS_DIR, f));
  }
}

const syncDistKub = fs.existsSync(path.dirname(DIST_FILE));
if (syncDistKub) {
  fs.mkdirSync(DIST_KUB_SHARDS_DIR, { recursive: true });
  for (const f of fs.readdirSync(DIST_KUB_DIR)) {
    if (/^kub_[A-Z]\.json$/.test(f)) fs.unlinkSync(path.join(DIST_KUB_DIR, f));
  }
  for (const f of fs.readdirSync(DIST_KUB_SHARDS_DIR)) {
    if (f.endsWith('.json.gz')) fs.unlinkSync(path.join(DIST_KUB_SHARDS_DIR, f));
  }
}

let totalKubRaw = 0;
let totalKubGzip = 0;
const shardKeys = Object.keys(kubShardsByAtc2).sort();
const shardIndexMeta = {};
const atcToShard = {};

for (const atc2 of shardKeys) {
  const shardData = kubShardsByAtc2[atc2];
  const shardStr = JSON.stringify(shardData);
  const shardBuf = Buffer.from(shardStr, 'utf8');
  const shardGz = zlib.gzipSync(shardBuf, { level: 9 });
  totalKubRaw += shardBuf.length;
  totalKubGzip += shardGz.length;

  const relFile = `shards/kub_${atc2}.json.gz`;
  fs.writeFileSync(path.join(KUB_SHARDS_DIR, `kub_${atc2}.json.gz`), shardGz);
  if (syncDistKub) {
    fs.writeFileSync(path.join(DIST_KUB_SHARDS_DIR, `kub_${atc2}.json.gz`), shardGz);
  }

  const atcsInShard = Object.keys(shardData).sort();
  for (const a of atcsInShard) {
    atcToShard[a] = atc2;
  }

  shardIndexMeta[atc2] = {
    file: relFile,
    atcCount: atcsInShard.length,
    rawBytes: shardBuf.length,
    gzipBytes: shardGz.length,
    sha256: sha256Hex(shardGz)
  };
}

const kubIndexPayload = {
  schemaVersion: 3,
  generatedAt: new Date().toISOString().slice(0, 10),
  untruncated: true,
  totalAtcs: kubAtcCount,
  fullV2Atcs: kubFullV2AtcCount,
  archivedPdfDocuments: archiveDocTotal,
  ocrRescuedDocuments: archiveOcrTotal,
  multiRouteAtcs: kubMultiRouteAtcCount,
  genericDiffAtcs: kubGenericDiffAtcCount,
  shardCount: shardKeys.length,
  totalRawBytes: totalKubRaw,
  totalGzipBytes: totalKubGzip,
  masterRawBytes: outputBuffer.length,
  masterGzipBytes: gzippedBuffer.length,
  masterSha256: sha256Hex(gzippedBuffer),
  shards: shardIndexMeta,
  atcToShard
};

const kubIndexStr = JSON.stringify(kubIndexPayload);
fs.writeFileSync(path.join(KUB_DIR, 'kub_index.json'), kubIndexStr, 'utf8');
if (syncDistKub) {
  fs.writeFileSync(path.join(DIST_KUB_DIR, 'kub_index.json'), kubIndexStr, 'utf8');
}

console.log('-----------------------------------------------------------------');
console.log('✅ MASTER KLİNİK MONOGRAF (KESMESİZ) + ATC-2 KÜB ARŞİVİ ÜRETİLDİ:');
console.log(`📄 Master Monograf : ${(outputBuffer.length / (1024 * 1024)).toFixed(2)} MB ham / ${(gzippedBuffer.length / (1024 * 1024)).toFixed(2)} MB GZIP (${Object.keys(monographsByAtc).length} ATC)`);
console.log(`📚 KÜB ATC-2 (${shardKeys.length}) : ${kubAtcCount} ATC (${kubFullV2AtcCount} tam v2, ${archiveDocTotal} PDF) | ${(totalKubRaw / (1024 * 1024)).toFixed(2)} MB ham / ${(totalKubGzip / (1024 * 1024)).toFixed(2)} MB GZIP`);
console.log(`📦 Toplam Arşiv    : ${((outputBuffer.length + totalKubRaw) / (1024 * 1024)).toFixed(2)} MB ham / ${((gzippedBuffer.length + totalKubGzip) / (1024 * 1024)).toFixed(2)} MB GZIP`);
console.log('-----------------------------------------------------------------');
console.log('📈 FAZ 5 TAM METİN KLİNİK KAPSAMI:');
console.log(`  • Bölüm 4.5 > 1.600 krk (kesmesiz) : ${sec45Gt1600Count} ATC`);
console.log(`  • Bölüm 4.4 Özel Uyarılar (geri)   : ${sec44Count} ATC`);
console.log(`  • Bölüm 4.6 Gebelik/Laktasyon      : ${sec46Count} ATC`);
console.log(`  • Çoklu Rota Varyantlı ATC         : ${kubMultiRouteAtcCount} ATC`);
console.log(`  • Gahr (2022) Jenerik Farklı ATC   : ${kubGenericDiffAtcCount} ATC`);
console.log(`  • OCR Kurtarılan Taranmış PDF      : ${archiveOcrTotal} belge`);
console.log(`  • Besin / Hastalık / LiverTox / CYP: ${foodAtcCount} / ${diseaseAtcCount} / ${diliAtcCount} / ${cypAtcCount}`);
console.log('=================================================================');

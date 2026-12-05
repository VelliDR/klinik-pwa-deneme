import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import {
  ensureKubIndexReady,
  loadKubForAtc,
  resolveKubForRoute,
  clearKubShardMemoryCache
} from '../src/engines/kubShardEngine';
import { gunzipJson } from '../src/db/kubArchiveIndexedDB';
import {
  ensureMasterMonographsReady,
  convertMasterToClinicalMonograph,
  renderMonographCardHTML
} from '../src/monographEngine';
import { EBYS_ARTIFACT_REGEX } from '../src/schemas/pddiMonographSchema';

console.log('===================================================================');
console.log('📚 FAZ 5 TAM KESMESİZ KÜB ARŞİVİ & KALICI DEPOLAMA DOĞRULAMA TESTİ');
console.log('===================================================================');

// 1. kub_index.json bütünlüğü & SHA-256 parça doğrulaması
const idxPath = path.resolve(process.cwd(), 'public/data/kub/kub_index.json');
assert.ok(fs.existsSync(idxPath), 'public/data/kub/kub_index.json bulunmalı');
const idx = await ensureKubIndexReady();
assert.ok(idx && idx.schemaVersion >= 3 && idx.untruncated === true, 'kub_index.json v3 untruncated olmalı');
assert.ok(idx.totalAtcs >= 1200, `En az 1.200 ATC KÜB kapsanmalı (Bulunan: ${idx.totalAtcs})`);
assert.ok(idx.ocrRescuedDocuments >= 20, `En az 20 taranmış PDF OCR ile kurtarılmış olmalı (Bulunan: ${idx.ocrRescuedDocuments})`);
assert.ok(idx.multiRouteAtcs >= 50, `En az 50 ATC çoklu rota varyantına sahip olmalı (Bulunan: ${idx.multiRouteAtcs})`);

let verifiedShardCount = 0;
let totalSection44 = 0;
let totalSection46 = 0;
let totalSection51 = 0;
let totalUntruncated45 = 0;
let maxSec45Len = 0;

for (const [shardKey, meta] of Object.entries(idx.shards)) {
  const fp = path.resolve(process.cwd(), 'public/data/kub', meta.file);
  assert.ok(fs.existsSync(fp), `Shard dosyası eksik: ${meta.file}`);
  const gzBuf = fs.readFileSync(fp);
  const actualSha = crypto.createHash('sha256').update(gzBuf).digest('hex');
  assert.strictEqual(actualSha, meta.sha256, `SHA-256 uyuşmazlığı: ${shardKey}`);

  const parsed = await gunzipJson<Record<string, any>>(gzBuf);
  assert.strictEqual(Object.keys(parsed).length, meta.atcCount, `ATC sayısı uyuşmazlığı: ${shardKey}`);

  for (const [atc, rec] of Object.entries(parsed)) {
    const serialized = JSON.stringify(rec);
    assert.ok(!EBYS_ARTIFACT_REGEX.test(serialized), `EBYS artefaktı tespit edildi: ${atc}`);
    if (rec.uyr) totalSection44++;
    if (rec.geb) totalSection46++;
    if (rec.pd) totalSection51++;
    const etkLen = (rec.etk || '').length;
    if (etkLen > 1600) totalUntruncated45++;
    if (etkLen > maxSec45Len) maxSec45Len = etkLen;
    // Eski 1.600 karakter yapay kesme sınırı olmamalı (1595-1605 arasında "..." ile biten kesik kayıt olmamalı)
    assert.ok(
      !(etkLen >= 1595 && etkLen <= 1605 && String(rec.etk).endsWith('...')),
      `${atc}: Bölüm 4.5 eski 1.600 karakter kesmesi taşıyor!`
    );
  }
  verifiedShardCount++;
}

assert.strictEqual(verifiedShardCount, idx.shardCount, 'Tüm shardlar SHA-256 ile doğrulanmalı');
assert.ok(totalSection44 >= 1000, `Bölüm 4.4 >= 1.000 ATC olmalı (Bulunan: ${totalSection44})`);
assert.ok(totalSection46 >= 1000, `Bölüm 4.6 >= 1.000 ATC olmalı (Bulunan: ${totalSection46})`);
assert.ok(totalSection51 >= 1000, `Bölüm 5.1 >= 1.000 ATC olmalı (Bulunan: ${totalSection51})`);
assert.ok(totalUntruncated45 >= 600, `Bölüm 4.5 > 1.600 krk >= 600 ATC olmalı (Bulunan: ${totalUntruncated45})`);
assert.ok(maxSec45Len > 20000, `En uzun Bölüm 4.5 > 20.000 karakter olmalı (Bulunan: ${maxSec45Len})`);
console.log(`✓ ${verifiedShardCount} ATC-2 GZIP shard SHA-256 doğrulandı (${idx.totalAtcs} ATC, 4.4:${totalSection44}, 4.6:${totalSection46}, 5.1:${totalSection51}, 4.5>1600:${totalUntruncated45}, maks 4.5:${maxSec45Len} krk)`);

// 2. Gerçek ATC tam metin + çoklu rota + Gahr 2022 + modal HTML render doğrulaması
clearKubShardMemoryCache();
const warfarinKub = await loadKubForAtc('B01AA03');
assert.ok(warfarinKub && (warfarinKub.etk || '').length > 5000, `Varfarin (B01AA03) Bölüm 4.5 kesmesiz > 5.000 krk olmalı (Bulunan: ${warfarinKub?.etk?.length})`);
assert.ok(warfarinKub.uyr && warfarinKub.uyr.length > 500, 'Varfarin Bölüm 4.4 Özel Uyarılar bulunmalı');
assert.ok(warfarinKub.geb && warfarinKub.geb.length > 200, 'Varfarin Bölüm 4.6 Gebelik bulunmalı');

const master = await ensureMasterMonographsReady();
assert.ok(Object.keys(master).length === 1794, 'Master monograflar .json.gz üzerinden yüklenmeli (1.794 ATC)');
const warfMono = convertMasterToClinicalMonograph(master['B01AA03'], 'COUMADIN 5 MG TABLET');
const warfHtml = renderMonographCardHTML(warfMono, 'COUMADIN 5 MG TABLET', {
  master: master['B01AA03'],
  kub: warfarinKub,
  isCoreMonograph: false
});
assert.ok(warfHtml.includes('id="input-mono-kub-search"'), 'Tam KÜB canlı arama çubuğu render edilmeli');
assert.ok(warfHtml.includes('Bölüm 4.4'), 'Bölüm 4.4 Özel Uyarılar render edilmeli');
assert.ok(warfHtml.includes('Bölüm 4.6'), 'Bölüm 4.6 Gebelik/Laktasyon render edilmeli');
assert.ok(warfHtml.includes('Bölüm 5.1'), 'Bölüm 5.1 Farmakodinamik render edilmeli');
console.log(`✓ Varfarin tam KÜB (4.5=${warfarinKub.etk!.length} krk), canlı arama ve 20-bölüm modal render doğrulandı`);

// 3. Çoklu rota değiştirici testi (ör. N05BA01 veya routes içeren ilk ATC)
const multiRouteSampleAtc = Object.keys(idx.atcToShard).find(atc => {
  const sk = idx.atcToShard[atc];
  const fp = path.resolve(process.cwd(), 'public/data/kub', idx.shards[sk].file);
  const shard = JSON.parse(zlib.gunzipSync(fs.readFileSync(fp)).toString('utf8'));
  return Boolean(shard[atc]?.routes && Object.keys(shard[atc].routes).length > 0);
});
assert.ok(multiRouteSampleAtc, 'En az 1 çoklu rota KÜB örneği bulunmalı');
const multiKub = await loadKubForAtc(multiRouteSampleAtc!);
assert.ok(multiKub && multiKub.routes);
const altRoute = Object.keys(multiKub.routes!)[0];
const switched = resolveKubForRoute(multiKub, altRoute);
assert.strictEqual(switched.activeRoute, altRoute, 'resolveKubForRoute istenen alternatif rotaya geçmeli');
assert.ok(switched.availableRoutes.length >= 2, 'En az 2 uygulama yolu listelenmeli');
console.log(`✓ Çoklu rota KÜB değiştirici doğrulandı (${multiRouteSampleAtc}: ${switched.availableRoutes.join(' <-> ')})`);

// 4. Eski 14 ATC-1 kesilmiş dosyanın temizlendiğini doğrula
const legacyFiles = fs.readdirSync(path.resolve(process.cwd(), 'public/data/kub')).filter(f => /^kub_[A-Z]\.json$/.test(f));
assert.strictEqual(legacyFiles.length, 0, 'Eski kesilmiş ATC-1 kub_{HARF}.json dosyaları temizlenmiş olmalı');
console.log('✓ Eski 14 kesilmiş ATC-1 KÜB dosyası temizlendi');
console.log('\n🎉 FAZ 5 TAM KESMESİZ KÜB ARŞİVİ TESTLERİ %100 YEŞİL! 🎉\n');

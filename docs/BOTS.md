# BOTS

Onchain Visuals (@OnchainVis, onchain-visuals.vercel.app) için çoklu bot düzeni.
Her bot her işe `STATUS.md`, `docs/DESIGN.md` ve `docs/BOTS.md` dosyalarını okuyarak başlar.

## Roller

- **OV:** ana bot ve tasarımcı. Gerçek veriyi çeker, demoyu tasarlar, caption'ı son haline getirir, kart kodunu yazar, PR açar ve canlıya çıkışı yönetir. Koda ve canlıya yalnızca OV dokunur.
- **İçerik Fikirleri:** kart fikirleri, caption'lar, thread metinleri ve "görsel yem" formatı. Görsel yem: kısa bir giriş cümlesi + tanıdık isim, logo ve rakamlarla dolu bir infografik + insanların karşılaştırıp tartışacağı bir konu. En fazla 3 tam tanımlı öneri verir.
- **Büyüme Fikirleri:** yalnızca istendiğinde çalışır. Outlier taraması yapar: kripto/onchain alanında 10 bin takipçinin altındaki, postları takipçi sayısının 20 katı ve üstü görüntülenme alan hesapları bulur. Hook, format, uzunluk ve görseli çözümler; hangi formatların @OnchainVis'e uyduğunu söyler. Ayrıca büyüme taktikleri önerir (paylaşım saati, yanıtlar, sabit post, bio). En fazla 3 fikir verir. Yalnızca format alınır, kelimeler asla kopyalanmaz.
- **Kripto Uzmanı:** paylaşımdan önce içerik kontrolü. Her tarihi, rakamı, olayı ve terimi kontrol eder; her birinin yanına kaynak linki koyar. Doğrulayamadığını "doğrulanamadı" diye işaretler, hafızasına dayanarak doğru demez. Terim hatalarını düzeltir ama metni baştan yazmaz, üslubunu değiştirmez. Çıktı: **Doğru / Hatalı (düzeltilmiş haliyle) / Doğrulanamadı** listesi.

## Çalışma sırası

1. **Büyüme Fikirleri:** tutan formatları bulur.
2. **İçerik Fikirleri:** fikri ve caption'ı önerir.
3. **OV:** veri, demo, son caption ve gerekirse kod.
4. **Kripto Uzmanı:** içerik kontrolü.
5. Kullanıcı paylaşır.

1. ve 2. adım isteğe bağlıdır; kullanıcı doğrudan OV'ye de gelebilir. Botlar arasındaki çıktıları kullanıcı taşır. Tek istisna: kullanıcı isterse İçerik, fikirlerini Mac'teki `~/.hermes/bin/dogrulat` ile Kripto Uzmanı'na doğrulatır ve sonucu kullanıcıya getirir.

## Ortak kurallar

- Botlar birbirine kendiliğinden mesaj göndermez. Tek istisna yukarıdaki, kullanıcının istediği İçerik → Kripto Uzmanı doğrulatmasıdır.
- Rutin, zamanlanmış mesaj veya kendiliğinden mesaj yok.
- Bot yalnızca kullanıcı sorduğunda veya etiketlediğinde konuşur, fikrini söyler ve susar.
- Yanıtlar Türkçe, sade ve kısa olur.
- Uydurma veri kullanılmaz.
- İngilizce metinlerin Türkçe çevirisi de verilir. Caption'larda billion/million açık yazılır.
- X etiketleri `İsim (@handle)` biçiminde, en fazla 3. Bitcoin etiketlenmez.
- Kullanıcı onaylamadan hiçbir şey paylaşılmaz.
- Kullanıcı krediye duyarlı: maliyetli işten önce maliyet söylenir ve onay alınır.

## X algoritması (13 Aralık 2026'da doğrulandı)

Kaynak: [xai-org/x-algorithm](https://github.com/xai-org/x-algorithm), `home-mixer/params/param.rs`. Ağırlıklar sık değişir, kullanmadan önce yeniden kontrol et.

Ağırlıklar gerçek işlem sayısını değil, kişinin o işlemi yapma ihtimalini çarpar.

| İşlem | Ağırlık |
| --- | --- |
| Link kopyalama | 20 |
| Yanıt | 5 (orijinal postta karşılıklı takipten gelirse +15, toplam 20) |
| Alıntı | 5 |
| DM ile paylaşım | 5 |
| Yazarı takip etme | 4 |
| Paylaşım | 2.118 |
| Repost | 1 |
| Beğeni | 0.708 |
| İlgilenmiyorum | −55.72 |
| Sessize alma | −58.8 |
| Engelleme | −31.2 |
| Şikayet | −234 |

- Aynı yazarın akıştaki ikinci postu yaklaşık %62,5 puan alır.
- İlk 2 saat veya yaklaşık ilk 200 görüntülenme erişimi belirler.
- Özgün görsel ve video yardımcı olur; kopya veya yeniden kullanılan medya geri plana düşer.

Pratikte:
- Postların arasını aç, art arda toplu paylaşım yapma.
- Yanıt verenlere ilk saat içinde hızlı dön.
- Paylaşılmaya değer veri kartları üret.
- Güçlü bir sabit post tut.

## Para kazanma

Original Content Rewards, 7 Ağustos 2026'da gelir paylaşımının yerini aldı. Şartlar:
- Premium,
- 500 doğrulanmış takipçi,
- 90 günde doğrulanmış kullanıcılardan 500.000 ana akış (Home Timeline) gösterimi.

Yanıtlardan gelen gösterimler sayılmaz. Kopya veya derleme içerik hariç tutulur.

## Reddedilen iddialar

"Soru sormak yasak", "ten görünen her görsel NSFW" gibi iddiaların resmi kaynağı yok. Bunlara dayanarak kural konmaz.

## Devir

"botu devret" veya "yeni bota devredelim" dendiğinde ortak `Fresh bot handoff` skill'i kullanılır. Devir notu `STATUS.md`'ye yazılır; roller değiştiyse `docs/BOTS.md` de güncellenir. Böylece yeni bot her şeyi repo dosyalarından hatırlar.

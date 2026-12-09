# Mikro V16 veri modeli incelemesi — Üretim Yönetimi

Kaynak: [Mikro V16 veritabanı yapı dizini](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/index.htm). Bu belge, kaynak sayfadaki tablo ve alan adlarının **seçilmiş bir eşlemesidir**; Mikro'nun SQL Server şemasını veya işletme kurallarını birebir kopyalama planı değildir. Proje PostgreSQL/Drizzle kullanır. Kaynakta `Float` olan miktar ve tutarlar burada `numeric` olarak düşünülmelidir; Mikro'nun `Tinyint` kodları doğrudan uygulama enumlarına aktarılmamalıdır. Mikro veritabanına bağlanma veya veri içe aktarma bu çalışmanın kapsamında değildir.

## Mevcut durum ve ilk aşama seçimi

| Menü / amaç | Mikro V16 tablosu ve işe yarayan alan kodları | Projedeki karşılık | Karar |
| --- | --- | --- | --- |
| Stok kartı | [STOKLAR](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/stoklar.htm): `sto_kod`, `sto_isim`, `sto_cins` (ilk madde/yarı mamul/mamul vb.), `sto_birim1_ad`, `sto_detay_takip` (parti/seri takibi) | `stock_cards`: kod, ad, ana birim, koli adedi ve fiyatlar var | **İlk aşama:** karta ürün türü ve isteğe bağlı takip türü ekle; mevcut kod ve koli kapasitesini koru. Mikro'nun tüm stok türlerini zorunlu alan yapma. |
| Grup kodları | [STOK_ANA_GRUPLARI](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/stok_ana_gruplari.htm), [STOK_ALT_GRUPLARI](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/stok_alt_gruplari.htm) | `stock_groups` ve karttaki beş grup bağlantısı | **Koru:** mevcut beş seviye kullanıcı ihtiyacını karşılıyor; Mikro'nun iki seviyeli tasarımına indirme. |
| Depolar | [DEPOLAR](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/depolar.htm): `dep_no`, `dep_adi`, `dep_tipi`, `dep_hareket_tipi` | `warehouses`: kod, ad, adres, tür | **İlk aşama:** hareket izni (giriş/çıkış/kapalı) ihtiyacını ayrı ve açık bir kural olarak değerlendir; mevcut depo türlerini değiştirme. |
| Stok–depo ayarları | [STOK_DEPO_DETAYLARI](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/stok_depo_detaylari.htm): `sdp_depo_kod`, `sdp_depo_no`, `sdp_min_stok`, `sdp_sip_stok`, `sdp_max_stok`, `sdp_yerkodu` | Henüz yok; stok kartında genel minimum miktar var | **İlk aşama önerisi:** `stock_warehouse_settings` (owner, kart, depo, minimum, sipariş noktası, maksimum, raf/yer). Bu tablo **mevcut stok bakiyesi değildir**. |
| Stok hareketi | [STOK_HAREKETLERI](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/stok_hareketleri.htm): `sth_tarih`, `sth_tip` (giriş/çıkış/transfer), `sth_cins`, `sth_stok_kod`, evrak seri/sıra | Henüz yok | **Sonraki aşama:** değişmez `stock_movements` hareket defteri; kart, kaynak/hedef depo, miktar, neden, belge ve zaman. Bakiye yalnızca kaydedilmiş hareketlerden türetilir. İş emri veya koli üretimi otomatik stok düşmez. |
| Sayım | [SAYIM_SONUCLARI](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/sayim_sonuclari.htm): `sym_tarihi`, `sym_depono`, `sym_Stokkodu`, `sym_miktar1` | Henüz yok | **Sonraki aşama:** `inventory_counts` ve `inventory_count_lines`; sayım, onay ve fark hareketi ayrı işlemler olmalı. |
| Reçete | [URUN_RECETELERI](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/urun_receteleri.htm): `rec_anakod`, `rec_anamiktar`, `rec_tuketim_kod`, `rec_tuketim_miktar`, `rec_tuketim_birim`, `rec_depono` | `recipes`, `recipe_components` ve `recipe_operations` var | **Koru/geliştir:** başlık ve bileşen ayrımı doğru; mevcut reçete kayıtlarını taşıyıp silme. Depoya özel tüketim kuralı ancak operasyon ihtiyacı kesinleşirse eklenmeli. |
| Operasyon reçetesi | [OPERASYON_RECETELERI](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/operasyon_receteleri.htm): `opr_operasyon_kodu`, `opr_tuketim_kodu`, `opr_tuketim_miktari`, `opr_hesap_tipi` | `recipe_operations` (sıra, istasyon, hazırlık/çalışma süresi) | **Koru:** Mikro alanlarını yalnızca anlamlı olan süreçlerde eşleştir; genel muhasebe ve kapasite alanlarını şimdilik alma. |
| İş emri | [ISEMIRLERI](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/isemirleri.htm): `is_Kod`, `is_Ismi`, `is_BaslangicTarihi`, `is_KapanisTarihi`, sipariş seri/sıra referansı | `work_orders`, `work_order_operations`, `work_order_cartons` ve durum geçmişi var | **Koru:** UUID bağlantıları, sipariş ve kart ilişkisi, koli planı. Mikro'nun muhasebe kodlarını bu modüle aktarma. |
| Sipariş | [SIPARISLER](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/siparisler.htm): `sip_tarih`, `sip_teslim_tarih`, `sip_stok_kod`, `sip_miktar`, `sip_teslim_miktar`, `sip_durumu` | `orders` bugün tek ürün/miktar tutuyor | **Daha sonra:** çok satırlı sipariş gerekecekse `order_lines`; mevcut `orders` satırlarını kayıpsız taşıma planı olmadan zorunlu alana veya çok-satırlı modele dönüştürme. |
| Planlama / MRP | [URETIM_MALZEME_PLANLAMA](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/uretim_malzeme_planlama.htm): `upl_uretim_tuket`, `upl_kodu`, `upl_miktar`, `upl_uret_miktar` | Henüz canlı MRP yok | **Beklet:** plan koşulları ve stok bakiyeleri doğrulanmadan hesaplama/rezervasyon açılmamalı. |
| Cari ve fatura | [CARI_HESAPLAR](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/cari_hesaplar.htm): `cari_kod`, `cari_unvan1`; [CARI_HESAP_HAREKETLERI](https://www.mikroelterminali.com/databasehelp/library/Diger/DBYapisi_V16/Tablolar/cari_hesap_hareketleri.htm): `cha_kod`, `cha_tip`, `cha_tarihi`, evrak seri/sıra | Menüler henüz veri modeline bağlı değil | **Daha sonra:** `counterparties`, `invoices`/`invoice_lines` ve cari hareket defteri ayrı kavramlar. Mikro evrak tür kodlarını fatura modeli olarak tek başına kullanma. |

## Projeye uygun ilk şema ekleri

```text
stock_cards              [mevcut] + product_kind?, tracking_mode? [uygulandı]
warehouses               [mevcut] + movement_policy? (ihtiyaç onaylanırsa, uygulanmadı)
stock_warehouse_settings [yeni, uygulandı] id, owner_id, stock_card_id, warehouse_id,
                                   minimum_quantity, reorder_quantity?,
                                   maximum_quantity?, location_code?,
                                   created_at, updated_at
```

- `stock_warehouse_settings` için `(owner_id, stock_card_id, warehouse_id)` tekil olmalı; miktarlar negatif olamaz ve varsa `minimum <= maximum` koşulu sağlanmalı. Kart ve depo aynı sahibin kayıtları olmalı.
- Genel `stock_cards.minimum_quantity` korunmalı; depo bazlı minimum eklenirse öncelik kuralı açıkça belirlenmeli (öneri: depo ayarı varsa o, yoksa kart minimumu). Mevcut kaydı bozacak zorunlu backfill yapılmamalı.
- `product_kind` için proje ihtiyacına göre `raw_material`, `semi_finished`, `finished` ve gerekirse `consumable` gibi açık uygulama değerleri kullanılmalı. Bunlar Mikro `sto_cins` sayılarıyla aynı şey değildir.
- Mikro ile gelecekte gerçek senkronizasyon istenirse uygulama kimlikleri ile Mikro kodlarını ayıran bir **eşleme katmanı** kurulmalı; `sto_kod` proje UUID'si yerine geçmemeli. Şu an bağlantı veya lisans/şema sürümü varsayılmıyor.

## Uygulama sırası ve güvenlik sınırı

1. **Sahiplik ilişkilerinin yayın engeli:** İlk yayın gerekli benzersiz indeksleri üretime taşıdı. Bileşik sahiplik FK'leri geliştirmeye geri konduğunda Publish farkı önce bu indeksleri silmek istedi; güvenli olmayan fark uygulanmadı. Onaylanan çözümde ilgili bağlantılar kimlik FK'sine çevrildi; aynı sahibin kaydı olma koşulu bütün API yazma yollarında doğrulanıyor. Kimlik FK'si bu koşulu veritabanında tek başına garanti etmez. Geliştirme şeması güncellendi ve ilk aşama için Publish farkında indeks/tablo/kolon silme yok; üretim veritabanına doğrudan müdahale edilmedi.
2. Stok kartı türü/takibi ve depo eşiği için Drizzle şeması, API sözleşmesi ve giriş ekranları birlikte güncellendi. Depo eşikleri stok bakiyesi değildir. Diğer tablo genişletmeleri bağımlılık sırasıyla ayrı aşamalarda ele alınmalı.
3. Hareket defteri, sayım, cari/fatura ve MRP ayrı iş akışları olarak ele alınmalı. Reçete veya koli kaydı kendiliğinden stok hareketi ya da muhasebe fişi üretmemeli.

Bu sayfadaki bilgiler V16 dokümantasyonundan seçilmiştir; yazılımın kullanımdaki sürümü veya gerçek Mikro entegrasyon şeması doğrulanmadan alanları birebir senkronizasyon sözleşmesi olarak kabul etmeyin.
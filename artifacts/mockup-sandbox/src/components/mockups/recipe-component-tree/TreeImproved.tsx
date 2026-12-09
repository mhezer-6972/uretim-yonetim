import "./_group.css";
import { useMemo, useState, type CSSProperties } from "react";
import { Boxes, ChevronDown, ChevronRight, CircleHelp, Layers3, Minus, Plus, RotateCcw } from "lucide-react";

type TreeRow = {
  id: string;
  parentRecipeId: string;
  depth: number;
  kind: "material" | "subassembly";
  materialName: string | null;
  childRecipeProductName: string | null;
  childRecipeCode: string | null;
  parentRecipeCode: string;
  quantityPerParentBatch: number;
  unit: string;
  parentBaseQuantity: number;
};

const rootCode = "TST-REC-YRM-0001";
const rows: TreeRow[] = [
  { id: "c-01", parentRecipeId: "recipe-root", depth: 0, kind: "subassembly", materialName: null, childRecipeProductName: "TEST Yarı Mamul 0002", childRecipeCode: "TST-REC-YRM-0002", parentRecipeCode: rootCode, quantityPerParentBatch: 1, unit: "ADET", parentBaseQuantity: 1 },
  { id: "c-11", parentRecipeId: "recipe-0002", depth: 1, kind: "material", materialName: "TEST İlk Madde ve Malzeme 0001", childRecipeProductName: null, childRecipeCode: null, parentRecipeCode: "TST-REC-YRM-0002", quantityPerParentBatch: 2, unit: "ADET", parentBaseQuantity: 1 },
  { id: "c-12", parentRecipeId: "recipe-0002", depth: 1, kind: "material", materialName: "TEST İlk Madde ve Malzeme 0002", childRecipeProductName: null, childRecipeCode: null, parentRecipeCode: "TST-REC-YRM-0002", quantityPerParentBatch: 0.5, unit: "KG", parentBaseQuantity: 1 },
  { id: "c-13", parentRecipeId: "recipe-0002", depth: 1, kind: "subassembly", materialName: null, childRecipeProductName: "TEST Yarı Mamul 0003", childRecipeCode: "TST-REC-YRM-0003", parentRecipeCode: "TST-REC-YRM-0002", quantityPerParentBatch: 2, unit: "ADET", parentBaseQuantity: 1 },
  { id: "c-21", parentRecipeId: "recipe-0003", depth: 2, kind: "material", materialName: "TEST İlk Madde ve Malzeme 0003", childRecipeProductName: null, childRecipeCode: null, parentRecipeCode: "TST-REC-YRM-0003", quantityPerParentBatch: 2, unit: "ADET", parentBaseQuantity: 2 },
  { id: "c-22", parentRecipeId: "recipe-0003", depth: 2, kind: "material", materialName: "TEST İlk Madde ve Malzeme 0004", childRecipeProductName: null, childRecipeCode: null, parentRecipeCode: "TST-REC-YRM-0003", quantityPerParentBatch: 4, unit: "ADET", parentBaseQuantity: 2 },
  { id: "c-02", parentRecipeId: "recipe-root", depth: 0, kind: "subassembly", materialName: null, childRecipeProductName: "TEST Yarı Mamul 0004", childRecipeCode: "TST-REC-YRM-0004", parentRecipeCode: rootCode, quantityPerParentBatch: 2, unit: "ADET", parentBaseQuantity: 1 },
  { id: "c-31", parentRecipeId: "recipe-0004", depth: 1, kind: "material", materialName: "TEST İlk Madde ve Malzeme 0005", childRecipeProductName: null, childRecipeCode: null, parentRecipeCode: "TST-REC-YRM-0004", quantityPerParentBatch: 1, unit: "ADET", parentBaseQuantity: 2 },
  { id: "c-32", parentRecipeId: "recipe-0004", depth: 1, kind: "material", materialName: "TEST İlk Madde ve Malzeme 0006", childRecipeProductName: null, childRecipeCode: null, parentRecipeCode: "TST-REC-YRM-0004", quantityPerParentBatch: 1, unit: "ADET", parentBaseQuantity: 2 },
  { id: "c-03", parentRecipeId: "recipe-root", depth: 0, kind: "material", materialName: "TEST İlk Madde ve Malzeme 0007", childRecipeProductName: null, childRecipeCode: null, parentRecipeCode: rootCode, quantityPerParentBatch: 4, unit: "ADET", parentBaseQuantity: 1 },
  { id: "c-04", parentRecipeId: "recipe-root", depth: 0, kind: "material", materialName: "TEST İlk Madde ve Malzeme 0008", childRecipeProductName: null, childRecipeCode: null, parentRecipeCode: rootCode, quantityPerParentBatch: 0.18, unit: "KG", parentBaseQuantity: 1 },
];

const fmt = (value: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 }).format(value);
const expandableIds = rows.filter((row) => row.kind === "subassembly").map((row) => row.id);

export function TreeImproved() {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(expandableIds));
  const visibleRows = useMemo(() => {
    const result: TreeRow[] = [];
    let hiddenBelowDepth: number | null = null;
    for (const row of rows) {
      if (hiddenBelowDepth !== null && row.depth > hiddenBelowDepth) continue;
      hiddenBelowDepth = null;
      result.push(row);
      if (row.kind === "subassembly" && !expanded.has(row.id)) hiddenBelowDepth = row.depth;
    }
    return result;
  }, [expanded]);
  const allExpanded = expandableIds.every((id) => expanded.has(id));

  const toggle = (id: string) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <main className="rct-page">
      <div className="rct-shell">
        <header className="rct-topline">
          <div className="rct-brandmark" aria-hidden="true"><Boxes size={19} strokeWidth={1.8} /></div>
          <div>
            <p className="rct-eyebrow">ÜRETİM YÖNETİMİ <span>/</span> REÇETELER</p>
            <h1>Reçete bileşen ağacı</h1>
          </div>
          <div className="rct-demo-tag"><span /> ÖRNEK VERİ</div>
        </header>

        <section className="rct-product" aria-label="Üst reçete bilgisi">
          <div className="rct-product-copy">
            <div className="rct-product-heading">
              <span className="rct-product-icon"><Layers3 size={17} /></span>
              <div>
                <p className="rct-kicker">MAMUL REÇETESİ</p>
                  <h2>TEST Yarı Mamul 0001</h2>
              </div>
            </div>
            <p className="rct-product-code">Ürün: TEST Yarı Mamul 0001 <span>·</span> Reçete: {rootCode}</p>
          </div>
          <div className="rct-base">
            <span>ÜST REÇETE BAZI</span>
            <strong>1 <small>ADET</small></strong>
            <em>Her miktar bu partinin içindir</em>
          </div>
        </section>

        <section className="rct-card" aria-labelledby="tree-title">
          <div className="rct-card-head">
            <div>
              <div className="rct-title-line"><h2 id="tree-title">Bileşenler</h2><span className="rct-count">{rows.length} satır</span></div>
              <p className="rct-card-subtitle">Alt reçeteler açıldıkça kendi parti bazlarıyla görüntülenir.</p>
            </div>
            <button
              type="button"
              className="rct-expand-all"
              onClick={() => setExpanded(allExpanded ? new Set() : new Set(expandableIds))}
              aria-label={allExpanded ? "Tüm alt reçeteleri daralt" : "Tüm alt reçeteleri genişlet"}
            >
              {allExpanded ? <Minus size={14} /> : <Plus size={14} />}
              {allExpanded ? "Tümünü daralt" : "Tümünü genişlet"}
            </button>
          </div>

          <div className="rct-column-head" aria-hidden="true">
            <span>BİLEŞEN / ALT REÇETE</span><span>MİKTAR VE PARTİ BAZI</span>
          </div>
          <div className="rct-tree" role="list" aria-label="Reçete bileşenleri">
            {visibleRows.map((item) => {
              const isAssembly = item.kind === "subassembly";
              const isOpen = expanded.has(item.id);
              const name = isAssembly ? item.childRecipeProductName : item.materialName;
              return (
                <div className={`rct-row ${isAssembly ? "is-assembly" : "is-material"}`} key={`${item.parentRecipeId}-${item.id}`} role="listitem">
                  <div className="rct-row-main">
                    <div className="rct-indent" style={{ "--depth": item.depth } as CSSProperties} aria-hidden="true">
                      {Array.from({ length: item.depth }, (_, index) => <i className="rct-guide" key={index} />)}
                      <i className="rct-elbow" />
                    </div>
                    {isAssembly ? (
                      <button type="button" className="rct-toggle" onClick={() => toggle(item.id)} aria-label={`${name} alt reçetesini ${isOpen ? "daralt" : "genişlet"}`} aria-expanded={isOpen}>
                        {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </button>
                    ) : <span className="rct-material-mark" aria-hidden="true" />}
                    <div className="rct-name-block">
                      <span className="rct-name">{name}</span>
                      <span className={`rct-kind ${isAssembly ? "kind-assembly" : "kind-material"}`}>{isAssembly ? "ALT REÇETE" : "MALZEME"}</span>
                    </div>
                  </div>
                  <div className="rct-row-quantity">
                    {isAssembly && <span className="rct-code">{item.childRecipeCode}</span>}
                    <strong>{fmt(item.quantityPerParentBatch)} <small>{item.unit}</small></strong>
                    <span className="rct-basis">/ {fmt(item.parentBaseQuantity)} parti baz miktarı</span>
                    <span className="rct-parent">({item.parentRecipeCode})</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rct-legend">
            <span className="rct-legend-symbol"><ChevronDown size={13} /></span>
            <span>Alt reçete</span>
            <span className="rct-legend-dot" />
            <span>Malzeme</span>
            <span className="rct-visible-count">{visibleRows.length} / {rows.length} görünür</span>
          </div>
        </section>

        <aside className="rct-note">
          <span className="rct-note-icon"><CircleHelp size={16} /></span>
          <p><strong>Miktarları doğru okuyun.</strong> Her satır, yanında yazan üst reçetenin bir baz partisi için gereken miktarı gösterir. Bu değerler stok bakiyesi veya maliyet değildir; stok hareketi oluşturmaz.</p>
        </aside>
        <footer className="rct-footer">
          <span>Reçete ağacı görünümü</span>
          <span><RotateCcw size={12} /> Örnek üretim verisi · salt okunur</span>
        </footer>
      </div>
    </main>
  );
}

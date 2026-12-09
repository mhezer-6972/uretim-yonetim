import "./_group.css";
import { Boxes, ChevronRight } from "lucide-react";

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

const rows: TreeRow[] = [
  {
    id: "component-1",
    parentRecipeId: "recipe-root",
    depth: 0,
    kind: "subassembly",
    materialName: null,
    childRecipeProductName: "TEST Yarı Mamul 0002",
    childRecipeCode: "TST-REC-YRM-0002",
    parentRecipeCode: "TST-REC-YRM-0001",
    quantityPerParentBatch: 1,
    unit: "ADET",
    parentBaseQuantity: 1,
  },
  {
    id: "component-2",
    parentRecipeId: "recipe-root",
    depth: 0,
    kind: "subassembly",
    materialName: null,
    childRecipeProductName: "TEST Yarı Mamul 0003",
    childRecipeCode: "TST-REC-YRM-0003",
    parentRecipeCode: "TST-REC-YRM-0001",
    quantityPerParentBatch: 2,
    unit: "ADET",
    parentBaseQuantity: 1,
  },
];

const fmt = (value: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 }).format(value);

export function Current() {
  return (
    <main className="min-h-screen bg-[#f3f6fa] p-8 text-[#18324c]">
      <section className="mx-auto max-w-[900px] overflow-hidden rounded-lg border border-[#dfe7ec] bg-white shadow-sm">
        <header className="flex items-center gap-2 border-b border-[#e6ebef] p-4">
          <Boxes className="size-4 text-sky-600" />
          <h2 className="text-xs font-bold">Bileşen ağacı</h2>
        </header>
        <div className="divide-y divide-[#e6ebef]">
          {rows.map((item) => (
            <div
              key={`${item.parentRecipeId}-${item.id}`}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
              style={{ paddingLeft: `${16 + Math.min(item.depth, 8) * 20}px` }}
            >
              <div className="flex items-center gap-2">
                <ChevronRight className="size-3 text-sky-600" />
                <span className="font-medium">{item.kind === "material" ? item.materialName : item.childRecipeProductName}</span>
                <span className="text-[10px] text-slate-500">{item.kind === "subassembly" ? item.childRecipeCode : item.parentRecipeCode}</span>
              </div>
              <span className="text-slate-500">{fmt(item.quantityPerParentBatch)} {item.unit} / {fmt(item.parentBaseQuantity)} parti baz miktarı</span>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

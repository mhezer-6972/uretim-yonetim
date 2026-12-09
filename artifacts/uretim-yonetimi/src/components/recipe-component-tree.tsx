import { useMemo, useState, type CSSProperties } from 'react';
import { Boxes, ChevronDown, ChevronRight, CircleHelp, Minus, Plus } from 'lucide-react';
import type { RecipeTreeComponent } from '@workspace/api-client-react';
import { getExpandableRecipeComponentIds, getVisibleRecipeComponents } from '@/lib/recipe-component-tree';
import './recipe-component-tree.css';

type RecipeComponentTreeProps = {
  recipeId: string;
  rows: RecipeTreeComponent[];
};

const numberFormat = (value: number) =>
  new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(value);

export function RecipeComponentTree({ recipeId, rows }: RecipeComponentTreeProps) {
  const expandableIds = useMemo(() => getExpandableRecipeComponentIds(rows), [rows]);
  const expandableIdSet = useMemo(() => new Set(expandableIds), [expandableIds]);
  const [expansion, setExpansion] = useState<{ recipeId: string; ids: Set<string> } | null>(null);
  const expandedIds = expansion?.recipeId === recipeId ? expansion.ids : new Set(expandableIds);
  const allExpanded = expandableIds.length > 0 && expandableIds.every((id) => expandedIds.has(id));

  const visibleRows = useMemo(() => getVisibleRecipeComponents(rows, expandedIds), [rows, expandedIds]);

  const toggleOne = (id: string) => {
    const next = new Set(expandedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpansion({ recipeId, ids: next });
  };

  const toggleAll = () => {
    setExpansion({
      recipeId,
      ids: allExpanded ? new Set() : new Set(expandableIds),
    });
  };

  if (!rows.length) {
    return (
      <section className="recipe-tree-panel legacy-panel" data-testid="recipe-component-tree">
        <header className="recipe-tree-header">
          <div className="recipe-tree-heading">
            <Boxes aria-hidden="true" />
            <h2>Bileşen ağacı</h2>
            <span className="recipe-tree-count">0 bileşen</span>
          </div>
        </header>
        <p className="recipe-tree-empty">Ağaçta gösterilecek bileşen yok.</p>
      </section>
    );
  }

  const subassemblyCount = rows.filter((row) => row.kind === 'subassembly').length;
  const materialCount = rows.filter((row) => row.kind === 'material').length;

  return (
    <section className="recipe-tree-panel legacy-panel" data-testid="recipe-component-tree">
      <header className="recipe-tree-header">
        <div>
          <div className="recipe-tree-heading">
            <Boxes aria-hidden="true" />
            <h2>Bileşen ağacı</h2>
            <span className="recipe-tree-count">{rows.length} bileşen</span>
          </div>
          <p className="recipe-tree-subtitle">
            {subassemblyCount} alt reçete <span aria-hidden="true">·</span> {materialCount} malzeme
          </p>
        </div>
        <button
          type="button"
          className="recipe-tree-expand-all"
          onClick={toggleAll}
          disabled={!expandableIds.length}
          aria-label={allExpanded ? 'Tüm alt reçeteleri daralt' : 'Tüm alt reçeteleri genişlet'}
          data-testid="button-expand-all-recipe-components"
        >
          {allExpanded ? <Minus aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {allExpanded ? 'Tümünü daralt' : 'Tümünü genişlet'}
        </button>
      </header>

      <div className="recipe-tree-columns" aria-hidden="true">
        <span>Bileşen / alt reçete</span>
        <span>Miktar ve parti bazı</span>
      </div>

      <div className="recipe-tree-list" role="list" aria-label="Reçete bileşenleri">
        {visibleRows.map((item, index) => {
          const isSubassembly = item.kind === 'subassembly';
          const hasChildren = expandableIdSet.has(item.id);
          const isExpanded = expandedIds.has(item.id);
          const name = isSubassembly
            ? item.childRecipeProductName || 'Adı belirtilmemiş alt reçete'
            : item.materialName || 'Adı belirtilmemiş malzeme';
          const rowLabel = `${isSubassembly ? 'Alt reçete' : 'Malzeme'}: ${name}. ${numberFormat(item.quantityPerParentBatch)} ${item.unit}, ${numberFormat(item.parentBaseQuantity)} parti baz miktarı. Üst reçete ${item.parentRecipeCode}.`;

          return (
            <div
              key={`${item.parentRecipeId}-${item.id}`}
              className={`recipe-tree-row ${isSubassembly ? 'is-subassembly' : 'is-material'}`}
              role="listitem"
              aria-label={rowLabel}
              data-testid={`recipe-component-row-${item.id}`}
              style={{ '--recipe-tree-depth': Math.min(item.depth, 8) } as CSSProperties}
            >
              <div className="recipe-tree-main">
                <span className="recipe-tree-indent" aria-hidden="true">
                  {Array.from({ length: Math.min(item.depth, 8) }, (_, depth) => (
                    <i className="recipe-tree-guide" key={depth} />
                  ))}
                  <i className="recipe-tree-elbow" />
                </span>
                {hasChildren ? (
                  <button
                    type="button"
                    className="recipe-tree-toggle"
                    onClick={() => toggleOne(item.id)}
                    aria-label={`${name} alt reçetesini ${isExpanded ? 'daralt' : 'genişlet'}`}
                    aria-expanded={isExpanded}
                    data-testid={`button-toggle-recipe-subassembly-${item.id}`}
                  >
                    {isExpanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                  </button>
                ) : (
                  <span className={`recipe-tree-marker ${isSubassembly ? 'marker-subassembly' : ''}`} aria-hidden="true" />
                )}
                <div className="recipe-tree-name-block">
                  <span className="recipe-tree-name">{name}</span>
                  <span className={`recipe-tree-kind ${isSubassembly ? 'kind-subassembly' : 'kind-material'}`}>
                    {isSubassembly ? 'Alt reçete' : 'Malzeme'}
                  </span>
                </div>
              </div>
              <div className="recipe-tree-quantity">
                {isSubassembly && item.childRecipeCode ? (
                  <span className="recipe-tree-code">{item.childRecipeCode}</span>
                ) : null}
                <strong>{numberFormat(item.quantityPerParentBatch)} <small>{item.unit}</small></strong>
                <span className="recipe-tree-basis">/ {numberFormat(item.parentBaseQuantity)} parti baz miktarı</span>
                <span className="recipe-tree-parent">Üst reçete · {item.parentRecipeCode}</span>
              </div>
              <span className="sr-only">Ağaç sırası {index + 1}</span>
            </div>
          );
        })}
      </div>

      <footer className="recipe-tree-footer">
        <div className="recipe-tree-legend">
          <span className="legend-subassembly"><ChevronDown aria-hidden="true" /></span>
          <span>Alt reçete</span>
          <span className="legend-dot" aria-hidden="true" />
          <span>Malzeme</span>
        </div>
        <span className="recipe-tree-visible-count" aria-live="polite">
          {visibleRows.length} / {rows.length} satır görünür
        </span>
      </footer>

      <aside className="recipe-tree-note">
        <CircleHelp aria-hidden="true" />
        <p>
          <strong>Miktar bazını kontrol edin.</strong> Her satır, yanında yazan üst reçetenin bir baz partisi için gereken miktarı gösterir.
          Bu değer stok bakiyesi veya üretim maliyeti değildir; stok hareketi oluşturmaz.
        </p>
      </aside>
    </section>
  );
}

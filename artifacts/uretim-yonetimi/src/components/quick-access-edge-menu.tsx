import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Settings2 } from 'lucide-react';
import './quick-access-edge-menu.css';

type QuickAccessEdgeMenuProps = {
  ready: boolean;
  actionCount: number;
  onCustomize: () => void;
  children: ReactNode;
  testId: string;
};

function isInside(container: HTMLElement | null, target: EventTarget | null) {
  return Boolean(container && target instanceof Node && container.contains(target));
}

export function QuickAccessEdgeMenu({
  ready,
  actionCount,
  onCustomize,
  children,
  testId,
}: QuickAccessEdgeMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pointerActivation = useRef(false);
  const pointerType = useRef<PointerEvent['pointerType']>('mouse');
  const suppressNextFocusOpen = useRef(false);
  const panelId = useId();
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      suppressNextFocusOpen.current = true;
      triggerRef.current?.focus();
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!isInside(rootRef.current, event.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  return (
    <aside
      ref={rootRef}
      className="fvys-quick-access"
      aria-label="Hızlı erişim menüsü"
      data-testid={testId}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse' && !isInside(event.currentTarget, event.relatedTarget)) {
          setOpen(false);
        }
      }}
      onBlur={(event) => {
        if (!isInside(event.currentTarget, event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`fvys-quick-access__trigger${open ? ' is-open' : ''}`}
        aria-label={open ? 'Hızlı erişim menüsünü kapat' : 'Hızlı erişim menüsünü aç'}
        aria-expanded={open}
        aria-controls={panelId}
        onPointerDown={(event) => {
          pointerActivation.current = true;
          pointerType.current = event.pointerType;
        }}
        onFocus={() => {
          if (suppressNextFocusOpen.current) {
            suppressNextFocusOpen.current = false;
            return;
          }
          if (!pointerActivation.current) setOpen(true);
        }}
        onClick={(event) => {
          const activatedByPointer = pointerActivation.current;
          pointerActivation.current = false;
          if (!activatedByPointer || event.detail === 0 || pointerType.current === 'mouse') {
            setOpen(true);
          } else {
            setOpen((current) => !current);
          }
        }}
        data-testid={`${testId}-trigger`}
      >
        <span className="fvys-quick-access__rule" aria-hidden="true" />
        <span className="fvys-quick-access__trigger-label">Hızlı erişim</span>
        <span className="fvys-quick-access__count">{ready ? String(actionCount).padStart(2, '0') : '—'}</span>
      </button>

      <div
        id={panelId}
        className={`fvys-quick-access__flyout${open ? ' is-open' : ''}`}
        role="region"
        aria-labelledby={titleId}
        aria-hidden={!open}
        hidden={!open}
        onClickCapture={(event) => {
          if ((event.target as HTMLElement).closest('a')) setOpen(false);
        }}
        data-testid={`${testId}-flyout`}
      >
        <div className="fvys-quick-access__surface">
          <header className="fvys-quick-access__header">
            <div>
              <p>Hızlı erişim</p>
              <h2 id={titleId}>Sık kullanılanlar</h2>
            </div>
            <button
              type="button"
              className="fvys-quick-access__customize-top"
              onClick={onCustomize}
              disabled={!ready}
              aria-label="Hızlı erişimi özelleştir"
              title="Hızlı erişimi özelleştir"
              data-testid="button-customize-quick-access-top"
            >
              <Settings2 size={16} />
            </button>
          </header>
          <div className="fvys-quick-access__items">{children}</div>
        </div>
      </div>
    </aside>
  );
}

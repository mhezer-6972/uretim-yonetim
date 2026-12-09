import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowUpRight, Headset, MessageCircle, Send, X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useSubmitDemoRequest } from '@workspace/api-client-react';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from './ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import './support-contact-edge-menu.css';

const demoRequestSchema = z.object({
  name: z.string().trim().min(1, 'Ad soyad girin.').max(120),
  phone: z.string().trim().min(1, 'Telefon numaranızı girin.').max(40),
  email: z.string().trim().email('Geçerli bir e-posta adresi girin.').max(254),
  message: z.string().trim().min(1, 'Mesajınızı yazın.').max(2000),
  website: z.string().max(200).optional(),
});

export type DemoRequest = z.infer<typeof demoRequestSchema>;

export type SupportContactEdgeMenuProps = {
  whatsappUrl: string;
  /** Opening edge can be selected when the host shell confirms its layout. */
  edge?: 'left' | 'right';
};

export function SupportContactEdgeMenu({
  whatsappUrl,
  edge = 'right',
}: SupportContactEdgeMenuProps) {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pointerActivation = useRef(false);
  const suppressNextFocusOpen = useRef(false);
  const submitDemoRequest = useSubmitDemoRequest();
  const form = useForm<DemoRequest>({
    resolver: zodResolver(demoRequestSchema),
    defaultValues: { name: '', phone: '', email: '', message: '', website: '' },
  });
  const panelId = useId();
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        suppressNextFocusOpen.current = true;
        triggerRef.current?.focus();
      }
    };
    const handlePointerDown = (event: globalThis.PointerEvent) => {
      if (rootRef.current && event.target instanceof Node && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [open]);

  const handleSubmit = async (request: DemoRequest) => {
    if (submitting) return;

    setSubmitting(true);
    setSubmitError('');
    setSubmitSuccess(false);
    try {
      await submitDemoRequest.mutateAsync({ data: request });
      form.reset();
      setSubmitSuccess(true);
    } catch {
      setSubmitError('Talebiniz iletilemedi. Lütfen tekrar deneyin.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePointerEnter = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse') setOpen(true);
  };
  const handlePointerLeave = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'mouse') return;
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && rootRef.current?.contains(nextTarget)) return;
    if (rootRef.current?.contains(document.activeElement)) return;
    setOpen(false);
  };

  return (
    <aside
      ref={rootRef}
      className={`fvys-support fvys-support--${edge}`}
      aria-label="Destek ve iletişim"
      data-testid="support-contact-edge-menu"
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) setOpen(false);
      }}
    >
      <section
        id={panelId}
        className="fvys-support__panel"
        aria-labelledby={titleId}
        aria-hidden={!open}
        hidden={!open}
        data-testid="support-contact-panel"
      >
        <header className="fvys-support__header">
          <div className="fvys-support__mark" aria-hidden="true"><Headset size={17} strokeWidth={1.8} /></div>
          <div className="fvys-support__heading">
            <span className="fvys-support__eyebrow">FVYS · İLETİŞİM</span>
            <h2 id={titleId}>Size nasıl yardımcı olabiliriz?</h2>
          </div>
          <button
            type="button"
            className="fvys-support__close"
            onClick={() => {
              setOpen(false);
              suppressNextFocusOpen.current = true;
              triggerRef.current?.focus();
            }}
            aria-label="İletişim panelini kapat"
            data-testid="button-close-support-contact"
          >
            <X size={16} />
          </button>
        </header>

        <a
          className="fvys-support__whatsapp"
          href={whatsappUrl}
          target="_blank"
          rel="noreferrer"
          data-testid="link-support-whatsapp"
        >
          <span className="fvys-support__whatsapp-icon" aria-hidden="true"><MessageCircle size={18} /></span>
          <span className="fvys-support__whatsapp-copy">
            <strong>WhatsApp üzerinden iletişim</strong>
            <small>Ekibimize doğrudan yazın</small>
          </span>
          <ArrowUpRight size={15} aria-hidden="true" />
        </a>

        <div className="fvys-support__divider"><span>veya demo talebi bırakın</span></div>

        <Form {...form}>
          <form className="fvys-support__form" onSubmit={form.handleSubmit(handleSubmit)} data-testid="form-support-demo">
            <input
              {...form.register('website')}
              type="text"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="sr-only"
              data-testid="input-support-website"
            />
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem className="fvys-support__field space-y-0">
                <FormLabel>Ad soyad</FormLabel>
                <FormControl><Input {...field} autoComplete="name" maxLength={120} data-testid="input-support-name" /></FormControl>
                <FormMessage className="fvys-support__validation-error" />
              </FormItem>
            )} />
            <div className="fvys-support__field-row">
              <FormField control={form.control} name="phone" render={({ field }) => (
                <FormItem className="fvys-support__field space-y-0">
                  <FormLabel>Telefon</FormLabel>
                  <FormControl><Input {...field} type="tel" autoComplete="tel" maxLength={40} data-testid="input-support-phone" /></FormControl>
                  <FormMessage className="fvys-support__validation-error" />
                </FormItem>
              )} />
              <FormField control={form.control} name="email" render={({ field }) => (
                <FormItem className="fvys-support__field space-y-0">
                  <FormLabel>E-posta</FormLabel>
                  <FormControl><Input {...field} type="email" autoComplete="email" maxLength={254} data-testid="input-support-email" /></FormControl>
                  <FormMessage className="fvys-support__validation-error" />
                </FormItem>
              )} />
            </div>
            <FormField control={form.control} name="message" render={({ field }) => (
              <FormItem className="fvys-support__field space-y-0">
                <FormLabel>Mesajınız</FormLabel>
                <FormControl><Textarea {...field} rows={3} maxLength={2000} data-testid="input-support-message" /></FormControl>
                <FormMessage className="fvys-support__validation-error" />
              </FormItem>
            )} />
            {submitError ? <p className="fvys-support__error" role="alert" data-testid="status-support-submit-error">{submitError}</p> : null}
            {submitSuccess ? <p className="fvys-support__success" role="status" data-testid="status-support-submit-success">Talebiniz e-posta ile gönderildi. En kısa sürede dönüş yapacağız.</p> : null}
            <button
              type="submit"
              className="fvys-support__submit"
              disabled={submitting}
              data-testid="button-submit-demo-request"
            >
              <span>{submitting ? 'İletiliyor…' : 'Demo talebi gönder'}</span>
              <Send size={15} aria-hidden="true" />
            </button>
            <p className="fvys-support__note">Gönder’e bastığınızda form bilgileriniz doğrudan e-posta ile iletilir.</p>
          </form>
        </Form>
      </section>

      <button
        ref={triggerRef}
        type="button"
        className="fvys-support__trigger"
        aria-label={open ? 'Destek ve iletişim panelini kapat' : 'Destek ve iletişim panelini aç'}
        aria-expanded={open}
        aria-controls={panelId}
        onPointerDown={() => { pointerActivation.current = true; }}
        onFocus={() => {
          if (suppressNextFocusOpen.current) {
            suppressNextFocusOpen.current = false;
            return;
          }
          if (!pointerActivation.current) setOpen(true);
        }}
        onClick={() => {
          pointerActivation.current = false;
          setOpen((current) => !current);
        }}
        data-testid="button-open-support-contact"
      >
        <span className="fvys-support__trigger-rule" aria-hidden="true" />
        <MessageCircle size={17} strokeWidth={1.8} aria-hidden="true" />
        <span className="fvys-support__trigger-label">İletişim</span>
      </button>
    </aside>
  );
}

export default SupportContactEdgeMenu;

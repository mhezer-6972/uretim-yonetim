import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import {
  getGetCompanyBrandingQueryKey,
  useDiscardCompanyLogoUpload,
  useGetCompanyBranding,
  useRequestCompanyLogoUploadUrl,
  useUpdateCompanyBranding,
  type CompanyBrandingInput,
  type CompanyLogoUploadUrlInput,
} from "@workspace/api-client-react";
import { useSignedInOrganizationContext } from "@/lib/use-signed-in-organization-context";
import { ImagePlus, LoaderCircle, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";

const MAX_LOGO_SIZE = 3 * 1024 * 1024;
const acceptedTypes = new Set<CompanyLogoUploadUrlInput["contentType"]>([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : "Firma markası kaydedilemedi.";
}

type BrandingFormValues = { displayName: string };

export function CompanyBrandingSettingsPanel() {
  const queryClient = useQueryClient();
  const settings = useGetCompanyBranding();
  const organization = useSignedInOrganizationContext();
  const update = useUpdateCompanyBranding();
  const requestUpload = useRequestCompanyLogoUploadUrl();
  const discardUpload = useDiscardCompanyLogoUpload();
  const form = useForm<BrandingFormValues>({ defaultValues: { displayName: "" } });
  const displayName = form.watch("displayName");
  const [logoObjectPath, setLogoObjectPath] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [logoChanged, setLogoChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const isOwner = organization.data?.isOwner === true;
  const nameDirty = form.formState.isDirty;
  const hasChanges = nameDirty || logoChanged || Boolean(selectedFile);

  useEffect(() => {
    if (settings.data && !nameDirty && !logoChanged && !selectedFile) {
      form.reset({ displayName: settings.data.displayName });
      setLogoObjectPath(settings.data.logoObjectPath);
    }
  }, [settings.data, nameDirty, logoChanged, selectedFile, form.reset]);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  const handleFileSelection = (file: File | undefined) => {
    if (!file) return;
    if (!acceptedTypes.has(file.type as CompanyLogoUploadUrlInput["contentType"])) {
      setError("Yalnızca PNG, JPG veya WebP görseli seçebilirsiniz.");
      return;
    }
    if (file.size < 1 || file.size > MAX_LOGO_SIZE) {
      setError("Logo dosyası boş olamaz ve 3 MB'tan büyük olmamalıdır.");
      return;
    }
    setSelectedFile(file);
    setError(null);
    setSuccess(false);
  };

  const save = async (values: BrandingFormValues) => {
    const normalizedName = values.displayName.trim();
    if (!normalizedName) {
      setError("Uygulamada görünecek firma adı boş olamaz.");
      return;
    }
    if (normalizedName.length > 60) {
      setError("Firma adı en fazla 60 karakter olabilir.");
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(false);
    let uploadedObjectPath: string | null = null;
    try {
      let nextLogoPath = logoObjectPath;
      if (selectedFile) {
        const contentType = selectedFile.type as CompanyLogoUploadUrlInput["contentType"];
        const upload = await requestUpload.mutateAsync({
          data: { contentType, size: selectedFile.size },
        });
        uploadedObjectPath = upload.objectPath;
        const response = await fetch(upload.uploadURL, {
          method: "PUT",
          headers: { "Content-Type": contentType },
          body: selectedFile,
        });
        if (!response.ok) {
          throw new Error("Logo dosyası depolamaya yüklenemedi.");
        }
        nextLogoPath = uploadedObjectPath;
      }

      const input: CompanyBrandingInput = {
        displayName: normalizedName,
        logoObjectPath: nextLogoPath,
      };
      const saved = await update.mutateAsync({ data: input });
      form.reset({ displayName: saved.displayName });
      setLogoObjectPath(saved.logoObjectPath);
      setLogoChanged(false);
      setSelectedFile(null);
      setSuccess(true);
      queryClient.setQueryData(getGetCompanyBrandingQueryKey(), saved);
      await queryClient.invalidateQueries({
        queryKey: getGetCompanyBrandingQueryKey(),
      });
    } catch (saveError) {
      let cleanupFailed = false;
      if (uploadedObjectPath) {
        try {
          await discardUpload.mutateAsync({ data: { objectPath: uploadedObjectPath } });
        } catch {
          cleanupFailed = true;
        }
      }
      setError(cleanupFailed
        ? `${messageFrom(saveError)} Yüklenen geçici logo silinemedi; yeniden kaydetmeyi deneyin.`
        : messageFrom(saveError));
    } finally {
      setSaving(false);
    }
  };

  if (settings.isError || organization.isError) {
    return <div className="max-w-3xl rounded-md border border-red-200 bg-red-50 p-4 text-xs text-red-800" role="alert">
      Firma markası ayarları alınamadı.{" "}
      <button className="font-semibold underline" onClick={() => {
        void settings.refetch();
        void organization.refetch();
      }} data-testid="button-retry-company-branding">Tekrar dene</button>
    </div>;
  }
  if (settings.isPending || organization.isPending || !settings.data) {
    return <div className="max-w-3xl rounded-md border border-border bg-card p-4 text-xs text-muted-foreground">Firma markası ayarları yükleniyor…</div>;
  }

  const shownLogoUrl = previewUrl
    ?? (logoObjectPath ? settings.data.logoUrl : null);

  return <section className="max-w-3xl overflow-hidden rounded-md border border-border bg-card">
    <div className="border-b border-border p-4">
      <h2 className="text-sm font-bold">Firma adı ve logosu</h2>
      <p className="mt-1 text-[10px] leading-5 text-muted-foreground">
        Bu ad uygulamanın yan menüsünde görünür. Firma kayıtlarındaki yasal şirket adını değiştirmez.
      </p>
      {!isOwner && !organization.isPending ? <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-[10px] text-slate-600">
        Marka ayarlarını yalnızca firma sahibi değiştirebilir.
      </p> : null}
    </div>
    <Form {...form}>
    <form onSubmit={form.handleSubmit(save)} data-testid="form-company-branding">
      <div className="grid gap-5 p-4 sm:grid-cols-[1fr_auto]">
        <FormField
          control={form.control}
          name="displayName"
          rules={{
            required: "Uygulamada görünecek firma adı boş olamaz.",
            maxLength: { value: 60, message: "Firma adı en fazla 60 karakter olabilir." },
            validate: (value) => Boolean(value.trim()) || "Uygulamada görünecek firma adı boş olamaz.",
          }}
          render={({ field }) => <FormItem className="block space-y-1.5">
            <FormLabel className="control-label">Uygulamada görünecek firma adı</FormLabel>
            <FormControl>
              <Input
                {...field}
                maxLength={60}
                disabled={!isOwner || saving}
                onChange={(event) => {
                  field.onChange(event);
                  setSuccess(false);
                  setError(null);
                }}
                placeholder="Ör. Kuzey Gıda"
                data-testid="input-company-brand-name"
              />
            </FormControl>
            <span className="block text-[10px] text-muted-foreground">{displayName.length}/60 karakter</span>
            <FormMessage className="text-[10px]" />
          </FormItem>}
        />
        <div className="space-y-2">
          <span className="control-label">Firma logosu</span>
          <div className="flex min-w-[220px] items-center gap-3 rounded-md border border-border bg-slate-50 p-2.5">
            <span className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-white text-sm font-bold text-slate-500">
              <span aria-hidden="true">{displayName.trim().charAt(0).toLocaleUpperCase("tr-TR") || "Ü"}</span>
              {shownLogoUrl ? <img
                src={shownLogoUrl}
                alt="Firma logosu önizlemesi"
                className="absolute inset-0 size-full bg-white object-contain p-1"
                onError={(event) => { event.currentTarget.style.display = "none"; }}
              /> : null}
            </span>
            <div className="min-w-0">
              <label className={`inline-flex cursor-pointer items-center gap-1.5 text-[10px] font-semibold text-sky-800 ${!isOwner || saving ? "pointer-events-none opacity-50" : ""}`}>
                <ImagePlus className="size-3.5" />
                Görsel seç
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={!isOwner || saving}
                  onChange={(event) => {
                    handleFileSelection(event.currentTarget.files?.[0]);
                    event.currentTarget.value = "";
                  }}
                  data-testid="input-company-brand-logo"
                />
              </label>
              {selectedFile ? <p className="mt-1 max-w-40 truncate text-[9px] text-muted-foreground">{selectedFile.name}</p> : null}
              {selectedFile ? <button
                type="button"
                className="mt-1 inline-flex items-center gap-1 text-[9px] text-slate-500 hover:text-slate-900"
                disabled={saving}
                onClick={() => { setSelectedFile(null); setSuccess(false); }}
                data-testid="button-clear-logo-selection"
              ><X className="size-3" /> Seçimi temizle</button> : null}
            </div>
          </div>
          <p className="max-w-[260px] text-[9px] leading-4 text-muted-foreground">PNG, JPG veya WebP · en fazla 3 MB</p>
          {logoObjectPath && isOwner && !selectedFile ? <button
            type="button"
            className="inline-flex items-center gap-1 text-[9px] font-medium text-red-700 hover:underline"
            disabled={saving}
            onClick={() => {
              setLogoObjectPath(null);
              setLogoChanged(true);
              setSuccess(false);
            }}
            data-testid="button-remove-company-logo"
          ><Trash2 className="size-3" /> Logoyu kaldır</button> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
        <div aria-live="polite">
          {error ? <p className="text-[10px] text-red-700" role="alert" data-testid="status-company-branding-error">{error}</p> : null}
          {success ? <p className="text-[10px] font-medium text-emerald-700" data-testid="status-company-branding-success">Firma markası kaydedildi.</p> : null}
          {selectedFile && !error ? <p className="text-[10px] text-slate-500">Seçilen logo, kaydettiğinizde firmaya özel depolanır.</p> : null}
        </div>
        {isOwner ? <Button
          type="submit"
          className="h-8 text-xs"
          disabled={saving || !hasChanges}
          data-testid="button-save-company-branding"
        >
          {saving ? <LoaderCircle className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
          {saving ? "Kaydediliyor…" : "Değişiklikleri kaydet"}
        </Button> : null}
      </div>
    </form>
    </Form>
  </section>;
}
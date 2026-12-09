import { z } from "zod";

const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const shiftCodePattern = /^[A-Za-zÇĞİÖŞÜçğıöşü0-9_-]+$/;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

function timeToMinutes(value: string): number | null {
  const match = timePattern.exec(value);
  if (!match) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

const shiftSchema = z.object({
  code: z.string().trim().min(1).max(12).regex(shiftCodePattern),
  name: z.string().trim().min(1),
  startTime: z.string().regex(timePattern),
  endTime: z.string().regex(timePattern),
  breakMinutes: z.number().int().nonnegative(),
  workingDays: z.array(z.enum(weekdays)).min(1).refine(
    (days) => new Set(days).size === days.length,
  ),
}).strict().superRefine((shift, context) => {
  const start = timeToMinutes(shift.startTime);
  const end = timeToMinutes(shift.endTime);
  if (start === null || end === null) return;

  const duration = (end - start + 1440) % 1440 || 1440;
  if (shift.breakMinutes >= duration) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["breakMinutes"],
      message: "Mola süresi vardiya süresinden kısa olmalıdır.",
    });
  }
});

export const transferSchema = z.object({
  format: z.literal("uretim-tanimlari"),
  version: z.literal(1),
  stations: z.array(z.object({
    code: z.string().trim().min(1),
    name: z.string().trim().min(1),
    description: z.string().nullable(),
    active: z.boolean(),
  }).strict()),
  shifts: z.array(shiftSchema),
}).strict();

export type DefinitionTransfer = z.infer<typeof transferSchema>;
export type TransferStation = DefinitionTransfer["stations"][number];
export type TransferShift = DefinitionTransfer["shifts"][number];

export type DefinitionTransferParseResult =
  | { ok: true; payload: DefinitionTransfer }
  | { ok: false; reason: "json" | "schema" | "duplicates" | "empty"; message?: string };

export interface ExistingDefinitions {
  stations: Array<{ code: string }>;
  shifts: Array<{ code?: string | null; name: string }>;
}

export interface DefinitionTransferProgress {
  stationCodes: Set<string>;
  shiftCodes: Set<string>;
  shiftNames: Set<string>;
}

export interface PendingDefinitions {
  stations: TransferStation[];
  shifts: TransferShift[];
  skippedStations: number;
  skippedShifts: number;
}

export const stationKey = (value: string) => value.trim().toLocaleLowerCase("tr-TR");
export const shiftCodeKey = (value: string) => value.trim().toLocaleUpperCase("tr-TR");
const shiftNameKey = stationKey;

export function createDefinitionTransferProgress(): DefinitionTransferProgress {
  return {
    stationCodes: new Set(),
    shiftCodes: new Set(),
    shiftNames: new Set(),
  };
}

function rejectDuplicateRows(payload: DefinitionTransfer): string | null {
  const stationCodes = new Set<string>();
  for (const station of payload.stations) {
    const key = stationKey(station.code);
    if (stationCodes.has(key)) return `Dosyada ${station.code} istasyon kodu birden fazla kez bulunuyor.`;
    stationCodes.add(key);
  }

  const shiftCodes = new Set<string>();
  const shiftNames = new Set<string>();
  for (const shift of payload.shifts) {
    const code = shiftCodeKey(shift.code);
    const name = shiftNameKey(shift.name);
    if (shiftCodes.has(code) || shiftNames.has(name)) {
      return `${shift.name} vardiyası veya kodu dosyada birden fazla kez bulunuyor.`;
    }
    shiftCodes.add(code);
    shiftNames.add(name);
  }
  return null;
}

export function parseDefinitionTransferJSON(text: string): DefinitionTransferParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: "json" };
  }

  const parsed = transferSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "schema" };

  const duplicateIssue = rejectDuplicateRows(parsed.data);
  if (duplicateIssue) return { ok: false, reason: "duplicates", message: duplicateIssue };
  if (!parsed.data.stations.length && !parsed.data.shifts.length) {
    return { ok: false, reason: "empty" };
  }

  return { ok: true, payload: parsed.data };
}

export function getPendingDefinitions(
  payload: DefinitionTransfer,
  existing: ExistingDefinitions,
  progress: DefinitionTransferProgress,
): PendingDefinitions {
  const stationCodes = new Set([
    ...existing.stations.map(({ code }) => stationKey(code)),
    ...progress.stationCodes,
  ]);
  const shiftCodes = new Set([
    ...existing.shifts.flatMap(({ code }) => code ? [shiftCodeKey(code)] : []),
    ...progress.shiftCodes,
  ]);
  const shiftNames = new Set([
    ...existing.shifts.map(({ name }) => shiftNameKey(name)),
    ...progress.shiftNames,
  ]);

  const stations = payload.stations.filter((station) => !stationCodes.has(stationKey(station.code)));
  const shifts = payload.shifts.filter((shift) =>
    !shiftCodes.has(shiftCodeKey(shift.code)) && !shiftNames.has(shiftNameKey(shift.name)),
  );

  return {
    stations,
    shifts,
    skippedStations: payload.stations.length - stations.length,
    skippedShifts: payload.shifts.length - shifts.length,
  };
}

export async function importPendingDefinitions(
  payload: DefinitionTransfer,
  existing: ExistingDefinitions,
  progress: DefinitionTransferProgress,
  createStation: (station: TransferStation) => Promise<unknown>,
  createShift: (shift: TransferShift) => Promise<unknown>,
  onAdded?: (kind: "station" | "shift") => void,
): Promise<{ addedStations: number; addedShifts: number }> {
  const pending = getPendingDefinitions(payload, existing, progress);
  let addedStations = 0;
  let addedShifts = 0;

  for (const station of pending.stations) {
    await createStation(station);
    progress.stationCodes.add(stationKey(station.code));
    addedStations += 1;
    onAdded?.("station");
  }

  for (const shift of pending.shifts) {
    await createShift(shift);
    progress.shiftCodes.add(shiftCodeKey(shift.code));
    progress.shiftNames.add(shiftNameKey(shift.name));
    addedShifts += 1;
    onAdded?.("shift");
  }

  return { addedStations, addedShifts };
}
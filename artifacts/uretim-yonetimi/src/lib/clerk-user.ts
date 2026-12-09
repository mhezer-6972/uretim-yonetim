type ClerkUserNameFields = {
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  unsafeMetadata?: unknown;
};

type ClerkSignUpParamsInput = {
  emailAddress: string;
  password: string;
  firstName: string;
  lastName: string;
};

function metadataNamePart(metadata: unknown, field: 'firstName' | 'lastName') {
  if (!metadata || typeof metadata !== 'object' || !(field in metadata)) return '';
  const value = (metadata as Record<string, unknown>)[field];
  return typeof value === 'string' ? value.trim() : '';
}

export function buildClerkSignUpParams({ emailAddress, password, firstName, lastName }: ClerkSignUpParamsInput) {
  return { emailAddress, password, firstName, lastName };
}

export function buildClerkSignUpMetadataFallbackParams({ emailAddress, password, firstName, lastName }: ClerkSignUpParamsInput) {
  return {
    emailAddress,
    password,
    unsafeMetadata: { firstName, lastName },
  };
}

export function isUnsupportedClerkNameParameterError(reason: unknown) {
  const messages: string[] = [];
  if (reason instanceof Error) messages.push(reason.message);
  if (reason && typeof reason === 'object') {
    const value = reason as { message?: unknown; errors?: unknown };
    if (typeof value.message === 'string') messages.push(value.message);
    if (Array.isArray(value.errors)) {
      for (const item of value.errors) {
        if (!item || typeof item !== 'object') continue;
        const error = item as { message?: unknown; longMessage?: unknown };
        if (typeof error.message === 'string') messages.push(error.message);
        if (typeof error.longMessage === 'string') messages.push(error.longMessage);
      }
    }
  }
  return messages.some((message) => /(?:first_name|last_name).{0,80}not a valid parameter/i.test(message));
}

export function getClerkUserNameParts(user: ClerkUserNameFields | null | undefined) {
  const firstName = user?.firstName?.trim() || metadataNamePart(user?.unsafeMetadata, 'firstName');
  const lastName = user?.lastName?.trim() || metadataNamePart(user?.unsafeMetadata, 'lastName');
  const fullName = user?.fullName?.trim() || [firstName, lastName].filter(Boolean).join(' ');

  return { firstName, lastName, fullName };
}

type ProfileNameUpdate = {
  firstName?: string;
  lastName?: string;
  unsafeMetadata: Record<string, unknown>;
};

export async function updateClerkUserName(
  user: { unsafeMetadata: Record<string, unknown>; update: (params: ProfileNameUpdate) => Promise<unknown> },
  firstName: string,
  lastName: string,
) {
  const names = { firstName: firstName.trim(), lastName: lastName.trim() };
  if (!names.firstName || !names.lastName) throw new Error('Ad ve soyad boş olamaz.');
  const unsafeMetadata = { ...user.unsafeMetadata, ...names };
  try {
    return await user.update({ ...names, unsafeMetadata });
  } catch (reason) {
    if (!isUnsupportedClerkNameParameterError(reason)) throw reason;
    return await user.update({ unsafeMetadata });
  }
}
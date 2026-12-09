declare module 'react-csv' {
  import type { AnchorHTMLAttributes, ComponentType } from 'react';

  export const CSVLink: ComponentType<AnchorHTMLAttributes<HTMLAnchorElement> & {
    data: readonly object[];
    filename?: string;
    headers?: readonly { label: string; key: string }[];
    enclosingCharacter?: string;
    separator?: string;
  }>;
}

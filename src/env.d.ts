import type { ApiError } from "./api.js";

declare module "csstype" {
  interface Properties {
    [customProperty: `--${string}`]: string | number | undefined;
  }
}

declare module "@tanstack/react-query" {
  interface Register {
    defaultError: ApiError;
  }
}

declare global {
  interface Window {
    __sfkHeldSubmit?: boolean;
    __sfkHeldClick?: string;
  }
}

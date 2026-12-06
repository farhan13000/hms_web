/** Hospital name from VITE_HOSPITAL_NAME until A04 serves it from the hospital settings. */
export const hospitalName = (): string | undefined => import.meta.env.VITE_HOSPITAL_NAME?.trim() || undefined;

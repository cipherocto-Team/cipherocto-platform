import { z } from "zod";

const isValidLocale = (value: string): boolean => {
  try {
    Intl.getCanonicalLocales(value);
    return true;
  } catch (error) {
    if (error instanceof RangeError) {
      return false;
    }
    throw error;
  }
};

const isValidTimeZone = (value: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch (error) {
    if (error instanceof RangeError) {
      return false;
    }
    throw error;
  }
};

export const updateProfileSchema = z
  .object({
    locale: z
      .string()
      .trim()
      .min(2)
      .max(35)
      .refine(isValidLocale)
      .nullable()
      .optional(),
    timeZone: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine(isValidTimeZone)
      .nullable()
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

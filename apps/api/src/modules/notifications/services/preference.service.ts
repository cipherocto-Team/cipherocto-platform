import {
  findPreferences,
  upsertPreferences,
} from "../repositories/preference.repository.js";

// Applies until the user saves a choice. Marketing is opt-in.
const defaults = {
  emailBilling: true,
  emailProductUpdates: true,
  emailMarketing: false,
  pushBilling: true,
  pushProductUpdates: true,
  pushMarketing: false,
};

export const getPreferences = async (userId: string) =>
  (await findPreferences(userId)) ?? defaults;

export const updatePreferences = upsertPreferences;

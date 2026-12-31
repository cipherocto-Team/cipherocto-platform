import {
  findProfileByUserId,
  saveProfileForUser,
} from "../repositories/profile.repository.js";
import type { UpdateProfileInput } from "../schemas/profile.schema.js";

export const getProfileForUser = (userId: string) =>
  findProfileByUserId(userId);

export const updateProfileForUser = (
  userId: string,
  input: UpdateProfileInput,
) => saveProfileForUser(userId, input);

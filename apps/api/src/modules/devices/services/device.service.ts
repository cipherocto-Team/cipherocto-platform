import { paginate } from "../../../common/pagination/paginate.js";
import { withAuditLog } from "../../audit-logs/index.js";
import { findActiveApplication } from "../../products/index.js";
import {
  findDevices,
  findOwnDevice,
  replacePushToken,
  revokeDevice,
  saveDevice,
} from "../repositories/device.repository.js";
import type {
  DeviceListQuery,
  RegisterDeviceInput,
} from "../schemas/device.schema.js";

// Active devices one user may have for one product.
export const DEVICE_LIMIT = 5;

export const registerDevice = async (
  userId: string,
  input: RegisterDeviceInput,
) => {
  const application = await findActiveApplication(
    input.productKey,
    input.applicationKey,
  );
  if (!application) {
    return { kind: "application_not_found" as const };
  }
  return saveDevice(userId, application, input, DEVICE_LIMIT);
};

export const listDevices = async (userId: string, query: DeviceListQuery) => {
  const devices = await findDevices(userId, query);
  const { items, pagination } = paginate(
    devices,
    query.pageSize,
    (device) => device.id,
  );
  return { devices: items, pagination };
};

export const setPushToken = async (
  userId: string,
  deviceId: string,
  pushToken: string | null,
) => {
  const device = await findOwnDevice(userId, deviceId);
  if (!device) {
    return { kind: "device_not_found" as const };
  }
  if (device.revokedAt) {
    return { kind: "device_revoked" as const };
  }
  await replacePushToken(device.id, pushToken);
  return { kind: "updated" as const };
};

export const removeDevice = async (userId: string, deviceId: string) => {
  const device = await findOwnDevice(userId, deviceId);
  if (!device) {
    return { kind: "device_not_found" as const };
  }
  await withAuditLog(
    (db) => revokeDevice(db, device.id),
    (result) =>
      result.count === 1
        ? {
            actorUserId: userId,
            action: "device.revoked",
            targetType: "device",
            targetId: device.id,
          }
        : null,
  );
  return { kind: "revoked" as const };
};

// For other modules: a device of this user that has not been revoked.
export const getActiveDevice = async (userId: string, deviceId: string) => {
  const device = await findOwnDevice(userId, deviceId);
  return device && !device.revokedAt
    ? {
        id: device.id,
        installationId: device.installationId,
        productKey: device.application.product.key,
      }
    : null;
};

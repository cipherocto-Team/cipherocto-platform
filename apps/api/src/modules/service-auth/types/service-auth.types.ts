export type ServiceAuthorization =
  | { statusCode: 401 | 403; error: string }
  | { serviceClientId: string; productKey: string };

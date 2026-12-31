import nodemailer from "nodemailer";
import { env } from "../../config/env.js";

const auth =
  env.SMTP_USERNAME && env.SMTP_PASSWORD
    ? { user: env.SMTP_USERNAME, pass: env.SMTP_PASSWORD }
    : undefined;

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_SECURE,
  ...(auth ? { auth } : {}),
});

const sendLinkEmail = async (
  recipient: string,
  subject: string,
  action: string,
  verificationUrl: string,
): Promise<void> => {
  await transporter.sendMail({
    from: env.SMTP_FROM,
    to: recipient,
    subject,
    text: `${action}\n\n${verificationUrl}`,
  });
};

export const sendVerificationEmail = (
  recipient: string,
  verificationUrl: string,
): Promise<void> =>
  sendLinkEmail(
    recipient,
    "Verify your CipherOcto account",
    "Verify your email address by opening this link:",
    verificationUrl,
  );

export const sendPasswordResetEmail = (
  recipient: string,
  resetUrl: string,
): Promise<void> =>
  sendLinkEmail(
    recipient,
    "Reset your CipherOcto password",
    "Reset your password by opening this link:",
    resetUrl,
  );

export const sendOrganizationInvitationEmail = async (
  recipient: string,
  organizationName: string,
  role: string,
  token: string,
): Promise<void> => {
  await transporter.sendMail({
    from: env.SMTP_FROM,
    to: recipient,
    subject: `Invitation to join ${organizationName} on CipherOcto`,
    text: [
      `You have been invited to join ${organizationName} as an organization ${role.toLowerCase()}.`,
      "Sign in or create an account with this email address, verify the address, and submit this invitation token to accept:",
      token,
      "",
      "Invitation tokens expire after 7 days.",
    ].join("\n\n"),
  });
};

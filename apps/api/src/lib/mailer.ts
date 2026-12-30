import nodemailer from "nodemailer";
import { env } from "../config/env.js";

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

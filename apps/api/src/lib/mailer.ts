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

export const sendVerificationEmail = async (
  recipient: string,
  verificationUrl: string,
): Promise<void> => {
  await transporter.sendMail({
    from: env.SMTP_FROM,
    to: recipient,
    subject: "Verify your CipherOcto account",
    text: `Verify your email address by opening this link:\n\n${verificationUrl}`,
  });
};

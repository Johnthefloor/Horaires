import QRCode from "qrcode";
import { appUrl } from "./invitations";

/** Adresse publique de la page d'installation. */
export function installUrl(): string {
  return `${appUrl()}/installer`;
}

/** Code QR (SVG) qui mène à la page d'installation. */
export async function installQrSvg(): Promise<string> {
  return QRCode.toString(installUrl(), { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0a4540", light: "#ffffff" } });
}

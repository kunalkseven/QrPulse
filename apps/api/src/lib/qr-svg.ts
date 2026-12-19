import QRCode from "qrcode";

export async function renderQrSvg(targetUrl: string, darkColor = "#0F766E"): Promise<string> {
  return QRCode.toString(targetUrl, {
    type: "svg",
    margin: 2,
    width: 360,
    color: { dark: darkColor, light: "#FFFFFF" },
  });
}

export async function renderQrPngBuffer(targetUrl: string, darkColor = "#0F766E"): Promise<Buffer> {
  return QRCode.toBuffer(targetUrl, {
    type: "png",
    margin: 2,
    width: 600,
    color: { dark: darkColor, light: "#FFFFFF" },
  });
}

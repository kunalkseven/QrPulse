import { MetaCloudProvider } from "./meta-cloud.provider.js";
import { MockWhatsAppProvider } from "./mock.provider.js";
import type { WhatsAppProvider } from "./types.js";

export * from "./types.js";
export * from "./mock.provider.js";
export * from "./meta-cloud.provider.js";

export function createWhatsAppProvider(options: {
  mode: "mock" | "meta";
  graphApiVersion?: string;
  appId?: string;
  appSecret?: string;
}): WhatsAppProvider {
  if (options.mode === "meta") {
    return new MetaCloudProvider({
      graphApiVersion: options.graphApiVersion ?? "v21.0",
      appId: options.appId,
      appSecret: options.appSecret,
    });
  }
  return new MockWhatsAppProvider();
}

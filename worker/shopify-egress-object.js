import { DurableObject } from "cloudflare:workers";
import { relayShopifyRequest } from "./lib/shopify-egress.js";

export class ShopifyEgress extends DurableObject {
  fetch(request) {
    return relayShopifyRequest(request);
  }
}

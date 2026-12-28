import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { darajaCallback } from "./mpesa";
import { paystackWebhook } from "./paystack";
import { receiveTwilioStatus } from "./notifications";

const http = httpRouter();

http.route({
  path: "/mpesa/stk-callback",
  method: "POST",
  handler: darajaCallback,
});

http.route({
  path: "/paystack/webhook",
  method: "POST",
  handler: paystackWebhook,
});

http.route({
  path: "/notifications/twilio-status",
  method: "POST",
  handler: receiveTwilioStatus,
});

http.route({
  path: "/carpet-photo",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return new Response("Sign in required", { status: 401 });
    const photoId = new URL(request.url).searchParams.get("photoId");
    if (!photoId) return new Response("Photo not found", { status: 404 });

    const photo = await ctx.runQuery(internal.carpet.photos.authorizePhoto, {
      photoId: photoId as Id<"carpetPhotos">,
      tokenIdentifier: identity.tokenIdentifier,
    });
    if (!photo) return new Response("Photo not found", { status: 404 });
    const image = await ctx.storage.get(photo.storageId);
    if (!image) return new Response("Photo not found", { status: 404 });
    return new Response(image, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": photo.contentType,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }),
});

http.route({
  path: "/carpet-delivery-proof",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return new Response("Sign in required", { status: 401 });
    const proofId = new URL(request.url).searchParams.get("proofId");
    if (!proofId) return new Response("Photo not found", { status: 404 });

    const proof = await ctx.runQuery(
      internal.carpet.deliveryPhotos.authorizeProof,
      {
        proofId: proofId as Id<"carpetDeliveryProofs">,
        tokenIdentifier: identity.tokenIdentifier,
      },
    );
    if (!proof) return new Response("Photo not found", { status: 404 });
    const image = await ctx.storage.get(proof.storageId);
    if (!image) return new Response("Photo not found", { status: 404 });
    return new Response(image, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": proof.contentType,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }),
});

export default http;

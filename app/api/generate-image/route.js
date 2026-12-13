export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DISABLED_MESSAGE =
  "Image generation is temporarily disabled. It will return after authenticated access, shared rate limiting, and spend controls are in place.";

export async function POST() {
  return Response.json(
    { error: DISABLED_MESSAGE, code: "IMAGE_GENERATION_DISABLED" },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": "86400",
      },
    },
  );
}

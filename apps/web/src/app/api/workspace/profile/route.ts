import { workspaceProfile } from "@/app/espace/profile";

export const dynamic = "force-dynamic";

export async function GET() {
  const state = await workspaceProfile();
  return Response.json(state, {
    status:
      state.status === "signIn"
        ? 401
        : state.status === "temporary"
          ? 503
          : 200,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Vary: "Cookie",
    },
  });
}

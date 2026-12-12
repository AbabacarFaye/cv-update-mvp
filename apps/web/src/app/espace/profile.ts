import "server-only";
import { cache } from "react";
import { supabase } from "@/lib/supabase";
import type { Json } from "@cv/contracts/database.types";
import type { Locale } from "./messages";

export type WorkspaceState =
  | { status: "active"; locale: Locale }
  | { status: "signIn" | "missing" | "unavailable" | "temporary" };

function parse(data: Json): WorkspaceState {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    if (
      data.status === "active" &&
      (data.locale === "fr" || data.locale === "en")
    )
      return { status: "active", locale: data.locale };
    if (data.status === "missing" || data.status === "unavailable")
      return { status: data.status };
  }
  return { status: "temporary" };
}

export async function workspaceProfile(
  locale?: Locale,
): Promise<WorkspaceState> {
  try {
    const client = await supabase();
    const { data, error } = await client.auth.getUser();
    if (error) {
      if (
        error.name === "AuthSessionMissingError" ||
        error.status === 401 ||
        error.status === 403 ||
        error.code === "bad_jwt" ||
        error.code === "user_not_found" ||
        error.code === "session_not_found" ||
        error.code === "refresh_token_not_found" ||
        error.code === "refresh_token_already_used"
      )
        return { status: "signIn" };
      return { status: "temporary" };
    }
    if (!data.user) return { status: "signIn" };
    const result = locale
      ? await client.rpc("set_workspace_locale", { p_locale: locale })
      : await client.rpc("read_workspace_profile");
    if (result.error) return { status: "temporary" };
    return parse(result.data);
  } catch {
    return { status: "temporary" };
  }
}
export const readWorkspaceProfile = cache(() => workspaceProfile());

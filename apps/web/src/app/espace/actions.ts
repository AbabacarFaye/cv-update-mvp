"use server";
import { workspaceProfile, type WorkspaceState } from "./profile";

export async function retryWorkspace(): Promise<WorkspaceState> {
  return workspaceProfile();
}

export async function changeLocale(value: unknown): Promise<WorkspaceState> {
  if (value !== "fr" && value !== "en") return { status: "temporary" };
  return workspaceProfile(value);
}

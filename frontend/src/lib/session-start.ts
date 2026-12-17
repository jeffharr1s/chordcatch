export type StartMode = "identify" | "listen";

export type StartResult =
  | { ok: true; route: { pathname: "/record"; params: { id: string; mode: StartMode } } }
  | { ok: false; title: string; message: string };

export async function startRecordingSession(
  mode: StartMode,
  createSession: () => Promise<{ id: string }>,
  backendUrl: string | undefined,
): Promise<StartResult> {
  try {
    const session = await createSession();
    return { ok: true, route: { pathname: "/record", params: { id: session.id, mode } } };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      title: "Can't start a session",
      message: `Backend address: ${backendUrl || "(not set)"}\n\n${detail}`,
    };
  }
}

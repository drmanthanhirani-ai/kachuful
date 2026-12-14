import { NextResponse } from "next/server";
import { getServerSupabase, isServerSupabaseConfigured } from "@/lib/supabase-server";
import { GameState, validateGameTransition } from "@/lib/game";

export async function POST(request: Request) {
  if (isServerSupabaseConfigured()) {
    const supabase = await getServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Host login required" }, { status: 401 });
    }
  }

  let body: { prev?: GameState; next?: GameState };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }

  if (!body.prev || !body.next) {
    return NextResponse.json({ error: "Missing state payload" }, { status: 400 });
  }

  const check = validateGameTransition(body.prev, body.next);
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: 422 });
  }

  return NextResponse.json({ ok: true });
}

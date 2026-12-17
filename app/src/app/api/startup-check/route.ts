// This file exists so Next.js validates APP_SECRET_KEY at startup via instrumentation
export async function GET() {
  return Response.json({ ok: true })
}

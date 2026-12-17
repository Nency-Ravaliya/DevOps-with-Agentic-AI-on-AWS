// Next.js instrumentation — runs once at server startup
// This is what causes the CrashLoopBackOff in the broken deployment demo
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const secretKey = process.env.APP_SECRET_KEY
    if (!secretKey || secretKey.trim() === '') {
      console.error('FATAL: APP_SECRET_KEY cannot be empty. Set it via Kubernetes Secret.')
      console.error('This is a required security configuration. Exiting.')
      process.exit(1)   // 👈 exit code 1 → CrashLoopBackOff
    }
    console.log('✅ Startup validation passed')
  }
}

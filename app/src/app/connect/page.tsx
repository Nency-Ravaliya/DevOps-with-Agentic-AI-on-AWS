'use client'
import { useEffect, useState } from 'react'
import Image from 'next/image'

export default function ConnectPage() {
  const [qrYoutube, setQrYoutube] = useState('')
  const [qrLinkedin, setQrLinkedin] = useState('')

  useEffect(() => {
    // Generate QR codes client-side
    async function generateQRs() {
      const QRCode = (await import('qrcode')).default
      const ytUrl = 'https://youtube.com/@nensi1107?sub_confirmation=1'
      const liUrl = 'https://www.linkedin.com/in/nencyravaliya28/'
      setQrYoutube(await QRCode.toDataURL(ytUrl, { width: 200, margin: 2, color: { dark: '#1e1b4b', light: '#ffffff' } }))
      setQrLinkedin(await QRCode.toDataURL(liUrl, { width: 200, margin: 2, color: { dark: '#1e1b4b', light: '#ffffff' } }))
    }
    generateQRs()
  }, [])

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 py-10">
      <div className="text-center mb-8">
        <div className="text-5xl mb-3 animate-bounce">🎯</div>
        <h1 className="text-2xl font-black">Continue the journey!</h1>
        <p className="text-white/60 text-sm mt-2">
          I&apos;m posting every step of this build on YouTube
        </p>
      </div>

      <div className="flex flex-col gap-5 w-full max-w-xs">
        {/* YouTube */}
        <div className="card flex flex-col items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-2xl">📺</span>
            <div>
              <p className="font-black text-lg">@nensi1107</p>
              <p className="text-white/50 text-xs">YouTube · Subscribe</p>
            </div>
          </div>
          {qrYoutube ? (
            <div className="bg-white rounded-xl p-2">
              <img src={qrYoutube} alt="YouTube QR" width={160} height={160} />
            </div>
          ) : (
            <div className="w-40 h-40 bg-white/10 rounded-xl animate-pulse" />
          )}
          <a
            href="https://youtube.com/@nensi1107?sub_confirmation=1"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary w-full text-center text-base py-3"
          >
            Subscribe now ▶️
          </a>
        </div>

        {/* LinkedIn */}
        <div className="card flex flex-col items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-2xl">💼</span>
            <div>
              <p className="font-black text-lg">Nensi Ravaliya</p>
              <p className="text-white/50 text-xs">LinkedIn · Connect</p>
            </div>
          </div>
          {qrLinkedin ? (
            <div className="bg-white rounded-xl p-2">
              <img src={qrLinkedin} alt="LinkedIn QR" width={160} height={160} />
            </div>
          ) : (
            <div className="w-40 h-40 bg-white/10 rounded-xl animate-pulse" />
          )}
          <a
            href="https://www.linkedin.com/in/nencyravaliya28/"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary w-full text-center"
          >
            Connect on LinkedIn
          </a>
        </div>
      </div>

      <p className="mt-8 text-white/30 text-xs text-center">
        Thanks for being part of the first ever<br />
        Student Community Day Rajkot 2026 🚀
      </p>
    </main>
  )
}

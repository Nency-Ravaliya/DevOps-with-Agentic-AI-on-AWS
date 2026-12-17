import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'DevOps Live — Student Community Day Rajkot 2026',
  description: 'Live DevOps demo with Agentic AI on AWS',
  viewport: 'width=device-width, initial-scale=1, maximum-scale=1',
  themeColor: '#1e1b4b',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}

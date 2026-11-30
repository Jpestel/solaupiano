import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { dechiffrageUser, lireEnvoi } from '@/lib/dechiffrage-serveur'

export const dynamic = 'force-dynamic'
const refus = () => NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })

/** Mes relevés, par titre. */
export async function GET() {
  const u = await dechiffrageUser()
  if (!u) return refus()
  const releves = await prisma.noteSheet.findMany({ where: { userId: u.userId }, select: { id: true, title: true } })
  releves.sort((a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' }))
  return NextResponse.json({ releves })
}

export async function POST(req: Request) {
  const u = await dechiffrageUser()
  if (!u) return refus()
  const envoi = await lireEnvoi(req)
  if ('erreur' in envoi) return NextResponse.json({ error: envoi.erreur }, { status: 400 })
  const { id } = await prisma.noteSheet.create({
    data: { userId: u.userId, title: envoi.title, content: envoi.content as unknown as Prisma.InputJsonValue },
    select: { id: true },
  })
  return NextResponse.json({ id })
}
